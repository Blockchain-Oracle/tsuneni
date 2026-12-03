"use client";
// Token home (surfaces/web.md "Token home"): a token on one chain, your balance and its worth, the price with your
// orders' lines, the orders that trade it with their controls, its Permit2 status, and Wrap / Unwrap for ETH and WETH.

import { ArrowLeftRightIcon, ArrowRightIcon, PlusIcon, TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { type Address, erc20Abi } from "viem";
import { useBalance, useReadContract } from "wagmi";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { StatusChip } from "@/components/marks/status-chip";
import { ChainLogo, TokenLogo } from "@/components/marks/token-pair";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useAccountIndex, useBudgets, usePoolPrice, usePrices } from "@/features/data/hooks";
import { OrderDialog } from "@/features/orders/order-dialog";
import { PriceChart } from "@/features/position/price-chart";
import { type RuleCall, RuleControls, RuleTxDialog, StoppedNote } from "@/features/position/rule-controls";
import { useWayIn } from "@/features/try/way-in";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { useNow } from "@/hooks/use-now";
import { ago, amount as fmt, price as fmtPrice, quoteValue, units } from "@/lib/format";
import type { RuleRow } from "@/lib/indexer";
import { PERMIT2 } from "@/lib/permit2";
import { priceAt } from "@/lib/price";
import { describe, glyphOf, OUTCOME, reasonText, stateLabel, stateOf, stateTone, triggerTicks } from "@/lib/rules";
import { type ChainConfig, poolOn } from "@/modes/testnet";
import { type ChainToken, ordersFor, orderSide, pricePool, tokenHref, tokensOf, valueOf, weth } from "./tokens";
import { WrapDialog } from "./wrap-dialog";

