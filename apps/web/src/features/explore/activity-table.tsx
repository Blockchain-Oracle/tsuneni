"use client";
// Explore · Activity: every action a rule took, newest first, as the Transactions tab lists swaps. Over it three
// figures (wallets with a rule watching, actions in the last day, how long nine loops in ten take); each row says what happened (its word opens the story on hover, its rule opens the proof), how long the
// swap took to become the action, whose wallet, and its three transactions on their explorers. Pages load as the list
// nears its end. Mainnet before its first action says so and points at the rules waiting.

import { useInfiniteQuery } from "@tanstack/react-query";
import { ArrowUpRightIcon, InfoIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { type ReactNode, useEffect, useRef } from "react";
import { getAddress } from "viem";
import { legNames } from "@/components/marks/stopwatch";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { ChainBadge } from "@/components/marks/token-pair";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { actionLine, shortTime } from "@/features/notifications/inbox";
import { knownPools } from "@/features/pools/pool-stats";
import { ActionHover } from "@/features/ticket/action-hover";
import { useNow } from "@/hooks/use-now";
import { latency, shortHash } from "@/lib/format";
import { type ActivityRow, type ActivityStats, indexer } from "@/lib/indexer";
import { cn } from "@/lib/utils";
import { chainById, MODE_NAME } from "@/modes/testnet";
import { rowClass, TableFrame, TableRow, TableState } from "./explore-table";

const PAGE = 30;
const GRID = "grid-cols-[3.5rem_minmax(17rem,1.7fr)_4.5rem_7.5rem_minmax(15.5rem,1fr)]";

/** The pool an action happened in, by its rule (where it acts, else where it watches). */
function poolOf(a: ActivityRow) {
  const chain = chainById(a.chainId);
  const id = (a.rule?.actionPool ?? a.rule?.triggerPool)?.toLowerCase();
  return chain && id ? knownPools(chain).find((p) => p.id.toLowerCase() === id) : undefined;
}

export function useActivity(chainId?: number) {
  return useInfiniteQuery({
    queryKey: ["activity", chainId ?? 0],
    queryFn: ({ pageParam }) => indexer.activity({ chainId, before: pageParam, limit: PAGE }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next,
    refetchInterval: 15_000,
  });
}

/** The figures over the list, in Explore's strip. The median loop and the polling bot sit in the strip at the top of
 *  Explore, a scroll above; these add who and how many, and how slow the slow ones are. */
export function ActivityFigures({ stats, loading }: { stats: ActivityStats | undefined; loading: boolean }) {
  const items: { label: string; value: string; sub: ReactNode; tip: string }[] = [
    { label: "Wallets with rules", value: stats ? stats.walletsWithRules.toLocaleString("en-US") : "—", sub: stats ? `${stats.rulesWatching.toLocaleString("en-US")} rules watching` : "", tip: "Wallets with at least one rule the Watcher is watching right now" },
    { label: "Actions today", value: stats ? stats.actionsToday.toLocaleString("en-US") : "—", sub: stats ? `${stats.actionsTotal.toLocaleString("en-US")} since the start` : "", tip: "Actions rules took in the last 24 hours, each from a Reactive reaction" },
    { label: "9 in 10 within", value: stats?.p90Ms != null ? latency(stats.p90Ms, "ms") : "—", sub: stats?.loops ? `over ${stats.loops.toLocaleString("en-US")} timed loops, every chain` : "no loop yet", tip: "From the swap that set a rule off to its action landing: nine loops in ten took this long or less" },
  ];
  return (
    <div className="flex w-full">
      {items.map((s, i) => (
        <div key={s.label} className={cn("flex min-h-[60px] min-w-0 flex-1 flex-col gap-1", i > 0 && "border-l border-surface3 pl-6 below-641:pl-4", i >= 2 && "max-md:hidden")}>
          <span className="flex items-center gap-1 text-xs text-neutral2">
            {s.label}
            <Tooltip>
              <TooltipTrigger aria-label={`About ${s.label}`} className="text-neutral3 hover:text-neutral2">
                <InfoIcon className="size-3" />
              </TooltipTrigger>
              <TooltipContent className="max-w-60">{s.tip}</TooltipContent>
            </Tooltip>
          </span>
          {loading ? <Skeleton className="h-6 w-20" /> : <span className="truncate text-lg leading-6 font-normal num">{s.value}</span>}
          <span className="min-h-4 truncate text-xs text-neutral2">{loading ? <Skeleton className="h-3 w-16" /> : s.sub}</span>
        </div>
      ))}
    </div>
  );
}

/** The three transactions of a loop, each on its own explorer: "Swap ↗ · Reaction ↗ · Callback ↗". */
function Legs({ a }: { a: ActivityRow }) {
  const first = legNames(a.proof?.originKind)[0]!;
  const legs: [string, string | null][] = [
    [first[0]!.toUpperCase() + first.slice(1), a.links.origin],
    ["Reaction", a.links.reactive],
    ["Callback", a.links.callback],
  ];
  return (
    <span className="flex items-center justify-end gap-3 text-sm whitespace-nowrap">
      {legs.map(([name, href]) =>
        href ? (
          <a key={name} href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-neutral2 hover:text-neutral1" aria-label={`${name} transaction on its explorer`}>
            {name}
            <ArrowUpRightIcon className="size-3.5" aria-hidden />
          </a>
        ) : (
          <span key={name} className="text-neutral3" title="Not indexed yet">
            {name}
          </span>
        ),
      )}
    </span>
  );
}

export function ActivityTable({ chainId }: { chainId?: number }) {
  const q = useActivity(chainId);
  const now = useNow();
  const params = useSearchParams();
  const path = usePathname();
  const seen = new Set<string>();
  const rows = (q.data?.pages.flatMap((p) => p.rows) ?? []).filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
  const stats = q.data?.pages[0]?.stats;

  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = end.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && q.hasNextPage && !q.isFetchingNextPage && q.fetchNextPage(), { rootMargin: "50px" });
    io.observe(el);
    return () => io.disconnect();
  }, [q]);

  const proofHref = (id: string) => {
    const next = new URLSearchParams(params.toString());
    next.set("action", id);
    return `${path}?${next}`;
  };
  const head = (
    <>
      <span>Time</span>
      <span>What happened</span>
      <Tooltip>
        <TooltipTrigger className="justify-self-end text-right outline-none hover:text-neutral1 focus-visible:outline-1 focus-visible:outline-neutral2">Took</TooltipTrigger>
        <TooltipContent className="max-w-56">From the swap that set the rule off to its action landing</TooltipContent>
      </Tooltip>
      <span className="text-right">Wallet</span>
      <span className="text-right">Transactions</span>
    </>
  );
  return (
    <div className="flex flex-col gap-8">
      <ActivityFigures stats={stats} loading={q.isPending} />
      <TableFrame grid={GRID} minWidth={880} head={head}>
        {q.isPending ? (
          <TableState grid={GRID} cols={5} state="loading" />
        ) : q.isError && !q.data ? (
          <TableState grid={GRID} cols={5} state="error" onRetry={() => q.refetch()} />
        ) : rows.length === 0 ? (
          <TableState
            grid={GRID}
            cols={5}
            state="empty"
            empty={
              stats?.rulesWatching
                ? `No rule has acted on ${MODE_NAME} yet. ${stats.rulesWatching.toLocaleString("en-US")} ${stats.rulesWatching === 1 ? "rule is" : "rules are"} watching; the first action shows here about a second after its swap.`
                : `No rule has acted on ${MODE_NAME} yet.`
            }
          />
        ) : (
          <>
            {rows.map((a) => {
              const chain = chainById(a.chainId);
              const l = actionLine(a, a.rule ?? undefined);
              const pool = poolOf(a);
              const wallet = a.owner ? getAddress(a.owner) : null;
              const ms = a.proof?.latencyMs ? Number(a.proof.latencyMs) : null;
              return (
                <TableRow key={a.id} className={cn(rowClass(GRID), "h-[64px]")}>
                  <span className="text-neutral1 num" title={a.callbackTimeMs ? new Date(Number(a.callbackTimeMs)).toLocaleString() : undefined}>
                    {now && a.callbackTimeMs ? shortTime(Number(a.callbackTimeMs), now) : ""}
                  </span>
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="relative flex size-9 shrink-0 items-center justify-center rounded-full bg-surface2">
                      <RuleGlyph kind={l.glyph} size={22} weight={1.9} />
                      {chain && <ChainBadge chain={chain} size={36} />}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate leading-5">
                        <ActionHover action={a} rule={a.rule ?? undefined} className={l.tone}>
                          {l.verb}
                        </ActionHover>
                        <span className="text-sm text-neutral2"> · {l.caption}</span>
                      </span>
                      <Link href={proofHref(a.id)} scroll={false} className="block truncate text-sm leading-5 text-neutral2 hover:text-neutral1">
                        {l.rule}
                        {pool ? ` · ${pool.label}` : ""}
                      </Link>
                    </span>
                  </span>
                  <span className={cn("text-right num", ms != null ? "text-success" : "text-neutral3")}>{ms != null ? latency(ms, a.proof?.precision) : "—"}</span>
                  <span className="text-right num">
                    {wallet ? (
                      <Link href={`/portfolio/${wallet}`} className="hover:text-neutral2">
                        {shortHash(wallet, 6, 4).replace("…", "...")}
                      </Link>
                    ) : (
                      <span className="text-neutral3">—</span>
                    )}
                  </span>
                  <Legs a={a} />
                </TableRow>
              );
            })}
            <div ref={end} />
            {q.isFetchingNextPage && (
              <div className={rowClass(GRID)} aria-label="Loading more">
                {Array.from({ length: 5 }, (_, i) => (
                  <Skeleton key={i} className={cn("h-4", i === 1 ? "w-48" : "ml-auto w-14", i === 0 && "ml-0 w-6")} />
                ))}
              </div>
            )}
          </>
        )}
      </TableFrame>
    </div>
  );
}
