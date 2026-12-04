// The events each contract generation emits. Older builds stay indexed because their loops are the recorded proof.
import { parseAbi } from "viem";

/** S01 (Keep in range only). Executor builds 0: `0xb319…840c`, 1: `0xc5ec…43b6` (Base) · `0x3aae…23a0` (Unichain). */
export const ExecutorV1Abi = parseAbi([
  // The first S01 build (0xb319…, retired) emitted RuleSaved without buffer and maxPerDay (its Sourcify ABI).
  "event RuleSaved(uint256 indexed ruleId, address indexed owner, bytes32 indexed poolId, uint32 version, uint8 kind, bool active, uint256 tokenId, int24 tickLower, int24 tickUpper, int24 currentTick, int24 maxDrift)",
  "event RuleSaved(uint256 indexed ruleId, address indexed owner, bytes32 indexed poolId, uint32 version, uint8 kind, bool active, uint256 tokenId, int24 tickLower, int24 tickUpper, int24 currentTick, int24 maxDrift, int24 buffer, uint16 maxPerDay)",
  "event Ack(uint64 indexed requestId, uint256 indexed ruleId, uint8 status, uint8 reason, uint256 tokenId, int24 tickLower, int24 tickUpper)",
  "event Lineage(uint256 indexed ruleId, uint256 indexed oldTokenId, uint256 indexed newTokenId)",
  "event Returned(uint256 indexed ruleId, address indexed user, uint256 amount0, uint256 amount1)",
  "event BudgetChanged(address indexed user, uint256 balance, uint256 owed)",
  "event Charged(address indexed user, uint256 amount, uint256 fromFloat, uint256 balance)",
]);

const common = [
  "event Ack(uint64 indexed requestId, uint256 indexed ruleId, uint8 status, uint8 reason, uint256 tokenId)",
  "event Lineage(uint256 indexed ruleId, uint256 indexed oldTokenId, uint256 indexed newTokenId)",
  "event Returned(uint256 indexed ruleId, address indexed user, uint256 amount0, uint256 amount1)",
  "event Swapped(uint256 indexed ruleId, bool zeroForOne, uint256 amountIn, uint256 amountOut)",
  "event NextActivated(uint256 indexed ruleId, uint256 indexed nextRuleId)",
  "event BudgetChanged(address indexed user, uint256 balance, uint256 owed)",
  "event Charged(address indexed user, uint256 amount, uint256 fromFloat, uint256 balance)",
  "event Kept(address indexed user, address indexed token, uint256 amount)",
  "event Stopped(uint256 indexed ruleId, uint8 reason)",
] as const;

/** S02 (the trigger × action engine). `0x221a…4c91` (Base) · `0xa208…69b8` (Unichain). */
export const ExecutorV2Abi = parseAbi([
  "struct RuleView { uint32 version; uint8 trigger; uint8 action; uint8 status; uint8 payout; uint8 options; uint16 slippageBps; uint16 maxPerDay; uint32 interval; uint48 lastAt; uint48 expiresAt; int24 lower; int24 upper; int24 below; int24 above; int24 trail; int24 buffer; int24 maxDrift; int24 ref; int24 triggerTick; int24 actionTick; uint256 tokenId; uint256 triggerChainId; bytes32 triggerPool; bytes32 actionPool; uint256 next; address tokenIn; uint128 amount; uint128 limit; uint128 spent; uint128 minFees; }",
  "event RuleSaved(uint256 indexed ruleId, address indexed owner, bytes32 indexed triggerPool, uint64 seq, RuleView rule)",
  ...common,
]);

