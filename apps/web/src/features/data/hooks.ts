"use client";
// Data for the four places. Index data (rules, actions, proofs) from the indexer; live state (prices, liquidity, fees,
// balances, budgets) from the chains. Each query's refresh matches how fast it changes (PLAN §2 "Web app").
import { useQueries, useQuery } from "@tanstack/react-query";
import type { Address } from "viem";
import { ownedPositionIds, readBudgets, readPosition, readSlot0, readWallet } from "@/lib/chain";
import { type LeaderKind, type LeaderWindow, indexer } from "@/lib/indexer";
import { type ChainConfig, chainById, chainList } from "@/modes/testnet";

export function useAccountIndex(address: string) {
  return useQuery({
    queryKey: ["account", address.toLowerCase()],
    queryFn: () => indexer.account(address),
    enabled: !!address,
    refetchInterval: 10_000,
  });
}

/** The board (Leaders): LPs by profit to date, traders by a window. The indexer caches each board a minute; `me` adds
 *  the connected wallet's own row. The last board stays on screen while a new filter loads. */
export function useLeaders<K extends LeaderKind>(kind: K, o: { window?: LeaderWindow; chain?: number; me?: string } = {}) {
  return useQuery({
    queryKey: ["leaders", kind, kind === "trader" ? (o.window ?? "7d") : "all", o.chain ?? 0, o.me?.toLowerCase() ?? ""],
    queryFn: () => indexer.leaders(kind, o),
    staleTime: 30_000,
    refetchInterval: 60_000,
    placeholderData: (prev) => prev,
  });
}

/** A wallet's PnL over time for its page's chart (LP: to date; trader: the window's trades at each moment's price). */
export function useWalletPnl(address: string, kind: LeaderKind, window: LeaderWindow) {
  return useQuery({
    queryKey: ["wallet-pnl", address.toLowerCase(), kind, window],
    queryFn: () => indexer.walletPnl(address, kind, window),
    enabled: !!address,
    staleTime: 30_000,
    refetchInterval: 60_000,
    placeholderData: (prev) => prev,
  });
}

/** Position ids, with `partial` set when the explorer didn't answer and the list is only what the index knows. */
export type OwnedIds = bigint[] & { partial?: boolean };

/** Position NFTs the wallet holds now (Blockscout), per chain. When the explorer won't answer (Base's sits behind a bot
 *  check), the index's list of the positions it holds in our pools stands in, marked partial; with both down it fails,
 *  reported, never shown as "none". */
export function useOwnedIds(address: string) {
  return useQueries({
    queries: chainList.map((chain) => ({
      queryKey: ["owned", chain.id, address.toLowerCase()],
      queryFn: async (): Promise<OwnedIds> => {
        try {
          return await ownedPositionIds(chain, address as Address);
        } catch (e) {
          const acct = await indexer.account(address).catch(() => null);
          if (!acct) throw e;
          const ids: OwnedIds = (acct.held ?? []).filter((h) => h.chainId === chain.id).map((h) => BigInt(h.tokenId));
          ids.partial = true;
          return ids;
        }
      },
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

/** Several pools' slot0 at once (the same cache as usePoolPrice), e.g. to show how far each is from another. */
export function usePoolPrices(chainId: number, poolIds: `0x${string}`[], enabled = true) {
  return useQueries({
    queries: poolIds.map((poolId) => ({
      queryKey: ["slot0", chainId, poolId],
      queryFn: () => readSlot0(chainId, poolId),
      enabled,
      refetchInterval: 4_000,
    })),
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

/** One copy (generation 5) with its follow, the leader's event and the protection it armed. */
export function useCopy(id: string | null) {
  return useQuery({
    queryKey: ["copy", id],
    queryFn: () => indexer.copy(id!),
    enabled: !!id,
    refetchInterval: (q) => (q.state.data && !q.state.data.copy.callbackTx ? 2_000 : false),
    retry: (n, e) => (e instanceof Error && e.message === "not indexed" ? n < 20 : n < 2),
    retryDelay: (n, e) => (e instanceof Error && e.message === "not indexed" ? 3_000 : Math.min(1_000 * 2 ** n, 8_000)),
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
export { type Valued, valued } from "@/lib/valued";

export const chainKeyOf = (chainId: number) => chainById(chainId)?.key ?? "base";
export const chainFromKey = (key: string): ChainConfig | undefined => chainList.find((c) => c.key === key);

/** When our index began (unix s): the pools' first indexed swap, from the same query Pools reads. Null until known. */
export function useIndexStart(): number | null {
  const pools = useQuery({ queryKey: ["pools"], queryFn: indexer.pools, staleTime: 60_000 });
  const first = Math.min(...(pools.data?.pools ?? []).map((p) => (p.historySince ? Number(p.historySince) : Infinity)));
  return Number.isFinite(first) ? first : null;
}
