"use client";
// Explore · Pools: the reference's pool table (#, Pool, TVL, 1D vol, 30D vol, 1D vol/TVL, Pool APR) with one column of
// ours, Rules: how many live rules watch the pool. A row opens the pool. Sorted by 1D volume, high to low, at first.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PairLogo } from "@/components/marks/token-pair";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { historyNote, span, WINDOW_S, windowLabel } from "@/features/pools/pool-stats";
import { pct } from "@/lib/format";
import { cn } from "@/lib/utils";
import { IS_TESTNET } from "@/modes/testnet";
import type { PoolEntry } from "./explore-data";
import { HeadCell, pinnedCell, rowClass, type Sort, TableFrame, TableRow, TableState } from "./explore-table";
import { money, unitNote } from "./money";

type Key = "tvl" | "vol1d" | "vol30d" | "volTvl" | "apr" | "rules";
const GRID = "grid-cols-[minmax(12rem,1fr)_repeat(5,6.5rem)_4.5rem] lg:grid-cols-[2rem_minmax(13rem,1fr)_repeat(5,6.5rem)_4.5rem]";
/** A token page's Pools tab, in its 744 px column: the reference drops 1D vol/TVL there; the rank goes too */
const COMPACT = "grid-cols-[minmax(10rem,1fr)_repeat(4,6rem)_3.5rem]";

const value = (e: PoolEntry, k: Key): number => {
  const v = { tvl: e.day.tvl, vol1d: e.day.volume, vol30d: e.month.volume, volTvl: e.volTvl, apr: e.day.apr, rules: e.day.rules }[k];
  return v ?? -Infinity;
};

export const poolHref = (e: Pick<PoolEntry, "chain" | "pool">) => `/explore/pools/${e.chain.key}/${e.pool.id}`;

export function PoolsTable({ entries, loading, error, onRetry, q, compact = false }: { entries: PoolEntry[]; loading: boolean; error: boolean; onRetry: () => void; q: string; compact?: boolean }) {
  const grid = compact ? COMPACT : GRID;
  const cols = compact ? 6 : 8;
  const [sort, setSort] = useState<Sort<Key>>({ key: "vol1d", asc: false });
  const router = useRouter();
  const s = q.trim().toLowerCase();
  const rows = entries
    .filter((e) => !s || `${e.day.frame.base.symbol}/${e.day.frame.quote.symbol} ${e.day.fee} ${e.tag ?? ""} ${e.chain.name}`.toLowerCase().includes(s))
    .sort((a, b) => (sort.asc ? 1 : -1) * (value(a, sort.key) - value(b, sort.key)));
  const covered1 = Math.max(0, ...entries.map((e) => e.day.covered));
  const covered30 = Math.max(0, ...entries.map((e) => e.month.covered));
  const short = (w: "1d" | "1m", c: number) => c > 0 && c < WINDOW_S[w];
  // an index younger than a day: the 30-day column would repeat the day's, so it waits for a second day
  const oneDay = covered30 > 0 && covered30 <= WINDOW_S["1d"];
  const head = (
    <>
      <span className={compact ? "hidden" : "hidden lg:block"}>#</span>
      <span className={cn("text-left", pinnedCell, "bg-surface2 md:bg-transparent")}>Pool</span>
      <HeadCell label={`TVL${unitNote()}`} k="tvl" sort={sort} onSort={setSort} tip="Total value locked: what the pool holds, at today's price" />
      <HeadCell
        label={short("1d", covered1) ? `Vol ${windowLabel("1d", covered1)}` : "1D vol"}
        k="vol1d"
        sort={sort}
        onSort={setSort}
        tip={historyNote("1d", covered1) ?? "Every swap in the last day, one side each, at today's price"}
      />
      <HeadCell
        label={short("1m", covered30) && !oneDay ? `Vol ${windowLabel("1m", covered30)}` : "30D vol"}
        k="vol30d"
        sort={sort}
        onSort={setSort}
        tip={oneDay ? `Our index holds ${span(covered30)} so far, all of it in the day's column. This one fills from the second day.` : (historyNote("1m", covered30) ?? "Every swap in the last 30 days, at today's price")}
      />
      {!compact && <HeadCell label="1D vol/TVL" k="volTvl" sort={sort} onSort={setSort} />}
      <HeadCell
        label="Pool APR"
        k="apr"
        sort={sort}
        onSort={setSort}
        tip={`Annualised from a day's fees against today's TVL${IS_TESTNET ? "" : ", after Uniswap's protocol fee"}`}
      />
      <HeadCell label="Rules" k="rules" sort={sort} onSort={setSort} tip="Live rules watching this pool, run by Reactive about a second after the swap that triggers them" />
    </>
  );
  return (
    <TableFrame grid={grid} minWidth={compact ? 712 : 860} head={head}>
      {loading && !entries.some((e) => e.stats) ? (
        <TableState grid={grid} cols={cols} state={error ? "error" : "loading"} onRetry={onRetry} />
      ) : rows.length === 0 ? (
        <TableState grid={grid} cols={cols} state="empty" empty={s ? `No pools match "${q}"` : undefined} />
      ) : (
        rows.map((e, i) => {
          const href = poolHref(e);
          return (
            <TableRow
              key={`${e.chain.id}-${e.pool.id}`}
             
              onClick={(ev) => {
                if (!(ev.target as HTMLElement).closest("a,button")) router.push(href);
              }}
              className={cn(rowClass(grid), "cursor-pointer")}
            >
              <span className={cn("hidden text-neutral2 num", !compact && "lg:block")}>{i + 1}</span>
              <Link href={href} className={cn("flex min-w-0 items-center gap-3 outline-none focus-visible:underline", pinnedCell)}>
                <PairLogo base={e.day.frame.base} quote={e.day.frame.quote} chain={e.chain} />
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="truncate">
                      {e.day.frame.base.symbol}/{e.day.frame.quote.symbol}
                    </span>
                    {e.tag && <span className="shrink-0 rounded-md border border-surface3 px-1.5 text-xs leading-[18px] text-neutral2">{e.tag}</span>}
                  </span>
                  <span className="block truncate text-sm text-neutral2 num">v4 · {e.day.fee}</span>
                </span>
              </Link>
              <Cell v={e.day.tvl} loading={!e.stats && loading} />
              <Cell v={e.day.volume} loading={!e.stats && loading} />
              <Cell v={oneDay ? null : e.month.volume} loading={!e.stats && loading} />
              {!compact && <span className="text-right num">{e.volTvl == null ? <Dash /> : e.volTvl.toFixed(2)}</span>}
              <span className="text-right num">
                {e.day.apr != null ? (
                  pct(e.day.apr)
                ) : (
                  <Tooltip>
                    <TooltipTrigger className="cursor-help text-neutral3">—</TooltipTrigger>
                    <TooltipContent>{e.day.aprWhy === "under a day of history" ? `Our index holds ${span(e.day.covered)} of this pool so far` : (e.day.aprWhy ?? "Not known yet")}</TooltipContent>
                  </Tooltip>
                )}
              </span>
              <span className="text-right num">{e.day.rules ?? <Dash />}</span>
            </TableRow>
          );
        })
      )}
    </TableFrame>
  );
}

const Dash = () => <span className="text-neutral3">—</span>;

function Cell({ v, loading }: { v: number | null; loading: boolean }) {
  return <span className="text-right num">{loading ? <span className="ml-auto block h-4 w-14 animate-pulse rounded bg-surface3" /> : v == null ? <Dash /> : money(v)}</span>;
}
