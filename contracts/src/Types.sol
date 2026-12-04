// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";

/// @title Shared rule model for the Executor and the Watcher
/// @notice Every rule is a trigger plus an action. Prices are ticks of the pool (currency1 per currency0); the app
///         converts the displayed pair's orientation before saving, so "below" here always means a lower tick.
library Kinds {
    // triggers
    uint8 internal constant OUT_OF_RANGE = 1; // tick < lower - buffer or tick >= upper + buffer
    uint8 internal constant BELOW = 2; // tick <= below
    uint8 internal constant ABOVE = 3; // tick >= above
    uint8 internal constant EITHER = 4; // whichever comes first (one cancels the other)
    uint8 internal constant TRAILING = 5; // trail > 0: tick <= best - trail (best = highest seen); trail < 0: tick >= best - trail (best = lowest)
    uint8 internal constant SCHEDULE = 6; // every `interval` seconds
    uint8 internal constant LAST_TRIGGER = 6; // the Executor's price and time triggers; FEES is accepted on a Move
    uint8 internal constant LEADER = 7; // the CopyExecutor's follows: a followed wallet traded or changed a position
    uint8 internal constant FEES = 8; // a same-chain Move, checked every `interval`: the target pool earned more fees

    // actions
    uint8 internal constant RERANGE = 1;
    uint8 internal constant EXIT = 2;
    uint8 internal constant COLLECT = 3;
    uint8 internal constant COMPOUND = 4;
    uint8 internal constant SWAP = 5; // a token order: sell `tokenIn` for the pool's other token
    uint8 internal constant MOVE = 6; // move the position to another pool, on this chain or (through Across) the other
    uint8 internal constant REBALANCE = 7; // keep the wallet's two tokens of a pool at a target share of value
    uint8 internal constant LAST_ACTION = 7;
    // the CopyExecutor's actions (never an Executor rule)
    uint8 internal constant COPY_LP = 8; // open the leader's range in the follower's pool, close it when the leader does
    uint8 internal constant COPY_SWAP = 9; // trade a share of the leader's swap in the follower's pool

    // status
    uint8 internal constant ACTIVE = 1;
    uint8 internal constant PAUSED = 2;
    uint8 internal constant WAITING = 3; // a chained step waiting for the previous one
    uint8 internal constant COMPLETED = 4;
    uint8 internal constant DELETED = 5;
    uint8 internal constant STOPPED = 6; // position changed hands, closed, or permission removed
    uint8 internal constant ARRIVAL = 7; // on chain B: waiting for a cross-chain Move's position to arrive

    // ack status
    uint8 internal constant DONE = 0;
    uint8 internal constant SKIPPED = 1;
    uint8 internal constant FAILED = 2;

    // payout (exits, collect, orders): low bits pick the token, the high bit unwraps WETH to ETH
    uint8 internal constant PAY_BOTH = 0;
    uint8 internal constant PAY_TOKEN0 = 1;
    uint8 internal constant PAY_TOKEN1 = 2;
    uint8 internal constant PAY_UNWRAP = 0x80;

    // options
    uint8 internal constant OPT_SWAP = 1; // re-range around the price / compound everything, with a rebalancing swap
    uint8 internal constant OPT_FEES_TO_WALLET = 2; // re-range: send the fees to the wallet instead of the new position

    function isPositionAction(uint8 action) internal pure returns (bool) {
        return action != SWAP && action != REBALANCE;
    }

    /// @notice Actions that run more than once: they wait `interval` between runs (re-range uses its buffer and
    ///         daily cap instead). Everything else completes after it acts.
    function isRecurring(uint8 trigger, uint8 action) internal pure returns (bool) {
        return action == RERANGE || action == COLLECT || action == COMPOUND || action == REBALANCE
            || (action == SWAP && trigger == SCHEDULE);
    }

    function needsInterval(uint8 trigger, uint8 action) internal pure returns (bool) {
        return isTimed(trigger) || action == COLLECT || action == COMPOUND || action == REBALANCE;
    }

    /// @notice Triggers the clock fires (the Watcher's cron), not a price: a schedule, and a fees Move's check.
    function isTimed(uint8 trigger) internal pure returns (bool) {
        return trigger == SCHEDULE || trigger == FEES;
    }

    /// @notice The one trigger test both contracts use. `best` is the trailing reference (highest tick seen for a
    ///         sell-side trail, lowest for a buy-side one). Schedules hold whenever their interval has passed, which
    ///         the callers check with timestamps.
    function triggered(
        uint8 trigger,
        int24 tick,
        int24 lower,
        int24 upper,
        int24 buffer,
        int24 below,
        int24 above,
        int24 trail,
        int24 best
    ) internal pure returns (bool) {
        // in int256, so no saved value can overflow the test (a revert here would block a whole pool's rules)
        int256 t = tick;
        if (trigger == OUT_OF_RANGE) return t < int256(lower) - buffer || t >= int256(upper) + buffer;
        if (trigger == BELOW) return tick <= below;
        if (trigger == ABOVE) return tick >= above;
        if (trigger == EITHER) return tick <= below || tick >= above;
        if (trigger == TRAILING) return trail > 0 ? t <= int256(best) - trail : t >= int256(best) - trail;
        return isTimed(trigger); // anything else (LEADER is the CopyExecutor's) never fires a price test
    }

    /// @notice The bound every saved tick value must respect (Uniswap's MAX_TICK).
    int24 internal constant MAX_TICK = 887_272;
}

