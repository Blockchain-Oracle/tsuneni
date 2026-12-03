// The read model the app and the judges query. Keys always include the Executor (rule ids restart per build).
import { index, onchainTable } from "ponder";

/** A rule as it stands (the latest RuleSaved), and the version the Watcher has mirrored. */
export const rule = onchainTable(
  "rule",
  (t) => ({
    id: t.text().primaryKey(), // chainId-executor-ruleId
    chainId: t.integer().notNull(),
    executor: t.hex().notNull(),
    build: t.integer().notNull(), // 1 · 2 · 3
    ruleId: t.bigint().notNull(),
    owner: t.hex().notNull(),
    version: t.integer().notNull(),
    status: t.integer().notNull(), // 1 active · 2 paused · 3 waiting · 4 completed · 5 deleted · 6 stopped · 7 waiting for arrival
    trigger: t.integer().notNull(),
    action: t.integer().notNull(),
    payout: t.integer(),
    options: t.integer(),
    slippageBps: t.integer(),
    maxPerDay: t.integer(),
    interval: t.integer(),
    lastAt: t.bigint(),
    expiresAt: t.bigint(),
    lower: t.integer(),
    upper: t.integer(),
    below: t.integer(),
    above: t.integer(),
    trail: t.integer(),
    buffer: t.integer(),
    maxDrift: t.integer(),
    tokenId: t.bigint(),
    triggerChainId: t.integer(),
    triggerPool: t.hex(),
    actionPool: t.hex(),
    next: t.bigint(),
    tokenIn: t.hex(),
    amount: t.bigint(),
    limit: t.bigint(),
    spent: t.bigint(),
    spent1: t.bigint(),
    minFees: t.bigint(),
    destChainId: t.integer(),
    targetPool: t.hex(),
    moveId: t.hex(),
    maxFeeBps: t.integer(),
    targetBps: t.integer(),
    driftBps: t.integer(),
    wait: t.integer(), // generation 4: seconds a crossing must hold before it acts (0 = at once)
    maxGasPrice: t.bigint(), // generation 4: wei per gas, above it the action skips (0 = no ceiling)
    expired: t.boolean(), // the Watcher dropped it after expiresAt (RuleExpired)
    poolFull: t.boolean(), // the Watcher couldn't list it: its pool was at the rule cap (PoolNotListed)
    attempts: t.integer(), // failed attempts the Watcher counts (AckSeen failed, TimedOut); it stops calling at its maxAttempts (3)
    stopReason: t.integer(), // why the Executor stopped it (Stopped)
    seq: t.bigint(),
    mirroredVersion: t.integer(),
    savedTx: t.hex().notNull(),
    updatedAt: t.bigint().notNull(),
  }),
  (r) => ({ ownerIdx: index().on(r.owner), positionIdx: index().on(r.chainId, r.tokenId) }),
);

/**
 * The Watcher's copy of a rule (its latest RuleMirrored on Lasna). Kept apart from `rule` because chains index
 * independently: the mirror can index before the RuleSaved it copies, and whichever comes second joins the two.
 */
export const mirror = onchainTable("mirror", (t) => ({
  id: t.text().primaryKey(), // rule.id
  watcher: t.hex().notNull(),
  version: t.integer().notNull(),
  status: t.integer().notNull(), // as the Watcher holds it (S01 Watchers: 1 active · 2 paused)
  tokenId: t.bigint(),
  tx: t.hex().notNull(),
  block: t.bigint().notNull(),
  // the Watcher's failure count for this version, from Lasna's events alone (they arrive in order there, while the
  // rule itself is indexed on its own chain, maybe later): with time-outs, and without (a stop-loss's don't count)
  attempts: t.integer(),
  exitAttempts: t.integer(),
}));

/** The Watcher's flags on a rule from Lasna (seconds): kept apart so they survive arriving before the rule itself. */
export const watcherFlag = onchainTable("watcher_flag", (t) => ({
  id: t.text().primaryKey(), // rule.id
  expiredAt: t.bigint(),
  poolFullAt: t.bigint(),
}));

/** One Executor callback or owner-run action: what happened, what it cost, what came back. */
export const action = onchainTable(
  "action",
  (t) => ({
    id: t.text().primaryKey(), // chainId-callbackTx
    chainId: t.integer().notNull(),
    executor: t.hex().notNull(),
    build: t.integer().notNull(),
    ruleId: t.bigint(),
    ruleKey: t.text(), // rule.id
    owner: t.hex(),
    requestId: t.bigint(),
    proofKey: t.text(), // proof.id (Watcher-requested actions only)
    kind: t.text(), // "reactive" · "owner-run" · "baseline"
    status: t.integer(), // 0 done · 1 skipped · 2 failed
    reason: t.integer(),
    tokenId: t.bigint(),
    fromTokenId: t.bigint(), // the position a re-range or move came from (its Lineage event)
    newTokenId: t.bigint(),
    returned0: t.bigint(),
    returned1: t.bigint(),
    zeroForOne: t.boolean(),
    swappedIn: t.bigint(),
    swappedOut: t.bigint(),
    charged: t.bigint(),
    fromFloat: t.bigint(),
    callbackTx: t.hex().notNull(),
    callbackBlock: t.bigint().notNull(),
    callbackTimeMs: t.bigint(),
    gasUsed: t.bigint(),
  }),
  (a) => ({ ownerIdx: index().on(a.owner), ruleIdx: index().on(a.ruleKey), timeIdx: index().on(a.callbackBlock) }),
);

