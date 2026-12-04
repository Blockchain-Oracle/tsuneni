"use client";
// A wallet's PnL over time on its own page, with its place on the Leaders board: an LP's PnL to date at each moment's
// pool price (its last point adds the fees waiting), or a trader's window marked at each moment's price. The last
// point is the board's figure, shown the way the board shows it.

import { type BarPrice, BaselineSeries, type IChartApi, TickMarkType, type UTCTimestamp, createChart } from "lightweight-charts";
import { boardFigure } from "@tsuneni/shared";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useMounted } from "@/hooks/use-mounted";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useIndexStart, useLeaders, useWalletPnl } from "@/features/data/hooks";
import { indexStart } from "@/lib/format";
import type { LeaderKind, LeaderWindow, LpLeader, TraderLeader } from "@/lib/indexer";
import { cn } from "@/lib/utils";
import { BOARD_KEY, WINDOW_LABEL, inLast } from "./leaders-screen";

const WINDOWS: LeaderWindow[] = ["24h", "7d", "30d", "all"];
const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** "← Leaders", back to the board this wallet was opened from (its tab, window and filters). */
export function BackToLeaders() {
  // the board's filters are in this tab's session storage: read once mounted (the server render has none)
  const mounted = useMounted();
  let q = "";
  if (mounted)
    try {
      q = sessionStorage.getItem(BOARD_KEY) ?? "";
    } catch {}
  return (
    <Link href={q ? `/leaders?${q}` : "/leaders"} className="inline-flex w-fit items-center gap-1 text-sm text-ink-2 hover:text-foreground">
      <ChevronLeftIcon className="size-4" /> Leaders
    </Link>
  );
}

