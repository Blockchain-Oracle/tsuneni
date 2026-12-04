"use client";

import { AreaSeries, type IChartApi, type ISeriesApi, LastPriceAnimationMode, LineStyle, type MouseEventParams, type Time, TickMarkType, type UTCTimestamp, createChart } from "lightweight-charts";
import { useTheme } from "next-themes";
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { fade } from "@/lib/chart-color";
import { indexStart, price as fmtPrice } from "@/lib/format";

export type ChartLine = { price: number; tone: "signal" | "wait" | "up" | "down" | "muted"; title: string; dashed?: boolean };

type Props = {
  points: { time: number; price: number }[]; // seconds, displayed price
  live?: number | null;
  lines: ChartLine[];
  height?: number;
  /** the window asked for (seconds): when the history starts well after it, the chart says so rather than stretching
   *  a few hours across a "1W" */
  windowStart?: number;
  /** the line's colour (a CSS colour); the brand colour by default */
  color?: string;
  /** the point under the pointer, or null when it leaves: the page's header shows it */
  onHover?: (p: { time: number; price: number } | null) => void;
  /** px at the top kept clear of the line for a header laid over the chart (the dotted ground runs under it) */
  headroom?: number;
};

/** The plot's dotted ground, as the reference draws its charts: a dot every 20 px, faded in from the left edge. */
export const DOTTED: CSSProperties = {
  backgroundImage: "radial-gradient(var(--surface3) 1.2px, transparent 1.2px)",
  backgroundSize: "20px 20px",
  maskImage: "linear-gradient(to right, transparent, black 48px)",
};

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const TONE: Record<ChartLine["tone"], string> = { signal: "--accent1", wait: "--warning", up: "--success", down: "--critical", muted: "--neutral3" };

/** A line's tag, placed on it at the chart's left edge. */
type Tag = { y: number; text: string; tone: ChartLine["tone"] };
const TAG_GAP = 17;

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
/** The time axis as the reference writes it: "Dec 4" on a day's mark, "7:00 PM" between, the year on a year's. */
export const tickLabel = (t: Time, type: TickMarkType) => {
  const d = new Date((t as number) * 1000);
  if (type === TickMarkType.Year) return String(d.getFullYear());
  if (type === TickMarkType.Month || type === TickMarkType.DayOfMonth) return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
};

