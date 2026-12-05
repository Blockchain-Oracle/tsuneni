// The indexer's HTTP API. Ponder also serves /health, /ready and /status on its own.
import { readFileSync } from "node:fs";
import { db } from "ponder:api";
import schema from "ponder:schema";
import { Hono } from "hono";
import { and, asc, client, count, desc, eq, gte, inArray, isNotNull, lt, ne, or, sql, sum } from "ponder";
import { LASNA, MAINNET, SYSTEM_CONTRACT, WALLETS, currentExecutors, deployments, explorers } from "../deployments";
import { amountsForLiquidity } from "@tsuneni/shared";
import { type LeaderWindow, WINDOW_S, lpBoard, traderBoard, walletSeries, walletTrades } from "./leaders";
import { startStallWatchdog } from "./watchdog";
import { chainPool, lpRate } from "./chain-pools";
import { series as poolSeries, transactions, tvlAt } from "./explore";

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
  const now = Math.floor(Date.now() / 1000);
  return c.body(
    json({
      actions: { total: actions.length, byOutcome },
      moves,
      positions: { total: positions.length, replaced: positions.filter((p) => p.state === "replaced").length },
      rules: {
        total: rules.length,
        mirroredByWatcher: rules.filter((r) => r.mirroredVersion === r.version).length,
        // what the live Watcher watches now, by the same filter as /pools
        watching: rules.filter((r) => isWatching(r, now)).length,
      },
    }),
    200,
    { "content-type": "application/json" },
  );
});

// ---------------------------------------------------------------- the app's reads (one call per place)

