"use client";
// The top of Explore, as the reference stacks it: five figures in a strip (two on a phone), then a shelf of four
// cards. Our figures are this mode's pools (1D volume, TVL, the rules watching them) and the measured loop against a
// polling bot. The shelf is "Rules acting now" in the trending shelf's place: the latest reactions anyone's rules got,
// each opening its proof (`?action=`, the sheet every page has).

import { useQuery } from "@tanstack/react-query";
import { InfoIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ChainBadge } from "@/components/marks/token-pair";
import { actionLine, shortTime } from "@/features/notifications/inbox";
import { windowLabel } from "@/features/pools/pool-stats";
import { useNow } from "@/hooks/use-now";
import { latency } from "@/lib/format";
import { indexer } from "@/lib/indexer";
import { cn } from "@/lib/utils";
import { chainById, IS_TESTNET, testnet } from "@/modes/testnet";
import type { PoolEntry } from "./explore-data";
import { totals } from "./explore-data";
import { Move } from "./explore-table";
import { money, moveOf } from "./money";

type Stat = { label: string; value: string; unit?: string; sub: ReactNode; tip?: string };

export function StatsStrip({ entries, now, loading }: { entries: PoolEntry[]; now: number; loading: boolean }) {
  const lat = useQuery({ queryKey: ["latency"], queryFn: indexer.latency, refetchInterval: 60_000 });
  const t = totals(entries, now);
  const b = testnet.chains.base.id;
  const loop = lat.data?.indexed.find((r) => r.pair.startsWith(`${b}->${b}`) && r.pair.includes("swap"));
  const loops = lat.data?.indexed.filter((r) => r.pair.includes("swap")).reduce((n, r) => n + r.samples, 0);
  // the bot ran on Testnet only (`/latency` serves the Testnet baseline in both modes): Mainnet leaves it out
  const bot = IS_TESTNET ? lat.data?.pairedWithBot : undefined;
  const unit = IS_TESTNET ? "USDC" : undefined;
  const today = (now: number | null, then: number | null, fallback: ReactNode) => {
    const m = moveOf(now, then);
    return m == null ? (
      <span className="text-neutral2">{fallback}</span>
    ) : (
      <>
        <Move value={m} className="text-xs" /> <span className="text-neutral1">today</span>
      </>
    );
  };
  const stats: Stat[] = [
    { label: "1D volume", value: money(t.volume), unit, sub: today(t.volume, t.volumeThen, windowLabel("1d", t.covered)), tip: "Every swap in the pools Tsuneni watches, one side each, at today's price" },
    { label: "TVL", value: money(t.tvl), unit, sub: today(t.tvl, t.tvlThen, "in our pools"), tip: "What the pools Tsuneni watches hold, each valued at its own pool's price today" },
    { label: "Rules live", value: t.rules.toLocaleString("en-US"), sub: <span className="text-neutral2">watching {entries.filter((e) => (e.stats?.rulesWatching ?? 0) > 0).length} pools</span> },
    { label: "Median loop", value: loop ? latency(loop.medianMs, loop.precision) : "—", sub: <span className="text-neutral2">{loops === 0 ? "no loop here yet" : `swap to action · ${loops?.toLocaleString("en-US") ?? "—"} loops`}</span>, tip: "From the swap that triggers a rule to its callback landing, measured on every loop" },
    ...(IS_TESTNET
      ? [{ label: "A polling bot", value: bot ? latency(bot.bot.medianMs, "ms") : "—", sub: <span className="text-neutral2">{bot ? `polling every ${bot.botPollMs / 1000} s, beside it` : "not measured yet"}</span>, tip: "The same orders, run by a bot that polls the chain, measured on the same swaps" }]
      : []),
  ];
  return (
    <div className="flex w-full">
      {stats.map((s, i) => (
        <div key={s.label} className={cn("flex min-h-[60px] min-w-0 flex-1 flex-col gap-1", i > 0 && "border-l border-surface3 pl-6", i >= 2 && "max-md:hidden", i >= 4 && "max-lg:hidden")}>
          <span className="flex items-center gap-1 text-xs text-neutral2">
            {s.label}
            {s.tip && (
              <Tooltip>
                <TooltipTrigger aria-label={`About ${s.label}`} className="text-neutral3 hover:text-neutral2">
                  <InfoIcon className="size-3" />
                </TooltipTrigger>
                <TooltipContent className="max-w-60">{s.tip}</TooltipContent>
              </Tooltip>
            )}
          </span>
          {loading && s.value === "—" ? (
            <Skeleton className="h-6 w-24" />
          ) : (
            <span className="truncate text-lg leading-6 font-normal num">
              {s.value}
              {s.unit && s.value !== "—" && <span className="text-sm text-neutral2"> {s.unit}</span>}
            </span>
          )}
          <span className="flex min-h-4 items-center gap-0.5 truncate text-xs">{loading ? <Skeleton className="h-3 w-16" /> : s.sub}</span>
        </div>
      ))}
    </div>
  );
}

