"use client";
// Explore's numbers, one place for all three tables and the stats strip. Every pool this mode watches, with its 1D and
// 30D figures (`poolView`, valued at the live price when the chain has answered), and each token's price path over the
// last day from the pool its price is read from.

import { useQueries, useQuery } from "@tanstack/react-query";
import { readSlot0 } from "@/lib/chain";
import { toNumber } from "@/lib/format";
import { indexer, type PoolStats } from "@/lib/indexer";
import { type PriceFrame, priceAt } from "@/lib/price";
import { type ChainConfig, chainList, type Pool } from "@/modes/testnet";
import { knownPools, type PoolView, poolView } from "@/features/pools/pool-stats";
import { pricePool } from "@/features/tokens/tokens";

const DAY = 86_400;

/** A raw pair of amounts in the quote token (USDC) at a price: the stable side as is, the other at the price. */
export function inQuote(frame: PriceFrame, price: number | null, raw0: string | bigint, raw1: string | bigint): number | null {
  if (price == null) return null;
  const a0 = toNumber(raw0.toString(), frame.dec0);
  const a1 = toNumber(raw1.toString(), frame.dec1);
  const [base, quote] = frame.inverted ? [a1, a0] : [a0, a1];
  return quote + base * price;
}

export type PoolEntry = {
  chain: ChainConfig;
  pool: Pool;
  /** the pool's tag from its label ("Loop", "Bench"…), shown as a chip */
  tag: string | null;
  day: PoolView;
  month: PoolView;
  volTvl: number | null;
  stats: PoolStats | null;
};

/** The pools query every Explore surface shares (the same key Pools and the index start read). */
export const usePoolStats = () => useQuery({ queryKey: ["pools"], queryFn: indexer.pools, refetchInterval: 20_000 });

/** Every pool on the chosen network (or all), with its figures; the live tick from the chain wins over the index's. */
export function usePoolEntries(net: string) {
  const stats = usePoolStats();
  const pairs = chainList.filter((c) => net === "all" || c.key === net).flatMap((chain) => knownPools(chain).map((pool) => ({ chain, pool })));
  const live = useQueries({
    queries: pairs.map(({ chain, pool }) => ({ queryKey: ["slot0", chain.id, pool.id], queryFn: () => readSlot0(chain.id, pool.id), refetchInterval: 8_000 })),
  });
  const now = stats.data?.now ?? 0;
  const entries: PoolEntry[] = pairs.map(({ chain, pool }, i) => {
    const s = stats.data?.pools.find((p) => p.chainId === chain.id && p.poolId.toLowerCase() === pool.id.toLowerCase()) ?? null;
    const tick = live[i]?.data?.tick;
    const day = poolView(chain, pool, s, "1d", now, tick);
    const month = poolView(chain, pool, s, "1m", now, tick);
    return {
      chain,
      pool,
      tag: pool.label.split(" · ")[1] ?? null,
      day,
      month,
      volTvl: day.volume != null && day.tvl ? day.volume / day.tvl : null,
      stats: s,
    };
  });
  return { entries, stats, now };
}

/** The strip's totals across this mode's pools: 1D volume against the day before, TVL against a day ago, live rules. */
export function totals(entries: PoolEntry[], now: number) {
  let vol = 0;
  let prevVol = 0;
  let tvl = 0;
  let tvlThen = 0;
  let rules = 0;
  let volKnown = false;
  let prevKnown = true;
  let thenKnown = true;
  let first = Infinity;
  for (const e of entries) {
    const s = e.stats;
    if (!s) {
      prevKnown = thenKnown = false;
      continue;
    }
    first = Math.min(first, s.historySince ? Number(s.historySince) : Infinity);
    if (e.day.volume != null) {
      vol += e.day.volume;
      volKnown = true;
    }
    if (e.day.tvl != null) tvl += e.day.tvl;
    rules += s.rulesWatching ?? 0;
    const p = s.windows.prev1d;
    const v = p ? inQuote(e.day.frame, e.day.price, p.in0, p.in1) : null;
    if (v == null) prevKnown = false;
    else prevVol += v;
    if (!s.dayAgo) thenKnown = false;
    else tvlThen += inQuote(e.day.frame, priceAt(e.day.frame, s.dayAgo.tick), s.dayAgo.tvl0, s.dayAgo.tvl1) ?? 0;
  }
  // the day before only counts once the index holds both days whole
  const twoDays = Number.isFinite(first) && now - first >= 2 * DAY;
  return {
    volume: volKnown ? vol : null,
    volumeThen: prevKnown && twoDays && prevVol > 0 ? prevVol : null,
    tvl: entries.some((e) => e.day.tvl != null) ? tvl : null,
    tvlThen: thenKnown && tvlThen > 0 ? tvlThen : null,
    rules,
    covered: Number.isFinite(first) ? Math.min(DAY, Math.max(0, now - first)) : 0,
  };
}

/** Each chain's WETH price over the last day in hourly closes (the pool its price is read from), for the 1H, 1D and
 *  the sparkline: `closes` holds prices, oldest first; one entry per chain in `chainList`'s order. */
export function useDayPrices() {
  return useQueries({
    queries: chainList.map((chain) => {
      const pp = pricePool(chain);
      return {
        queryKey: ["day-prices", chain.id, pp?.id],
        queryFn: async () => {
          const since = Math.floor(Date.now() / 1000) - DAY;
          const r = await indexer.poolSeries(chain.id, pp!.id, since, 3600);
          return { now: r.now, closes: r.buckets.map((b) => ({ t: b.t, price: priceAt(pp!.frame, b.c) })) };
        },
        enabled: !!pp,
        staleTime: 60_000,
        refetchInterval: 60_000,
      };
    }),
  });
}
