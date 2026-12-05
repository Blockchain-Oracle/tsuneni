"use client";
// A pool's history for its charts, as the reference's pool page draws them: a period (1H … All), the indexer's buckets
// over it (`/pool/:chain/:pool/series`, a candle in ticks, volume and fees per side, what the pool held), and each
// bucket in the quote token at today's price, the way the Stats card values the same day. A period longer than our
// index holds starts where the index starts, and says so.

import { useQuery } from "@tanstack/react-query";
import { toNumber } from "@/lib/format";
import { indexer, type PoolBucket, type PoolStats } from "@/lib/indexer";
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

/** Candle sizes, as an exchange's interval menu lists them. */
export const CANDLE_STEPS: { s: number; label: string }[] = [
  { s: MIN, label: "1m" },
  { s: 5 * MIN, label: "5m" },
  { s: 15 * MIN, label: "15m" },
  { s: 30 * MIN, label: "30m" },
  { s: HOUR, label: "1h" },
  { s: 2 * HOUR, label: "2h" },
  { s: 4 * HOUR, label: "4h" },
  { s: 6 * HOUR, label: "6h" },
  { s: 12 * HOUR, label: "12h" },
  { s: DAY, label: "1D" },
  { s: 7 * DAY, label: "1W" },
];
/** Most candles a period draws on its own: about a hundred, as an exchange opens a chart. */
const CANDLES_AUTO = 120;
/** The index answers at most 400 buckets; under 6 candles isn't a chart. */
const CANDLES_MAX = 400;
const CANDLES_MIN = 6;

/** The candle sizes that fit a span: the menu's choices. */
export const intervalsFor = (span: number) => CANDLE_STEPS.filter((c) => span / c.s <= CANDLES_MAX && span / c.s >= CANDLES_MIN);
/** The candle size a span opens with, or the one chosen when it still fits. */
export function candleStep(span: number, chosen: number | null) {
  if (chosen && intervalsFor(span).some((c) => c.s === chosen)) return chosen;
  return CANDLE_STEPS.find((c) => span / c.s <= CANDLES_AUTO)?.s ?? CANDLE_STEPS.at(-1)!.s;
}
export const intervalLabel = (s: number) => CANDLE_STEPS.find((c) => c.s === s)?.label ?? `${Math.round(s / MIN)}m`;

export type ChartKind = "price" | "volume" | "candle";

/** The shortest period with at least two swaps in it, from the pools' own window counts (summed when a chart reads
 *  several), so a quiet Testnet pool opens on its last candles, never on a flat day; "all" when even the month was
 *  quiet, and a day until the figures arrive. */
export function busyPeriod(windows: (PoolStats["windows"] | null | undefined)[]): Period {
  const ws = windows.filter((w): w is PoolStats["windows"] => !!w);
  if (!ws.length) return "1d";
  for (const key of ["1d", "1w", "1m"] as const) if (ws.reduce((n, w) => n + (w[key]?.swaps ?? 0), 0) >= 2) return key;
  return "all";
}

/** The period's start, clamped to where our index of the pool begins; `clamped` when the period reaches further back. */
export function periodSpan(period: Period, now: number, historySince: number | null) {
  const first = historySince ?? now - DAY;
  const wanted = period === "all" ? first : now - PERIOD_S[period];
  const since = Math.max(wanted, first);
  return { since, clamped: period !== "all" && wanted < first, first };
}

