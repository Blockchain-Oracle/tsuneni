// Indexing functions. Every action's proof is joined from on-chain data only:
//   the Executor's Ack (callback tx, request id)  ⟷  the Watcher's Requested on Lasna (reactive tx, same request id)
//   and the reactive tx's own input, `trigger(contract, LogRecord)`, which carries the origin chain, block and tx.
// Chains index independently ("multichain"), so either leg may come first; whichever completes the pair computes the
// latency. Charges, payouts, swaps and lineage attach to their action by transaction hash.
import { ponder } from "ponder:registry";
import {
  action, budget, cashFlow, copierFuel, copy, copyTx, follow, followMirror, grant, leader, leaderEvent, ledger, mirror, move,
  nftOwner, pool, poolPrice, poolRange, position, priceMove, proof, rule, ruleWait, watcherFlag,
} from "ponder:schema";
import { amountsForDelta } from "@tsuneni/shared";
import { type Hex, decodeAbiParameters, decodeFunctionData, encodeAbiParameters, keccak256, toFunctionSelector } from "viem";
import { CallbackDeliveryAbi, PositionOwnerAbi, StateViewAbi, SystemTriggerAbi } from "../abis/events";
import { blockTimeMs } from "./blocks";
import {
  BASE,
  MAINNET,
  CRON_EMITTER,
  SYSTEM_CONTRACT,
  copyServedBy,
  deployments,
  servedBy,
  v1WatcherChain,
} from "./deployments";

type Ctx = Parameters<Parameters<typeof ponder.on>[1]>[0]["context"];

const lower = (a: string) => a.toLowerCase() as Hex;
const ruleKey = (chainId: number, executor: string, ruleId: bigint) => `${chainId}-${lower(executor)}-${ruleId}`;
const proofKey = (chainId: number, executor: string, requestId: bigint) => `${chainId}-${lower(executor)}-${requestId}`;
const actionKey = (chainId: number, tx: string) => `${chainId}-${lower(tx)}`;
/** Which build (1, 2, 3) an Executor belongs to. */
function buildOf(executor: string): number {
  for (const [name, byChain] of Object.entries(deployments.executors)) {
    if (Object.values(byChain).flat().includes(lower(executor))) return Number(name.slice(1));
  }
  return 3;
}

/** Fills in the latency once both legs of a proof are known. */
async function complete(context: Ctx, id: string) {
  const p = await context.db.find(proof, { id });
  if (!p || p.callbackTimeMs == null || p.originTimeMs == null || p.originKind === "cron") return;
  await context.db.update(proof, { id }).set({
    latencyMs: p.callbackTimeMs - p.originTimeMs,
    // Base Sepolia stamps blocks in milliseconds (timestampMs); elsewhere whole seconds
    precision: !MAINNET && p.chainId === BASE && p.originChainId === BASE ? "ms" : "s",
  });
}

/** An action row, created or completed by whichever of its events comes first (all from one transaction). */
async function upsertAction(
  context: Ctx,
  event: { transaction: { hash: Hex }; block: { number: bigint; timestamp: bigint }; log: { address: Hex } },
  values: Partial<typeof action.$inferInsert>,
) {
  const chainId = context.chain.id;
  const executor = lower(event.log.address);
  // an unknown time (the block-time read gave up) never replaces the block's own: drop it from both the row and the update
  if (values.callbackTimeMs == null) {
    const { callbackTimeMs: _unknown, ...rest } = values;
    values = rest;
  }
  await context.db
    .insert(action)
    .values({
      id: actionKey(chainId, event.transaction.hash),
      chainId,
      executor,
      build: buildOf(executor),
      callbackTx: event.transaction.hash,
      callbackBlock: event.block.number,
      // every row has a time to sort and page by: the block's (whole seconds) until an Ack gives the exact one
      callbackTimeMs: event.block.timestamp * 1000n,
      kind: "owner-run", // a transaction with no Ack (an owner call, or an Across arrival); an Ack overwrites it
      ...values,
    })
    .onConflictDoUpdate(values);
}

// ---------------------------------------------------------------- the Executor's acknowledgement (every build)

async function onAck(
  event: {
    args: { requestId: bigint; ruleId: bigint; status: number; reason: number; tokenId: bigint };
    transaction: { hash: Hex; input: Hex };
    transactionReceipt?: { gasUsed: bigint };
    block: { number: bigint; timestamp: bigint };
    log: { address: Hex };
  },
  context: Ctx,
) {
  const chainId = context.chain.id;
  const executor = lower(event.log.address);
  const { requestId, ruleId, status, reason, tokenId } = event.args;
  const callbackTimeMs = await blockTimeMs(chainId, event.block.number);
  const kind =
    deployments.baselineExecutors.includes(executor as Hex) ? "baseline" : requestId === 0n ? "owner-run" : "reactive";
  const rk = ruleKey(chainId, executor, ruleId);
  const r = await context.db.find(rule, { id: rk });
  const pk = kind === "reactive" ? proofKey(chainId, executor, requestId) : undefined;
  await upsertAction(context, event, {
    ruleId,
    ruleKey: rk,
    owner: r?.owner,
    requestId,
    proofKey: pk,
    kind,
    status,
    reason,
    tokenId,
    callbackTimeMs,
    gasUsed: event.transactionReceipt?.gasUsed,
  });
  if (!pk) return;
  const ticks = executeTicks(event.transaction.input);
  const callback = {
    ruleId,
    ...ticks,
    callbackTx: event.transaction.hash,
    callbackBlock: event.block.number,
    callbackTimeMs,
    status,
    reason,
  };
  await context.db
    .insert(proof)
    .values({ id: pk, chainId, executor, requestId, ...callback })
    .onConflictDoUpdate(callback);
  await complete(context, pk);
}

/** The call Reactive delivered in a callback transaction (`deliverCallback(version, config)`, config's payload). */
function delivered(input: Hex | undefined) {
  if (!input) return undefined;
  try {
    const outer = decodeFunctionData({ abi: CallbackDeliveryAbi, data: input });
    if (outer.functionName !== "deliverCallback") return undefined;
    const [config] = decodeAbiParameters(
      [{ type: "tuple", components: [{ type: "uint256" }, { type: "address" }, { type: "uint64" }, { type: "bytes" }] }],
      outer.args[1],
    );
    return decodeFunctionData({ abi: CallbackDeliveryAbi, data: config[3] });
  } catch {
    return undefined; // S01's execute had other arguments
  }
}

/** The trigger and action ticks the Watcher passed to execute(…), read from the callback transaction's input. */
function executeTicks(input: Hex) {
  const inner = delivered(input);
  // S01's proofs keep the Watcher's request tick
  return inner?.functionName === "execute" ? { triggerTick: inner.args[5], actionTick: inner.args[6] } : {};
}

for (const c of ["ExecutorV1", "ExecutorV2", "ExecutorV3", "ExecutorV4", "ExecutorV5"] as const) {
  ponder.on(`${c}:Ack`, ({ event, context }) => onAck(event, context));
}

// ---------------------------------------------------------------- the Watcher's request on Lasna (every build)

/** The origin a reactive transaction reacted to, read from its input: `trigger(contract, LogRecord)`. */
function originOf(tx: { to: Hex | null; input: Hex }) {
  if (!tx.to || lower(tx.to) !== SYSTEM_CONTRACT) return undefined;
  try {
    const { args } = decodeFunctionData({ abi: SystemTriggerAbi, data: tx.input });
    const log = args[1];
    return {
      chainId: Number(log.chainId),
      contract: lower(log.contractAddress),
      tx: `0x${log.txHash.toString(16).padStart(64, "0")}` as Hex,
      block: log.blockNumber,
      // the Copier names a leader's event by these (its eventKey)
      txHash: log.txHash,
      logIndex: log.logIndex,
      topic1: log.topic1,
      topic2: log.topic2,
    };
  } catch {
    return undefined;
  }
}

