// The indexer's HTTP API. Ponder also serves /health, /ready and /status on its own.
import { readFileSync } from "node:fs";
import { db } from "ponder:api";
import schema from "ponder:schema";
import { Hono } from "hono";
import { and, asc, client, count, desc, eq, gte, inArray, isNotNull, lt, or, sum } from "ponder";
import { LASNA, MAINNET, SYSTEM_CONTRACT, deployments, explorers } from "../deployments";
import { amountsForLiquidity } from "@tsuneni/shared";
import { startStallWatchdog } from "./watchdog";

startStallWatchdog();

const app = new Hono();

/** SQL over HTTP for the app's `@ponder/client` / `@ponder/react` live queries. */
app.use("/sql/*", client({ db, schema }));
// No GraphQL route: Ponder's GraphQL server carries @graphql-tools advisories (dependency review 2026-12-02), and
// the app reads over SQL; /latency and /proof serve everyone else.

/** Nearest-rank percentile (the same rule as apps/baseline). */
function pct(sorted: number[], p: number) {
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? null;
}

function baseline() {
  try {
    const path = process.env.BASELINE_JSON ?? new URL("../../../../packages/shared/latency/testnet-baseline.json", import.meta.url);
    const b = JSON.parse(readFileSync(path, "utf8"));
    return { measuredAt: b.measuredAt, method: b.method, botPollMs: b.botPollMs, reactive: b.reactive, bot: b.bot };
  } catch {
    return null;
  }
}

/**
 * Median and p90 of every completed Reactive loop, per chain pair (origin → action chain) and origin kind, from the
 * indexed proofs; beside it the published paired comparison with the polling bot (a separate, matched cohort).
 */
app.get("/latency", async (c) => {
  const rows = await db
    .select()
    .from(schema.proof)
    .where(and(isNotNull(schema.proof.latencyMs), eq(schema.proof.status, 0)));
  const groups = new Map<string, { ms: number[]; precision: Set<string> }>();
  for (const r of rows) {
    const key = `${r.originChainId}->${r.chainId} · ${r.originKind}`;
    const g = groups.get(key) ?? { ms: [], precision: new Set() };
    g.ms.push(Number(r.latencyMs));
    if (r.precision) g.precision.add(r.precision);
    groups.set(key, g);
  }
  const pairs = [...groups.entries()].map(([pair, g]) => {
    const s = g.ms.sort((a, b) => a - b);
    return {
      pair,
      samples: s.length,
      medianMs: pct(s, 50),
      p90Ms: pct(s, 90),
      minMs: s[0],
      maxMs: s[s.length - 1],
      precision: [...g.precision].join("/"),
      // the spread: loops per half second from 0 to 5 s, then everything slower in the last bucket
      buckets: s.reduce((b, ms) => (b[Math.min(Math.floor(ms / 500), 10)]!++, b), new Array<number>(11).fill(0)),
    };
  });
  return c.json({ indexed: pairs, pairedWithBot: baseline() });
});

/** One loop's three hashes, explorer links and latency (every Executor build that used this request id). */
app.get("/proof/:chainId/:requestId", async (c) => {
  const chainId = Number(c.req.param("chainId"));
  const requestId = BigInt(c.req.param("requestId"));
  const rows = await db
    .select()
    .from(schema.proof)
    .where(and(eq(schema.proof.chainId, chainId), eq(schema.proof.requestId, requestId)));
  const body = rows.map((p) => ({
      ...p,
      links: {
        origin: p.originTx && p.originChainId ? `${explorers[p.originChainId]}${p.originTx}` : null,
        reactive: p.reactiveTx ? `${explorers[LASNA]}${p.reactiveTx}` : null,
        callback: p.callbackTx ? `${explorers[p.chainId]}${p.callbackTx}` : null,
      },
    }));
  return c.body(json(body), 200, { "content-type": "application/json" });
});