/** S03 (Move, Rebalance, Across). `0x87c4…0945` and the bot baseline `0x9316…5ee3` (Base) · `0x6811…4672` (Unichain). */
export const ExecutorV3Abi = parseAbi([
  "struct RuleView { uint32 version; uint8 trigger; uint8 action; uint8 status; uint8 payout; uint8 options; uint16 slippageBps; uint16 maxPerDay; uint32 interval; uint48 lastAt; uint48 expiresAt; int24 lower; int24 upper; int24 below; int24 above; int24 trail; int24 buffer; int24 maxDrift; int24 ref; int24 triggerTick; int24 actionTick; int24 targetTick; uint256 tokenId; uint256 triggerChainId; bytes32 triggerPool; bytes32 actionPool; uint256 next; address tokenIn; uint128 amount; uint128 limit; uint128 spent; uint128 minFees; uint256 destChainId; bytes32 targetPool; bytes32 moveId; uint16 maxFeeBps; uint16 targetBps; uint16 driftBps; uint128 spent1; }",
  "event RuleSaved(uint256 indexed ruleId, address indexed owner, bytes32 indexed triggerPool, uint64 seq, RuleView rule)",
  ...common,
  "event BridgeSent(uint256 indexed ruleId, bytes32 indexed moveId, uint256 indexed depositId, address token, uint256 amount, uint256 outputAmount, uint256 destChainId, uint32 fillDeadline)",
  "event Arrived(bytes32 indexed moveId, address indexed owner, address token, uint256 amount, uint256 tokenId, bool opened, uint8 reason)",
  "event MoveRegistered(bytes32 indexed moveId, address indexed owner, bytes32 pool, uint256 minAmount, uint256[] rules)",
]);

/** S06 generation 4 (wait time, gas ceiling, expiry renew, leave). `0x149f…8258` (Base) · `0xa683…eff0` (Unichain). */
export const ExecutorV4Abi = parseAbi([
  "struct RuleView { uint32 version; uint8 trigger; uint8 action; uint8 status; uint8 payout; uint8 options; uint16 slippageBps; uint16 maxPerDay; uint32 interval; uint48 lastAt; uint48 expiresAt; int24 lower; int24 upper; int24 below; int24 above; int24 trail; int24 buffer; int24 maxDrift; int24 ref; int24 triggerTick; int24 actionTick; int24 targetTick; uint256 tokenId; uint256 triggerChainId; bytes32 triggerPool; bytes32 actionPool; uint256 next; address tokenIn; uint128 amount; uint128 limit; uint128 spent; uint128 minFees; uint256 destChainId; bytes32 targetPool; bytes32 moveId; uint16 maxFeeBps; uint16 targetBps; uint16 driftBps; uint128 spent1; uint32 wait; uint64 maxGasPrice; }",
  "event RuleSaved(uint256 indexed ruleId, address indexed owner, bytes32 indexed triggerPool, uint64 seq, RuleView rule)",
  ...common,
  "event BridgeSent(uint256 indexed ruleId, bytes32 indexed moveId, uint256 indexed depositId, address token, uint256 amount, uint256 outputAmount, uint256 destChainId, uint32 fillDeadline)",
  "event Arrived(bytes32 indexed moveId, address indexed owner, address token, uint256 amount, uint256 tokenId, bool opened, uint8 reason)",
  "event MoveRegistered(bytes32 indexed moveId, address indexed owner, bytes32 pool, uint256 minAmount, uint256[] rules)",
]);

/** Generation 5 (ladders, fees Moves, a second pool's agreement, copy protection rules): RuleView gains four fields. */
export const ExecutorV5Abi = parseAbi([
  "struct RuleView { uint32 version; uint8 trigger; uint8 action; uint8 status; uint8 payout; uint8 options; uint16 slippageBps; uint16 maxPerDay; uint32 interval; uint48 lastAt; uint48 expiresAt; int24 lower; int24 upper; int24 below; int24 above; int24 trail; int24 buffer; int24 maxDrift; int24 ref; int24 triggerTick; int24 actionTick; int24 targetTick; uint256 tokenId; uint256 triggerChainId; bytes32 triggerPool; bytes32 actionPool; uint256 next; address tokenIn; uint128 amount; uint128 limit; uint128 spent; uint128 minFees; uint256 destChainId; bytes32 targetPool; bytes32 moveId; uint16 maxFeeBps; uint16 targetBps; uint16 driftBps; uint128 spent1; uint32 wait; uint64 maxGasPrice; uint16 shareBps; uint16 feeEdgeBps; int24 agreeTicks; bytes32 checkPool; }",
  "event RuleSaved(uint256 indexed ruleId, address indexed owner, bytes32 indexed triggerPool, uint64 seq, RuleView rule)",
  ...common,
  "event BridgeSent(uint256 indexed ruleId, bytes32 indexed moveId, uint256 indexed depositId, address token, uint256 amount, uint256 outputAmount, uint256 destChainId, uint32 fillDeadline)",
  "event Arrived(bytes32 indexed moveId, address indexed owner, address token, uint256 amount, uint256 tokenId, bool opened, uint8 reason)",
  "event MoveRegistered(bytes32 indexed moveId, address indexed owner, bytes32 pool, uint256 minAmount, uint256[] rules)",
]);

