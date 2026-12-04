// Explore's data (revamp R2): every swap, deposit and withdrawal in Tsuneni's pools with the wallet behind it (a rule's
// action marked as one, through its callback transaction), and a pool's history in buckets (price candles, volume, LP
// fees, TVL) for the pool and token charts. Every figure comes from indexed events; TVL at a past moment is today's
// liquidity valued at that moment's price, less what was deposited or withdrawn since (liquidity is linear per range).
import { db } from "ponder:api";
import schema from "ponder:schema";
import { and, asc, desc, eq, gte, inArray, lte, ne, or } from "ponder";
import { amountsForLiquidity } from "@tsuneni/shared";
import { chainPool, lpRate } from "./chain-pools";

export type TxType = "swap" | "add" | "remove";

export type TxRow = {
  id: string;
  type: TxType;
  chainId: number;
  poolId: string;
  time: string;
  block: string;
  tx: string;
  /** the wallet behind it: the transaction's sender for a swap, the position's holder for a deposit or withdrawal, the
   *  rule's owner for a rule's action */
  wallet: string | null;
  /** what went into the pool (+) or came out of it (−), per token, raw */
  amount0: string;
  amount1: string;
  tokenId: string | null;
  /** the pool's price (tick) right after it: the row is valued there, not at today's price */
  tick: number;
  /** set when a rule's callback did it: the action opens its proof */
  rule: { actionId: string; ruleKey: string | null; kind: string | null } | null;
};

const MAX = 200;

/**
 * The newest transactions in our pools, all of them or one chain's or one pool's, older than `before` (seconds) when
 * paging. Rows of the same second can straddle a page: the app drops repeats by id.
 */
export async function transactions(o: { chainId?: number; poolId?: string; before?: bigint; limit?: number }): Promise<TxRow[]> {
  const limit = Math.min(o.limit ?? 50, MAX);
  const swapWhere = and(
    o.chainId ? eq(schema.poolPrice.chainId, o.chainId) : undefined,
    o.poolId ? eq(schema.poolPrice.poolId, o.poolId as `0x${string}`) : undefined,
    o.before != null ? lte(schema.poolPrice.time, o.before) : undefined,
    // a swap that moved nothing is left out in the query, so a page still holds `limit` trades: an order whose price
    // limit had already passed still makes the pool log a Swap of 0 and 0
    or(ne(schema.poolPrice.amount0, 0n), ne(schema.poolPrice.amount1, 0n)),
  );
  const flowWhere = and(
    o.chainId ? eq(schema.cashFlow.chainId, o.chainId) : undefined,
    o.poolId ? eq(schema.cashFlow.poolId, o.poolId as `0x${string}`) : undefined,
    o.before != null ? lte(schema.cashFlow.time, o.before) : undefined,
  );
  const [swaps, flows] = await Promise.all([
    db.select().from(schema.poolPrice).where(swapWhere).orderBy(desc(schema.poolPrice.time)).limit(limit),
    db.select().from(schema.cashFlow).where(flowWhere).orderBy(desc(schema.cashFlow.time)).limit(limit),
  ]);
  const rows: TxRow[] = [
    // a Swap with no amounts is a pool's initialisation price, not a trade
    ...swaps
      .filter((s) => s.amount0 != null && s.amount1 != null)
      .map((s) => ({
        id: s.id,
        type: "swap" as const,
        chainId: s.chainId,
        poolId: s.poolId,
        time: s.time.toString(),
        block: s.block.toString(),
        tx: s.tx,
        wallet: s.from,
        // v4's Swap carries the swapper's deltas (input negative): into the pool is the opposite sign
        amount0: (-s.amount0!).toString(),
        amount1: (-s.amount1!).toString(),
        tokenId: null,
        tick: s.tick,
        rule: null,
      })),
    ...flows
      .filter((f) => f.liquidityDelta !== 0n)
      .map((f) => ({
        id: f.id,
        type: f.liquidityDelta > 0n ? ("add" as const) : ("remove" as const),
        chainId: f.chainId,
        poolId: f.poolId,
        time: f.time.toString(),
        block: f.block.toString(),
        tx: f.tx,
        wallet: f.owner ?? f.sender,
        amount0: f.amount0.toString(),
        amount1: f.amount1.toString(),
        tokenId: f.viaPm ? f.tokenId.toString() : null,
        tick: f.tick,
        rule: null,
      })),
  ]
    .sort((a, b) => Number(BigInt(b.time) - BigInt(a.time)) || Number(BigInt(b.block) - BigInt(a.block)))
    .slice(0, limit);

  // a rule's callback: the action that sent the transaction names the rule and its owner
  const txs = [...new Set(rows.map((r) => r.tx.toLowerCase() as `0x${string}`))];
  if (txs.length) {
    const actions = await db
      .select({ id: schema.action.id, chainId: schema.action.chainId, tx: schema.action.callbackTx, ruleKey: schema.action.ruleKey, owner: schema.action.owner, kind: schema.action.kind })
      .from(schema.action)
      .where(inArray(schema.action.callbackTx, txs));
    const byTx = new Map(actions.map((a) => [`${a.chainId}-${a.tx.toLowerCase()}`, a]));
    for (const r of rows) {
      const a = byTx.get(`${r.chainId}-${r.tx.toLowerCase()}`);
      if (!a) continue;
      r.rule = { actionId: a.id, ruleKey: a.ruleKey, kind: a.kind };
      if (a.owner) r.wallet = a.owner;
    }
  }
  return rows;
}