/** What the index holds: actions by chain, kind and outcome; cross-chain moves; positions and their lineage. */
app.get("/summary", async (c) => {
  const actions = await db.select().from(schema.action);
  const byOutcome: Record<string, number> = {};
  for (const a of actions) {
    const key = `${a.chainId} · ${a.kind} · ${["done", "skipped", "failed"][a.status ?? 0] ?? a.status}`;
    byOutcome[key] = (byOutcome[key] ?? 0) + 1;
  }
  const moves = await db.select().from(schema.move);
  const positions = await db.select().from(schema.position);
  const rules = await db.select().from(schema.rule);
  return c.body(
    json({
      actions: { total: actions.length, byOutcome },
      moves,
      positions: { total: positions.length, replaced: positions.filter((p) => p.state === "replaced").length },
      rules: { total: rules.length, mirroredByWatcher: rules.filter((r) => r.mirroredVersion === r.version).length },
    }),
    200,
    { "content-type": "application/json" },
  );
});

// ---------------------------------------------------------------- the app's reads (one call per place)

const isAddress = (a: string) => /^0x[0-9a-fA-F]{40}$/.test(a);

/** Actions with their proof joined (reactive ones), newest first. */
async function withProofs(rows: (typeof schema.action.$inferSelect)[]) {
  const keys = rows.map((a) => a.proofKey).filter((k): k is string => !!k);
  const proofs = keys.length ? await db.select().from(schema.proof).where(inArray(schema.proof.id, keys)) : [];
  const byKey = new Map(proofs.map((p) => [p.id, p]));
  return rows
    .sort((a, b) => Number(b.callbackTimeMs ?? 0n) - Number(a.callbackTimeMs ?? 0n))
    .map((a) => ({ ...a, proof: a.proofKey ? (byKey.get(a.proofKey) ?? null) : null }));
}

/**
 * Every Reactive loop on record, oldest first, for the README's transaction list (PROOFS.md): the three hashes, the
 * rule's kind, the chains, the latency and the outcome. Owner-run and bot actions are left out (no reactive leg).
 */
app.get("/proofs", async (c) => {
  const rows = await db
    .select()
    .from(schema.action)
    .where(eq(schema.action.kind, "reactive"))
    .orderBy(schema.action.callbackTimeMs, schema.action.id);
  const keys = rows.map((a) => a.ruleKey).filter((k): k is string => !!k);
  const rules = keys.length ? await db.select().from(schema.rule).where(inArray(schema.rule.id, keys)) : [];
  const byKey = new Map(rules.map((r) => [r.id, r]));
  const out = (await withProofs(rows))
    .sort((a, b) => Number(a.callbackTimeMs ?? 0n) - Number(b.callbackTimeMs ?? 0n))
    .map((a) => {
      const r = a.ruleKey ? byKey.get(a.ruleKey) : undefined;
      const p = a.proof;
      return {
        chainId: a.chainId,
        executor: a.executor,
        ruleId: a.ruleId,
        owner: a.owner,
        trigger: r?.trigger ?? null,
        action: r?.action ?? null,
        triggerChainId: r?.triggerChainId ?? null,
        status: a.status,
        reason: a.reason,
        originChainId: p?.originChainId ?? null,
        originKind: p?.originKind ?? null,
        originTx: p?.originTx ?? null,
        reactiveTx: p?.reactiveTx ?? null,
        callbackTx: a.callbackTx,
        callbackTimeMs: a.callbackTimeMs,
        latencyMs: p?.latencyMs ?? null,
        precision: p?.precision ?? null,
      };
    });
  return c.body(json(out), 200, { "content-type": "application/json", "cache-control": "max-age=30" });
});

