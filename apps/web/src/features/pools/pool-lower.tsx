"use client";
// Under the pool's chart, as the reference stacks it: "More pools" (cards that scroll sideways), then the tables.
// The reference has Transactions and, when you hold some, Positions; ours always lists every position open here
// (yours first) and adds Rules: every live rule watching this pool, whose they are, and when each last acted.

import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef } from "react";
import { getAddress } from "viem";
import { PairLogo } from "@/components/marks/token-pair";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { Skeleton } from "@/components/ui/skeleton";
import { Pager, usePaged } from "@/components/ui/pager";
import { rowClass, TableFrame, TableRow, TableState } from "@/features/explore/explore-table";
import type { PoolEntry } from "@/features/explore/explore-data";
import { poolHref } from "@/features/explore/pools-table";
import { TransactionsTable } from "@/features/explore/transactions-table";
import { useNow } from "@/hooks/use-now";
import { ago, price as fmtPrice, keepUnits, shortHash } from "@/lib/format";
import type { PoolData, RuleRow } from "@/lib/indexer";
import { type PriceFrame, priceAt, rangeAt } from "@/lib/price";
import { actsAt, glyphOf, stateLabel, stateOf, stateTone } from "@/lib/rules";
import { jobName } from "@/lib/words";
import { cn } from "@/lib/utils";
import type { ChainConfig } from "@/modes/testnet";
import { stable } from "./pool-chart-section";

/** Other pools in this mode, this chain's first: cards 216 px wide in a row that scrolls, with arrows on a desktop. */
export function RelatedPools({ entries, loading }: { entries: PoolEntry[]; loading: boolean }) {
  const strip = useRef<HTMLDivElement>(null);
  const by = (d: number) => strip.current?.scrollBy({ left: d * 228 * 2, behavior: "smooth" });
  return (
    <section className="flex flex-col gap-4" aria-label="More pools">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl leading-7 below-451:text-base below-451:leading-5">More pools</h2>
        {entries.length > 3 && (
          <div className="flex gap-1 max-md:hidden">
            <button type="button" onClick={() => by(-1)} aria-label="Previous pools" className="flex size-8 items-center justify-center rounded-full border border-surface3 text-neutral2 hover:bg-surface1-hovered hover:text-neutral1">
              <ChevronLeftIcon className="size-4" />
            </button>
            <button type="button" onClick={() => by(1)} aria-label="More pools" className="flex size-8 items-center justify-center rounded-full border border-surface3 text-neutral2 hover:bg-surface1-hovered hover:text-neutral1">
              <ChevronRightIcon className="size-4" />
            </button>
          </div>
        )}
      </div>
      <div ref={strip} className="relative -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:px-0 [&::-webkit-scrollbar]:hidden">
        {loading
          ? Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[104px] w-[216px] shrink-0 rounded-2xl" />)
          : entries.length === 0
            ? <p className="text-base text-neutral2">No pools found</p>
            : entries.map((e) => (
                <Link
                  key={`${e.chain.id}${e.pool.id}`}
                  href={poolHref(e)}
                  className="flex w-[216px] shrink-0 snap-start flex-col gap-3 rounded-2xl border border-surface3 bg-surface1 p-3 outline-none hover:bg-surface1-hovered focus-visible:outline-1 focus-visible:outline-neutral2"
                >
                  <span className="flex items-start justify-between gap-2">
                    <PairLogo base={e.day.frame.base} quote={e.day.frame.quote} chain={e.chain} size={36} />
                    <span className="flex overflow-hidden rounded-[4px] text-sm leading-5 text-neutral2 num">
                      <span className="bg-surface3 px-1.5">v4</span>
                      <span className="ml-0.5 bg-surface3 px-1.5">{e.day.fee}</span>
                    </span>
                  </span>
                  <span className="flex flex-col">
                    <span className="truncate text-base">
                      {e.day.frame.base.symbol}/{e.day.frame.quote.symbol}
                      {e.tag && <span className="text-neutral2"> · {e.tag}</span>}
                    </span>
                    <span className="truncate text-sm text-neutral2">
                      {stable(e.day.tvl)} TVL
                    </span>
                  </span>
                </Link>
              ))}
      </div>
    </section>
  );
}

