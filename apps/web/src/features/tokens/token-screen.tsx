"use client";
// A token's page, as the reference lays it out: the breadcrumb and a header that sticks under the app's, then two
// panels 80 px apart. Left (grows): the chart, Stats, About and Activity (Transactions · Pools). Right (360 px): the
// page's actions (Add order, and Wrap or Unwrap for ETH and WETH), then your balance, your orders on the token and
// the allowances they draw on. At 1024 px and below it is one column, your holdings move under the chart, and the
// actions move to a bar fixed at the bottom. Ours on top: each of your orders' levels is drawn on the price line.

import { ArrowLeftRightIcon, ArrowRightIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { erc20Abi } from "viem";
import { useBalance, useReadContract } from "wagmi";
import { MobileBar } from "@/components/shell/mobile-bar";
import { usePageMedia } from "@/hooks/use-media";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useAccountIndex, useBudgets, usePoolPrice } from "@/features/data/hooks";
import { totals, usePoolEntries } from "@/features/explore/explore-data";
import { useTokenRows } from "@/features/explore/tokens-table";
import { BUY_TYPES, type OrderType, SELL_TYPES, type Side } from "@/features/trade/encode-order";
import { type DraftLevel, OrderForm } from "@/features/trade/order-form";
import { tradeHref } from "@/features/trade/pairs";
import { tokenFill } from "@/features/pools/pool-charts";
import { busyPeriod, usePoolSeries } from "@/features/pools/pool-series";
import { type ChartLine } from "@/features/position/price-chart";
import { type RuleCall, RuleTxDialog } from "@/features/position/rule-controls";
import { useWayIn } from "@/features/try/way-in";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { useNow } from "@/hooks/use-now";
import type { RuleRow } from "@/lib/indexer";
import { PERMIT2 } from "@/lib/permit2";
import { frameFor, priceAt } from "@/lib/price";
import { describe, OUTCOME, stateOf, triggerTicks } from "@/lib/rules";
import { orderSize, jobName } from "@/lib/words";
import { type ChainConfig, poolOn, tokenOn } from "@/modes/testnet";
import { price as fmtPrice, units } from "@/lib/format";
import { cn } from "@/lib/utils";
import { TokenChartSection } from "./token-chart";
import { TokenHeader } from "./token-header";
import { TokenAbout, TokenActivity, TokenStats } from "./token-info";
import { type Holdings, TokenHoldings } from "./token-rail";
import { poolsOf } from "./token-series";
import { type ChainToken, ordersFor, orderSide, pricePool, tokenHref, valueOf, weth } from "./tokens";
import { WrapDialog } from "./wrap-dialog";

