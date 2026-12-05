"use client";
// Explore · Tokens: the reference's token table (#, Token, Price, 1H, 1D, FDV, Volume, 1D chart), one row per token
// and chain. Prices come from the pool each chain's ETH price is read from; USDC is the unit, so it reads 1 and flat.
// FDV has no meaning for test tokens, so that column is the token's value locked in the pools we watch. A row opens
// the token.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { TokenMark } from "@/components/marks/token-pair";
import { price as fmtPrice, toNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { chainList, IS_TESTNET } from "@/modes/testnet";
import { type ChainToken, pricePool, tokenHref, tokensOf } from "@/features/tokens/tokens";
import { type PoolEntry, useDayPrices } from "./explore-data";
import { HeadCell, Move, pinnedCell, rowClass, type Sort, Sparkline, TableFrame, TableRow, TableState } from "./explore-table";
import { money, moveOf, unitNote } from "./money";

type Key = "price" | "h1" | "d1" | "tvl" | "volume";
const GRID = "grid-cols-[minmax(11rem,1fr)_6.5rem_5.5rem_5.5rem_6.5rem_6.5rem_5rem] lg:grid-cols-[2rem_minmax(12rem,1fr)_6.5rem_5.5rem_5.5rem_6.5rem_6.5rem_5rem]";

type TokenRow = ChainToken & { price: number | null; h1: number | null; d1: number | null; tvl: number | null; volume: number | null; line: number[] };

export function useTokenRows(entries: PoolEntry[], net: string) {
  const days = useDayPrices();
  const rows: TokenRow[] = chainList.flatMap((chain, ci) => {
    if (net !== "all" && chain.key !== net) return [];
    const pp = pricePool(chain);
    const live = entries.find((e) => e.chain.id === chain.id && e.pool.id.toLowerCase() === pp?.id.toLowerCase())?.day.price ?? null;
    const closes = days[ci]?.data?.closes.map((c) => c.price) ?? [];
    const ethPrice = live ?? closes.at(-1) ?? null;
    const onChain = entries.filter((e) => e.chain.id === chain.id);
    return tokensOf(chain).map((t) => {
      const stable = !!t.token.stable;
      const addr = t.token.address.toLowerCase();
      const pools = onChain.filter((e) => [e.pool.key.currency0, e.pool.key.currency1].some((c) => c.toLowerCase() === addr));
      const price = stable ? 1 : ethPrice;
      // the token's own side of each pool it trades in, at its price; unknown (—), never 0, while the index can't say
      const tvl = pools.some((e) => e.stats) && price != null
        ? pools.reduce((sum, e) => {
            if (!e.stats) return sum;
            const raw = e.pool.key.currency0.toLowerCase() === addr ? e.stats.tvl0 : e.stats.tvl1;
            return sum + toNumber(raw, t.token.decimals) * price;
          }, 0)
        : null;
      const volume = pools.length && pools.some((e) => e.day.volume != null) ? pools.reduce((s, e) => s + (e.day.volume ?? 0), 0) : null;
      return {
        ...t,
        price,
        h1: stable ? 0 : moveOf(ethPrice, closes.at(-2)),
        d1: stable ? 0 : moveOf(ethPrice, closes[0]),
        tvl,
        volume,
        line: stable ? (closes.length ? closes.map(() => 1) : []) : ethPrice != null && closes.length ? [...closes.slice(0, -1), ethPrice] : closes,
      };
    });
  });
  return { rows, loading: days.some((d) => d.isPending), error: days.every((d) => d.isError) };
}

export function TokensTable({ entries, net, q, statsLoading, onRetry }: { entries: PoolEntry[]; net: string; q: string; statsLoading: boolean; onRetry: () => void }) {
  const [sort, setSort] = useState<Sort<Key>>({ key: "volume", asc: false });
  const router = useRouter();
  const { rows: all, loading, error } = useTokenRows(entries, net);
  const s = q.trim().toLowerCase();
  const rows = all
    .filter((r) => !s || `${r.token.symbol} ${r.token.name} ${r.chain.name}`.toLowerCase().includes(s))
    .sort((a, b) => (sort.asc ? 1 : -1) * ((a[sort.key] ?? -Infinity) - (b[sort.key] ?? -Infinity)) || a.chain.id - b.chain.id);
  const head = (
    <>
      <span className="hidden lg:block">#</span>
      <span className={cn("text-left", pinnedCell, "bg-surface2 md:bg-transparent")}>Token</span>
      <HeadCell
        label={`Price${unitNote()}`}
        k="price"
        sort={sort}
        onSort={setSort}
        tip={IS_TESTNET ? "Each chain's test pool price: test tokens, moved only by trades in the pool, so not ETH's market price. Mainnet shows the real pools." : undefined}
      />
      <HeadCell label="1H" k="h1" sort={sort} onSort={setSort} />
      <HeadCell label="1D" k="d1" sort={sort} onSort={setSort} />
      <HeadCell label="TVL" k="tvl" sort={sort} onSort={setSort} tip="The token's value locked in the pools Tsuneni watches, at its chain's main pool price today (the strip above values each pool at its own)" />
      <HeadCell label="Volume" k="volume" sort={sort} onSort={setSort} tip="A day's swaps in the pools this token trades in, at today's price" />
      <span className="text-right">1D chart</span>
    </>
  );
  const waiting = (statsLoading || loading) && !all.some((r) => r.price != null);
  return (
    <TableFrame grid={GRID} minWidth={820} head={head}>
      {waiting ? (
        <TableState grid={GRID} cols={8} state={error ? "error" : "loading"} onRetry={onRetry} />
      ) : rows.length === 0 ? (
        <TableState grid={GRID} cols={8} state="empty" empty={s ? `No tokens match "${q}"` : undefined} />
      ) : (
        rows.map((r, i) => {
          const href = tokenHref(r);
          return (
            <TableRow
              key={`${r.chain.id}-${r.key}`}
             
              onClick={(ev) => {
                if (!(ev.target as HTMLElement).closest("a,button")) router.push(href);
              }}
              className={cn(rowClass(GRID), "cursor-pointer")}
            >
              <span className="hidden text-neutral2 num lg:block">{i + 1}</span>
              <Link href={href} className={cn("flex min-w-0 items-center gap-3 outline-none focus-visible:underline", pinnedCell)}>
                <TokenMark token={r.token} chain={r.chain} />
                <span className="min-w-0">
                  <span className="block truncate">{r.native ? "Ether" : r.token.name}</span>
                  <span className="block truncate text-sm text-neutral2">{r.token.symbol}</span>
                </span>
              </Link>
              <span className="text-right num">{r.price == null ? <span className="text-neutral3">—</span> : r.token.stable ? money(1) : IS_TESTNET ? fmtPrice(r.price) : money(r.price, { compact: false })}</span>
              <Move value={r.h1} />
              <Move value={r.d1} />
              <span className="text-right num">{r.tvl == null ? <NoPool symbol={r.token.symbol} /> : money(r.tvl)}</span>
              <span className="text-right num">{r.volume == null ? <NoPool symbol={r.token.symbol} /> : money(r.volume)}</span>
              <span className="flex justify-end">
                <Sparkline points={r.line} />
              </span>
            </TableRow>
          );
        })
      )}
    </TableFrame>
  );
}

/** Native ETH on Testnet trades as WETH in our pools: its own TVL and volume are none, said rather than zero. */
function NoPool({ symbol }: { symbol: string }) {
  return (
    <span className="text-neutral3" title={symbol === "ETH" ? "Trades as WETH in our pools" : "Not in our pools"}>
      —
    </span>
  );
}