export type Bucket = {
  /** the bucket's start, seconds */
  t: number;
  /** price candle in ticks (open, high, low, close); a bucket with no swap carries the last close */
  o: number;
  h: number;
  l: number;
  c: number;
  /** swaps, and the volume in on each side (raw) and the LPs' fees on it (raw, protocol fee taken out) */
  n: number;
  in0: string;
  in1: string;
  fee0: string;
  fee1: string;
  /** what the pool held at the bucket's end (raw) */
  tvl0: string;
  tvl1: string;
};

const MAX_BUCKETS = 400;

/** A pool's history from `since` to now in `bucket`-second steps (at most 400 of them). */
export async function series(chainId: number, poolId: `0x${string}`, since: number, bucket: number): Promise<{ now: number; buckets: Bucket[] }> {
  const now = Math.floor(Date.now() / 1000);
  const step = Math.max(60, bucket, Math.ceil((now - since) / MAX_BUCKETS));
  const start = Math.floor(since / step) * step;
  const [swaps, flows, ranges, [before], [p]] = await Promise.all([
    db
      .select({ time: schema.poolPrice.time, tick: schema.poolPrice.tick, sqrt: schema.poolPrice.sqrtPriceX96, a0: schema.poolPrice.amount0, a1: schema.poolPrice.amount1, fee: schema.poolPrice.fee })
      .from(schema.poolPrice)
      .where(and(eq(schema.poolPrice.chainId, chainId), eq(schema.poolPrice.poolId, poolId), gte(schema.poolPrice.time, BigInt(start))))
      .orderBy(asc(schema.poolPrice.block))
      .limit(50_000),
    db
      .select({ time: schema.cashFlow.time, lower: schema.cashFlow.lower, upper: schema.cashFlow.upper, delta: schema.cashFlow.liquidityDelta })
      .from(schema.cashFlow)
      .where(and(eq(schema.cashFlow.chainId, chainId), eq(schema.cashFlow.poolId, poolId), gte(schema.cashFlow.time, BigInt(start))))
      .orderBy(asc(schema.cashFlow.block))
      .limit(50_000),
    db.select().from(schema.poolRange).where(and(eq(schema.poolRange.chainId, chainId), eq(schema.poolRange.poolId, poolId))),
    // the price as the window opens: the last swap before it
    db
      .select({ tick: schema.poolPrice.tick, sqrt: schema.poolPrice.sqrtPriceX96 })
      .from(schema.poolPrice)
      .where(and(eq(schema.poolPrice.chainId, chainId), eq(schema.poolPrice.poolId, poolId), lte(schema.poolPrice.time, BigInt(start))))
      .orderBy(desc(schema.poolPrice.block))
      .limit(1),
    db.select().from(schema.pool).where(and(eq(schema.pool.chainId, chainId), eq(schema.pool.poolId, poolId))),
  ]);
  if (!p) return { now, buckets: [] };
  const onChain = await chainPool(chainId, poolId);
  const held = (onChain?.ranges ?? ranges).filter((r) => r.liquidity > 0n);
  const protocolFee = onChain?.protocolFee ?? 0;

  // walking forward, the liquidity of a later bucket is today's less every flow after it: start from today's less all
  // flows in the window, then add each flow back as the walk passes it
  const pending = flows.filter((f) => f.lower != null && f.upper != null);
  const holdingsAt = (tick: number, sqrt: bigint, upTo: number) => {
    let t0 = 0n;
    let t1 = 0n;
    for (const r of held) {
      const a = amountsForLiquidity(tick, sqrt, r.lower, r.upper, r.liquidity);
      t0 += a.amount0;
      t1 += a.amount1;
    }
    // what was deposited after this moment wasn't there yet (and what was withdrawn after it still was)
    for (const f of pending) {
      if (Number(f.time) <= upTo) continue;
      const mag = f.delta < 0n ? -f.delta : f.delta;
      const a = amountsForLiquidity(tick, sqrt, f.lower!, f.upper!, mag);
      if (f.delta > 0n) {
        t0 -= a.amount0;
        t1 -= a.amount1;
      } else {
        t0 += a.amount0;
        t1 += a.amount1;
      }
    }
    return { t0: t0 < 0n ? 0n : t0, t1: t1 < 0n ? 0n : t1 };
  };

  let last = before ?? (swaps[0] ? { tick: swaps[0].tick, sqrt: swaps[0].sqrt } : { tick: p.tick, sqrt: p.sqrtPriceX96 });
  const out: Bucket[] = [];
  let i = 0;
  for (let t = start; t <= now; t += step) {
    const end = t + step;
    const o = last.tick;
    let h = o;
    let l = o;
    let n = 0;
    let in0 = 0n;
    let in1 = 0n;
    let fee0 = 0n;
    let fee1 = 0n;
    while (i < swaps.length && Number(swaps[i]!.time) < end) {
      const s = swaps[i++]!;
      h = Math.max(h, s.tick);
      l = Math.min(l, s.tick);
      last = { tick: s.tick, sqrt: s.sqrt };
      if (s.a0 == null || s.a1 == null) continue;
      n++;
      // one side per swap: its input (negative in v4's Swap), and the LPs' fee on it
      if (s.a0 < 0n) {
        in0 += -s.a0;
        fee0 += (-s.a0 * BigInt(lpRate(s.fee ?? 0, protocolFee, true))) / 1_000_000n;
      } else if (s.a1 < 0n) {
        in1 += -s.a1;
        fee1 += (-s.a1 * BigInt(lpRate(s.fee ?? 0, protocolFee, false))) / 1_000_000n;
      }
    }
    const tvl = holdingsAt(last.tick, last.sqrt, Math.min(end, now));
    out.push({ t, o, h, l, c: last.tick, n, in0: in0.toString(), in1: in1.toString(), fee0: fee0.toString(), fee1: fee1.toString(), tvl0: tvl.t0.toString(), tvl1: tvl.t1.toString() });
  }
  return { now, buckets: out };
}