export function TokenScreen({ chain, t }: { chain: ChainConfig; t: ChainToken }) {
  const { address } = useConnectedWallet();
  const wayIn = useWayIn();
  const now = useNow();
  const token = t.token;
  const pp = pricePool(chain);
  const slot = usePoolPrice(chain.id, pp?.id);
  const wethPrice = pp && slot.data ? priceAt(pp.frame, slot.data.tick) : null;
  const prices = usePrices(chain.id, pp?.id);

  // your balance: native ETH from the chain, a token from its contract
  const eth = useBalance({ address, chainId: chain.id, query: { enabled: !!address && t.native } });
  const erc = useReadContract({ address: token.address, abi: erc20Abi, functionName: "balanceOf", args: address ? [address] : undefined, chainId: chain.id, query: { enabled: !!address && !t.native } });
  const balance = t.native ? eth.data?.value : erc.data;
  const worth = balance != null ? valueOf(token, balance, wethPrice) : null;

  // Permit2: the one-time approval, and what the Executor may still pull, until when
  const toPermit2 = useReadContract({ address: token.address, abi: erc20Abi, functionName: "allowance", args: address ? [address, PERMIT2] : undefined, chainId: chain.id, query: { enabled: !!address && !t.native } });
  const budgets = useBudgets(address ?? "");
  const line = budgets.flatMap((q) => q.data ?? []).find((b) => b.current && b.chain.id === chain.id);
  const allowance = line?.allowances.find((a) => a.token.toLowerCase() === token.address.toLowerCase());

  const idx = useAccountIndex(address ?? "");
  const orders = t.native ? [] : ordersFor(idx.data?.rules, chain, token);
  const liveOrders = orders.filter((r) => ["watching", "mirroring", "waiting"].includes(stateOf(r)));
  // the last time one of these orders couldn't fill for want of funds or allowance (`order-funds-short`)
  const keys = new Set(orders.map((r) => r.id));
  const short = (idx.data?.actions ?? []).find((a) => a.ruleKey && keys.has(a.ruleKey) && a.status === OUTCOME.SKIPPED && a.reason === 17);
  const expiresSoon = !!allowance && liveOrders.some((r) => r.tokenIn?.toLowerCase() === token.address.toLowerCase()) && now > 0 && allowance.expiration * 1000 - now < 3 * 86_400_000;

  const [ordering, setOrdering] = useState(false);
  const [wrapping, setWrapping] = useState<"wrap" | "unwrap" | null>(null);
  const [ruleTx, setRuleTx] = useState<{ call: RuleCall; r: RuleRow } | null>(null);

  // the orders' levels on this pool's price (orders in other pools are listed, not drawn)
  const lines = pp
    ? orders
        .filter((r) => r.actionPool?.toLowerCase() === pp.id.toLowerCase())
        .flatMap((r) => triggerTicks(r).map((tick) => ({ price: priceAt(pp.frame, tick), tone: "signal" as const, title: r.tokenIn?.toLowerCase() === token.address.toLowerCase() ? "sell" : "buy" })))
    : [];
  const points = (prices.data ?? []).map((p) => ({ time: Number(p.time), price: pp ? priceAt(pp.frame, p.tick) : 0 }));
  const w = weth(chain);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <TokenLogo token={token} size={40} />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{token.symbol}</h1>
            <p className="mt-0.5 flex items-center gap-1.5 text-sm text-ink-3">
              {token.name} · <ChainLogo chain={chain} size={12} /> {chain.name}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {(t.native || token.address.toLowerCase() === w.address.toLowerCase()) && address && (
            <Button variant="outline" onClick={() => setWrapping(t.native ? "wrap" : "unwrap")}>
              <ArrowLeftRightIcon data-icon="inline-start" /> {t.native ? "Wrap into WETH" : "Unwrap into ETH"}
            </Button>
          )}
          {!t.native && (
            <Button onClick={() => (address ? setOrdering(true) : wayIn.open({ action: "place an order" }))}>
              <PlusIcon data-icon="inline-start" /> Add order
            </Button>
          )}
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <div className="rounded-lg border bg-card p-4">
          <dt className="label-micro">Your balance</dt>
          <dd className="num-display mt-1 text-xl font-medium">
            {!address ? <span className="text-base text-ink-3">—</span> : balance == null ? <Skeleton className="h-7 w-24" /> : `${units(balance, token.decimals, token.stable ? 2 : 5)} ${token.symbol}`}
          </dd>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <dt className="label-micro">Worth</dt>
          <dd className="num-display mt-1 text-xl font-medium">{!address ? <span className="text-base text-ink-3">—</span> : worth == null ? <Skeleton className="h-7 w-20" /> : `${quoteValue(worth)} USDC`}</dd>
        </div>
        <div className="col-span-2 rounded-lg border bg-card p-4 sm:col-span-1">
          <dt className="label-micro">{token.stable ? "Price" : "WETH price"}</dt>
          <dd className="num-display mt-1 text-xl font-medium">{token.stable ? "1 USDC" : wethPrice == null ? <Skeleton className="h-7 w-20" /> : `${fmtPrice(wethPrice)} USDC`}</dd>
        </div>
      </dl>

      {!address && (
        <Alert>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            Your balance and orders show once a wallet is connected.
            <Button size="sm" variant="outline" onClick={() => wayIn.open({ action: "see your balance" })}>
              Try it, or connect
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {t.native && (
        <Alert>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            Orders and our pools trade WETH, not ETH: wrap ETH first (one for one), then place the order on WETH.
            <Link href={tokenHref({ chain, key: w.address.toLowerCase() })} className="inline-flex items-center gap-1 text-signal hover:underline">
              WETH on {chain.name} <ArrowRightIcon className="size-3.5" />
            </Link>
          </AlertDescription>
        </Alert>
      )}

      <section className="flex flex-col gap-3 rounded-xl border bg-card p-5">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold">WETH in USDC</h2>
          {pp && (
            <Link href={`/pool/${chain.key}/${pp.id}`} className="text-xs text-signal hover:underline">
              Open the pool
            </Link>
          )}
        </div>
        {points.length >= 2 ? (
          <PriceChart height={240} points={points} live={wethPrice} lines={lines} />
        ) : prices.isLoading ? (
          <Skeleton className="h-60 w-full" />
        ) : (
          <p className="rounded-md bg-muted px-4 py-8 text-center text-sm text-ink-2">{prices.isError ? "Can't read the price history right now." : "Not enough swaps yet to draw a chart."}</p>
        )}
      </section>

      {!t.native && address && (
        <section className="flex flex-col gap-3">
          <h2 className="text-base font-semibold">
            Your orders <span className="text-ink-3 num">{orders.length}</span>
          </h2>
          {short && (
            <Alert variant="destructive">
              <AlertDescription>
                The last try {short.callbackTimeMs ? ago(Number(short.callbackTimeMs), now || undefined) : ""} skipped: {reasonText[17]}. The order fills from your wallet: keep the {token.symbol} there, and its allowance live.
              </AlertDescription>
            </Alert>
          )}
          {idx.isLoading ? (
            <Skeleton className="h-16 w-full" />
          ) : orders.length === 0 ? (
            <Empty className="border border-dashed py-8">
              <EmptyHeader>
                <EmptyTitle>No orders on {token.symbol} yet</EmptyTitle>
                <EmptyDescription>
                  {token.stable ? "For example: buy WETH with 5 USDC if WETH falls 5%." : "For example: sell 0.001 WETH if it rises 5%, or if it falls 5%, whichever comes first."} Your tokens stay in your wallet until it fills.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button onClick={() => setOrdering(true)}>
                  <PlusIcon data-icon="inline-start" /> Add order
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <ul className="divide-y rounded-lg border bg-card">
              {orders.map((r) => {
                const st = stateOf(r);
                return (
                  <li key={r.id} className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-signal-soft">
                        <RuleGlyph kind={glyphOf(r, pp?.frame)} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">{describe(r, pp?.frame)}</span>
                        {/* its own pool: levels are that pool's price, which can sit apart from the chart's on Testnet */}
                        <span className="block text-xs text-ink-3">{r.actionPool ? (poolOn(chain, r.actionPool)?.label ?? "another pool") : ""} pool</span>
                      </span>
                      <StatusChip tone={stateTone[st]} live={st === "watching"}>
                        {stateLabel[st]}
                      </StatusChip>
                      <RuleControls r={r} name="Order" canAct={false} onPick={(call) => setRuleTx({ call, r })} />
                    </div>
                    <StoppedNote r={r} mine onRenew={() => setRuleTx({ call: "renew", r })} />
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {!t.native && address && (
        <section className="flex flex-col gap-2 rounded-xl border bg-card p-5 text-sm">
          <h2 className="text-base font-semibold">Allowances</h2>
          <p className="text-ink-2">
            Permit2:{" "}
            {toPermit2.data == null ? "…" : toPermit2.data > 0n ? "approved (once, for every app that uses Permit2)" : "not yet · your first order asks for it"}
          </p>
          <p className="text-ink-2">
            Tsuneni may pull:{" "}
            {allowance ? (
              <span className="num">
                {allowance.amount >= (1n << 159n) ? "any amount" : `up to ${fmt(Number(allowance.amount) / 10 ** token.decimals)} ${token.symbol}`} until{" "}
                {new Date(allowance.expiration * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
              </span>
            ) : (
              "nothing now"
            )}
            {" · "}
            <Link href="/settings" className="text-signal hover:underline">
              Revoke in Settings
            </Link>
          </p>
          {expiresSoon && (
            <p className="flex items-center gap-1.5 text-wait">
              <TriangleAlertIcon className="size-4" /> It ends within 3 days: orders on {token.symbol} stop filling then. Place the order again to sign a new one.
            </p>
          )}
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-medium text-ink-2">Other tokens on {chain.name}</h2>
        <div className="flex flex-wrap gap-2">
          {tokensOf(chain)
            .filter((x) => x.key !== t.key)
            .map((x) => (
              <Button key={x.key} variant="outline" size="sm" asChild>
                <Link href={tokenHref(x)}>
                  <TokenLogo token={x.token} size={16} /> {x.token.symbol}
                </Link>
              </Button>
            ))}
        </div>
      </section>

      {ordering && address && <OrderDialog owner={address as Address} initial={{ chainId: chain.id, side: orderSide(token) }} onClose={() => setOrdering(false)} />}
      {wrapping && <WrapDialog chain={chain} direction={wrapping} onClose={() => setWrapping(null)} />}
      {ruleTx && <RuleTxDialog key={`${ruleTx.r.id}-${ruleTx.call}`} call={ruleTx.call} r={ruleTx.r} tick={slot.data?.tick ?? 0} name="Order" onSwitch={(call) => setRuleTx({ ...ruleTx, call })} onClose={() => setRuleTx(null)} />}
    </div>
  );
}