export type PoolTable = "transactions" | "positions" | "rules";

const POS_GRID = "grid-cols-[minmax(7rem,1fr)_minmax(10rem,1.4fr)_7rem_minmax(6rem,1fr)_4rem]";
const RULE_GRID = "grid-cols-[minmax(10rem,1.3fr)_minmax(10rem,1.4fr)_7rem_6rem_minmax(6rem,1fr)_5rem]";

export function PoolTables({
  chain,
  poolId,
  shown,
  detail,
  loading,
  error,
  me,
  table,
  onTable,
  tick,
}: {
  chain: ChainConfig;
  poolId: string;
  shown: PriceFrame;
  detail: PoolData | undefined;
  loading: boolean;
  error: boolean;
  me: string | undefined;
  table: PoolTable;
  onTable: (t: PoolTable) => void;
  tick: number | undefined;
}) {
  const router = useRouter();
  const now = useNow();
  const mine = (owner: string | null) => !!me && !!owner && owner.toLowerCase() === me.toLowerCase();
  const positions = [...(detail?.positions ?? [])].sort((a, b) => Number(mine(b.owner)) - Number(mine(a.owner)));
  // /pool lists only the rules watching it (the indexer's one filter, which its Stats count reads too)
  const live = (detail?.rules ?? []).filter((r) => ["watching", "mirroring"].includes(stateOf(r)));
  const rules = [...live].sort((a, b) => Number(mine(b.owner)) - Number(mine(a.owner)));
  const rulesOn = (id: string) => live.filter((r) => r.tokenId === id).length;
  const nowPrice = tick != null ? priceAt(shown, tick) : null;
  // ten a page, as the Transactions tab: a busy pool's lists never run the page on
  const posPage = usePaged(positions, 10);
  const rulePage = usePaged(rules, 10);
  const tabs: { key: PoolTable; label: string }[] = [
    { key: "transactions", label: "Transactions" },
    { key: "positions", label: `Positions${detail ? ` (${positions.length})` : ""}` },
    { key: "rules", label: `Rules${detail ? ` (${rules.length})` : ""}` },
  ];
  const owner = (o: string | null) =>
    o ? (
      mine(o) ? (
        <span className="text-accent1-ink">You</span>
      ) : (
        <Link href={`/portfolio/${getAddress(o)}`} className="hover:text-neutral2 num">
          {shortHash(getAddress(o), 6, 4).replace("…", "...")}
        </Link>
      )
    ) : (
      <span className="text-neutral3">—</span>
    );
  return (
    <section id="pool-tables" className="flex scroll-mt-24 flex-col gap-6" aria-label="Activity in this pool">
      <div role="tablist" className="flex flex-wrap gap-x-4 gap-y-1">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={t.key === table}
            onClick={() => onTable(t.key)}
            className={cn("text-2xl leading-7 outline-none focus-visible:underline below-451:text-base below-451:leading-5", t.key === table ? "text-neutral1" : "text-neutral2 hover:text-neutral1")}
          >
            {t.label}
          </button>
        ))}
      </div>
      {table === "transactions" && <TransactionsTable chainId={chain.id} poolId={poolId} frame={shown} />}
      {table === "positions" && (
        <TableFrame
          grid={POS_GRID}
          minWidth={620}
          head={
            <>
              <span>Position</span>
              <span className="text-right">Range ({shown.quote.symbol})</span>
              <span className="text-right">Status</span>
              <span className="text-right">Owner</span>
              <span className="text-right">Rules</span>
            </>
          }
        >
          {loading ? (
            <TableState grid={POS_GRID} cols={5} state="loading" />
          ) : error && !detail ? (
            <TableState grid={POS_GRID} cols={5} state="error" />
          ) : positions.length === 0 ? (
            <TableState grid={POS_GRID} cols={5} state="empty" empty="No positions open in this pool" />
          ) : (
            posPage.rows.map((p) => {
              const [lo, hi] = p.lower != null && p.upper != null ? rangeAt(shown, p.lower, p.upper) : [null, null];
              const inRange = tick != null && p.lower != null && p.upper != null ? tick >= p.lower && tick < p.upper : null;
              const href = `/positions/v4/${chain.key}/${p.tokenId}`;
              return (
                <TableRow
                  key={p.tokenId}
                 
                  onClick={(ev) => !(ev.target as HTMLElement).closest("a,button") && router.push(href)}
                  className={cn(rowClass(POS_GRID), "cursor-pointer")}
                >
                  <Link href={href} className="num hover:text-neutral2">
                    #{p.tokenId}
                  </Link>
                  <span className="text-right num">{lo != null && hi != null ? `${fmtPrice(lo)} – ${fmtPrice(hi)}` : "—"}</span>
                  <span className={cn("flex items-center justify-end gap-1.5 text-sm", inRange == null ? "text-neutral3" : inRange ? "text-success" : "text-warning")}>
                    <span className="size-2 rounded-full bg-current" aria-hidden />
                    {inRange == null ? "—" : inRange ? "In range" : "Out of range"}
                  </span>
                  <span className="text-right">{owner(p.owner)}</span>
                  <span className="text-right num">{rulesOn(p.tokenId) || <span className="text-neutral3">0</span>}</span>
                </TableRow>
              );
            })
          )}
        </TableFrame>
      )}
      {table === "positions" && <Pager p={posPage} className="-mt-3" />}
      {table === "rules" && (
        <TableFrame
          grid={RULE_GRID}
          minWidth={760}
          head={
            <>
              <span>Rule</span>
              <span className="text-right">Acts at</span>
              <span className="text-right">State</span>
              <span className="text-right">Position</span>
              <span className="text-right">Owner</span>
              <span className="text-right">Last acted</span>
            </>
          }
        >
          {loading ? (
            <TableState grid={RULE_GRID} cols={6} state="loading" />
          ) : error && !detail ? (
            <TableState grid={RULE_GRID} cols={6} state="error" />
          ) : rules.length === 0 ? (
            <TableState grid={RULE_GRID} cols={6} state="empty" empty="No rules watch this pool" />
          ) : (
            rulePage.rows.map((r: RuleRow) => {
              const g = glyphOf(r, shown);
              const st = stateOf(r);
              const href = r.tokenId ? `/positions/v4/${chain.key}/${r.tokenId}` : null;
              return (
                <TableRow key={r.id} className={rowClass(RULE_GRID)}>
                  <span className="flex min-w-0 items-center gap-2">
                    <RuleGlyph kind={g} size={20} />
                    <span className="truncate">{jobName(r)}</span>
                  </span>
                  <span className="min-w-0 text-right text-sm text-neutral2 num">{keepUnits(actsAt(r, shown, nowPrice))}</span>
                  <span className={cn("text-right text-sm", { signal: "text-success", wait: "text-warning", down: "text-critical", muted: "text-neutral2" }[stateTone[st]])}>{stateLabel[st]}</span>
                  <span className="text-right num">
                    {href ? (
                      <Link href={href} className="hover:text-neutral2">
                        #{r.tokenId}
                      </Link>
                    ) : (
                      <span className="text-neutral3">—</span>
                    )}
                  </span>
                  <span className="text-right">{owner(r.owner)}</span>
                  <span className="text-right text-sm text-neutral2">{Number(r.lastAt) > 0 && now ? ago(Number(r.lastAt) * 1000, now) : "Not yet"}</span>
                </TableRow>
              );
            })
          )}
        </TableFrame>
      )}
      {table === "rules" && <Pager p={rulePage} className="-mt-3" />}
    </section>
  );
}