async function onRequested(
  event: { transaction: { hash: Hex; to: Hex | null; input: Hex }; block: { number: bigint }; log: { address: Hex } },
  context: Ctx,
  actionChainId: number,
  ruleId: bigint,
  requestId: bigint,
  tick: number,
  crossedAt?: bigint,
) {
  const watcher = lower(event.log.address);
  const executor = servedBy[watcher]?.[actionChainId];
  if (!executor) return;
  const id = proofKey(actionChainId, executor, requestId);
  const origin = originOf(event.transaction);
  const kind = !origin
    ? "other"
    : origin.contract === CRON_EMITTER
      ? "cron"
      : origin.contract === deployments.poolManager[origin.chainId]
        ? "swap"
        : origin.contract === executor
          ? "rule-saved"
          : "other";
  const reactive = {
    ruleId,
    requestTick: tick,
    crossedAt: crossedAt && crossedAt > 0n ? crossedAt : undefined,
    watcher,
    reactiveTx: event.transaction.hash,
    reactiveBlock: event.block.number,
    originKind: kind,
    originChainId: origin?.chainId,
    originTx: origin?.tx,
    originBlock: origin?.block,
    originTimeMs: origin && kind !== "cron" ? await blockTimeMs(origin.chainId, origin.block) : undefined,
  };
  await context.db
    .insert(proof)
    .values({ id, chainId: actionChainId, executor, requestId, ...reactive })
    .onConflictDoUpdate(reactive);
  await complete(context, id);
}

ponder.on("WatcherV1:Requested", ({ event, context }) =>
  onRequested(
    event, context, v1WatcherChain[lower(event.log.address)] ?? BASE, event.args.ruleId, event.args.requestId, event.args.tick,
  ),
);
ponder.on("WatcherV2:Requested", ({ event, context }) =>
  onRequested(event, context, Number(event.args.chainId), event.args.ruleId, event.args.requestId, event.args.tick),
);
ponder.on("WatcherV3:Requested", async ({ event, context }) => {
  await onRequested(event, context, Number(event.args.chainId), event.args.ruleId, event.args.requestId, event.args.tick, BigInt(event.args.crossedAt));
  // a wait that held ends in this request: the Watcher clears it here without a WaitCleared
  const id = servedRule(event.log.address, Number(event.args.chainId), event.args.ruleId);
  const w = id ? await context.db.find(ruleWait, { id }) : null;
  if (id && w?.state === "waiting") await context.db.update(ruleWait, { id }).set({ state: "acted", tick: event.args.tick, updatedAt: event.block.timestamp });
});

// ---------------------------------------------------------------- rules and the Watcher's mirror

type V1Rule = {
  ruleId: bigint; owner: Hex; poolId: Hex; version: number; active: boolean; tokenId: bigint; tickLower: number;
  tickUpper: number; maxDrift: number; buffer?: number; maxPerDay?: number;
};

async function onRuleSavedV1(
  event: { args: V1Rule; transaction: { hash: Hex }; block: { timestamp: bigint }; log: { address: Hex } },
  context: Ctx,
) {
  const chainId = context.chain.id;
  const executor = lower(event.log.address);
  const a = event.args;
  const id = ruleKey(chainId, executor, a.ruleId);
  const values = {
    mirroredVersion: (await context.db.find(mirror, { id }))?.version ?? null,
    owner: lower(a.owner),
    version: a.version,
    status: a.active ? 1 : 2,
    trigger: 1,
    action: 1,
    tokenId: a.tokenId,
    lower: a.tickLower,
    upper: a.tickUpper,
    maxDrift: a.maxDrift,
    buffer: a.buffer,
    maxPerDay: a.maxPerDay,
    triggerChainId: chainId,
    triggerPool: a.poolId,
    actionPool: a.poolId,
    savedTx: event.transaction.hash,
    updatedAt: event.block.timestamp,
  };
  await context.db
    .insert(rule)
    .values({ id, chainId, executor, build: 1, ruleId: a.ruleId, ...values })
    .onConflictDoUpdate(values);
  await openPosition(context, chainId, a.tokenId, lower(a.owner), a.poolId, a.tickLower, a.tickUpper, event.block.timestamp);
}

ponder.on(
  "ExecutorV1:RuleSaved(uint256 indexed ruleId, address indexed owner, bytes32 indexed poolId, uint32 version, uint8 kind, bool active, uint256 tokenId, int24 tickLower, int24 tickUpper, int24 currentTick, int24 maxDrift)",
  ({ event, context }) => onRuleSavedV1(event, context),
);
ponder.on(
  "ExecutorV1:RuleSaved(uint256 indexed ruleId, address indexed owner, bytes32 indexed poolId, uint32 version, uint8 kind, bool active, uint256 tokenId, int24 tickLower, int24 tickUpper, int24 currentTick, int24 maxDrift, int24 buffer, uint16 maxPerDay)",
  ({ event, context }) => onRuleSavedV1(event, context),
);

type View = {
  version: number; trigger: number; action: number; status: number; payout: number; options: number; slippageBps: number;
  maxPerDay: number; interval: number; lastAt: number; expiresAt: number; lower: number; upper: number; below: number;
  above: number; trail: number; buffer: number; maxDrift: number; tokenId: bigint; triggerChainId: bigint;
  triggerPool: Hex; actionPool: Hex; next: bigint; tokenIn: Hex; amount: bigint; limit: bigint; spent: bigint;
  minFees: bigint; destChainId?: bigint; targetPool?: Hex; moveId?: Hex; maxFeeBps?: number; targetBps?: number;
  driftBps?: number; spent1?: bigint; wait?: number; maxGasPrice?: bigint;
  // generation 5
  shareBps?: number; feeEdgeBps?: number; agreeTicks?: number; checkPool?: Hex;
};

/** The owner calls that look alike in their events: told apart by the function the transaction called. */
const CALLS = {
  leave: toFunctionSelector("leave(address)"),
  setRuleActive: toFunctionSelector("setRuleActive(uint256,bool)"),
  renewRules: toFunctionSelector("renewRules(uint256[],uint48)"),
};
const called = (input: Hex | undefined, sel: Hex) => !!input && input.slice(0, 10).toLowerCase() === sel.toLowerCase();

/** What a RuleSaved means to its owner, against the row before it (status codes: rule table). */
type Shape = { status: number; version: number; tokenId?: bigint | null; triggerPool?: string | null } & Partial<Record<(typeof EDITABLE)[number], unknown>>;
/** Everything updateRule can change (RuleInput's settings); the same values on a new version mean a renewal. */
const EDITABLE = ["below", "above", "trail", "buffer", "slippageBps", "maxPerDay", "interval", "payout", "wait", "options", "maxDrift", "maxGasPrice", "amount", "limit", "minFees", "targetBps", "driftBps", "maxFeeBps", "shareBps", "feeEdgeBps", "agreeTicks", "checkPool"] as const;
const sameSettings = (a: Shape, b: Shape) => EDITABLE.every((k) => String(a[k] ?? 0) === String(b[k] ?? 0));

