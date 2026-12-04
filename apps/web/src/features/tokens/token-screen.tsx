"use client";
// Token home (the app spec "Token home"): a token on one chain, laid out like a position's home. Left: WETH's price
// on the pool your orders trade in, with each order's level drawn on it. Right: your balance and its worth, your
// orders as cards (a waiting next step says what it waits for), the allowances, and Wrap / Unwrap for ETH and WETH.

import { ArrowLeftRightIcon, ArrowRightIcon, CheckIcon, InfoIcon, PlusIcon, TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { type Address, erc20Abi } from "viem";
import { useBalance, useReadContract } from "wagmi";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { StatusChip } from "@/components/marks/status-chip";
import { ChainLogo, TokenLogo, AmountText, Unit } from "@/components/marks/token-pair";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAccountIndex, useBudgets, usePoolPrice, usePrices } from "@/features/data/hooks";
import { OrderDialog } from "@/features/orders/order-dialog";
import { PriceChart } from "@/features/position/price-chart";
import { type RuleCall, RuleControls, RuleTxDialog, StoppedNote } from "@/features/position/rule-controls";
import { useWayIn } from "@/features/try/way-in";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { useNow } from "@/hooks/use-now";
import { ago, amount as fmt, pct, price as fmtPrice, units } from "@/lib/format";
import type { RuleRow } from "@/lib/indexer";
import { PERMIT2 } from "@/lib/permit2";
import { frameFor, priceAt } from "@/lib/price";
import { describe, glyphOf, nextTrigger, OUTCOME, reasonText, stateLabel, stateOf, stateTone, triggerTicks } from "@/lib/rules";
import { type ChainConfig, POOL_TAG, poolOn, tokenOn } from "@/modes/testnet";
import { type ChainToken, ordersFor, orderSide, pricePool, tokenHref, tokensOf, valueOf, weth } from "./tokens";
import { WrapDialog } from "./wrap-dialog";

const INTERVALS = { "1D": 86400, "1W": 7 * 86400, "1M": 30 * 86400, All: 0 } as const;

