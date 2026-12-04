"use client";
// A trader's page leads with what put it on the traders board: its swaps in the pools Tsuneni watches, newest first
// (the indexer's /wallet/:address/trades, attributed as the board attributes them: a copy to its copier, a token order
// to its rule's owner), and its board figures in place of an LP's zeros.

import { useQuery } from "@tanstack/react-query";
import Image from "next/image";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { ChainLogo, Unit } from "@/components/marks/token-pair";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { ago, amount as fmtAmount, price as fmtPrice, quoteValue, shortHash } from "@/lib/format";
import { type TraderLeader, indexer } from "@/lib/indexer";
import { frameFor } from "@/lib/price";
import { chainById, explorerTx, poolOn } from "@/modes/testnet";

export function useWalletTrades(address: string, enabled: boolean) {
  return useQuery({
    queryKey: ["wallet-trades", address.toLowerCase()],
    queryFn: () => indexer.walletTrades(address),
    enabled: enabled && !!address,
    staleTime: 15_000,
    refetchInterval: 30_000,
  });
}

const FIG = "num-display text-xl font-medium md:text-2xl";
const SUB = "mt-0.5 block text-xs text-ink-3";

/** A trader's board figures over all time, in the header's place for an LP's four. */
export function TraderFigures({ row }: { row: TraderLeader | null | undefined }) {
  const dash = <span className="text-ink-3">—</span>;
  return (
    <dl className="grid w-full grid-cols-3 gap-x-4 gap-y-3 md:flex md:w-auto md:gap-x-8">
      <div>
        <dt className="label-micro">Trades</dt>
        <dd className={FIG}>
          {row ? row.trades : dash}
          {row && (
            <span className={SUB}>
              {row.buys} buy{row.buys === 1 ? "" : "s"} · {row.sells} sell{row.sells === 1 ? "" : "s"}
            </span>
          )}
        </dd>
      </div>
      <div>
        <dt className="label-micro">Volume</dt>
        <dd className={FIG}>
          {row ? quoteValue(row.volume) : dash}
          {/* on a phone the unit is the figure's second line, level with Trades' buys and sells beside it */}
          <Unit symbol="USDC" size={11} className="mt-0.5 block font-sans text-xs font-normal tracking-normal text-ink-3 md:mt-0 md:ml-1.5 md:inline md:text-sm" />
        </dd>
      </div>
      <div>
        <dt className="label-micro">Last trade</dt>
        <dd className={FIG}>{row?.last ? ago(row.last * 1000) : dash}</dd>
      </div>
    </dl>
  );
}

/** Its swaps, newest first: what it bought or sold, for how much, at what price, and the transaction. */
export function WalletTrades({ address, chainId }: { address: string; chainId?: number }) {
  const q = useWalletTrades(address, true);
  if (q.isLoading)
    return (
      <div className="divide-y rounded-lg border bg-card">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-3.5">
            <Skeleton className="size-5" />
            <div className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-56" />
            </div>
            <Skeleton className="h-4 w-24" />
          </div>
        ))}
      </div>
    );
  if (q.isError)
    return (
      <Empty className="border border-dashed py-10">
        <EmptyHeader>
          <EmptyTitle>The index isn&apos;t answering</EmptyTitle>
          <EmptyDescription>
            <button type="button" className="text-signal-ink hover:underline" onClick={() => q.refetch()}>
              Try again
            </button>
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  const all = q.data?.trades ?? [];
  const trades = all.filter((t) => chainId == null || t.chainId === chainId);
  if (!trades.length)
    return (
      <Empty className="border border-dashed py-10">
        <EmptyHeader>
          <EmptyTitle>{chainId != null && all.length ? "No trades on this chain" : "No trades yet"}</EmptyTitle>
          <EmptyDescription>Swaps this wallet makes in the pools Tsuneni watches show here.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {trades.map((t) => {
        const chain = chainById(t.chainId);
        const pool = chain ? poolOn(chain, t.poolId) : undefined;
        const frame = chain && pool ? frameFor(chain, pool.key.currency0, pool.key.currency1) : undefined;
        const base = frame?.base.symbol ?? "ETH";
        const quote = frame?.quote.symbol ?? "USDC";
        const buy = t.side === "buy";
        const fee = pool ? `${(pool.key.fee / 10_000).toFixed(2)}%` : null;
        return (
          <li key={`${t.tx}-${t.poolId}`} className="flex items-center gap-3 px-4 py-3">
            {/* the same mark as a leader's trades, in ink: a sale isn't a loss */}
            <span className="flex w-5 shrink-0 items-center justify-center text-ink-2" aria-hidden>
              <RuleGlyph kind="copy-swap" className="text-current" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium num">
                {buy ? "Bought" : "Sold"} {fmtAmount(Math.abs(t.eth))} {base} for {quoteValue(Math.abs(t.usdc))} {quote}
              </p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-ink-3">
                <span className="inline-flex items-center gap-1">
                  {chain && <ChainLogo chain={chain} size={11} />}
                  {chain?.name ?? "—"}
                </span>
                {fee && <span className="num">· {fee}</span>}
                <span className="num">· at {fmtPrice(t.price)}</span>
                {t.via !== "wallet" && <span>· {t.via === "copy" ? "a copy" : "a token order"}</span>}
                <span className="num">· {ago(t.time * 1000)}</span>
              </p>
            </div>
            <a
              href={explorerTx(t.chainId, t.tx)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex shrink-0 items-center gap-1.5 font-mono text-xs text-ink-2 hover:text-signal-ink"
              title={`The swap on ${chain?.name ?? "its chain"}`}
            >
              <Image src="/logos/uniswap.svg" alt="" width={12} height={12} className="size-3" />
              {shortHash(t.tx, 6, 4)}
            </a>
          </li>
        );
      })}
    </ul>
  );
}
