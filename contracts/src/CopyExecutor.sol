// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";
import {PositionInfo, PositionInfoLibrary} from "@uniswap/v4-periphery/src/libraries/PositionInfoLibrary.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency, CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {SqrtPriceMath} from "@uniswap/v4-core/src/libraries/SqrtPriceMath.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";
import {IPayer} from "@reactive/src/interfaces/IPayer.sol";
import {
    Kinds,
    Reasons,
    RuleInput,
    Ctx,
    BudgetChanged,
    Charged,
    NotOwner,
    NotSelf,
    TransferFailed,
    NoFill,
    BadRule,
    TooMany
} from "./Types.sol";
import {Copy, FollowView, FollowInput, Follow, FollowSaved, CopyDone, CopyOpened} from "./CopyTypes.sol";
import {CopyBook} from "./libraries/CopyBook.sol";

interface IRulesFor {
    function createFor(address owner, RuleInput[] calldata inputs) external returns (uint256[] memory ids);
}

interface INft {
    function ownerOf(uint256 id) external view returns (address);
    function isApprovedForAll(address owner, address operator) external view returns (bool);
    function getApproved(uint256 id) external view returns (address);
}

interface IDebtOf {
    function debt(address contract_) external view returns (uint256);
}

/// @title Tsuneni CopyExecutor
/// @notice Follows on one chain: copies a leader's positions and swaps into each follower's own wallet when the
///         Reactive Copier calls back, sized to the follower's caps and bounded against the leader's own price.
///         Followers give this contract a Permit2 allowance for the two tokens, approve-for-all on the
///         PositionManager (to close a copy when the leader closes), and a gas budget of its own. Every copy is
///         charged to its follower in `pay()`, exactly as the Executor charges rules; its debt can never stop the
///         Executor's stop-losses, because the callback proxy bills the contract it calls.
/// @dev Protection on a copy is a normal rule in the Executor (`createFor`), owned by the follower from then on.
contract CopyExecutor is IPayer, IUnlockCallback {
    using StateLibrary for IPoolManager;
    using PoolIdLibrary for PoolKey;
    using CurrencyLibrary for Currency;
    using PositionInfoLibrary for PositionInfo;

    uint256 public constant GAS_RESERVE = 60_000;
    uint256 public constant PROXY_OVERHEAD = 150_000;
    uint256 public constant MAX_FOLLOWS = 32; // live follows per wallet
    uint16 public constant MAX_SLIPPAGE_BPS = 5_000;

    bytes32 private constant ATTRIBUTION_SLOT = keccak256("tsuneni.copy.attributed-user");
    bytes32 private constant LOCK_SLOT = keccak256("tsuneni.copy.lock");

    IPositionManager public immutable posm;
    IPoolManager public immutable poolManager;
    IAllowanceTransfer public immutable permit2;
    address public immutable weth;
    address public immutable callbackProxy;
    /// @notice The Executor on this chain: protection on each copy is its rule.
    IRulesFor public immutable executor;

    address public owner;
    address public guardian;
    /// @notice The Copier on Reactive: the only RVM id this contract acts for.
    address public copier;
    bool public paused;
    uint256 public nextFollowId = 1;
    uint64 internal _seq;

    mapping(uint256 => Follow) internal _follows;
    mapping(address => uint256[]) internal _byOwner;
    mapping(address => uint256) public liveFollows;
    mapping(bytes32 => PoolKey) internal _poolKeys;
    /// @notice (followId, the leader's event) already handled: a repeat is skipped.
    mapping(bytes32 => bool) public seen;
    /// @notice (followId, the leader's position) => the follower's copy, closed when the leader closes.
    mapping(bytes32 => uint256) public copyOf;
    mapping(address => uint256) public budget;
    mapping(address => uint256) public owed;
    uint256 public totalBudgets;

    event CallbackRejected(address indexed rvmId, bytes32 eventKey);
    event CopierSet(address copier);
    event PausedSet(bool paused);

    error NotProxy();
    error NotPoolManager();
    error Locked();
    error InsufficientBudget();
    error NothingToCover();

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
        IRulesFor executor_,
        address copier_,
        address guardian_
    ) payable {
        posm = posm_;
        poolManager = posm_.poolManager();
        permit2 = permit2_;
        weth = weth_;
        callbackProxy = callbackProxy_;
        executor = executor_;
        copier = copier_;
        owner = msg.sender;
        guardian = guardian_;
    }

    // ---------------------------------------------------------------- follows

    /// @notice Follows one leader in one or more pools (one follow each). Any ETH sent tops up your gas budget.
    function follow(FollowInput[] calldata inputs) external payable nonReentrant returns (uint256[] memory ids) {
        if (inputs.length == 0 || liveFollows[msg.sender] + inputs.length > MAX_FOLLOWS) revert TooMany();
        if (msg.value != 0) _credit(msg.sender, msg.value);
        ids = new uint256[](inputs.length);
        for (uint256 i; i < inputs.length; ++i) {
            uint256 id = nextFollowId++;
            ids[i] = id;
            Follow storage f = _follows[id];
            f.owner = msg.sender;
            f.v.status = Kinds.ACTIVE;
            _write(id, inputs[i], true);
            _byOwner[msg.sender].push(id);
        }
        liveFollows[msg.sender] += inputs.length;
    }

    /// @notice Changes a follow's sizes, limits and protection (its leader, kind, chain and pool stay).
    function editFollow(uint256 id, FollowInput calldata x) external nonReentrant {
        Follow storage f = _follows[id];
        if (f.owner != msg.sender) revert NotOwner();
        if (f.v.status == Kinds.DELETED) revert BadRule(21);
        _write(id, x, false);
    }

    function pauseFollows(uint256[] calldata ids, bool pause) external nonReentrant {
        for (uint256 i; i < ids.length; ++i) {
            Follow storage f = _follows[ids[i]];
            if (f.owner != msg.sender) revert NotOwner();
            uint8 st = f.v.status;
            if (st == Kinds.DELETED) continue;
            f.v.status = pause ? Kinds.PAUSED : Kinds.ACTIVE;
            ++f.v.version;
            _emit(ids[i]);
        }
    }

    /// @notice Stops following (your copies stay yours, with their rules).
    function unfollow(uint256[] calldata ids) external nonReentrant {
        for (uint256 i; i < ids.length; ++i) {
            Follow storage f = _follows[ids[i]];
            if (f.owner != msg.sender) revert NotOwner();
            if (f.v.status == Kinds.DELETED) continue;
            f.v.status = Kinds.DELETED;
            ++f.v.version;
            --liveFollows[msg.sender];
            _emit(ids[i]);
        }
    }

    function _write(uint256 id, FollowInput calldata x, bool isNew) internal {
        FollowView storage v = _follows[id].v;
        bool lp = x.action == Kinds.COPY_LP;
        uint256 source = x.sourceChainId == 0 ? block.chainid : x.sourceChainId;
        if (!lp && x.action != Kinds.COPY_SWAP) revert BadRule(1);
        if (x.leader == address(0) || x.leader == msg.sender) revert BadRule(42);
        // a position is read where it lives: positions are copied on their own chain only
        if (lp && source != block.chainid) revert BadRule(43);
        if (x.slippageBps == 0 || x.slippageBps > MAX_SLIPPAGE_BPS) revert BadRule(2);
        if (x.maxDrift <= 0 || x.maxDrift > Kinds.MAX_TICK) revert BadRule(3);
        if (x.expiresAt != 0 && x.expiresAt <= block.timestamp) revert BadRule(4);
        if (x.side > Copy.SELLS_1 || x.protect > Copy.PROTECT_EXIT || (!lp && x.protect == Copy.PROTECT_KEEP)) {
            revert BadRule(44);
        }
        if (x.belowTicks < 0 || x.aboveTicks < 0 || x.belowTicks > Kinds.MAX_TICK || x.aboveTicks > Kinds.MAX_TICK) {
            revert BadRule(25);
        }
        if (x.protect == Copy.PROTECT_EXIT && x.belowTicks == 0 && x.aboveTicks == 0) revert BadRule(44);
        // caps: a position needs one token to put in; a swap needs a cap on each side it may sell
        // positions: shareBps caps the copy at that share of the leader's liquidity (0 = the same as the leader's)
        if (x.shareBps > 10_000 || (lp ? x.cap0 == 0 && x.cap1 == 0 : x.shareBps == 0)) revert BadRule(45);
        if (!lp && ((x.side != Copy.SELLS_1 && x.cap0 == 0) || (x.side != Copy.SELLS_0 && x.cap1 == 0))) {
            revert BadRule(45);
        }
        bytes32 pool = PoolId.unwrap(x.pool.toId());
        if (!isNew && (x.action != v.action || x.leader != v.leader || source != v.sourceChainId || pool != v.pool)) {
            revert BadRule(15);
        }
        (uint160 sqrtP,,,) = poolManager.getSlot0(PoolId.wrap(pool));
        if (sqrtP == 0 || x.pool.currency0.isAddressZero()) revert BadRule(16); // ERC-20 pools: Permit2 pulls both
        if (_poolKeys[pool].tickSpacing == 0) _poolKeys[pool] = x.pool;

        v.version = v.version + 1;
        v.action = x.action;
        v.side = x.side;
        v.payout = x.payout;
        v.slippageBps = x.slippageBps;
        v.shareBps = x.shareBps;
        v.maxPerDay = x.maxPerDay == 0 ? Copy.DEFAULT_MAX_PER_DAY : x.maxPerDay;
        v.interval = x.interval;
        v.expiresAt = x.expiresAt;
        v.maxDrift = x.maxDrift;
        v.sourceChainId = uint64(source);
        v.leader = x.leader;
        v.pool = pool;
        v.cap0 = x.cap0;
        v.cap1 = x.cap1;
        v.dayCap0 = x.dayCap0;
        v.dayCap1 = x.dayCap1;
        v.protect = x.protect;
        v.belowTicks = x.belowTicks;
        v.aboveTicks = x.aboveTicks;
        v.minValue0 = lp ? x.minValue0 : 0;
        _emit(id);
    }

    function _emit(uint256 id) internal {
        Follow storage f = _follows[id];
        emit FollowSaved(id, f.owner, f.v.leader, ++_seq, f.v);
    }

    // ---------------------------------------------------------------- the callbacks

    /// @notice The leader opened (`closing` false) or closed a position: copy it into the follower's wallet, or
    ///         close the follower's copy of it. Never reverts on a check; every outcome is one `CopyDone`.
    /// @param rvmId Injected by Reactive with the requesting contract's address.
    function copyLp(address rvmId, uint256 followId, uint32 version, uint256 leaderTokenId, bool closing, bytes32 eventKey)
        external
        nonReentrant
    {
        if (!_admit(rvmId, followId, version, eventKey, closing)) return;
        if (gasleft() <= GAS_RESERVE * 2) return _done(followId, eventKey, Kinds.FAILED, Reasons.OUT_OF_GAS, 0, 0, 0);
        try this.actLp{gas: gasleft() - GAS_RESERVE}(followId, leaderTokenId, closing) returns (
            uint8 status, uint8 why, uint256 tokenId
        ) {
            if (status == Kinds.DONE) _ran(_follows[followId]);
            _done(followId, eventKey, status, why, tokenId, 0, 0);
        } catch {
            _done(followId, eventKey, Kinds.FAILED, Reasons.ACTION_REVERTED, 0, 0, 0);
        }
    }

    /// @notice The leader sold `amountIn` of `tokenIn` for `amountOut` of `tokenOut` (tokens as on this chain): sell
    ///         the follower's share of it in the follow's pool, no worse than the leader's own price less slippage.
    function copySwap(
        address rvmId,
        uint256 followId,
        uint32 version,
        address tokenIn,
        uint256 amountIn,
        address tokenOut,
        uint256 amountOut,
        bytes32 eventKey
    ) external nonReentrant {
        if (!_admit(rvmId, followId, version, eventKey, false)) return;
        Follow storage f = _follows[followId];
        if (block.timestamp < uint256(f.lastAt) + f.v.interval) {
            return _done(followId, eventKey, Kinds.SKIPPED, Reasons.NOT_YET, 0, 0, 0);
        }
        if (gasleft() <= GAS_RESERVE * 2) return _done(followId, eventKey, Kinds.FAILED, Reasons.OUT_OF_GAS, 0, 0, 0);
        try this.actSwap{gas: gasleft() - GAS_RESERVE}(followId, tokenIn, amountIn, tokenOut, amountOut) returns (
            uint8 status, uint8 why, uint256 spent, uint256 got
        ) {
            if (status == Kinds.DONE) _ran(f);
            _done(followId, eventKey, status, why, 0, spent, got);
        } catch {
            _done(followId, eventKey, Kinds.FAILED, Reasons.ACTION_REVERTED, 0, 0, 0);
        }
    }

    /// @dev The checks every copy passes first, the follower attributed before any that can fail on their account
    ///      (so `pay` charges them; our own pause and a stranger's call are paid by the float).
    function _admit(address rvmId, uint256 followId, uint32 version, bytes32 eventKey, bool closing)
        internal
        returns (bool)
    {
        if (msg.sender != callbackProxy) revert NotProxy();
        _attribute(address(0));
        if (rvmId != copier) {
            emit CallbackRejected(rvmId, eventKey);
            return false;
        }
        bytes32 k = keccak256(abi.encode(followId, eventKey));
        if (seen[k]) {
            _done(followId, eventKey, Kinds.SKIPPED, Reasons.DUPLICATE, 0, 0, 0);
            return false;
        }
        seen[k] = true;
        uint8 reason = _gate(followId, version, closing);
        if (reason == 0) return true;
        _done(followId, eventKey, Kinds.SKIPPED, reason, 0, 0, 0);
        return false;
    }

    /// @dev A leader's close passes whatever the follow's state (paused, edited, expired, short of budget) short of
    ///      ended, and this contract's own pause: it only takes the follower's copy back into their wallet, and the
    ///      copy it opened must not stay open after the leader left. Its cost may go to the float, owed.
    function _gate(uint256 followId, uint32 version, bool closing) internal returns (uint8) {
        if (paused && !closing) return Reasons.PAUSED;
        Follow storage f = _follows[followId];
        FollowView storage v = f.v;
        _attribute(f.owner);
        if (closing) return v.status == Kinds.DELETED || v.status == 0 ? Reasons.RULE_INACTIVE : 0;
        if (v.status != Kinds.ACTIVE) return Reasons.RULE_INACTIVE;
        if (v.version != version) return Reasons.RULE_CHANGED;
        if (v.expiresAt != 0 && block.timestamp > v.expiresAt) return Reasons.EXPIRED;
        if (budget[f.owner] < _worstFee()) return Reasons.BUDGET_EMPTY;
        if (f.day == uint32(block.timestamp / 1 days) && f.doneToday >= v.maxPerDay) {
            return Reasons.DAILY_CAP;
        }
        return 0;
    }

    function _ran(Follow storage f) internal {
        uint32 today = uint32(block.timestamp / 1 days);
        if (f.day != today) {
            f.day = today;
            f.doneToday = 0;
        }
        ++f.doneToday;
        f.lastAt = uint48(block.timestamp);
    }

    function _done(
        uint256 followId,
        bytes32 eventKey,
        uint8 status,
        uint8 reason,
        uint256 tokenId,
        uint256 spent,
        uint256 got
    ) internal {
        emit CopyDone(followId, eventKey, _follows[followId].owner, status, reason, tokenId, spent, got);
    }

    // ---------------------------------------------------------------- the actions (in CopyBook)

    /// @notice One position copy as its own self-call, so a failure anywhere undoes all of it.
    function actLp(uint256 followId, uint256 leaderTokenId, bool closing)
        external
        onlySelf
        returns (uint8, uint8, uint256)
    {
        Follow storage f = _follows[followId];
        PoolKey memory key = _poolKeys[f.v.pool];
        if (closing) return CopyBook.close(f, copyOf, _ctx(), key, followId, leaderTokenId, address(executor));
        return CopyBook.open(f, copyOf, _ctx(), key, followId, leaderTokenId, address(executor));
    }

    /// @notice One swap copy as its own self-call.
    function actSwap(uint256 followId, address tokenIn, uint256 amountIn, address tokenOut, uint256 amountOut)
        external
        onlySelf
        returns (uint8, uint8, uint256, uint256)
    {
        Follow storage f = _follows[followId];
        return CopyBook.trade(f, _ctx(), _poolKeys[f.v.pool], tokenIn, amountIn, tokenOut, amountOut, address(executor));
    }

    /// @notice One swap as a self-call, so a fill of nothing (or one worse than `minOut`) is undone whole: through
    ///         an empty band v4 still moves the price, and a caught revert leaves the pool as it was.
    function swapStep(PoolKey calldata key, bool zeroForOne, uint256 amountIn, uint16 slippageBps, uint256 minOut)
        external
        onlySelf
        returns (uint256 spent, uint256 out)
    {
        (, int24 tick,,) = poolManager.getSlot0(key.toId());
        // one basis point of price is about one tick: the limit stops the swap that far past the live price
        int24 limitTick = zeroForOne ? tick - int24(uint24(slippageBps)) : tick + int24(uint24(slippageBps)) + 1;
        if (limitTick <= TickMath.MIN_TICK) limitTick = TickMath.MIN_TICK + 1;
        if (limitTick >= TickMath.MAX_TICK) limitTick = TickMath.MAX_TICK - 1;
        bytes memory res = poolManager.unlock(abi.encode(key, zeroForOne, amountIn, TickMath.getSqrtPriceAtTick(limitTick)));
        (spent, out) = abi.decode(res, (uint256, uint256));
        if (spent == 0 || out < minOut) revert NoFill();
    }

    /// @notice The PoolManager calls back here for the swaps this contract starts.
    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        (PoolKey memory key, bool zeroForOne, uint256 amountIn, uint160 limit) =
            abi.decode(data, (PoolKey, bool, uint256, uint160));
        BalanceDelta d = poolManager.swap(
            key, SwapParams({zeroForOne: zeroForOne, amountSpecified: -int256(amountIn), sqrtPriceLimitX96: limit}), ""
        );
        int128 a0 = d.amount0();
        int128 a1 = d.amount1();
        _resolve(key.currency0, a0);
        _resolve(key.currency1, a1);
        (int128 i, int128 o) = zeroForOne ? (a0, a1) : (a1, a0);
        return abi.encode(i < 0 ? uint256(uint128(-i)) : 0, o > 0 ? uint256(uint128(o)) : 0);
    }

    function _resolve(Currency currency, int128 amount) internal {
        if (amount < 0) {
            poolManager.sync(currency);
            currency.transfer(address(poolManager), uint256(uint128(-amount)));
            poolManager.settle();
        } else if (amount > 0) {
            poolManager.take(currency, address(this), uint256(uint128(amount)));
        }
    }

    // ---------------------------------------------------------------- budgets (as the Executor's)

    function topUp() external payable {
        _credit(msg.sender, msg.value);
    }

    function withdrawBudget(uint256 amount) external nonReentrant {
        if (budget[msg.sender] < amount) revert InsufficientBudget();
        budget[msg.sender] -= amount;
        totalBudgets -= amount;
        emit BudgetChanged(msg.sender, budget[msg.sender], owed[msg.sender]);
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

    /// @notice ETH beyond users' budgets: the float that pays for callbacks no follower can be charged for.
    function float() public view returns (uint256) {
        return address(this).balance - totalBudgets;
    }

    /// @notice Called by the callback proxy after a copy: charges the attributed follower's budget; what it can't
    ///      cover comes from the float and is recorded as owed (never from other followers' budgets).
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

    /// @notice Settles debt at the callback proxy from the float. Anyone may call it.
    function coverDebt() external {
        uint256 d = IDebtOf(callbackProxy).debt(address(this));
        uint256 free = float();
        if (d > free) d = free;
        if (d == 0) revert NothingToCover();
        (bool ok,) = callbackProxy.call{value: d}("");
        if (!ok) revert TransferFailed();
    }

    receive() external payable {} // the float

    // ---------------------------------------------------------------- owner

    function setCopier(address copier_) external {
        if (msg.sender != owner) revert NotOwner();
        copier = copier_;
        emit CopierSet(copier_);
    }

    function setPaused(bool paused_) external {
        if (msg.sender != owner && msg.sender != guardian) revert NotOwner();
        paused = paused_;
        emit PausedSet(paused_);
    }

    function withdrawFloat(uint256 amount, address payable to) external {
        if (msg.sender != owner) revert NotOwner();
        if (amount > float()) revert InsufficientBudget();
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    // ---------------------------------------------------------------- views

    function getFollow(uint256 id) external view returns (Follow memory) {
        return _follows[id];
    }

    function followsOf(address user) external view returns (uint256[] memory) {
        return _byOwner[user];
    }

    // ---------------------------------------------------------------- helpers

    function _ctx() internal view returns (Ctx memory) {
        return Ctx(posm, poolManager, permit2, weth, address(0), address(0));
    }

    function _worstFee() internal view returns (uint256) {
        uint256 price = tx.gasprice > block.basefee ? tx.gasprice : block.basefee;
        return 2 * (gasleft() + PROXY_OVERHEAD) * price * 11 / 10;
    }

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
}
