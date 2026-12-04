"use client";
// The Portfolio's Tokens tab (the app spec "Tokens"): each chain's ETH, WETH and USDC with balance, worth and the
// orders on it; each row opens the token's home, and its menu adds an order or wraps / unwraps.

import { useQueries } from "@tanstack/react-query";
import { ArrowLeftRightIcon, MoreHorizontalIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { Address } from "viem";
import { ChainLogo, TokenLogo, Unit } from "@/components/marks/token-pair";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { OrderDialog } from "@/features/orders/order-dialog";
import { readSlot0, type WalletLine } from "@/lib/chain";
import { balance, quoteValue } from "@/lib/format";
import type { RuleRow } from "@/lib/indexer";
import { priceAt } from "@/lib/price";
import { type ChainConfig, chainList, poolOn } from "@/modes/testnet";
import { type ChainToken, ordersFor, orderSide, pricePool, tokenHref, tokensOf, valueOf, weth } from "./tokens";
import { WrapDialog } from "./wrap-dialog";

export function TokensTab({
  address,
  mine,
  wallets,
  rules,
  chainKey = "all",
}: {
  address: Address;
  mine: boolean;
  wallets: { data?: WalletLine; isError: boolean }[];
  rules: RuleRow[] | undefined;
  /** the Portfolio's chain filter ("all" or a chain's key) */
  chainKey?: string;
}) {
  const prices = useQueries({
    queries: chainList.map((c) => {
      const pp = pricePool(c);
      return { queryKey: ["slot0", c.id, pp?.id], queryFn: () => readSlot0(c.id, pp!.id), enabled: !!pp, refetchInterval: 15_000 };
    }),
  });
  const [ordering, setOrdering] = useState<ChainToken | null>(null);
  const [wrapping, setWrapping] = useState<{ chain: ChainConfig; direction: "wrap" | "unwrap" } | null>(null);
  const wethPrice = (i: number) => {
    const pp = pricePool(chainList[i]!);
    const s = prices[i]?.data;
    return pp && s ? priceAt(pp.frame, s.tick) : null;
  };

  return (
    <>
      <ul className="divide-y rounded-lg border bg-card">
        {chainList.flatMap((c, i) => {
          if (chainKey !== "all" && c.key !== chainKey) return [];
          const w = wallets[i];
          return tokensOf(c).map((t) => {
            const raw = !w?.data ? null : t.native ? w.data.eth : (w.data.tokens.find((x) => x.address.toLowerCase() === t.token.address.toLowerCase())?.balance ?? 0n);
            const worth = raw != null ? valueOf(t.token, raw, wethPrice(i)) : null;
            const all = t.native ? [] : ordersFor(rules, c, t.token);
            const selling = all.filter((r) => r.tokenIn?.toLowerCase() === t.token.address.toLowerCase()).length;
            const buying = all.length - selling;
            const isWeth = t.token.address.toLowerCase() === weth(c).address.toLowerCase();
            return (
              <li key={`${c.id}-${t.key}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/40">
                <Link href={tokenHref(t)} className="flex min-w-0 flex-1 items-center gap-3 focus-visible:outline-none">
                  <span className="relative">
                    <TokenLogo token={t.token} size={32} />
                    <span className="absolute -right-1 -bottom-1 rounded-full bg-card p-px">
                      <ChainLogo chain={c} size={14} />
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{t.token.symbol}</span>
                    <span className="block text-xs text-ink-3">
                      {c.name}
                      {selling > 0 ? ` · ${selling} order${selling === 1 ? "" : "s"} selling it` : ""}
                      {buying > 0 ? ` · ${buying} order${buying === 1 ? "" : "s"} buying it` : ""}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block text-sm num">{raw == null ? w?.isError ? "—" : <Skeleton className="h-4 w-16" /> : balance(raw, t.token.decimals, t.token.stable ? 4 : 5)}</span>
                    {/* USDC is its own worth */}
                    {!t.token.stable && <span className="block text-xs text-ink-3 num">{worth == null ? (raw == null ? "" : "no price") : <>≈ {quoteValue(worth)} <Unit symbol="USDC" size={12} /></>}</span>}
                  </span>
                </Link>
                {mine && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`${t.token.symbol} on ${c.name}: more`}>
                        <MoreHorizontalIcon />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuGroup>
                        {!t.native && (
                          <DropdownMenuItem onSelect={() => setOrdering(t)}>
                            <PlusIcon /> Add order
                          </DropdownMenuItem>
                        )}
                        {(t.native || isWeth) && (
                          <DropdownMenuItem onSelect={() => setWrapping({ chain: c, direction: t.native ? "wrap" : "unwrap" })}>
                            <ArrowLeftRightIcon /> {t.native ? "Wrap into WETH" : "Unwrap into ETH"}
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </li>
            );
          });
        })}
      </ul>
      <p className="mt-2 text-xs text-ink-3">Worth at each chain&apos;s {chainList.map((c) => pricePool(c) && `${c.name.replace(" Sepolia", "")} ${poolOn(c, pricePool(c)!.id)?.label ?? ""}`).filter(Boolean).join(" · ")} Testnet pool price</p>
      {ordering && <OrderDialog owner={address} initial={{ chainId: ordering.chain.id, side: orderSide(ordering.token) }} onClose={() => setOrdering(null)} />}
      {wrapping && <WrapDialog chain={wrapping.chain} direction={wrapping.direction} onClose={() => setWrapping(null)} />}
    </>
  );
}
