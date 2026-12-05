"use client";
// The pool page's chart, as the reference lays it out: the Price · Volume · Liquidity · Depth text tabs (Volume first
// on arrival, kept in `?chart=`), the chart 356 px tall with its figure written over its top-left corner, and under
// it the period pill (Price and Volume) or the zoom pill (Liquidity and Depth). What the pointer is on replaces the
// figure. Price opens as candles (an exchange's chart: volume along the bottom, the live price dotted with its tag on
// the axis), with Candles | Line and the candle size beside the period. Ours on top: live rules are drawn on Price
// and Liquidity, each of yours tagged with its name, size and price, and a key under the chart counts them.

import { ChartNoAxesColumnIcon, InfoIcon } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { TestPrice } from "@/features/ticket/test-price";
import { stable } from "@/features/explore/money";
import { useNow } from "@/hooks/use-now";
import { type ChartLine, DOTTED, PriceChart } from "@/features/position/price-chart";
import { CandleChart } from "@/features/charts/candle-chart";
import { saneCandles } from "@/features/charts/chart-kit";
import { ChartStyleToggle, Pick, useChartStyle } from "@/features/charts/chart-controls";
import { amount as fmtAmount, price as fmtPrice } from "@/lib/format";
import type { PoolData } from "@/lib/indexer";
import { type PriceFrame, priceAt } from "@/lib/price";
import { cn } from "@/lib/utils";
import type { ChainConfig, Pool } from "@/modes/testnet";
import { depthOf, type DepthLevel } from "./depth";
import { DepthChart, hoverTime, type LiquidityBar, LiquidityChart, liquidityHalf, tokenColor, VolumeChart, ZoomControls } from "./pool-charts";
import { busyPeriod, type CandlePoint, candlesOf, intervalLabel, intervalsFor, type Period, PERIOD_WORDS, PERIODS, periodSpan, pointsOf, type SeriesPoint, usePoolSeries } from "./pool-series";

export type ChartTab = "price" | "volume" | "liquidity" | "depth";
export const CHART_TABS: { key: ChartTab; label: string }[] = [
  { key: "price", label: "Price" },
  { key: "volume", label: "Volume" },
  { key: "liquidity", label: "Liquidity" },
  { key: "depth", label: "Depth" },
];
export const HEIGHT = 356;
/** A period with no swap in it, in words, and the way out. */
const quiet = (period: Period) => (period === "all" ? "None in this pool yet." : `None in this pool in the ${PERIOD_WORDS[period].toLowerCase()}. Pick a longer period.`);

/** How old this chain's index may be before a period's chart says its data may be outdated (the reference's limits). */
const STALE_S: Record<Period, number> = { "1h": 15 * 60, "1d": 4 * 3600, "1w": 86_400, "1m": 4 * 86_400, "1y": 30 * 86_400, all: 30 * 86_400 };
const DEPTH_LEVELS = 40;

export { stable };

/** A move with its arrow coloured and its size in neutral2, as the reference's chart and stats headers write it. */
export function Delta({ value, amount, className }: { value: number | null; /** the move's size, written before the percentage ("12.30 (0.28%)") */ amount?: string; className?: string }) {
  if (value == null || !Number.isFinite(value)) return null;
  const flat = Math.abs(value) < 0.005;
  return (
    <span className={cn("inline-flex items-center gap-1 text-base text-neutral2 num", className)}>
      {/* no direction to show at zero: no arrow */}
      {!flat && (
        <svg viewBox="0 0 10 10" className={cn("size-3", value > 0 ? "text-success" : "rotate-180 text-critical")} aria-hidden>
          <path d="M5 1.5 9 8.5H1z" fill="currentColor" />
        </svg>
      )}
      {amount ? `${amount} (${Math.abs(value).toFixed(2)}%)` : `${Math.abs(value).toFixed(2)}%`}<span className="sr-only">{flat ? " unchanged" : value > 0 ? " up" : " down"}</span>
    </span>
  );
}

/** Missing or broken data, as the reference's centred card says it. */
export function ChartError({ title = "Missing chart data", line }: { title?: string; line: string }) {
  return (
    <div className="relative flex items-center justify-center" style={{ height: HEIGHT }}>
      <div className="flex max-w-80 items-start gap-3 rounded-[20px] border border-surface3 bg-surface1 p-3 pr-5">
        <ChartNoAxesColumnIcon className="mt-0.5 size-5 shrink-0 text-neutral2" aria-hidden />
        <div className="flex flex-col gap-0.5">
          <p className="text-base">{title}</p>
          <p className="text-sm text-neutral2">{line}</p>
        </div>
      </div>
    </div>
  );
}