library Reasons {
    uint8 internal constant NONE = 0;
    uint8 internal constant RULE_INACTIVE = 1;
    uint8 internal constant RULE_CHANGED = 2;
    uint8 internal constant RULE_MOVED = 3;
    uint8 internal constant PAUSED = 4;
    uint8 internal constant BUDGET_EMPTY = 5;
    uint8 internal constant NOT_OWNER = 6;
    uint8 internal constant NOT_ALLOWED = 7;
    uint8 internal constant DRIFT = 8;
    uint8 internal constant PRICE_RETURNED = 9;
    uint8 internal constant RANGE_INVALID = 10;
    uint8 internal constant ACTION_REVERTED = 11;
    uint8 internal constant DUPLICATE = 12;
    uint8 internal constant OUT_OF_GAS = 13;
    uint8 internal constant ALREADY_PLACED = 14;
    uint8 internal constant DAILY_CAP = 15;
    uint8 internal constant UNDER_THRESHOLD = 16;
    uint8 internal constant ORDER_FUNDS_SHORT = 17;
    uint8 internal constant NOT_YET = 18; // the interval since the last action hasn't passed
    uint8 internal constant EXPIRED = 19;
    uint8 internal constant SWAP_SKIPPED = 20; // done: the payout came as both tokens because its swap failed
    uint8 internal constant POSITION_CLOSED = 21; // the position was burned (here or elsewhere)
    uint8 internal constant CLOSED_BY_YOU = 22; // the owner closed it through the Executor
    uint8 internal constant BRIDGE_LIMIT = 23; // the move is outside the bridge route's limits (or no route)
    // arrival outcomes (cross-chain Move, chain B)
    uint8 internal constant UNKNOWN_MOVE = 24;
    uint8 internal constant WRONG_TOKEN = 25;
    uint8 internal constant SHORT_AMOUNT = 26;
    uint8 internal constant ALREADY_OPENED = 27;
    uint8 internal constant OPEN_FAILED = 28;
    // generation 4
    uint8 internal constant GAS_TOO_HIGH = 29; // the network's gas price was above the rule's ceiling
    uint8 internal constant WAIT_PRICE_RETURNED = 30; // Watcher-side: the price came back during the wait
    uint8 internal constant LEFT = 31; // arrival: the owner left this contract after registering the move
    // generation 5
    uint8 internal constant ORDER_NO_FILL = 32; // a token order or rebalance found no liquidity within its slippage: nothing moved, it stays armed
    uint8 internal constant NO_AGREEMENT = 33; // the rule's second pool was further than `agreeTicks` from the trigger's price; still armed
    uint8 internal constant OFF_MARKET = 34; // a copy: the leader's fill was further than `maxDrift` from this pool's price
    uint8 internal constant FEES_NOT_HIGHER = 35; // a fees Move's check: the target hasn't earned enough more yet (quiet)
    // copies (the CopyExecutor)
    uint8 internal constant LEADER_CLOSED = 36; // the leader's position was gone before the copy could read it
    uint8 internal constant NOT_YOUR_POOL = 37; // the leader's position is in a pool this follow doesn't copy into
    uint8 internal constant ALLOWANCE_SHORT = 38; // the follower's Permit2 allowance is spent or expired
    uint8 internal constant COPY_CLOSED = 39; // the follower already closed the copied position
    uint8 internal constant DIRECTION = 40; // a trade in a direction this follow doesn't copy
    uint8 internal constant NOTHING_TO_COPY = 41; // sized to nothing (caps spent, no balance) or no copy to close
    uint8 internal constant CAP_SPENT = 42; // a Rebalance sold all its cap allows of the token it must sell: paused
    uint8 internal constant TOO_SMALL = 43; // a copy worth less than the follow's minimum (a stranger's gift, dust)
}