/** Home: an address's rules, the positions they act on, recent actions with proof, budgets and moves. */
app.get("/account/:address", async (c) => {
  const address = c.req.param("address").toLowerCase() as `0x${string}`;
  if (!isAddress(address)) return c.json({ error: "not an address" }, 400);
  const rules = await db.select().from(schema.rule).where(eq(schema.rule.owner, address));
  const positions = await db.select().from(schema.position).where(eq(schema.position.owner, address));
  const actions = await db
    .select()
    .from(schema.action)
    .where(eq(schema.action.owner, address))
    .orderBy(desc(schema.action.callbackTimeMs), desc(schema.action.id))
    .limit(40);
  // every action's count and cost, not only the 40 above (Gas spent, the per-action median's base)
  const totals = await db
    .select({ chainId: schema.action.chainId, count: count(), charged: sum(schema.action.charged) })
    .from(schema.action)
    .where(eq(schema.action.owner, address))
    .groupBy(schema.action.chainId);
  const budgets = await db.select().from(schema.budget).where(eq(schema.budget.user, address));
  const moves = await db.select().from(schema.move).where(eq(schema.move.owner, address));
  const mirrors = rules.length
    ? await db.select().from(schema.mirror).where(inArray(schema.mirror.id, rules.map((r) => r.id)))
    : [];
  // what the owner did that isn't an action: rule changes and budget moves (Activity), newest first
  const ledgerRows = await db.select().from(schema.ledger).where(eq(schema.ledger.owner, address)).orderBy(desc(schema.ledger.time)).limit(60);
  // a crossing the Watcher holds before acting (a rule's wait): the card says when it acts
  const waits = rules.length
    ? await db.select().from(schema.ruleWait).where(and(inArray(schema.ruleWait.id, rules.map((r) => r.id)), eq(schema.ruleWait.state, "waiting")))
    : [];
  return c.body(
    json({
      address, rules, mirrors, positions, actions: await withProofs(actions), budgets, moves, waits, ledger: ledgerRows,
      totals: totals.map((t) => ({ chainId: t.chainId, count: Number(t.count), charged: (t.charged ?? "0").split(".")[0] })),
    }),
    200,
    { "content-type": "application/json", "cache-control": "no-store" },
  );
});

/** Position home: the position, its lineage both ways, every rule and action across the lineage, and its cash flows. */
app.get("/position/:chainId/:tokenId", async (c) => {
  const chainId = Number(c.req.param("chainId"));
  let tokenId: bigint;
  try {
    tokenId = BigInt(c.req.param("tokenId"));
  } catch {
    return c.json({ error: "not a token id" }, 400);
  }
  const at = (id: bigint) =>
    db
      .select()
      .from(schema.position)
      .where(and(eq(schema.position.chainId, chainId), eq(schema.position.tokenId, id)))
      .then((r) => r[0]);
  const here = await at(tokenId);
  // walk back to the first position this one came from, then forward to the newest
  const lineage: (typeof schema.position.$inferSelect)[] = here ? [here] : [];
  for (let id = tokenId, guard = 0; guard < 50; guard++) {
    const prev = (
      await db
        .select()
        .from(schema.position)
        .where(and(eq(schema.position.chainId, chainId), eq(schema.position.replacedBy, id)))
    )[0];
    if (!prev) break;
    lineage.unshift(prev);
    id = prev.tokenId;
  }
  for (let p = here, guard = 0; p?.replacedBy != null && guard < 50; guard++) {
    p = await at(p.replacedBy);
    if (p) lineage.push(p);
  }
  const ids = lineage.length ? lineage.map((p) => p.tokenId) : [tokenId];
  const rules = await db
    .select()
    .from(schema.rule)
    .where(and(eq(schema.rule.chainId, chainId), inArray(schema.rule.tokenId, ids)));
  const ruleKeys = rules.map((r) => r.id);
  const actions = await db
    .select()
    .from(schema.action)
    .where(
      and(
        eq(schema.action.chainId, chainId),
        ruleKeys.length
          ? or(inArray(schema.action.tokenId, ids), inArray(schema.action.ruleKey, ruleKeys))
          : inArray(schema.action.tokenId, ids),
      ),
    );
  const cashFlows = await db
    .select()
    .from(schema.cashFlow)
    .where(and(eq(schema.cashFlow.chainId, chainId), inArray(schema.cashFlow.tokenId, ids)))
    .orderBy(asc(schema.cashFlow.block));
  const mirrors = ruleKeys.length ? await db.select().from(schema.mirror).where(inArray(schema.mirror.id, ruleKeys)) : [];
  const waits = ruleKeys.length
    ? await db.select().from(schema.ruleWait).where(and(inArray(schema.ruleWait.id, ruleKeys), eq(schema.ruleWait.state, "waiting")))
    : [];
  return c.body(
    json({ chainId, tokenId, position: here ?? null, lineage, rules, mirrors, actions: await withProofs(actions), cashFlows, waits }),
    200,
    { "content-type": "application/json", "cache-control": "no-store" },
  );
});

