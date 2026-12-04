"use client";
// Trade: one place to act on a price. The pair and its live price on top; from 900 px the pool's chart on the left
// (every live rule and the level you're typing drawn on it), your orders and the pool's trades under it, and the
// ticket on the right, 420 px. Narrower, one 560 px column: the ticket first, the chart behind a toggle in the header
// (it opens above the ticket, so the level you type shows on it). Under 640 px the ticket drops its frame.
// The ticket's tabs: Order · Swap · Recurring · Keep a mix. It isn't sticky: taller than a laptop screen with
// "Then protect" open, a pinned ticket would hide its own button until the page's end.
// Everything that picks the ticket lives in the URL (./pairs.ts), so any page can link to a filled-in ticket.
import { useQuery } from "@tanstack/react-query";
import { ChartSplineIcon, ChevronRightIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePoolPrice } from "@/features/data/hooks";
import { type ChartTab, Delta, PoolChartSection, type RuleMark } from "@/features/pools/pool-chart-section";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { price as fmtPrice } from "@/lib/format";
import { indexer } from "@/lib/indexer";
import { priceAt } from "@/lib/price";
import { stateOf, triggerTicks } from "@/lib/rules";
import { jobName } from "@/lib/words";
import { TransactionsTable } from "@/features/explore/transactions-table";
import { MixForm } from "./mix-form";
import { OpenOrders } from "./open-orders";
import { type DraftLevel, OrderForm } from "./order-form";
import { PairPicker } from "./pair-picker";
import { TABS, type TradeTab, useTrade } from "./pairs";
import { RecurringForm } from "./recurring-form";
import { SwapForm } from "./swap-form";