/// @notice A rule as both contracts see it. Emitted whole in `RuleSaved`, so the Watcher's mirror is exact.
struct RuleView {
    uint32 version;
    uint8 trigger;
    uint8 action;
    uint8 status;
    uint8 payout;
    uint8 options;
    uint16 slippageBps;
    uint16 maxPerDay;
    uint32 interval;
    uint48 lastAt; // when it last acted (recurring actions), or when a schedule started
    uint48 expiresAt; // 0 = never
    int24 lower; // the position's range (position actions)
    int24 upper;
    int24 below; // price triggers
    int24 above;
    int24 trail;
    int24 buffer;
    int24 maxDrift;
    int24 ref; // the trigger pool's tick when the trigger was saved (a trail starts from it)
    int24 triggerTick; // emitted only: the trigger pool's live tick (meaningful when it's on this chain)
    int24 actionTick; // emitted only: the action pool's live tick
    int24 targetTick; // emitted only: a same-chain Move's target pool's live tick
    uint256 tokenId; // the position (0 for token orders)
    uint256 triggerChainId; // the chain whose pool triggers it (its own chain unless cross-chain)
    bytes32 triggerPool;
    bytes32 actionPool; // the pool the action uses (its own chain)
    uint256 next; // a chained next step (0 = none)
    address tokenIn; // orders: the token sold
    uint128 amount; // orders: the most one fill sells (0 = all of it, up to the limit)
    uint128 limit; // orders: the most this rule may ever sell
    uint128 spent; // orders: sold so far
    uint128 minFees; // collect and compound: the least worth acting on, in currency1 (0 = any)
    // Move
    uint256 destChainId; // the chain it moves to (this chain for a same-chain move)
    bytes32 targetPool; // the pool it moves to (on destChainId)
    bytes32 moveId; // cross-chain: the move registered on the destination chain
    uint16 maxFeeBps; // cross-chain: the most the bridge may take
    // Rebalance (caps: `amount` for currency0, `limit` for currency1; spent: `spent`, `spent1`)
    uint16 targetBps; // currency0's target share of the two tokens' value
    uint16 driftBps; // act only when the share is further than this from the target
    uint128 spent1;
    // generation 4
    uint32 wait; // seconds the trigger must hold before acting (the Watcher confirms it); 0 = at once
    uint64 maxGasPrice; // wei per gas above which an action is skipped (charged like any skip); 0 = no ceiling
    // generation 5
    uint16 shareBps; // exits: the share of the position's current liquidity this rung takes (0 = all, burned)
    uint16 feeEdgeBps; // fees Moves: how much more the target must earn per unit of liquidity, in bps
    int24 agreeTicks; // with `checkPool`: how close its tick must be to the trigger pool's
    bytes32 checkPool; // a second pool of the same pair on this chain that must agree before acting (0 = none)
}

struct Rule {
    address owner;
    uint16 doneToday;
    uint32 day;
    RuleView v;
}