/** One action (any kind) with its proof, rule and the positions before and after: the proof sheet. */
app.get("/action/:id", async (c) => {
  const id = c.req.param("id").toLowerCase();
  const a = (await db.select().from(schema.action).where(eq(schema.action.id, id)))[0];
  if (!a) return c.json({ error: "not indexed" }, 404);
  const [joined] = await withProofs([a]);
  const r = a.ruleKey ? (await db.select().from(schema.rule).where(eq(schema.rule.id, a.ruleKey)))[0] : undefined;
  const positionAt = (tokenId: bigint | null) =>
    tokenId
      ? db
          .select()
          .from(schema.position)
          .where(and(eq(schema.position.chainId, a.chainId), eq(schema.position.tokenId, tokenId)))
          .then((x) => x[0] ?? null)
      : null;
  const before = await positionAt(a.fromTokenId ?? a.tokenId);
  const after = a.newTokenId ? await positionAt(a.newTokenId) : null;
  // a cross-chain Move's two ends: the action that sent it, or the arrival on the other chain
  const move =
    (await db
      .select()
      .from(schema.move)
      .where(or(eq(schema.move.arrivedTx, a.callbackTx), eq(schema.move.sentTx, a.callbackTx)))
      .then((x) => x[0])) ?? null;
  return c.body(json({ action: joined, rule: r ?? null, before, after, move }), 200, {
    "content-type": "application/json",
    "cache-control": "no-store",
  });
});

/**
 * Deposits and withdrawals per position, each across its whole lineage (the positions it was re-ranged or moved
 * from), for the PnL column on Home: `/flows/84532?ids=1,2,3` → { "1": CashFlow[], … }.
 */
app.get("/flows/:chainId", async (c) => {
  const chainId = Number(c.req.param("chainId"));
  const ids = (c.req.query("ids") ?? "")
    .split(",")
    .filter((x) => /^\d+$/.test(x))
    .slice(0, 100)
    .map(BigInt);
  const out: Record<string, (typeof schema.cashFlow.$inferSelect)[]> = {};
  for (const id of ids) {
    const lineage = [id];
    for (let cur = id, guard = 0; guard < 50; guard++) {
      const prev = (
        await db
          .select({ tokenId: schema.position.tokenId })
          .from(schema.position)
          .where(and(eq(schema.position.chainId, chainId), eq(schema.position.replacedBy, cur)))
      )[0];
      if (!prev) break;
      lineage.push(prev.tokenId);
      cur = prev.tokenId;
    }
    out[id.toString()] = await db
      .select()
      .from(schema.cashFlow)
      .where(and(eq(schema.cashFlow.chainId, chainId), inArray(schema.cashFlow.tokenId, lineage)))
      .orderBy(asc(schema.cashFlow.block));
  }
  return c.body(json(out), 200, { "content-type": "application/json", "cache-control": "max-age=10" });
});

/**
 * The current Watcher's health on Lasna for the app's footer: its lREACT balance, any debt to Reactive's system
 * contract (debt stops its reactions), and its latest mirror. Read once a minute for everyone, so visitors never call
 * Reactive's RPC themselves (it has blocked bursts).
 */