function ruleChange(before: Shape | undefined, v: Shape, input?: Hex): string | null {
  if (!before) return v.status === 3 ? null : "created"; // a waiting next step is part of its exit's save
  if (before.status !== v.status) {
    if (v.status === 2) return "paused";
    // setRuleActive bumps the version too: only renewRules is a renewal
    if (v.status === 1 && before.status === 2) return called(input, CALLS.renewRules) ? "renewed" : "resumed";
    if (v.status === 1 && before.status === 3) return "started";
    if (v.status === 1 && before.status === 6) return "renewed";
    if (v.status === 5) return "deleted";
    return null; // completed or stopped: the action or the stop says so
  }
  if (before.version === v.version) return null;
  // carried to another position (a re-range, a Move's arrival): the action says so, not an owner's change
  if (String(before.tokenId ?? 0) !== String(v.tokenId ?? 0) || (before.triggerPool ?? "") !== (v.triggerPool ?? "")) return null;
  // a new version, live or paused: the same settings are a renewal (renewRules), others an edit (updateRule)
  return v.status === 1 || v.status === 2 ? (sameSettings(before, v) ? "renewed" : "edited") : null;
}

async function onRuleSaved(
  event: {
    args: { ruleId: bigint; owner: Hex; seq: bigint; rule: View };
    transaction: { hash: Hex; input?: Hex };
    block: { timestamp: bigint; number: bigint };
    log: { address: Hex; logIndex: number };
  },
  context: Ctx,
  build: number,
) {
  const chainId = context.chain.id;
  const executor = lower(event.log.address);
  const { ruleId, owner, seq } = event.args;
  const v = event.args.rule;
  const id = ruleKey(chainId, executor, ruleId);
  const existing = await context.db.find(rule, { id });
  if (existing?.seq != null && existing.seq >= seq) return; // an older event: a newer state is already here
  // a new version (an edit, a renewal) clears the Watcher's failure count, as the Watcher's own `fresh` does; a new
  // expiry alone (renewExpiry) only relists it, so an auto-paused rule stays shown as stopped
  const newVersion = !existing || existing.version !== v.version;
  const relisted = newVersion || existing.expiresAt !== BigInt(v.expiresAt);
  const seen = await context.db.find(mirror, { id });
  // a flag the Watcher raised at or after this save belongs to it (Lasna was indexed first); an older one is cleared
  const flag = relisted ? await context.db.find(watcherFlag, { id }) : null;
  const since = (at: bigint | null | undefined) => at != null && at >= event.block.timestamp;
  const values = {
    owner: lower(owner), version: v.version, status: v.status, trigger: v.trigger, action: v.action, payout: v.payout,
    options: v.options, slippageBps: v.slippageBps, maxPerDay: v.maxPerDay, interval: v.interval,
    lastAt: BigInt(v.lastAt), expiresAt: BigInt(v.expiresAt), lower: v.lower, upper: v.upper, below: v.below,
    above: v.above, trail: v.trail, buffer: v.buffer, maxDrift: v.maxDrift, tokenId: v.tokenId,
    triggerChainId: Number(v.triggerChainId), triggerPool: v.triggerPool, actionPool: v.actionPool, next: v.next,
    tokenIn: v.tokenIn, amount: v.amount, limit: v.limit, spent: v.spent, minFees: v.minFees,
    destChainId: v.destChainId == null ? undefined : Number(v.destChainId), targetPool: v.targetPool,
    moveId: v.moveId, maxFeeBps: v.maxFeeBps, targetBps: v.targetBps, driftBps: v.driftBps, spent1: v.spent1,
    wait: v.wait, maxGasPrice: v.maxGasPrice,
    shareBps: v.shareBps, feeEdgeBps: v.feeEdgeBps, agreeTicks: v.agreeTicks, checkPool: v.checkPool,
    seq, savedTx: event.transaction.hash, updatedAt: event.block.timestamp,
    mirroredVersion: seen?.version ?? null,
    ...(relisted ? { expired: since(flag?.expiredAt), poolFull: since(flag?.poolFullAt) } : {}),
    // the Watcher's count for this version, if Lasna got here first; a new version not yet mirrored starts at 0
    ...(seen && seen.version === v.version ? { attempts: v.action === 2 ? (seen.exitAttempts ?? 0) : (seen.attempts ?? 0) } : newVersion ? { attempts: 0 } : {}),
    ...(v.status !== 6 ? { stopReason: null } : {}),
  };
  await context.db.insert(rule).values({ id, chainId, executor, build, ruleId, ...values }).onConflictDoUpdate(values);
  // the owner's side of it, for Activity: what changed, if anything they did (an action's own bookkeeping, a
  // completion or an expiry-only renewal adds no row)
  const change = ruleChange(existing ?? undefined, v, event.transaction.input);
  // a protection rule a copy armed for its follower (inside the Copier's callback), not one the owner made
  const call = change === "created" ? delivered(event.transaction.input)?.functionName : undefined;
  const kind = call === "copyLp" || call === "copySwap" ? "copy-armed" : change;
  if (kind) {
    await context.db
      .insert(ledger)
      .values({
        id: `${event.transaction.hash}-${event.log.logIndex}`,
        chainId, executor, owner: lower(owner), kind, ruleId, ruleKey: id, version: v.version,
        tx: event.transaction.hash, block: event.block.number, time: event.block.timestamp,
      })
      .onConflictDoNothing();
  }
  if (v.tokenId !== 0n && v.action !== 5 && v.action !== 7) {
    await openPosition(context, chainId, v.tokenId, lower(owner), v.actionPool, v.lower, v.upper, event.block.timestamp);
  }
}

ponder.on("ExecutorV2:RuleSaved", ({ event, context }) => onRuleSaved(event, context, 2));
ponder.on("ExecutorV3:RuleSaved", ({ event, context }) => onRuleSaved(event, context, 3));
ponder.on("ExecutorV4:RuleSaved", ({ event, context }) => onRuleSaved(event, context, 4));
ponder.on("ExecutorV5:RuleSaved", ({ event, context }) => onRuleSaved(event, context, 5));

async function openPosition(
  context: Ctx, chainId: number, tokenId: bigint, owner: Hex, poolId: Hex, lowerTick: number, upperTick: number, at: bigint,
) {
  const id = `${chainId}-${tokenId}`;
  const values = { owner, pool: poolId, lower: lowerTick, upper: upperTick, updatedAt: at };
  await context.db
    .insert(position)
    .values({ id, chainId, tokenId, state: "open", ...values })
    .onConflictDoUpdate(values);
}

/** Records the Watcher's copy, then marks the rule if its RuleSaved has already indexed (else RuleSaved joins it). */
async function onMirrored(
  context: Ctx,
  event: { transaction: { hash: Hex }; block: { number: bigint; timestamp: bigint }; log: { address: Hex } },
  chainId: number,
  ruleId: bigint,
  version: number,
  status: number,
  tokenId: bigint,
) {
  const watcher = lower(event.log.address);
  const executor = servedBy[watcher]?.[chainId];
  if (!executor) return;
  const id = ruleKey(chainId, executor, ruleId);
  const values = { watcher, version, status, tokenId, tx: event.transaction.hash, block: event.block.number };
  const before = await context.db.find(mirror, { id });
  const fresh = !before || before.version !== version;
  const counts = fresh ? { attempts: 0, exitAttempts: 0 } : {};
  await context.db.insert(mirror).values({ id, ...values, ...counts }).onConflictDoUpdate({ ...values, ...counts });
  if (await context.db.find(rule, { id }))
    await context.db.update(rule, { id }).set({ mirroredVersion: version, ...(fresh ? { attempts: 0 } : {}) });
  // a new version waits afresh: the Watcher ends the old wait without a WaitCleared
  if (fresh && (await context.db.find(ruleWait, { id }))?.state === "waiting")
    await context.db.update(ruleWait, { id }).set({ state: "cleared", updatedAt: event.block.timestamp });
}

