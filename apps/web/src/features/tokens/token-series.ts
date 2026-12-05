"use client";
// A token's history for its page's charts, built from the pools it trades in, the way the reference's token page
// reads its own data: the price (from the chain's pricing pool; 1 for the stable token every figure is in), the
// volume of every pool it trades in, and what those pools hold of it. One request per pool, all on the same buckets
// (the index starts each bucket on a whole multiple of the step), added together here.

import { useQuery } from "@tanstack/react-query";
import { type Period, periodSpan, stepFor, valued } from "@/features/pools/pool-series";
import { toNumber } from "@/lib/format";
import { indexer, type PoolBucket } from "@/lib/indexer";
import { frameFor, priceAt } from "@/lib/price";
import type { ChainConfig, Pool, Token } from "@/modes/testnet";
import { pricePool } from "./tokens";

export type TokenChart = "price" | "volume" | "tvl";

export type TokenPoint = {
  t: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** every swap in the token's pools, in the stable token at today's price */
  volume: number;
  /** what the token's pools hold of it, at the bucket's price */
  tvl: number;
  /** swaps in the pool its price is read from (0: the bucket only carries the last close) */
  swaps: number;
};

/** The pools a token trades in on its chain (native ETH trades in pools whose currency0 is the zero address). */
export const poolsOf = (pools: Pool[], token: Token) => pools.filter((p) => [p.key.currency0, p.key.currency1].some((c) => c.toLowerCase() === token.address.toLowerCase()));

export function useTokenSeries(o: { chain: ChainConfig; token: Token; pools: Pool[]; period: Period; kind: TokenChart; historySince: number | null; enabled: boolean; /** candles take their own sizes (a day as 15-minute candles, not 288 hairlines) */ candles?: boolean; /** a chosen candle size (s) */ interval?: number | null }) {
  const pricing = pricePool(o.chain);
  const stable = !!o.token.stable;
  // the price needs the pricing pool; volume needs the token's pools; TVL needs both (amounts, then their price)
  const ids = [
    ...(o.kind !== "volume" && pricing && !stable ? [pricing.id] : []),
    ...(o.kind !== "price" ? o.pools.map((p) => p.id) : []),
  ].filter((id, i, all) => all.findIndex((x) => x.toLowerCase() === id.toLowerCase()) === i);
  return useQuery({
    queryKey: ["token-series", o.chain.id, o.token.address, o.period, o.kind, !!o.candles, o.interval ?? null, o.historySince, ids.join()],
    queryFn: async () => {
      const now = Math.floor(Date.now() / 1000);
      const { since, clamped, first } = periodSpan(o.period, now, o.historySince);
      const step = stepFor(o.kind === "volume" ? "volume" : o.kind === "price" && o.candles ? "candle" : "price", now - since, o.interval ?? null);
      const got = await Promise.all(ids.map(async (id) => [id.toLowerCase(), (await indexer.poolSeries(o.chain.id, id, since, step)).buckets] as const));
      return { since, step, clamped, first, by: Object.fromEntries(got) as Record<string, PoolBucket[]> };
    },
    enabled: o.enabled && (ids.length > 0 || (o.kind === "price" && stable)),
    staleTime: 15_000,
    refetchInterval: 30_000,
    placeholderData: (prev) => prev,
  });
}

/** The buckets as one series for the token: candles in the stable token, the pools' volume and what they hold of it. */
export function tokenPoints(by: Record<string, PoolBucket[]>, o: { chain: ChainConfig; token: Token; pools: Pool[]; ethToday: number | null; since: number; step: number }): TokenPoint[] {
  const pricing = pricePool(o.chain);
  const stable = !!o.token.stable;
  const priced = pricing && !stable ? (by[pricing.id.toLowerCase()] ?? []) : [];
  const times = new Set<number>();
  for (const list of Object.values(by)) for (const b of list) times.add(b.t);
  // a stable token's own chart needs a time axis even with no pool in the answer
  if (!times.size && stable) for (let t = Math.floor(o.since / o.step) * o.step; t <= Date.now() / 1000; t += o.step) times.add(t);
  const candle = new Map(
    priced.map((b) => {
      const [hi, lo] = [priceAt(pricing!.frame, b.h), priceAt(pricing!.frame, b.l)];
      return [b.t, { open: priceAt(pricing!.frame, b.o), high: Math.max(hi, lo), low: Math.min(hi, lo), close: priceAt(pricing!.frame, b.c), swaps: b.n }] as const;
    }),
  );
  const perPool = o.pools.map((p) => ({
    pool: p,
    frame: frameFor(o.chain, p.key.currency0, p.key.currency1),
    side: p.key.currency0.toLowerCase() === o.token.address.toLowerCase() ? 0 : 1,
    at: new Map((by[p.id.toLowerCase()] ?? []).map((b) => [b.t, b] as const)),
  }));
  let last = stable ? 1 : (priced[0] ? priceAt(pricing!.frame, priced[0].o) : (o.ethToday ?? 0));
  return [...times]
    .sort((a, b) => a - b)
    .map((t) => {
      const c = stable ? { open: 1, high: 1, low: 1, close: 1, swaps: 0 } : (candle.get(t) ?? { open: last, high: last, low: last, close: last, swaps: 0 });
      last = c.close;
      let volume = 0;
      let tvl = 0;
      for (const q of perPool) {
        const b = q.at.get(t);
        if (!b || !q.frame) continue;
        // a pool's volume is its two inputs in the stable token, the ETH side at today's ETH price
        if (o.ethToday != null) volume += valued(q.frame, o.ethToday, b.in0, b.in1);
        tvl += toNumber(q.side === 0 ? b.tvl0 : b.tvl1, o.token.decimals) * c.close;
      }
      return { t, ...c, volume, tvl };
    });
}

/** The token's candles as the chart draws them: buckets with no swap left out (a quiet pool's flat gaps), the last one
 *  kept and closed at the live price; with under three traded buckets, every bucket stays. */
export function tokenCandles(points: TokenPoint[], live: number | null): TokenPoint[] {
  if (!points.length) return points;
  const traded = points.filter((p, i) => p.swaps > 0 || i === points.length - 1);
  const out = traded.length >= 3 ? [...traded] : [...points];
  if (live != null && Number.isFinite(live) && live > 0) {
    const l = out[out.length - 1]!;
    out[out.length - 1] = { ...l, close: live, high: Math.max(l.high, live), low: Math.min(l.low, live) };
  }
  return out;
}