let watcherCache: { at: number; body: unknown } | null = null;
app.get("/watcher", async (c) => {
  if (watcherCache && Date.now() - watcherCache.at < 60_000) return c.body(json(watcherCache.body), 200, { "content-type": "application/json" });
  // the Watcher serving the current generation (the newest one)
  const watcher = (deployments.watchers.v3.at(-1) ?? deployments.watchers.v2.at(-1))!;
  const rpc = process.env[`PONDER_RPC_URL_${LASNA}`] ?? (MAINNET ? "https://mainnet-rpc.rnk.dev" : "https://lasna-rpc.rnk.dev");
  const call = async (method: string, params: unknown[]) => {
    const r = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    const j = (await r.json()) as { result?: string; error?: unknown };
    if (!j.result) throw new Error("rpc");
    return BigInt(j.result);
  };
  try {
    const debtData = `0x9b6c56ec${watcher.slice(2).padStart(64, "0")}`; // debt(address)
    const [balance, debt, paused] = await Promise.all([
      call("eth_getBalance", [watcher, "latest"]),
      call("eth_call", [{ to: SYSTEM_CONTRACT, data: debtData }, "latest"]),
      call("eth_call", [{ to: watcher, data: "0x5c975abb" }, "latest"]).catch(() => 0n), // paused()
    ]);
    const last = (await db.select().from(schema.mirror).where(eq(schema.mirror.watcher, watcher)).orderBy(desc(schema.mirror.block)).limit(1))[0];
    const body = { watcher, balance, debt, state: debt > 0n ? "in-debt" : paused !== 0n ? "paused" : "active", lastMirrorBlock: last?.block ?? null, readAt: Date.now() };
    watcherCache = { at: Date.now(), body };
    return c.body(json(body), 200, { "content-type": "application/json" });
  } catch {
    return c.json({ watcher, state: "unknown" }, 200);
  }
});

/** The latest reactions anyone's rules got, newest first, each with its proof (Status: "Latest reactions"). */
app.get("/recent", async (c) => {
  const rows = await db
    .select()
    .from(schema.action)
    .where(eq(schema.action.kind, "reactive"))
    .orderBy(desc(schema.action.callbackTimeMs), desc(schema.action.id))
    .limit(12);
  const keys = rows.map((a) => a.ruleKey).filter((k): k is string => !!k);
  const rules = keys.length ? await db.select().from(schema.rule).where(inArray(schema.rule.id, keys)) : [];
  const byKey = new Map(rules.map((r) => [r.id, r]));
  const out = (await withProofs(rows)).map((a) => ({ ...a, rule: a.ruleKey ? (byKey.get(a.ruleKey) ?? null) : null }));
  return c.body(json(out), 200, { "content-type": "application/json", "cache-control": "max-age=5" });
});

/** Older actions for an address (Activity's "Show older"): the next page before a callback time (ms; both chains
 *  share the clock, unlike block numbers), newest first. */
app.get("/account/:address/actions", async (c) => {
  const address = c.req.param("address").toLowerCase() as `0x${string}`;
  if (!isAddress(address)) return c.json({ error: "not an address" }, 400);
  // the cursor is the last row's time and id ("ms:id"): rows sharing that millisecond page on by id, none skipped
  const [t, after] = (c.req.query("before") ?? "0").split(":");
  const before = BigInt(/^\d+$/.test(t ?? "") ? t! : "0");
  const limit = Math.min(Number(c.req.query("limit") ?? 40) || 40, 100);
  const page =
    before > 0n
      ? after
        ? or(lt(schema.action.callbackTimeMs, before), and(eq(schema.action.callbackTimeMs, before), lt(schema.action.id, after)))
        : lt(schema.action.callbackTimeMs, before)
      : undefined;
  const rows = await db
    .select()
    .from(schema.action)
    .where(and(eq(schema.action.owner, address), page))
    .orderBy(desc(schema.action.callbackTimeMs), desc(schema.action.id))
    .limit(limit);
  return c.body(json(await withProofs(rows)), 200, { "content-type": "application/json" });
});

/** A pool's price history from its indexed swaps (our pools only), oldest first: the latest 5,000 since `since`. */
app.get("/pool/:chainId/:poolId/prices", async (c) => {
  const chainId = Number(c.req.param("chainId"));
  const poolId = c.req.param("poolId").toLowerCase() as `0x${string}`;
  const since = BigInt(c.req.query("since") ?? "0");
  const rows = await db
    .select({ time: schema.poolPrice.time, tick: schema.poolPrice.tick, block: schema.poolPrice.block })
    .from(schema.poolPrice)
    .where(and(eq(schema.poolPrice.chainId, chainId), eq(schema.poolPrice.poolId, poolId), gte(schema.poolPrice.time, since)))
    .orderBy(desc(schema.poolPrice.block))
    .limit(5000);
  return c.body(json(rows.reverse()), 200, { "content-type": "application/json", "cache-control": "max-age=5" });
});