/// @notice What a user sends to create or edit a rule.
struct RuleInput {
    uint8 trigger;
    uint8 action;
    uint8 payout;
    uint8 options;
    uint16 slippageBps;
    uint16 maxPerDay; // 0 = DEFAULT_MAX_PER_DAY
    uint32 interval; // seconds between runs (schedules, collect, compound)
    uint48 expiresAt; // 0 = never
    int24 below;
    int24 above;
    int24 trail;
    int24 buffer; // 0 = one tick spacing
    int24 maxDrift;
    uint256 tokenId; // the position (0 for a token order, or the position `openWithRules` mints)
    uint256 triggerChainId; // 0 = this chain
    bytes32 triggerPool; // 0 = the action pool
    PoolKey orderPool; // token orders: the pool to swap in
    address tokenIn;
    uint128 amount;
    uint128 limit; // 0 = no limit of its own (the Permit2 allowance still bounds it)
    uint128 minFees;
    uint8 nextIndex; // a chained next step: its 1-based index in this batch (0 = none)
    // Move: `orderPool` is the target pool; Rebalance: `orderPool` is the pool to swap in, `amount`/`limit` the caps
    uint256 destChainId; // 0 = this chain
    bytes32 moveId;
    uint16 maxFeeBps;
    uint16 targetBps;
    uint16 driftBps;
    uint32 wait; // seconds the trigger must hold before acting; 0 = at once (at most a day)
    uint64 maxGasPrice; // wei per gas; 0 = no ceiling
    // generation 5
    uint16 shareBps; // exits: a ladder rung's share of the current liquidity (0 = all)
    uint16 feeEdgeBps; // fees Moves
    int24 agreeTicks;
    PoolKey checkKey; // the second pool (currency0 = 0 and fee = 0 with tickSpacing = 0: none)
}

/// @notice A cross-chain Move's destination, registered on chain B by its owner when the Move is created.
struct MoveInput {
    PoolKey pool; // the pool the position opens in
    int24 width; // its width in ticks (rounded to the pool's spacing)
    int24 maxDrift; // the arrival opens only if the price is this close to the tick the Watcher saw at fire time
    address token; // the token expected to arrive
    uint256 minAmount; // the least that counts as this move
    uint48 expiresAt; // after this, an arrival goes to the wallet (0 = never)
    uint8 options; // OPT_SWAP: open around the price with a swap (default: just beside it, no swap)
}

struct Move {
    address owner;
    uint8 state; // 0 none · 1 waiting · 2 opened (or paid out)
    uint8 options;
    int24 width;
    int24 maxDrift;
    uint48 expiresAt;
    address token;
    uint256 minAmount;
    bytes32 pool;
    uint256[] rules;
    uint32 epoch; // the owner's epoch when registered: `leave()` bumps it, and an older move arrives to the wallet
}

/// @notice Optional signatures consumed in the same transaction, so allowing and creating take one prompt.
struct Permits {
    uint256 nftDeadline; // PositionManager `permitForAll`
    uint256 nftNonce;
    bytes nftSig;
    IAllowanceTransfer.PermitBatch batch; // Permit2 allowances for token orders and minting
    bytes batchSig;
}

/// @notice A new position for `openWithRules`.
struct OpenInput {
    PoolKey key;
    int24 lower;
    int24 upper;
    uint128 amount0;
    uint128 amount1;
    bool swap; // rebalance with a swap first (single-token deposits)
    uint16 slippageBps;
    int24 expectedTick;
    int24 maxDrift;
}