ponder.on("WatcherV1:RuleMirrored", ({ event, context }) =>
  onMirrored(
    context, event, v1WatcherChain[lower(event.log.address)] ?? BASE, event.args.ruleId, event.args.version,
    event.args.active ? 1 : 2, event.args.tokenId,
  ),
);
ponder.on("WatcherV2:RuleMirrored", ({ event, context }) =>
  onMirrored(
    context, event, Number(event.args.chainId), event.args.ruleId, event.args.version, event.args.status,
    event.args.tokenId,
  ),
);
ponder.on("WatcherV3:RuleMirrored", ({ event, context }) =>
  onMirrored(
    context, event, Number(event.args.chainId), event.args.ruleId, event.args.version, event.args.status,
    event.args.tokenId,
  ),
);

// ---------------------------------------------------------------- generation 4: waits, expiry, full pools

/** The rule a generation-4 Watcher event names (the Executor its chain's Watcher serves). */
function servedRule(watcherAddr: string, chainId: number, ruleId: bigint) {
  const executor = servedBy[lower(watcherAddr)]?.[chainId];
  return executor ? ruleKey(chainId, executor, ruleId) : null;
}

ponder.on("WatcherV3:Waiting", async ({ event, context }) => {
  const chainId = Number(event.args.chainId);
  const id = servedRule(event.log.address, chainId, event.args.ruleId);
  if (!id) return;
  const values = { state: "waiting", tick: event.args.tick, dueAt: BigInt(event.args.dueAt), updatedAt: event.block.timestamp };
  await context.db.insert(ruleWait).values({ id, chainId, ruleId: event.args.ruleId, ...values }).onConflictDoUpdate(values);
});

ponder.on("WatcherV3:WaitCleared", async ({ event, context }) => {
  const chainId = Number(event.args.chainId);
  const id = servedRule(event.log.address, chainId, event.args.ruleId);
  if (!id) return;
  const values = { state: "cleared", tick: event.args.tick, updatedAt: event.block.timestamp };
  await context.db.insert(ruleWait).values({ id, chainId, ruleId: event.args.ruleId, ...values }).onConflictDoUpdate(values);
});

// The Watcher's flags on a rule (expired, not listed) arrive from Lasna, maybe before the rule itself is indexed on its
// own chain: kept with their time, and applied to the rule now if it's there, or by onRuleSaved when it arrives (a flag
// raised at or after a save belongs to that save; an older one is cleared by it).
async function flagRule(context: Ctx, id: string, set: { expiredAt?: bigint; poolFullAt?: bigint }) {
  await context.db.insert(watcherFlag).values({ id, ...set }).onConflictDoUpdate(set);
  if (await context.db.find(rule, { id }))
    await context.db.update(rule, { id }).set(set.expiredAt != null ? { expired: true } : { poolFull: true });
}

ponder.on("WatcherV3:RuleExpired", async ({ event, context }) => {
  const id = servedRule(event.log.address, Number(event.args.chainId), event.args.ruleId);
  if (id) await flagRule(context, id, { expiredAt: event.block.timestamp });
});

// the Watcher's failure count, as it keeps it: a failed action or a request that timed out counts (a stop-loss's
// time-outs don't: it keeps retrying), a done one clears it, and so does a new version mirrored
// Counted on the mirror (Lasna's own order), then copied to the rule when it's there; a rule indexed later reads the
// mirror's count when it's saved (onRuleSaved).
async function countFailure(context: Ctx, id: string, next: (m: { attempts: number; exitAttempts: number }) => { attempts: number; exitAttempts: number }) {
  const m = await context.db.find(mirror, { id });
  if (!m) return;
  const counts = next({ attempts: m.attempts ?? 0, exitAttempts: m.exitAttempts ?? 0 });
  await context.db.update(mirror, { id }).set(counts);
  const r = await context.db.find(rule, { id });
  if (r) await context.db.update(rule, { id }).set({ attempts: r.action === 2 ? counts.exitAttempts : counts.attempts }); // EXIT
}

ponder.on("WatcherV3:AckSeen", async ({ event, context }) => {
  const id = servedRule(event.log.address, Number(event.args.chainId), event.args.ruleId);
  if (!id) return;
  if (event.args.status === 0) await countFailure(context, id, () => ({ attempts: 0, exitAttempts: 0 }));
  else if (event.args.status === 2) await countFailure(context, id, (c) => ({ attempts: c.attempts + 1, exitAttempts: c.exitAttempts + 1 }));
});

ponder.on("WatcherV3:TimedOut", async ({ event, context }) => {
  const id = servedRule(event.log.address, Number(event.args.chainId), event.args.ruleId);
  if (!id) return;
  // the Watcher counts a time-out for every rule but a stop-loss (it keeps retrying while its level holds)
  await countFailure(context, id, (c) => ({ attempts: Number(event.args.attempts), exitAttempts: c.exitAttempts }));
});

ponder.on("WatcherV3:PoolNotListed", async ({ event, context }) => {
  const id = servedRule(event.log.address, Number(event.args.chainId), event.args.ruleId);
  if (id) await flagRule(context, id, { poolFullAt: event.block.timestamp });
});

// ---------------------------------------------------------------- Testnet: price moves and Try's grants

ponder.on("PriceMover:Moved", async ({ event, context }) => {
  await context.db.insert(priceMove).values({
    id: `${context.chain.id}-${event.transaction.hash}-${event.log.logIndex}`,
    chainId: context.chain.id,
    poolId: event.args.poolId,
    fromTick: event.args.fromTick,
    toTick: event.args.toTick,
    targetTick: event.args.targetTick,
    by: lower(event.args.by),
    tx: event.transaction.hash,
    block: event.block.number,
    time: event.block.timestamp,
  });
});

ponder.on("TestnetFunder:Funded", async ({ event, context }) => {
  await context.db.insert(grant).values({
    id: `${context.chain.id}-${event.transaction.hash}-${event.log.logIndex}`,
    chainId: context.chain.id,
    wallet: lower(event.args.wallet),
    eth: event.args.eth,
    weth: event.args.weth,
    usdc: event.args.usdc,
    budget: event.args.budget,
    tx: event.transaction.hash,
    time: event.block.timestamp,
  });
});

// ---------------------------------------------------------------- what an action did (same transaction as its Ack)

for (const c of ["ExecutorV1", "ExecutorV2", "ExecutorV3", "ExecutorV4", "ExecutorV5"] as const) {
  ponder.on(`${c}:Lineage`, async ({ event, context }) => {
    const chainId = context.chain.id;
    await upsertAction(context, event, { fromTokenId: event.args.oldTokenId, newTokenId: event.args.newTokenId });
    const old = `${chainId}-${event.args.oldTokenId}`;
    if (await context.db.find(position, { id: old })) {
      await context.db
        .update(position, { id: old })
        .set({ state: "replaced", replacedBy: event.args.newTokenId, updatedAt: event.block.timestamp });
    }
  });
  ponder.on(`${c}:Returned`, ({ event, context }) =>
    upsertAction(context, event, { returned0: event.args.amount0, returned1: event.args.amount1 }),
  );
  ponder.on(`${c}:Charged`, async ({ event, context }) => {
    await upsertAction(context, event, { charged: event.args.amount, fromFloat: event.args.fromFloat });
    if (lower(event.args.user) !== "0x0000000000000000000000000000000000000000") {
      await setBudget(context, event, event.args.user, event.args.balance, undefined);
    }
  });
  ponder.on(`${c}:BudgetChanged`, ({ event, context }) => onBudgetChanged(event, context));
}

