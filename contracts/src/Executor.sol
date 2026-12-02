// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";
import {Actions} from "@uniswap/v4-periphery/src/libraries/Actions.sol";
import {LiquidityAmounts} from "@uniswap/v4-periphery/src/libraries/LiquidityAmounts.sol";
import {PositionInfo, PositionInfoLibrary} from "@uniswap/v4-periphery/src/libraries/PositionInfoLibrary.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {SqrtPriceMath} from "@uniswap/v4-core/src/libraries/SqrtPriceMath.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";
import {IPayer} from "@reactive/src/interfaces/IPayer.sol";

interface IERC20Min {
    function balanceOf(address) external view returns (uint256);
    function transfer(address, uint256) external returns (bool);
    function approve(address, uint256) external returns (bool);
}

interface IERC721View {
    function ownerOf(uint256 id) external view returns (address);
    function isApprovedForAll(address owner, address operator) external view returns (bool);
    function getApproved(uint256 id) external view returns (address);
}

/// @title Tsuneni Executor
/// @notice Holds users' rules and gas budgets on one chain, and acts on their Uniswap v4 positions when the
///         Reactive Watcher calls back. Positions never leave the user's wallet: the user approves this contract
///         on the PositionManager, and a re-range burns the position and mints the new one with `owner = user`
///         inside one transaction. Each callback is paid for by the user whose rule it served: the user is kept
///         in transient storage during `execute` and charged when the callback proxy calls `pay`.
/// @dev Implements `IPayer` directly (reactive-lib-omni's `AbstractPayer.pay` is not virtual), and checks the
///      Watcher from storage (the library's `AbstractCallback` fixes it at deploy time). Never `depositTo` this
///      contract at the proxy: prepaid reserves would skip `pay()` and lose the per-user attribution.
contract Executor is IPayer {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;
    using PositionInfoLibrary for PositionInfo;

    // ---------------------------------------------------------------- constants

    uint8 public constant KIND_KEEP_IN_RANGE = 1;

    uint8 public constant STATUS_DONE = 0;
    uint8 public constant STATUS_SKIPPED = 1;
    uint8 public constant STATUS_FAILED = 2;

    uint8 public constant REASON_NONE = 0;
    uint8 public constant REASON_RULE_INACTIVE = 1;
    uint8 public constant REASON_RULE_CHANGED = 2;
    uint8 public constant REASON_RULE_MOVED = 3;
    uint8 public constant REASON_PAUSED = 4;
    uint8 public constant REASON_BUDGET_EMPTY = 5;
    uint8 public constant REASON_NOT_OWNER = 6;
    uint8 public constant REASON_NOT_ALLOWED = 7;
    uint8 public constant REASON_DRIFT = 8;
    uint8 public constant REASON_PRICE_RETURNED = 9;
    uint8 public constant REASON_RANGE_INVALID = 10;
    uint8 public constant REASON_ACTION_REVERTED = 11;
    uint8 public constant REASON_DUPLICATE = 12;
    uint8 public constant REASON_OUT_OF_GAS = 13;
    uint8 public constant REASON_ALREADY_PLACED = 14;
    uint8 public constant REASON_DAILY_CAP = 15;

    uint16 public constant DEFAULT_MAX_PER_DAY = 6;

    /// @dev Gas kept back from the action so the outcome can always be recorded and acknowledged.
    uint256 public constant GAS_RESERVE = 60_000;
    /// @dev A budget below this can't pay for a callback; the Watcher shouldn't call, and the Executor skips.
    uint256 public constant MIN_BUDGET = 1;
    uint16 public constant MAX_SLIPPAGE_BPS = 5_000;

    bytes32 private constant ATTRIBUTION_SLOT = keccak256("tsuneni.executor.attributed-user");

    // ---------------------------------------------------------------- immutables and settings

    IPositionManager public immutable posm;
    IPoolManager public immutable poolManager;
    IAllowanceTransfer public immutable permit2;
    address public immutable callbackProxy;

    address public owner;
    address public guardian;
    /// @notice The Reactive contract whose callbacks are trusted (the injected `rvmId`). Mutable so a redeployed
    ///         Watcher doesn't strand this Executor.
    address public watcher;
    bool public paused;

    // ---------------------------------------------------------------- rules

    struct Rule {
        address owner;
        uint32 version;
        uint8 kind;
        bool active;
        uint16 slippageBps;
        int24 maxDrift;
        /// @dev Keep in range acts only when the price is this many ticks past the range edge.
        int24 buffer;
        uint16 maxPerDay;
        uint16 doneToday;
        uint32 day;
        uint256 tokenId;
    }

    struct RuleInput {
        uint8 kind;
        uint256 tokenId;
        int24 maxDrift;
        uint16 slippageBps;
        int24 buffer; // 0 = one tick spacing
        uint16 maxPerDay; // 0 = DEFAULT_MAX_PER_DAY
    }

    struct PermitForAll {
        uint256 deadline;
        uint256 nonce;
        bytes signature;
    }

    mapping(uint256 => Rule) public rules;
    uint256 public nextRuleId = 1;

    // ---------------------------------------------------------------- budgets

    mapping(address => uint256) public budget;
    mapping(address => uint256) public owed;
    uint256 public totalBudgets;
    mapping(uint64 => bool) public seenRequest;

    // ---------------------------------------------------------------- events

    /// @notice The Watcher mirrors rules from this one event: the rule as it now stands plus the pool's tick, so a
    ///         rule saved while the price is already past its trigger acts at once.
    event RuleSaved(
        uint256 indexed ruleId,
        address indexed owner,
        bytes32 indexed poolId,
        uint32 version,
        uint8 kind,
        bool active,
        uint256 tokenId,
        int24 tickLower,
        int24 tickUpper,
        int24 currentTick,
        int24 maxDrift,
        int24 buffer,
        uint16 maxPerDay
    );
    /// @notice One per delivered callback, whatever the outcome; the Watcher clears in-flight on it.
    event Ack(
        uint64 indexed requestId,
        uint256 indexed ruleId,
        uint8 status,
        uint8 reason,
        uint256 tokenId,
        int24 tickLower,
        int24 tickUpper
    );
    event Lineage(uint256 indexed ruleId, uint256 indexed oldTokenId, uint256 indexed newTokenId);
    event Returned(uint256 indexed ruleId, address indexed user, uint256 amount0, uint256 amount1);
    /// @notice Every change to a budget, with the new balance (the Watcher's budget mirror reads it).
    event BudgetChanged(address indexed user, uint256 balance, uint256 owed);
    /// @notice Each payment to the proxy: who was charged, how much came from the float, and the new balance.
    event Charged(address indexed user, uint256 amount, uint256 fromFloat, uint256 balance);
    event CallbackRejected(address indexed rvmId, uint64 requestId);
    event WatcherSet(address watcher);
    event PausedSet(bool paused);

    // ---------------------------------------------------------------- errors

    error NotOwner();
    error NotGuardian();
    error NotProxy();
    error NotSelf();
    error NotPositionOwner();
    error UnknownKind();
    error BadSlippage();
    error InsufficientBudget();
    error TransferFailed();
    error NoLiquidity();
    error NothingToCover();
    error BadBuffer();

    constructor(
        IPositionManager posm_,
        IAllowanceTransfer permit2_,
        address callbackProxy_,
        address watcher_,
        address guardian_
    ) payable {
        posm = posm_;
        poolManager = posm_.poolManager();
        permit2 = permit2_;
        callbackProxy = callbackProxy_;
        watcher = watcher_;
        owner = msg.sender;
        guardian = guardian_;
    }

    // ---------------------------------------------------------------- rules: user calls

    /// @notice Create one or more rules, topping up the caller's budget with `msg.value`. If `permit.signature`
    ///         is set, the caller's `permitForAll` signature is submitted first, so allowing and creating happen in
    ///         one transaction.
    function createRules(RuleInput[] calldata inputs, PermitForAll calldata permit)
        external
        payable
        returns (uint256[] memory ids)
    {
        if (permit.signature.length != 0) {
            posm.permitForAll(msg.sender, address(this), true, permit.deadline, permit.nonce, permit.signature);
        }
        if (msg.value != 0) _credit(msg.sender, msg.value);
        ids = new uint256[](inputs.length);
        for (uint256 i; i < inputs.length; ++i) {
            ids[i] = _createRule(inputs[i]);
        }
    }

    function _createRule(RuleInput calldata input) internal returns (uint256 ruleId) {
        if (input.kind != KIND_KEEP_IN_RANGE) revert UnknownKind();
        if (input.slippageBps > MAX_SLIPPAGE_BPS) revert BadSlippage();
        if (IERC721View(address(posm)).ownerOf(input.tokenId) != msg.sender) revert NotPositionOwner();
        if (input.buffer < 0) revert BadBuffer();
        (PoolKey memory key,) = posm.getPoolAndPositionInfo(input.tokenId);
        ruleId = nextRuleId++;
        rules[ruleId] = Rule({
            owner: msg.sender,
            version: 1,
            kind: input.kind,
            active: true,
            slippageBps: input.slippageBps,
            maxDrift: input.maxDrift,
            buffer: input.buffer == 0 ? key.tickSpacing : input.buffer,
            maxPerDay: input.maxPerDay == 0 ? DEFAULT_MAX_PER_DAY : input.maxPerDay,
            doneToday: 0,
            day: 0,
            tokenId: input.tokenId
        });
        _emitRule(ruleId);
    }

    /// @notice Pause or resume a rule. Any change bumps the version, so a callback for the old one skips.
    function setRuleActive(uint256 ruleId, bool active) external {
        Rule storage r = rules[ruleId];
        if (r.owner != msg.sender) revert NotOwner();
        r.active = active;
        ++r.version;
        _emitRule(ruleId);
    }

    /// @notice Re-emit rules so a new or rebuilt Watcher can mirror them.
    function reannounce(uint256[] calldata ruleIds) external {
        for (uint256 i; i < ruleIds.length; ++i) {
            if (rules[ruleIds[i]].owner != address(0)) _emitRule(ruleIds[i]);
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

    /// @notice Always works, including while paused.
    function withdraw(uint256 amount) external {
        uint256 b = budget[msg.sender];
        if (amount > b) revert InsufficientBudget();
        budget[msg.sender] = b - amount;
        totalBudgets -= amount;
        emit BudgetChanged(msg.sender, b - amount, owed[msg.sender]);
        (bool ok,) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    function _credit(address user, uint256 amount) internal {
        uint256 o = owed[user];
        if (o != 0) {
            uint256 repay = amount < o ? amount : o;
            owed[user] = o - repay;
            amount -= repay; // repaid into the float
        }
        budget[user] += amount;
        totalBudgets += amount;
        emit BudgetChanged(user, budget[user], owed[user]);
    }

    /// @notice ETH held beyond users' budgets: the house float that pays for callbacks no user can be charged for.
    function float() public view returns (uint256) {
        return address(this).balance - totalBudgets;
    }

    // ---------------------------------------------------------------- the callback

    /// @notice Called by the callback proxy for a request from the Watcher. Never reverts on a check: every
    ///         outcome is acknowledged, and the acting user is attributed before every return so `pay` charges them.
    /// @param rvmId Injected by Reactive with the requesting contract's address (the payload carries a placeholder).
    function execute(
        address rvmId,
        uint64 requestId,
        uint256 ruleId,
        uint32 version,
        uint256 tokenId,
        int24 triggerTick
    ) external {
        if (msg.sender != callbackProxy) revert NotProxy();
        _attribute(address(0));
        if (rvmId != watcher) {
            emit CallbackRejected(rvmId, requestId);
            return;
        }
        if (seenRequest[requestId]) {
            emit Ack(requestId, ruleId, STATUS_SKIPPED, REASON_DUPLICATE, tokenId, 0, 0);
            return;
        }
        seenRequest[requestId] = true;

        Rule storage r = rules[ruleId];
        address user = r.owner;
        if (paused) return _skip(requestId, ruleId, tokenId, REASON_PAUSED); // our pause: the float pays
        _attribute(user);
        if (user == address(0) || !r.active) return _skip(requestId, ruleId, tokenId, REASON_RULE_INACTIVE);
        if (r.version != version) return _skip(requestId, ruleId, tokenId, REASON_RULE_CHANGED);
        if (r.tokenId != tokenId) return _skip(requestId, ruleId, tokenId, REASON_RULE_MOVED);
        if (budget[user] < MIN_BUDGET) return _skip(requestId, ruleId, tokenId, REASON_BUDGET_EMPTY);

        if (!_ownsAndAllowed(user, tokenId, ruleId)) return;

        (PoolKey memory key, PositionInfo info) = posm.getPoolAndPositionInfo(tokenId);
        (, int24 tick,,) = poolManager.getSlot0(key.toId());
        int24 drift = tick > triggerTick ? tick - triggerTick : triggerTick - tick;
        if (drift > r.maxDrift) return _skip(requestId, ruleId, tokenId, REASON_DRIFT);
        int24 lower = info.tickLower();
        int24 upper = info.tickUpper();
        // Act only when the price is past the edge by more than the buffer (a swap-free re-range leaves the price
        // within one tick spacing of the new range, so this is also what stops it re-triggering itself).
        if (tick >= lower - r.buffer && tick < upper + r.buffer) {
            return _skip(requestId, ruleId, tokenId, REASON_PRICE_RETURNED);
        }

        (int24 newLower, int24 newUpper, bool ok) = _swapFreeRange(tick, upper - lower, key.tickSpacing, tick < lower);
        if (!ok) return _skip(requestId, ruleId, tokenId, REASON_RANGE_INVALID);
        if (newLower == lower && newUpper == upper) return _skip(requestId, ruleId, tokenId, REASON_ALREADY_PLACED);

        uint32 today = uint32(block.timestamp / 1 days); // UTC day; timestamps, never block counts (R3)
        if (r.day != today) {
            r.day = today;
            r.doneToday = 0;
        }
        if (r.doneToday >= r.maxPerDay) return _skip(requestId, ruleId, tokenId, REASON_DAILY_CAP);

        if (gasleft() <= GAS_RESERVE * 2) return _fail(requestId, ruleId, tokenId, lower, upper, REASON_OUT_OF_GAS);
        try this.reRange{gas: gasleft() - GAS_RESERVE}(ruleId, user, tokenId, key, newLower, newUpper, r.slippageBps)
        returns (uint256 newTokenId) {
            r.tokenId = newTokenId;
            ++r.doneToday;
            emit Lineage(ruleId, tokenId, newTokenId);
            emit Ack(requestId, ruleId, STATUS_DONE, REASON_NONE, newTokenId, newLower, newUpper);
            _emitRule(ruleId);
        } catch {
            _fail(requestId, ruleId, tokenId, lower, upper, REASON_ACTION_REVERTED);
        }
    }

    function _ownsAndAllowed(address user, uint256 tokenId, uint256 ruleId) internal returns (bool) {
        IERC721View nft = IERC721View(address(posm));
        uint8 reason;
        try nft.ownerOf(tokenId) returns (address holder) {
            if (holder != user) reason = REASON_NOT_OWNER;
            else if (!nft.isApprovedForAll(user, address(this)) && nft.getApproved(tokenId) != address(this)) {
                reason = REASON_NOT_ALLOWED;
            }
        } catch {
            reason = REASON_NOT_OWNER; // burned
        }
        if (reason == REASON_NONE) return true;
        // The position changed hands, was closed, or the permission was revoked: the rule stops with its reason.
        Rule storage r = rules[ruleId];
        r.active = false;
        ++r.version;
        _skip(0, ruleId, tokenId, reason);
        _emitRule(ruleId);
        return false;
    }

    /// @notice The re-range itself, as one external self-call so a failure anywhere rolls all of it back.
    /// @dev Burn + take to this contract, then mint the new range to the user, then return what's left of
    ///      this position's tokens (balance deltas only, never anything else this contract holds).
    function reRange(
        uint256 ruleId,
        address user,
        uint256 tokenId,
        PoolKey calldata key,
        int24 newLower,
        int24 newUpper,
        uint16 slippageBps
    ) external returns (uint256 newTokenId) {
        if (msg.sender != address(this)) revert NotSelf();
        address t0 = Currency.unwrap(key.currency0);
        address t1 = Currency.unwrap(key.currency1);
        uint256 before0 = IERC20Min(t0).balanceOf(address(this));
        uint256 before1 = IERC20Min(t1).balanceOf(address(this));

        (uint128 min0, uint128 min1) = _minOut(key, tokenId, slippageBps);
        _burn(key, tokenId, min0, min1);

        uint256 got0 = IERC20Min(t0).balanceOf(address(this)) - before0;
        uint256 got1 = IERC20Min(t1).balanceOf(address(this)) - before1;
        (uint160 sqrtP,,,) = poolManager.getSlot0(key.toId());
        uint128 liquidity = LiquidityAmounts.getLiquidityForAmounts(
            sqrtP,
            TickMath.getSqrtPriceAtTick(newLower),
            TickMath.getSqrtPriceAtTick(newUpper),
            got0 * 999 / 1000,
            got1 * 999 / 1000
        );
        if (liquidity == 0) revert NoLiquidity();

        newTokenId = posm.nextTokenId();
        _mint(key, newLower, newUpper, liquidity, got0, got1, user);

        uint256 left0 = IERC20Min(t0).balanceOf(address(this)) - before0;
        uint256 left1 = IERC20Min(t1).balanceOf(address(this)) - before1;
        if (left0 != 0 && !IERC20Min(t0).transfer(user, left0)) revert TransferFailed();
        if (left1 != 0 && !IERC20Min(t1).transfer(user, left1)) revert TransferFailed();
        emit Returned(ruleId, user, left0, left1);
    }

    function _minOut(PoolKey calldata key, uint256 tokenId, uint16 slippageBps)
        internal
        view
        returns (uint128 min0, uint128 min1)
    {
        (, PositionInfo info) = posm.getPoolAndPositionInfo(tokenId);
        (uint160 sqrtP,,,) = poolManager.getSlot0(key.toId());
        (uint256 a0, uint256 a1) = _amountsForLiquidity(
            sqrtP,
            TickMath.getSqrtPriceAtTick(info.tickLower()),
            TickMath.getSqrtPriceAtTick(info.tickUpper()),
            posm.getPositionLiquidity(tokenId)
        );
        min0 = uint128(a0 * (10_000 - slippageBps) / 10_000);
        min1 = uint128(a1 * (10_000 - slippageBps) / 10_000);
    }

    /// @dev Token amounts a position's liquidity is worth at the current price (rounded down).
    function _amountsForLiquidity(uint160 sqrtP, uint160 sqrtA, uint160 sqrtB, uint128 liquidity)
        internal
        pure
        returns (uint256 a0, uint256 a1)
    {
        if (sqrtP <= sqrtA) {
            a0 = SqrtPriceMath.getAmount0Delta(sqrtA, sqrtB, liquidity, false);
        } else if (sqrtP < sqrtB) {
            a0 = SqrtPriceMath.getAmount0Delta(sqrtP, sqrtB, liquidity, false);
            a1 = SqrtPriceMath.getAmount1Delta(sqrtA, sqrtP, liquidity, false);
        } else {
            a1 = SqrtPriceMath.getAmount1Delta(sqrtA, sqrtB, liquidity, false);
        }
    }

    function _burn(PoolKey calldata key, uint256 tokenId, uint128 min0, uint128 min1) internal {
        bytes memory actions = abi.encodePacked(uint8(Actions.BURN_POSITION), uint8(Actions.TAKE_PAIR));
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(tokenId, min0, min1, bytes(""));
        params[1] = abi.encode(key.currency0, key.currency1, address(this));
        posm.modifyLiquidities(abi.encode(actions, params), block.timestamp);
    }

    function _mint(
        PoolKey calldata key,
        int24 lower,
        int24 upper,
        uint128 liquidity,
        uint256 max0,
        uint256 max1,
        address recipient
    ) internal {
        _approveForPosm(key.currency0);
        _approveForPosm(key.currency1);
        bytes memory actions = abi.encodePacked(uint8(Actions.MINT_POSITION), uint8(Actions.SETTLE_PAIR));
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(key, lower, upper, uint256(liquidity), uint128(max0), uint128(max1), recipient, bytes(""));
        params[1] = abi.encode(key.currency0, key.currency1);
        posm.modifyLiquidities(abi.encode(actions, params), block.timestamp);
    }

    /// @dev The PositionManager settles through Permit2 from this contract; approvals cover only what passes
    ///      through within one call (this contract holds no tokens between calls).
    function _approveForPosm(Currency currency) internal {
        address token = Currency.unwrap(currency);
        (uint160 amount,,) = permit2.allowance(address(this), token, address(posm));
        if (amount < type(uint128).max) {
            IERC20Min(token).approve(address(permit2), type(uint256).max);
            permit2.approve(token, address(posm), type(uint160).max, type(uint48).max);
        }
    }

    /// @notice A swap-free range of the same width just beyond the current price, on the side the held token
    ///         can fund alone: above the price when the position fell below its range (it holds token0), below
    ///         the price when it rose above (it holds token1).
    function _swapFreeRange(int24 tick, int24 width, int24 spacing, bool belowRange)
        internal
        pure
        returns (int24 lower, int24 upper, bool ok)
    {
        if (width <= 0 || width % spacing != 0) return (0, 0, false);
        int24 floorTick = tick / spacing * spacing;
        if (tick < 0 && tick % spacing != 0) floorTick -= spacing;
        if (belowRange) {
            lower = floorTick + spacing;
            upper = lower + width;
        } else {
            upper = floorTick;
            lower = upper - width;
        }
        int24 minTick = TickMath.minUsableTick(spacing);
        int24 maxTick = TickMath.maxUsableTick(spacing);
        ok = lower >= minTick && upper <= maxTick && lower < upper;
    }

    function _fail(uint64 requestId, uint256 ruleId, uint256 tokenId, int24 lower, int24 upper, uint8 reason)
        internal
    {
        emit Ack(requestId, ruleId, STATUS_FAILED, reason, tokenId, lower, upper);
    }

    function _skip(uint64 requestId, uint256 ruleId, uint256 tokenId, uint8 reason) internal {
        emit Ack(requestId, ruleId, STATUS_SKIPPED, reason, tokenId, 0, 0);
    }

    function _emitRule(uint256 ruleId) internal {
        Rule storage r = rules[ruleId];
        (PoolKey memory key, PositionInfo info) = posm.getPoolAndPositionInfo(r.tokenId);
        PoolId id = key.toId();
        (, int24 tick,,) = poolManager.getSlot0(id);
        emit RuleSaved(
            ruleId,
            r.owner,
            PoolId.unwrap(id),
            r.version,
            r.kind,
            r.active,
            r.tokenId,
            info.tickLower(),
            info.tickUpper(),
            tick,
            r.maxDrift,
            r.buffer,
            r.maxPerDay
        );
    }

    // ---------------------------------------------------------------- paying the callback proxy

    /// @notice Called by the callback proxy after `execute` with the debt to settle. Charges the attributed user's
    ///         budget; whatever their budget can't cover is paid by the float and recorded as owed.
    function pay(uint256 amount) external {
        if (msg.sender != callbackProxy) revert NotProxy();
        address user = _attributed();
        _attribute(address(0));
        uint256 fromFloat = amount;
        uint256 balance;
        if (user != address(0)) {
            uint256 b = budget[user];
            uint256 charged = b < amount ? b : amount;
            balance = b - charged;
            budget[user] = balance;
            totalBudgets -= charged;
            fromFloat = amount - charged;
            if (fromFloat != 0) owed[user] += fromFloat;
        }
        emit Charged(user, amount, fromFloat, balance); // one event: pay() runs under the proxy's 50k gas cap
        (bool ok,) = callbackProxy.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    /// @notice Settles any debt at the callback proxy from the float. Anyone may call it.
    function coverDebt() external {
        uint256 d = IDebt(callbackProxy).debt(address(this));
        if (d == 0) revert NothingToCover();
        (bool ok,) = callbackProxy.call{value: d}("");
        if (!ok) revert TransferFailed();
    }

    receive() external payable {} // the house float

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

    function setWatcher(address watcher_) external {
        if (msg.sender != owner) revert NotOwner();
        watcher = watcher_;
        emit WatcherSet(watcher_);
    }

    /// @notice The guardian pause stops actions only; withdrawals always work.
    function setPaused(bool paused_) external {
        if (msg.sender != guardian && msg.sender != owner) revert NotGuardian();
        paused = paused_;
        emit PausedSet(paused_);
    }

    /// @notice The owner can take float only, never users' budgets.
    function withdrawFloat(uint256 amount, address to) external {
        if (msg.sender != owner) revert NotOwner();
        if (amount > float()) revert InsufficientBudget();
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}

interface IDebt {
    function debt(address contract_) external view returns (uint256);
}
