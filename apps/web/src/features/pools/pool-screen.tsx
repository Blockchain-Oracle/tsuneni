"use client";
// A pool's page, as the reference lays it out: the breadcrumb and header, then a 680 px column (the chart, More pools,
// the tables) beside a 360 px rail (Add liquidity, the book: Order book · Trades, Stats, Links), 80 px apart. At 1024 px and
// below it is one column (chart, More pools, tables, Stats, Links) and the actions move to a bar fixed at the bottom.
// Ours on top: every live rule on this pool is drawn on Price and Liquidity, counted in Stats, and listed in Rules.
// `?create=1` opens Add liquidity straight away (a link from Pools lands there); `?chart=` keeps the chart.

import { useQuery } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { MobileBar } from "@/components/shell/mobile-bar";
import { usePoolEntries } from "@/features/explore/explore-data";
import { usePoolPrice } from "@/features/data/hooks";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { useQueryFlag } from "@/hooks/use-query-flag";
import { indexer } from "@/lib/indexer";
import { flipFrame, priceAt } from "@/lib/price";
import { stateOf, triggerTicks } from "@/lib/rules";
import { jobName, orderSize } from "@/lib/words";
import type { ChainConfig, Pool } from "@/modes/testnet";
import { CreatePositionDialog } from "./create-position";
import { BookPanel } from "./book-panel";
import { CHART_TABS, type ChartTab, PoolChartSection, type RuleMark } from "./pool-chart-section";
import { depthOf } from "./depth";
import { PoolHeader } from "./pool-header";
import { type PoolTable, PoolTables, RelatedPools } from "./pool-lower";
import { PoolLinks, PoolStatsCard } from "./pool-side";
import { poolView } from "./pool-stats";


export function PoolScreen({ chain, pool }: { chain: ChainConfig; pool: Pool }) {
  const { address: me } = useConnectedWallet();
  const [creating, setCreating] = useQueryFlag("create");
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab: ChartTab = (CHART_TABS.find((t) => t.key === params.get("chart"))?.key ?? "volume") as ChartTab;
  const setTab = (t: ChartTab) => {
    const next = new URLSearchParams(params.toString());
    if (t === "volume") next.delete("chart");
    else next.set("chart", t);
    router.replace(next.size ? `${pathname}?${next}` : pathname, { scroll: false });
  };
  const [flipped, setFlipped] = useState(false);
  // ?table=rules opens on the rules (Trade's chart key links here)
  const [table, setTable] = useState<PoolTable>(params.get("table") === "rules" ? "rules" : "transactions");

  const slot = usePoolPrice(chain.id, pool.id);
  const detail = useQuery({ queryKey: ["pool", chain.id, pool.id], queryFn: () => indexer.pool(chain.id, pool.id), refetchInterval: 15_000 });
  const status = useQuery({ queryKey: ["indexer-status"], queryFn: indexer.status, refetchInterval: 30_000 });
  const all = usePoolEntries("all");
  const day = poolView(chain, pool, detail.data?.pool ?? null, "1d", detail.data?.now ?? 0, slot.data?.tick);
  const frame = day.frame;
  const shown = useMemo(() => (flipped ? flipFrame(frame) : frame), [flipped, frame]);
  const tick = slot.data?.tick ?? detail.data?.pool.tick;
  const sqrt = slot.data ? slot.data.sqrtPriceX96.toString() : detail.data?.pool.sqrtPriceX96;
  const indexedAt = status.data ? (Object.values(status.data).find((c) => c.id === chain.id)?.block.timestamp ?? null) : null;
  const entry = all.entries.find((e) => e.chain.id === chain.id && e.pool.id.toLowerCase() === pool.id.toLowerCase());

  // each live rule's triggers, in the page's frame; a Follow the price with no buffer acts at its range's edges
  const marks: RuleMark[] = useMemo(
    () =>
      (detail.data?.rules ?? [])
        .filter((r) => ["watching", "mirroring"].includes(stateOf(r)))
        .flatMap((r) =>
          triggerTicks(r).map((t) => ({
            price: priceAt(shown, t),
            mine: !!me && r.owner.toLowerCase() === me.toLowerCase(),
            title: jobName(r, shown),
            rule: r.id,
            size: orderSize(r) ?? undefined,
          })),
        ),
    [detail.data, shown, me],
  );
  // the side panel's order book reads the same liquidity as the Depth chart, whichever chart is open
  const depth = useMemo(
    () => (detail.data && tick != null && sqrt ? depthOf(detail.data.ranges, shown, tick, sqrt, pool.key.tickSpacing) : null),
    [detail.data, shown, tick, sqrt, pool.key.tickSpacing],
  );
  const related = all.entries
    .filter((e) => !(e.chain.id === chain.id && e.pool.id.toLowerCase() === pool.id.toLowerCase()))
    .sort((a, b) => Number(b.chain.id === chain.id) - Number(a.chain.id === chain.id) || (b.day.tvl ?? 0) - (a.day.tvl ?? 0));
  const showTable = (t: PoolTable) => {
    setTable(t);
    document.getElementById("pool-tables")?.scrollIntoView({ behavior: "smooth" });
  };
  const showRules = () => showTable("rules");

  const actions = (primary: boolean) => (
    <Button variant={primary ? "signal" : "signal-soft"} className="h-[46px] w-full gap-2 rounded-2xl px-4 text-base" onClick={() => setCreating(true)}>
      <PlusIcon className="size-5" /> Add liquidity
    </Button>
  );

  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col">
      <PoolHeader chain={chain} pool={pool} shown={shown} fee={day.fee} tag={entry?.tag ?? null} onFlip={() => setFlipped((f) => !f)} />
      <div className="pt-6" />
      {detail.isError && (
        <Alert className="mb-6">
          <AlertDescription>
            {String(detail.error?.message).includes("not indexed") ? "This pool has no indexed activity yet." : "The index isn't answering right now, so the pool's history and stats can't load."} Its price still comes from the chain.
          </AlertDescription>
        </Alert>
      )}
      <div className="flex items-start gap-20 below-1025:flex-col below-1025:gap-0">
        <div className="flex min-w-0 flex-1 flex-col gap-10 from-1025:max-w-[780px] below-1025:w-full">
          <PoolChartSection
            chain={chain}
            pool={pool}
            frame={frame}
            shown={shown}
            detail={detail.data}
            live={slot.data}
            tab={tab}
            onTab={setTab}
            marks={marks}
            indexedAt={indexedAt}
            onRules={showRules}
          />
          <div className="border-t border-surface3" />
          <RelatedPools entries={related} loading={all.stats.isPending} />
          <PoolTables
            chain={chain}
            poolId={pool.id}
            shown={shown}
            detail={detail.data}
            loading={detail.isPending}
            error={detail.isError}
            me={me}
            table={table}
            onTable={setTable}
            tick={tick}
          />
        </div>
        <aside className="flex w-[360px] shrink-0 flex-col gap-6 below-1025:mt-11 below-1025:w-full" aria-label="Pool details">
          <div className="below-1025:hidden">{actions(false)}</div>
          <div className="below-1025:hidden">
            <BookPanel chain={chain} poolId={pool.id} frame={shown} fee={day.fee} depth={depth} onAll={() => showTable("transactions")} />
          </div>
          <PoolStatsCard day={day} shown={shown} loading={detail.isPending} />
          <PoolLinks chain={chain} shown={shown} />
        </aside>
      </div>
      <MobileBar>{actions(true)}</MobileBar>
      {creating && <CreatePositionDialog chain={chain} pool={pool} onClose={() => setCreating(false)} />}
    </div>
  );
}
