"use client";
// A token's chart, as the reference's token page draws it: Price (a line, or candles), Volume and TVL, 356 px tall
// with its figure over the top-left corner. Price opens as candles (volume along the bottom, the live price dotted
// with its tag on the axis). Under it, the period pill on the left and, on the right, Candles | Line, the candle size
// and the chart pill; on a phone the toggle stays and the others become small menus. The chart is kept in
// `?chart=` (Price on arrival). Price is the chain's ETH price in the pool it is read from (USDC is every figure's
// unit, so it holds at 1); Volume adds up every pool the token trades in; TVL is what those pools hold of it.
// Ours on top: each of your orders' levels is drawn on the price, tagged with its name and price.

import { InfoIcon } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, useMemo, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { TestPrice } from "@/features/ticket/test-price";
import { money, stable } from "@/features/explore/money";
import { ChartError, Delta, HEIGHT } from "@/features/pools/pool-chart-section";
import { hoverTime, tokenColor, VolumeChart } from "@/features/pools/pool-charts";
import { intervalLabel, intervalsFor, type Period, PERIOD_WORDS, PERIODS, periodSpan } from "@/features/pools/pool-series";
import { CandleChart } from "@/features/charts/candle-chart";
import { ChartStyleToggle, Pick, useChartStyle } from "@/features/charts/chart-controls";
import { useNow } from "@/hooks/use-now";
import { type ChartLine, PriceChart } from "@/features/position/price-chart";
import { cn } from "@/lib/utils";
import type { Pool } from "@/modes/testnet";
import { type TokenChart, type TokenPoint, tokenCandles, tokenPoints, useTokenSeries } from "./token-series";
import type { ChainToken } from "./tokens";

const KINDS: { key: TokenChart; label: string }[] = [
  { key: "price", label: "Price" },
  { key: "volume", label: "Volume" },
  { key: "tvl", label: "TVL" },
];

