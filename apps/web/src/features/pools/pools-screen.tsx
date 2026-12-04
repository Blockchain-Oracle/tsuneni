"use client";
// Pools (the app spec § Pools): every pool Tsuneni watches in this mode, both chains, with its price, TVL, volume,
// fees and fee APR for a window, how many live rules watch it, and a way to open a position in it. Filters and the
// window live in the URL. The price is read live from the chain, so a row still says something while the index
// catches up (`pool-stats-unavailable`).

import { useQuery } from "@tanstack/react-query";
import { ChevronRightIcon, PlusIcon, SearchIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { TokenPair } from "@/components/marks/token-pair";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { usePoolPrice } from "@/features/data/hooks";
import { pct, price as fmtPrice, quoteValue } from "@/lib/format";
import { indexer, type PoolStats, type PoolWindowKey } from "@/lib/indexer";
import { cn } from "@/lib/utils";
import { type ChainConfig, chainList, IS_TESTNET, MODE_NAME, type Pool, POOL_TAG } from "@/modes/testnet";
import { historyNote, knownPools, poolView, span, WINDOW_LABEL, WINDOW_S, windowLabel } from "./pool-stats";
import { TapTip } from "@/components/marks/info-tip";

// one fixed template for the header and every row (each is its own grid): no `auto` column, or they drift apart
export const POOL_GRID = "lg:grid-cols-[minmax(12rem,1.4fr)_6rem_6.5rem_9rem_5.5rem_8.5rem_3.5rem_9rem]";
const WINDOWS: PoolWindowKey[] = ["1d", "1w", "1m"];

export function PoolsScreen() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const net = params.get("chain") ?? "all";
  const window = (WINDOWS.includes(params.get("w") as PoolWindowKey) ? params.get("w") : "1w") as PoolWindowKey;
  const q = params.get("q") ?? "";
  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (v == null || v === "" || (k === "chain" && v === "all") || (k === "w" && v === "1w")) next.delete(k);
    else next.set(k, v);
    router.replace(next.size ? `${pathname}?${next}` : pathname, { scroll: false });
  };

  const stats = useQuery({ queryKey: ["pools"], queryFn: indexer.pools, refetchInterval: 20_000 });
  // how much history the window's figures stand on (the oldest pool's): "last 3 h" until the index holds the whole window
  const firstSeen = Math.min(...(stats.data?.pools ?? []).map((p) => (p.historySince ? Number(p.historySince) : Infinity)));
  const covered = stats.data && Number.isFinite(firstSeen) ? Math.min(WINDOW_S[window], Math.max(0, stats.data.now - firstSeen)) : 0;
  const statsFor = (c: ChainConfig, p: Pool) => stats.data?.pools.find((s) => s.chainId === c.id && s.poolId.toLowerCase() === p.id.toLowerCase()) ?? null;

  const rows = chainList
    .filter((c) => net === "all" || c.key === net)
    .flatMap((c) => knownPools(c).map((p) => ({ chain: c, pool: p })))
    .filter(({ chain, pool }) => {
      const s = q.trim().toLowerCase();
      return !s || `${pool.label} ${chain.name} ${chain.key}`.toLowerCase().includes(s);
    });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Pools</h1>
          <p className="mt-1 max-w-[62ch] text-sm text-ink-2">
            Uniswap v4 pools on {chainList.map((c) => c.name).join(" and ")}, the chains Tsuneni runs on, valued in USDC. Add liquidity with rules, and they keep it in range or exit at your price for you.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-auto">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-3" aria-hidden />
            <Input aria-label="Search pools" placeholder="Token, fee or chain" value={q} onChange={(e) => setParam("q", e.target.value)} className="h-8 w-full pl-8 text-sm sm:w-44" />
          </div>
          <ToggleGroup type="single" variant="outline" size="sm" value={net} onValueChange={(v) => v && setParam("chain", v)} aria-label="Network">
            <ToggleGroupItem value="all">All chains</ToggleGroupItem>
            {chainList.map((c) => (
              <ToggleGroupItem key={c.key} value={c.key}>
                {c.name.replace(" Sepolia", "")}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <ToggleGroup type="single" variant="outline" size="sm" value={window} onValueChange={(v) => v && setParam("w", v)} aria-label="Window">
            {WINDOWS.map((w) => (
              <ToggleGroupItem key={w} value={w}>
                {WINDOW_LABEL[w]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      </div>

      {!stats.isError && historyNote(window, covered) && <p className="-mb-3 text-xs text-ink-3">{historyNote(window, covered)}</p>}
      {stats.isError && (
        <Alert>
          <AlertDescription>Pool stats are unavailable right now (the index isn&apos;t answering). Prices still come from the chain; the other columns show —.</AlertDescription>
        </Alert>
      )}

      <div className="overflow-hidden rounded-lg border bg-card">
        <div className={cn("hidden gap-x-4 border-b px-4 py-2.5 text-[11px] font-medium tracking-wide text-ink-3 uppercase lg:grid", POOL_GRID)}>
          <span>Pool</span>
          <span className="text-right">Price</span>
          <span className="text-right">TVL</span>
          <span className="text-right whitespace-nowrap">Volume · {windowLabel(window, covered)}</span>
          <span className="text-right">Fees</span>
          <span className="text-right">Fee APR</span>
          <span className="text-right">Rules</span>
          <span />
        </div>
        {rows.length === 0 ? (
          <Empty className="py-10">
            <EmptyHeader>
              <EmptyTitle>No pools match</EmptyTitle>
              <EmptyDescription>
                <button type="button" className="text-signal hover:underline" onClick={() => router.replace(pathname)}>
                  Clear filters
                </button>
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="divide-y">
            {rows.map(({ chain, pool }) => (
              <PoolRow key={`${chain.id}-${pool.id}`} chain={chain} pool={pool} stats={statsFor(chain, pool)} loading={stats.isLoading} window={window} now={stats.data?.now ?? 0} covered={covered} />
            ))}
          </ul>
        )}
      </div>
      {/* how the figures are counted: in full from 1024 px, one tap away on a phone (the same words) */}
      <p className="hidden text-xs text-ink-3 lg:block">{HOW}</p>
      <p className="text-xs text-ink-3 lg:hidden">
        <TapTip label="How these figures are counted" tip={HOW} className="underline decoration-dotted underline-offset-4">
          How these figures are counted
        </TapTip>
      </p>
    </div>
  );
}

const HOW = [
  "Volume and fees count each swap's input once, at today's price",
  IS_TESTNET ? "fees are what LPs keep (Testnet's protocol fee is 0)" : "fees are what LPs keep, after Uniswap's protocol fee",
  "fee APR: the fees in our history against today's TVL",
  ...(IS_TESTNET ? [] : ["TVL is read from the chain, so it counts liquidity added before our history starts"]),
].join(" · ");

/** `now`: the indexer's clock (seconds) when it answered, so history spans are measured where the stats were. */
function PoolRow({ chain, pool, stats, loading, window, now, covered }: { chain: ChainConfig; pool: Pool; stats: PoolStats | null; loading: boolean; window: PoolWindowKey; now: number; covered: number }) {
  const slot = usePoolPrice(chain.id, pool.id);
  const v = poolView(chain, pool, stats, window, now, slot.data?.tick);
  const href = `/pool/${chain.key}/${pool.id}`;
  const dash = <span className="text-ink-3">—</span>;
  const cell = (x: number | null) => (loading ? <Skeleton className="ml-auto h-4 w-14" /> : x == null ? dash : quoteValue(x));
  return (
    <li className={cn("group relative grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-muted/40", POOL_GRID)}>
      <Link href={href} className="flex min-w-0 items-center gap-3 outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset">
        <TokenPair base={v.frame.base} quote={v.frame.quote} chain={chain} size={26} />
        <span className="min-w-0">
          <span className="block truncate font-medium">
            {v.frame.base.symbol}/{v.frame.quote.symbol} <span className="font-normal text-ink-3 num">{v.fee}</span>
          </span>
          <span className="block text-xs text-ink-3">
            {chain.name} · {POOL_TAG}
          </span>
        </span>
      </Link>
      <span className="text-right text-sm num">
        {v.price != null ? fmtPrice(v.price) : dash}
        <span className="block text-[11px] text-ink-3 lg:hidden">TVL {v.tvl != null ? quoteValue(v.tvl) : "—"}</span>
      </span>
      <span className="hidden text-right text-sm num lg:block">{cell(v.tvl)}</span>
      <span className="hidden text-right text-sm num lg:block">{cell(v.volume)}</span>
      <span className="hidden text-right text-sm text-ink-2 num lg:block">{cell(v.fees)}</span>
      <span className="hidden text-right text-sm num lg:block">
        {loading ? (
          <Skeleton className="ml-auto h-4 w-10" />
        ) : v.apr != null ? (
          <Tooltip>
            <TooltipTrigger className="relative z-10 cursor-help underline decoration-dotted underline-offset-4">{pct(v.apr)}</TooltipTrigger>
            <TooltipContent>Estimated from {span(v.covered)} of fees</TooltipContent>
          </Tooltip>
        ) : (
          // the reason in words, not only on hover: "under a day of history"
          <span className="text-ink-3">
            —<span className="block text-[11px] leading-tight">{v.aprWhy}</span>
          </span>
        )}
      </span>
      <span className="hidden text-right text-sm num lg:block">{v.rules ?? (loading ? "" : "—")}</span>
      <span className="col-span-2 flex items-center justify-between gap-2 lg:col-span-1 lg:justify-end">
        <span className="text-xs text-ink-3 num lg:hidden">
          {v.volume != null ? `${quoteValue(v.volume)} volume · ${v.fees != null ? `${quoteValue(v.fees)} fees · ` : ""}${windowLabel(window, covered)}` : ""}
          {v.apr != null ? ` · APR ${pct(v.apr)}` : ""}
          {v.rules ? ` · ${v.rules} rule${v.rules === 1 ? "" : "s"}` : ""}
        </span>
        <span className="flex items-center gap-2">
          {/* one button per row is a wall of them on a desktop: it shows on the row you point at (always on touch) */}
          <Button
            asChild
            size="sm"
            variant="outline"
            className="relative z-10 transition-opacity focus-visible:opacity-100 [@media(hover:hover)]:lg:opacity-0 [@media(hover:hover)]:lg:group-hover:opacity-100 [@media(hover:hover)]:lg:group-focus-within:opacity-100"
          >
            <Link href={`${href}?create=1`}>
              <PlusIcon data-icon="inline-start" /> Add liquidity
            </Link>
          </Button>
          <ChevronRightIcon className="hidden size-4 text-ink-3 transition-transform group-hover:translate-x-0.5 lg:block" aria-hidden />
        </span>
      </span>
    </li>
  );
}