/** Generation 5's CopyExecutor (one per action chain): follows, each copy's outcome (CopyBook's CopyOpened inside it),
 *  and the follower's gas budget for copies. */
export const CopyExecutorAbi = parseAbi([
  "struct FollowView { uint32 version; uint8 action; uint8 status; uint8 side; uint8 payout; uint16 slippageBps; uint16 shareBps; uint16 maxPerDay; uint32 interval; uint48 expiresAt; int24 maxDrift; uint64 sourceChainId; address leader; bytes32 pool; uint128 cap0; uint128 cap1; uint128 dayCap0; uint128 dayCap1; uint8 protect; int24 belowTicks; int24 aboveTicks; uint128 minValue0; }",
  "event FollowSaved(uint256 indexed followId, address indexed owner, address indexed leader, uint64 seq, FollowView follow)",
  "event CopyDone(uint256 indexed followId, bytes32 indexed eventKey, address indexed owner, uint8 status, uint8 reason, uint256 tokenId, uint256 spent, uint256 got)",
  "event CopyOpened(uint256 indexed followId, uint256 indexed leaderTokenId, uint256 indexed tokenId)",
  "event BudgetChanged(address indexed user, uint256 balance, uint256 owed)",
  "event Charged(address indexed user, uint256 amount, uint256 fromFloat, uint256 balance)",
]);

/** Generation 5's Copier on Reactive, apart from the Watcher (its own fuel). */
export const CopierAbi = parseAbi([
  "event FollowMirrored(uint256 indexed chainId, uint256 indexed followId, uint32 version, uint8 status, bool listed)",
  "event LeaderWatched(uint256 indexed chainId, address indexed leader, bool positions, bool swaps)",
  "event LeaderCapped(uint256 indexed chainId, address indexed leader, uint32 day)",
  "event CopySent(uint256 indexed chainId, uint256 indexed followId, bytes32 indexed eventKey, uint8 action)",
  "event CopyQueued(uint256 indexed chainId, address indexed leader, bytes32 indexed eventKey, uint256 left)",
  "event QueueDropped(uint256 indexed chainId, bytes32 indexed eventKey, uint256 left)",
  "event CopyHeld(uint256 indexed chainId, uint256 indexed followId, bytes32 indexed eventKey, uint8 reason)",
  "event FuelLow(uint256 balance)",
]);

/** S01 Watchers: one per action chain (the chain is implied by which Watcher it is). */
export const WatcherV1Abi = parseAbi([
  "event RuleMirrored(uint256 indexed ruleId, uint32 version, bool active, uint256 tokenId)",
  "event Requested(uint256 indexed ruleId, uint64 indexed requestId, uint256 tokenId, int24 tick)",
]);

/** S02+ Watchers: one per mode, serving every action chain. */
export const WatcherV2Abi = parseAbi([
  "event RuleMirrored(uint256 indexed chainId, uint256 indexed ruleId, uint32 version, uint8 status, uint256 tokenId)",
  "event Requested(uint256 indexed chainId, uint256 indexed ruleId, uint64 indexed requestId, uint256 tokenId, int24 tick)",
  "event AckSeen(uint256 indexed chainId, uint256 indexed ruleId, uint64 indexed requestId, uint8 status, uint8 reason, bool late)",
  "event TimedOut(uint256 indexed chainId, uint256 indexed ruleId, uint64 indexed requestId, uint8 attempts)",
]);

/** Generation-4 Watcher: a crossing can wait before it acts; expired rules leave their pool; a full pool says so. */
export const WatcherV3Abi = parseAbi([
  "event RuleMirrored(uint256 indexed chainId, uint256 indexed ruleId, uint32 version, uint8 status, uint256 tokenId)",
  "event Requested(uint256 indexed chainId, uint256 indexed ruleId, uint64 indexed requestId, uint256 tokenId, int24 tick, uint48 crossedAt)",
  "event AckSeen(uint256 indexed chainId, uint256 indexed ruleId, uint64 indexed requestId, uint8 status, uint8 reason, bool late)",
  "event TimedOut(uint256 indexed chainId, uint256 indexed ruleId, uint64 indexed requestId, uint8 attempts)",
  "event Waiting(uint256 indexed chainId, uint256 indexed ruleId, int24 tick, uint48 dueAt)",
  "event WaitCleared(uint256 indexed chainId, uint256 indexed ruleId, int24 tick)",
  "event RuleExpired(uint256 indexed chainId, uint256 indexed ruleId)",
  "event PoolNotListed(uint256 indexed chainId, bytes32 indexed poolId, uint256 ruleId)",
]);

