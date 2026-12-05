"use client";

import { ArrowRightIcon, ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { TokenPair, Unit } from "@/components/marks/token-pair";
import { DotParts } from "@/components/marks/dot-parts";
import { StatusChip } from "@/components/marks/status-chip";
import type { Notch } from "@/components/marks/watch-line";
import { Skeleton } from "@/components/ui/skeleton";
import { type Valued, usePoolPrice } from "@/features/data/hooks";
import type { Pnl } from "@/features/position/pnl";
import { price as fmtPrice, pct, quoteValue, signedQuote } from "@/lib/format";
import type { PositionRow as IndexedPosition, RuleRow } from "@/lib/indexer";
import { frameFor, priceAt } from "@/lib/price";
import { actsAt, glyphOf, stateOf, triggerTicks, watchesElsewhere } from "@/lib/rules";
import { jobName } from "@/lib/words";
import { cn } from "@/lib/utils";
import { type ChainConfig, chainById, poolOn } from "@/modes/testnet";

/** One template for the header and every row, from 1024 px; below that a row is a compact card. */
export const ROW_GRID = "lg:grid-cols-[42px_minmax(11.5rem,1fr)_minmax(0,1.3fr)_4.5rem_5rem_3.5rem_minmax(0,10.5rem)]";

export function notchesFor(rules: RuleRow[], v: Valued): Notch[] {
  if (!v.frame) return [];
  return rules
    .filter((r) => stateOf(r) === "watching" || stateOf(r) === "mirroring")
    .flatMap((r) => triggerTicks(r).filter(() => r.trigger !== 1).map((t) => ({ price: priceAt(v.frame!, t), kind: glyphOf(r, v.frame) })));
}

export function PositionRowSkeleton() {
  return (
    <div className="flex items-center gap-4 px-4 py-4">
      <Skeleton className="h-7 w-12 rounded-full" />
      <div className="flex flex-1 flex-col gap-2">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-3 w-48" />
      </div>
      <Skeleton className="hidden h-5 w-56 lg:block" />
      <Skeleton className="h-6 w-20" />
    </div>
  );
}

/** The rules watching this position: stacked in the table's column, inline on the phone's row. */
function RuleChips({ rules, v, mine, inline = false }: { rules: RuleRow[] | null; v: Valued; mine: boolean; inline?: boolean }) {
  // the table's column is narrow: its chips put the distance on a second line; the phone's inline chips keep one line
  if (!rules) return inline ? null : <span className="text-xs text-ink-3">—</span>;
  const active = rules.filter((r) => ["watching", "mirroring"].includes(stateOf(r)));
  if (!active.length) return inline ? null : <span className="text-xs text-ink-3">{mine ? (v.inRange ? "No rules" : "No rules · add one") : "No rules"}</span>;
  return (
    <span className={cn("flex min-w-0 gap-1", inline ? "flex-wrap items-center" : "flex-col items-end")}>
      {active.slice(0, 2).map((r) => (
        <RuleChip key={r.id} r={r} v={v} compact={!inline} />
      ))}
      {active.length > 2 && <span className="text-xs text-ink-3">+{active.length - 2} more</span>}
    </span>
  );
}

/** One rule's chip. A price trigger reads its level against the pool it watches (its frame and live price), never
 *  against this position's pool: on Testnet the pools sit far apart, and "+43%" for a stop-loss would mislead. */
export function RuleChip({ r, v, className, compact = false }: { r: RuleRow; v: Valued; className?: string; compact?: boolean }) {
  const elsewhere = watchesElsewhere(r);
  const tc = elsewhere ? chainById(r.triggerChainId ?? r.chainId) : undefined;
  const tp = tc && r.triggerPool ? poolOn(tc, r.triggerPool) : undefined;
  const slot = usePoolPrice(tc?.id ?? 0, tp?.id);
  const tf = tc && tp ? frameFor(tc, tp.key.currency0, tp.key.currency1) : undefined;
  const frame = elsewhere ? tf : v.frame;
  const now = elsewhere ? (tf && slot.data ? priceAt(tf, slot.data.tick) : null) : v.price;
  // where it acts, beside its glyph (the glyph names the job; its name is in the tooltip and read out first)
  const name = jobName(r, frame);
  const full = actsAt(r, frame, now);
  // compact (the table's column, which never grows: main is capped at 1240 px): the distance to the trigger gets its
  // own second line, so the chip never wraps mid-phrase at any width; inline (the phone's row) keeps it on one line
  const parts = full.split(" · ");
  const dist = compact && parts.length > 1 && /%$/.test(parts[parts.length - 1]) ? parts[parts.length - 1] : null;
  const head = dist ? parts.slice(0, -1) : parts;
  const where = elsewhere && tc && tp ? `Watches ${tc.name}'s ${tp.label} pool` : "";
  return (
    <span className={cn("inline-flex max-w-full items-center gap-1.5 rounded-sm bg-signal-soft px-1.5 py-0.5 text-xs font-medium text-signal-ink", className)} title={[name, full, where].filter(Boolean).join(" · ")}>
      <RuleGlyph kind={glyphOf(r, v.frame)} className="scale-90" />
      <span className="sr-only">{name}: </span>
      <span className="flex flex-col items-end text-right num">
        <span className="flex flex-wrap justify-end gap-x-1">
          {/* a phrase wraps between its words in a narrow column; its last word (the price) stays with the one before */}
          {head.map((part, i) => (
            <span key={i}>
              {i > 0 && "· "}
              {part.replace(/ (?=\S+$)/, "\u00a0")}
            </span>
          ))}
        </span>
        {dist && <span className="text-[10px] leading-tight font-normal opacity-80">{dist}</span>}
      </span>
    </span>
  );
}

const active = (rules: RuleRow[]) => rules.some((r) => ["watching", "mirroring"].includes(stateOf(r)));

/** `rules` is null when the index can't be reached: unknown, shown as —, never as "No rules". */
export function PositionRow({ v, rules, pnl, href, mine }: { v: Valued; rules: RuleRow[] | null; pnl: Pnl | null; href: string; mine: boolean }) {
  const { live, frame } = v;
  const empty = live.liquidity === 0n;
  const fee = live.poolKey.fee >= 0x800000 ? "dynamic" : `${(live.poolKey.fee / 10000).toFixed(2)}%`;
  const pnlTone = !pnl || Math.abs(pnl.pnl) < 0.005 ? "" : pnl.pnl > 0 ? "text-up" : "text-down";
  return (
    <Link
      href={href}
      className={cn(
        "group grid grid-cols-[42px_1fr_auto] items-center gap-x-4 gap-y-2 px-4 py-3 outline-none hover:bg-muted/40 focus-visible:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        ROW_GRID,
      )}
    >
      <TokenPair base={frame?.base} quote={frame?.quote} chain={live.chain} size={26} symbols={live.symbols} />
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="truncate font-medium">{frame ? `${frame.base.symbol}/${frame.quote.symbol}` : `${live.symbols[0]}/${live.symbols[1]}`}</span>
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 overflow-hidden text-xs whitespace-nowrap text-ink-3">
          <span className="font-mono">#{live.tokenId.toString()}</span>
          <span className="num">{fee}</span>
        </div>
      </div>
      {/* the range in words: a chip that says in or out, then "4,044 – 4,491 · now 4,306" (the drawn bar is the
          position page's, where it has room for its labels); its own column from 1024, the row's second line below */}
      <div className="col-span-3 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 lg:col-span-1 lg:flex-col lg:items-start">
        <StatusChip tone={empty ? "muted" : v.inRange ? "up" : "wait"} live={!empty} className="h-5">
          {empty ? "Empty" : v.inRange ? "In range" : "Out of range"}
        </StatusChip>
        {v.low != null && v.high != null ? (
          // breaks only between the range and today's price, never inside a figure
          <DotParts
            className="min-w-0 text-xs text-neutral2 num"
            parts={[`${fmtPrice(v.low)} – ${fmtPrice(v.high)}`, ...(v.price != null ? [`now ${fmtPrice(v.price)}`] : [])]}
            render={(p) => <span className={cn("whitespace-nowrap", !p.startsWith("now") && "text-neutral1")}>{p}</span>}
          />
        ) : (
          <span className="text-xs text-ink-3">Not a Tsuneni pool · no price here</span>
        )}
      </div>
      {rules && active(rules) && (
        <div className="col-span-3 -mt-1 lg:hidden">
          <RuleChips rules={rules} v={v} mine={mine} inline />
        </div>
      )}
      <div className="hidden text-right font-medium num lg:block">{v.value != null ? quoteValue(v.value) : "—"}</div>
      <div className={cn("hidden text-right text-sm num lg:block", pnlTone)}>
        {pnl ? (
          <>
            {Math.abs(pnl.pnl) < 0.005 ? "0.00" : signedQuote(pnl.pnl)}
            {pnl.deposited > 0 && Math.abs(pnl.pnl) >= 0.005 && <span className="block text-xs">{pct((pnl.pnl / pnl.deposited) * 100, true)}</span>}
          </>
        ) : (
          <span className="cursor-help text-ink-3 underline decoration-dotted underline-offset-4" title="No deposit on record for this position, so its PnL can't be worked out">
            —
          </span>
        )}
      </div>
      <div className="hidden text-right text-sm text-ink-2 num lg:block">{v.fees != null ? quoteValue(v.fees) : "—"}</div>
      <div className="col-start-3 row-start-1 flex min-w-0 items-center justify-end gap-2 lg:col-start-auto lg:row-start-auto">
        <span className="text-right lg:hidden">
          <span className="block text-sm font-medium num">
            {v.value != null ? quoteValue(v.value) : "—"} {frame && <Unit symbol={frame.quote.symbol} logo={frame.quote.logo} size={10} className="text-[10px] font-normal text-ink-3" />}
          </span>
          {pnl && (
            <span className={cn("block text-xs num", pnlTone || "text-ink-3")}>
              {Math.abs(pnl.pnl) < 0.005 ? "0.00" : signedQuote(pnl.pnl)} PnL
            </span>
          )}
        </span>
        <span className="hidden min-w-0 lg:flex">
          <RuleChips rules={rules} v={v} mine={mine} />
        </span>
        <ChevronRightIcon className="size-4 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5" aria-hidden />
      </div>
    </Link>
  );
}

/** A position that was re-ranged or moved: it points to what replaced it. */
export function ReplacedRow({ p, chain }: { p: IndexedPosition; chain: ChainConfig | undefined }) {
  return (
    <Link
      href={`/positions/v4/${chain?.key ?? "base"}/${p.replacedBy}`}
      className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-ink-2 hover:bg-muted/40 focus-visible:bg-muted/50 focus-visible:outline-none"
    >
      <span className="font-mono">#{p.tokenId}</span>
      <span className="flex items-center gap-1.5">
        Re-ranged into <span className="font-mono text-signal-ink">#{p.replacedBy}</span> <ArrowRightIcon className="size-3.5" />
      </span>
    </Link>
  );
}

export { chainById };
