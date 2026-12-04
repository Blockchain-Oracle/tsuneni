"use client";
// The pool home (the app spec § Pool home): the pool's price (live from the chain), TVL, volume, fees and fee APR for
// a window, its price over time and its liquidity by price, the positions open in it (yours first), the live rules that
// watch it, recent swaps, and Open a position (`?create=1` opens it straight away, so a link from Pools lands there).

import { TapTip } from "@/components/marks/info-tip";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftIcon, CopyIcon, ExternalLinkIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { ChainLogo, TokenPair, Unit } from "@/components/marks/token-pair";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { usePoolPrice, usePrices } from "@/features/data/hooks";
import { PriceChart } from "@/features/position/price-chart";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { useQueryFlag } from "@/hooks/use-query-flag";
import { ago, amount as fmtAmount, indexStart, pct, price as fmtPrice, quoteValue, shortHash } from "@/lib/format";
import { indexer, type PoolWindowKey } from "@/lib/indexer";
import { priceAt, rangeAt } from "@/lib/price";
import { glyphOf, ruleName } from "@/lib/rules";
import { type ChainConfig, explorerTx, IS_TESTNET, type Pool, POOL_TAG } from "@/modes/testnet";
import { CreatePositionDialog } from "./create-position";
import { LiquidityBars } from "./liquidity-bars";
import { historyNote, poolView, span, WINDOW_LABEL, windowLabel } from "./pool-stats";
import { useState } from "react";

const WINDOWS: PoolWindowKey[] = ["1d", "1w", "1m"];

/** A number on the pool: `sub` only where it changes the meaning, `hint` (the label's tooltip) for the rest. */
function Kpi({ label, children, sub, hint }: { label: string; children: React.ReactNode; sub?: React.ReactNode; hint?: string }) {
  return (
    <div className="flex flex-col gap-1">
      {hint ? (
        <TapTip className="label-micro w-fit cursor-help text-left underline decoration-dotted underline-offset-4" tip={hint}>
          {label}
        </TapTip>
      ) : (
        <span className="label-micro">{label}</span>
      )}
      <span className="num-display text-xl leading-7">{children}</span>
      {sub && <span className="text-xs text-ink-3">{sub}</span>}
    </div>
  );
}