/** A gas budget changed (an Executor's for rules, a CopyExecutor's for copies): a top-up, Try's grant (someone else
 *  paid), or a withdrawal or leaving, one Activity row each. */
async function onBudgetChanged(
  event: {
    args: { user: Hex; balance: bigint; owed: bigint };
    transaction: { hash: Hex; from: Hex; input: Hex };
    block: { number: bigint; timestamp: bigint };
    log: { address: Hex; logIndex: number };
  },
  context: Ctx,
) {
  const executor = lower(event.log.address);
  const user = lower(event.args.user);
  const prev = await context.db.find(budget, { id: `${context.chain.id}-${executor}-${user}` });
  const before = prev?.balance ?? 0n;
  const after = event.args.balance;
  // a payment repays what's owed first, then adds the rest: both are what was paid, whether the owner sent it or
  // Try's funder did (an internal topUpFor). Leaving also zeroes what's owed, but forgives it.
  const repaid = !called(event.transaction.input, CALLS.leave) && prev && prev.owed > event.args.owed ? prev.owed - event.args.owed : 0n;
  if (after !== before || repaid > 0n) {
    const up = after > before || repaid > 0n;
    await context.db
      .insert(ledger)
      .values({
        id: `${event.transaction.hash}-${event.log.logIndex}`,
        chainId: context.chain.id, executor, owner: user,
        kind: up ? (lower(event.transaction.from) === user ? "topped-up" : "funded") : "withdrew",
        amount: up ? (after > before ? after - before : 0n) + repaid : before - after, balance: after,
        tx: event.transaction.hash, block: event.block.number, time: event.block.timestamp,
      })
      .onConflictDoNothing();
  }
  await setBudget(context, event, event.args.user, event.args.balance, event.args.owed);
}

for (const c of ["ExecutorV2", "ExecutorV3", "ExecutorV4", "ExecutorV5"] as const) {
  ponder.on(`${c}:Swapped`, ({ event, context }) =>
    upsertAction(context, event, {
      zeroForOne: event.args.zeroForOne,
      swappedIn: event.args.amountIn,
      swappedOut: event.args.amountOut,
    }),
  );
}

async function setBudget(
  context: Ctx,
  event: { block: { timestamp: bigint }; log: { address: Hex } },
  user: Hex,
  balance: bigint,
  owed: bigint | undefined,
) {
  const chainId = context.chain.id;
  const executor = lower(event.log.address);
  const id = `${chainId}-${executor}-${lower(user)}`;
  const values = { balance, updatedAt: event.block.timestamp, ...(owed === undefined ? {} : { owed }) };
  await context.db
    .insert(budget)
    .values({ id, chainId, executor, user: lower(user), owed: owed ?? 0n, ...values })
    .onConflictDoUpdate(values);
}

// ---------------------------------------------------------------- cross-chain Moves

// why a rule stopped (its position closed, changed hands, or lost Tsuneni's permission): the card says so
for (const c of ["ExecutorV2", "ExecutorV3", "ExecutorV4", "ExecutorV5"] as const) ponder.on(`${c}:Stopped`, async ({ event, context }) => {
  const id = ruleKey(context.chain.id, lower(event.log.address), event.args.ruleId);
  if (await context.db.find(rule, { id })) await context.db.update(rule, { id }).set({ stopReason: event.args.reason });
});

for (const c of ["ExecutorV3", "ExecutorV4", "ExecutorV5"] as const) ponder.on(`${c}:MoveRegistered`, async ({ event, context }) => {
  const values = {
    owner: lower(event.args.owner),
    toChainId: context.chain.id,
    registeredTx: event.transaction.hash,
    minAmount: event.args.minAmount,
  };
  await context.db.insert(move).values({ id: event.args.moveId, state: "registered", ...values }).onConflictDoUpdate(values);
});

for (const c of ["ExecutorV3", "ExecutorV4", "ExecutorV5"] as const) ponder.on(`${c}:BridgeSent`, async ({ event, context }) => {
  const values = {
    fromChainId: context.chain.id,
    ruleId: event.args.ruleId,
    depositId: event.args.depositId,
    token: lower(event.args.token),
    amount: event.args.amount,
    outputAmount: event.args.outputAmount,
    toChainId: Number(event.args.destChainId),
    fillDeadline: BigInt(event.args.fillDeadline),
    sentTx: event.transaction.hash,
    sentTimeMs: await blockTimeMs(context.chain.id, event.block.number),
  };
  const existing = await context.db.find(move, { id: event.args.moveId });
  const state = existing?.state?.startsWith("arrived") ? existing.state : "bridging";
  await context.db.insert(move).values({ id: event.args.moveId, state, ...values }).onConflictDoUpdate({ ...values, state });
});

for (const c of ["ExecutorV3", "ExecutorV4", "ExecutorV5"] as const) ponder.on(`${c}:Arrived`, async ({ event, context }) => {
  await upsertAction(context, event, { kind: "arrival", owner: lower(event.args.owner), newTokenId: event.args.tokenId });
  if (event.args.moveId === `0x${"0".repeat(64)}`) return; // an unreadable message: nothing to join
  const values = {
    owner: lower(event.args.owner),
    toChainId: context.chain.id,
    arrivedTx: event.transaction.hash,
    arrivedTimeMs: await blockTimeMs(context.chain.id, event.block.number),
    arrivedAmount: event.args.amount,
    opened: event.args.opened,
    arrivedReason: event.args.reason,
    newTokenId: event.args.opened ? event.args.tokenId : undefined,
    state: event.args.opened ? "arrived" : "arrived-not-opened",
  };
  await context.db.insert(move).values({ id: event.args.moveId, ...values }).onConflictDoUpdate(values);
});

// ---------------------------------------------------------------- generation 5: copy trading
// A copy's proof joins three legs like a rule's: the leader's own transaction (read from the Copier's first reaction to
// it), the Copier's reaction on Reactive (CopySent, or CopyHeld when the follower's budget was short) and the
// CopyExecutor's callback (CopyDone). Each copy is keyed by its follow and the leader's event (the Copier's eventKey).

const followKey = (chainId: number, copyExecutor: string, followId: bigint) => `${chainId}-${lower(copyExecutor)}-${followId}`;
const copyKey = (fk: string, eventKey: Hex) => `${fk}-${lower(eventKey)}`;
const addressOf = (word: bigint) => `0x${word.toString(16).padStart(40, "0").slice(-40)}` as Hex;
const DUPLICATE = 12; // Reasons.DUPLICATE: a second delivery of a copy already made
const BUDGET_EMPTY = 5; // Reasons.BUDGET_EMPTY
const COPY_SWAP = 9;
const copyState = (status: number) => (status === 0 ? "done" : status === 1 ? "skipped" : "failed");

/** What a FollowSaved means to its owner, against the row before it. */
function followChange(before: { status: number; version: number } | undefined, v: { status: number; version: number }) {
  if (!before) return "followed";
  if (before.status !== v.status) {
    if (v.status === 2) return "follow-paused";
    if (v.status === 1) return "follow-resumed";
    if (v.status === 5) return "unfollowed";
    return null;
  }
  return before.version !== v.version ? "follow-edited" : null;
}