/** The card: the figure, the window's line, and the wallet's place on the board. Shown only for a wallet on a board. */
export function WalletPnl({ address }: { address: string }) {
  const lp = useLeaders("lp", { me: address });
  const trader = useLeaders("trader", { window: "all", me: address });
  const onLp = !!lp.data?.me;
  const onTrader = !!trader.data?.me;
  const [picked, setPicked] = useState<LeaderKind | null>(null);
  // opens on what the wallet does now: an LP with open positions, else its trades (a trader who once held a position)
  const lpNow = onLp && ((lp.data?.me as LpLeader | null | undefined)?.open ?? 0) > 0;
  const kind: LeaderKind = picked ?? (lpNow || !onTrader ? "lp" : "trader");
  // as the board opens: a trader on 7 days, an LP's line over its whole record
  const [pickedWindow, setWindow] = useState<LeaderWindow | null>(null);
  const window: LeaderWindow = pickedWindow ?? (kind === "trader" ? "7d" : "all");
  const series = useWalletPnl(onLp || onTrader ? address : "", kind, window);
  const board = useLeaders(kind, { window: kind === "trader" ? window : undefined, me: address });
  // where our history starts (the pools' first indexed event, the same query Pools reads): a window reaching past it
  // draws from there, not a flat line over days the index never saw
  const indexBegan = useIndexStart();
  if (!onLp && !onTrader) return null;
  const since = indexBegan ?? Infinity;
  const WINDOW_SECONDS: Record<LeaderWindow, number> = { "24h": 86_400, "7d": 7 * 86_400, "30d": 30 * 86_400, all: Infinity };
  // the window reaches back past the index's start: the chart says where it begins (All always does, in both modes)
  const startsLate = indexBegan != null && (window === "all" || Date.now() / 1000 - WINDOW_SECONDS[window] < indexBegan);

  const rows = (board.data?.rows ?? []) as (LpLeader | TraderLeader)[];
  const score = (r: LpLeader | TraderLeader) => ("pnl" in r ? r.pnl : r.result);
  const fig = boardFigure(rows.map(score));
  // the chart's scale keeps the board's decimals (read off the rule itself, so the two can't drift)
  const dp = fig(1).split(".")[1]?.length ?? 2;
  const raw = series.data?.points;
  const points =
    raw && Number.isFinite(since) && raw[0] && raw[0].t < since
      ? (() => {
          const before = raw.filter((p) => p.t < since).at(-1);
          const kept = raw.filter((p) => p.t >= since);
          return before ? [{ t: since, v: before.v }, ...kept] : kept;
        })()
      : raw;
  const empty = !!points && points.length === 0;
  const last = points?.at(-1)?.v ?? null;
  const failed = series.isError && !points;
  const me0 = board.data?.me as LpLeader | TraderLeader | null | undefined;
  // the line failed but the board answered: its figure stands, and only the chart box says so
  const figure = empty ? "—" : last != null ? fig(last) : failed ? (me0 ? fig(score(me0)) : "—") : null;
  // nothing in this window: the next wider one, as the board offers it
  const wider = empty ? WINDOWS[WINDOWS.indexOf(window) + 1] : undefined;
  const me = me0;
  // tied with the first row whose figure reads the same, as the board ranks it
  const same = me ? rows.findIndex((r) => fig(score(r)) === fig(score(me))) : -1;
  const rank = me ? (same >= 0 ? same + 1 : me.rank) : null;
  const tone = figure?.startsWith("+") ? "text-up" : figure?.startsWith("−") ? "text-down" : "";
  const boardHref = `/leaders${kind === "trader" ? `?kind=traders${window === "7d" ? "" : `&window=${window}`}` : ""}`;

  return (
    <section className="flex flex-col gap-3 rounded-lg border bg-card p-4" aria-label="PnL over time">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {onLp && onTrader ? (
          <ToggleGroup type="single" variant="outline" size="sm" spacing={0} value={kind} onValueChange={(v) => v && (setPicked(v as LeaderKind), setWindow(null))} aria-label="As an LP or a trader">
            <ToggleGroupItem value="lp">As an LP</ToggleGroupItem>
            <ToggleGroupItem value="trader">As a trader</ToggleGroupItem>
          </ToggleGroup>
        ) : (
          <span className="text-sm text-ink-2">{kind === "lp" ? "As an LP" : "As a trader"}</span>
        )}
        <ToggleGroup type="single" variant="outline" size="sm" spacing={0} value={window} onValueChange={(v) => v && setWindow(v as LeaderWindow)} aria-label="Window">
          {WINDOWS.map((w) => (
            <ToggleGroupItem key={w} value={w} aria-label={WINDOW_LABEL[w]}>
              {w === "all" ? "All" : WINDOW_LABEL[w]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      {/* the place sits under the figure on a phone, beside it wider up: it never jumps between windows */}
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
        <div className="flex flex-col gap-1">
          <span className="label-micro">{kind === "lp" ? "PnL to date" : "PnL at today's price"}</span>
          <span className={cn("num-display text-2xl font-medium", tone)}>
            {figure ?? <Skeleton className="inline-block h-7 w-28" />}
            {figure && figure !== "—" && <span className="ml-1.5 font-sans text-sm font-normal text-ink-3">USDC</span>}
          </span>
        </div>
        {rank && board.data ? (
          <Link href={boardHref} className="inline-flex w-fit items-center gap-1 text-sm text-ink-2 hover:text-foreground">
            <span className="num font-medium text-foreground">#{rank}</span> of {board.data.total} {kind === "lp" ? "LPs" : `traders${window === "all" ? "" : ` · ${WINDOW_LABEL[window].toLowerCase()}`}`}
            <ChevronRightIcon className="size-3.5" />
          </Link>
        ) : null}
      </div>
      {points && points.length > 1 ? (
        <>
          <PnlChart points={points} dp={dp} />
          {startsLate && <p className="text-xs text-ink-3">Our index began {indexStart(indexBegan!)}: nothing before it is counted.</p>}
        </>
      ) : empty || (points && points.length === 1) ? (
        <div className="flex h-[150px] flex-col items-center justify-center gap-2 rounded-md border border-dashed text-sm text-ink-2">
          {kind === "trader" ? `No trades ${inLast(window) || "in Tsuneni's pools yet"}` : "No positions in this window"}
          {wider && (
            <Button size="sm" variant="outline" onClick={() => setWindow(wider)}>
              See {wider === "all" ? "all time" : WINDOW_LABEL[wider]}
            </Button>
          )}
        </div>
      ) : failed ? (
        <div className="flex h-[150px] flex-col items-center justify-center gap-2 rounded-md border border-dashed text-sm text-ink-2">
          The index isn&apos;t answering
          <Button size="sm" variant="outline" onClick={() => series.refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <Skeleton className="h-[150px] w-full" />
      )}
    </section>
  );
}

/** The line, green above zero and red below (lightweight-charts' baseline series at 0); a stretch at zero (before a
 *  trader's first trade in the window, say) is drawn muted, neither profit nor loss. */
function PnlChart({ points, dp }: { points: { t: number; v: number }[]; dp: number }) {
  const box = useRef<HTMLDivElement>(null);
  const { resolvedTheme } = useTheme();
  useEffect(() => {
    if (!box.current) return;
    // the chart draws times as UTC: shift them to the reader's clock. It wants strictly rising times: keep the last
    // value per second
    const local = -new Date().getTimezoneOffset() * 60;
    const seen = new Map<number, number>();
    for (const p of points) seen.set(Math.floor(p.t) + local, p.v);
    const rows = [...seen].sort((a, b) => a[0] - b[0]);
    const start = rows[0]![0];
    const short = rows.at(-1)![0] - start <= 36 * 3600;
    const day = (t: number) => new Date(t * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    const hhmm = (t: number) => new Date(t * 1000).toISOString().slice(11, 16);
    const font = `${css("--font-inter") || "Inter"}, ui-sans-serif, system-ui, sans-serif`;
    const pen = document.createElement("canvas").getContext("2d");
    if (pen) pen.font = `12px ${font}`; // the chart's default label size
    const width = (text: string) => pen?.measureText(text).width ?? text.length * 7.2;
    let chart: IChartApi | null = null;
    // The axis names a day once: a new day reads "Dec 4", not a bare "4", and the leftmost tick carries its date (with
    // its time over a day or so, "Dec 3 12:22"), since a bare "12:22" there can't be placed; the rest keep their time.
    // The library spaces ticks for 8-character labels, so a tick whose label would run into that longer first one is
    // left blank. It formats a pass's ticks left to right and keeps each label until its time-scale options change:
    // the first call is the leftmost tick, and a resize gets a fresh formatter. Times are shifted to local above, so
    // they read as UTC here.
    // a time shows only on a round tick (the half hour): a line that starts at its first deposit, 09:05, names its
    // day there, and the right edge's "now" (14:38) stays unlabelled
    const round = (t: number) => t % 1800 === 0;
    const axis = () => {
      let lead: number | null = null;
      let leadEnd = -Infinity;
      return (t: unknown, type: TickMarkType) => {
        const at = Number(t);
        const x = chart?.timeScale().timeToCoordinate(at as UTCTimestamp) ?? null;
        if (lead === null || at <= lead) {
          lead = at;
          const label = type <= TickMarkType.DayOfMonth || !short || !round(at) ? day(at) : `${day(at)} ${hhmm(at)}`;
          // a label at the fixed left edge is pushed right to fit
          if (x != null) leadEnd = Math.max(0, x - width(label) / 2) + width(label);
          return label;
        }
        if (type > TickMarkType.DayOfMonth && !round(at)) return "";
        const label = type <= TickMarkType.DayOfMonth ? day(at) : hhmm(at);
        return x != null && x - width(label) / 2 < leadEnd + 12 ? "" : label;
      };
    };
    const c = (chart = createChart(box.current, {
      height: 150,
      autoSize: true,
      layout: { background: { color: "transparent" }, textColor: css("--ink-3"), fontFamily: font, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: css("--border") } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.12, bottom: 0.08 } },
      localization: { tickmarksPriceFormatter: (ps: BarPrice[]) => ps.map((x) => String(Number(x.toFixed(dp))).replace("-", "−")) },
      timeScale: {
        borderVisible: false,
        timeVisible: true,
        secondsVisible: false,
        fixLeftEdge: true,
        fixRightEdge: true,
        tickMarkFormatter: axis(),
        // the library bolds a month's first day, which reads as "today"
        allowBoldLabels: false,
      },
      handleScroll: false,
      handleScale: false,
      crosshair: { horzLine: { labelVisible: true }, vertLine: { labelVisible: true } },
    }));
    const up = css("--up");
    const down = css("--down");
    const s = c.addSeries(BaselineSeries, {
      baseValue: { type: "price", price: 0 },
      topLineColor: up,
      bottomLineColor: down,
      topFillColor1: `color-mix(in oklab, ${up} 22%, transparent)`,
      topFillColor2: `color-mix(in oklab, ${up} 2%, transparent)`,
      bottomFillColor1: `color-mix(in oklab, ${down} 2%, transparent)`,
      bottomFillColor2: `color-mix(in oklab, ${down} 22%, transparent)`,
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      priceFormat: { type: "custom", formatter: (x: number) => (Math.abs(x) < 0.5 * 10 ** -dp ? 0 : x).toFixed(dp), minMove: 10 ** -dp },
    });
    const zero = (v: number) => Math.abs(v) < 0.5 * 10 ** -dp;
    const muted = css("--ink-3");
    // a point's colour draws the segment that starts at it: muted when both ends read zero
    s.setData(rows.map(([t, v], i) => ({ time: t as UTCTimestamp, value: v, ...(i + 1 < rows.length && zero(v) && zero(rows[i + 1][1]) ? { topLineColor: muted, bottomLineColor: muted } : {}) })));
    c.timeScale().fitContent();
    const resized = () => c.applyOptions({ timeScale: { tickMarkFormatter: axis() } });
    c.timeScale().subscribeSizeChange(resized);
    return () => {
      c.timeScale().unsubscribeSizeChange(resized);
      c.remove();
    };
  }, [points, dp, resolvedTheme]);
  return <div ref={box} className="h-[150px] w-full" />;
}