export function PoolScreen({ chain, pool }: { chain: ChainConfig; pool: Pool }) {
  const { address: me } = useConnectedWallet();
  const [creating, setCreating] = useQueryFlag("create");
  const [window, setWindow] = useState<PoolWindowKey>("1w");
  const slot = usePoolPrice(chain.id, pool.id);
  const detail = useQuery({ queryKey: ["pool", chain.id, pool.id], queryFn: () => indexer.pool(chain.id, pool.id), refetchInterval: 15_000 });
  const prices = usePrices(chain.id, pool.id);
  const v = poolView(chain, pool, detail.data?.pool ?? null, window, detail.data?.now ?? 0, slot.data?.tick);
  // Mainnet's pools are older than our index: we list only positions opened since it starts (TVL reads the chain)
  const first = detail.data?.pool.historySince;
  const since = first ? indexStart(Number(first)) : null;
  const { frame } = v;
  const loading = detail.isLoading;
  const dash = <span className="text-ink-3">—</span>;
  const money = (x: number | null) => (loading ? <Skeleton className="h-6 w-16" /> : x == null ? dash : `${quoteValue(x)}`);

  const positions = (detail.data?.positions ?? []).map((p) => ({ ...p, mine: !!me && p.owner?.toLowerCase() === me.toLowerCase() })).sort((a, b) => Number(b.mine) - Number(a.mine));
  const rules = detail.data?.rules ?? [];
  const byKind = Object.entries(
    rules.reduce<Record<string, number>>((acc, r) => {
      const k = glyphOf(r, frame);
      acc[k] = (acc[k] ?? 0) + 1;
      return acc;
    }, {}),
  );

  return (
    <div className="flex flex-col gap-6">
      <Link href="/explore/pools" className="inline-flex w-fit items-center gap-1 text-sm text-ink-3 hover:text-foreground">
        <ArrowLeftIcon className="size-4" /> Pools
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <TokenPair base={frame.base} quote={frame.quote} chain={chain} size={36} />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              {frame.base.symbol}/{frame.quote.symbol} <span className="font-normal text-ink-3 num">{v.fee}</span>
            </h1>
            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-sm text-ink-2">
              <ChainLogo chain={chain} size={13} /> {chain.name} · {POOL_TAG} · Uniswap v4
              <button
                type="button"
                className="inline-flex items-center gap-1 font-mono text-xs text-ink-3 hover:text-foreground"
                aria-label="Copy the pool id"
                onClick={() => navigator.clipboard.writeText(pool.id).then(() => toast.success("Pool id copied"))}
              >
                {shortHash(pool.id)} <CopyIcon className="size-3" />
              </button>
            </p>
          </div>
        </div>
        <Button variant="signal" onClick={() => setCreating(true)}>
          <PlusIcon data-icon="inline-start" /> Add liquidity
        </Button>
      </div>

      {detail.isError && (
        <Alert>
          <AlertDescription>
            {String(detail.error?.message).includes("not indexed") ? "This pool has no indexed activity yet." : "Pool stats are unavailable right now (the index isn't answering)."} The price still comes from the chain.
          </AlertDescription>
        </Alert>
      )}

      <section className="flex flex-col gap-4 rounded-lg border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold">At a glance</h2>
          <ToggleGroup type="single" variant="outline" size="sm" value={window} onValueChange={(x) => x && setWindow(x as PoolWindowKey)} aria-label="Window">
            {WINDOWS.map((w) => (
              <ToggleGroupItem key={w} value={w}>
                {WINDOW_LABEL[w]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-6">
          <Kpi label={`${frame.base.symbol} price`} hint="Live, read from the pool">
            {v.price != null ? fmtPrice(v.price) : <Skeleton className="h-6 w-16" />}
          </Kpi>
          <Kpi label="TVL · USDC" hint="What its positions hold now, at today's price">
            {money(v.tvl)}
          </Kpi>
          <Kpi label="Volume" sub={windowLabel(window, v.covered)}>
            {money(v.volume)}
          </Kpi>
          <Kpi label="Fees" sub={`${v.swaps ?? 0} swaps`}>
            {money(v.fees)}
          </Kpi>
          <Kpi label="Fee APR" sub={v.apr != null ? `estimate, from ${span(v.covered)} of fees` : (v.aprWhy ?? "")}>
            {loading ? <Skeleton className="h-6 w-12" /> : v.apr != null ? pct(v.apr) : dash}
          </Kpi>
          <Kpi label="Rules watching" hint="Live, on the Watcher">
            {loading ? <Skeleton className="h-6 w-8" /> : rules.length}
          </Kpi>
        </div>
        {historyNote(window, v.covered ?? 0) && <p className="text-xs text-ink-3">{historyNote(window, v.covered ?? 0)}</p>}
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-6">
          <section className="flex flex-col gap-3 rounded-lg border bg-card p-5">
            <h2 className="text-base font-semibold">Price</h2>
            {(prices.data?.length ?? 0) >= 2 ? (
              <PriceChart height={220} points={prices.data!.map((p) => ({ time: Number(p.time), price: priceAt(frame, p.tick) }))} live={v.price} lines={[]} />
            ) : prices.isLoading ? (
              <Skeleton className="h-56 w-full" />
            ) : (
              <p className="text-sm text-ink-3">Not enough swaps in this pool yet to draw its price.</p>
            )}
          </section>
          <section className="flex flex-col gap-3 rounded-lg border bg-card p-5">
            <div>
              <h2 className="text-base font-semibold">Liquidity by price</h2>
              <p className="text-xs text-ink-3">Every position&apos;s range, summed: where the pool is deep and where it&apos;s thin.</p>
            </div>
            {detail.data && v.price != null ? <LiquidityBars ranges={detail.data.ranges} frame={frame} price={v.price} span={0.4} height={120} /> : <Skeleton className="h-32 w-full" />}
          </section>
        </div>

        <div className="flex flex-col gap-6">
          <section className="flex flex-col gap-3 rounded-lg border bg-card p-5">
            <h2 className="text-base font-semibold">
              {IS_TESTNET ? "Open positions" : `Opened since ${since ?? "our index began"}`}
              {/* the count apart from a date ("Dec 4 · 0", never "Dec 4 0") */}
              {!loading && <span className="font-normal text-ink-3 num"> · {positions.length}</span>}
            </h2>
            {loading ? (
              <Skeleton className="h-16 w-full" />
            ) : positions.length ? (
              <ul className="flex flex-col divide-y text-sm">
                {positions.slice(0, 8).map((p) => {
                  const [lo, hi] = p.lower != null && p.upper != null ? rangeAt(frame, p.lower, p.upper) : [null, null];
                  return (
                    <li key={p.tokenId}>
                      <Link href={`/positions/v4/${chain.key}/${p.tokenId}`} className="flex items-center justify-between gap-3 py-2 hover:text-signal-ink">
                        <span className="font-mono">#{p.tokenId}</span>
                        <span className="text-xs text-ink-3 num">{lo != null && hi != null ? `${fmtPrice(lo)} – ${fmtPrice(hi)}` : ""}</span>
                        <span className="text-xs">{p.mine ? <span className="font-medium text-signal-ink">yours</span> : <span className="font-mono text-ink-3">{shortHash(p.owner ?? "")}</span>}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Empty className="py-6">
                <EmptyHeader>
                  <EmptyTitle>{IS_TESTNET ? "No positions here yet" : since ? `None opened since our index began ${since}` : "None opened since our index began"}</EmptyTitle>
                  <EmptyDescription>
                    {IS_TESTNET ? null : "Older positions are in the TVL and the chart, read from the chain. "}
                    <button type="button" onClick={() => setCreating(true)} className="text-signal-ink hover:underline">
                      {IS_TESTNET ? "Add the first liquidity, with rules" : "Add liquidity with rules"}
                    </button>
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </section>

          <section className="flex flex-col gap-3 rounded-lg border bg-card p-5">
            <h2 className="text-base font-semibold">Rules watching this pool</h2>
            {loading ? (
              <Skeleton className="h-10 w-full" />
            ) : byKind.length ? (
              <ul className="flex flex-wrap gap-2">
                {byKind.map(([k, n]) => (
                  <li key={k} className="inline-flex items-center gap-1.5 rounded-md bg-signal-soft px-2 py-1 text-xs font-medium text-signal-ink">
                    <RuleGlyph kind={k as Parameters<typeof RuleGlyph>[0]["kind"]} /> {ruleName[k as keyof typeof ruleName]} <span className="num">× {n}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-3">None right now.</p>
            )}
            {byKind.length > 0 && <p className="text-xs text-ink-3">Each swap here is a reaction on Reactive: the Watcher checks these rules against it.</p>}
          </section>

          <section className="flex flex-col gap-3 rounded-lg border bg-card p-5">
            <h2 className="text-base font-semibold">Recent swaps</h2>
            {loading ? (
              <Skeleton className="h-24 w-full" />
            ) : detail.data?.swaps.length ? (
              <ul className="flex flex-col divide-y text-sm">
                {detail.data.swaps.slice(0, 8).map((s) => {
                  const raw0 = BigInt(s.amount0 ?? "0");
                  const raw1 = BigInt(s.amount1 ?? "0");
                  const [b, q] = frame.inverted ? [raw1, raw0] : [raw0, raw1];
                  const abs = (x: bigint) => (x < 0n ? -x : x);
                  // the swapper's side: a negative base amount means base went in (sold)
                  const sold = b < 0n;
                  return (
                    <li key={s.tx + s.time} className="flex items-center justify-between gap-3 py-2">
                      <span className={sold ? "text-down" : "text-up"}>{sold ? `Sold ${frame.base.symbol}` : `Bought ${frame.base.symbol}`}</span>
                      <span className="text-xs text-ink-2 num">
                        {fmtAmount(Number(abs(b)) / 10 ** frame.base.decimals)} <Unit symbol={frame.base.symbol} logo={frame.base.logo} size={11} /> · {fmtAmount(Number(abs(q)) / 10 ** frame.quote.decimals)} <Unit symbol={frame.quote.symbol} logo={frame.quote.logo} size={11} />
                      </span>
                      <a href={explorerTx(chain.id, s.tx as `0x${string}`)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-ink-3 hover:text-signal-ink">
                        {ago(Number(s.time) * 1000, (detail.data?.now ?? 0) * 1000)} <ExternalLinkIcon className="size-3" />
                      </a>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-ink-3">No swaps in the last 30 days.</p>
            )}
          </section>
        </div>
      </div>

      {creating && <CreatePositionDialog chain={chain} pool={pool} onClose={() => setCreating(false)} />}
    </div>
  );
}