export function PriceChart({ points, live, lines, height = 300, windowStart, color, onHover, headroom }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Area"> | null>(null);
  const { resolvedTheme } = useTheme();
  // each line's tag ("Trail 3,824.3"), drawn by us on the line's left end: the chart's own chips sit on the price
  // axis and covered its numbers
  const [tags, setTags] = useState<Tag[]>([]);
  const place = useRef<() => void>(() => {});
  const hover = useRef(onHover);
  useLayoutEffect(() => {
    hover.current = onHover;
  });

  useEffect(() => {
    if (!box.current) return;
    // a CSS variable ("var(--accent1)") is read here: the chart draws on a canvas, which takes only real colours
    const line = color?.startsWith("var(") ? css(color.slice(4, -1)) : (color ?? css("--accent1"));
    const c = createChart(box.current, {
      height,
      autoSize: true,
      layout: { background: { color: "transparent" }, textColor: css("--neutral2"), fontSize: 12, fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif", attributionLogo: false },
      // no grid lines: the dotted ground behind the canvas is the grid
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      // entireTextOnly: an axis label that would be cut at the top or bottom edge isn't drawn
      rightPriceScale: { borderVisible: false, scaleMargins: { top: headroom ? Math.min(0.5, headroom / height + 0.04) : 0.15, bottom: 0.12 }, entireTextOnly: true },
      timeScale: {
        borderVisible: false,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 4,
        // the range set from the data below holds while autoSize measures the box (a few hours of history drew in
        // the right 40 % of the frame when the width arrived after the range was fitted)
        lockVisibleTimeRangeOnResize: true,
        tickMarkFormatter: tickLabel,
      },
      crosshair: {
        vertLine: { color: css("--neutral3"), width: 1, style: LineStyle.Solid, labelVisible: false },
        horzLine: { color: css("--neutral3"), width: 1, style: LineStyle.Dashed, labelBackgroundColor: css("--surface3-solid") || css("--neutral2") },
      },
      handleScroll: { vertTouchDrag: false },
      localization: { priceFormatter: (p: number) => fmtPrice(p) },
    });
    const s = c.addSeries(AreaSeries, {
      lineColor: line,
      lineWidth: 2,
      topColor: fade(line, 0.22),
      bottomColor: "transparent",
      // the live end pulses, as the reference marks today's price
      lastPriceAnimation: LastPriceAnimationMode.Continuous,
      crosshairMarkerRadius: 4,
      crosshairMarkerBorderColor: line,
      crosshairMarkerBackgroundColor: css("--surface1"),
      priceLineVisible: false,
      // no last-value tag: the live price is printed large above the chart on every page that draws it, and the tag
      // sat on top of the nearest axis label
      lastValueVisible: false,
      priceFormat: { type: "price", precision: 2, minMove: 0.01 },
    });
    chart.current = c;
    series.current = s;
    // the tags follow the price scale: re-place them when the view or the size changes
    const again = () => requestAnimationFrame(() => place.current());
    c.timeScale().subscribeVisibleLogicalRangeChange(again);
    c.timeScale().subscribeSizeChange(again);
    const moved = (p: MouseEventParams) => {
      const d = p.time != null ? (p.seriesData.get(s) as { value?: number } | undefined) : undefined;
      hover.current?.(d?.value != null ? { time: p.time as number, price: d.value } : null);
    };
    c.subscribeCrosshairMove(moved);
    return () => {
      c.unsubscribeCrosshairMove(moved);
      c.timeScale().unsubscribeVisibleLogicalRangeChange(again);
      c.timeScale().unsubscribeSizeChange(again);
      chart.current = null;
      series.current = null;
      // a paint may already be queued for this frame (data set just before an unmount or a theme change): hide the
      // chart now and remove it once that paint has run, or the paint finds its canvas disposed
      c.chartElement().style.display = "none";
      requestAnimationFrame(() => c.remove());
    };
  }, [height, resolvedTheme, color, headroom]);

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
        color: css(TONE[l.tone]),
        lineWidth: l.tone === "signal" || l.tone === "wait" ? 2 : 1,
        lineStyle: l.dashed ? LineStyle.Dashed : LineStyle.Solid,
        // no chip on the axis (it covered the axis's own numbers): the tag below says the line's name and price
        axisLabelVisible: false,
        title: "",
      }),
    );
    // every line gets its tag; other people's rules (muted) in a quieter grey than yours
    place.current = () => {
      const placed = lines
        .map((l) => ({ y: s.priceToCoordinate(l.price) as number | null, text: `${l.title ? `${l.title[0]!.toUpperCase()}${l.title.slice(1)} ` : ""}${fmtPrice(l.price)}`, tone: l.tone }))
        .filter((t): t is Tag => t.y != null)
        .sort((a, b) => a.y - b.y);
      // lines close together: their tags stack TAG_GAP apart, the stack centred on its lines (so no tag drifts a whole
      // tag's height off its own line), each stack merged with the next while they still touch
      const stacks: { at: number[]; tags: Tag[] }[] = [];
      for (const t of placed) {
        stacks.push({ at: [t.y], tags: [t] });
        for (;;) {
          const b = stacks[stacks.length - 1]!;
          const centre = (k: typeof b) => k.at.reduce((x, y) => x + y, 0) / k.at.length;
          const top = (k: typeof b) => centre(k) - ((k.tags.length - 1) * TAG_GAP) / 2;
          const a = stacks[stacks.length - 2];
          if (!a || top(b) - (top(a) + (a.tags.length - 1) * TAG_GAP) >= TAG_GAP) break;
          stacks.splice(-2, 2, { at: [...a.at, ...b.at], tags: [...a.tags, ...b.tags] });
        }
      }
      setTags(
        stacks.flatMap((k) => {
          const first = k.at.reduce((x, y) => x + y, 0) / k.at.length - ((k.tags.length - 1) * TAG_GAP) / 2;
          return k.tags.map((t, i) => ({ ...t, y: first + i * TAG_GAP }));
        }),
      );
    };
    requestAnimationFrame(() => place.current());
    // every bar in view, by index (not fitContent, which reads the box's width before autoSize has measured it), with
    // a little room on the left so the first day's label ("2 Dec") isn't cut at the edge
    const ts = chart.current?.timeScale();
    const narrow = (box.current?.clientWidth ?? 1000) < 500;
    if (ts && data.length) ts.setVisibleLogicalRange({ from: -Math.max(2, data.length * 0.04), to: data.length - 1 + Math.max(4, data.length * (narrow ? 0.12 : 0.06)) });
    // the chart effect may already have disposed this series (unmount, theme change): only clean up a live one
    return () => {
      if (series.current === s) made.forEach((pl) => s.removePriceLine(pl));
    };
  }, [points, live, lines, resolvedTheme]);

  const first = points.length ? Math.min(...points.map((p) => p.time)) : null;
  const short = windowStart != null && windowStart > 0 && first != null && first - windowStart > 3_600;
  return (
    <div className="flex w-full flex-col gap-1">
      <div className="relative w-full">
        <div aria-hidden className="pointer-events-none absolute inset-y-0 right-16 left-0" style={DOTTED} />
        <div ref={box} className="relative w-full" style={{ height }} role="img" aria-label="Price chart with the range and rule triggers" />
        {tags.map((t, i) => (
          <span
            key={i}
            aria-hidden
            className="pointer-events-none absolute left-1 z-[3] -translate-y-1/2 rounded-r-sm border-l-2 bg-surface1 px-1 text-[11px] leading-[14px] whitespace-nowrap num"
            style={{ top: t.y, borderColor: `var(${TONE[t.tone]})`, color: `var(${t.tone === "muted" ? "--neutral2" : TONE[t.tone]})` }}
          >
            {t.text}
          </span>
        ))}
      </div>
      {short && (
        <p className="text-xs text-neutral2">
          This pool&apos;s history in our index starts {indexStart(first)}: nothing earlier to show.
        </p>
      )}
    </div>
  );
}