export function TokenScreen({ chain, t }: { chain: ChainConfig; t: ChainToken }) {
  const { address } = useConnectedWallet();
  const wayIn = useWayIn();
  const now = useNow();
  const token = t.token;

  // the chain's pools and figures: which ones trade this token, its price now, its Stats
  const all = usePoolEntries(chain.key);
  const entries = useMemo(() => all.entries.filter((e) => poolsOf([e.pool], token).length > 0), [all.entries, token]);
  const pools = useMemo(() => entries.map((e) => e.pool), [entries]);
  // An order sells what it draws through Permit2 (ERC-20s), so native ETH is never sold by one. Where our pools trade
  // ETH itself (Mainnet) an order can still buy it with USDC; on Testnet they trade WETH, so ETH wraps first.
  const buysNative = t.native && entries.length > 0;
  const rows = useTokenRows(all.entries, chain.key);
  const row = rows.rows.find((r) => r.key === t.key);
  const pricing = pricePool(chain);
  const pricingEntry = all.entries.find((e) => e.pool.id.toLowerCase() === pricing?.id.toLowerCase());
  const ethToday = pricingEntry?.day.price ?? null;
  // where our index of the relevant pools begins: the pricing pool's for Price, the token's pools' for the rest
  const starts = [pricingEntry, ...entries].map((e) => (e?.stats?.historySince ? Number(e.stats.historySince) : null)).filter((x): x is number => x != null);
  const historySince = starts.length ? Math.min(...starts) : null;
  const pricingSince = pricingEntry?.stats?.historySince ? Number(pricingEntry.stats.historySince) : null;
  // the chart opens on the shortest period these pools traded in
  const busy = busyPeriod([pricingEntry?.stats?.windows, ...entries.map((e) => e.stats?.windows)]);

  // 52W high and low: a year of the pricing pool's daily candles (the stable token holds at 1)
  const year = usePoolSeries(chain, chain.pools[0]!, "1y", "price", pricingSince, !token.stable && !!pricingEntry?.stats);
  const range = useMemo(() => {
    if (token.stable) return { high: 1, low: 1 };
    const b = year.data?.buckets ?? [];
    if (!pricing || !b.length) return { high: null, low: null };
    const ps = b.flatMap((x) => [priceAt(pricing.frame, x.h), priceAt(pricing.frame, x.l)]);
    return { high: Math.max(...ps, ethToday ?? 0), low: Math.min(...ps, ...(ethToday != null ? [ethToday] : [])) };
  }, [token.stable, year.data, pricing, ethToday]);
  const yearAgo = now > 0 ? now / 1000 - 365 * 86_400 : 0;

  // your orders on this token, and the levels they act at
  const idx = useAccountIndex(address ?? "");
  const orders = useMemo(() => (t.native && !buysNative ? [] : ordersFor(idx.data?.rules, chain, token)), [t.native, buysNative, idx.data?.rules, chain, token]);
  const liveOrders = orders.filter((r) => ["watching", "mirroring", "waiting"].includes(stateOf(r)));
  const orderPool = liveOrders.find((r) => r.actionPool)?.actionPool;
  const chartPool = (orderPool && poolOn(chain, orderPool)) || (pricing ? poolOn(chain, pricing.id) : undefined);
  const frame = chartPool ? frameFor(chain, chartPool.key.currency0, chartPool.key.currency1) : undefined;
  const slot = usePoolPrice(chain.id, chartPool?.id);
  const lines: ChartLine[] = useMemo(() => {
    if (token.stable) return [];
    return orders
      .filter((r) => r.actionPool && !["deleted", "completed"].includes(stateOf(r)))
      .flatMap((r) => {
        const p = poolOn(chain, r.actionPool!);
        const f = p ? frameFor(chain, p.key.currency0, p.key.currency1) : undefined;
        if (!f) return [];
        return triggerTicks(r).map((tick) => ({
          price: priceAt(f, tick),
          // a next step still waiting for its exit is drawn in the wait colour, dashed
          tone: stateOf(r) === "watching" ? ("signal" as const) : ("wait" as const),
          dashed: stateOf(r) !== "watching",
          title: `${stateOf(r) === "waiting" ? "Next step · " : ""}${jobName(r, f)}${orderSize(r) ? ` · ${orderSize(r)}` : ""}`,
        }));
      });
  }, [orders, chain, token.stable]);
  // the level being typed in the rail's ticket, drawn on the chart as Trade draws it
  const [drafts, setDrafts] = useState<DraftLevel[]>([]);
  // only while the rail is on screen: under 1025 px it's hidden (the phone bar opens Trade instead)
  const wide = usePageMedia("(min-width: 1025px)");
  const shownLines = useMemo(() => (wide ? [...lines, ...drafts.map((d) => ({ price: d.price, tone: "wait" as const, title: d.size ? `${d.title} · ${d.size}` : d.title }))] : lines), [lines, drafts, wide]);

  // your balance: native ETH from the chain, a token from its contract
  const eth = useBalance({ address, chainId: chain.id, query: { enabled: !!address && t.native } });
  const erc = useReadContract({ address: token.address, abi: erc20Abi, functionName: "balanceOf", args: address ? [address] : undefined, chainId: chain.id, query: { enabled: !!address && !t.native } });
  const balance = t.native ? eth.data?.value : erc.data;

  // Permit2: the one-time approval, and what the Executor may still pull, until when
  const toPermit2 = useReadContract({ address: token.address, abi: erc20Abi, functionName: "allowance", args: address ? [address, PERMIT2] : undefined, chainId: chain.id, query: { enabled: !!address && !t.native } });
  const budgets = useBudgets(address ?? "");
  const line = budgets.flatMap((q) => q.data ?? []).find((b) => b.current && b.chain.id === chain.id);
  const allowance = line?.allowances.find((a) => a.token.toLowerCase() === token.address.toLowerCase());
  const keys = new Set(orders.map((r) => r.id));
  const short = (idx.data?.actions ?? []).find((a) => a.ruleKey && keys.has(a.ruleKey) && a.status === OUTCOME.SKIPPED && a.reason === 17);

  /** A waiting next step: what it waits for, then what it does. */
  const parentOf = (r: RuleRow) => (idx.data?.rules ?? []).find((x) => x.next === r.ruleId && x.chainId === r.chainId && x.executor.toLowerCase() === r.executor.toLowerCase());
  const orderText = (r: RuleRow) => {
    const said = describe(r, frame);
    if (stateOf(r) !== "waiting") return said;
    const parent = parentOf(r);
    const pPool = parent?.actionPool ? poolOn(chain, parent.actionPool) : undefined;
    const pFrame = pPool ? frameFor(chain, pPool.key.currency0, pPool.key.currency1) : undefined;
    const lvl = parent && pFrame ? triggerTicks(parent)[0] : undefined;
    return parent ? (
      <>
        After{" "}
        <Link href={`/positions/v4/${chain.key}/${parent.tokenId}`} className="text-accent1-ink hover:underline">
          #{parent.tokenId}
        </Link>{" "}
        exits{lvl != null && pFrame ? ` at ${fmtPrice(priceAt(pFrame, lvl))}` : ""} → {said.charAt(0).toLowerCase() + said.slice(1)}
      </>
    ) : (
      said
    );
  };
  const spendOf = (r: RuleRow) => {
    const tIn = r.tokenIn ? tokenOn(chain, r.tokenIn) : undefined;
    return tIn && r.limit && r.limit !== "0" ? `≤ ${units(r.limit, tIn.decimals, 4)} ${tIn.symbol}` : null;
  };
  const holdings: Holdings = {
    address,
    balance,
    worth: balance != null ? valueOf(token, balance, ethToday) : null,
    orders,
    ordersLoading: idx.isLoading,
    ordersHere: !t.native || buysNative,
    frame,
    price: ethToday,
    short: short ? { at: short.callbackTimeMs ? Number(short.callbackTimeMs) : null } : null,
    permit2: toPermit2.data,
    allowance,
    expiresSoon: !!allowance && liveOrders.some((r) => r.tokenIn?.toLowerCase() === token.address.toLowerCase()) && now > 0 && allowance.expiration * 1000 - now < 3 * 86_400_000,
    orderText,
    spendOf,
    now,
  };

  // the rail's ticket, pinned to this token: a sell of it, or (USDC, native ETH) a buy of ETH with it
  const [side, setSide] = useState<Side>(buysNative ? "buy" : orderSide(token));
  const [type, setType] = useState<OrderType>(side === "sell" ? "sl" : "dip");
  const pair = chartPool && frame ? { chain, pool: chartPool, frame } : null;
  const router = useRouter();
  const [wrapping, setWrapping] = useState<"wrap" | "unwrap" | null>(null);
  const [ruleTx, setRuleTx] = useState<{ call: RuleCall; r: RuleRow } | null>(null);
  const w = weth(chain);
  const isWeth = token.address.toLowerCase() === w.address.toLowerCase();
  const canOrder = !t.native || buysNative;
  const canWrap = t.native || isWeth;
  // "Add order": the rail's ticket on a wide screen; Trade's on a phone, where the rail is hidden
  const order = () => {
    if (pair && window.matchMedia("(min-width: 1025px)").matches) document.getElementById("token-ticket")?.scrollIntoView({ behavior: "smooth", block: "center" });
    else if (pair) router.push(tradeHref(pair, { side }));
  };
  const wrap = () => (address ? setWrapping(t.native ? "wrap" : "unwrap") : wayIn.open({ action: t.native ? "wrap ETH" : "unwrap WETH" }));

  const wrapButton = (bar: boolean) => (
    <Button variant={canOrder ? "secondary" : "signal"} className={cn("h-[46px] w-full min-w-0 gap-2 rounded-2xl px-4 text-base", bar && !canOrder && "hover:brightness-110", bar && canOrder && "w-auto shrink-0")} style={bar && !canOrder ? { background: tokenFill(token.symbol) } : undefined} onClick={wrap}>
      {/* beside "Order at a price" in the phone bar there's room for the verb only */}
      <ArrowLeftRightIcon className="size-5" /> {bar && canOrder ? (t.native ? "Wrap" : "Unwrap") : t.native ? "Wrap into WETH" : "Unwrap into ETH"}
    </Button>
  );
  const actions = (bar: boolean) => (
    <>
      {canOrder && (
        <Button
          variant="signal"
          className={cn("h-[46px] w-full min-w-0 gap-2 rounded-2xl px-4 text-base", bar && "hover:brightness-110")}
          style={bar ? { background: tokenFill(token.symbol) } : undefined}
          onClick={order}
        >
          <PlusIcon className="size-5" /> {buysNative ? `Buy ${token.symbol}` : "Order at a price"}
        </Button>
      )}
      {canWrap && wrapButton(bar)}
    </>
  );

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col">
      <TokenHeader t={t} name={token.name} />
      <div className="pt-8 below-769:pt-4" />
      {t.native && !entries.length && (
        <Alert className="mb-6">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            Orders and our pools here trade WETH, not ETH: wrap it first, one for one.
            <Link href={tokenHref({ chain, key: w.address.toLowerCase() })} className="inline-flex items-center gap-1 text-accent1-ink hover:underline">
              WETH on {chain.name} <ArrowRightIcon className="size-3.5" />
            </Link>
          </AlertDescription>
        </Alert>
      )}
      <div className="flex items-start gap-20 below-1025:flex-col below-1025:gap-0">
        <div className="flex min-w-0 flex-1 flex-col gap-10 below-1025:w-full below-769:gap-8">
          <TokenChartSection t={t} pools={pools} historySince={historySince} ethToday={ethToday} lines={shownLines} busy={busy} />
          <div className="from-1025:hidden">
            <TokenHoldings t={t} h={holdings} onOrder={order} onRule={(call, r) => setRuleTx({ call, r })} />
          </div>
          <TokenStats
            t={t}
            loading={all.stats.isPending}
            s={{
              tvl: row?.tvl ?? null,
              volume: row?.volume ?? null,
              high: range.high,
              low: range.low,
              rangeSince: pricingSince && pricingSince > yearAgo ? pricingSince : null,
              pools: entries.length,
              rules: entries.reduce((s, e) => s + (e.stats?.rulesWatching ?? 0), 0),
              volumeCovered: totals(entries, all.now).covered,
            }}
          />
          <TokenAbout t={t} />
          <TokenActivity t={t} entries={entries} loading={all.stats.isPending} error={all.stats.isError} onRetry={() => all.stats.refetch()} />
        </div>
        <aside className="flex w-[360px] shrink-0 flex-col gap-10 below-1025:hidden" aria-label={`Your ${token.symbol}`}>
          {canOrder && pair && (
            <section id="token-ticket" aria-label={`Order ${token.symbol} at a price`} className="flex flex-col gap-4 rounded-[24px] border border-surface3 p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-[535] text-neutral1">Order</h2>
                <Link href={tradeHref(pair, { side, type })} className="inline-flex items-center gap-0.5 text-sm text-neutral2 hover:text-neutral1">
                  Open in Trade <ArrowRightIcon className="size-3.5" aria-hidden />
                </Link>
              </div>
              <OrderForm
                pair={pair}
                owner={address}
                side={side}
                type={type}
                onSide={(s) => {
                  setSide(s);
                  setType(s === "sell" ? "sl" : "dip");
                }}
                onType={(t) => (side === "sell" ? SELL_TYPES : BUY_TYPES).includes(t) && setType(t)}
                onLevel={setDrafts}
              />
            </section>
          )}
          {canWrap && <div className="flex flex-col gap-2">{wrapButton(false)}</div>}
          <TokenHoldings t={t} h={holdings} onOrder={order} onRule={(call, r) => setRuleTx({ call, r })} />
        </aside>
      </div>
      <MobileBar>{actions(true)}</MobileBar>

      {wrapping && <WrapDialog chain={chain} direction={wrapping} onClose={() => setWrapping(null)} />}
      {ruleTx && <RuleTxDialog key={`${ruleTx.r.id}-${ruleTx.call}`} call={ruleTx.call} r={ruleTx.r} tick={slot.data?.tick ?? 0} name="Order" onSwitch={(call) => setRuleTx({ ...ruleTx, call })} onClose={() => setRuleTx(null)} />}
    </div>
  );
}
