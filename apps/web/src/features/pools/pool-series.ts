"use client";
// A pool's history for its charts, as the reference's pool page draws them: a period (1H … All), the indexer's buckets
// over it (`/pool/:chain/:pool/series`, a candle in ticks, volume and fees per side, what the pool held), and each
// bucket in the quote token at today's price, the way the Stats card values the same day. A period longer than our
// index holds starts where the index starts, and says so.

import { useQuery } from "@tanstack/react-query";
import { toNumber } from "@/lib/format";
import { indexer, type PoolBucket } from "@/lib/indexer";
import { type PriceFrame, priceAt } from "@/lib/price";
import type { ChainConfig, Pool } from "@/modes/testnet";

export type Period = "1h" | "1d" | "1w" | "1m" | "1y" | "all";
export const PERIODS: { key: Period; label: string }[] = [
  { key: "1h", label: "1H" },
  { key: "1d", label: "1D" },
  { key: "1w", label: "1W" },
  { key: "1m", label: "1M" },
  { key: "1y", label: "1Y" },
  { key: "all", label: "All" },
];
const PERIOD_S: Record<Exclude<Period, "all">, number> = { "1h": 3600, "1d": 86_400, "1w": 7 * 86_400, "1m": 30 * 86_400, "1y": 365 * 86_400 };
/** What a figure over the period is called under it ("Past day"), as the reference words it. */
export const PERIOD_WORDS: Record<Period, string> = { "1h": "Past hour", "1d": "Past day", "1w": "Past week", "1m": "Past month", "1y": "Past year", all: "All time" };

const MIN = 60;
const HOUR = 3600;
const DAY = 86_400;
/** Bar widths for volume: a day reads as hourly bars, a month as daily ones; a short history takes finer bars. */
const VOLUME_STEPS = [5 * MIN, 15 * MIN, HOUR, 4 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 7 * DAY];
/** Steps for the price line: fine enough to show the path, at most ~300 points. */
const PRICE_STEPS = [MIN, 5 * MIN, 10 * MIN, 30 * MIN, HOUR, 4 * HOUR, 12 * HOUR, DAY];

export type ChartKind = "price" | "volume";

/** The period's start, clamped to where our index of the pool begins; `clamped` when the period reaches further back. */
export function periodSpan(period: Period, now: number, historySince: number | null) {
  const first = historySince ?? now - DAY;
  const wanted = period === "all" ? first : now - PERIOD_S[period];
  const since = Math.max(wanted, first);
  return { since, clamped: period !== "all" && wanted < first, first };
}

export function stepFor(kind: ChartKind, span: number) {
  const [steps, most] = kind === "volume" ? [VOLUME_STEPS, 40] : [PRICE_STEPS, 300];
  return steps.find((s) => span / s <= most) ?? steps.at(-1)!;
}

export type SeriesPoint = {
  t: number;
  price: number;
  /** the bucket's high and low, in displayed prices (an inverted frame swaps them back into order) */
  high: number;
  low: number;
  swaps: number;
  /** volume in and LP fees, in the quote token at today's price */
  volume: number;
  fees: number;
  tvl: number;
};

/** Two raw amounts in the quote token: the quote side as is, the base side at `price`. */
export function valued(frame: PriceFrame, price: number, raw0: string, raw1: string) {
  const a0 = toNumber(raw0, frame.dec0);
  const a1 = toNumber(raw1, frame.dec1);
  const [base, quote] = frame.inverted ? [a1, a0] : [a0, a1];
  return quote + base * price;
}

export function pointsOf(buckets: PoolBucket[], frame: PriceFrame, today: number): SeriesPoint[] {
  return buckets.map((b) => {
    const h = priceAt(frame, b.h);
    const l = priceAt(frame, b.l);
    return {
      t: b.t,
      price: priceAt(frame, b.c),
      high: Math.max(h, l),
      low: Math.min(h, l),
      swaps: b.n,
      volume: valued(frame, today, b.in0, b.in1),
      fees: valued(frame, today, b.fee0, b.fee1),
      tvl: valued(frame, priceAt(frame, b.c), b.tvl0, b.tvl1),
    };
  });
}

/** The pool's buckets over a period, for one chart kind (price takes finer steps than volume bars). */
export function usePoolSeries(chain: ChainConfig, pool: Pool, period: Period, kind: ChartKind, historySince: number | null, enabled = true) {
  return useQuery({
    queryKey: ["pool-series", chain.id, pool.id, period, kind, historySince],
    queryFn: async () => {
      const now = Math.floor(Date.now() / 1000);
      const { since, clamped, first } = periodSpan(period, now, historySince);
      const step = stepFor(kind, now - since);
      const r = await indexer.poolSeries(chain.id, pool.id, since, step);
      return { ...r, since, step, clamped, first };
    },
    enabled,
    staleTime: 15_000,
    refetchInterval: 30_000,
    placeholderData: (prev) => prev,
  });
}