const isAddress = (a: string) => /^0x[0-9a-fA-F]{40}$/.test(a);
/** A copy's time: its callback's, or (held, or its callback not indexed yet) the leader's. */
const copyTime = sql<bigint>`coalesce(${schema.copy.callbackTimeMs}, ${schema.copy.originTimeMs}, 0)`;
const copyLinks = (c: typeof schema.copy.$inferSelect) => ({
  origin: c.originTx && c.originChainId ? `${explorers[c.originChainId]}${c.originTx}` : null,
  reactive: c.reactiveTx ? `${explorers[LASNA]}${c.reactiveTx}` : null,
  callback: c.callbackTx ? `${explorers[c.chainId]}${c.callbackTx}` : null,
});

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
  // the position NFTs it holds in our pools (the index follows their Transfers): the app's list when an explorer
  // refuses to answer (Base's Blockscout sits behind a bot check), and the only way to see an LP leader's positions there
  const held = await db
    .select({ chainId: schema.nftOwner.chainId, tokenId: schema.nftOwner.tokenId })
    .from(schema.nftOwner)
    .where(and(eq(schema.nftOwner.owner, address), eq(schema.nftOwner.burned, false)));
  // each held position's pool, from the flows that named it (the Copy dialog starts on the pools a leader holds)
  const heldFlows = held.length
    ? await db
        .select({ chainId: schema.cashFlow.chainId, tokenId: schema.cashFlow.tokenId, poolId: schema.cashFlow.poolId })
        .from(schema.cashFlow)
        .where(inArray(schema.cashFlow.tokenId, held.map((h) => h.tokenId)))
        .limit(2000)
    : [];
  const heldPool = new Map(heldFlows.map((f) => [`${f.chainId}-${f.tokenId}`, f.poolId]));
  // copy trading: whom this address follows, who follows it, and its latest copies
  const follows = await db.select().from(schema.follow).where(eq(schema.follow.owner, address));
  const followers = await db
    .select({ action: schema.follow.action, status: schema.follow.status, n: count() })
    .from(schema.follow)
    .where(eq(schema.follow.leader, address))
    .groupBy(schema.follow.action, schema.follow.status);
  // distinct wallets following this one now (a follow per pool and kind, so follows alone over-count)
  const followedBy = await db
    .select({ n: sql<number>`count(distinct ${schema.follow.owner})` })
    .from(schema.follow)
    .where(and(eq(schema.follow.leader, address), ne(schema.follow.status, 5)));
  const copies = await db.select().from(schema.copy).where(eq(schema.copy.owner, address)).orderBy(desc(copyTime), desc(schema.copy.id)).limit(40);
  const copyTotals = await db
    .select({ chainId: schema.copy.chainId, count: count(), charged: sum(schema.copy.charged) })
    .from(schema.copy)
    .where(and(eq(schema.copy.owner, address), isNotNull(schema.copy.callbackTx)))
    .groupBy(schema.copy.chainId);
  const leaders = follows.length
    ? await db.select().from(schema.leader).where(inArray(schema.leader.address, [...new Set(follows.map((f) => f.leader))]))
    : [];
  // each follow's copies by outcome, in all and since 00:00 UTC (the Following tab's counts; the 40 above are only the latest)
  const dayStart = BigInt(Math.floor(Date.now() / 86_400_000) * 86_400_000);
  const copyCounts = follows.length
    ? await db
        .select({ followKey: schema.copy.followKey, state: schema.copy.state, n: count(), today: sql<number>`count(*) filter (where ${copyTime} >= ${dayStart})` })
        .from(schema.copy)
        .where(inArray(schema.copy.followKey, follows.map((f) => f.id)))
        .groupBy(schema.copy.followKey, schema.copy.state)
    : [];
  return c.body(
    json({
      address, rules, mirrors, positions, actions: await withProofs(actions), budgets, moves, waits, ledger: ledgerRows,
      held: held.map((h) => ({ chainId: h.chainId, tokenId: h.tokenId.toString(), poolId: heldPool.get(`${h.chainId}-${h.tokenId}`) ?? null })),
      totals: totals.map((t) => ({ chainId: t.chainId, count: Number(t.count), charged: (t.charged ?? "0").split(".")[0] })),
      follows, leaders, copies,
      followers: followers.map((f) => ({ action: f.action, status: f.status, count: Number(f.n) })),
      copyTotals: copyTotals.map((t) => ({ chainId: t.chainId, count: Number(t.count), charged: (t.charged ?? "0").split(".")[0] })),
      followedBy: Number(followedBy[0]?.n ?? 0),
      copyCounts: copyCounts.map((x) => ({ followKey: x.followKey, state: x.state, count: Number(x.n), today: Number(x.today) })),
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
    // copy trading's own reactive contract, with its own fuel: under its floor it stops sending copies (rules run on)
    const copierAddr = deployments.copiers.at(-1);
    let copier: Record<string, unknown> | null = null;
    if (copierAddr && copierAddr !== "0x000000000000000000000000000000000000dead") {
      const [cb, cd, cp, floor] = await Promise.all([
        call("eth_getBalance", [copierAddr, "latest"]),
        call("eth_call", [{ to: SYSTEM_CONTRACT, data: `0x9b6c56ec${copierAddr.slice(2).padStart(64, "0")}` }, "latest"]),
        call("eth_call", [{ to: copierAddr, data: "0x5c975abb" }, "latest"]).catch(() => 0n), // paused()
        call("eth_call", [{ to: copierAddr, data: "0xa3a8564a" }, "latest"]).catch(() => 0n), // fuelFloor()
      ]);
      copier = {
        address: copierAddr, balance: cb, debt: cd, fuelFloor: floor,
        state: cd > 0n ? "in-debt" : cp !== 0n ? "paused" : cb < floor ? "fuel-low" : "active",
      };
    }
    const body = { watcher, balance, debt, state: debt > 0n ? "in-debt" : paused !== 0n ? "paused" : "active", lastMirrorBlock: last?.block ?? null, copier, readAt: Date.now() };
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

/**
 * Explore's Activity: every Reactive action, newest first, with its proof (the three transactions and the seconds it
 * took), its rule and explorer links; `before` ("ms:id", the last row's callback time and id) pages back, `chain`
 * narrows to one action chain. The first page adds the figures over the table: wallets with a rule watching, rules
 * watching, actions in the last 24 h, the median and p90 loop, and (Testnet) the polling bot measured beside it.
 */
app.get("/activity", async (c) => {
  const chain = Number(c.req.query("chain") ?? 0) || null;
  const limit = Math.min(Number(c.req.query("limit") ?? 30) || 30, 100);
  const [t, after] = (c.req.query("before") ?? "0").split(":");
  const before = BigInt(/^\d+$/.test(t ?? "") ? t! : "0");
  const page =
    before > 0n
      ? after
        ? or(lt(schema.action.callbackTimeMs, before), and(eq(schema.action.callbackTimeMs, before), lt(schema.action.id, after)))
        : lt(schema.action.callbackTimeMs, before)
      : undefined;
  const mine = and(eq(schema.action.kind, "reactive"), chain ? eq(schema.action.chainId, chain) : undefined);
  const found = await db
    .select()
    .from(schema.action)
    .where(and(mine, page))
    .orderBy(desc(schema.action.callbackTimeMs), desc(schema.action.id))
    .limit(limit + 1);
  const more = found.length > limit;
  const rows = found.slice(0, limit);
  const keys = rows.map((a) => a.ruleKey).filter((k): k is string => !!k);
  const rules = keys.length ? await db.select().from(schema.rule).where(inArray(schema.rule.id, keys)) : [];
  const byKey = new Map(rules.map((r) => [r.id, r]));
  const out = (await withProofs(rows)).map((a) => {
    const p = a.proof;
    return {
      ...a,
      rule: a.ruleKey ? (byKey.get(a.ruleKey) ?? null) : null,
      links: {
        origin: p?.originTx && p.originChainId ? `${explorers[p.originChainId]}${p.originTx}` : null,
        reactive: p?.reactiveTx ? `${explorers[LASNA]}${p.reactiveTx}` : null,
        callback: `${explorers[a.chainId]}${a.callbackTx}`,
      },
    };
  });
  const last = rows.at(-1);
  const next = more && last ? `${last.callbackTimeMs ?? 0n}:${last.id}` : null;
  if (before > 0n) return c.body(json({ rows: out, next }), 200, { "content-type": "application/json" });

  const now = Math.floor(Date.now() / 1000);
  const [today] = await db
    .select({ n: count() })
    .from(schema.action)
    .where(and(mine, gte(schema.action.callbackTimeMs, BigInt((now - 86_400) * 1000))));
  const [total] = await db.select({ n: count() }).from(schema.action).where(mine);
  const live = (await db.select({ ...watchCols, owner: schema.rule.owner }).from(schema.rule)).filter((r) => (!chain || r.chainId === chain) && isWatching(r, now));
  const wallets = new Set(live.map((r) => r.owner.toLowerCase()).filter((w) => !WALLETS.leftOut[w]));
  const loops = await db
    .select({ ms: schema.proof.latencyMs })
    .from(schema.proof)
    .where(and(isNotNull(schema.proof.latencyMs), eq(schema.proof.status, 0), chain ? eq(schema.proof.chainId, chain) : undefined));
  const ms = loops.map((l) => Number(l.ms)).sort((a, b) => a - b);
  const stats = {
    walletsWithRules: wallets.size,
    rulesWatching: live.length,
    actionsToday: Number(today?.n ?? 0),
    actionsTotal: Number(total?.n ?? 0),
    loops: ms.length,
    medianMs: pct(ms, 50),
    p90Ms: pct(ms, 90),
    bot: MAINNET ? null : baseline(),
  };
  return c.body(json({ rows: out, next, stats }), 200, { "content-type": "application/json", "cache-control": "max-age=5" });
});

/** The latest copies that reached their callback (any follower), newest first: the bot's copy alerts, every few seconds
 *  (40, so one leader's trade fanned out to many followers fits in one read). */
app.get("/recent-copies", async (c) => {
  const rows = await db
    .select()
    .from(schema.copy)
    .where(isNotNull(schema.copy.callbackTimeMs))
    .orderBy(desc(schema.copy.callbackTimeMs), desc(schema.copy.id))
    .limit(40);
  return c.body(json(rows.map((r) => ({ ...r, links: copyLinks(r) }))), 200, { "content-type": "application/json", "cache-control": "max-age=5" });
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

// ---------------------------------------------------------------- copy trading

/** Older copies for an address (Following's history): the next page before a time ("ms:id"), newest first. */
app.get("/account/:address/copies", async (c) => {
  const address = c.req.param("address").toLowerCase() as `0x${string}`;
  if (!isAddress(address)) return c.json({ error: "not an address" }, 400);
  const [t, after] = (c.req.query("before") ?? "0").split(":");
  const before = BigInt(/^\d+$/.test(t ?? "") ? t! : "0");
  const limit = Math.min(Number(c.req.query("limit") ?? 40) || 40, 100);
  const page =
    before > 0n
      ? after
        ? or(lt(copyTime, before), and(eq(copyTime, before), lt(schema.copy.id, after)))
        : lt(copyTime, before)
      : undefined;
  const rows = await db
    .select()
    .from(schema.copy)
    .where(and(eq(schema.copy.owner, address), page))
    .orderBy(desc(copyTime), desc(schema.copy.id))
    .limit(limit);
  return c.body(json(rows), 200, { "content-type": "application/json" });
});

/** One copy with its follow, the leader's event and the three links: the copy's proof sheet. */
app.get("/copy/:id", async (c) => {
  const id = c.req.param("id").toLowerCase();
  const row = (await db.select().from(schema.copy).where(eq(schema.copy.id, id)))[0];
  if (!row) return c.json({ error: "not indexed" }, 404);
  const f = (await db.select().from(schema.follow).where(eq(schema.follow.id, row.followKey)))[0] ?? null;
  const ev = (await db.select().from(schema.leaderEvent).where(eq(schema.leaderEvent.id, row.eventKey)))[0] ?? null;
  // the protection rule the copy armed, if any (created in the copy's callback)
  const armed = row.callbackTx
    ? await db.select().from(schema.ledger).where(and(eq(schema.ledger.tx, row.callbackTx), eq(schema.ledger.kind, "copy-armed")))
    : [];
  return c.body(json({ copy: { ...row, links: copyLinks(row) }, follow: f, leaderEvent: ev, armed }), 200, {
    "content-type": "application/json",
    "cache-control": "no-store",
  });
});

/** A wallet as a leader: who follows it, whether the Copier watches it (or capped it today), its recent events and
 *  how their copies went. */
app.get("/leader/:address", async (c) => {
  const address = c.req.param("address").toLowerCase() as `0x${string}`;
  if (!isAddress(address)) return c.json({ error: "not an address" }, 400);
  const watched = await db.select().from(schema.leader).where(eq(schema.leader.address, address));
  const followers = await db
    .select({ chainId: schema.follow.sourceChainId, action: schema.follow.action, status: schema.follow.status, listed: schema.follow.listed, n: count() })
    .from(schema.follow)
    .where(eq(schema.follow.leader, address))
    .groupBy(schema.follow.sourceChainId, schema.follow.action, schema.follow.status, schema.follow.listed);
  const events = await db
    .select()
    .from(schema.leaderEvent)
    .where(eq(schema.leaderEvent.leader, address))
    .orderBy(desc(schema.leaderEvent.block))
    .limit(20);
  const outcomes = events.length
    ? await db
        .select({ eventKey: schema.copy.eventKey, state: schema.copy.state, n: count() })
        .from(schema.copy)
        .where(inArray(schema.copy.eventKey, events.map((e) => e.id)))
        .groupBy(schema.copy.eventKey, schema.copy.state)
    : [];
  const byEvent = new Map<string, Record<string, number>>();
  for (const o of outcomes) byEvent.set(o.eventKey, { ...(byEvent.get(o.eventKey) ?? {}), [o.state]: Number(o.n) });
  // why the copies that didn't land were skipped, by reason (the page says it under "1 skipped")
  const skipRows = events.length
    ? await db
        .select({ eventKey: schema.copy.eventKey, reason: schema.copy.reason, n: count() })
        .from(schema.copy)
        .where(and(inArray(schema.copy.eventKey, events.map((e) => e.id)), inArray(schema.copy.state, ["skipped", "failed"])))
        .groupBy(schema.copy.eventKey, schema.copy.reason)
    : [];
  const skipsOf = new Map<string, Record<string, number>>();
  for (const o of skipRows) skipsOf.set(o.eventKey, { ...(skipsOf.get(o.eventKey) ?? {}), [String(o.reason ?? -1)]: Number(o.n) });
  // the leader's own figures (its page leads with them): trades in all and since 00:00 UTC, copies landed, and the
  // median time from its transaction to a landed copy over the latest 200 (a queued copy counts its wait)
  const dayStart = BigInt(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()));
  const [all] = await db.select({ n: count() }).from(schema.leaderEvent).where(eq(schema.leaderEvent.leader, address));
  const [today] = await db
    .select({ n: count() })
    .from(schema.leaderEvent)
    .where(and(eq(schema.leaderEvent.leader, address), gte(schema.leaderEvent.timeMs, dayStart)));
  // swaps alone, as the Leaders board counts a trader's trades (the page's "Trades today"); positions are moves too
  const [swapsAll] = await db
    .select({ n: count() })
    .from(schema.leaderEvent)
    .where(and(eq(schema.leaderEvent.leader, address), eq(schema.leaderEvent.kind, "swap")));
  // the last 24 h, rolling, as the Leaders board's 24 h window counts a trader's trades
  const [swaps24h] = await db
    .select({ n: count() })
    .from(schema.leaderEvent)
    .where(and(eq(schema.leaderEvent.leader, address), eq(schema.leaderEvent.kind, "swap"), gte(schema.leaderEvent.timeMs, BigInt(Date.now() - 86_400_000))));
  const [landed] = await db
    .select({ n: count() })
    .from(schema.copy)
    .where(and(eq(schema.copy.leader, address), eq(schema.copy.state, "done")));
  const times = (
    await db
      .select({ ms: schema.copy.latencyMs })
      .from(schema.copy)
      .where(and(eq(schema.copy.leader, address), eq(schema.copy.state, "done"), isNotNull(schema.copy.latencyMs)))
      .orderBy(desc(schema.copy.callbackTimeMs))
      .limit(200)
  )
    .map((r) => Number(r.ms))
    .sort((a, b) => a - b);
  const mid = times.length ? (times.length % 2 ? times[(times.length - 1) / 2]! : (times[times.length / 2 - 1]! + times[times.length / 2]!) / 2) : null;
  return c.body(
    json({
      address,
      watched,
      followers: followers.map((f) => ({ ...f, count: Number(f.n), n: undefined })),
      events: events.map((e) => ({ ...e, copies: byEvent.get(e.id) ?? {}, skips: skipsOf.get(e.id) ?? {} })),
      stats: { trades: Number(all?.n ?? 0), tradesToday: Number(today?.n ?? 0), swaps: Number(swapsAll?.n ?? 0), swaps24h: Number(swaps24h?.n ?? 0), copies: Number(landed?.n ?? 0), medianCopyMs: mid, sample: times.length },
    }),
    200,
    { "content-type": "application/json", "cache-control": "max-age=10" },
  );
});

/** Every copy that reached its callback, oldest first, for PROOFS.md: the leader's transaction, the Copier's reaction
 *  and the copy, with the latency and outcome. */
app.get("/copy-proofs", async (c) => {
  const rows = await db
    .select()
    .from(schema.copy)
    .where(isNotNull(schema.copy.callbackTx))
    .orderBy(asc(schema.copy.callbackTimeMs), asc(schema.copy.id));
  const out = rows.map((r) => ({
    id: r.id, chainId: r.chainId, followId: r.followId, owner: r.owner, leader: r.leader, action: r.action,
    closing: r.closing, status: r.status, reason: r.reason, queued: r.queued, originChainId: r.originChainId,
    originTx: r.originTx, reactiveTx: r.reactiveTx, callbackTx: r.callbackTx, callbackTimeMs: r.callbackTimeMs,
    latencyMs: r.latencyMs, precision: r.precision,
  }));
  return c.body(json(out), 200, { "content-type": "application/json", "cache-control": "max-age=30" });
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
// the day before the last one: Explore's "x% today" compares the two
const PREV_DAY = { from: 2 * 86_400, to: 86_400 } as const;
type Swap = { poolId: `0x${string}`; chainId: number; amount0: bigint | null; amount1: bigint | null; fee: number | null; time: bigint };

/** Volume and fees per window, counting one side per swap: the input (negative in v4's Swap event), with the
 *  fee taken on it at the event's rate (pips), less Uniswap's protocol fee (slot0's, packed per direction): the
 *  event's rate is the whole swap fee, and LPs keep what the protocol doesn't. */
function windows(swaps: Swap[], now: number, protocolFee = 0) {
  const out: Record<string, { swaps: number; in0: bigint; in1: bigint; fee0: bigint; fee1: bigint }> = {};
  for (const [w, secs] of Object.entries(WINDOWS)) {
    const since = BigInt(now - secs);
    const acc = { swaps: 0, in0: 0n, in1: 0n, fee0: 0n, fee1: 0n };
    for (const x of swaps) {
      if (x.time < since || x.amount0 == null || x.amount1 == null) continue;
      acc.swaps++;
      if (x.amount0 < 0n) {
        acc.in0 += -x.amount0;
        acc.fee0 += (-x.amount0 * BigInt(lpRate(x.fee ?? 0, protocolFee, true))) / 1_000_000n;
      } else if (x.amount1 < 0n) {
        acc.in1 += -x.amount1;
        acc.fee1 += (-x.amount1 * BigInt(lpRate(x.fee ?? 0, protocolFee, false))) / 1_000_000n;
      }
    }
    out[w] = acc;
  }
  const prev = { swaps: 0, in0: 0n, in1: 0n, fee0: 0n, fee1: 0n };
  for (const x of swaps) {
    if (x.time < BigInt(now - PREV_DAY.from) || x.time >= BigInt(now - PREV_DAY.to) || x.amount0 == null || x.amount1 == null) continue;
    prev.swaps++;
    if (x.amount0 < 0n) {
      prev.in0 += -x.amount0;
      prev.fee0 += (-x.amount0 * BigInt(lpRate(x.fee ?? 0, protocolFee, true))) / 1_000_000n;
    } else if (x.amount1 < 0n) {
      prev.in1 += -x.amount1;
      prev.fee1 += (-x.amount1 * BigInt(lpRate(x.fee ?? 0, protocolFee, false))) / 1_000_000n;
    }
  }
  out.prev1d = prev;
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

/** The Watcher stops calling a rule after this many failed attempts in a row (Watcher.sol MAX_ATTEMPTS). */
const MAX_ATTEMPTS = 3;
const ACTIVE = 1;
/** A rule the live Watcher is watching right now: on today's Executor, active (a next step still waiting doesn't
 *  count until its turn), not expired, under the failed-attempts limit and listed in its pool. The app's `stateOf`
 *  calls exactly these "Watching" (or "Mirroring" for the second it takes to copy). One filter for every count. */
function isWatching(
  r: { chainId: number; executor: string; status: number; expired: boolean | null; expiresAt: bigint | null; attempts: number | null; poolFull: boolean | null },
  now: number,
) {
  if (r.status !== ACTIVE) return false;
  if (!(currentExecutors[r.chainId] ?? []).includes(r.executor.toLowerCase() as `0x${string}`)) return false;
  if (r.expired || (r.expiresAt != null && r.expiresAt > 0n && r.expiresAt <= BigInt(now))) return false;
  if ((r.attempts ?? 0) >= MAX_ATTEMPTS || r.poolFull) return false;
  return true;
}
const watchCols = {
  chainId: schema.rule.chainId,
  executor: schema.rule.executor,
  triggerPool: schema.rule.triggerPool,
  actionPool: schema.rule.actionPool,
  status: schema.rule.status,
  expired: schema.rule.expired,
  expiresAt: schema.rule.expiresAt,
  attempts: schema.rule.attempts,
  poolFull: schema.rule.poolFull,
};

/** Every pool we index, both chains: price, active liquidity, TVL from its ranges (Mainnet's read off the chain, whose
 *  liquidity predates the index), volume and LPs' fees by window, how much history there is, and the live rules that
 *  watch it or act in it. */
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
    db.select(watchCols).from(schema.rule).where(eq(schema.rule.status, ACTIVE)),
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
  const onChain = await Promise.all(pools.map((p) => chainPool(p.chainId, p.poolId)));
  const held = pools.map((p, i) => onChain[i]?.ranges ?? ranges.filter((r) => r.chainId === p.chainId && r.poolId === p.poolId));
  const dayAgo = await Promise.all(pools.map((p, i) => tvlAt(p.chainId, p.poolId, now - 86_400, held[i]!)));
  const rows = pools.map((p, i) => {
    const k = `${p.chainId}-${p.poolId}`;
    const mine = held[i]!;
    const watching = rules.filter(
      (r) => isWatching(r, now) && (r.triggerPool?.toLowerCase() === p.poolId || r.actionPool?.toLowerCase() === p.poolId),
    ).length;
    return {
      chainId: p.chainId,
      poolId: p.poolId,
      tick: p.tick,
      sqrtPriceX96: p.sqrtPriceX96,
      liquidity: p.liquidity,
      updatedAt: p.updatedAt,
      ...holdings(p, mine),
      windows: windows(swaps.filter((x) => x.chainId === p.chainId && x.poolId === p.poolId), now, onChain[i]?.protocolFee),
      historySince: firstSeen.get(k) ?? null,
      // what it held and its price a day ago (null when the index doesn't reach back that far)
      dayAgo: dayAgo[i],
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
      .where(and(eq(schema.rule.chainId, chainId), eq(schema.rule.status, ACTIVE), or(eq(schema.rule.triggerPool, poolId), eq(schema.rule.actionPool, poolId)))),
    db
      .select({ time: schema.poolPrice.time })
      .from(schema.poolPrice)
      .where(and(eq(schema.poolPrice.chainId, chainId), eq(schema.poolPrice.poolId, poolId)))
      .orderBy(asc(schema.poolPrice.block))
      .limit(1),
  ]);
  if (!p) return c.json({ error: "not indexed" }, 404);
  const onChain = await chainPool(chainId, poolId);
  const held = onChain?.ranges ?? ranges;
  // its price and holdings a day ago, as /pools gives them (the header's 24 h change reads it)
  const dayAgo = await tvlAt(chainId, poolId, now - 86_400, held);
  // the rules watching it, by the one filter /pools counts with (the pool page's Stats and its Rules tab read these)
  const watching = rules.filter((r) => isWatching(r, now));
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
        ...holdings(p, held),
        windows: windows(swaps, now, onChain?.protocolFee),
        historySince: first?.time ?? null,
        dayAgo,
        rulesWatching: watching.length,
      },
      ranges: held.filter((r) => r.liquidity > 0n).map((r) => ({ lower: r.lower, upper: r.upper, liquidity: r.liquidity })),
      swaps: swaps.slice(0, 25).map((x) => ({ time: x.time, tx: x.tx, tick: x.tick, amount0: x.amount0, amount1: x.amount1 })),
      positions: positions.map((x) => ({ tokenId: x.tokenId, owner: x.owner, lower: x.lower, upper: x.upper })),
      rules: watching,
    }),
    200,
    { "content-type": "application/json", "cache-control": "max-age=5" },
  );
});

/** Every swap, deposit and withdrawal in our pools, newest first: `chainId` and `poolId` narrow it, `before` (seconds)
 *  pages back, `limit` up to 200. A rule's callback carries `rule` and its owner as the wallet. */
app.get("/transactions", async (c) => {
  const chainId = c.req.query("chainId") ? Number(c.req.query("chainId")) : undefined;
  const poolId = c.req.query("poolId")?.toLowerCase();
  const before = c.req.query("before") ? BigInt(c.req.query("before")!) : undefined;
  const limit = c.req.query("limit") ? Number(c.req.query("limit")) : undefined;
  const rows = await transactions({ chainId, poolId, before, limit });
  return c.body(json(rows), 200, { "content-type": "application/json", "cache-control": "max-age=5" });
});

/** A pool's history in buckets from `since` (seconds) in `bucket`-second steps: price candles in ticks, swaps, volume
 *  in and LP fees per side, and what it held at each bucket's end. At most 400 buckets (the step grows to fit). */
app.get("/pool/:chainId/:poolId/series", async (c) => {
  const chainId = Number(c.req.param("chainId"));
  const poolId = c.req.param("poolId").toLowerCase() as `0x${string}`;
  const now = Math.floor(Date.now() / 1000);
  const since = Number(c.req.query("since") ?? now - 86_400);
  const bucket = Number(c.req.query("bucket") ?? 3600);
  const body = await poolSeries(chainId, poolId, since, bucket);
  return c.body(json(body), 200, { "content-type": "application/json", "cache-control": "max-age=15" });
});

/** JSON with bigints as strings (block numbers, ids and times are bigints in the schema). */
function json(value: unknown) {
  return JSON.stringify(value, (_, v) => (typeof v === "bigint" ? v.toString() : v));
}

/** The leaderboard: `kind` lp (PnL to date) or trader (`window` 24h · 7d · 30d · all), `chain` a chain id or all,
 *  `me` a wallet to place even past the first 100. Built from the whole index (and one fee multicall a chain for
 *  LPs), so each answer is kept a minute. */
const boards = new Map<string, { at: number; body: string }>();
app.get("/leaders", async (c) => {
  const kind = c.req.query("kind") === "trader" ? "trader" : "lp";
  const w = c.req.query("window") ?? "7d";
  const window: LeaderWindow = w in WINDOW_S ? (w as LeaderWindow) : "7d";
  const chainQ = Number(c.req.query("chain"));
  const chain = Number.isInteger(chainQ) && chainQ > 0 ? chainQ : null;
  const key = `${kind}-${kind === "trader" ? window : "all"}-${chain ?? "all"}`;
  let hit = boards.get(key);
  if (!hit || Date.now() - hit.at > 60_000) {
    const now = Math.floor(Date.now() / 1000);
    const data = kind === "lp" ? { rows: await lpBoard(chain), leftOut: 0 } : await traderBoard(chain, window).then((t) => ({ rows: t.board, leftOut: t.leftOut }));
    const ranked = data.rows.map((r, i) => ({ rank: i + 1, ...r }));
    hit = { at: Date.now(), body: json({ now, kind, window: kind === "trader" ? window : "all", chain, total: ranked.length, leftOut: data.leftOut, rows: ranked }) };
    boards.set(key, hit);
  }
  const me = c.req.query("me")?.toLowerCase();
  const parsed = JSON.parse(hit.body) as { rows: { wallet: string }[] } & Record<string, unknown>;
  const mine = me ? parsed.rows.find((r) => r.wallet === me) ?? null : null;
  return c.body(json({ ...parsed, rows: parsed.rows.slice(0, 100), me: mine }), 200, { "content-type": "application/json", "cache-control": "max-age=30" });
});

/** One wallet's figure over time for its page's chart: an LP's PnL to date, or a trader's window at each moment's price. */
const series = new Map<string, { at: number; body: string }>();
app.get("/wallet/:address/pnl", async (c) => {
  const address = c.req.param("address").toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(address)) return c.json({ error: "address" }, 400);
  const kind = c.req.query("kind") === "trader" ? "trader" : "lp";
  const w = c.req.query("window") ?? "7d";
  const window: LeaderWindow = w in WINDOW_S ? (w as LeaderWindow) : "7d";
  const key = `${address}-${kind}-${window}`;
  let hit = series.get(key);
  if (!hit || Date.now() - hit.at > 60_000) {
    hit = { at: Date.now(), body: json(await walletSeries(address, kind, window)) };
    series.set(key, hit);
    if (series.size > 2_000) for (const [k, v] of series) if (Date.now() - v.at > 60_000) series.delete(k);
  }
  return c.body(hit.body, 200, { "content-type": "application/json", "cache-control": "max-age=30" });
});

/** A wallet's latest trades in our pools (newest first), for its page: the swaps the traders board ranks it on. */
const tradeLists = new Map<string, { at: number; body: string }>();
app.get("/wallet/:address/trades", async (c) => {
  const address = c.req.param("address").toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(address)) return c.json({ error: "address" }, 400);
  let hit = tradeLists.get(address);
  if (!hit || Date.now() - hit.at > 20_000) {
    hit = { at: Date.now(), body: json(await walletTrades(address)) };
    tradeLists.set(address, hit);
    if (tradeLists.size > 2_000) for (const [k, v] of tradeLists) if (Date.now() - v.at > 20_000) tradeLists.delete(k);
  }
  return c.body(hit.body, 200, { "content-type": "application/json", "cache-control": "max-age=15" });
});

export default app;
