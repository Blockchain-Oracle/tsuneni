// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IPayer} from "@reactive/src/interfaces/IPayer.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {Kinds, Reasons, RuleView, RuleSaved, Ack, BudgetChanged, Charged} from "../Types.sol";
import {HyperAccount} from "./HyperAccount.sol";
import {HyperAccountFactory} from "./HyperAccountFactory.sol";
import {HedgeMath} from "./HedgeMath.sol";
import {HyperCore} from "./HyperCore.sol";

interface IProxyDebt {
    function debt(address contract_) external view returns (uint256);
}

/// @title Tsuneni HedgeExecutor (HyperEVM)
/// @notice Hedges a Uniswap v4 position on Base or Unichain with a short perp on Hyperliquid, and keeps the short the
///         size of the token the position holds as the pool's price moves.
///
///         The Watcher on Reactive runs it like any other rule, unchanged: a hedge is saved here as a rule that acts
///         when the position's pool (on the other chain) leaves a band around the price of the last hedge. Reactive
///         calls `execute` with that pool's tick; this contract works out how much of the token the position holds
///         at that tick (the position's liquidity and range, as saved), reads the account's position on Hyperliquid,
///         and sends an immediate-or-cancel order for the difference through the user's own `HyperAccount`. Then it
///         moves the band onto the new price and saves the rule again, so the Watcher listens for the next move.
///
///         CoreWriter orders run a moment after the block (0.4 s measured), so nothing here can see a fill in the same
///         transaction: each callback re-reads the account's real position and orders the difference, so a missed or
///         partial fill is corrected by the next one, and the owner can re-check at any time (`resync`).
///
///         One live hedge per wallet: a HyperCore position is the whole account's, so two hedges on one account would
///         undo each other. The position's shape (liquidity and range) is saved with the hedge; after a re-range, a
///         close or a sale on the other chain the owner updates or closes the hedge (the app says when).
///
///         The money never passes through here: margin and position sit in the user's HyperAccount, which only its
///         owner can withdraw from. This contract holds HYPE budgets for callback gas, as the Executor holds ETH.
/// @dev Implements `IPayer` directly, as the Executor does: the proxy calls `pay` after `execute`, and the rule's
///      owner (attributed in transient storage) is charged. Every check acks; `execute` never reverts on one.
contract HedgeExecutor is IPayer {
    struct Hedge {
        address account; // the owner's HyperAccount
        uint32 asset; // the Hyperliquid perp (ETH = 1)
        uint8 szDecimals; // the perp's size decimals (read when saved)
        uint8 tokenDecimals; // the hedged token's decimals on the position's chain (ETH 18)
        bool hedgeToken0; // the hedged token is the pool's currency0 (native ETH on Base and Unichain)
        uint16 ratioBps; // how much of the token to short (10,000 = all of it)
        uint16 slippageBps; // how far from the mark an order may fill
        int24 band; // ticks the price moves before the hedge is resized
        uint128 liquidity; // the position's liquidity, as saved
        uint64 maxSz; // the largest short, in szDecimals units
        uint32 day;
        uint16 doneToday;
        uint64 hedged; // the short the last order aimed at, in szDecimals units
        uint64 lastReq; // the newest Watcher request seen: an older one (retried after a timeout) can't undo a newer
        RuleView v; // what the Watcher mirrors (trigger EITHER, action SWAP: no position lock, acts again and again)
    }

    struct HedgeInput {
        uint32 asset;
        uint8 tokenDecimals;
        bool hedgeToken0;
        uint16 ratioBps;
        uint16 slippageBps;
        int24 band;
        uint128 liquidity;
        int24 lower;
        int24 upper;
        uint256 tokenId; // the position on its own chain (for the record; nothing here can touch it)
        uint64 maxSz;
        uint16 maxPerDay;
        uint32 interval; // the least time between two resizes (the Watcher waits it out too)
        uint48 expiresAt;
        uint256 triggerChainId; // the position's chain
        bytes32 triggerPool; // the position's pool
        int24 tick; // the pool's tick now: the hedge opens at once at this price
    }

    uint256 internal constant GAS_RESERVE = 60_000;
    uint256 internal constant PROXY_OVERHEAD = 150_000;
    uint256 internal constant MIN_NOTIONAL = 11e6; // Hyperliquid refuses perp orders under $10 (mark × size, 1e6)
    bytes32 internal constant ATTRIBUTION_SLOT = keccak256("tsuneni.hedge.attributed");

    address public immutable callbackProxy;
    HyperAccountFactory public immutable factory;
    address public admin;
    address public watcher; // the Watcher's address on Reactive (the rvm id Reactive injects)
    bool public paused;
    uint256 public nextId = 1;
    uint64 public seq;
    uint256 public totalBudgets;

    mapping(uint256 => Hedge) internal _hedges;
    mapping(uint256 => address) public ownerOf;
    mapping(address => address) public accountOf;
    mapping(address => uint256) public budget;
    mapping(address => uint256) public owed;
    /// @notice Each wallet's hedge (its live one, or its last)
    mapping(address => uint256) public hedgeIdOf;
    /// @notice The least callback budget (HYPE) a new hedge starts with: it pays the callbacks, and keeps a hedge
    ///         nobody funds from holding a place in the Watcher's pool lists
    uint256 public minBond = 0.02 ether;

    event AccountOpened(address indexed owner, address account);
    event Hedged(uint256 indexed ruleId, int24 tick, int64 before, int64 target, bool isBuy, uint64 sz, uint64 limitPx);
    event CallbackRejected(address indexed rvmId, uint64 requestId);

    error NotProxy();
    error NotAdmin();
    error NotRuleOwner();
    error NotSelf();
    error NoAccount();
    error BadHedge(uint8 code);
    error InsufficientBudget();
    error TransferFailed();
    error NothingToCover();

    constructor(address callbackProxy_, address watcher_, HyperAccountFactory factory_) payable {
        callbackProxy = callbackProxy_;
        factory = factory_;
        watcher = watcher_;
        admin = msg.sender;
    }

    // ---------------------------------------------------------------- the user's account

    /// @notice Your own HyperAccount (one per wallet, at a fixed address), allowing this contract to keep a short
    ///         on `asset` up to `cap` (1e8 × the coin). Send USDC to it on Hyperliquid to fund it.
    function openAccount(uint32 asset, uint64 cap) external returns (address account) {
        account = accountOf[msg.sender];
        if (account != address(0)) return account;
        account = factory.create(msg.sender, asset, cap);
        accountOf[msg.sender] = account;
        emit AccountOpened(msg.sender, account);
    }

    // ---------------------------------------------------------------- hedges

    /// @notice Save a hedge and open it at once (the first order goes out in this transaction). Any HYPE sent tops
    ///         up the callback budget.
    function createHedge(HedgeInput calldata h) external payable returns (uint256 id) {
        if (msg.value != 0) _credit(msg.sender, msg.value);
        address account = accountOf[msg.sender];
        if (account == address(0)) revert NoAccount();
        // CoreWriter drops an order from an account HyperCore doesn't know yet: its first USDC must land first
        if (!HyperCore.exists(account)) revert BadHedge(13);
        if (h.ratioBps == 0 || h.ratioBps > 10_000) revert BadHedge(1);
        if (h.band <= 0 || h.band > 20_000) revert BadHedge(2);
        if (h.lower >= h.upper || h.lower < TickMath.MIN_TICK || h.upper > TickMath.MAX_TICK) revert BadHedge(3);
        // under the HyperAccount's 3 % bound from the mark, with room for rounding to 5 significant figures
        if (h.slippageBps == 0 || h.slippageBps > 200) revert BadHedge(4);
        if (h.liquidity == 0 || h.maxSz == 0 || h.maxPerDay == 0) revert BadHedge(5);
        if (h.triggerChainId == block.chainid || h.triggerPool == bytes32(0)) revert BadHedge(6);
        if (h.tokenDecimals < HyperCore.szDecimals(h.asset)) revert BadHedge(7);
        if (h.interval < 30) revert BadHedge(11);
        if (budget[msg.sender] < minBond) revert InsufficientBudget();
        uint256 cur = hedgeIdOf[msg.sender];
        if (cur != 0) {
            uint8 st = _hedges[cur].v.status;
            if (st == Kinds.ACTIVE || st == Kinds.PAUSED) revert BadHedge(12); // close the live one first
        }

        id = nextId++;
        ownerOf[id] = msg.sender;
        hedgeIdOf[msg.sender] = id;
        Hedge storage x = _hedges[id];
        x.account = account;
        x.asset = h.asset;
        x.szDecimals = HyperCore.szDecimals(h.asset);
        x.tokenDecimals = h.tokenDecimals;
        x.hedgeToken0 = h.hedgeToken0;
        x.ratioBps = h.ratioBps;
        x.slippageBps = h.slippageBps;
        x.band = h.band;
        x.liquidity = h.liquidity;
        x.maxSz = h.maxSz;
        RuleView storage v = x.v;
        v.version = 1;
        v.trigger = Kinds.EITHER;
        // a Rebalance to the Watcher: recurring (its daily cap and interval are enforced there too), no position lock
        v.action = Kinds.REBALANCE;
        v.interval = h.interval;
        v.status = Kinds.ACTIVE;
        v.slippageBps = h.slippageBps;
        v.maxPerDay = h.maxPerDay;
        v.expiresAt = h.expiresAt;
        v.lower = h.lower;
        v.upper = h.upper;
        v.tokenId = h.tokenId;
        v.triggerChainId = h.triggerChainId;
        v.triggerPool = h.triggerPool;
        v.actionPool = h.triggerPool; // nothing trades on this chain's pools: the Watcher's subscription here stays quiet
        (uint8 st,) = _tryHedge(id, h.tick, 0);
        if (st == Kinds.FAILED) revert BadHedge(8); // the opening order couldn't be placed: save nothing
        _recentre(id, h.tick);
    }

    /// @notice After the position moved or changed size (a re-range makes a new one): its new shape, re-hedged now.
    function updateHedge(uint256 id, uint128 liquidity, int24 lower, int24 upper, uint256 tokenId, int24 tick) external {
        _onlyRuleOwner(id);
        if (lower >= upper || liquidity == 0) revert BadHedge(3);
        Hedge storage x = _hedges[id];
        x.liquidity = liquidity;
        x.v.lower = lower;
        x.v.upper = upper;
        x.v.tokenId = tokenId;
        ++x.v.version;
        _tryHedge(id, tick, 0);
        _recentre(id, tick);
    }

    /// @notice Pause or resume (a paused hedge keeps its short as it is).
    function setActive(uint256 id, bool active) external {
        _onlyRuleOwner(id);
        RuleView storage v = _hedges[id].v;
        uint8 st = v.status;
        if (st != Kinds.ACTIVE && st != Kinds.PAUSED) revert BadHedge(9);
        v.status = active ? Kinds.ACTIVE : Kinds.PAUSED;
        ++v.version;
        _save(id);
    }

    /// @notice Stop the hedge and buy back the whole short now (reduce-only, within the hedge's slippage).
    function closeHedge(uint256 id) external {
        _onlyRuleOwner(id);
        Hedge storage x = _hedges[id];
        int64 szi = HyperCore.position(x.account, x.asset);
        if (szi < 0) {
            uint64 mark = HyperCore.markPx(x.asset);
            uint64 sz = uint64(-szi);
            uint64 px = HyperCore.limitPx(mark, x.szDecimals, x.slippageBps, true);
            HyperAccount(payable(x.account)).order(x.asset, true, px, _e8(sz, x.szDecimals), true, _cloid(id));
            emit Hedged(id, x.v.ref, szi, 0, true, sz, px);
        }
        x.hedged = 0;
        x.v.status = Kinds.COMPLETED;
        ++x.v.version;
        _save(id);
    }

    function renew(uint256 id, uint48 expiresAt) external {
        _onlyRuleOwner(id);
        _hedges[id].v.expiresAt = expiresAt;
        ++_hedges[id].v.version;
        _save(id);
    }

    /// @notice Re-check now: order whatever the account's real position is missing at the last price seen (a fill that
    ///         didn't happen, margin added late), and re-arm the Watcher (a new version clears its pause after failures).
    function resync(uint256 id) external {
        _onlyRuleOwner(id);
        Hedge storage x = _hedges[id];
        if (x.v.status != Kinds.ACTIVE) revert BadHedge(9);
        _tryHedge(id, x.v.ref, 0);
        ++x.v.version;
        _save(id);
    }

    // ---------------------------------------------------------------- the callback

    /// @notice Called by the callback proxy for the Watcher's request. Never reverts on a check: every outcome acks.
    /// @param triggerTick The position's pool tick the Watcher saw on the other chain.
    function execute(
        address rvmId,
        uint64 requestId,
        uint256 ruleId,
        uint32 version,
        uint256 tokenId,
        int24 triggerTick,
        int24,
        int24
    ) external {
        if (msg.sender != callbackProxy) revert NotProxy();
        _attribute(address(0));
        if (rvmId != watcher) {
            emit CallbackRejected(rvmId, requestId);
            return;
        }
        Hedge storage x = _hedges[ruleId];
        // the Watcher numbers requests in order: a repeat, or an older one retried after a timeout, never acts
        if (requestId <= x.lastReq) return _ack(requestId, ruleId, Kinds.SKIPPED, Reasons.DUPLICATE, tokenId);
        x.lastReq = requestId;
        if (paused) return _ack(requestId, ruleId, Kinds.SKIPPED, Reasons.PAUSED, tokenId);
        address owner_ = ownerOf[ruleId];
        _attribute(owner_);
        RuleView storage v = x.v;
        if (v.status != Kinds.ACTIVE) return _ack(requestId, ruleId, Kinds.SKIPPED, Reasons.RULE_INACTIVE, tokenId);
        if (v.version != version) return _ack(requestId, ruleId, Kinds.SKIPPED, Reasons.RULE_CHANGED, tokenId);
        if (v.expiresAt != 0 && block.timestamp > v.expiresAt) {
            return _ack(requestId, ruleId, Kinds.SKIPPED, Reasons.EXPIRED, tokenId);
        }
        if (budget[owner_] < _worstFee()) return _ack(requestId, ruleId, Kinds.SKIPPED, Reasons.BUDGET_EMPTY, tokenId);
        if (triggerTick > v.below && triggerTick < v.above) {
            return _ack(requestId, ruleId, Kinds.SKIPPED, Reasons.PRICE_RETURNED, tokenId);
        }
        uint32 today = uint32(block.timestamp / 1 days);
        if (x.day == today && x.doneToday >= v.maxPerDay) {
            return _ack(requestId, ruleId, Kinds.SKIPPED, Reasons.DAILY_CAP, tokenId);
        }
        (uint8 status, uint8 reason) = _tryHedge(ruleId, triggerTick, requestId);
        if (status == Kinds.DONE) {
            if (x.day != today) {
                x.day = today;
                x.doneToday = 0;
            }
            ++x.doneToday;
        }
        // the band follows the price whether or not an order was needed, so the next request comes at the next move
        if (status == Kinds.DONE || reason == Reasons.UNDER_THRESHOLD) _recentre(ruleId, triggerTick);
        _ack(requestId, ruleId, status, reason, tokenId);
    }

    function _tryHedge(uint256 id, int24 tick, uint64 requestId) internal returns (uint8 status, uint8 reason) {
        if (gasleft() <= GAS_RESERVE * 2) return (Kinds.FAILED, Reasons.OUT_OF_GAS);
        try this.hedgeStep{gas: gasleft() - GAS_RESERVE}(id, tick, requestId) returns (uint8 st, uint8 why) {
            return (st, why);
        } catch {
            return (Kinds.FAILED, Reasons.ACTION_REVERTED);
        }
    }

    /// @notice One resize: the short the position needs at `tick`, against the short the account holds now.
    /// @dev Only this contract (through `_tryHedge`, so a revert is caught and acknowledged as failed).
    function hedgeStep(uint256 id, int24 tick, uint64 requestId) external returns (uint8, uint8) {
        if (msg.sender != address(this)) revert NotSelf();
        Hedge storage x = _hedges[id];
        uint64 target = targetSize(id, tick);
        int64 szi = HyperCore.position(x.account, x.asset);
        int256 delta = -int256(uint256(target)) - int256(szi); // > 0: buy back; < 0: sell more
        x.hedged = target;
        if (delta == 0) return (Kinds.SKIPPED, Reasons.UNDER_THRESHOLD);
        uint64 sz = uint64(uint256(delta > 0 ? delta : -delta));
        uint64 mark = HyperCore.markPx(x.asset);
        if (uint256(sz) * mark < MIN_NOTIONAL) return (Kinds.SKIPPED, Reasons.UNDER_THRESHOLD);
        bool isBuy = delta > 0;
        bool reduceOnly = isBuy && szi < 0 && int256(uint256(sz)) <= -int256(szi);
        uint64 px = HyperCore.limitPx(mark, x.szDecimals, x.slippageBps, isBuy);
        uint128 cloid = requestId != 0 ? uint128(requestId) : _cloid(id);
        HyperAccount(payable(x.account)).order(x.asset, isBuy, px, _e8(sz, x.szDecimals), reduceOnly, cloid);
        emit Hedged(id, tick, szi, -int64(target), isBuy, sz, px);
        return (Kinds.DONE, Reasons.NONE);
    }

    /// @notice The short a hedge wants at `tick`, in the perp's size units: the token the position holds there
    ///         (from its liquidity and range, as Uniswap computes it), times the hedge ratio, under the cap.
    function targetSize(uint256 id, int24 tick) public view returns (uint64) {
        Hedge storage x = _hedges[id];
        uint256 held = tokenHeld(x.liquidity, x.v.lower, x.v.upper, tick, x.hedgeToken0);
        uint256 units = held * x.ratioBps / 10_000 / 10 ** (uint256(x.tokenDecimals) - x.szDecimals);
        return units > x.maxSz ? x.maxSz : uint64(units);
    }

    /// @notice How much of currency0 (or currency1) a position of `liquidity` over [lower, upper) holds at `tick`.
    function tokenHeld(uint128 liquidity, int24 lower, int24 upper, int24 tick, bool token0)
        public
        pure
        returns (uint256)
    {
        return HedgeMath.tokenHeld(liquidity, lower, upper, tick, token0);
    }

    /// @notice Where the hedge stands: its status and version, the band the Watcher listens for, the position's range.
    function stateOf(uint256 id)
        external
        view
        returns (uint8 status, uint32 version, int24 below, int24 above, int24 ref, int24 lower, int24 upper, uint48 lastAt, uint48 expiresAt)
    {
        RuleView storage v = _hedges[id].v;
        return (v.status, v.version, v.below, v.above, v.ref, v.lower, v.upper, v.lastAt, v.expiresAt);
    }

    /// @notice The hedge's own settings and what it last aimed for.
    function paramsOf(uint256 id)
        external
        view
        returns (address account, uint32 asset, uint16 ratioBps, uint16 slippageBps, int24 band, uint128 liquidity, uint64 maxSz, uint64 hedged)
    {
        Hedge storage x = _hedges[id];
        return (x.account, x.asset, x.ratioBps, x.slippageBps, x.band, x.liquidity, x.maxSz, x.hedged);
    }


    // ---------------------------------------------------------------- saving

    function _recentre(uint256 id, int24 tick) internal {
        RuleView storage v = _hedges[id].v;
        int24 band = _hedges[id].band;
        v.below = tick - band < TickMath.MIN_TICK ? TickMath.MIN_TICK : tick - band;
        v.above = tick + band > TickMath.MAX_TICK ? TickMath.MAX_TICK : tick + band;
        v.ref = tick;
        v.lastAt = uint48(block.timestamp);
        _save(id);
    }

    function _save(uint256 id) internal {
        RuleView storage v = _hedges[id].v;
        v.actionTick = v.ref;
        emit RuleSaved(id, ownerOf[id], v.triggerPool, ++seq, v);
    }

    /// @dev The most this delivery can cost, twice over, as the Executor reckons it: a budget below it can't pay.
    function _worstFee() internal view returns (uint256) {
        uint256 price = tx.gasprice > block.basefee ? tx.gasprice : block.basefee;
        return 2 * (gasleft() + PROXY_OVERHEAD) * price * 11 / 10;
    }

    function _onlyRuleOwner(uint256 id) internal view {
        if (ownerOf[id] != msg.sender) revert NotRuleOwner();
    }

    function _ack(uint64 requestId, uint256 ruleId, uint8 status, uint8 reason, uint256 tokenId) internal {
        emit Ack(requestId, ruleId, status, reason, tokenId);
    }

    function _e8(uint64 units, uint8 szDec) internal pure returns (uint64) {
        return uint64(uint256(units) * 10 ** (8 - uint256(szDec)));
    }

    function _cloid(uint256 id) internal view returns (uint128) {
        return uint128(uint256(keccak256(abi.encode(id, seq, block.number))));
    }

    // ---------------------------------------------------------------- budgets (HYPE for callback gas)

    function topUp() external payable {
        _credit(msg.sender, msg.value);
    }

    function topUpFor(address user) external payable {
        _credit(user, msg.value);
    }

    /// @notice Always works, including while paused.
    function withdraw(uint256 amount, address to) external {
        uint256 b = budget[msg.sender];
        if (amount > b) revert InsufficientBudget();
        budget[msg.sender] = b - amount;
        totalBudgets -= amount;
        emit BudgetChanged(msg.sender, b - amount, owed[msg.sender]);
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    function _credit(address user, uint256 amount) internal {
        uint256 o = owed[user];
        if (o != 0) {
            uint256 repay = amount < o ? amount : o;
            owed[user] = o - repay;
            amount -= repay;
        }
        budget[user] += amount;
        totalBudgets += amount;
        emit BudgetChanged(user, budget[user], owed[user]);
    }

    /// @notice HYPE beyond users' budgets: the house float for callbacks no user can be charged for.
    function float() public view returns (uint256) {
        return address(this).balance - totalBudgets;
    }

    /// @notice Called by the callback proxy after `execute`: charges the attributed owner, the float covers the rest.
    function pay(uint256 amount) external {
        if (msg.sender != callbackProxy) revert NotProxy();
        address user = _attributed();
        _attribute(address(0));
        uint256 free = float();
        uint256 charged;
        uint256 balance;
        if (user != address(0)) {
            uint256 b = budget[user];
            charged = b < amount ? b : amount;
            balance = b - charged;
            budget[user] = balance;
            totalBudgets -= charged;
        }
        uint256 fromFloat = amount - charged;
        if (fromFloat > free) fromFloat = free;
        if (user != address(0) && fromFloat != 0) owed[user] += fromFloat;
        emit Charged(user, amount, fromFloat, balance);
        (bool ok,) = callbackProxy.call{value: charged + fromFloat}("");
        if (!ok) revert TransferFailed();
    }

    function coverDebt() external {
        uint256 d = IProxyDebt(callbackProxy).debt(address(this));
        uint256 free = float();
        if (d > free) d = free;
        if (d == 0) revert NothingToCover();
        (bool ok,) = callbackProxy.call{value: d}("");
        if (!ok) revert TransferFailed();
    }

    receive() external payable {}

    function _attribute(address user) internal {
        bytes32 slot = ATTRIBUTION_SLOT;
        assembly ("memory-safe") {
            tstore(slot, user)
        }
    }

    function _attributed() internal view returns (address user) {
        bytes32 slot = ATTRIBUTION_SLOT;
        assembly ("memory-safe") {
            user := tload(slot)
        }
    }

    // ---------------------------------------------------------------- admin

    function setPaused(bool p) external {
        if (msg.sender != admin) revert NotAdmin();
        paused = p;
    }

    function setMinBond(uint256 wei_) external {
        if (msg.sender != admin) revert NotAdmin();
        minBond = wei_;
    }

    function setWatcher(address w) external {
        if (msg.sender != admin) revert NotAdmin();
        watcher = w;
    }
}