/// @notice The Executor's whole storage, so its external libraries can work on it.
struct ExecState {
    address owner;
    address guardian;
    address watcher;
    bool paused;
    uint64 seq;
    uint256 nextRuleId;
    uint256 totalBudgets;
    uint256 totalClaimableEth;
    mapping(uint256 => Rule) rules;
    mapping(uint256 => uint256[]) byPosition;
    mapping(address => uint256[]) byOwner;
    mapping(bytes32 => PoolKey) poolKeys;
    mapping(address => uint256) budget;
    mapping(address => uint256) owed;
    mapping(address => mapping(address => uint256)) claimable; // a payout the wallet refused, kept for `claim`
    mapping(uint64 => bool) seenRequest;
    mapping(bytes32 => Move) moves; // cross-chain Moves arriving here
    mapping(uint256 => address) peers; // the Executor on each other chain
    mapping(uint256 => mapping(address => BridgeRoute)) routes; // destination chain => token => route
    mapping(address => uint32) epoch; // bumped by `leave()`
    // generation 5
    address copyExecutor; // may create protection rules on a follower's copied position (`createFor`)
    mapping(uint256 => FeeCheck) feeChecks; // fees Moves: both pools' fee growth at the last check
}

/// @notice A fees Move's last look at both pools (fee growth per unit of liquidity, Q128) and its streak of checks
///         where the target earned more by the rule's edge.
struct FeeCheck {
    uint256 here0;
    uint256 here1;
    uint256 there0;
    uint256 there1;
    uint48 at;
    uint32 streak;
}

/// @notice A bridge route the Testnet (or Mainnet) relayers actually fill, set by the owner.
struct BridgeRoute {
    address outToken; // the same token on the destination chain
    uint128 min;
    uint128 max;
}

/// @notice The Executor's fixed addresses, passed to its libraries.
struct Ctx {
    IPositionManager posm;
    IPoolManager pm;
    IAllowanceTransfer permit2;
    address weth;
    address spokePool; // Across, on this chain
    address v3Npm; // Uniswap v3 NonfungiblePositionManager, on this chain
}

// ---------------------------------------------------------------- events (emitted from the Executor's address)

/// @notice The Watcher mirrors rules from this one event: the rule as it now stands with both pools' live ticks,
///         so a rule saved while the price is already past its trigger acts at once. `seq` orders events, so a
///         late one never overwrites a newer state.
event RuleSaved(uint256 indexed ruleId, address indexed owner, bytes32 indexed triggerPool, uint64 seq, RuleView rule);
/// @notice One per delivered callback (and per owner-run action, with request 0), whatever the outcome.
event Ack(uint64 indexed requestId, uint256 indexed ruleId, uint8 status, uint8 reason, uint256 tokenId);
event Lineage(uint256 indexed ruleId, uint256 indexed oldTokenId, uint256 indexed newTokenId);
/// @notice What an action sent back to the wallet, in the pool's two currencies.
event Returned(uint256 indexed ruleId, address indexed user, uint256 amount0, uint256 amount1);
event Swapped(uint256 indexed ruleId, bool zeroForOne, uint256 amountIn, uint256 amountOut);
event NextActivated(uint256 indexed ruleId, uint256 indexed nextRuleId);
event BudgetChanged(address indexed user, uint256 balance, uint256 owed);
event Charged(address indexed user, uint256 amount, uint256 fromFloat, uint256 balance);
event Kept(address indexed user, address indexed token, uint256 amount); // a refused payout, now claimable
/// @notice A cross-chain Move left this chain: the Across deposit (refunds go to the owner, the depositor).
event BridgeSent(
    uint256 indexed ruleId,
    bytes32 indexed moveId,
    uint256 indexed depositId,
    address token,
    uint256 amount,
    uint256 outputAmount,
    uint256 destChainId,
    uint32 fillDeadline
);
/// @notice A cross-chain Move reached this chain: opened (with its new position) or sent to the wallet (reason).
event Arrived(
    bytes32 indexed moveId, address indexed owner, address token, uint256 amount, uint256 tokenId, bool opened, uint8 reason
);
event MoveRegistered(bytes32 indexed moveId, address indexed owner, bytes32 pool, uint256 minAmount, uint256[] rules);

// ---------------------------------------------------------------- errors

error NotOwner();
error NotSelf();
error NotPositionOwner();
error BadRule(uint8 code);
error TooMany();
error TransferFailed();
error NoLiquidity();
error NoFill(); // a caught swap filled nothing within its slippage: reverted so the pool's price is left as it was
error Drift();
