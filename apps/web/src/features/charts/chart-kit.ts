"use client";
// What the price charts share (lightweight-charts 5 draws on a canvas, so every colour is read from its token first).
// A level is a dashed line with a filled tag on its right end, its name in the plot and its price on the axis, as an
// exchange draws an open order ("Stop loss · 0.25 ETH │ 4,100"); other people's rules are thin grey lines, untagged.

import { type ISeriesApi, LineStyle, type SeriesType } from "lightweight-charts";
import { inkOn } from "@/lib/chart-color";
import type { ChartLine } from "@/features/position/price-chart";

export const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
export const TONE: Record<ChartLine["tone"], string> = { signal: "--accent1", wait: "--warning", up: "--success", down: "--critical", muted: "--neutral3" };
/** a tag's fill: the brand's deeper fill under white text, as every brand-filled control is */
const FILL: Partial<Record<ChartLine["tone"], string>> = { signal: "--accent1-fill" };

/** Draws each level on the series; returns the clean-up. */
export function drawLines(s: ISeriesApi<SeriesType>, lines: ChartLine[]) {
  const made = lines.map((l) => {
    const muted = l.tone === "muted";
    const color = css(TONE[l.tone]);
    const fill = css(FILL[l.tone] ?? TONE[l.tone]) || color;
    const title = l.title ? `${l.title[0]!.toUpperCase()}${l.title.slice(1)}` : "";
    return s.createPriceLine({
      price: l.price,
      color,
      lineWidth: l.tone === "signal" || l.tone === "wait" ? 2 : 1,
      lineStyle: l.dashed ? LineStyle.Dashed : LineStyle.Solid,
      axisLabelVisible: !muted,
      title: muted ? "" : title,
      axisLabelColor: fill,
      axisLabelTextColor: inkOn(fill),
    });
  });
  return () => made.forEach((p) => s.removePriceLine(p));
}

/** A scale at least this share of the price tall: a quiet day on a test pool moves a tenth of a dollar, and the axis
 *  then printed one figure five times ("4,479.2 4,479.2 …"). */
const MIN_SPAN = 0.006;

/** Keeps every level on the scale, not only the traded prices, and a flat price on a scale that still reads. */
/**
 * How far a candle's wick may reach the scale: the bodies' own range and half as much again each way. A thin test pool
 * can print one wick ten times the bodies' size, which would flatten every other candle into a line; past this it
 * runs off the plot's edge (its high and low still show on hover).
 */
/** A price no market moves to within one candle: more than this many times away from today's price (the latest close). */
const FAR = 1000;
const median = (xs: number[]) => {
  const v = xs.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length / 2)]! : 0;
};
const near = (mid: number) => (x: number) => Number.isFinite(x) && x > mid / FAR && x < mid * FAR;

/** Candles without a price no market makes (a test pool swapped to its last tick and back stretched the axis to 5e50,
 *  5 Dec): a candle whose open or close is that far off is left out; a wick that far off ends at the candle's body.
 *  Measured from the latest close (today's price, which the chart tags), so a window with more spike candles than
 *  real ones still keeps the real ones; the median only when the latest close isn't a price. */
export function saneCandles<C extends { open: number; high: number; low: number; close: number }>(candles: C[]): C[] {
  const last = candles.at(-1)?.close ?? 0;
  const mid = Number.isFinite(last) && last > 0 ? last : median(candles.map((c) => c.close));
  if (!mid) return candles;
  const ok = near(mid);
  return candles
    .filter((c) => ok(c.open) && ok(c.close))
    .map((c) => (ok(c.high) && ok(c.low) ? c : { ...c, high: ok(c.high) ? c.high : Math.max(c.open, c.close), low: ok(c.low) ? c.low : Math.min(c.open, c.close) }));
}

/** Price points without a price no market makes (as saneCandles, measured from the latest point). */
export function sanePoints<P extends { time: number; price: number }>(points: P[]): P[] {
  const latest = points.reduce<P | null>((a, p) => (!a || p.time > a.time ? p : a), null)?.price ?? 0;
  const mid = Number.isFinite(latest) && latest > 0 && latest < 9e13 ? latest : median(points.map((p) => p.price));
  if (!mid) return points;
  const ok = near(mid);
  return points.filter((p) => ok(p.price));
}

export function wickClamp(candles: { open: number; close: number }[]): { lo: number; hi: number } | null {
  if (candles.length < 3) return null;
  const bodies = candles.flatMap((c) => [c.open, c.close]).filter((x) => Number.isFinite(x) && x > 0);
  if (!bodies.length) return null;
  const lo = Math.min(...bodies);
  const hi = Math.max(...bodies);
  const span = Math.max(hi - lo, ((hi + lo) / 2) * MIN_SPAN);
  return { lo: lo - span / 2, hi: hi + span / 2 };
}

export function withLevels(levels: number[], clamp?: { lo: number; hi: number } | null) {
  const ok = levels.filter((p) => Number.isFinite(p) && p > 0);
  return (original: () => { priceRange: { minValue: number; maxValue: number } | null } | null) => {
    const res = original();
    if (!res?.priceRange) return res;
    // a clamp cuts what the series alone would stretch to (a lone wick); the levels are always kept in view
    const seriesLo = clamp ? Math.max(res.priceRange.minValue, clamp.lo) : res.priceRange.minValue;
    const seriesHi = clamp ? Math.min(res.priceRange.maxValue, clamp.hi) : res.priceRange.maxValue;
    let lo = Math.min(seriesLo, ...ok);
    let hi = Math.max(seriesHi, ...ok);
    const mid = (lo + hi) / 2;
    if (mid > 0 && hi - lo < mid * MIN_SPAN) {
      lo = mid * (1 - MIN_SPAN / 2);
      hi = mid * (1 + MIN_SPAN / 2);
    }
    return { ...res, priceRange: { minValue: lo, maxValue: hi } };
  };
}

/** A shaded band between two prices (a position's range). */
export type Band = { low: number; high: number; tone: ChartLine["tone"] };
export type BandBox = { top: number; height: number; tone: ChartLine["tone"] };

/** Where the band sits over the plot now (it follows the price scale, so it's read again on every view change). */
export function bandAt(s: ISeriesApi<SeriesType> | null, band: Band | null | undefined, plotHeight: number): BandBox | null {
  if (!band || !s) return null;
  const a = s.priceToCoordinate(band.high);
  const b = s.priceToCoordinate(band.low);
  if (a == null || b == null) return null;
  const top = Math.max(0, Math.min(a, b));
  const bottom = Math.min(plotHeight, Math.max(a, b));
  return bottom > top ? { top, height: bottom - top, tone: band.tone } : null;
}

/** The band as drawn: the tone at a tenth, under the candles' canvas so they stay on top. */
export const bandStyle = (b: BandBox) => ({ top: b.top, height: b.height, background: `color-mix(in srgb, var(${TONE[b.tone]}) 10%, transparent)` });