ponder.on("CopyExecutor:FollowSaved", async ({ event, context }) => {
  const chainId = context.chain.id;
  const copyExecutor = lower(event.log.address);
  const { followId, owner, leader: who, seq } = event.args;
  const v = event.args.follow;
  const id = followKey(chainId, copyExecutor, followId);
  const existing = await context.db.find(follow, { id });
  if (existing?.seq != null && existing.seq >= seq) return; // an older event: a newer state is already here
  const seen = await context.db.find(followMirror, { id }); // the Copier's copy, if Lasna got here first
  const values = {
    owner: lower(owner), leader: lower(who), version: v.version, action: v.action, status: v.status, side: v.side,
    payout: v.payout, slippageBps: v.slippageBps, shareBps: v.shareBps, maxPerDay: v.maxPerDay, interval: v.interval,
    expiresAt: BigInt(v.expiresAt), maxDrift: v.maxDrift, sourceChainId: Number(v.sourceChainId), pool: v.pool,
    cap0: v.cap0, cap1: v.cap1, dayCap0: v.dayCap0, dayCap1: v.dayCap1, protect: v.protect, belowTicks: v.belowTicks,
    aboveTicks: v.aboveTicks, minValue0: v.minValue0, seq, savedTx: event.transaction.hash, updatedAt: event.block.timestamp,
    ...(seen ? { mirroredVersion: seen.version, listed: seen.listed } : {}),
  };
  await context.db
    .insert(follow)
    .values({ id, chainId, copyExecutor, followId, createdAt: event.block.timestamp, ...values })
    .onConflictDoUpdate(values);
  const kind = followChange(existing ?? undefined, v);
  if (kind) {
    await context.db
      .insert(ledger)
      .values({
        id: `${event.transaction.hash}-${event.log.logIndex}`,
        chainId, executor: copyExecutor, owner: lower(owner), kind, followKey: id, version: v.version,
        tx: event.transaction.hash, block: event.block.number, time: event.block.timestamp,
      })
      .onConflictDoNothing();
  }
});

/** The Copier's view of a follow: kept on its own (Lasna may be ahead), then copied onto the follow if it's here. */
async function mirrorFollow(context: Ctx, id: string, set: { version?: number; status?: number; listed: boolean; block: bigint }) {
  const before = await context.db.find(followMirror, { id });
  if (!before && (set.version == null || set.status == null)) return; // a hold before any mirror: nothing to amend
  const values = { version: set.version ?? before!.version, status: set.status ?? before!.status, listed: set.listed, block: set.block };
  await context.db.insert(followMirror).values({ id, ...values }).onConflictDoUpdate(values);
  if (await context.db.find(follow, { id })) {
    await context.db.update(follow, { id }).set({ mirroredVersion: values.version, listed: values.listed });
  }
}

ponder.on("Copier:FollowMirrored", async ({ event, context }) => {
  const chainId = Number(event.args.chainId);
  const ce = copyServedBy[lower(event.log.address)]?.[chainId];
  if (!ce) return;
  await mirrorFollow(context, followKey(chainId, ce, event.args.followId), {
    version: event.args.version, status: event.args.status, listed: event.args.listed, block: event.block.number,
  });
});

/**
 * The leader's event a Copier reaction names, recorded once: the first reaction to it was triggered by the leader's
 * own log (its input is `trigger(contract, LogRecord)`), so the log there hashes to the event key. Later reactions that
 * drain a queue were triggered by something else (a CopyDone, the cron) and read the row the first one left.
 */
async function noteLeaderEvent(
  context: Ctx,
  event: { transaction: { hash: Hex; to: Hex | null; input: Hex } },
  eventKey: Hex,
  who: Hex | undefined,
) {
  const id = lower(eventKey);
  const known = await context.db.find(leaderEvent, { id });
  // a swap recorded before its leader was known (see below) takes it from a later reaction's follow
  if (known && !(known.kind === "swap" && !known.leader && who)) return known;
  const o = originOf(event.transaction);
  const key = o
    ? keccak256(encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "uint256" }], [BigInt(o.chainId), o.txHash, o.logIndex]))
    : null;
  if (!o || key !== id) {
    // a later reaction (a queue drain) can't read the trigger log: it names the leader, not the side
    if (!known) return null;
    await context.db.update(leaderEvent, { id }).set({ leader: lower(who!) });
    return { ...known, leader: lower(who!) };
  }
  const isPosition = o.contract === deployments.positionManager[o.chainId];
  const closing = isPosition && o.topic1 !== 0n;
  // a position's leader is in its Transfer (from when it leaves, to when minted); a swap's comes from its follow. On a
  // cold backfill Lasna runs ahead of the follow's chain (multichain ordering), so the follow may not be in yet: then
  // it is whichever side of the trigger transfer the Copier watches (LeaderWatched is on Lasna, so always in by now)
  let leaderOf: Hex | null = isPosition ? addressOf(closing ? o.topic1 : o.topic2) : who ? lower(who) : null;
  if (!leaderOf && !isPosition) {
    for (const a of [addressOf(o.topic1), addressOf(o.topic2)]) {
      if (await context.db.find(leader, { id: `${o.chainId}-${a}` })) {
        leaderOf = a;
        break;
      }
    }
  }
  // a swap's trigger is one of its token transfers: WETH leaving the leader (or USDC arriving) is a sale of WETH
  const weth = deployments.tokens[o.chainId]?.[1];
  const sends = !!leaderOf && addressOf(o.topic1) === leaderOf;
  const side = isPosition || !leaderOf || !weth ? null : (o.contract === weth) === sends ? "sell" : "buy";
  if (known) {
    if (!leaderOf) return known;
    await context.db.update(leaderEvent, { id }).set({ leader: leaderOf, side });
    return { ...known, leader: leaderOf, side };
  }
  const row = {
    id,
    chainId: o.chainId,
    leader: leaderOf,
    kind: isPosition ? (closing ? "close" : "position") : "swap",
    side,
    tx: o.tx,
    block: o.block,
    timeMs: await blockTimeMs(o.chainId, o.block),
    reactiveTx: event.transaction.hash,
  };
  await context.db.insert(leaderEvent).values(row).onConflictDoNothing();
  return row;
}

/** Fills in a copy's latency once its leader's time and its callback's time are both known. */
async function completeCopy(context: Ctx, id: string) {
  const c = await context.db.find(copy, { id });
  if (!c || c.callbackTimeMs == null || c.originTimeMs == null) return;
  await context.db.update(copy, { id }).set({
    latencyMs: c.callbackTimeMs - c.originTimeMs,
    precision: !MAINNET && c.chainId === BASE && c.originChainId === BASE ? "ms" : "s",
  });
}

