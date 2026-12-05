"use client";
// The pool page's charts besides Price (which is `PriceChart`): Volume as bars over the period, Liquidity as bars along
// the price split at today's price (the quote token's colour below it, the base token's above), and Depth as the two
// cumulative curves with an order book beside them. All of them sit on the dotted ground the reference draws, and
// report the point under the pointer so the page's header can show it. Live rules are drawn on Liquidity as lines.

import { createChart, HistogramSeries, type IChartApi, type ISeriesApi, type MouseEventParams, type UTCTimestamp } from "lightweight-charts";
import { ScanIcon, ZoomInIcon, ZoomOutIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { fade } from "@/lib/chart-color";
import { DOTTED, tickLabel } from "@/features/position/price-chart";
import { amount as fmtAmount, price as fmtPrice } from "@/lib/format";
import { type PriceFrame, priceAt } from "@/lib/price";
import { cn } from "@/lib/utils";
import { money } from "@/features/explore/money";
import { activeLiquidity, type Depth, type DepthLevel } from "./depth";
import type { SeriesPoint } from "./pool-series";

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** A token's own brand colour (the reference colours liquidity by its tokens' logos); the brand colour otherwise. */
export function tokenColor(symbol: string): string {
  const s = symbol.toUpperCase();
  if (s === "ETH" || s === "WETH") return "#627eea";
  if (s === "USDC") return "#2775ca";
  return "var(--accent1)";
}

/** The token's colour deep enough for a white label on it (4.5:1 at 16 px): ETH's #627eea reads 3.7:1, so its fill is
 *  #4c66d6 (5:1); USDC's own blue already passes (4.7:1). */
export function tokenFill(symbol: string): string {
  const s = symbol.toUpperCase();
  if (s === "ETH" || s === "WETH") return "#4c66d6";
  return tokenColor(symbol);
}