/** "Rules acting now": four cards, each a reaction with its rule, chain, age and the seconds it took. */
export function ActingNow() {
  const q = useQuery({ queryKey: ["recent"], queryFn: indexer.recent, refetchInterval: 30_000 });
  const now = useNow();
  const params = useSearchParams();
  const path = usePathname();
  const hrefFor = (id: string) => {
    const next = new URLSearchParams(params.toString());
    next.set("action", id);
    return `${path}?${next}`;
  };
  const rows = (q.data ?? []).filter((a) => a.kind === "reactive" && a.proof?.latencyMs).slice(0, 4);
  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-1.5 text-lg leading-6 font-normal">
          Rules acting now
          <Tooltip>
            <TooltipTrigger aria-label="About this list" className="text-neutral3 hover:text-neutral2">
              <InfoIcon className="size-4" />
            </TooltipTrigger>
            <TooltipContent className="max-w-64">The latest reactions anyone&apos;s rules got, each about a second after the swap that set it off. Open one for its three transactions.</TooltipContent>
          </Tooltip>
        </h2>
        <Link href="/status" className="text-sm text-neutral2 hover:text-neutral1">
          View all
        </Link>
      </div>
      {/* four across only from 1280 px: at 1024 a quarter leaves the name about 100 px and cuts it mid-word */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {q.isPending
          ? Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-16 rounded-2xl" />)
          : rows.length === 0
            ? (
              <p className="col-span-full flex h-16 items-center rounded-2xl border border-surface3 px-4 text-sm text-neutral2">
                {q.isError ? "The index isn't answering right now." : "No rule has acted lately."}
              </p>
            )
            : rows.map((a) => {
                const chain = chainById(a.chainId);
                const l = actionLine(a, a.rule ?? undefined);
                return (
                  <Link
                    key={a.id}
                    href={hrefFor(a.id)}
                    scroll={false}
                    className="flex h-16 items-center gap-3 rounded-2xl border border-surface3 px-4 hover:bg-surface1-hovered focus-visible:outline-1 focus-visible:outline-neutral2"
                  >
                    <span className="relative flex size-10 shrink-0 items-center justify-center rounded-full bg-surface2">
                      <RuleGlyph kind={l.glyph} size={24} weight={1.9} />
                      {chain && <ChainBadge chain={chain} size={36} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      {/* the verb and its age on top, where there's room; the rule's name gets the second line to itself */}
                      <span className="block truncate text-base leading-5">
                        {l.verb}
                        {a.callbackTimeMs && now ? <span className="text-sm text-neutral2"> · {shortTime(Number(a.callbackTimeMs), now)}</span> : null}
                      </span>
                      <span className="block truncate text-sm leading-5 text-neutral2">{l.rule}</span>
                    </span>
                    <span className="shrink-0 text-base text-success num">{latency(Number(a.proof!.latencyMs), a.proof!.precision)}</span>
                  </Link>
                );
              })}
      </div>
    </section>
  );
}