/** The Copier's side of one copy (sent, or held for budget): joined to the callback if that indexed first. */
async function onCopyReaction(
  context: Ctx,
  event: { transaction: { hash: Hex; to: Hex | null; input: Hex }; block: { number: bigint }; log: { address: Hex } },
  args: { chainId: bigint; followId: bigint; eventKey: Hex },
  held: { reason: number } | null,
  action?: number,
) {
  const chainId = Number(args.chainId);
  const ce = copyServedBy[lower(event.log.address)]?.[chainId];
  if (!ce) return;
  const fk = followKey(chainId, ce, args.followId);
  const f = await context.db.find(follow, { id: fk });
  const le = await noteLeaderEvent(context, event, args.eventKey, f?.leader ?? undefined);
  const id = copyKey(fk, args.eventKey);
  const reactive = {
    owner: f?.owner, leader: le?.leader ?? f?.leader, action: action ?? f?.action,
    reactiveTx: event.transaction.hash, reactiveBlock: event.block.number,
    queued: le ? le.reactiveTx !== event.transaction.hash : undefined,
    originChainId: le?.chainId, originTx: le?.tx, originBlock: le?.block, originTimeMs: le?.timeMs ?? undefined,
  };
  const prior = await context.db.find(copy, { id });
  if (prior) {
    // the callback indexed first: its outcome stands
    await context.db.update(copy, { id }).set(reactive);
  } else {
    await context.db.insert(copy).values({
      id, chainId, copyExecutor: ce, followId: args.followId, followKey: fk, eventKey: lower(args.eventKey),
      state: held ? "held" : "sent", ...(held ? { reason: held.reason } : {}), ...reactive,
    });
  }
  await completeCopy(context, id);
  // a swap follow short of budget leaves its leader's list until a top-up (the Copier emits no FollowMirrored then)
  if (held?.reason === BUDGET_EMPTY && (f?.action ?? action) === COPY_SWAP) {
    await mirrorFollow(context, fk, { listed: false, block: event.block.number });
  }
}

ponder.on("Copier:CopySent", ({ event, context }) => onCopyReaction(context, event, event.args, null, event.args.action));
ponder.on("Copier:CopyHeld", ({ event, context }) => onCopyReaction(context, event, event.args, { reason: event.args.reason }));

ponder.on("Copier:CopyQueued", async ({ event, context }) => {
  const le = await noteLeaderEvent(context, event, event.args.eventKey, lower(event.args.leader));
  if (le) await context.db.update(leaderEvent, { id: le.id }).set({ left: event.args.left });
});

ponder.on("Copier:QueueDropped", async ({ event, context }) => {
  const id = lower(event.args.eventKey);
  if (await context.db.find(leaderEvent, { id })) {
    await context.db.update(leaderEvent, { id }).set({ dropped: true, left: event.args.left });
  }
});

async function setLeader(context: Ctx, chainId: number, who: Hex, set: { positions?: boolean; swaps?: boolean; cappedDay?: number }, at: bigint) {
  const address = lower(who);
  const values = { ...set, updatedAt: at };
  await context.db.insert(leader).values({ id: `${chainId}-${address}`, chainId, address, ...values }).onConflictDoUpdate(values);
}

ponder.on("Copier:LeaderWatched", ({ event, context }) =>
  setLeader(context, Number(event.args.chainId), event.args.leader, { positions: event.args.positions, swaps: event.args.swaps }, event.block.timestamp),
);
ponder.on("Copier:LeaderCapped", ({ event, context }) =>
  setLeader(context, Number(event.args.chainId), event.args.leader, { cappedDay: event.args.day }, event.block.timestamp),
);

ponder.on("Copier:FuelLow", async ({ event, context }) => {
  await context.db
    .insert(copierFuel)
    .values({ id: `${event.transaction.hash}-${event.log.logIndex}`, balance: event.args.balance, time: event.block.timestamp })
    .onConflictDoNothing();
});

ponder.on("CopyExecutor:CopyDone", async ({ event, context }) => {
  const chainId = context.chain.id;
  const ce = lower(event.log.address);
  const { followId, eventKey, owner, status, reason, tokenId, spent, got } = event.args;
  const fk = followKey(chainId, ce, followId);
  const id = copyKey(fk, eventKey);
  const prior = await context.db.find(copy, { id });
  if (reason === DUPLICATE && prior?.status != null) return; // a second delivery: the first one's outcome stands
  const call = delivered(event.transaction.input);
  const txId = `${chainId}-${event.transaction.hash}`;
  const charge = await context.db.find(copyTx, { id: txId });
  const callbackTimeMs = await blockTimeMs(chainId, event.block.number);
  const values = {
    owner: lower(owner), state: copyState(status), status, reason, tokenId, spent, got,
    callbackTx: event.transaction.hash, callbackBlock: event.block.number,
    callbackTimeMs: callbackTimeMs ?? event.block.timestamp * 1000n, gasUsed: event.transactionReceipt?.gasUsed,
    ...(call?.functionName === "copyLp" ? { action: 8, leaderTokenId: call.args[3], closing: call.args[4] } : {}),
    ...(call?.functionName === "copySwap"
      ? { action: COPY_SWAP, closing: false, tokenIn: lower(call.args[3]), leaderIn: call.args[4], tokenOut: lower(call.args[5]), leaderOut: call.args[6] }
      : {}),
    ...(charge?.charged != null ? { charged: charge.charged, fromFloat: charge.fromFloat } : {}),
  };
  if (prior) await context.db.update(copy, { id }).set(values);
  else {
    const f = await context.db.find(follow, { id: fk });
    await context.db.insert(copy).values({
      id, chainId, copyExecutor: ce, followId, followKey: fk, eventKey: lower(eventKey), leader: f?.leader, ...values,
    });
  }
  await context.db.insert(copyTx).values({ id: txId, copyId: id }).onConflictDoUpdate({ copyId: id });
  await completeCopy(context, id);
});

// a copy's charge comes in its callback's transaction, before or after its CopyDone
ponder.on("CopyExecutor:Charged", async ({ event, context }) => {
  const txId = `${context.chain.id}-${event.transaction.hash}`;
  const values = { charged: event.args.amount, fromFloat: event.args.fromFloat };
  await context.db.insert(copyTx).values({ id: txId, ...values }).onConflictDoUpdate(values);
  const t = await context.db.find(copyTx, { id: txId });
  if (t?.copyId) await context.db.update(copy, { id: t.copyId }).set(values);
  if (lower(event.args.user) !== "0x0000000000000000000000000000000000000000") {
    await setBudget(context, event, event.args.user, event.args.balance, undefined);
  }
});

ponder.on("CopyExecutor:BudgetChanged", ({ event, context }) => onBudgetChanged(event, context));

// ---------------------------------------------------------------- our pools' prices

const ZERO = "0x0000000000000000000000000000000000000000";

/** A position NFT moved. One in our pools keeps its holder (a burn keeps the last one, marked burned); a burned
 *  position is closed, unless a re-range already recorded what replaced it (Lineage, same transaction). */
ponder.on("PositionManager:Transfer", async ({ event, context }) => {
  const id = `${context.chain.id}-${event.args.id}`;
  const burn = lower(event.args.to) === ZERO;
  // a mint's Transfer comes before its first ModifyLiquidity, which reads the holder itself: only rows a flow made
  if (await context.db.find(nftOwner, { id })) {
    await context.db
      .update(nftOwner, { id })
      .set(burn ? { burned: true, updatedAt: event.block.timestamp } : { owner: lower(event.args.to), updatedAt: event.block.timestamp });
  }
  if (!burn) return;
  const p = await context.db.find(position, { id });
  if (!p || p.state !== "open") return;
  await context.db.update(position, { id }).set({ state: "closed", updatedAt: event.block.timestamp });
});

/** Whose money a flow is: a PositionManager position's holder (read once, at its first flow in our pools: a mint's
 *  Transfer has already run by then), else the contract that holds the liquidity itself. */