export function stepFor(kind: ChartKind, span: number, interval: number | null = null) {
  if (kind === "candle") return candleStep(span, interval);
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

/** A candle in the page's prices, with its swaps and its volume (quote token, at today's price). */
export type CandlePoint = { t: number; open: number; high: number; low: number; close: number; volume: number; swaps: number };

/**
 * The buckets as candles. A bucket with no swap only carries the last close, so on a quiet pool (every Testnet one)
 * the chart would be mostly flat dashes: those are left out, as an exchange skips a closed session, and the candles
 * sit side by side. The last candle is always kept and closes at the live price, so the chart ends at today's price.
 * With fewer than three traded buckets, every bucket stays, so the chart still shows where the price sat. Volume is
 * valued in `value`'s frame (the stable token) at its price today, as the Volume tab counts it.
 */
export function candlesOf(buckets: PoolBucket[], frame: PriceFrame, live: number | null, value?: { frame: PriceFrame; today: number | null }): CandlePoint[] {
  const all = buckets.map((b) => {
    const [o, c, h, l] = [priceAt(frame, b.o), priceAt(frame, b.c), priceAt(frame, b.h), priceAt(frame, b.l)];
    return {
      t: b.t,
      open: o,
      close: c,
      high: Math.max(h, l, o, c),
      low: Math.min(h, l, o, c),
      swaps: b.n,
      volume: value?.today != null ? valued(value.frame, value.today, b.in0, b.in1) : 0,
    };
  });
  if (!all.length) return all;
  const traded = all.filter((c, i) => c.swaps > 0 || i === all.length - 1);
  const out = traded.length >= 3 ? traded : all;
  if (live != null && Number.isFinite(live) && live > 0) {
    const lastC = out[out.length - 1]!;
    out[out.length - 1] = { ...lastC, close: live, high: Math.max(lastC.high, live), low: Math.min(lastC.low, live) };
  }
  return out;
}

/** The pool's buckets over a period, for one chart kind (price takes finer steps than volume bars; candles take the
 *  chosen interval, or the period's own). */
export function usePoolSeries(chain: ChainConfig, pool: Pool, period: Period, kind: ChartKind, historySince: number | null, enabled = true, interval: number | null = null) {
  return useQuery({
    queryKey: ["pool-series", chain.id, pool.id, period, kind, historySince, interval],
    queryFn: async () => {
      const now = Math.floor(Date.now() / 1000);
      const { since, clamped, first } = periodSpan(period, now, historySince);
      const step = stepFor(kind, now - since, interval);
      const r = await indexer.poolSeries(chain.id, pool.id, since, step);
      return { ...r, since, step, clamped, first };
    },
    enabled,
    staleTime: 15_000,
    refetchInterval: 30_000,
    placeholderData: (prev) => prev,
  });
}

/**
 * Candles from single prices (each swap's), for a chart that reads the swaps themselves (a position's page): a candle
 * per interval that had a swap, so a quiet pool's gaps close up, and the current interval's candle closing at the live
 * price. The candle size is the span's own.
 */
export function candlesFromPrices(points: { time: number; price: number }[], live: number | null, nowS: number): CandlePoint[] {
  if (!points.length) return [];
  const sorted = [...points].sort((a, b) => a.time - b.time);
  const step = candleStep(Math.max(HOUR, (nowS || sorted.at(-1)!.time) - sorted[0]!.time), null);
  const out: CandlePoint[] = [];
  for (const p of sorted) {
    const t = Math.floor(p.time / step) * step;
    const last = out[out.length - 1];
    if (last && last.t === t) {
      last.high = Math.max(last.high, p.price);
      last.low = Math.min(last.low, p.price);
      last.close = p.price;
      last.swaps++;
    } else {
      const open = last?.close ?? p.price;
      out.push({ t, open, high: Math.max(open, p.price), low: Math.min(open, p.price), close: p.price, volume: 0, swaps: 1 });
    }
  }
  if (live != null && Number.isFinite(live) && live > 0 && nowS) {
    const t = Math.floor(nowS / step) * step;
    const last = out[out.length - 1]!;
    if (last.t === t) out[out.length - 1] = { ...last, close: live, high: Math.max(last.high, live), low: Math.min(last.low, live) };
    else if (t > last.t) out.push({ t, open: last.close, high: Math.max(last.close, live), low: Math.min(last.close, live), close: live, volume: 0, swaps: 0 });
  }
  return out;
}