/** What a pool held at `at` (raw), from today's liquidity at that moment's price, less the flows since. */
export async function tvlAt(chainId: number, poolId: `0x${string}`, at: number, held: { lower: number; upper: number; liquidity: bigint }[]) {
  const [[then], flows] = await Promise.all([
    db
      .select({ tick: schema.poolPrice.tick, sqrt: schema.poolPrice.sqrtPriceX96 })
      .from(schema.poolPrice)
      .where(and(eq(schema.poolPrice.chainId, chainId), eq(schema.poolPrice.poolId, poolId), lte(schema.poolPrice.time, BigInt(at))))
      .orderBy(desc(schema.poolPrice.block))
      .limit(1),
    db
      .select({ lower: schema.cashFlow.lower, upper: schema.cashFlow.upper, delta: schema.cashFlow.liquidityDelta })
      .from(schema.cashFlow)
      .where(and(eq(schema.cashFlow.chainId, chainId), eq(schema.cashFlow.poolId, poolId), gte(schema.cashFlow.time, BigInt(at + 1)))),
  ]);
  // no swap that far back: the pool's history doesn't reach it
  if (!then) return null;
  let t0 = 0n;
  let t1 = 0n;
  for (const r of held) {
    if (r.liquidity <= 0n) continue;
    const a = amountsForLiquidity(then.tick, then.sqrt, r.lower, r.upper, r.liquidity);
    t0 += a.amount0;
    t1 += a.amount1;
  }
  for (const f of flows) {
    if (f.lower == null || f.upper == null || f.delta === 0n) continue;
    const a = amountsForLiquidity(then.tick, then.sqrt, f.lower, f.upper, f.delta < 0n ? -f.delta : f.delta);
    const sign = f.delta > 0n ? -1n : 1n;
    t0 += sign * a.amount0;
    t1 += sign * a.amount1;
  }
  return { tick: then.tick, tvl0: (t0 < 0n ? 0n : t0).toString(), tvl1: (t1 < 0n ? 0n : t1).toString() };
}
