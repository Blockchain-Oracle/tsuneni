"use client";

import { AreaSeries, type IChartApi, type ISeriesApi, LineStyle, type Time, TickMarkType, type UTCTimestamp, createChart } from "lightweight-charts";
import { useTheme } from "next-themes";
import { useEffect, useRef } from "react";
import { price as fmtPrice } from "@/lib/format";

export type ChartLine = { price: number; tone: "signal" | "wait" | "up" | "down" | "muted"; title: string; dashed?: boolean };

type Props = {
  points: { time: number; price: number }[]; // seconds, displayed price
  live?: number | null;
  lines: ChartLine[];
  height?: number;
  /** the window asked for (seconds): when the history starts well after it, the chart says so rather than stretching
   *  a few hours across a "1W" */
  windowStart?: number;
};

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Bucket sizes in seconds. The chart spaces points evenly whatever their times, so swaps at irregular times would
 * bend its axis (two labels for the same minute); even buckets keep the axis linear in time. */
const STEPS = [60, 300, 900, 1800, 3600, 4 * 3600, 12 * 3600, 86400];
const MAX_POINTS = 400;

/** One point per bucket from the first swap to `end`: the last traded price in each (a gap carries the price on). */
export function evenly(points: { time: number; price: number }[], end: number) {
  const sorted = [...points].sort((a, b) => a.time - b.time);
  if (!sorted.length) return [];
  const start = sorted[0]!.time;
  const step = STEPS.find((x) => (end - start) / x <= MAX_POINTS) ?? STEPS.at(-1)!;
  const out: { time: UTCTimestamp; value: number }[] = [];
  let i = 0;
  let last = sorted[0]!.price;
  for (let t = Math.floor(start / step) * step; t <= end; t += step) {
    while (i < sorted.length && sorted[i]!.time < t + step) last = sorted[i++]!.price;
    out.push({ time: t as UTCTimestamp, value: last });
  }
  return out;
}

/** The pool's price over time with the range edges and every rule's trigger as price lines (lightweight-charts 5). */
export function PriceChart({ points, live, lines, height = 300, windowStart }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Area"> | null>(null);
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    if (!box.current) return;
    const signal = css("--signal");
    const c = createChart(box.current, {
      height,
      autoSize: true,
      layout: { background: { color: "transparent" }, textColor: css("--ink-3"), fontFamily: `${css("--font-plex-mono") || "ui-monospace"}, monospace`, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: css("--border") } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.15, bottom: 0.12 } },
      timeScale: {
        borderVisible: false,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 4,
        // a day mark reads "2 Dec", not a bare "2"; times stay HH:MM
        tickMarkFormatter: (t: Time, type: TickMarkType) => {
          const d = new Date((t as number) * 1000);
          if (type === TickMarkType.Year) return String(d.getFullYear());
          if (type === TickMarkType.Month || type === TickMarkType.DayOfMonth) return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
          return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
        },
      },
      crosshair: { vertLine: { color: css("--line-strong"), labelBackgroundColor: css("--foreground") }, horzLine: { color: css("--line-strong"), labelBackgroundColor: css("--foreground") } },
      handleScroll: { vertTouchDrag: false },
      localization: { priceFormatter: (p: number) => fmtPrice(p) },
    });
    const s = c.addSeries(AreaSeries, {
      lineColor: css("--foreground"),
      lineWidth: 2,
      topColor: `color-mix(in oklab, ${signal} 14%, transparent)`,
      bottomColor: "transparent",
      priceLineVisible: false,
      // no last-value tag: the live price is printed large above the chart on every page that draws it, and the tag
      // sat on top of the nearest axis label
      lastValueVisible: false,
      priceFormat: { type: "price", precision: 2, minMove: 0.01 },
    });
    chart.current = c;
    series.current = s;
    return () => {
      chart.current = null;
      series.current = null;
      // a paint may already be queued for this frame (data set just before an unmount or a theme change): hide the
      // chart now and remove it once that paint has run, or the paint finds its canvas disposed
      c.chartElement().style.display = "none";
      requestAnimationFrame(() => c.remove());
    };
  }, [height, resolvedTheme]);

  useEffect(() => {
    const s = series.current;
    if (!s) return;
    // even buckets up to now, strictly increasing (the chart's requirement); the live price closes the last one
    const data = evenly(points, Math.floor(Date.now() / 1000));
    if (data.length && live != null && Number.isFinite(live)) data[data.length - 1]!.value = live;
    s.setData(data);
    // keep the range edges and every rule's trigger on the scale, not only the traded prices
    const levels = lines.map((l) => l.price).filter((p) => Number.isFinite(p) && p > 0);
    s.applyOptions({
      autoscaleInfoProvider: (original: () => { priceRange: { minValue: number; maxValue: number } | null } | null) => {
        const res = original();
        if (!res?.priceRange || !levels.length) return res;
        return {
          ...res,
          priceRange: {
            minValue: Math.min(res.priceRange.minValue, ...levels),
            maxValue: Math.max(res.priceRange.maxValue, ...levels),
          },
        };
      },
    });
    const made = lines.map((l) =>
      s.createPriceLine({
        price: l.price,
        color: css(l.tone === "signal" ? "--signal" : l.tone === "wait" ? "--wait" : l.tone === "up" ? "--up" : l.tone === "down" ? "--down" : "--ink-3"),
        lineWidth: l.tone === "signal" || l.tone === "wait" ? 2 : 1,
        lineStyle: l.dashed ? LineStyle.Dashed : LineStyle.Solid,
        // muted lines (other rules, for context) keep their title on the line but no chip on the axis: the chips are
        // for what you're looking at, or they stack up at the edge
        axisLabelVisible: l.tone !== "muted",
        title: l.title,
      }),
    );
    const ts = chart.current?.timeScale();
    ts?.fitContent();
    // a little room on the left, so the first day's label ("2 Dec") isn't cut at the edge
    const r = ts?.getVisibleLogicalRange();
    if (ts && r) ts.setVisibleLogicalRange({ from: r.from - Math.max(2, (r.to - r.from) * 0.04), to: r.to });
    // the chart effect may already have disposed this series (unmount, theme change): only clean up a live one
    return () => {
      if (series.current === s) made.forEach((pl) => s.removePriceLine(pl));
    };
  }, [points, live, lines, resolvedTheme]);

  const first = points.length ? Math.min(...points.map((p) => p.time)) : null;
  const short = windowStart != null && windowStart > 0 && first != null && first - windowStart > 3_600;
  return (
    <div className="flex w-full flex-col gap-1">
      <div ref={box} className="w-full" style={{ height }} role="img" aria-label="Price chart with the range and rule triggers" />
      {short && (
        <p className="text-xs text-ink-3">
          This pool&apos;s history starts{" "}
          {new Date(first * 1000).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}: nothing earlier to show.
        </p>
      )}
    </div>
  );
}