/** The three hashes of one Reactive loop and its latency, joined from both sides in whichever order they index. */
export const proof = onchainTable(
  "proof",
  (t) => ({
    id: t.text().primaryKey(), // actionChainId-executor-requestId
    chainId: t.integer().notNull(), // the action chain
    executor: t.hex().notNull(),
    requestId: t.bigint().notNull(),
    ruleId: t.bigint(),
    watcher: t.hex(),
    reactiveTx: t.hex(),
    reactiveBlock: t.bigint(),
    originKind: t.text(), // "swap" · "rule-saved" · "cron" · "other"
    originChainId: t.integer(),
    originTx: t.hex(),
    originBlock: t.bigint(),
    originTimeMs: t.bigint(),
    callbackTx: t.hex(),
    callbackBlock: t.bigint(),
    callbackTimeMs: t.bigint(),
    latencyMs: t.bigint(), // callback time − origin time
    requestTick: t.integer(), // the tick the Watcher saw when it fired (its Requested event)
    crossedAt: t.bigint(), // generation 4: when the trigger was first crossed (seconds); the wait before acting is apart from the loop's latency
    triggerTick: t.integer(), // the trigger pool's tick and the action pool's tick passed to execute(…)
    actionTick: t.integer(),
    precision: t.text(), // "ms" (both ends on Base) · "s" (an end on a whole-second chain)
    status: t.integer(),
    reason: t.integer(),
  }),
  (p) => ({ timeIdx: index().on(p.callbackBlock) }),
);

/**
 * Liquidity added to or taken from a position in our pools (PoolManager ModifyLiquidity, salt = token id), with the
 * token amounts at that block's price: the deposits and withdrawals that PnL is measured against.
 */
export const cashFlow = onchainTable(
  "cash_flow",
  (t) => ({
    id: t.text().primaryKey(), // event id
    chainId: t.integer().notNull(),
    tokenId: t.bigint().notNull(),
    poolId: t.hex().notNull(),
    sender: t.hex().notNull(),
    liquidityDelta: t.bigint().notNull(),
    amount0: t.bigint().notNull(), // + into the pool, − out of it
    amount1: t.bigint().notNull(),
    tick: t.integer().notNull(), // the pool's tick at that block
    tx: t.hex().notNull(),
    block: t.bigint().notNull(),
    time: t.bigint().notNull(),
  }),
  (c) => ({ positionIdx: index().on(c.chainId, c.tokenId) }),
);

/** Positions that rules act on, and what replaced them (re-range, Move). */
export const position = onchainTable("position", (t) => ({
  id: t.text().primaryKey(), // chainId-tokenId
  chainId: t.integer().notNull(),
  tokenId: t.bigint().notNull(),
  owner: t.hex(),
  pool: t.hex(),
  lower: t.integer(),
  upper: t.integer(),
  state: t.text().notNull(), // "open" · "replaced" · "closed"
  replacedBy: t.bigint(),
  updatedAt: t.bigint().notNull(),
}));

export const budget = onchainTable("budget", (t) => ({
  id: t.text().primaryKey(), // chainId-executor-user
  chainId: t.integer().notNull(),
  executor: t.hex().notNull(),
  user: t.hex().notNull(),
  balance: t.bigint().notNull(),
  owed: t.bigint().notNull(),
  updatedAt: t.bigint().notNull(),
}));

/** A cross-chain Move: bridging on the origin chain, then arrived (opened or not) on the destination. */
export const move = onchainTable("move", (t) => ({
  id: t.hex().primaryKey(), // moveId
  owner: t.hex(),
  fromChainId: t.integer(),
  ruleId: t.bigint(),
  depositId: t.bigint(),
  token: t.hex(),
  amount: t.bigint(),
  outputAmount: t.bigint(),
  toChainId: t.integer(),
  fillDeadline: t.bigint(),
  sentTx: t.hex(),
  sentTimeMs: t.bigint(),
  registeredTx: t.hex(),
  minAmount: t.bigint(),
  arrivedTx: t.hex(),
  arrivedTimeMs: t.bigint(),
  arrivedAmount: t.bigint(),
  opened: t.boolean(),
  arrivedReason: t.integer(),
  newTokenId: t.bigint(),
  state: t.text().notNull(), // "registered" · "bridging" · "arrived" · "arrived-not-opened"
}));

