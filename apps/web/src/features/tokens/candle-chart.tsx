"use client";
// The price as candles, the token page's second price style (the reference's line/candle toggle): one candle per
// bucket the index returns, green when it closed up and rose when it closed down, on the same dotted ground, axis
// and time labels as the line chart. The pointer's candle goes to the page's header.

import { CandlestickSeries, type IChartApi, type ISeriesApi, LineStyle, type MouseEventParams, type UTCTimestamp, createChart } from "lightweight-charts";
import { useTheme } from "next-themes";
import { useEffect, useLayoutEffect, useRef } from "react";
import { DOTTED, tickLabel } from "@/features/position/price-chart";
import { price as fmtPrice } from "@/lib/format";

export type Candle = { t: number; open: number; high: number; low: number; close: number };

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** `headroom`: px at the top kept clear of the candles for a header laid over the chart. */
export function CandleChart<C extends Candle>({ candles, height = 300, onHover, headroom }: { candles: C[]; height?: number; onHover: (c: C | null) => void; headroom?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const hover = useRef(onHover);
  const data = useRef(candles);
  useLayoutEffect(() => {
    hover.current = onHover;
    data.current = candles;
  });
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    if (!box.current) return;
    const c = createChart(box.current, {
      height,
      autoSize: true,
      layout: { background: { color: "transparent" }, textColor: css("--neutral2"), fontSize: 12, fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif", attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: headroom ? Math.min(0.5, headroom / height + 0.04) : 0.15, bottom: 0.12 }, entireTextOnly: true },
      // one empty slot on the right, not four: a candle's slot is wide, and four read as missing candles
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 1, lockVisibleTimeRangeOnResize: true, tickMarkFormatter: tickLabel },
      crosshair: {
        vertLine: { color: css("--neutral3"), width: 1, style: LineStyle.Solid, labelVisible: false },
        horzLine: { color: css("--neutral3"), width: 1, style: LineStyle.Dashed, labelBackgroundColor: css("--surface3-solid") || css("--neutral2") },
      },
      handleScroll: { vertTouchDrag: false },
      localization: { priceFormatter: (p: number) => fmtPrice(p) },
    });
    const up = css("--success");
    const down = css("--critical");
    const s = c.addSeries(CandlestickSeries, {
      upColor: up,
      downColor: down,
      borderUpColor: up,
      borderDownColor: down,
      wickUpColor: up,
      wickDownColor: down,
      priceLineVisible: false,
      lastValueVisible: false,
      priceFormat: { type: "price", precision: 2, minMove: 0.01 },
    });
    chart.current = c;
    series.current = s;
    const moved = (p: MouseEventParams) => {
      const t = p.time != null ? (p.time as number) : null;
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
  }, [height, resolvedTheme, headroom]);

  useEffect(() => {
    const s = series.current;
    if (!s) return;
    s.setData(candles.map((k) => ({ time: k.t as UTCTimestamp, open: k.open, high: k.high, low: k.low, close: k.close })));
    const n = candles.length;
    if (n) chart.current?.timeScale().setVisibleLogicalRange({ from: -Math.max(1, n * 0.02), to: n - 1 + Math.max(1, n * 0.02) });
  }, [candles, resolvedTheme]);

  return (
    <div className="relative w-full">
      <div aria-hidden className="pointer-events-none absolute inset-y-0 right-16 left-0" style={DOTTED} />
      <div ref={box} className="relative w-full" style={{ height }} role="img" aria-label="Price as candles over the period" />
    </div>
  );
}