/** A level on the price chart: a live rule (yours in the brand colour), or `draft`, the one being typed in a ticket. */
/** one level drawn on the chart; `rule` names the rule it belongs to, so a rule with two levels counts once */
export type RuleMark = { price: number; mine: boolean; title: string; rule?: string; draft?: boolean; /** what it sells or spends ("0.25 ETH"), on its tag */ size?: string };

export function PoolChartSection({
  chain,
  pool,
  frame,
  shown,
  detail,
  live,
  tab,
  onTab,
  marks,
  indexedAt,
  onRules,
  testMark = true,
}: {
  chain: ChainConfig;
  pool: Pool;
  /** the value frame (figures in the stable token) and the frame the page reads prices in (flipped or not) */
  frame: PriceFrame;
  shown: PriceFrame;
  detail: PoolData | undefined;
  live: { tick: number; sqrtPriceX96: bigint } | undefined;
  tab: ChartTab;
  onTab: (t: ChartTab) => void;
  marks: RuleMark[];
  /** this chain's last indexed block time (unix s), for the outdated warning */
  indexedAt: number | null;
  onRules: () => void;
  /** mark a Testnet price as the test pool's own (off where the page's header already does: Trade) */
  testMark?: boolean;
}) {
  const clock = useNow();
  const [style, setStyle] = useChartStyle();
  const candles = style === "candles";
  const [chosen, setPeriod] = useState<Period | null>(null);
  // until a period is picked, the shortest one the pool traded in: a quiet Testnet pool opens on its last candles,
  // never on a flat day; the price line has no 1H (too few swaps to draw): it falls back to a day
  const picked = chosen ?? busyPeriod([detail?.pool.windows]);
  const period: Period = tab === "price" && picked === "1h" && !candles ? "1d" : picked;
  const historySince = detail?.pool.historySince ? Number(detail.pool.historySince) : null;
  // the candle size: the period's own until one is picked (kept while it still fits the period)
  const [interval, setInterval] = useState<number | null>(null);
  const nowS = clock > 0 ? Math.floor(clock / 1000) : 0;
  const intervals = nowS ? intervalsFor(nowS - periodSpan(period, nowS, historySince).since) : [];
  const pickedInterval = interval && intervals.some((i) => i.s === interval) ? interval : null;
  const priceQ = usePoolSeries(chain, pool, period, "price", historySince, tab === "price" && !candles && !!detail);
  const candleQ = usePoolSeries(chain, pool, period, "candle", historySince, tab === "price" && candles && !!detail, pickedInterval);
  const volumeQ = usePoolSeries(chain, pool, period, "volume", historySince, tab === "volume" && !!detail);
  const tick = live?.tick ?? detail?.pool.tick;
  const sqrt = live ? live.sqrtPriceX96.toString() : detail?.pool.sqrtPriceX96;
  const today = tick != null ? priceAt(frame, tick) : null;
  const now = tick != null ? priceAt(shown, tick) : null;
  const dayAgo = detail?.pool.dayAgo ? priceAt(shown, detail.pool.dayAgo.tick) : null;
  const spacing = pool.key.tickSpacing;

  const [priceHover, setPriceHover] = useState<{ time: number; price: number; candle?: CandlePoint } | null>(null);
  const [volHover, setVolHover] = useState<SeriesPoint | null>(null);
  const [barHover, setBarHover] = useState<LiquidityBar | null>(null);
  const [levelHover, setLevelHover] = useState<(DepthLevel & { side: "ask" | "bid" }) | null>(null);
  const [half, setHalf] = useState<number | null>(null);
  const [levels, setLevels] = useState(DEPTH_LEVELS);

  const pricePoints = useMemo(() => (priceQ.data ? priceQ.data.buckets.map((b) => ({ time: b.t, price: priceAt(shown, b.c) })) : []), [priceQ.data, shown]);
  const candlePoints = useMemo(() => (candleQ.data ? candlesOf(candleQ.data.buckets, shown, now, { frame, today }) : []), [candleQ.data, shown, now, frame, today]);
  // candles the chart leaves out as no market's price (saneCandles), said in the caption rather than dropped silently
  const dropped = useMemo(() => candlePoints.length - saneCandles(candlePoints).length, [candlePoints]);
  const volumePoints = useMemo(() => (volumeQ.data && today != null ? pointsOf(volumeQ.data.buckets, frame, today) : []), [volumeQ.data, frame, today]);
  const defaultHalf = useMemo(() => (detail && tick != null ? liquidityHalf(detail.ranges, tick, spacing) : 0), [detail, tick, spacing]);
  const depth = useMemo(() => (detail && tick != null && sqrt ? depthOf(detail.ranges, shown, tick, sqrt, spacing, levels) : null), [detail, shown, tick, sqrt, spacing, levels]);

  // only the rules near what's drawn: a trigger far off would squash the price into a line. A level being typed is
  // drawn while it's within a quarter of the drawn prices, so a take profit a few % up still shows on a flat day.
  const drawn = useMemo(() => {
    const ps = candles ? candlePoints.flatMap((c) => [c.high, c.low]) : pricePoints.map((p) => p.price);
    if (!ps.length) return [];
    const lo = Math.min(...ps);
    const hi = Math.max(...ps);
    const pad = (hi - lo || hi * 0.02) * 0.6;
    return marks.filter((m) => (m.draft ? m.price >= lo * 0.75 && m.price <= hi * 1.25 : m.price >= lo - pad && m.price <= hi + pad));
  }, [marks, pricePoints, candlePoints, candles]);
  const lines: ChartLine[] = useMemo(
    () => drawn.map((m) => ({ price: m.price, tone: m.draft ? "wait" : m.mine ? "signal" : "muted", title: m.size ? `${m.title} · ${m.size}` : m.title, dashed: !m.draft })),
    [drawn],
  );

  const series = tab === "price" ? (candles ? candleQ : priceQ) : tab === "volume" ? volumeQ : null;
  const clamped = series?.data?.clamped ?? false;
  const since = series?.data?.since;
  const stale = indexedAt != null && clock > 0 && clock / 1000 - indexedAt > STALE_S[period];
  const symbols = `${shown.base.symbol} = `;

  // the figure written over the chart
  let figure: ReactNode = null;
  let caption: ReactNode = null;
  const periodNote = clamped && since ? (
    <span className="inline-flex items-center gap-1">
      Since {new Date(since * 1000).toLocaleDateString("en-GB", { month: "short", day: "numeric" })}
      <Tooltip>
        <TooltipTrigger aria-label="Why it starts there" className="text-neutral3 hover:text-neutral2">
          <InfoIcon className="size-3.5" />
        </TooltipTrigger>
        <TooltipContent className="max-w-64">Our index of this pool starts here, so there&apos;s nothing earlier to draw for {PERIOD_WORDS[period].toLowerCase()}.</TooltipContent>
      </Tooltip>
    </span>
  ) : null;
  if (tab === "price" || tab === "depth") {
    const at = tab === "price" ? (priceHover?.price ?? now) : (levelHover?.price ?? now);
    // over a day, the same start as the header's 24 h change (the pool's price a day ago), so the page shows one figure;
    // a longer period counts from its first point
    const from = tab === "price" ? (period === "1d" && dayAgo ? dayAgo : ((candles ? candlePoints[0]?.open : pricePoints[0]?.price) ?? null)) : dayAgo;
    figure = (
      <div className="flex flex-wrap items-center gap-x-2">
        <span className="truncate text-2xl leading-7 num">
          1 {symbols}
          {at != null ? fmtPrice(at) : "—"} {shown.quote.symbol}
        </span>
        <Delta value={at != null && from ? ((at - from) / from) * 100 : null} />
        {testMark && <TestPrice />}
      </div>
    );
    const c = priceHover?.candle;
    if (tab === "price")
      caption = c ? (
        <span className="num">
          {hoverTime(c.t)} · O {fmtPrice(c.open)} H {fmtPrice(c.high)} L {fmtPrice(c.low)} C {fmtPrice(c.close)}
          {c.volume > 0 && ` · Vol ${stable(c.volume)}`}
        </span>
      ) : priceHover ? (
        hoverTime(priceHover.time)
      ) : (
        (periodNote ?? (candles && candleQ.data ? `${PERIOD_WORDS[period]} · ${intervalLabel(candleQ.data.step)} candles${dropped > 0 ? ` · ${dropped} ${dropped === 1 ? "candle" : "candles"} off the chart` : ""}` : PERIOD_WORDS[period]))
      );
    else if (levelHover)
      caption = `${levelHover.side === "ask" ? "Buying" : "Selling"} ${fmtAmount(levelHover.cumulative, 4)} ${shown.base.symbol} takes the price to ${fmtPrice(levelHover.price)}`;
  } else if (tab === "volume") {
    const total = volumePoints.reduce((s, p) => s + p.volume, 0);
    figure = <span className="text-2xl leading-7 num">{stable(volHover ? volHover.volume : volumeQ.data ? total : null)}</span>;
    caption = volHover ? (
      <span>
        {hoverTime(volHover.t)} · Fees: {stable(volHover.fees)}
      </span>
    ) : (
      (periodNote ?? PERIOD_WORDS[period])
    );
  } else {
    const p = barHover ? (barHover.pLo + barHover.pHi) / 2 : now;
    figure = (
      <div className="flex flex-col gap-2 max-md:gap-1">
        <span className="text-2xl leading-7 num">
          1 {symbols}
          {p ? fmtPrice(p) : "—"} {shown.quote.symbol}
        </span>
        <span className="text-2xl leading-7 num">
          1 {shown.quote.symbol} = {p ? fmtPrice(1 / p) : "—"} {shown.base.symbol}
        </span>
      </div>
    );
    caption =
      !barHover || barHover.active ? (
        "Active tick range"
      ) : (
        <span>
          {fmtPrice(barHover.pLo)} – {fmtPrice(barHover.pHi)} · holds {fmtAmount(barHover.base, 4)} {shown.base.symbol} and {fmtAmount(barHover.quote, 4)} {shown.quote.symbol}
        </span>
      );
  }

  const loading = !detail || (series ? series.isPending : tick == null);
  const failed = series?.isError && !series.data;
  let body: ReactNode;
  if (failed) body = <ChartError line="Unable to display historical data for the current pool." />;
  else if (loading)
    body = (
      <div className="flex flex-col justify-end gap-3" style={{ height: HEIGHT }}>
        <Skeleton className="h-[240px] w-full rounded-xl" />
      </div>
    );
  else if (tab === "price" && candles)
    body =
      candlePoints.length < 2 ? (
        <ChartError line="Unable to display historical data for the current pool." />
      ) : !candlePoints.some((c) => c.swaps > 0) ? (
        <ChartError title="No trades" line={quiet(period)} />
      ) : (
        <CandleChart height={HEIGHT} headroom={84} candles={candlePoints} lines={lines} onHover={(c) => setPriceHover(c ? { time: c.t, price: c.close, candle: c } : null)} />
      );
  else if (tab === "price")
    body =
      pricePoints.length < 3 ? (
        <ChartError line="Unable to display historical data for the current pool." />
      ) : (
        <PriceChart height={HEIGHT} headroom={84} points={pricePoints} live={now} lines={lines} color={tokenColor(shown.base.symbol)} onHover={setPriceHover} />
      );
  else if (tab === "volume")
    body = volumePoints.some((v) => v.volume > 0) ? (
      <VolumeChart points={volumePoints} height={HEIGHT} headroom={75} onHover={setVolHover} />
    ) : (
      <ChartError title="No trades" line={quiet(period)} />
    );
  else if (tab === "liquidity")
    body =
      detail && tick != null && sqrt ? (
        <LiquidityChart
          ranges={detail.ranges}
          frame={shown}
          tick={tick}
          sqrtPriceX96={sqrt}
          spacing={spacing}
          half={half ?? defaultHalf}
          rules={marks}
          height={HEIGHT}
          onHover={setBarHover}
        />
      ) : (
        <ChartError line="Liquidity data is unavailable for this pool" />
      );
  else
    body =
      depth && (depth.asks.filter((l) => l.amount > 0).length >= 4 || depth.bids.filter((l) => l.amount > 0).length >= 4) ? (
        // the curves climb to the left edge, where the header sits: they start under it, on dots that run up behind it
        <div className="relative pt-[60px]">
          <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[60px]" style={DOTTED} />
          <DepthChart depth={depth} frame={shown} height={HEIGHT - 60} onHover={setLevelHover} />
        </div>
      ) : (
        <ChartError line="Unable to display historical data for the current pool." />
      );

  const zoomable = tab === "liquidity" || tab === "depth";
  // the key under the chart: each rule in the tone it's drawn in (yours brand, others grey), and on Price, how many
  // sit too far from the drawn prices to show
  // counted per rule, not per level: a rule shows when any of its levels is drawn
  const rulesOf = (ms: RuleMark[]) => new Set(ms.filter((m) => !m.draft).map((m) => m.rule ?? `${m.title}@${m.price}`));
  const live_ = rulesOf(marks).size;
  const mine = rulesOf(marks.filter((m) => m.mine)).size;
  const offChart = tab === "price" ? live_ - rulesOf(drawn).size : 0;
  return (
    <section className="flex flex-col" aria-label="Charts">
      <Tabs value={tab} onValueChange={(v) => onTab(v as ChartTab)} className="gap-0">
      <TabsList variant="line" aria-label="Chart" className="mb-6 h-12! gap-6">
        {CHART_TABS.map((t) => (
          <TabsTrigger key={t.key} value={t.key} className="text-lg! leading-6!">
            {t.label}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value={tab} className="relative text-base">
        <div className="pointer-events-none absolute top-0 left-0 z-[4] flex max-w-full flex-col gap-1 pr-2 pb-2">
          {loading && !failed ? <Skeleton className="h-8 w-56" /> : figure}
          {caption && <span className="text-base text-neutral2 below-451:text-sm [&_button]:pointer-events-auto">{caption}</span>}
        </div>
        {body}
        {stale && !loading && !failed && (
          <div className="absolute inset-x-0 bottom-10 mx-auto flex w-fit items-center gap-2 rounded-2xl border border-surface3 bg-surface4 p-3 text-sm dark:border-transparent">
            <ChartNoAxesColumnIcon className="size-4 text-neutral2" aria-hidden /> Data may be outdated
          </div>
        )}
      </TabsContent>
      <div className="mt-3 flex w-full flex-row-reverse items-center justify-between gap-4 below-641:flex-col below-641:items-stretch">
        {zoomable ? (
          <ZoomControls
            onOut={() => (tab === "liquidity" ? setHalf(Math.min((half ?? defaultHalf) * 2, 60_000)) : setLevels(Math.min(levels * 2, 200)))}
            onIn={() => (tab === "liquidity" ? setHalf(Math.max((half ?? defaultHalf) / 2, 10 * spacing)) : setLevels(Math.max(Math.round(levels / 2), 8)))}
            onReset={() => (tab === "liquidity" ? setHalf(null) : setLevels(DEPTH_LEVELS))}
            canOut={tab === "liquidity" ? (half ?? defaultHalf) < 60_000 : levels < 200}
            canIn={tab === "liquidity" ? (half ?? defaultHalf) > 10 * spacing : levels > 8}
          />
        ) : (
          <div className="flex items-center gap-2 below-641:flex-col below-641:items-stretch">
            {tab === "price" && (
              // Candles | Line and the candle size, beside the period (on a phone, a row of their own above it)
              <div className="flex items-center gap-2 below-641:justify-between">
                <ChartStyleToggle value={style} onChange={(v) => {
                    setPriceHover(null);
                    setStyle(v);
                  }} />
                {candles && intervals.length > 0 && (
                  <Pick
                    label="Candle size"
                    heading="Candle size"
                    value={pickedInterval ?? 0}
                    shown={candleQ.data ? intervalLabel(candleQ.data.step) : "Auto"}
                    options={[{ key: 0, label: "Auto" }, ...intervals.map((i) => ({ key: i.s, label: i.label }))]}
                    onPick={(k) => setInterval(k || null)}
                  />
                )}
              </div>
            )}
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={period}
              onValueChange={(v) => v && setPeriod(v as Period)}
              aria-label="Period"
              className="below-641:w-full below-641:[&>*]:flex-1"
            >
              {PERIODS.filter((p) => !(tab === "price" && p.key === "1h" && !candles)).map((p) => (
                <ToggleGroupItem key={p.key} value={p.key} className="min-w-10 px-2">
                  {p.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        )}
        {(tab === "price" || tab === "liquidity") && live_ > 0 && (
          <button type="button" onClick={onRules} className="flex flex-wrap items-center gap-x-3 gap-y-1 self-start text-sm text-neutral2 hover:text-neutral1 below-641:self-start">
            {mine > 0 && (
              <span className="flex items-center gap-2">
                <span aria-hidden className="w-4 border-t-2 border-dashed border-accent1" />
                {mine} yours{live_ === mine && ` on this pool${offChart > 0 ? ` · ${offChart} off the chart` : ""}`}
              </span>
            )}
            {live_ - mine > 0 && (
              <span className="flex items-center gap-2">
                <span aria-hidden className="w-4 border-t-2 border-dashed border-neutral3" />
                {live_ - mine} {mine > 0 ? (live_ - mine === 1 ? "other" : "others") : `${live_ === 1 ? "rule" : "rules"} watching`} on this pool{offChart > 0 && ` · ${offChart} off the chart`}
              </span>
            )}
          </button>
        )}
      </div>
      </Tabs>
    </section>
  );
}
