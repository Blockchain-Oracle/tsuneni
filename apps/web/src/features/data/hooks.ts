"use client";
// Data for the four places. Index data (rules, actions, proofs) from the indexer; live state (prices, liquidity, fees,
// balances, budgets) from the chains. Each query's refresh matches how fast it changes (PLAN §2 "Web app").
import { useQueries, useQuery } from "@tanstack/react-query";
import type { Address } from "viem";
import { type LivePosition, ownedPositionIds, readBudgets, readPosition, readSlot0, readWallet } from "@/lib/chain";
import { toNumber } from "@/lib/format";
import { indexer } from "@/lib/indexer";
import { type PriceFrame, frameFor, priceAt } from "@/lib/price";
import { type ChainConfig, chainById, chainList } from "@/modes/testnet";

export function useAccountIndex(address: string) {
  return useQuery({
    queryKey: ["account", address.toLowerCase()],
    queryFn: () => indexer.account(address),
    enabled: !!address,
    refetchInterval: 10_000,
  });
}

/** Position NFTs the wallet holds now (Blockscout), per chain. A failed lookup is reported, never shown as "none". */
export function useOwnedIds(address: string) {
  return useQueries({
    queries: chainList.map((chain) => ({
      queryKey: ["owned", chain.id, address.toLowerCase()],
      queryFn: () => ownedPositionIds(chain, address as Address),
      staleTime: 15_000,
      refetchInterval: 30_000,
    })),
  });
}

export function useLivePositions(keys: { chainId: number; tokenId: string }[]) {
  return useQueries({
    queries: keys.map((k) => ({
      queryKey: ["position-live", k.chainId, k.tokenId],
      queryFn: () => readPosition(k.chainId, BigInt(k.tokenId)),
      staleTime: 15_000,
      refetchInterval: 15_000,
    })),
  });
}

export function useLivePosition(chainId: number, tokenId: string, fast = false) {
  return useQuery({
    queryKey: ["position-live", chainId, tokenId],
    queryFn: () => readPosition(chainId, BigInt(tokenId)),
    refetchInterval: fast ? 4_000 : 15_000,
    retry: 1,
  });
}

export function usePoolPrice(chainId: number, poolId: `0x${string}` | undefined) {
  return useQuery({
    queryKey: ["slot0", chainId, poolId],
    queryFn: () => readSlot0(chainId, poolId!),
    enabled: !!poolId,
    refetchInterval: 4_000,
  });
}

export function useWallet(address: string) {
  return useQueries({
    queries: chainList.map((chain) => ({
      queryKey: ["wallet", chain.id, address.toLowerCase()],
      queryFn: () => readWallet(chain, address as Address),
      staleTime: 10_000,
      refetchInterval: 20_000,
    })),
  });
}

export function useBudgets(address: string) {
  return useQueries({
    queries: chainList.map((chain) => ({
      queryKey: ["budgets", chain.id, address.toLowerCase()],
      queryFn: () => readBudgets(chain, address as Address),
      staleTime: 10_000,
      refetchInterval: 20_000,
    })),
  });
}

export function usePositionIndex(chainId: number, tokenId: string, fast = false) {
  return useQuery({
    queryKey: ["position-index", chainId, tokenId],
    queryFn: () => indexer.position(chainId, tokenId),
    refetchInterval: fast ? 3_000 : 10_000,
  });
}

export function usePrices(chainId: number, poolId: string | undefined) {
  return useQuery({
    queryKey: ["prices", chainId, poolId],
    queryFn: () => indexer.prices(chainId, poolId!),
    enabled: !!poolId,
    refetchInterval: 15_000,
  });
}

export function useAction(id: string | null) {
  return useQuery({
    queryKey: ["action", id],
    queryFn: () => indexer.action(id!),
    enabled: !!id,
    // keep reading until both legs of a reactive proof are in
    refetchInterval: (q) => (q.state.data?.action.proof && !q.state.data.action.proof.latencyMs ? 2_000 : false),
    // a proof link opened before the index has the action: keep asking for about a minute, not one "not found"
    retry: (n, e) => (e instanceof Error && e.message === "not indexed" ? n < 20 : n < 2),
    retryDelay: (n, e) => (e instanceof Error && e.message === "not indexed" ? 3_000 : Math.min(1_000 * 2 ** n, 8_000)),
  });
}

/** A live position seen through the price people read: frame, displayed price, range and value in the quote token. */
export type Valued = {
  live: LivePosition;
  frame: PriceFrame | undefined;
  price: number | null;
  low: number | null;
  high: number | null;
  inRange: boolean;
  value: number | null;
  fees: number | null;
  base: { amount: number; fees: number } | null;
  quote: { amount: number; fees: number } | null;
};

export function valued(live: LivePosition): Valued {
  const frame = frameFor(live.chain, live.poolKey.currency0, live.poolKey.currency1);
  const inRange = live.tick >= live.tickLower && live.tick < live.tickUpper;
  if (!frame) return { live, frame, price: null, low: null, high: null, inRange, value: null, fees: null, base: null, quote: null };
  const price = priceAt(frame, live.tick);
  const [a, b] = [priceAt(frame, live.tickLower), priceAt(frame, live.tickUpper)];
  const a0 = toNumber(live.amount0, frame.dec0);
  const a1 = toNumber(live.amount1, frame.dec1);
  const f0 = toNumber(live.fees0, frame.dec0);
  const f1 = toNumber(live.fees1, frame.dec1);
  const [baseAmt, quoteAmt, baseFees, quoteFees] = frame.inverted ? [a1, a0, f1, f0] : [a0, a1, f0, f1];
  return {
    live,
    frame,
    price,
    low: Math.min(a, b),
    high: Math.max(a, b),
    inRange,
    value: quoteAmt + baseAmt * price,
    fees: quoteFees + baseFees * price,
    base: { amount: baseAmt, fees: baseFees },
    quote: { amount: quoteAmt, fees: quoteFees },
  };
}

export const chainKeyOf = (chainId: number) => chainById(chainId)?.key ?? "base";
export const chainFromKey = (key: string): ChainConfig | undefined => chainList.find((c) => c.key === key);
