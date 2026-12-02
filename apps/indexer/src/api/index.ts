// The indexer's HTTP API. Ponder also serves /health, /ready and /status on its own.
import { readFileSync } from "node:fs";
import { db } from "ponder:api";
import schema from "ponder:schema";
import { Hono } from "hono";
import { and, client, eq, isNotNull } from "ponder";
import { explorers } from "../deployments";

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
        reactive: p.reactiveTx ? `${explorers[5318007]}${p.reactiveTx}` : null,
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

/** JSON with bigints as strings (block numbers, ids and times are bigints in the schema). */
function json(value: unknown) {
  return JSON.stringify(value, (_, v) => (typeof v === "bigint" ? v.toString() : v));
}

export default app;
