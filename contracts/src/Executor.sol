// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";
import {ISubscriber} from "@uniswap/v4-periphery/src/interfaces/ISubscriber.sol";
import {PositionInfo} from "@uniswap/v4-periphery/src/libraries/PositionInfoLibrary.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";
import {IPayer} from "@reactive/src/interfaces/IPayer.sol";
import {
    Kinds,
    Reasons,
    Rule,
    RuleView,
    RuleInput,
    Permits,
    OpenInput,
    MoveInput,
    BridgeRoute,
    ExecState,
    Ctx,
    Ack,
    BudgetChanged,
    Charged,
    NotOwner,
    NotSelf,
    TransferFailed
} from "./Types.sol";
import {RuleBook} from "./libraries/RuleBook.sol";
import {ActionBook} from "./libraries/ActionBook.sol";
import {MoveBook} from "./libraries/MoveBook.sol";

interface IPositionNftView {
    function ownerOf(uint256 id) external view returns (address);
    function isApprovedForAll(address owner, address operator) external view returns (bool);
    function getApproved(uint256 id) external view returns (address);
}

interface IDebt {
    function debt(address contract_) external view returns (uint256);
}

/// @title Tsuneni Executor
/// @notice Holds users' rules and gas budgets on one chain and acts on their Uniswap v4 positions and tokens when
///         the Reactive Watcher calls back. Positions never leave the user's wallet: the user approves this
///         contract on the PositionManager, and every action takes out, swaps and re-mints with `owner = user`
///         inside one transaction. Each callback is paid for by the user whose rule it served: the user is kept in
///         transient storage during `execute` and charged when the callback proxy calls `pay`.
/// @dev Implements `IPayer` directly (reactive-lib-omni's `AbstractPayer.pay` is not virtual) and checks the
///      Watcher from storage (the library's `AbstractCallback` fixes it at deploy time). Never `depositTo` this
///      contract at the proxy: prepaid reserves would skip `pay()` and lose the per-user attribution. Rule
///      bookkeeping and actions live in two external libraries (`RuleBook`, `ActionBook`) that run in this
///      contract's storage, so it stays under the 24 KB limit.
contract Executor is IPayer, ISubscriber, IUnlockCallback {
    using StateLibrary for IPoolManager;

    /// @dev Gas kept back from the action so the outcome can always be acknowledged.
    uint256 public constant GAS_RESERVE = 60_000;
    /// @dev The callback proxy's own gas around a delivery (extra 80k + charge 50k + the failure event), used to
    ///      price the worst case of the call in hand.
    uint256 public constant PROXY_OVERHEAD = 150_000;

    bytes32 private constant ATTRIBUTION_SLOT = keccak256("tsuneni.executor.attributed-user");
    bytes32 private constant LOCK_SLOT = keccak256("tsuneni.executor.lock");

    IPositionManager public immutable posm;
    IPoolManager public immutable poolManager;
    IAllowanceTransfer public immutable permit2;
    address public immutable weth;
    address public immutable callbackProxy;
    /// @notice Across on this chain (cross-chain Moves leave and arrive through it).
    address public immutable spokePool;
    /// @notice Uniswap v3's position manager on this chain (v3 → v4 moves).
    address public immutable v3Npm;

    ExecState internal s;

    event CallbackRejected(address indexed rvmId, uint64 requestId);
    event WatcherSet(address watcher);
    event PausedSet(bool paused);
    event Claimed(address indexed user, address indexed token, uint256 amount);

    error NotProxy();
    error NotGuardian();
    error NotPoolManager();
    error Locked();
    error InsufficientBudget();
    error NothingToCover();
    error BadValue();
    error NotSpokePool();

    modifier nonReentrant() {
        bytes32 slot = LOCK_SLOT;
        bool locked;
        assembly ("memory-safe") {
            locked := tload(slot)
        }
        if (locked) revert Locked();
        assembly ("memory-safe") {
            tstore(slot, 1)
        }
        _;
        assembly ("memory-safe") {
            tstore(slot, 0)
        }
    }

    modifier onlySelf() {
        if (msg.sender != address(this)) revert NotSelf();
        _;
    }

    constructor(
        IPositionManager posm_,
        IAllowanceTransfer permit2_,
        address weth_,
        address callbackProxy_,
        address watcher_,
        address guardian_,
        address spokePool_,
        address v3Npm_
    ) payable {
        posm = posm_;
        poolManager = posm_.poolManager();
        permit2 = permit2_;
        weth = weth_;
        callbackProxy = callbackProxy_;
        spokePool = spokePool_;
        v3Npm = v3Npm_;
        s.owner = msg.sender;
        s.guardian = guardian_;
        s.watcher = watcher_;
        s.nextRuleId = 1;
    }

    function _ctx() internal view returns (Ctx memory) {
        return Ctx({posm: posm, pm: poolManager, permit2: permit2, weth: weth, spokePool: spokePool, v3Npm: v3Npm});
    }

    // ---------------------------------------------------------------- rules: user calls

    /// @notice Create rules, topping up the caller's budget with `msg.value`. Signatures in `p` are submitted
    ///         first (position approval, Permit2 allowances), so allowing and creating take one transaction.
    function createRules(RuleInput[] calldata inputs, Permits calldata p)
        external
        payable
        nonReentrant
        returns (uint256[] memory ids)
    {
        _permits(p);
        if (msg.value != 0) _credit(msg.sender, msg.value);
        ids = RuleBook.create(s, _ctx(), inputs, 0, bytes32(0), msg.sender);
    }

    /// @notice Mint a position and set its rules in one transaction. `msg.value` pays for native ETH in the
    ///         position (`o.amount0` when currency0 is ETH) and the rest tops up the budget.
    function openWithRules(OpenInput calldata o, RuleInput[] calldata inputs, Permits calldata p)
        external
        payable
        nonReentrant
        returns (uint256 tokenId, uint256[] memory ids)
    {
        _permits(p);
        uint256 nativeIn = Currency.unwrap(o.key.currency0) == address(0) ? o.amount0 : 0;
        if (msg.value < nativeIn) revert BadValue();
        tokenId = ActionBook.open(s, _ctx(), o, msg.sender, nativeIn);
        if (msg.value > nativeIn) _credit(msg.sender, msg.value - nativeIn);
        if (inputs.length != 0) ids = RuleBook.create(s, _ctx(), inputs, tokenId, bytes32(0), msg.sender);
    }

    /// @notice Move a Uniswap v3 position to v4 in one transaction (the v3 NFT approved to this contract first;
    ///         `min0`/`min1` bound what its liquidity returns), and set the new position's rules.
    function moveFromV3(
        uint256 v3TokenId,
        uint256 min0,
        uint256 min1,
        OpenInput calldata o,
        RuleInput[] calldata inputs,
        Permits calldata p
    ) external payable nonReentrant returns (uint256 tokenId, uint256[] memory ids) {
        _permits(p);
        if (msg.value != 0) _credit(msg.sender, msg.value);
        tokenId = MoveBook.fromV3(s, _ctx(), v3TokenId, min0, min1, o);
        if (inputs.length != 0) ids = RuleBook.create(s, _ctx(), inputs, tokenId, bytes32(0), msg.sender);
    }

    /// @notice On the destination chain of a cross-chain Move: register where it opens and the rules its new
    ///         position gets (they wait for it). `msg.value` tops up the budget here.
    function registerMove(bytes32 moveId, MoveInput calldata m, RuleInput[] calldata inputs, Permits calldata p)
        external
        payable
        nonReentrant
        returns (uint256[] memory ids)
    {
        _permits(p);
        if (msg.value != 0) _credit(msg.sender, msg.value);
        ids = MoveBook.register(s, _ctx(), moveId, m, inputs);
    }

    /// @notice Across's fill hook: `amount` of `tokenSent` has just been transferred here by the SpokePool. Never
    ///         reverts past the caller check: the move opens, or the tokens go to the owner.
    function handleV3AcrossMessage(address tokenSent, uint256 amount, address, bytes memory message)
        external
        nonReentrant
    {
        if (msg.sender != spokePool) revert NotSpokePool();
        MoveBook.arrive(s, _ctx(), tokenSent, amount, message);
    }

    function openArrival(bytes32 moveId, address owner_, address token, uint256 amount, int24 seen)
        external
        onlySelf
        returns (uint256)
    {
        return MoveBook.openArrival(s, _ctx(), moveId, owner_, token, amount, seen);
    }

    function updateRule(uint256 ruleId, RuleInput calldata input) external nonReentrant {
        RuleBook.update(s, _ctx(), ruleId, input);
    }

    /// @notice Pause or resume a rule (version + 1, so a callback for the old one skips).
    function setRuleActive(uint256 ruleId, bool active) external nonReentrant {
        RuleBook.setActive(s, _ctx(), ruleId, active);
    }

    function deleteRules(uint256[] calldata ids) external nonReentrant {
        RuleBook.remove(s, _ctx(), ids);
    }

    /// @notice Replace rules in one step (an exit is never off between two signatures): deletes `oldIds`, then
    ///         creates `inputs` as `createRules` does.
    function replaceRules(uint256[] calldata oldIds, RuleInput[] calldata inputs)
        external
        payable
        nonReentrant
        returns (uint256[] memory ids)
    {
        RuleBook.remove(s, _ctx(), oldIds);
        if (msg.value != 0) _credit(msg.sender, msg.value);
        ids = RuleBook.create(s, _ctx(), inputs, 0, bytes32(0), msg.sender);
    }

    /// @notice Protection on a copied position or a copied buy, for its follower: only the CopyExecutor, which just
    ///         opened that position (or bought those tokens) for `owner` in this transaction. The rules are the
    ///         owner's own from then on (pause, edit, delete), checked as any rule (the position must be theirs).
    function createFor(address owner_, RuleInput[] calldata inputs) external returns (uint256[] memory ids) {
        if (msg.sender != s.copyExecutor || s.copyExecutor == address(0)) revert NotOwner();
        ids = RuleBook.create(s, _ctx(), inputs, 0, bytes32(0), owner_);
    }

    /// @notice Start stopped, auto-paused or expiring rules again, with a new expiry (0 = never).
    function renewRules(uint256[] calldata ids, uint48 expiresAt) external nonReentrant {
        RuleBook.renew(s, _ctx(), ids, expiresAt);
    }

    /// @notice Moves your rules' expiry only (same version and status): what the app does on each visit for a test
    ///         wallet, without unpausing anything or disturbing an action in flight.
    function renewExpiry(uint256[] calldata ids, uint48 expiresAt) external nonReentrant {
        RuleBook.renewExpiry(s, _ctx(), ids, expiresAt);
    }

    /// @notice Carry your rules from a position to the one that replaced it elsewhere (same pool).
    function moveRules(uint256 fromTokenId, uint256 toTokenId) external nonReentrant {
        RuleBook.moveRules(s, _ctx(), fromTokenId, toTokenId);
    }

    /// @notice Re-emit rules so a new or rebuilt Watcher can mirror them. Anyone may call it.
    function reannounce(uint256[] calldata ids) external nonReentrant {
        RuleBook.reannounce(s, _ctx(), ids);
    }

    /// @notice Run your rule's action now, yourself (no Reactive call, no budget). `force` skips the trigger
    ///         ("act now"); without it the trigger must hold ("retry now"). `expectedTick` is the action pool's
    ///         price you saw, checked against the rule's drift bound.
    function actNow(uint256 ruleId, bool force, int24 expectedTick) external nonReentrant {
        Rule storage r = s.rules[ruleId];
        if (r.owner != msg.sender) revert NotOwner();
        _run(0, ruleId, r.v.tokenId, expectedTick, expectedTick, r.v.ref, true, force);
    }

    // ---------------------------------------------------------------- positions: owner calls

    /// @notice Move a position to a new range (with `swap`, rebalanced around the price: "re-centre"), carrying
    ///         its rules to the new position.
    function moveRange(
        uint256 tokenId,
        int24 lower,
        int24 upper,
        bool swap,
        uint16 slippageBps,
        int24 expectedTick,
        int24 maxDrift
    ) external nonReentrant returns (uint256 newTokenId) {
        return ActionBook.moveRange(s, _ctx(), tokenId, lower, upper, swap, slippageBps, expectedTick, maxDrift);
    }

    /// @notice Close a position into your wallet, as both tokens or one (`payout`), and stop its rules.
    function closePosition(uint256 tokenId, uint8 payout, uint16 slippageBps, int24 expectedTick, int24 maxDrift)
        external
        nonReentrant
    {
        ActionBook.close(s, _ctx(), tokenId, payout, slippageBps, expectedTick, maxDrift);
    }

    /// @notice Leave cleanly: delete every rule, send the whole budget and any kept ETH to `to`, forgive what's owed.
    function leave(address to) external nonReentrant {
        RuleBook.removeAll(s, _ctx());
        uint256 b = s.budget[msg.sender];
        s.budget[msg.sender] = 0;
        s.totalBudgets -= b;
        s.owed[msg.sender] = 0; // the float absorbs it
        ++s.epoch[msg.sender]; // moves registered before leaving now arrive to the wallet
        uint256 kept = s.claimable[msg.sender][address(0)];
        s.claimable[msg.sender][address(0)] = 0;
        s.totalClaimableEth -= kept;
        emit BudgetChanged(msg.sender, 0, 0);
        _sendEth(to, b + kept);
    }

    function _permits(Permits calldata p) internal {
        if (p.nftSig.length != 0) {
            // tolerate a signature someone already submitted: the approval stands either way
            try posm.permitForAll(msg.sender, address(this), true, p.nftDeadline, p.nftNonce, p.nftSig) {} catch {}
        }
        if (p.batchSig.length != 0) {
            try permit2.permit(msg.sender, p.batch, p.batchSig) {} catch {}
        }
    }

    // ---------------------------------------------------------------- budgets

    function topUp() external payable {
        _credit(msg.sender, msg.value);
    }

    /// @notice Anyone can fund anyone's budget (the test-funds route uses this); only the user can withdraw it.
    function topUpFor(address user) external payable {
        _credit(user, msg.value);
    }

    /// @notice Always works, including while paused. `to` lets a wallet that can't take ETH send it elsewhere.
    function withdraw(uint256 amount, address to) external nonReentrant {
        uint256 b = s.budget[msg.sender];
        if (amount > b) revert InsufficientBudget();
        s.budget[msg.sender] = b - amount;
        s.totalBudgets -= amount;
        emit BudgetChanged(msg.sender, b - amount, s.owed[msg.sender]);
        _sendEth(to, amount);
    }

    /// @notice Take a payout your wallet refused earlier (ETH is `token = address(0)`), to `to`.
    function claim(address token, address to) external nonReentrant {
        uint256 amount = s.claimable[msg.sender][token];
        s.claimable[msg.sender][token] = 0;
        if (token == address(0)) {
            s.totalClaimableEth -= amount;
            _sendEth(to, amount);
        } else {
            Currency.wrap(token).transfer(to, amount);
        }
        emit Claimed(msg.sender, token, amount);
    }

    function _credit(address user, uint256 amount) internal {
        uint256 o = s.owed[user];
        if (o != 0) {
            uint256 repay = amount < o ? amount : o;
            s.owed[user] = o - repay;
            amount -= repay; // repaid into the float
        }
        s.budget[user] += amount;
        s.totalBudgets += amount;
        emit BudgetChanged(user, s.budget[user], s.owed[user]);
    }

    function _sendEth(address to, uint256 amount) internal {
        if (amount == 0) return;
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    /// @notice ETH held beyond users' budgets and kept payouts: the house float that pays for callbacks no user
    ///         can be charged for.
    function float() public view returns (uint256) {
        return address(this).balance - s.totalBudgets - s.totalClaimableEth;
    }

    // ---------------------------------------------------------------- the callback

    /// @notice Called by the callback proxy for a request from the Watcher. Never reverts on a check: every
    ///         outcome is acknowledged with the request's id, and the rule's owner is attributed before any check
    ///         that can fail on their account, so `pay` charges them (our own pause is paid by the float).
    /// @param rvmId Injected by Reactive with the requesting contract's address (the payload carries a placeholder).
    /// @param triggerTick The trigger pool's tick the Watcher saw (the only price a cross-chain trigger has).
    /// @param actionTick The action pool's tick the Watcher last saw: the live tick may drift from it by `maxDrift`.
    /// @param bestTick A trailing rule's best tick since it was saved, as the Watcher tracked it.
    function execute(
        address rvmId,
        uint64 requestId,
        uint256 ruleId,
        uint32 version,
        uint256 tokenId,
        int24 triggerTick,
        int24 actionTick,
        int24 bestTick
    ) external nonReentrant {
        if (msg.sender != callbackProxy) revert NotProxy();
        _attribute(address(0));
        if (rvmId != s.watcher) {
            emit CallbackRejected(rvmId, requestId);
            return;
        }
        if (s.seenRequest[requestId]) return _ack(requestId, ruleId, Kinds.SKIPPED, Reasons.DUPLICATE, tokenId);
        s.seenRequest[requestId] = true;
        if (s.paused) return _ack(requestId, ruleId, Kinds.SKIPPED, Reasons.PAUSED, tokenId);
        Rule storage r = s.rules[ruleId];
        _attribute(r.owner);
        if (r.v.version != version && r.v.status == Kinds.ACTIVE) {
            return _ack(requestId, ruleId, Kinds.SKIPPED, Reasons.RULE_CHANGED, tokenId);
        }
        _run(requestId, ruleId, tokenId, triggerTick, actionTick, bestTick, false, false);
    }

    function _run(
        uint64 requestId,
        uint256 ruleId,
        uint256 tokenId,
        int24 triggerTick,
        int24 actionTick,
        int24 bestTick,
        bool manual,
        bool force
    ) internal {
        Rule storage r = s.rules[ruleId];
        RuleView storage v = r.v;
        uint8 reason = _gate(r, tokenId, manual);
        if (reason != 0) return _ack(requestId, ruleId, Kinds.SKIPPED, reason, tokenId);

        (, int24 tick,,) = poolManager.getSlot0(PoolId.wrap(v.actionPool));
        if (_dist(tick, actionTick) > v.maxDrift) return _ack(requestId, ruleId, Kinds.SKIPPED, Reasons.DRIFT, tokenId);
        if (!force) {
            reason = _triggerHolds(v, tick, triggerTick, bestTick);
            if (reason != 0) return _ack(requestId, ruleId, Kinds.SKIPPED, reason, tokenId);
        }
        if (!manual && Kinds.isRecurring(v.trigger, v.action)) {
            uint32 today = uint32(block.timestamp / 1 days); // UTC day; timestamps, never block counts (R3)
            if (r.day == today && r.doneToday >= v.maxPerDay) {
                return _ack(requestId, ruleId, Kinds.SKIPPED, Reasons.DAILY_CAP, tokenId);
            }
        }
        if (gasleft() <= GAS_RESERVE * 2) return _ack(requestId, ruleId, Kinds.FAILED, Reasons.OUT_OF_GAS, tokenId);
        try this.act{gas: gasleft() - GAS_RESERVE}(ruleId, tick, bestTick) returns (uint8 status, uint8 why) {
            _ack(requestId, ruleId, status, why, tokenId);
        } catch {
            _ack(requestId, ruleId, Kinds.FAILED, Reasons.ACTION_REVERTED, tokenId);
        }
    }

    /// @dev The checks that need no price: state, version, position, expiry, budget, ownership and permission.
    ///      A position that changed hands, closed or lost its permission stops its rules here.
    function _gate(Rule storage r, uint256 tokenId, bool manual) internal returns (uint8) {
        RuleView storage v = r.v;
        uint8 st = v.status;
        if (st != Kinds.ACTIVE && !(manual && st == Kinds.PAUSED)) return Reasons.RULE_INACTIVE;
        if (v.tokenId != tokenId) return Reasons.RULE_MOVED;
        if (v.expiresAt != 0 && block.timestamp > v.expiresAt) return Reasons.EXPIRED;
        // the owner's gas ceiling first: above it the action waits for a cheaper moment (charged like any skip)
        if (!manual && v.maxGasPrice != 0 && tx.gasprice > v.maxGasPrice) return Reasons.GAS_TOO_HIGH;
        if (!manual && s.budget[r.owner] < _worstFee()) return Reasons.BUDGET_EMPTY;
        if (!Kinds.isPositionAction(v.action)) return 0;
        uint8 reason = _ownsAndAllowed(r.owner, tokenId);
        // closed or no longer allowed: every rule on it stops; sold: only the former owner's rules stop
        if (reason != 0) RuleBook.stopPosition(s, _ctx(), tokenId, reason, reason == Reasons.NOT_OWNER, 0);
        return reason;
    }

    /// @dev The most this delivery can cost, twice over (the proxy adds an L1 data fee on rollups): every gas the
    ///      call still has plus the proxy's overhead, at the price the proxy charges. A budget below it skips, so
    ///      a full action is never paid by the float.
    function _worstFee() internal view returns (uint256) {
        uint256 price = tx.gasprice > block.basefee ? tx.gasprice : block.basefee;
        return 2 * (gasleft() + PROXY_OVERHEAD) * price * 11 / 10;
    }

    function _ownsAndAllowed(address user, uint256 tokenId) internal view returns (uint8) {
        IPositionNftView nft = IPositionNftView(address(posm));
        try nft.ownerOf(tokenId) returns (address holder) {
            if (holder != user) return Reasons.NOT_OWNER;
        } catch {
            return Reasons.POSITION_CLOSED;
        }
        if (!nft.isApprovedForAll(user, address(this)) && nft.getApproved(tokenId) != address(this)) {
            return Reasons.NOT_ALLOWED;
        }
        return 0;
    }

    /// @dev Re-checks the trigger: on the live price when the trigger pool is on this chain, else on the tick the
    ///      Watcher saw (it is the only authority for another chain's price). Schedules check the interval.
    function _triggerHolds(RuleView storage v, int24 tick, int24 triggerTick, int24 bestTick)
        internal
        view
        returns (uint8)
    {
        uint8 trigger = v.trigger;
        if (Kinds.needsInterval(trigger, v.action) && block.timestamp < uint256(v.lastAt) + v.interval) {
            return Reasons.NOT_YET;
        }
        int24 t = triggerTick;
        int24 best = bestTick;
        if (v.triggerChainId == block.chainid) {
            t = tick;
            if (v.triggerPool != v.actionPool) (, t,,) = poolManager.getSlot0(PoolId.wrap(v.triggerPool));
            // the best can't be worse than where the trail started
            int24 ref = v.ref;
            if (v.trail > 0 ? best < ref : best > ref) best = ref;
        }
        bool holds = Kinds.triggered(trigger, t, v.lower, v.upper, v.buffer, v.below, v.above, v.trail, best);
        if (!holds) return Reasons.PRICE_RETURNED;
        // a second pool of the same pair, read live: one pool pushed alone (a thin pool, a flash move) doesn't act
        if (v.checkPool != bytes32(0)) {
            (, int24 ct,,) = poolManager.getSlot0(PoolId.wrap(v.checkPool));
            if (_dist(ct, t) > v.agreeTicks) return Reasons.NO_AGREEMENT;
        }
        return 0;
    }

    /// @notice The action itself, as one external self-call so a failure anywhere rolls all of it back. `aux` is
    ///         the trailing best, or for a Move the target pool's tick the Watcher saw.
    function act(uint256 ruleId, int24 tick, int24 aux) external onlySelf returns (uint8 status, uint8 reason) {
        if (s.rules[ruleId].v.action >= Kinds.MOVE) return MoveBook.act(s, _ctx(), ruleId, tick, aux);
        return ActionBook.act(s, _ctx(), ruleId, tick);
    }

    /// @notice One swap as its own self-call, so an exit can catch a failed swap and still pay out.
    function swapStep(PoolKey calldata key, bool zeroForOne, uint256 amountIn, uint16 slippageBps)
        external
        onlySelf
        returns (uint256 spent, uint256 out)
    {
        return ActionBook.swapNow(_ctx(), key, zeroForOne, amountIn, slippageBps);
    }

    /// @notice The PoolManager calls back here for the swaps this contract starts (no one else can make it).
    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        return ActionBook.onUnlock(poolManager, data);
    }

    function _ack(uint64 requestId, uint256 ruleId, uint8 status, uint8 reason, uint256 tokenId) internal {
        emit Ack(requestId, ruleId, status, reason, tokenId);
    }

    function _dist(int24 a, int24 b) internal pure returns (int24) {
        return a > b ? a - b : b - a;
    }

    // ---------------------------------------------------------------- paying the callback proxy

    /// @notice Called by the callback proxy after `execute` with the debt to settle. Charges the attributed user's
    ///      budget; what their budget can't cover is paid by the float and recorded as owed. It never spends ETH
    ///      that backs other users' budgets or kept payouts: if the float is short, the rest stays as debt at the
    ///      proxy until the float is refilled and `coverDebt` runs.
    function pay(uint256 amount) external {
        if (msg.sender != callbackProxy) revert NotProxy();
        address user = _attributed();
        _attribute(address(0));
        uint256 free = float();
        uint256 charged;
        uint256 balance;
        if (user != address(0)) {
            uint256 b = s.budget[user];
            charged = b < amount ? b : amount;
            balance = b - charged;
            s.budget[user] = balance;
            s.totalBudgets -= charged;
        }
        uint256 fromFloat = amount - charged;
        if (fromFloat > free) fromFloat = free;
        if (user != address(0) && fromFloat != 0) s.owed[user] += fromFloat;
        emit Charged(user, amount, fromFloat, balance); // one event: pay() runs under the proxy's 50k gas cap
        (bool ok,) = callbackProxy.call{value: charged + fromFloat}("");
        if (!ok) revert TransferFailed();
    }

    /// @notice Settles debt at the callback proxy from the float (never from budgets). Anyone may call it.
    function coverDebt() external {
        uint256 d = IDebt(callbackProxy).debt(address(this));
        uint256 free = float();
        if (d > free) d = free;
        if (d == 0) revert NothingToCover();
        (bool ok,) = callbackProxy.call{value: d}("");
        if (!ok) revert TransferFailed();
    }

    receive() external payable {} // the house float, WETH unwraps, PoolManager and PositionManager payouts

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

    function _locked() internal view returns (bool locked) {
        bytes32 slot = LOCK_SLOT;
        assembly ("memory-safe") {
            locked := tload(slot)
        }
    }

    // ---------------------------------------------------------------- PositionManager notifications

    /// @notice Positions with rules subscribe this contract, so a position closed or sold elsewhere stops its
    ///         rules at once. These never revert (a revert would block the owner's own transaction) and do
    ///         nothing while this contract is itself acting.
    function notifySubscribe(uint256, bytes memory) external view {
        if (msg.sender != address(posm)) revert NotSelf();
    }

    function notifyUnsubscribe(uint256 tokenId) external {
        if (msg.sender != address(posm) || _locked()) return;
        try this.stopPosition(tokenId, Reasons.NOT_OWNER, true) {} catch {} // only if it changed hands
    }

    function notifyBurn(uint256 tokenId, address, PositionInfo, uint256, BalanceDelta) external {
        if (msg.sender != address(posm) || _locked()) return;
        try this.stopPosition(tokenId, Reasons.POSITION_CLOSED, false) {} catch {}
    }

    function notifyModifyLiquidity(uint256, int256, BalanceDelta) external {}

    function stopPosition(uint256 tokenId, uint8 reason, bool onlyFormer) external onlySelf {
        RuleBook.stopPosition(s, _ctx(), tokenId, reason, onlyFormer, 0);
    }

    // ---------------------------------------------------------------- views

    function getRule(uint256 ruleId)
        external
        view
        returns (address owner_, uint16 doneToday, uint32 day, RuleView memory rule)
    {
        Rule storage r = s.rules[ruleId];
        return (r.owner, r.doneToday, r.day, r.v);
    }

    function rulesOf(address user) external view returns (uint256[] memory) {
        return s.byOwner[user];
    }

    function rulesOn(uint256 tokenId) external view returns (uint256[] memory) {
        return s.byPosition[tokenId];
    }

    function budget(address user) external view returns (uint256) {
        return s.budget[user];
    }

    function owed(address user) external view returns (uint256) {
        return s.owed[user];
    }

    function claimable(address user, address token) external view returns (uint256) {
        return s.claimable[user][token];
    }

    function totalBudgets() external view returns (uint256) {
        return s.totalBudgets;
    }

    function seenRequest(uint64 requestId) external view returns (bool) {
        return s.seenRequest[requestId];
    }

    function nextRuleId() external view returns (uint256) {
        return s.nextRuleId;
    }

    function owner() external view returns (address) {
        return s.owner;
    }

    function watcher() external view returns (address) {
        return s.watcher;
    }

    function paused() external view returns (bool) {
        return s.paused;
    }

    // ---------------------------------------------------------------- admin

    function setWatcher(address watcher_) external {
        if (msg.sender != s.owner) revert NotOwner();
        s.watcher = watcher_;
        emit WatcherSet(watcher_);
    }

    /// @notice The CopyExecutor on this chain, the only caller of `createFor`.
    function setCopyExecutor(address copyExecutor_) external {
        if (msg.sender != s.owner) revert NotOwner();
        s.copyExecutor = copyExecutor_;
    }

    /// @notice The Executor on another chain (the recipient of cross-chain Moves to it).
    function setPeer(uint256 chainId, address executor) external {
        if (msg.sender != s.owner) revert NotOwner();
        s.peers[chainId] = executor;
    }

    /// @notice A bridge route the relayers fill: `token` here arrives as `outToken` on `chainId`, within limits.
    function setRoute(uint256 chainId, address token, address outToken, uint128 min, uint128 max) external {
        if (msg.sender != s.owner) revert NotOwner();
        s.routes[chainId][token] = BridgeRoute(outToken, min, max);
    }

    function route(uint256 chainId, address token) external view returns (BridgeRoute memory) {
        return s.routes[chainId][token];
    }

    function peer(uint256 chainId) external view returns (address) {
        return s.peers[chainId];
    }

    function moveOf(bytes32 moveId)
        external
        view
        returns (address owner_, uint8 state, address token, uint256 minAmount, bytes32 pool, uint256[] memory rules)
    {
        return (
            s.moves[moveId].owner,
            s.moves[moveId].state,
            s.moves[moveId].token,
            s.moves[moveId].minAmount,
            s.moves[moveId].pool,
            s.moves[moveId].rules
        );
    }

    /// @notice The guardian pause stops actions only; withdrawals, claims and leaving always work.
    function setPaused(bool paused_) external {
        if (msg.sender != s.guardian && msg.sender != s.owner) revert NotGuardian();
        s.paused = paused_;
        emit PausedSet(paused_);
    }

    /// @notice The owner can take float only, never users' budgets or kept payouts.
    function withdrawFloat(uint256 amount, address to) external {
        if (msg.sender != s.owner) revert NotOwner();
        if (amount > float()) revert InsufficientBudget();
        _sendEth(to, amount);
    }
}
