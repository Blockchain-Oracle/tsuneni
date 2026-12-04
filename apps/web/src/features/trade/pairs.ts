"use client";
// Which pool a Trade ticket trades in, kept in the URL so a link opens the same ticket: `/trade?chain=base&pool=0x…`
// (the pool), `tab=order|swap|recurring|mix`, `side=buy|sell`, `type=tp|sl|both|dip|pump`. The choices are this mode's
// pools people trade in (the demo and Try pools; never the live-loop or bench pools, which are measurements).
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { type PriceFrame, frameFor } from "@/lib/price";
import { type ChainConfig, chainList, type Pool } from "@/modes/testnet";
import { BUY_TYPES, type OrderType, SELL_TYPES, type Side } from "./encode-order";

export type Pair = { chain: ChainConfig; pool: Pool; frame: PriceFrame };
export type TradeTab = "order" | "swap" | "recurring" | "mix";
export const TABS: { key: TradeTab; label: string }[] = [
  { key: "order", label: "Order" },
  { key: "swap", label: "Swap" },
  { key: "recurring", label: "Recurring" },
  { key: "mix", label: "Keep a mix" },
];

/** Every pool a person can trade in, chain by chain. */
export function tradePairs(): Pair[] {
  return chainList.flatMap((chain) =>
    [...chain.pools, ...chain.tryPools]
      .filter((p, i, all) => all.findIndex((q) => q.id.toLowerCase() === p.id.toLowerCase()) === i)
      .flatMap((pool) => {
        const frame = frameFor(chain, pool.key.currency0, pool.key.currency1);
        return frame ? [{ chain, pool, frame }] : [];
      }),
  );
}

/** A native-ETH base can be bought but not sold by an order: Permit2 moves ERC-20s only. */
export const nativeBase = (f: PriceFrame) => /^0x0{40}$/i.test(f.base.address);

export type TradeState = {
  pair: Pair;
  tab: TradeTab;
  side: Side;
  type: OrderType;
  set: (patch: Partial<{ chain: string; pool: string; tab: TradeTab; side: Side; type: OrderType }>) => void;
};

export function useTrade(): TradeState {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const pairs = tradePairs();
  const chainKey = params.get("chain");
  const poolId = params.get("pool")?.toLowerCase();
  const pair =
    pairs.find((p) => p.pool.id.toLowerCase() === poolId && (!chainKey || p.chain.key === chainKey)) ?? pairs.find((p) => p.chain.key === chainKey) ?? pairs[0]!;
  const tab = (TABS.find((t) => t.key === params.get("tab"))?.key ?? "order") as TradeTab;
  // a native-ETH pool sells nothing by order: it opens on Buy
  const askedSide = params.get("side") === "buy" ? "buy" : params.get("side") === "sell" ? "sell" : null;
  const side: Side = nativeBase(pair.frame) ? "buy" : (askedSide ?? "sell");
  const types = side === "sell" ? SELL_TYPES : BUY_TYPES;
  const askedType = params.get("type") as OrderType | null;
  const type: OrderType = askedType && types.includes(askedType) ? askedType : side === "sell" ? "sl" : "dip";
  const set = useCallback(
    (patch: Partial<{ chain: string; pool: string; tab: TradeTab; side: Side; type: OrderType }>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v == null) next.delete(k);
        else next.set(k, String(v));
      }
      // a new side picks its own type
      if (patch.side && !patch.type) next.delete("type");
      router.replace(`${path}?${next.toString()}`, { scroll: false });
    },
    [params, path, router],
  );
  return { pair, tab, side, type, set };
}

/** A link to the ticket: `/trade?chain=…&pool=…` with any tab, side and type. */
export function tradeHref(p: { chain: ChainConfig; pool: Pool }, extra: Partial<{ tab: TradeTab; side: Side; type: OrderType }> = {}) {
  const q = new URLSearchParams({ chain: p.chain.key, pool: p.pool.id });
  for (const [k, v] of Object.entries(extra)) if (v) q.set(k, v);
  return `/trade?${q.toString()}`;
}