/** "4 Dec, 13:00": the moment under the pointer, in the app's one date form ("4 Dec", a 24-hour clock). */
export function hoverTime(sec: number) {
  const d = new Date(sec * 1000);
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}`;
}


/** Volume over the period: one bar per bucket in the brand colour, the hovered one full and the rest dimmed. */
/** `headroom`: px at the top kept clear of the bars for a header laid over the chart. */
export function VolumeChart<P extends Pick<SeriesPoint, "t" | "volume">>({ points, height = 300, onHover, color, headroom }: { points: P[]; height?: number; onHover: (p: P | null) => void; color?: string; headroom?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Histogram"> | null>(null);
  const hover = useRef(onHover);
  const data = useRef(points);
  // the latest callback and points, for the chart's own handlers (set before any effect below runs)
  useLayoutEffect(() => {
    hover.current = onHover;
    data.current = points;
  });
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    if (!box.current) return;
    const c = createChart(box.current, {
      height,
      autoSize: true,
      layout: { background: { color: "transparent" }, textColor: css("--neutral2"), fontSize: 12, fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif", attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: headroom ? Math.min(0.5, headroom / height + 0.04) : 0.18, bottom: 0 }, entireTextOnly: true },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, fixLeftEdge: true, fixRightEdge: true, tickMarkFormatter: tickLabel },
      crosshair: { vertLine: { visible: false, labelVisible: false }, horzLine: { visible: false, labelVisible: false } },
      handleScroll: false,
      handleScale: false,
      localization: { priceFormatter: (v: number) => money(v) },
    });
    const tint = () => (color?.startsWith("var(") ? css(color.slice(4, -1)) : (color ?? css("--accent1")));
    const s = c.addSeries(HistogramSeries, { color: tint(), priceLineVisible: false, lastValueVisible: false, base: 0 });
    chart.current = c;
    series.current = s;
    const paint = (hot: number | null) => {
      const accent = tint();
      s.setData(
        data.current.map((p) => ({
          time: p.t as UTCTimestamp,
          value: p.volume,
          color: hot == null || hot === p.t ? accent : fade(accent, 0.55),
        })),
      );
    };
    let hot: number | null = null;
    const moved = (p: MouseEventParams) => {
      const t = p.time != null ? (p.time as number) : null;
      if (t === hot) return;
      hot = t;
      paint(hot);
      hover.current(t == null ? null : (data.current.find((x) => x.t === t) ?? null));
    };
    c.subscribeCrosshairMove(moved);
    return () => {
      c.unsubscribeCrosshairMove(moved);
      chart.current = null;
      series.current = null;
      c.chartElement().style.display = "none";
      requestAnimationFrame(() => c.remove());
    };
  }, [height, resolvedTheme, color, headroom]);

  useEffect(() => {
    const s = series.current;
    if (!s) return;
    const accent = color?.startsWith("var(") ? css(color.slice(4, -1)) : (color ?? css("--accent1"));
    s.setData(points.map((p) => ({ time: p.t as UTCTimestamp, value: p.volume, color: accent })));
    chart.current?.timeScale().fitContent();
  }, [points, resolvedTheme, color]);

  return (
    <div className="relative w-full">
      <div aria-hidden className="pointer-events-none absolute inset-y-0 right-16 left-0" style={DOTTED} />
      <div ref={box} className="relative w-full" style={{ height }} role="img" aria-label="Volume over the period" />
    </div>
  );
}

/** Zoom out · reset · zoom in, joined in one pill under a chart. */
export function ZoomControls({ onOut, onReset, onIn, canOut = true, canIn = true }: { onOut: () => void; onReset: () => void; onIn: () => void; canOut?: boolean; canIn?: boolean }) {
  const btn = "flex size-8 items-center justify-center text-neutral1 outline-none hover:bg-surface1-hovered disabled:text-neutral3 disabled:hover:bg-transparent focus-visible:bg-surface1-hovered";
  return (
    <div className="flex w-fit items-center divide-x divide-surface3 overflow-hidden rounded-full border border-surface3">
      <button type="button" className={btn} onClick={onOut} disabled={!canOut} aria-label="Zoom out">
        <ZoomOutIcon className="size-4" />
      </button>
      <button type="button" className={btn} onClick={onReset} aria-label="Reset zoom">
        <ScanIcon className="size-4" />
      </button>
      <button type="button" className={btn} onClick={onIn} disabled={!canIn} aria-label="Zoom in">
        <ZoomInIcon className="size-4" />
      </button>
    </div>
  );
}

type Range = { lower: number; upper: number; liquidity: string };
const sqrtAt = (tick: number) => Math.pow(1.0001, tick / 2);

export type LiquidityBar = {
  lo: number;
  hi: number;
  /** displayed prices at the bar's edges, low to high */
  pLo: number;
  pHi: number;
  liquidity: number;
  /** what the bar holds, in the base and the quote token */
  base: number;
  quote: number;
  active: boolean;
  /** below today's price (the quote token's side) */
  below: boolean;
};

const BARS = 36;

/** Bars of `width` ticks around the price, `half` ticks each side; each holds the average liquidity across it. */
function barsOf(ranges: Range[], frame: PriceFrame, tick: number, sqrtNow: number, spacing: number, half: number): LiquidityBar[] {
  const { at } = activeLiquidity(ranges);
  const width = Math.max(spacing, Math.ceil((2 * half) / BARS / spacing) * spacing);
  const first = Math.floor((tick - half) / width) * width;
  const out: LiquidityBar[] = [];
  for (let lo = first; lo < tick + half; lo += width) {
    const hi = lo + width;
    let sum = 0;
    let n = 0;
    let a0 = 0;
    let a1 = 0;
    for (let t = lo; t < hi; t += spacing) {
      const L = at(t);
      sum += L;
      n++;
      const top = t + spacing;
      // token0 sits above the price, token1 below it; the step holding the price splits at it
      if (t >= tick) a0 += L * (1 / sqrtAt(t) - 1 / sqrtAt(top));
      else if (top <= tick) a1 += L * (sqrtAt(top) - sqrtAt(t));
      else {
        a0 += L * (1 / sqrtNow - 1 / sqrtAt(top));
        a1 += L * (sqrtNow - sqrtAt(t));
      }
    }
    const x0 = a0 / 10 ** frame.dec0;
    const x1 = a1 / 10 ** frame.dec1;
    const [base, quote] = frame.inverted ? [x1, x0] : [x0, x1];
    const p1 = priceAt(frame, lo);
    const p2 = priceAt(frame, hi);
    const active = tick >= lo && tick < hi;
    out.push({ lo, hi, pLo: Math.min(p1, p2), pHi: Math.max(p1, p2), liquidity: n ? sum / n : 0, base, quote, active, below: !active && (frame.inverted ? lo >= tick : hi <= tick) });
  }
  // left to right in displayed price: an inverted frame runs the ticks backwards
  return out.sort((a, b) => a.pLo - b.pLo);
}

/** How far each side of the price the liquidity worth seeing reaches: to the farthest edge of a range in play, kept
 *  between 20 spacings and ±60 % of the price. */
export function liquidityHalf(ranges: Range[], tick: number, spacing: number) {
  const { edges } = activeLiquidity(ranges);
  const far = edges.length ? Math.max(...edges.map((e) => Math.abs(e - tick))) : 0;
  return Math.min(Math.max(far * 1.1, 20 * spacing), 9_400);
}

export function LiquidityChart({
  ranges,
  frame,
  tick,
  sqrtPriceX96,
  spacing,
  half,
  rules,
  height = 300,
  onHover,
}: {
  ranges: Range[];
  frame: PriceFrame;
  tick: number;
  sqrtPriceX96: string;
  spacing: number;
  half: number;
  /** live rules' trigger prices, drawn as lines */
  rules: { price: number; mine: boolean }[];
  height?: number;
  onHover: (b: LiquidityBar | null) => void;
}) {
  // the pool's √price over 2^96 is √(token1 per token0) in raw units: the scale the tick formulas use
  const bars = useMemo(() => barsOf(ranges, frame, tick, Number(sqrtPriceX96) / 2 ** 96 || sqrtAt(tick), spacing, half), [ranges, frame, tick, sqrtPriceX96, spacing, half]);
  const [hot, setHot] = useState<number | null>(null);
  const max = Math.max(...bars.map((b) => b.liquidity), 1);
  const lo = bars[0]?.pLo ?? 0;
  const hi = bars.at(-1)?.pHi ?? 1;
  const x = (p: number) => ((p - lo) / (hi - lo)) * 100;
  const baseC = tokenColor(frame.base.symbol);
  const quoteC = tokenColor(frame.quote.symbol);
  const empty = bars.every((b) => b.liquidity === 0);
  return (
    <div className="relative w-full" style={{ height }} onMouseLeave={() => (setHot(null), onHover(null))}>
      <div aria-hidden className="pointer-events-none absolute inset-0" style={DOTTED} />
      <div className="absolute inset-x-0 top-[104px] bottom-0 flex items-end gap-[2px]" role="img" aria-label={`Liquidity by price, ${fmtPrice(lo)} to ${fmtPrice(hi)} ${frame.quote.symbol}`}>
        {bars.map((b, i) => {
          const on = hot === i || (hot == null && b.active);
          return (
            <div
              key={b.lo}
              className="relative h-full flex-1"
              onMouseEnter={() => {
                setHot(i);
                onHover(b);
              }}
            >
              <div
                className="absolute inset-x-0 bottom-0 rounded-t-[2px] transition-opacity duration-100"
                style={{
                  height: `${b.liquidity ? Math.max(3 / (height - 104), b.liquidity / max) * 100 : 0}%`,
                  background: b.active ? `linear-gradient(to right, ${quoteC}, ${baseC})` : b.below ? quoteC : baseC,
                  opacity: (on ? 1 : 0.7) * (b.liquidity ? 1 : 0.3),
                }}
              />
            </div>
          );
        })}
        {rules.map((r, i) =>
          r.price > lo && r.price < hi ? (
            <span
              key={i}
              aria-hidden
              className={cn("pointer-events-none absolute inset-y-0 border-l border-dashed", r.mine ? "border-accent1" : "border-neutral3")}
              style={{ left: `${x(r.price)}%` }}
            />
          ) : null,
        )}
      </div>
      {empty && <p className="absolute inset-x-0 top-1/2 text-center text-sm text-neutral2">No liquidity in this view. Zoom out to see more.</p>}
    </div>
  );
}

/** Depth: what a buyer can take above today's price (asks, on the right in the critical colour) and a seller below it
 *  (bids, on the left in the success colour), each summed outward, in the base token. */
export function DepthChart({ depth, frame, height = 300, onHover }: { depth: Depth; frame: PriceFrame; height?: number; onHover: (l: (DepthLevel & { side: "ask" | "bid" }) | null) => void }) {
  const W = 680;
  const H = height - 28;
  const bids = depth.bids.filter((l) => l.price > 0);
  const asks = depth.asks.filter((l) => l.price > 0);
  const lo = bids.at(-1)?.price ?? depth.mid * 0.8;
  const hi = asks.at(-1)?.price ?? depth.mid * 1.2;
  const top = Math.max(bids.at(-1)?.cumulative ?? 0, asks.at(-1)?.cumulative ?? 0, 1e-18) * 1.08;
  const x = (p: number) => ((p - lo) / (hi - lo)) * W;
  const y = (c: number) => H - (c / top) * (H - 8);
  const [hot, setHot] = useState<{ side: "ask" | "bid"; i: number } | null>(null);
  // a step at each level: the curve holds the running amount until the next level's price
  const path = (levels: DepthLevel[]) => {
    let d = `M ${x(depth.mid)} ${y(0)}`;
    let prev = 0;
    for (const l of levels) {
      d += ` L ${x(l.price)} ${y(prev)} L ${x(l.price)} ${y(l.cumulative)}`;
      prev = l.cumulative;
    }
    return d;
  };
  const area = (levels: DepthLevel[]) => (levels.length ? `${path(levels)} L ${x(levels.at(-1)!.price)} ${y(0)} Z` : "");
  const ticks = [lo, (lo + depth.mid) / 2, depth.mid, (depth.mid + hi) / 2, hi];
  const pick = (ev: React.MouseEvent<SVGSVGElement>) => {
    const r = ev.currentTarget.getBoundingClientRect();
    const p = lo + ((ev.clientX - r.left) / r.width) * (hi - lo);
    const side = p >= depth.mid ? "ask" : "bid";
    const levels = side === "ask" ? asks : bids;
    // the first level past the pointer, outward from the price
    const i = levels.findIndex((l) => (side === "ask" ? l.price >= p : l.price <= p));
    const at = i < 0 ? levels.length - 1 : i;
    if (at < 0) return;
    setHot({ side, i: at });
    onHover({ ...levels[at]!, side });
  };
  const hotLevel = hot ? (hot.side === "ask" ? asks : bids)[hot.i] : null;
  if (!bids.length && !asks.length)
    return (
      <div className="relative flex w-full items-center justify-center text-sm text-neutral2" style={{ height }}>
        <div aria-hidden className="pointer-events-none absolute inset-0" style={DOTTED} />
        No liquidity near today&apos;s price to draw.
      </div>
    );
  return (
    <div className="relative w-full" style={{ height }}>
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0" style={{ ...DOTTED, height: H }} />
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="relative block w-full overflow-visible"
        style={{ height: H }}
        onMouseMove={pick}
        onMouseLeave={() => (setHot(null), onHover(null))}
        role="img"
        aria-label={`Depth of the ${frame.base.symbol}/${frame.quote.symbol} pool around ${fmtPrice(depth.mid)} ${frame.quote.symbol}`}
      >
        <defs>
          <linearGradient id="depth-ask" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--critical)" stopOpacity="0.35" />
            <stop offset="1" stopColor="var(--critical)" stopOpacity="0.02" />
          </linearGradient>
          <linearGradient id="depth-bid" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--success)" stopOpacity="0.35" />
            <stop offset="1" stopColor="var(--success)" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <path d={area(bids)} fill="url(#depth-bid)" />
        <path d={area(asks)} fill="url(#depth-ask)" />
        <path d={path(bids)} fill="none" stroke="var(--success)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        <path d={path(asks)} fill="none" stroke="var(--critical)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        <line x1={x(depth.mid)} x2={x(depth.mid)} y1={0} y2={H} stroke="var(--neutral3)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        {hotLevel && <line x1={x(hotLevel.price)} x2={x(hotLevel.price)} y1={0} y2={H} stroke="var(--neutral2)" strokeDasharray="3 3" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
      </svg>
      <div className="relative mt-2 h-5 text-xs text-neutral2 num">
        {ticks.map((t, i) => (
          <span key={i} className={cn("absolute -translate-x-1/2 whitespace-nowrap", i === 2 && "font-medium text-neutral1", i === 0 && "translate-x-0", i === 4 && "-translate-x-full")} style={{ left: `${(x(t) / W) * 100}%` }}>
            {fmtPrice(t)}
          </span>
        ))}
      </div>
    </div>
  );
}

/** An order-book figure at `dp` places; a level that holds less than its last place reads "<0.001", never a bare 0. */
const tiny = (x: number, dp: number) => (x > 0 && x < 10 ** -dp ? `<${(10 ** -dp).toFixed(dp)}` : fmtAmount(x, dp));
/** A column's decimals: enough for its smallest figure to keep 3 significant digits, fewer as its largest grows, so the
 *  column lines up and stays inside its width. */
export function colDp(xs: number[]) {
  const pos = xs.filter((x) => x > 0);
  if (!pos.length) return 2;
  const fromMin = 2 - Math.floor(Math.log10(Math.min(...pos)));
  const cap = 8 - (Math.floor(Math.log10(Math.max(...pos))) + 1);
  return Math.max(0, Math.min(fromMin, cap, 8));
}
/** A price column's decimals: as many as its most precise price shows, so "4,447" and "4,429.2" line up as "4,447.0". */
export const priceDp = (xs: number[]) => Math.max(0, ...xs.map((x) => (fmtPrice(x).split(".")[1] ?? "").replace(/[^0-9]/g, "").length));
export const fixed = (x: number, dp: number) => x.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });

/** The order book the depth makes: six asks above the spread (nearest at the bottom), six bids under it, each row's
 *  share of the deepest drawn behind it. */
/** A panel row: text-sm (20 px) plus 4 px above and below. */
const ROW = 28;

/** `levels` per side; `bare` drops the frame when a panel already draws one (the pool page's book). */
export function OrderBook({ depth, frame, fee, levels = 6, bare = false }: { depth: Depth; frame: PriceFrame; fee: string; levels?: number; bare?: boolean }) {
  // levels with nothing at them aren't orders: a side with none says so
  const asks = depth.asks.filter((l) => l.price > 0 && l.amount > 0).slice(0, levels);
  const bids = depth.bids.filter((l) => l.price > 0 && l.amount > 0).slice(0, levels);
  const pad = bare ? "px-3" : "px-2";
  const size = bare ? "text-sm py-1" : "text-xs py-[3px]";
  // in the panel an empty side, or the room past the last level, says where the liquidity ends instead of sitting blank
  const edge = bare ? "flex flex-1 items-center justify-center text-xs" : size;
  const none = (side: string) => <p className={cn(pad, edge, "text-neutral3")}>No {side} in this range</p>;
  const deepest = Math.max(...asks.map((l) => l.amount), ...bids.map((l) => l.amount), 1e-18);
  // one count of decimals a column, as an exchange's book keeps them, so the figures line up
  const both = [...asks, ...bids];
  const dpAmount = colDp(both.map((l) => l.amount));
  const dpPrice = priceDp(both.map((l) => l.price));
  const dpTotal = colDp(both.map((l) => l.total));
  const row = (l: DepthLevel, side: "ask" | "bid", i: number, n: number) => (
    <div
      key={`${side}${i}`}
      className={cn("relative grid grid-cols-[1fr_auto_auto] gap-4 num", pad, size, side === "ask" ? "text-critical" : "text-success")}
      style={{ opacity: (side === "ask" ? i === 0 : i === n - 1) && n === levels ? 0.45 : 1 }}
    >
      <span
        aria-hidden
        className={cn("absolute inset-y-0 right-0 opacity-60", side === "ask" ? "bg-critical-secondary" : "bg-success-secondary")}
        style={{ width: `${(l.amount / deepest) * 100}%` }}
      />
      <span className="relative">{bare ? fixed(l.price, dpPrice) : fmtPrice(l.price)}</span>
      <span className="relative w-24 text-right text-neutral1">{bare ? fixed(l.amount, dpAmount) : tiny(l.amount, 3)}</span>
      <span className="relative w-24 text-right text-neutral1">{bare ? fixed(l.total, dpTotal) : tiny(l.total, 6)}</span>
    </div>
  );
  const end = (where: "above" | "below", l: DepthLevel) => (
    <p className={cn(pad, "flex flex-1 items-center justify-center text-xs text-neutral3")}>
      No liquidity {where} <span className="num ml-1">{fmtPrice(l.price)}</span>
    </p>
  );
  return (
    <div className={cn("flex flex-col overflow-hidden py-2", !bare && "rounded-2xl border border-surface3")} aria-label="Order book">
      <div className={cn("grid grid-cols-[1fr_auto_auto] gap-4 pb-1 text-xs text-neutral2", pad)}>
        <span>Price ({frame.quote.symbol})</span>
        <span className="w-24 text-right">Amount ({frame.base.symbol})</span>
        <span className="w-24 text-right">Total ({frame.quote.symbol})</span>
      </div>
      <div className="flex flex-col justify-end" style={bare ? { minHeight: levels * ROW } : undefined}>
        {asks.length ? (
          <>
            {bare && asks.length < levels && end("above", asks[asks.length - 1]!)}
            {[...asks].reverse().map((l, i, all) => row(l, "ask", i, all.length))}
          </>
        ) : (
          none("sellers")
        )}
      </div>
      <div className={cn("my-1 flex flex-wrap items-center gap-x-3 gap-y-1 border-y border-surface3 py-1.5 text-xs text-neutral2", pad)}>
        {bare && depth.mid > 0 && (
          <span className="num text-xl leading-7 text-neutral1">{fmtPrice(depth.mid)}</span>
        )}
        <span>
          Spread <span className="num text-neutral1">{depth.spread != null ? `${(depth.spread * 100).toFixed(2)}%` : "—"}</span> · Fee <span className="num text-neutral1">{fee}</span>
        </span>
      </div>
      <div className="flex flex-col" style={bare ? { minHeight: levels * ROW } : undefined}>
        {bids.length ? (
          <>
            {bids.map((l, i, all) => row(l, "bid", i, all.length))}
            {bare && bids.length < levels && end("below", bids[bids.length - 1]!)}
          </>
        ) : (
          none("buyers")
        )}
      </div>
    </div>
  );
}