export function TokenChartSection({
  t,
  pools,
  historySince,
  ethToday,
  lines,
  busy,
}: {
  t: ChainToken;
  /** the pools this token trades in on its chain */
  pools: Pool[];
  /** where our index of these pools begins (unix s), so a long period starts there and says so */
  historySince: number | null;
  /** the chain's ETH price now, from the pool it is read from */
  ethToday: number | null;
  /** your orders' levels, drawn on the price line */
  lines: ChartLine[];
  /** the period to open on: the shortest its pools traded in */
  busy?: Period;
}) {
  const { chain, token } = t;
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const kind: TokenChart = KINDS.find((k) => k.key === params.get("chart"))?.key ?? "price";
  const setKind = (k: TokenChart) => {
    const next = new URLSearchParams(params.toString());
    if (k === "price") next.delete("chart");
    else next.set("chart", k);
    router.replace(next.size ? `${pathname}?${next}` : pathname, { scroll: false });
  };
  const [style, setStyle] = useChartStyle();
  // a stable token holds at 1: its own chart stays a line
  const candles = style === "candles" && !token.stable;
  // until a period is picked, the shortest one its pools traded in (a quiet Testnet day would draw a flat line)
  const [chosen, setPeriod] = useState<Period | null>(null);
  const period: Period = chosen ?? busy ?? "1d";
  // the candle size: the period's own until one is picked (kept while it still fits)
  const clock = useNow();
  const nowS = clock > 0 ? Math.floor(clock / 1000) : 0;
  const intervals = nowS ? intervalsFor(nowS - periodSpan(period, nowS, historySince).since) : [];
  const [interval, setInterval] = useState<number | null>(null);
  const pickedInterval = interval && intervals.some((i) => i.s === interval) ? interval : null;
  const [hover, setHover] = useState<{ t: number; value: number; candle?: TokenPoint } | null>(null);

  // native ETH on Testnet, and WETH on Mainnet, trade in none of our pools: Volume and TVL have nothing to add up
  const noPools = kind !== "price" && pools.length === 0;
  const q = useTokenSeries({ chain, token, pools, period, kind, historySince, enabled: !noPools, candles, interval: pickedInterval });
  const points = useMemo(() => (q.data ? tokenPoints(q.data.by, { chain, token, pools, ethToday, since: q.data.since, step: q.data.step }) : []), [q.data, chain, token, pools, ethToday]);
  const live = token.stable ? 1 : ethToday;
  const color = tokenColor(token.symbol);
  const candlePoints = useMemo(() => (kind === "price" && candles ? tokenCandles(points, live) : []), [kind, candles, points, live]);

  const loading = !noPools && !q.data && !q.isError;
  const failed = q.isError && !q.data;
  const clamped = q.data?.clamped ?? false;
  const since = q.data?.since;
  const periodNote =
    clamped && since ? (
      <span className="inline-flex items-center gap-1">
        Since {new Date(since * 1000).toLocaleDateString("en-GB", { month: "short", day: "numeric" })}
        <Tooltip>
          <TooltipTrigger aria-label="Why it starts there" className="pointer-events-auto text-neutral3 hover:text-neutral2">
            <InfoIcon className="size-3.5" />
          </TooltipTrigger>
          <TooltipContent className="max-w-64">Our index of {token.symbol}&apos;s pools starts here, so there&apos;s nothing earlier to draw for {PERIOD_WORDS[period].toLowerCase()}.</TooltipContent>
        </Tooltip>
      </span>
    ) : null;

  // the figure over the chart: what the pointer is on, else now
  let figure: ReactNode = null;
  let caption: ReactNode = null;
  if (kind === "price") {
    const at = hover?.value ?? live;
    const from = (candles ? candlePoints[0]?.open : points[0]?.open) ?? null;
    figure = (
      <div className="flex flex-col gap-1">
        <span className="text-[36px] leading-10 num below-451:text-[28px] below-451:leading-9">{at == null ? "—" : stable(at, { compact: false })}</span>
        <div className="flex items-center gap-2">
          {!token.stable && <Delta value={at != null && from ? ((at - from) / from) * 100 : null} amount={at != null && from != null ? money(Math.abs(at - from), { compact: false }) : undefined} />}
          {!token.stable && <TestPrice />}
        </div>
      </div>
    );
    caption = hover
      ? hover.candle
        ? `${hoverTime(hover.t)} · O ${money(hover.candle.open, { compact: false })} H ${money(hover.candle.high, { compact: false })} L ${money(hover.candle.low, { compact: false })} C ${money(hover.candle.close, { compact: false })}${hover.candle.volume > 0 ? ` · Vol ${stable(hover.candle.volume)}` : ""}`
        : hoverTime(hover.t)
      : token.stable
        ? `${token.symbol} is the unit every price here is in`
        : (periodNote ?? (candles && q.data ? `${PERIOD_WORDS[period]} · ${intervalLabel(q.data.step)} candles` : null));
  } else if (kind === "volume") {
    const total = points.reduce((s, p) => s + p.volume, 0);
    figure = <span className="text-2xl leading-7 num">{stable(hover ? hover.value : q.data ? total : null)}</span>;
    caption = hover ? hoverTime(hover.t) : (periodNote ?? PERIOD_WORDS[period]);
  } else {
    const at = hover?.value ?? points.at(-1)?.tvl ?? null;
    const from = points[0]?.tvl ?? null;
    figure = (
      <div className="flex flex-col gap-1">
        <span className="text-[36px] leading-10 num below-451:text-[28px] below-451:leading-9">{stable(at)}</span>
        <Delta value={at != null && from ? ((at - from) / from) * 100 : null} />
      </div>
    );
    caption = hover ? hoverTime(hover.t) : periodNote;
  }

  // the header (figure and caption) is laid over the chart's top: this much stays clear of the line, bars or candles
  const pad = kind === "volume" ? 75 : 96;
  const noun = kind === "price" ? "pricing" : kind === "volume" ? "volume" : "TVL";
  const elsewhere = t.native ? "Our pools here trade WETH: ETH wraps into it one for one." : "Our pools here trade ETH itself: WETH unwraps into it one for one.";
  let body: ReactNode;
  if (noPools) body = <ChartError title={`No ${noun} data available`} line={elsewhere} />;
  else if (failed) body = <ChartError line="Unable to display historical data for the current token." />;
  else if (loading)
    body = (
      <div className="flex flex-col justify-end" style={{ height: HEIGHT }}>
        <Skeleton className="h-[240px] w-full rounded-xl" />
      </div>
    );
  else if (!points.length) body = <ChartError title={`No ${noun} data available`} line={`Nothing in our index for ${token.symbol} over ${PERIOD_WORDS[period].toLowerCase()}.`} />;
  else if (kind !== "volume" && points.length < 3) body = <ChartError line="There isn't enough historical data for this token to show a chart." />;
  else if (kind === "price" && candles)
    body = (
      <CandleChart height={HEIGHT} headroom={pad} candles={candlePoints} lines={lines} live={!token.stable} volume={!token.stable} onHover={(c) => setHover(c ? { t: c.t, value: c.close, candle: c } : null)} />
    );
  else if (kind === "price")
    body = (
      <PriceChart height={HEIGHT} headroom={pad} points={points.map((p) => ({ time: p.t, price: p.close }))} live={live} lines={lines} color={color} onHover={(p) => setHover(p ? { t: p.time, value: p.price } : null)} />
    );
  else if (kind === "volume")
    body = (
      <VolumeChart points={points} height={HEIGHT} headroom={pad} color={color} onHover={(p) => setHover(p ? { t: p.t, value: p.volume } : null)} />
    );
  else
    body = (
      <PriceChart height={HEIGHT} headroom={pad} points={points.map((p) => ({ time: p.t, price: p.tvl }))} live={points.at(-1)?.tvl ?? null} lines={[]} color={color} onHover={(p) => setHover(p ? { t: p.time, value: p.price } : null)} />
    );

  const choose = (k: TokenChart) => {
    setHover(null);
    setKind(k);
  };
  const lineToggle = kind === "price" && !token.stable && (
    <div className="flex items-center gap-2">
      <ChartStyleToggle
        value={style}
        onChange={(v) => {
          setHover(null);
          setStyle(v);
        }}
      />
      {candles && intervals.length > 0 && (
        <Pick
          label="Candle size"
          heading="Candle size"
          value={pickedInterval ?? 0}
          shown={q.data ? intervalLabel(q.data.step) : "Auto"}
          options={[{ key: 0, label: "Auto" }, ...intervals.map((i) => ({ key: i.s, label: i.label }))]}
          onPick={(k) => setInterval(k || null)}
        />
      )}
    </div>
  );
  return (
    <section className="flex flex-col" aria-label="Chart">
      <div className="relative">
        <div className="pointer-events-none absolute top-0 left-0 z-[4] flex max-w-full flex-col gap-1 pr-2 pb-2">
          {loading ? <Skeleton className="h-10 w-56" /> : figure}
          {caption && !loading && <span className="text-base text-neutral2 below-451:text-sm">{caption}</span>}
        </div>
        {body}
      </div>
      <div className="mt-3 flex w-full flex-row-reverse items-center justify-between gap-4 below-641:hidden">
        <div className="flex items-center gap-2">
          {lineToggle}
          <ToggleGroup type="single" variant="outline" size="sm" value={kind} onValueChange={(v) => v && choose(v as TokenChart)} aria-label="Chart">
            {KINDS.map((k) => (
              <ToggleGroupItem key={k.key} value={k.key} className="px-2.5">
                {k.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <ToggleGroup type="single" variant="outline" size="sm" value={period} onValueChange={(v) => v && setPeriod(v as Period)} aria-label="Period" className="below-769:flex-1 below-769:[&>*]:flex-1">
          {PERIODS.map((p) => (
            <ToggleGroupItem key={p.key} value={p.key} className="min-w-10 px-2">
              {p.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <div className={cn("mt-3 flex w-full items-center gap-2 from-641:hidden", kind === "price" ? "justify-between" : "justify-end")}>
        {lineToggle}
        <div className="flex items-center gap-1.5">
          <Pick label="Chart" value={kind} options={KINDS} onPick={choose} />
          <Pick label="Period" value={period} options={PERIODS} onPick={setPeriod} />
        </div>
      </div>
    </section>
  );
}
