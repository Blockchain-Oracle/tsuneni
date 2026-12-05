"use client";
// The price as candles, as an exchange opens its chart: one candle per bucket the index returns (green when it closed
// up, rose when down), volume as faint bars along the bottom, the live price as a dotted line with its tag on the
// axis, each order as a dashed line tagged at its right end, and a position's range as a shaded band. Same dotted
// ground, axis and time labels as the line chart. The pointer's candle goes to the page's header.

import { CandlestickSeries, HistogramSeries, type IChartApi, type ISeriesApi, LineStyle, type MouseEventParams, type UTCTimestamp, createChart } from "lightweight-charts";
import { useTheme } from "next-themes";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type ChartLine, DOTTED, tickLabel } from "@/features/position/price-chart";
import { fade } from "@/lib/chart-color";
import { price as fmtPrice } from "@/lib/format";
import { type Band, type BandBox, bandAt, bandStyle, css, drawLines, saneCandles, wickClamp, withLevels } from "./chart-kit";

export type Candle = { t: number; open: number; high: number; low: number; close: number; volume?: number };

/** share of the plot's height the volume bars may take, at its bottom */
const VOLUME_SHARE = 0.15;

export function CandleChart<C extends Candle>({
  candles: given,
  height = 300,
  onHover,
  headroom,
  lines = [],
  band,
  live = true,
  volume = true,
  label = "Price as candles over the period",
}: {
  candles: C[];
  height?: number;
  onHover?: (c: C | null) => void;
  /** px at the top kept clear of the candles for a header laid over the chart */
  headroom?: number;
  /** orders and rules, each a dashed line tagged with its name and price */
  lines?: ChartLine[];
  /** a position's range, shaded */
  band?: Band | null;
  /** the last candle's close as a dotted live line with its price on the axis */
  live?: boolean;
  /** volume bars along the bottom, when the candles carry volume */
  volume?: boolean;
  label?: string;
}) {
  // a price no market makes (a test pool swapped to its last tick) never reaches the chart
  const candles = useMemo(() => saneCandles(given), [given]);
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const bars = useRef<ISeriesApi<"Histogram"> | null>(null);
  const hover = useRef(onHover);
  const data = useRef(candles);
  const place = useRef<() => void>(() => {});
  // the view is fitted to the candles once per set (a new period, size or chart); a live tick that only moves the last
  // candle keeps where the reader has scrolled or zoomed
  const fitted = useRef("");
  const [shade, setShade] = useState<BandBox | null>(null);
  useLayoutEffect(() => {
    hover.current = onHover;
    data.current = candles;
  });
  const { resolvedTheme } = useTheme();
  const withVolume = volume && candles.some((c) => (c.volume ?? 0) > 0);

  useEffect(() => {
    if (!box.current) return;
    const top = headroom ? Math.min(0.5, headroom / height + 0.04) : 0.12;
    const c = createChart(box.current, {
      height,
      autoSize: true,
      layout: { background: { color: "transparent" }, textColor: css("--neutral2"), fontSize: 12, fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif", attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      // with volume, the candles stop above the bars' strip
      rightPriceScale: { borderVisible: false, scaleMargins: { top, bottom: withVolume ? VOLUME_SHARE + 0.04 : 0.1 }, entireTextOnly: true },
      // one empty slot on the right, not four: a candle's slot is wide, and four read as missing candles
      // a candle slot at most 32 px wide: a quiet week's six candles sit at an exchange's width on the right, not as slabs
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 2, maxBarSpacing: 32, lockVisibleTimeRangeOnResize: true, tickMarkFormatter: tickLabel },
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
      // the live price: a dotted line across the plot from the last candle, its price tagged on the axis
      priceLineVisible: live,
      priceLineStyle: LineStyle.Dotted,
      priceLineWidth: 1,
      lastValueVisible: live,
      priceFormat: { type: "price", precision: 2, minMove: 0.01 },
    });
    if (withVolume) {
      const v = c.addSeries(HistogramSeries, { priceScaleId: "volume", priceFormat: { type: "volume" }, priceLineVisible: false, lastValueVisible: false });
      c.priceScale("volume").applyOptions({ scaleMargins: { top: 1 - VOLUME_SHARE, bottom: 0 }, visible: false });
      bars.current = v;
    }
    chart.current = c;
    series.current = s;
    fitted.current = "";
    const moved = (p: MouseEventParams) => {
      const t = p.time != null ? (p.time as number) : null;
      hover.current?.(t == null ? null : (data.current.find((x) => x.t === t) ?? null));
    };
    c.subscribeCrosshairMove(moved);
    const again = () => requestAnimationFrame(() => place.current());
    c.timeScale().subscribeVisibleLogicalRangeChange(again);
    c.timeScale().subscribeSizeChange(again);
    return () => {
      c.unsubscribeCrosshairMove(moved);
      c.timeScale().unsubscribeVisibleLogicalRangeChange(again);
      c.timeScale().unsubscribeSizeChange(again);
      chart.current = null;
      series.current = null;
      bars.current = null;
      c.chartElement().style.display = "none";
      requestAnimationFrame(() => c.remove());
    };
  }, [height, resolvedTheme, headroom, live, withVolume]);

  useEffect(() => {
    const s = series.current;
    if (!s) return;
    s.setData(candles.map((k) => ({ time: k.t as UTCTimestamp, open: k.open, high: k.high, low: k.low, close: k.close })));
    if (bars.current) {
      const up = fade(css("--success"), 0.22);
      const down = fade(css("--critical"), 0.22);
      bars.current.setData(candles.map((k) => ({ time: k.t as UTCTimestamp, value: k.volume ?? 0, color: k.close >= k.open ? up : down })));
    }
    s.applyOptions({ autoscaleInfoProvider: withLevels([...lines.map((l) => l.price), ...(band ? [band.low, band.high] : [])], wickClamp(candles)) });
    const undo = drawLines(s, lines);
    place.current = () => setShade(bandAt(series.current, band, height));
    requestAnimationFrame(() => place.current());
    const n = candles.length;
    const shape = `${chart.current ? "c" : ""}${n}:${candles[0]?.t ?? 0}:${candles[1]?.t ?? 0}`;
    if (n && fitted.current !== shape) {
      fitted.current = shape;
      chart.current?.timeScale().setVisibleLogicalRange({ from: -Math.max(1, n * 0.02), to: n - 1 + Math.max(2, n * 0.04) });
    }
    return () => {
      if (series.current === s) undo();
    };
  }, [candles, lines, band, height, resolvedTheme, withVolume]);

  return (
    <div className="relative w-full">
      <div aria-hidden className="pointer-events-none absolute inset-y-0 right-16 left-0" style={DOTTED} />
      {shade && <div aria-hidden className="pointer-events-none absolute right-16 left-0" style={bandStyle(shade)} />}
      <div ref={box} className="relative w-full" style={{ height }} role="img" aria-label={label} />
    </div>
  );
}