export function TokenScreen({ chain, t }: { chain: ChainConfig; t: ChainToken }) {
  const { address } = useConnectedWallet();
  const wayIn = useWayIn();
  const now = useNow();
  const token = t.token;

  const idx = useAccountIndex(address ?? "");
  const orders = t.native ? [] : ordersFor(idx.data?.rules, chain, token);
  const liveOrders = orders.filter((r) => ["watching", "mirroring", "waiting"].includes(stateOf(r)));
  // the chart shows the pool your orders trade in (their levels are that pool's price); else the chain's demo pool
  const orderPool = liveOrders.find((r) => r.actionPool)?.actionPool;
  const fallback = pricePool(chain);
  const chartPool = (orderPool && poolOn(chain, orderPool)) || (fallback ? poolOn(chain, fallback.id) : undefined);
  const frame = chartPool ? frameFor(chain, chartPool.key.currency0, chartPool.key.currency1) : undefined;
  const slot = usePoolPrice(chain.id, chartPool?.id);
  const wethPrice = frame && slot.data ? priceAt(frame, slot.data.tick) : null;
  const prices = usePrices(chain.id, chartPool?.id);
  const [interval, setInterval] = useState<keyof typeof INTERVALS>("1W");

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

  // the last time one of these orders couldn't fill for want of funds or allowance (`order-funds-short`)
  const keys = new Set(orders.map((r) => r.id));
  const short = (idx.data?.actions ?? []).find((a) => a.ruleKey && keys.has(a.ruleKey) && a.status === OUTCOME.SKIPPED && a.reason === 17);
  const expiresSoon = !!allowance && liveOrders.some((r) => r.tokenIn?.toLowerCase() === token.address.toLowerCase()) && now > 0 && allowance.expiration * 1000 - now < 3 * 86_400_000;

  const [ordering, setOrdering] = useState(false);
  const [wrapping, setWrapping] = useState<"wrap" | "unwrap" | null>(null);
  const [ruleTx, setRuleTx] = useState<{ call: RuleCall; r: RuleRow } | null>(null);

  // each order's level on the chart: solid for one watching, dashed for a next step still waiting for its exit
  const lines =
    frame && chartPool
      ? orders
          .filter((r) => r.actionPool?.toLowerCase() === chartPool.id.toLowerCase() && !["deleted", "completed"].includes(stateOf(r)))
          .flatMap((r) =>
            triggerTicks(r).map((tick) => ({
              price: priceAt(frame, tick),
              // a next step still waiting for its exit is drawn in the wait colour (look.md: amber means waiting)
              tone: stateOf(r) === "watching" ? ("signal" as const) : ("wait" as const),
              dashed: stateOf(r) !== "watching",
              title: `${stateOf(r) === "waiting" ? "Next step · " : ""}${r.tokenIn?.toLowerCase() === frame.base.address.toLowerCase() ? "Sell" : "Buy"} ${fmtPrice(priceAt(frame, tick))}`,
            })),
          )
      : [];
  const windowStart = INTERVALS[interval] && now ? now / 1000 - INTERVALS[interval] : 0;
  const points = (prices.data ?? []).filter((p) => Number(p.time) >= windowStart).map((p) => ({ time: Number(p.time), price: frame ? priceAt(frame, p.tick) : 0 }));
  const w = weth(chain);
  const isWeth = token.address.toLowerCase() === w.address.toLowerCase();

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
        <Link href={`/positions/v4/${chain.key}/${parent.tokenId}`} className="text-signal-ink hover:underline">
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

  const actions = (
    <div className="flex flex-wrap gap-2">
      {(t.native || isWeth) && address && (
        <Button variant="outline" onClick={() => setWrapping(t.native ? "wrap" : "unwrap")}>
          <ArrowLeftRightIcon data-icon="inline-start" /> {t.native ? "Wrap into WETH" : "Unwrap into ETH"}
        </Button>
      )}
      {!t.native && (
        <Button variant="signal" onClick={() => (address ? setOrdering(true) : wayIn.open({ action: "place an order" }))}>
          <PlusIcon data-icon="inline-start" /> Add order
        </Button>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <TokenLogo token={token} size={40} />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{token.symbol}</h1>
            <p className="mt-0.5 flex items-center gap-1.5 text-sm text-ink-3">
              {token.name} · <ChainLogo chain={chain} size={12} /> {chain.name}
            </p>
          </div>
        </div>
        {actions}
      </div>

      {t.native && (
        <Alert>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            Orders and our pools trade WETH, not ETH: wrap it first, one for one.
            <Link href={tokenHref({ chain, key: w.address.toLowerCase() })} className="inline-flex items-center gap-1 text-signal-ink hover:underline">
              WETH on {chain.name} <ArrowRightIcon className="size-3.5" />
            </Link>
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        {/* left: the price, with every order's level on it */}
        <section className="flex flex-col gap-3 rounded-lg border bg-card p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="num-display text-2xl font-medium">{wethPrice == null ? <Skeleton className="h-8 w-32" /> : <>{fmtPrice(wethPrice)} <span className="text-sm font-normal text-ink-3">USDC</span></>}</div>
              <div className="text-xs text-ink-3">
                WETH · {POOL_TAG} price
                {chartPool && (
                  <>
                    {" · "}
                    <Link href={`/explore/pools/${chain.key}/${chartPool.id}`} className="whitespace-nowrap text-signal-ink hover:underline">
                      {chartPool.label}
                    </Link>
                  </>
                )}
              </div>
            </div>
            <ToggleGroup type="single" variant="outline" size="sm" value={interval} onValueChange={(x) => x && setInterval(x as keyof typeof INTERVALS)}>
              {Object.keys(INTERVALS).map((k) => (
                <ToggleGroupItem key={k} value={k} className="text-xs">
                  {k}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
          {points.length >= 2 ? (
            <PriceChart height={280} points={points} live={wethPrice} lines={lines} windowStart={windowStart} />
          ) : prices.isLoading ? (
            <Skeleton className="h-[280px] w-full" />
          ) : (
            <p className="rounded-md bg-muted px-4 py-8 text-center text-sm text-ink-2">{prices.isError ? "Can't read the price history right now." : "No swaps in this window: pick a longer one."}</p>
          )}
        </section>

        {/* right: what you hold, your orders, the allowances */}
        <div className="flex flex-col gap-4">
          <section className="rounded-lg border bg-card p-5">
            {!address ? (
              <div className="flex flex-col gap-3">
                <p className="text-sm text-ink-2">Your balance and orders show with a wallet.</p>
                <Button variant="outline" size="sm" className="w-fit" onClick={() => wayIn.open({ action: "see your balance" })}>
                  Try it, or connect
                </Button>
              </div>
            ) : (
              <>
                <div className="label-micro">Your balance</div>
                <div className="num-display mt-1 text-2xl font-medium">{balance == null ? <Skeleton className="h-8 w-28" /> : <>{units(balance, token.decimals, token.stable ? 4 : 5)} <Unit symbol={token.symbol} logo={token.logo} className="text-sm font-normal text-ink-3" /></>}</div>
                {!token.stable && worth != null && <div className="num text-xs text-ink-3">≈ {fmt(worth, 4)} <Unit symbol="USDC" size={12} /></div>}
              </>
            )}
          </section>

          {!t.native && address && (
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-medium">
                Your orders <span className="text-ink-3 num">{orders.length}</span>
              </h2>
              {short && (
                <Alert variant="destructive">
                  <AlertDescription>
                    Skipped {short.callbackTimeMs ? ago(Number(short.callbackTimeMs), now || undefined) : ""}: {reasonText[17]}.
                  </AlertDescription>
                </Alert>
              )}
              {idx.isLoading ? (
                <Skeleton className="h-16 w-full" />
              ) : orders.length === 0 ? (
                <Empty className="border border-dashed py-6">
                  <EmptyHeader>
                    <EmptyTitle>No orders on {token.symbol}</EmptyTitle>
                    <EmptyDescription>{token.stable ? "e.g. buy WETH with 5 USDC if it falls 5%." : "e.g. sell 0.001 WETH if it rises 5%, or falls 5%."}</EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <Button size="sm" onClick={() => setOrdering(true)}>
                      <PlusIcon data-icon="inline-start" /> Add order
                    </Button>
                  </EmptyContent>
                </Empty>
              ) : (
                <ul className="flex flex-col gap-2">
                  {orders.map((r) => {
                    const st = stateOf(r);
                    const next = st === "watching" ? nextTrigger(r, frame, wethPrice) : null;
                    const spend = spendOf(r);
                    const pool = r.actionPool ? poolOn(chain, r.actionPool) : undefined;
                    return (
                      <li key={r.id} className="rounded-lg border bg-card p-3">
                        <div className="flex items-start gap-2.5">
                          <span className="flex w-5 shrink-0 items-center justify-center">
                            <RuleGlyph kind={glyphOf(r, frame)} />
                          </span>
                          <span className="min-w-0 flex-1 text-sm">{orderText(r)}</span>
                          <StatusChip tone={stateTone[st]} live={st === "watching"}>
                            {stateLabel[st]}
                          </StatusChip>
                          <RuleControls r={r} name="Order" canAct={false} onPick={(call) => setRuleTx({ call, r })} />
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 pl-10 text-xs text-ink-3 num">
                          {next && (
                            <span className="text-signal-ink">
                              acts at {fmtPrice(next.price)} · {pct(next.pct, true)} from now
                            </span>
                          )}
                          {spend && <span><AmountText text={spend} size={11} /></span>}
                          {r.expiresAt && Number(r.expiresAt) > 0 && <span>until {new Date(Number(r.expiresAt) * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span>}
                          {pool && <span>{pool.label}</span>}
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
            <section className="flex flex-col gap-2 rounded-lg border bg-card p-4 text-sm">
              <h2 className="font-medium">Allowances</h2>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-ink-2">
                  Permit2
                  <Tooltip>
                    <TooltipTrigger aria-label="What Permit2 is">
                      <InfoIcon className="size-3.5 text-ink-3" />
                    </TooltipTrigger>
                    <TooltipContent className="max-w-64">A one-time approval shared by every app that uses Permit2; each order then signs its own limit.</TooltipContent>
                  </Tooltip>
                </span>
                <span>{toPermit2.data == null ? "…" : toPermit2.data > 0n ? <CheckIcon className="size-4 text-up" aria-label="Approved" /> : <span className="text-ink-3">not yet</span>}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-2">Tsuneni may pull</span>
                <span className="num">
                  {allowance
                    ? <>{allowance.amount >= 1n << 159n ? "any" : fmt(Number(allowance.amount) / 10 ** token.decimals)} <Unit symbol={token.symbol} logo={token.logo} size={12} /> · until {new Date(allowance.expiration * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</>
                    : "nothing"}
                </span>
              </div>
              {expiresSoon && (
                <p className="flex items-center gap-1.5 text-wait">
                  <TriangleAlertIcon className="size-4" /> Ends within 3 days: place the order again to extend it.
                </p>
              )}
              <Link href="/settings" className="text-xs text-signal-ink hover:underline">
                Revoke in Settings
              </Link>
            </section>
          )}

          <section className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-ink-3">Other tokens on {chain.name}</span>
            {tokensOf(chain)
              .filter((x) => x.key !== t.key)
              .map((x) => (
                <Button key={x.key} variant="outline" size="sm" asChild>
                  <Link href={tokenHref(x)}>
                    <TokenLogo token={x.token} size={16} /> {x.token.symbol}
                  </Link>
                </Button>
              ))}
          </section>
        </div>
      </div>

      {ordering && address && <OrderDialog owner={address as Address} initial={{ chainId: chain.id, side: orderSide(token) }} onClose={() => setOrdering(false)} />}
      {wrapping && <WrapDialog chain={chain} direction={wrapping} onClose={() => setWrapping(null)} />}
      {ruleTx && <RuleTxDialog key={`${ruleTx.r.id}-${ruleTx.call}`} call={ruleTx.call} r={ruleTx.r} tick={slot.data?.tick ?? 0} name="Order" onSwitch={(call) => setRuleTx({ ...ruleTx, call })} onClose={() => setRuleTx(null)} />}
    </div>
  );
}