export function TradeScreen() {
  const { address: owner } = useConnectedWallet();
  const t = useTrade();
  const router = useRouter();
  const { chain, pool, frame } = t.pair;
  const slot = usePoolPrice(chain.id, pool.id);
  const detail = useQuery({ queryKey: ["pool", chain.id, pool.id], queryFn: () => indexer.pool(chain.id, pool.id), refetchInterval: 15_000, retry: 1 });
  const status = useQuery({ queryKey: ["indexer-status"], queryFn: indexer.status, refetchInterval: 30_000 });
  const indexedAt = status.data ? (Object.values(status.data).find((c) => c.id === chain.id)?.block.timestamp ?? null) : null;
  const market = slot.data ? priceAt(frame, slot.data.tick) : null;
  const dayAgo = detail.data?.pool.dayAgo ? priceAt(frame, detail.data.pool.dayAgo.tick) : null;
  const [chartTab, setChartTab] = useState<ChartTab>("price");
  const [chartOnPhone, setChartOnPhone] = useState(false);
  const [drafts, setDrafts] = useState<DraftLevel[]>([]);

  // every live rule on this pool (yours in the brand colour), and the level you're typing, drawn on the price
  const me = owner?.toLowerCase();
  const marks: RuleMark[] = useMemo(
    () => [
      ...(detail.data?.rules ?? [])
        .filter((r) => ["watching", "mirroring"].includes(stateOf(r)))
        .flatMap((r) => triggerTicks(r).map((tick) => ({ price: priceAt(frame, tick), mine: !!me && r.owner.toLowerCase() === me, title: jobName(r, frame), rule: r.id }))),
      // the levels being typed belong to the Order ticket: another tab leaves them off the chart
      ...(t.tab === "order" ? drafts : []).map((d) => ({ price: d.price, mine: true, title: d.title, draft: true })),
    ],
    [detail.data?.rules, frame, me, drafts, t.tab],
  );

  const chart = (
    <PoolChartSection
      chain={chain}
      pool={pool}
      frame={frame}
      shown={frame}
      detail={detail.data}
      live={slot.data}
      tab={chartTab}
      onTab={setChartTab}
      marks={marks}
      indexedAt={indexedAt}
      onRules={() => router.push(`/explore/pools/${chain.key}/${pool.id}?table=rules#pool-tables`)}
    />
  );

  // the ticket: framed from 640 px; on a phone it's the page itself, edge to edge inside the page's margin
  const ticket = (
    <section aria-label="Ticket" className="rounded-[24px] border border-surface3 bg-surface1 p-4 max-[640px]:rounded-none max-[640px]:border-0 max-[640px]:bg-transparent max-[640px]:p-0">
      <Tabs value={t.tab} onValueChange={(v) => t.set({ tab: v as TradeTab })} className="gap-4">
        {/* one row at every width: it scrolls sideways (fading at the cut edge) before it would wrap */}
        <TabsList aria-label="What to do" className="h-auto! w-full justify-start gap-1 overflow-x-auto bg-transparent p-0 [scrollbar-width:none]">
          {TABS.map((x) => (
            <TabsTrigger
              key={x.key}
              value={x.key}
              className="h-9 flex-none rounded-full px-3.5 text-base font-[535] shadow-none! data-active:border-transparent data-active:bg-surface3 max-[640px]:px-3 max-[640px]:text-sm"
            >
              {x.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="order" className="text-base">
          <OrderForm key={`${chain.id}-${pool.id}`} pair={t.pair} owner={owner} side={t.side} type={t.type} onSide={(side) => t.set({ side })} onType={(type) => t.set({ type })} onLevel={setDrafts} />
        </TabsContent>
        <TabsContent value="swap" className="text-base">
          <SwapForm key={`${chain.id}-${pool.id}`} pair={t.pair} owner={owner} side={t.side} />
        </TabsContent>
        <TabsContent value="recurring" className="text-base">
          <RecurringForm key={`${chain.id}-${pool.id}`} pair={t.pair} owner={owner} side={t.side} onSide={(side) => t.set({ side })} />
        </TabsContent>
        <TabsContent value="mix" className="text-base">
          <MixForm key={`${chain.id}-${pool.id}`} pair={t.pair} owner={owner} />
        </TabsContent>
      </Tabs>
    </section>
  );

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 max-[900px]:max-w-[560px]">
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 min-[900px]:flex min-[900px]:gap-x-6">
        <PairPicker
          pair={t.pair}
          onPick={(p) => {
            setDrafts([]);
            t.set({ chain: p.chain.key, pool: p.pool.id });
          }}
        />
        <div className="col-start-1 row-start-2 flex items-baseline gap-2 whitespace-nowrap">
          {market ? (
            <span className="num text-2xl text-neutral1 max-[640px]:text-xl">{fmtPrice(market)}</span>
          ) : slot.isError ? (
            // the chain's RPC didn't answer: a muted dash that says why, as the ticket's price card does
            <Tooltip>
              <TooltipTrigger className="num text-2xl text-neutral3 outline-none focus-visible:outline-1 focus-visible:outline-neutral2 max-[640px]:text-xl" aria-label="Today's price: can't read it yet, retrying">
                —
              </TooltipTrigger>
              <TooltipContent>Can&apos;t read today&apos;s price yet. Retrying…</TooltipContent>
            </Tooltip>
          ) : (
            // an invisible price at the price's size holds the row's baseline, so "USDC" doesn't jump when it arrives
            <span className="num relative text-2xl text-transparent select-none max-[640px]:text-xl" aria-hidden>
              0,000.00
              <Skeleton className="absolute inset-x-0 top-1/2 h-7 -translate-y-1/2" />
            </span>
          )}
          <span className="text-sm text-neutral2">{frame.quote.symbol}</span>
          {market && dayAgo ? (
            <>
              <Delta value={((market - dayAgo) / dayAgo) * 100} />
              <span className="text-xs text-neutral2">24 h</span>
            </>
          ) : detail.isPending ? (
            <Skeleton className="h-4 w-20 self-center" />
          ) : null}
        </div>
        <Link href={`/explore/pools/${chain.key}/${pool.id}`} className="inline-flex items-center gap-0.5 text-sm whitespace-nowrap text-neutral2 hover:text-neutral1 max-[900px]:hidden min-[900px]:ml-auto">
          Pool page <ChevronRightIcon className="size-4" aria-hidden />
        </Link>
        <Button variant="secondary" size="sm" className="col-start-2 row-start-1 h-10 gap-1.5 self-center px-3.5 ring-inset aria-expanded:ring-1 aria-expanded:ring-neutral1 min-[900px]:hidden" aria-expanded={chartOnPhone} aria-controls="trade-chart" onClick={() => setChartOnPhone((o) => !o)}>
          {chartOnPhone ? <XIcon className="size-4" aria-hidden /> : <ChartSplineIcon className="size-4" aria-hidden />} Chart
        </Button>
      </header>
      {chartOnPhone && (
        <div id="trade-chart" className="min-[900px]:hidden">
          {chart}
        </div>
      )}

      <div className="flex items-start gap-8 max-[900px]:flex-col max-[900px]:gap-6">
        <div className="flex min-w-0 flex-1 flex-col gap-10 max-[900px]:order-2 max-[900px]:w-full">
          <div className="max-[900px]:hidden">{chart}</div>
          {owner && (
            <div id="trade-orders">
              <OpenOrders pair={t.pair} owner={owner} />
            </div>
          )}
          <Link href={`/explore/pools/${chain.key}/${pool.id}`} className="inline-flex w-fit items-center gap-0.5 text-sm text-neutral2 hover:text-neutral1 min-[900px]:hidden">
            {pool.label} pool page <ChevronRightIcon className="size-4" aria-hidden />
          </Link>
          <section aria-labelledby="trade-activity" className="flex flex-col gap-3">
            <h2 id="trade-activity" className="text-base text-neutral2">
              Trades in this pool
            </h2>
            <TransactionsTable chainId={chain.id} poolId={pool.id} frame={frame} />
          </section>
        </div>
        <div className="w-[420px] shrink-0 max-[900px]:order-1 max-[900px]:w-full">{ticket}</div>
      </div>
    </div>
  );
}