// ---------------------------------------------------------------- pools (S07)

const WINDOWS = { "1d": 86_400, "1w": 7 * 86_400, "1m": 30 * 86_400 } as const;
type Swap = { poolId: `0x${string}`; chainId: number; amount0: bigint | null; amount1: bigint | null; fee: number | null; time: bigint };

/** Volume and fees per window, counting one side per swap: the input (negative in v4's Swap event), with the
 *  fee taken on it at the event's rate (pips). */
function windows(swaps: Swap[], now: number) {
  const out: Record<string, { swaps: number; in0: bigint; in1: bigint; fee0: bigint; fee1: bigint }> = {};
  for (const [w, secs] of Object.entries(WINDOWS)) {
    const since = BigInt(now - secs);
    const acc = { swaps: 0, in0: 0n, in1: 0n, fee0: 0n, fee1: 0n };
    for (const x of swaps) {
      if (x.time < since || x.amount0 == null || x.amount1 == null) continue;
      acc.swaps++;
      const rate = BigInt(x.fee ?? 0);
      if (x.amount0 < 0n) {
        acc.in0 += -x.amount0;
        acc.fee0 += (-x.amount0 * rate) / 1_000_000n;
      } else if (x.amount1 < 0n) {
        acc.in1 += -x.amount1;
        acc.fee1 += (-x.amount1 * rate) / 1_000_000n;
      }
    }
    out[w] = acc;
  }
  return out;
}

/** What every range holds at the pool's current price (rounded down, like a withdrawal). */
function holdings(p: { tick: number; sqrtPriceX96: bigint }, ranges: { lower: number; upper: number; liquidity: bigint }[]) {
  let tvl0 = 0n;
  let tvl1 = 0n;
  for (const r of ranges) {
    if (r.liquidity <= 0n) continue;
    const a = amountsForLiquidity(p.tick, p.sqrtPriceX96, r.lower, r.upper, r.liquidity);
    tvl0 += a.amount0;
    tvl1 += a.amount1;
  }
  return { tvl0, tvl1 };
}

const LIVE = [1, 3]; // active, or a next step waiting: what the Watcher is (or will be) watching

/** Every pool we index, both chains: price, active liquidity, TVL from its ranges, volume and fees by window, how much
 *  history there is, and the live rules that watch it or act in it. */
app.get("/pools", async (c) => {
  const now = Math.floor(Date.now() / 1000);
  const [pools, ranges, swaps, rules] = await Promise.all([
    db.select().from(schema.pool),
    db.select().from(schema.poolRange),
    db
      .select({ poolId: schema.poolPrice.poolId, chainId: schema.poolPrice.chainId, amount0: schema.poolPrice.amount0, amount1: schema.poolPrice.amount1, fee: schema.poolPrice.fee, time: schema.poolPrice.time })
      .from(schema.poolPrice)
      .where(gte(schema.poolPrice.time, BigInt(now - WINDOWS["1m"])))
      .limit(100_000),
    db.select({ chainId: schema.rule.chainId, executor: schema.rule.executor, triggerPool: schema.rule.triggerPool, actionPool: schema.rule.actionPool, status: schema.rule.status }).from(schema.rule).where(inArray(schema.rule.status, LIVE)),
  ]);
  const first = await db
    .select({ chainId: schema.poolPrice.chainId, poolId: schema.poolPrice.poolId, time: schema.poolPrice.time })
    .from(schema.poolPrice)
    .orderBy(asc(schema.poolPrice.block))
    .limit(100_000);
  const firstSeen = new Map<string, bigint>();
  for (const f of first) {
    const k = `${f.chainId}-${f.poolId}`;
    if (!firstSeen.has(k)) firstSeen.set(k, f.time);
  }
  const current = (chainId: number, executor: string) => (deployments.executors.v4[chainId] ?? []).includes(executor.toLowerCase() as `0x${string}`);
  const rows = pools.map((p) => {
    const k = `${p.chainId}-${p.poolId}`;
    const mine = ranges.filter((r) => r.chainId === p.chainId && r.poolId === p.poolId);
    const watching = rules.filter(
      (r) => r.chainId != null && current(r.chainId, r.executor) && (r.triggerPool?.toLowerCase() === p.poolId || r.actionPool?.toLowerCase() === p.poolId),
    ).length;
    return {
      chainId: p.chainId,
      poolId: p.poolId,
      tick: p.tick,
      sqrtPriceX96: p.sqrtPriceX96,
      liquidity: p.liquidity,
      updatedAt: p.updatedAt,
      ...holdings(p, mine),
      windows: windows(swaps.filter((x) => x.chainId === p.chainId && x.poolId === p.poolId), now),
      historySince: firstSeen.get(k) ?? null,
      rulesWatching: watching,
    };
  });
  return c.body(json({ now, pools: rows }), 200, { "content-type": "application/json", "cache-control": "max-age=10" });
});