export const pool = onchainTable("pool", (t) => ({
  id: t.text().primaryKey(), // chainId-poolId
  chainId: t.integer().notNull(),
  poolId: t.hex().notNull(),
  tick: t.integer().notNull(),
  sqrtPriceX96: t.bigint().notNull(),
  liquidity: t.bigint().notNull(),
  updatedAt: t.bigint().notNull(),
}));

export const poolPrice = onchainTable(
  "pool_price",
  (t) => ({
    id: t.text().primaryKey(), // event id
    chainId: t.integer().notNull(),
    poolId: t.hex().notNull(),
    tick: t.integer().notNull(),
    sqrtPriceX96: t.bigint().notNull(),
    // the swapper's deltas (v4's Swap event, PoolManager._swap): the input is negative, the output positive
    amount0: t.bigint(),
    amount1: t.bigint(),
    fee: t.integer(), // the swap's fee rate in hundredths of a bip (pips), protocol fee included
    tx: t.hex().notNull(),
    block: t.bigint().notNull(),
    time: t.bigint().notNull(), // seconds
  }),
  (p) => ({ poolTimeIdx: index().on(p.chainId, p.poolId, p.block) }),
);

/** Net liquidity per range in a pool (every ModifyLiquidity, withdrawals subtracting): TVL and liquidity by price. */
export const poolRange = onchainTable(
  "pool_range",
  (t) => ({
    id: t.text().primaryKey(), // chainId-poolId-lower-upper
    chainId: t.integer().notNull(),
    poolId: t.hex().notNull(),
    lower: t.integer().notNull(),
    upper: t.integer().notNull(),
    liquidity: t.bigint().notNull(),
  }),
  (p) => ({ poolIdx: index().on(p.chainId, p.poolId) }),
);

/** Generation 4: a crossed trigger holding for its wait time (Waiting), and how it ended (cleared or sent). */
export const ruleWait = onchainTable("rule_wait", (t) => ({
  id: t.text().primaryKey(), // the rule's key
  chainId: t.integer().notNull(),
  ruleId: t.bigint().notNull(),
  state: t.text().notNull(), // "waiting" · "cleared"
  tick: t.integer().notNull(),
  dueAt: t.bigint(),
  updatedAt: t.bigint().notNull(),
}));

/** Testnet: every PriceMover swap ("Move the price" by a visitor, or the demo mover through Reactive). */
export const priceMove = onchainTable(
  "price_move",
  (t) => ({
    id: t.text().primaryKey(), // chainId-tx-logIndex
    chainId: t.integer().notNull(),
    poolId: t.hex().notNull(),
    fromTick: t.integer().notNull(),
    toTick: t.integer().notNull(),
    targetTick: t.integer().notNull(),
    by: t.hex().notNull(),
    tx: t.hex().notNull(),
    block: t.bigint().notNull(),
    time: t.bigint().notNull(),
  }),
  (m) => ({ txIdx: index().on(m.tx) }),
);

/** Testnet: Try's grants (TestnetFunder.Funded), per wallet and chain. */
export const grant = onchainTable(
  "grant",
  (t) => ({
    id: t.text().primaryKey(), // chainId-tx-logIndex
    chainId: t.integer().notNull(),
    wallet: t.hex().notNull(),
    eth: t.bigint().notNull(),
    weth: t.bigint().notNull(),
    usdc: t.bigint().notNull(),
    budget: t.bigint().notNull(),
    tx: t.hex().notNull(),
    time: t.bigint().notNull(),
  }),
  (g) => ({ walletIdx: index().on(g.wallet) }),
);

/**
 * What an owner did that isn't an action (Activity's other rows): a rule saved, edited, paused, resumed, renewed or
 * deleted, and a gas budget topped up, funded by someone else (Try's grant) or taken back. One row per event.
 */
export const ledger = onchainTable(
  "ledger",
  (t) => ({
    id: t.text().primaryKey(), // tx-logIndex
    chainId: t.integer().notNull(),
    executor: t.hex().notNull(),
    owner: t.hex().notNull(),
    kind: t.text().notNull(), // created · edited · paused · resumed · renewed · started · deleted · topped-up · funded · withdrew
    ruleId: t.bigint(),
    ruleKey: t.text(),
    version: t.integer(),
    amount: t.bigint(), // budget events: the change, in wei (positive)
    balance: t.bigint(),
    tx: t.hex().notNull(),
    block: t.bigint().notNull(),
    time: t.bigint().notNull(),
  }),
  (r) => ({ ownerIdx: index().on(r.owner) }),
);
