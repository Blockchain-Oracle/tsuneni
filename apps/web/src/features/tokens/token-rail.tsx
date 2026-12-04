"use client";
// The token page's own side: what you hold and what you've set on it. "Your balance" (the token's logo, its worth and
// the amount), then your orders on it as cards (a waiting next step says what it waits for), the allowances an order
// draws on, and a way in when no wallet is connected. On a wide screen it sits in the rail under the page's actions;
// at 1024 px and below the page draws it under the chart, as the reference stacks its balance there.

import { CheckIcon, InfoIcon, PlusIcon, TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { StatusChip } from "@/components/marks/status-chip";
import { AmountText, TokenMark, Unit } from "@/components/marks/token-pair";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { stable } from "@/features/explore/money";
import { type RuleCall, RuleControls, StoppedNote } from "@/features/position/rule-controls";
import { ago, amount as fmt, pct, price as fmtPrice, units } from "@/lib/format";
import type { RuleRow } from "@/lib/indexer";
import type { PriceFrame } from "@/lib/price";
import { glyphOf, nextTrigger, reasonText, stateLabel, stateOf, stateTone } from "@/lib/rules";
import { poolOn } from "@/modes/testnet";
import { type ChainToken, pricePool } from "./tokens";

export type Holdings = {
  address: string | undefined;
  balance: bigint | undefined;
  worth: number | null;
  orders: RuleRow[];
  ordersLoading: boolean;
  /** whether an order can trade this token here (native ETH only where our pools trade it, and only bought) */
  ordersHere: boolean;
  /** the order pool's frame (ETH in USDC) and its price now, for each order's next level */
  frame: PriceFrame | undefined;
  price: number | null;
  /** the last order skipped for want of funds or allowance, and when */
  short: { at: number | null } | null;
  permit2: bigint | undefined;
  allowance: { amount: bigint; expiration: number } | undefined;
  expiresSoon: boolean;
  orderText: (r: RuleRow) => ReactNode;
  spendOf: (r: RuleRow) => string | null;
  now: number;
};

export function TokenHoldings({ t, h, onOrder, onRule, onConnect }: { t: ChainToken; h: Holdings; onOrder: () => void; onRule: (call: RuleCall, r: RuleRow) => void; onConnect: () => void }) {
  const { token, chain } = t;
  const base = pricePool(chain)?.frame.base.symbol ?? "WETH";
  if (!h.address)
    return (
      <section className="flex flex-col gap-3 rounded-[20px] border border-surface3 p-4" aria-label="Your balance">
        <p className="text-base text-neutral2">Your {token.symbol} balance and your orders on it show here with a wallet.</p>
        <Button variant="signal-soft" size="xl" className="w-fit" onClick={onConnect}>
          Connect wallet
        </Button>
      </section>
    );
  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4" aria-label="Your balance">
        <h2 className="text-base text-neutral2">Your balance</h2>
        {h.balance == null ? (
          <Skeleton className="h-8 w-40" />
        ) : (
          <div className="flex items-center gap-3">
            <TokenMark token={token} chain={chain} size={32} />
            <div className="flex flex-col">
              <span className="text-base num">{token.stable || h.worth == null ? `${units(h.balance, token.decimals, token.stable ? 2 : 5)} ${token.symbol}` : stable(h.worth, { compact: false })}</span>
              {!token.stable && h.worth != null && (
                <span className="text-sm text-neutral2 num">
                  {units(h.balance, token.decimals, 5)} {token.symbol}
                </span>
              )}
            </div>
          </div>
        )}
      </section>

      {h.ordersHere && (
        <section className="flex flex-col gap-3" aria-label="Your orders">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base text-neutral2">
              Your orders <span className="num">{h.orders.length || ""}</span>
            </h2>
            {h.orders.length > 0 && (
              <Button variant="ghost" size="sm" onClick={onOrder}>
                <PlusIcon data-icon="inline-start" /> Add
              </Button>
            )}
          </div>
          {h.short && (
            <Alert variant="destructive">
              <AlertDescription>
                Skipped {h.short.at ? ago(h.short.at, h.now || undefined) : ""}: {reasonText[17]}.
              </AlertDescription>
            </Alert>
          )}
          {h.ordersLoading ? (
            <Skeleton className="h-16 w-full rounded-2xl" />
          ) : h.orders.length === 0 ? (
            <div className="flex flex-col items-start gap-3 rounded-[20px] border border-dashed border-surface3 p-4">
              <p className="text-sm text-neutral2">{token.stable ? `An order spends ${token.symbol} on ${base} at your price, e.g. 5 ${token.symbol} if ${base} falls 5%.` : t.native ? `An order buys ${token.symbol} with USDC at your price, e.g. 5 USDC if ${token.symbol} falls 5%.` : `An order sells at your price, e.g. 0.001 ${token.symbol} if it rises 5%, or falls 5%.`}</p>
              <Button variant="signal-soft" size="lg" onClick={onOrder}>
                <PlusIcon data-icon="inline-start" /> Order at a price
              </Button>
            </div>
          ) : (
            <ul className="flex flex-col gap-2">
              {h.orders.map((r) => {
                const st = stateOf(r);
                const next = st === "watching" ? nextTrigger(r, h.frame, h.price) : null;
                const spend = h.spendOf(r);
                const pool = r.actionPool ? poolOn(chain, r.actionPool) : undefined;
                return (
                  <li key={r.id} className="rounded-2xl border border-surface3 p-3">
                    <div className="flex items-start gap-2.5">
                      <span className="flex w-5 shrink-0 items-center justify-center pt-0.5">
                        <RuleGlyph kind={glyphOf(r, h.frame)} />
                      </span>
                      <span className="min-w-0 flex-1 text-sm">{h.orderText(r)}</span>
                      <StatusChip tone={stateTone[st]} live={st === "watching"}>
                        {stateLabel[st]}
                      </StatusChip>
                      <RuleControls r={r} name="Order" canAct={false} onPick={(call) => onRule(call, r)} />
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 pl-[30px] text-xs text-neutral2 num">
                      {next && (
                        <span className="text-accent1-ink">
                          acts at {fmtPrice(next.price)} · {pct(next.pct, true)} from now
                        </span>
                      )}
                      {spend && (
                        <span>
                          <AmountText text={spend} size={11} />
                        </span>
                      )}
                      {r.expiresAt && Number(r.expiresAt) > 0 && <span>until {new Date(Number(r.expiresAt) * 1000).toLocaleDateString("en-US", { day: "numeric", month: "short" })}</span>}
                      {pool && (
                        <Link href={`/explore/pools/${chain.key}/${pool.id}`} className="hover:text-neutral1">
                          {pool.label}
                        </Link>
                      )}
                    </div>
                    <StoppedNote r={r} mine onRenew={() => onRule("renew", r)} />
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {!t.native && (
        <section className="flex flex-col gap-2 text-sm" aria-label="Allowances">
          <h2 className="text-base text-neutral2">Allowances</h2>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5">
              Permit2
              <Tooltip>
                <TooltipTrigger aria-label="What Permit2 is" className="text-neutral3 hover:text-neutral2">
                  <InfoIcon className="size-3.5" />
                </TooltipTrigger>
                <TooltipContent className="max-w-64">A one-time approval shared by every app that uses Permit2; each order then signs its own limit.</TooltipContent>
              </Tooltip>
            </span>
            <span>{h.permit2 == null ? <Skeleton className="h-4 w-12" /> : h.permit2 > 0n ? <CheckIcon className="size-4 text-success" aria-label="Approved" /> : <span className="text-neutral2">Not yet</span>}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span>Tsuneni may pull</span>
            <span className="text-right num">
              {h.allowance ? (
                <>
                  {h.allowance.amount >= 1n << 159n ? "Any" : fmt(Number(h.allowance.amount) / 10 ** token.decimals)} <Unit symbol={token.symbol} logo={token.logo} size={12} /> · until{" "}
                  {new Date(h.allowance.expiration * 1000).toLocaleDateString("en-US", { day: "numeric", month: "short" })}
                </>
              ) : (
                <span className="text-neutral2">Nothing</span>
              )}
            </span>
          </div>
          {h.expiresSoon && (
            <p className="flex items-center gap-1.5 text-warning-hovered dark:text-warning">
              <TriangleAlertIcon className="size-4" /> Ends within 3 days: place the order again to extend it.
            </p>
          )}
          <Link href="/settings" className="w-fit text-xs text-accent1-ink hover:underline">
            Revoke in Settings
          </Link>
        </section>
      )}
    </div>
  );
}
