"use client";
// A pool page's book, as an exchange's side panel: **Order book** (the liquidity waiting above and below the price,
// read as sell and buy orders) and **Trades** (the latest swaps, newest first: price, size, when; each row opens its
// transaction). It keeps one height whichever tab is open, so it never runs the page on; the full history is the
// Transactions table under the chart. Trades refetch every 10 s and a new one flashes as it lands on top.

import { useQuery } from "@tanstack/react-query";
import { ArrowUpRightIcon } from "lucide-react";
import { useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { TestPrice } from "@/features/ticket/test-price";
import { useNow } from "@/hooks/use-now";
import { toNumber } from "@/lib/format";
import { indexer } from "@/lib/indexer";
import { type PriceFrame, priceAt } from "@/lib/price";
import { cn } from "@/lib/utils";
import { type ChainConfig, explorerTx } from "@/modes/testnet";
import type { Depth } from "./depth";
import { colDp, fixed, OrderBook, priceDp } from "./pool-charts";

const TRADES = 18;

/** A trade's time as an exchange's tape shows it: the clock today ("13:02:11"), the date and minute before ("4 Dec 13:02"). */
function when(sec: number, now: number) {
  const d = new Date(sec * 1000);
  if (d.toDateString() === new Date(now).toDateString()) return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false })}`;
}

export function BookPanel({ chain, poolId, frame, fee, depth, onAll }: { chain: ChainConfig; poolId: string; frame: PriceFrame; fee: string; depth: Depth | null; onAll: () => void }) {
  const [tab, setTab] = useState<"book" | "trades">("book");
  const now = useNow();
  const q = useQuery({
    queryKey: ["pool-trades", chain.id, poolId],
    queryFn: () => indexer.transactions({ chainId: chain.id, poolId, limit: 40 }),
    refetchInterval: 10_000,
  });
  const trades = (q.data ?? []).filter((r) => r.type === "swap").slice(0, TRADES);
  // a trade in the last minute marks the tab live
  const recent = !!now && trades.some((r) => now / 1000 - Number(r.time) < 60);
  // one count of decimals for the price column, as the book keeps
  const pxOf = (r: (typeof trades)[number]) => {
    const a0 = toNumber(r.amount0, frame.dec0);
    const a1 = toNumber(r.amount1, frame.dec1);
    const b = Math.abs(frame.inverted ? a1 : a0);
    const q = Math.abs(frame.inverted ? a0 : a1);
    return b > 0 ? q / b : priceAt(frame, r.tick);
  };
  const dpPx = priceDp(trades.map(pxOf));
  // and one for the amounts, in the book's notation (plain zeros, never a subscript)
  const dpAmt = colDp(trades.map((r) => Math.abs(toNumber(frame.inverted ? r.amount1 : r.amount0, frame.inverted ? frame.dec1 : frame.dec0))));

  const tabButton = (key: "book" | "trades", label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === key}
      onClick={() => setTab(key)}
      className={cn(
        "flex items-center gap-1.5 text-sm outline-none focus-visible:outline-1 focus-visible:outline-neutral2",
        tab === key ? "text-neutral1" : "text-neutral2 hover:text-neutral1",
      )}
    >
      {label}
      {key === "trades" && recent && <span className="size-1.5 animate-pulse rounded-full bg-success" aria-label="new in the last minute" />}
    </button>
  );

  return (
    <section className="flex h-[580px] flex-col overflow-hidden rounded-2xl border border-surface3" aria-label="Order book and trades">
      <div className="flex items-center gap-4 border-b border-surface3 px-3 py-2.5">
        <div role="tablist" className="flex items-center gap-4">
          {tabButton("book", "Order book")}
          {tabButton("trades", "Trades")}
        </div>
        {/* both tabs show the test pool's own price: one mark says so (Testnet only) */}
        <TestPrice className="ml-auto" />
      </div>
      {tab === "book" ? (
        depth ? (
          <OrderBook depth={depth} frame={frame} fee={fee} levels={8} bare />
        ) : (
          <div className="flex flex-col gap-1.5 p-3">
            {Array.from({ length: 12 }, (_, i) => (
              <Skeleton key={i} className="h-5 w-full" />
            ))}
          </div>
        )
      ) : (
        <div className="flex min-h-0 flex-1 flex-col py-2">
          <div className="grid grid-cols-[1fr_auto_6.5rem] gap-4 px-3 pb-1 text-xs text-neutral2">
            <span>Price ({frame.quote.symbol})</span>
            <span className="w-24 text-right">Amount ({frame.base.symbol})</span>
            <span className="text-right">Time</span>
          </div>
          {q.isPending ? (
            <div className="flex flex-col gap-1.5 px-3 pt-1">
              {Array.from({ length: 12 }, (_, i) => (
                <Skeleton key={i} className="h-5 w-full" />
              ))}
            </div>
          ) : q.isError && !q.data ? (
            <p className="px-3 py-6 text-center text-sm text-neutral2">
              Trades can&apos;t load right now.{" "}
              <button type="button" onClick={() => q.refetch()} className="text-neutral1 underline-offset-2 hover:underline">
                Try again
              </button>
            </p>
          ) : trades.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-neutral2">No trades in this pool yet</p>
          ) : (
            <ul className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {trades.map((r) => {
                const a0 = toNumber(r.amount0, frame.dec0);
                const a1 = toNumber(r.amount1, frame.dec1);
                const base = frame.inverted ? a1 : a0;
                // the base token left the pool: someone bought it
                const buy = base < 0;
                const px = pxOf(r);
                const fresh = !!now && now / 1000 - Number(r.time) < 60;
                return (
                  <li key={r.id}>
                    <a
                      href={explorerTx(r.chainId, r.tx)}
                      target="_blank"
                      rel="noreferrer"
                      title={`${buy ? "Buy" : "Sell"}${r.rule ? " by a rule" : ""} · ${new Date(Number(r.time) * 1000).toLocaleString()} · open the transaction`}
                      className={cn("group grid grid-cols-[1fr_auto_6.5rem] items-center gap-4 px-3 py-[3px] text-sm num outline-none hover:bg-surface2 focus-visible:bg-surface2", fresh && "row-arrive")}
                    >
                      <span className={cn("flex items-center gap-1.5", buy ? "text-success" : "text-critical")}>
                        {fixed(px, dpPx)}
                        {r.rule && <span className="size-1.5 rounded-full bg-accent1" aria-label="made by a rule" />}
                      </span>
                      <span className="w-24 text-right text-neutral1">{fixed(Math.abs(base), dpAmt)}</span>
                      <span className="flex items-center justify-end gap-0.5 text-neutral2">
                        {now ? when(Number(r.time), now) : ""}
                        <ArrowUpRightIcon className="size-3 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden />
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="mx-3 mt-auto flex items-center justify-between gap-3 border-t border-surface3 pt-2 text-sm text-neutral2">
            <button type="button" onClick={onAll} className="outline-none hover:text-neutral1 focus-visible:text-neutral1">
              Every transaction, with its wallet <span aria-hidden>↓</span>
            </button>
            {trades.some((r) => r.rule) && (
              <span className="flex items-center gap-1.5 text-xs">
                <span className="size-1.5 rounded-full bg-accent1" aria-hidden />a rule&apos;s trade
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