/** Testnet: "Move the price" swaps (by a visitor, or the demo mover through Reactive) and Try's grants. */
export const PriceMoverAbi = parseAbi(["event Moved(bytes32 indexed poolId, int24 fromTick, int24 toTick, int24 targetTick, address indexed by)"]);
export const TestnetFunderAbi = parseAbi(["event Funded(address indexed wallet, uint256 eth, uint256 weth, uint256 usdc, uint256 budget)"]);

/** Uniswap v4 PoolManager `Swap` and `ModifyLiquidity` (v4-core IPoolManager). A position's salt is its token id. */
/** The PositionManager's ERC-721 Transfer: a transfer to the zero address is a burn (the position closed). */
export const PositionManagerAbi = parseAbi(["event Transfer(address indexed from, address indexed to, uint256 indexed id)"]);

/** PositionManager reads: who holds a position NFT (an ERC-721 `ownerOf`). */
export const PositionOwnerAbi = parseAbi(["function ownerOf(uint256 id) view returns (address)"]);

export const PoolManagerAbi = parseAbi([
  "event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)",
  "event ModifyLiquidity(bytes32 indexed id, address indexed sender, int24 tickLower, int24 tickUpper, int256 liquidityDelta, bytes32 salt)",
]);

/** Uniswap v4 StateView (v4-periphery lens): the pool's price at a block. */
export const StateViewAbi = parseAbi([
  "function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
  "function getLiquidity(bytes32 poolId) view returns (uint128 liquidity)",
  "function getTickBitmap(bytes32 poolId, int16 tick) view returns (uint256 tickBitmap)",
  "function getTickLiquidity(bytes32 poolId, int24 tick) view returns (uint128 liquidityGross, int128 liquidityNet)",
  "function getPositionInfo(bytes32 poolId, address owner, int24 tickLower, int24 tickUpper, bytes32 salt) view returns (uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128)",
  "function getFeeGrowthInside(bytes32 poolId, int24 tickLower, int24 tickUpper) view returns (uint256 feeGrowthInside0X128, uint256 feeGrowthInside1X128)",
]);

/**
 * A callback transaction: Reactive's operator calls the CallbackProxy's `deliverCallback(version, config)`, where
 * config = abi.encode(CallbackConfiguration_V_1_0 { chainId, recipient, gasLimit, payload }) and payload is our
 * Executor's `execute(…)` or a CopyExecutor's `copyLp(…)` / `copySwap(…)` (reactive-lib-omni ISystemContract; system-smart-contracts omni/CallbackProxy.sol).
 */
export const CallbackDeliveryAbi = parseAbi([
  "function deliverCallback(uint8 version_, bytes config_)",
  "function execute(address rvmId, uint64 requestId, uint256 ruleId, uint32 version, uint256 tokenId, int24 triggerTick, int24 actionTick, int24 bestTick)",
  // generation 5: the Copier's callbacks to a CopyExecutor
  "function copyLp(address rvmId, uint256 followId, uint32 version, uint256 leaderTokenId, bool closing, bytes32 eventKey)",
  "function copySwap(address rvmId, uint256 followId, uint32 version, address tokenIn, uint256 amountIn, address tokenOut, uint256 amountOut, bytes32 eventKey)",
]);

/** Reactive's system contract: each reactive transaction calls `trigger(contract, origin log)`. */
export const SystemTriggerAbi = parseAbi([
  "struct LogRecord { uint256 chainId; address contractAddress; uint256 topic0; uint256 topic1; uint256 topic2; uint256 topic3; bytes data; uint256 blockNumber; uint256 opCode; uint256 blockHash; uint256 txHash; uint256 logIndex; }",
  "function trigger(address contract_, LogRecord log_)",
]);
