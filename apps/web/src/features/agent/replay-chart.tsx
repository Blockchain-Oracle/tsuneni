"use client";
// The plan card's chart: ETH's last 30 days replayed from today's pool price (src/agent/replay.ts) as one candle a day,
// as an exchange draws a month, the plan's levels as lines (and today's price), and a marker wherever a rule would
// have acted. The axis counts the replay's days
// ("Day 12"), never dates: it's what would have happened, not a forecast. lightweight-charts draws on a canvas, so every colour is resolved
// from its token first (fade() for alpha; it can't parse color-mix or var()).
import { CandlestickSeries, LineStyle, type Time, type UTCTimestamp, createChart, createSeriesMarkers } from "lightweight-charts";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState } from "react";
import type { PlanView } from "@/agent/plan";
import { DOTTED } from "@/features/position/price-chart";
import { price as fmtPrice } from "@/lib/format";
import { cn } from "@/lib/utils";

type Tone = "up" | "down" | "neutral";
const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const TONE: Record<Tone, string> = { up: "--success", down: "--critical", neutral: "--neutral2" };
/** markers nearer than this share of the 30 days share one label (a label is ~25 px of a ~270 px plot) */
const LABEL_GAP = 0.1;
/** a marker this near the plot's left edge starts its label at the marker instead of centring on it */
const EDGE_X = 36;