/** One pool: everything /pools has, plus its liquidity by range, recent swaps, open positions and watching rules. */
app.get("/pool/:chainId/:poolId", async (c) => {
  const chainId = Number(c.req.param("chainId"));
  const poolId = c.req.param("poolId").toLowerCase() as `0x${string}`;
  const now = Math.floor(Date.now() / 1000);
  const [[p], ranges, swaps, positions, rules, [first]] = await Promise.all([
    db.select().from(schema.pool).where(and(eq(schema.pool.chainId, chainId), eq(schema.pool.poolId, poolId))),
    db.select().from(schema.poolRange).where(and(eq(schema.poolRange.chainId, chainId), eq(schema.poolRange.poolId, poolId))),
    db
      .select()
      .from(schema.poolPrice)
      .where(and(eq(schema.poolPrice.chainId, chainId), eq(schema.poolPrice.poolId, poolId), gte(schema.poolPrice.time, BigInt(now - WINDOWS["1m"]))))
      .orderBy(desc(schema.poolPrice.block))
      .limit(20_000),
    db.select().from(schema.position).where(and(eq(schema.position.chainId, chainId), eq(schema.position.pool, poolId), eq(schema.position.state, "open"))),
    db
      .select()
      .from(schema.rule)
      .where(and(eq(schema.rule.chainId, chainId), inArray(schema.rule.status, LIVE), or(eq(schema.rule.triggerPool, poolId), eq(schema.rule.actionPool, poolId)))),
    db
      .select({ time: schema.poolPrice.time })
      .from(schema.poolPrice)
      .where(and(eq(schema.poolPrice.chainId, chainId), eq(schema.poolPrice.poolId, poolId)))
      .orderBy(asc(schema.poolPrice.block))
      .limit(1),
  ]);
  if (!p) return c.json({ error: "not indexed" }, 404);
  const current = deployments.executors.v4[chainId] ?? [];
  return c.body(
    json({
      now,
      pool: {
        chainId,
        poolId,
        tick: p.tick,
        sqrtPriceX96: p.sqrtPriceX96,
        liquidity: p.liquidity,
        updatedAt: p.updatedAt,
        ...holdings(p, ranges),
        windows: windows(swaps, now),
        historySince: first?.time ?? null,
      },
      ranges: ranges.filter((r) => r.liquidity > 0n).map((r) => ({ lower: r.lower, upper: r.upper, liquidity: r.liquidity })),
      swaps: swaps.slice(0, 25).map((x) => ({ time: x.time, tx: x.tx, tick: x.tick, amount0: x.amount0, amount1: x.amount1 })),
      positions: positions.map((x) => ({ tokenId: x.tokenId, owner: x.owner, lower: x.lower, upper: x.upper })),
      rules: rules.filter((r) => current.includes(r.executor.toLowerCase() as `0x${string}`)),
    }),
    200,
    { "content-type": "application/json", "cache-control": "max-age=5" },
  );
});

/** JSON with bigints as strings (block numbers, ids and times are bigints in the schema). */
function json(value: unknown) {
  return JSON.stringify(value, (_, v) => (typeof v === "bigint" ? v.toString() : v));
}

export default app;
