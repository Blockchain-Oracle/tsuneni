"use client";
// The landing's card while no demo position is on watch (Mainnet before its first one): the pools rules can watch,
// each with its live price and what it holds (TVL read from the chain), and the way to open a position in it.

import { useQuery } from "@tanstack/react-query";
import { ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import { TokenPair } from "@/components/marks/token-pair";
import { Skeleton } from "@/components/ui/skeleton";
import { usePoolPrice } from "@/features/data/hooks";
import { knownPools, poolView } from "@/features/pools/pool-stats";
import { keepUnits, price as fmtPrice } from "@/lib/format";
import { indexer, type PoolStats } from "@/lib/indexer";
import { type ChainConfig, chainList, type Pool } from "@/modes/testnet";

export function WatchedPools() {
  const stats = useQuery({ queryKey: ["pools"], queryFn: indexer.pools, refetchInterval: 20_000 });
  const rows = chainList.flatMap((c) => knownPools(c).map((p) => ({ chain: c, pool: p })));
  const statsFor = (c: ChainConfig, p: Pool) => stats.data?.pools.find((s) => s.chainId === c.id && s.poolId.toLowerCase() === p.id.toLowerCase()) ?? null;
  return (
    <ul className="mt-3 -mx-2 flex flex-col">
      {rows.map(({ chain, pool }) => (
        <Row key={`${chain.id}-${pool.id}`} chain={chain} pool={pool} stats={statsFor(chain, pool)} loading={stats.isLoading} now={stats.data?.now ?? 0} />
      ))}
    </ul>
  );
}

/** A pool's size at a glance: "192.4K", never cents. */
const compactValue = (x: number) => x.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });

function Row({ chain, pool, stats, loading, now }: { chain: ChainConfig; pool: Pool; stats: PoolStats | null; loading: boolean; now: number }) {
  const slot = usePoolPrice(chain.id, pool.id);
  const v = poolView(chain, pool, stats, "1d", now, slot.data?.tick);
  return (
    <li>
      <Link href={`/explore/pools/${chain.key}/${pool.id}`} className="group flex items-center gap-3 rounded-md px-2 py-2.5 below-451:items-start below-451:gap-2 hover:bg-muted/50">
        <TokenPair base={v.frame.base} quote={v.frame.quote} chain={chain} size={26} />
        {/* the pair and its fee wrap as two whole parts, never an ellipsis: a long price on a phone once cut "0.05%" to "0.0…" */}
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-1 text-sm font-medium">
            <span className="whitespace-nowrap">
              {v.frame.base.symbol}/{v.frame.quote.symbol}
            </span>
            <span className="font-normal whitespace-nowrap text-ink-3 num">{v.fee}</span>
          </span>
          <span className="block text-xs text-ink-3">{chain.name}</span>
        </span>
        <span className="shrink-0 text-right text-sm whitespace-nowrap num">
          {v.price != null ? <>{fmtPrice(v.price)} <span className="text-ink-3">{v.frame.quote.symbol}</span></> : "—"}
          <span className="block text-xs text-ink-3">{loading ? <Skeleton className="ml-auto h-3 w-12" /> : v.tvl != null ? keepUnits(`TVL ${compactValue(v.tvl)} ${v.frame.quote.symbol}`) : "TVL —"}</span>
        </span>
        <ChevronRightIcon className="size-4 text-ink-3 transition-transform group-hover:translate-x-0.5 below-451:hidden" aria-hidden />
      </Link>
    </li>
  );
}