type Raw = { x: number; y: number; text: string; tone: Tone };
type Placed = Raw & { start: boolean; below: boolean; /** set when lines crowd both sides: under the lowest one */ top?: number };
/** a label's top edge: its own when set, else above or below its dot */
const topOf = (l: Placed) => l.top ?? (l.below ? l.y + 6 : l.y - 21);
type Box = { left: number; right: number; top: number; bottom: number };
/** an 11 px label's box (Inter's figures and letters average ~6 px; 14 px line) */
const boxOf = (l: Placed): Box => {
  const w = l.text.length * 6 + 6;
  const left = l.start ? l.x - 2 : l.x - w / 2;
  const top = topOf(l);
  return { left, right: left + w, top, bottom: top + 14 };
};
const overlaps = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Each label above its marker (near the left edge, on the side away from today's label); one that would cover an
 *  earlier label, today's, or a level's line goes to the other side. If both sides are taken by a label, its word joins
 *  that label ("Buy · Stop"); if only lines are in the way, it keeps its side. Its circle always stays. */
function layoutLabels(raw: Raw[], keepOut: Box[], startBelow: boolean): Placed[] {
  const out: Placed[] = [];
  for (const r of raw) {
    const start = r.x < EDGE_X;
    const first: Placed = { ...r, start, below: start ? startBelow : false };
    const other: Placed = { ...first, below: !first.below };
    const labelHit = (p: Placed) => out.find((o) => overlaps(boxOf(o), boxOf(p)));
    const bad = (p: Placed) => keepOut.some((k) => overlaps(k, boxOf(p))) || !!labelHit(p);
    if (!bad(first)) out.push(first);
    else if (!bad(other)) out.push(other);
    else {
      const hit = labelHit(first) ?? labelHit(other);
      if (!hit) {
        // only lines in the way, on both sides: under the lowest line close below the dot, so none runs through it
        const near = keepOut.filter((k) => k.left < -1e3 && (k.top + k.bottom) / 2 >= r.y - 3 && (k.top + k.bottom) / 2 <= r.y + 40);
        out.push(near.length ? { ...first, below: true, top: Math.max(...near.map((k) => k.bottom)) + 2 } : first);
      }
      else if (!hit.text.split(" · ").includes(r.text)) hit.text += ` · ${r.text}`;
    }
  }
  return out;
}

/** Where today's label goes: above the line's start, or under it, so that no level's line runs between the label and
 *  its point (across it, the label read as on the line's other side); with lines close on both sides, beside the
 *  point at its own height. */
function todayPlace(x: number, y: number, lineYs: number[], height: number) {
  const between = (a: number, b: number) => lineYs.some((ly) => ly >= a - 3 && ly <= b + 3);
  if (y - 19 >= 0 && !between(y - 19, y)) return { x, top: y - 19 };
  if (y + 19 <= height && !between(y, y + 19)) return { x, top: y + 5 };
  // beside the point, in the gap between the nearest lines when it fits, else as an outlined chip over them
  const up = Math.max(-Infinity, ...lineYs.filter((ly) => ly <= y));
  const down = Math.min(Infinity, ...lineYs.filter((ly) => ly >= y));
  const mid = down - up >= 16 && Number.isFinite(up) && Number.isFinite(down) ? (up + down) / 2 : y;
  return { x: x + 8, top: mid - 7, chip: down - up < 16 };
}

export function ReplayChart({ plan, height = 168 }: { plan: PlanView; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const { resolvedTheme } = useTheme();
  const path = plan.path;
  // each level's name and price, drawn by us at the plot's right end (the chart's own axis chips covered its numbers)
  const [tags, setTags] = useState<{ y: number; text: string; tone: Tone }[]>([]);
  // the markers' labels, drawn by us too: the chart centres a marker's text on it, so a day-1 label lost its first letters
  const [labels, setLabels] = useState<Placed[]>([]);
  // today's price where the replay starts (day 1), so each level reads against it
  const [today, setToday] = useState<{ x: number; top: number; chip?: boolean } | null>(null);
  // each label word's colour ("Buy · Stop": the buy green, the stop red)
  const [tones, setTones] = useState<Record<string, Tone>>({});

  useEffect(() => {
    if (!box.current || !path?.length) return;
    // whole seconds, as the chart keeps them, so the first point is day 1 (not day 0 by a rounding)
    const start = Math.floor(path[0]!.t / 1000) * 1000;
    const day = (t: Time) => `Day ${Math.floor(((t as number) * 1000 - start) / 86_400_000) + 1}`;
    const c = createChart(box.current, {
      height,
      autoSize: true,
      layout: { background: { color: "transparent" }, textColor: css("--neutral2"), fontSize: 11, fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif", attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.12, bottom: 0.1 }, entireTextOnly: true },
      // 30 daily candles in a ~270 px plot. No axis labels (they clip at a narrow card's edge): the row under the chart
      // says Day 1 … Day 30
      timeScale: { borderVisible: false, visible: false, minBarSpacing: 0.05 },
      localization: { priceFormatter: (p: number) => fmtPrice(p), timeFormatter: day },
      crosshair: { vertLine: { color: css("--neutral3"), labelVisible: true, labelBackgroundColor: css("--surface3-solid") || css("--neutral2") }, horzLine: { color: css("--neutral3"), style: LineStyle.Dashed, labelBackgroundColor: css("--surface3-solid") || css("--neutral2") } },
      handleScroll: false,
      handleScale: false,
    });
    const up = css("--success");
    const down = css("--critical");
    const s = c.addSeries(CandlestickSeries, { upColor: up, downColor: down, borderUpColor: up, borderDownColor: down, wickUpColor: up, wickDownColor: down, priceLineVisible: false, lastValueVisible: false });
    // one candle a day of the replay: its first and last hour, and the day's high and low
    const dayOf = (ms: number) => Math.floor((ms - start) / 86_400_000);
    const dayTime = (ms: number) => (start / 1000 + dayOf(ms) * 86_400) as UTCTimestamp;
    const byDay = new Map<number, { time: UTCTimestamp; open: number; high: number; low: number; close: number }>();
    for (const p of path) {
      const d = byDay.get(dayOf(p.t));
      if (d) {
        d.high = Math.max(d.high, p.price);
        d.low = Math.min(d.low, p.price);
        d.close = p.price;
      } else byDay.set(dayOf(p.t), { time: dayTime(p.t), open: p.price, high: p.price, low: p.price, close: p.price });
    }
    const data = [...byDay.values()].sort((a, b) => a.time - b.time);
    s.setData(data);

    // the chart is one chain's pool price: a step on another chain (its pool has its own price) keeps its levels and
    // its replay in its own row
    const here = (st: PlanView["steps"][number]) => st.chainId == null || plan.pathChainId == null || st.chainId === plan.pathChainId;
    // every level stays on the scale, with its own line and name
    const levels = plan.steps.filter(here).flatMap((st) => st.levels);
    s.applyOptions({
      autoscaleInfoProvider: (orig: () => { priceRange: { minValue: number; maxValue: number } | null } | null) => {
        const r = orig();
        if (!r?.priceRange || !levels.length) return r;
        return { ...r, priceRange: { minValue: Math.min(r.priceRange.minValue, ...levels.map((l) => l.price)), maxValue: Math.max(r.priceRange.maxValue, ...levels.map((l) => l.price)) } };
      },
    });
    for (const l of levels) s.createPriceLine({ price: l.price, color: css(TONE[l.tone]), lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: "" });
    const lineYs = () => levels.map((l) => s.priceToCoordinate(l.price) as number | null).filter((v): v is number => v != null);
    const todayAt = () => {
      const x = c.timeScale().timeToCoordinate(data[0]!.time) as number | null;
      const y = s.priceToCoordinate(path[0]!.price) as number | null;
      return x == null || y == null ? null : { ...todayPlace(x, y, lineYs(), height), y };
    };
    const place = () => {
      setToday(todayAt());
      setTags(
        levels
          .map((l) => ({ y: s.priceToCoordinate(l.price) as number | null, text: `${l.title} ${fmtPrice(l.price)}`, tone: l.tone }))
          .filter((t): t is { y: number; text: string; tone: Tone } => t.y != null)
          .sort((a, b) => a.y - b.y)
          // tags closer than one line apart stack downwards
          .reduce<{ y: number; text: string; tone: Tone }[]>((acc, t) => [...acc, { ...t, y: acc.length && t.y - acc[acc.length - 1]!.y < 15 ? acc[acc.length - 1]!.y + 15 : t.y }], []),
      );
    };

    // a marker's moment is a 5-minute candle in the replay: it sits on its day's candle, at the price it acted
    const nearest = (t: number) => data.reduce((best, d) => (Math.abs(d.time - t) < Math.abs(best.time - t) ? d : best), data[0]!);
    const marks = plan.steps
      .filter(here)
      .flatMap((st) => st.check?.markers ?? [])
      .map((m) => ({ time: dayTime(m.t), position: "atPriceMiddle" as const, price: m.price, shape: "circle" as const, color: css(TONE[m.tone]), text: m.label, tone: m.tone, size: 1 }))
      .sort((a, b) => a.time - b.time);
    setTones(Object.fromEntries(marks.map((m) => [m.text, m.tone])));
    // markers close in time share one label (on the first: "Buy · Stop"), so a day-1 buy and its stop, or five daily
    // buys, don't print over each other; every circle stays
    const span = (data[data.length - 1]!.time - data[0]!.time) * LABEL_GAP;
    let lead: (typeof marks)[number] | null = null;
    for (const m of marks) {
      if (lead && m.time - lead.time < span) {
        if (!lead.text.split(" · ").includes(m.text)) lead.text += ` · ${m.text}`;
        m.text = "";
      } else lead = m;
    }
    createSeriesMarkers(s, marks.map((m) => ({ time: m.time, position: m.position, price: m.price, shape: m.shape, color: m.color, size: m.size })));
    const placeLabels = () => {
      // today's price label and every level's line are kept clear
      const t = todayAt();
      const todayBox: Box[] = t ? [{ left: t.x - 2, right: t.x + `Today ${fmtPrice(path[0]!.price)}`.length * 6 + 6, top: t.top, bottom: t.top + 14 }] : [];
      const lineBoxes: Box[] = lineYs().map((ly) => ({ left: -1e4, right: 1e4, top: ly - 2, bottom: ly + 2 }));
      const raw = marks
        .filter((m) => m.text)
        .map((m) => ({ x: c.timeScale().timeToCoordinate(nearest(m.time).time) as number | null, y: s.priceToCoordinate(m.price) as number | null, text: m.text, tone: m.tone }))
        .filter((l): l is Raw => l.x != null && l.y != null);
      setLabels(layoutLabels(raw, [...todayBox, ...lineBoxes], !t || t.top < t.y));
    };
    // every candle in view, with room at the left for a day-1 marker's label and at the right for the tags
    const n = data.length;
    c.timeScale().setVisibleLogicalRange({ from: -Math.max(1, n * 0.06), to: n - 1 + Math.max(1, n * 0.04) });
    const again = () =>
      requestAnimationFrame(() => {
        place();
        placeLabels();
      });
    // the time scale has coordinates only once it has laid out the range: place again when it does
    c.timeScale().subscribeSizeChange(again);
    c.timeScale().subscribeVisibleLogicalRangeChange(again);
    again();
    return () => {
      c.timeScale().unsubscribeSizeChange(again);
      c.timeScale().unsubscribeVisibleLogicalRangeChange(again);
      c.chartElement().style.display = "none";
      requestAnimationFrame(() => c.remove());
    };
  }, [path, plan.steps, plan.pathChainId, height, resolvedTheme]);

  if (!path?.length) return null;
  // isolate: the level chips stack over the chart, never over the plan card's pinned row as the card scrolls under it
  return (
    <div className="relative isolate w-full">
      <div aria-hidden className="pointer-events-none absolute inset-y-0 right-14 left-0" style={DOTTED} />
      <div ref={box} className="relative w-full" style={{ height }} role="img" aria-label="ETH's last 30 days replayed from today's price as daily candles, with the plan's levels and where each would have acted" />
      <div aria-hidden className="flex justify-between pr-14 pl-1 text-[11px] text-neutral2">
        <span>Day 1</span>
        <span>Day 15</span>
        <span>Day 30</span>
      </div>
      {today && (
        <span aria-hidden className={cn("pointer-events-none absolute z-[2] -translate-x-0.5 rounded-sm bg-surface1 px-0.5 text-[11px] leading-[14px] whitespace-nowrap text-neutral2 num", today.chip && "ring-1 ring-surface3")} style={{ left: today.x, top: today.top }}>
          Today {fmtPrice(path[0]!.price)}
        </span>
      )}
      {labels.map((l, i) => (
        <span
          key={`m${i}`}
          aria-hidden
          // placed by layoutLabels: near the left edge it starts at its marker; above or under it, whichever is clear
          className={cn("pointer-events-none absolute z-[2] rounded-sm bg-surface1 px-0.5 text-[11px] leading-[14px] whitespace-nowrap", l.start ? "-translate-x-0.5" : "-translate-x-1/2")}
          style={{ left: l.x, top: topOf(l), color: `var(${TONE[l.tone]})` }}
        >
          {l.text.split(" · ").map((w, j) => (
            <span key={j} style={{ color: `var(${TONE[tones[w] ?? l.tone]})` }}>
              {j > 0 && <span className="text-neutral2"> · </span>}
              {w}
            </span>
          ))}
        </span>
      ))}
      {tags.map((t, i) => (
        <span
          key={i}
          aria-hidden
          className="pointer-events-none absolute right-14 z-[3] -translate-y-1/2 rounded-l-sm border-r-2 bg-surface1 px-1 text-[11px] leading-[14px] whitespace-nowrap num"
          style={{ top: t.y, borderColor: `var(${TONE[t.tone]})`, color: `var(${TONE[t.tone]})` }}
        >
          {t.text}
        </span>
      ))}
    </div>
  );
}