async function flowOwner(context: Ctx, event: { block: { number: bigint; timestamp: bigint }; transaction: { from: Hex } }, viaPm: boolean, tokenId: bigint, sender: Hex) {
  if (!viaPm) return lower(sender);
  const chainId = context.chain.id;
  const id = `${chainId}-${tokenId}`;
  const known = await context.db.find(nftOwner, { id });
  if (known) return known.owner;
  // burned in this same block (ownerOf reverts), or unreadable: the transaction's sender held it
  const read = await readAt(context, event.block.number, (at) =>
    context.client.readContract({ abi: PositionOwnerAbi, address: deployments.positionManager[chainId]!, functionName: "ownerOf", args: [tokenId], ...at }),
  );
  const owner = read ? lower(read) : lower(event.transaction.from);
  await context.db.insert(nftOwner).values({ id, chainId, tokenId, owner, burned: false, updatedAt: event.block.timestamp }).onConflictDoNothing();
  return owner;
}

/** Chains whose RPC keeps no old state (Robinhood Chain's public RPC, 6 Dec: "historical state … is not available";
 *  the Mainnet indexer crash-looped on it for a day). Ponder's RPC layer retries a failed call for about a minute
 *  before it reaches a handler, so a chain pays that once per process, then reads at the head. */
const noHistory = new Set<number>();

/** An error and its causes, by name: Ponder's viem may be another copy than ours, so `instanceof` can't be trusted. */
function causes(e: unknown) {
  const out: { name?: string; shortMessage?: string }[] = [];
  for (let x = e; x && typeof x === "object" && out.length < 8; x = (x as { cause?: unknown }).cause) out.push(x as never);
  return out;
}
const reverted = (e: unknown) => causes(e).some((x) => x.name === "ContractFunctionRevertedError");
const why = (e: unknown) => (causes(e)[0]?.shortMessage ?? String(e)).slice(0, 160);

/** A view call at the event's block, or at the head (cached for good, so a re-index reads the same value) on a chain
 *  whose RPC keeps no old state. Never throws: one chain's RPC can cost that chain a detail, never the whole index.
 *  `undefined` when the call reverts or can't be read at all; the caller does without. */
async function readAt<T>(context: Ctx, blockNumber: bigint, call: (at: { blockNumber: bigint } | { cache: "immutable" }) => Promise<T>): Promise<T | undefined> {
  const chainId = context.chain.id;
  if (!noHistory.has(chainId)) {
    try {
      return await call({ blockNumber });
    } catch (e) {
      if (reverted(e)) return undefined;
      noHistory.add(chainId);
      console.warn(`[read] chain ${chainId}: no state at block ${blockNumber} (${why(e)}); reading this chain at the head from now on`);
    }
  }
  try {
    return await call({ cache: "immutable" });
  } catch (e) {
    if (!reverted(e)) console.warn(`[read] chain ${chainId}: unreadable at the head too (${why(e)}); left out`);
    return undefined;
  }
}

/** A pool's price and active liquidity from the chain, for its first event in the index (every later one is kept by
 *  the index's own row). On a chain without old state it is today's, until the pool's next Swap sets it exactly. */
async function chainPoolState(context: Ctx, poolId: Hex, blockNumber: bigint) {
  const address = deployments.stateView[context.chain.id]!;
  const slot0 = await readAt(context, blockNumber, (at) =>
    context.client.readContract({ abi: StateViewAbi, address, functionName: "getSlot0", args: [poolId], ...at }),
  );
  const liquidity = await readAt(context, blockNumber, (at) =>
    context.client.readContract({ abi: StateViewAbi, address, functionName: "getLiquidity", args: [poolId], ...at }),
  );
  if (!slot0 || liquidity === undefined) return undefined;
  return { sqrtPriceX96: slot0[0], tick: slot0[1], liquidity };
}

ponder.on("PoolManager:Swap", async ({ event, context }) => {
  const chainId = context.chain.id;
  const values = {
    tick: event.args.tick,
    sqrtPriceX96: event.args.sqrtPriceX96,
    liquidity: event.args.liquidity,
    updatedAt: event.block.timestamp,
  };
  await context.db
    .insert(pool)
    .values({ id: `${chainId}-${event.args.id}`, chainId, poolId: event.args.id, ...values })
    .onConflictDoUpdate(values);
  await context.db.insert(poolPrice).values({
    id: event.id,
    chainId,
    poolId: event.args.id,
    tick: event.args.tick,
    sqrtPriceX96: event.args.sqrtPriceX96,
    amount0: event.args.amount0,
    amount1: event.args.amount1,
    fee: event.args.fee,
    sender: lower(event.args.sender),
    from: lower(event.transaction.from),
    tx: event.transaction.hash,
    block: event.block.number,
    time: event.block.timestamp,
  });
});

/** A position's deposit or withdrawal in one of our pools, valued at the pool's price at that moment. The price and
 *  active liquidity come from the index's own pool row, kept exact by every Swap and ModifyLiquidity before this one
 *  (a deposit never moves the price); only a pool's first event in the index reads the chain, and that read can't throw. */
ponder.on("PoolManager:ModifyLiquidity", async ({ event, context }) => {
  const chainId = context.chain.id;
  const { id: poolId, sender, tickLower, tickUpper, liquidityDelta, salt } = event.args;
  if (liquidityDelta === 0n) return; // a fee collection: amounts aren't in the event (the Executor's Returned has them)
  // the range's net liquidity (TVL and liquidity by price): the event alone, no chain read
  const rangeId = `${chainId}-${poolId}-${tickLower}-${tickUpper}`;
  const range = await context.db.find(poolRange, { id: rangeId });
  if (range) await context.db.update(poolRange, { id: rangeId }).set({ liquidity: range.liquidity + liquidityDelta });
  else await context.db.insert(poolRange).values({ id: rangeId, chainId, poolId, lower: tickLower, upper: tickUpper, liquidity: liquidityDelta });
  const poolRow = `${chainId}-${poolId}`;
  const known = await context.db.find(pool, { id: poolRow });
  // v4 adds a position's liquidity to the active total when tickLower <= tick < tickUpper (Pool.modifyLiquidity)
  const state = known
    ? { sqrtPriceX96: known.sqrtPriceX96, tick: known.tick, liquidity: known.liquidity + (tickLower <= known.tick && known.tick < tickUpper ? liquidityDelta : 0n) }
    : await chainPoolState(context, poolId, event.block.number); // read after the event: its delta is already in
  if (!state) {
    console.warn(`[flow] chain ${chainId}: no price for pool ${poolId} at block ${event.block.number}; flow ${event.id} left out`);
    return;
  }
  const { sqrtPriceX96, tick } = state;
  const { amount0, amount1 } = amountsForDelta(tick, sqrtPriceX96, tickLower, tickUpper, liquidityDelta);
  const poolValues = { tick, sqrtPriceX96, liquidity: state.liquidity, updatedAt: event.block.timestamp };
  await context.db.insert(pool).values({ id: poolRow, chainId, poolId, ...poolValues }).onConflictDoUpdate(poolValues);
  // the salt is a token id only for the PositionManager's own positions
  const viaPm = lower(sender) === deployments.positionManager[chainId];
  const tokenId = viaPm ? BigInt(salt) : 0n;
  await context.db.insert(cashFlow).values({
    id: event.id,
    chainId,
    tokenId,
    poolId,
    sender: lower(sender),
    liquidityDelta,
    amount0,
    amount1,
    tick,
    lower: tickLower,
    upper: tickUpper,
    owner: await flowOwner(context, event, viaPm, tokenId, sender),
    viaPm,
    tx: event.transaction.hash,
    block: event.block.number,
    time: event.block.timestamp,
  });
});
