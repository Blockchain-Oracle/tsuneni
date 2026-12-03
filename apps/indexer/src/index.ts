// Indexing functions. Every action's proof is joined from on-chain data only:
//   the Executor's Ack (callback tx, request id)  ⟷  the Watcher's Requested on Lasna (reactive tx, same request id)
//   and the reactive tx's own input, `trigger(contract, LogRecord)`, which carries the origin chain, block and tx.
// Chains index independently ("multichain"), so either leg may come first; whichever completes the pair computes the
// latency. Charges, payouts, swaps and lineage attach to their action by transaction hash.
import { ponder } from "ponder:registry";
import { action, budget, cashFlow, grant, ledger, mirror, move, pool, poolPrice, poolRange, position, priceMove, proof, rule, ruleWait, watcherFlag } from "ponder:schema";
import { amountsForDelta } from "@tsuneni/shared";
import { type Hex, decodeAbiParameters, decodeFunctionData, toFunctionSelector } from "viem";
import { CallbackDeliveryAbi, StateViewAbi, SystemTriggerAbi } from "../abis/events";
import { blockTimeMs } from "./blocks";
import {
  BASE,
  MAINNET,
  CRON_EMITTER,
  SYSTEM_CONTRACT,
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

/** The trigger and action ticks the Watcher passed to execute(…), read from the callback transaction's input. */
function executeTicks(input: Hex) {
  try {
    const outer = decodeFunctionData({ abi: CallbackDeliveryAbi, data: input });
    if (outer.functionName !== "deliverCallback") return {};
    const [config] = decodeAbiParameters(
      [{ type: "tuple", components: [{ type: "uint256" }, { type: "address" }, { type: "uint64" }, { type: "bytes" }] }],
      outer.args[1],
    );
    const inner = decodeFunctionData({ abi: CallbackDeliveryAbi, data: config[3] });
    if (inner.functionName !== "execute") return {};
    return { triggerTick: inner.args[5], actionTick: inner.args[6] };
  } catch {
    return {}; // S01's execute had other arguments; those proofs keep the Watcher's request tick
  }
}

ponder.on("ExecutorV1:Ack", ({ event, context }) => onAck(event, context));
ponder.on("ExecutorV2:Ack", ({ event, context }) => onAck(event, context));
ponder.on("ExecutorV3:Ack", ({ event, context }) => onAck(event, context));
ponder.on("ExecutorV4:Ack", ({ event, context }) => onAck(event, context));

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
const EDITABLE = ["below", "above", "trail", "buffer", "slippageBps", "maxPerDay", "interval", "payout", "wait", "options", "maxDrift", "maxGasPrice", "amount", "limit", "minFees", "targetBps", "driftBps", "maxFeeBps"] as const;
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
  const kind = ruleChange(existing ?? undefined, v, event.transaction.input);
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

for (const c of ["ExecutorV1", "ExecutorV2", "ExecutorV3", "ExecutorV4"] as const) {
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
  ponder.on(`${c}:BudgetChanged`, async ({ event, context }) => {
    // a top-up, Try's grant (someone else paid), or a withdrawal / leaving: one Activity row each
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
  });
}

for (const c of ["ExecutorV2", "ExecutorV3", "ExecutorV4"] as const) {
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
for (const c of ["ExecutorV2", "ExecutorV3", "ExecutorV4"] as const) ponder.on(`${c}:Stopped`, async ({ event, context }) => {
  const id = ruleKey(context.chain.id, lower(event.log.address), event.args.ruleId);
  if (await context.db.find(rule, { id })) await context.db.update(rule, { id }).set({ stopReason: event.args.reason });
});

for (const c of ["ExecutorV3", "ExecutorV4"] as const) ponder.on(`${c}:MoveRegistered`, async ({ event, context }) => {
  const values = {
    owner: lower(event.args.owner),
    toChainId: context.chain.id,
    registeredTx: event.transaction.hash,
    minAmount: event.args.minAmount,
  };
  await context.db.insert(move).values({ id: event.args.moveId, state: "registered", ...values }).onConflictDoUpdate(values);
});

for (const c of ["ExecutorV3", "ExecutorV4"] as const) ponder.on(`${c}:BridgeSent`, async ({ event, context }) => {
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

for (const c of ["ExecutorV3", "ExecutorV4"] as const) ponder.on(`${c}:Arrived`, async ({ event, context }) => {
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

// ---------------------------------------------------------------- our pools' prices

/** A burned position is closed, unless a re-range already recorded what replaced it (Lineage, same transaction). */
ponder.on("PositionManager:Transfer", async ({ event, context }) => {
  const id = `${context.chain.id}-${event.args.id}`;
  const p = await context.db.find(position, { id });
  if (!p || p.state !== "open") return;
  await context.db.update(position, { id }).set({ state: "closed", updatedAt: event.block.timestamp });
});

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
    tx: event.transaction.hash,
    block: event.block.number,
    time: event.block.timestamp,
  });
});

/** A position's deposit or withdrawal in one of our pools, valued at that block's price (StateView, end of block). */
ponder.on("PoolManager:ModifyLiquidity", async ({ event, context }) => {
  const chainId = context.chain.id;
  const { id: poolId, sender, tickLower, tickUpper, liquidityDelta, salt } = event.args;
  if (liquidityDelta === 0n) return; // a fee collection: amounts aren't in the event (the Executor's Returned has them)
  const [sqrtPriceX96, tick] = await context.client.readContract({
    abi: StateViewAbi,
    address: deployments.stateView[chainId]!,
    functionName: "getSlot0",
    args: [poolId],
    blockNumber: event.block.number,
  });
  const { amount0, amount1 } = amountsForDelta(tick, sqrtPriceX96, tickLower, tickUpper, liquidityDelta);
  // the range's net liquidity (TVL and liquidity by price), and the pool row even before its first swap
  const rangeId = `${chainId}-${poolId}-${tickLower}-${tickUpper}`;
  const range = await context.db.find(poolRange, { id: rangeId });
  if (range) await context.db.update(poolRange, { id: rangeId }).set({ liquidity: range.liquidity + liquidityDelta });
  else await context.db.insert(poolRange).values({ id: rangeId, chainId, poolId, lower: tickLower, upper: tickUpper, liquidity: liquidityDelta });
  const active = await context.client.readContract({
    abi: StateViewAbi,
    address: deployments.stateView[chainId]!,
    functionName: "getLiquidity",
    args: [poolId],
    blockNumber: event.block.number,
  });
  const poolValues = { tick, sqrtPriceX96, liquidity: active, updatedAt: event.block.timestamp };
  await context.db
    .insert(pool)
    .values({ id: `${chainId}-${poolId}`, chainId, poolId, ...poolValues })
    .onConflictDoUpdate(poolValues);
  await context.db.insert(cashFlow).values({
    id: event.id,
    chainId,
    tokenId: BigInt(salt),
    poolId,
    sender: lower(sender),
    liquidityDelta,
    amount0,
    amount1,
    tick,
    tx: event.transaction.hash,
    block: event.block.number,
    time: event.block.timestamp,
  });
});
