// After a transaction, the page should show its result as soon as the indexer has it. Refetching right after the
// receipt reads the indexer a few blocks early, and the page's own polling pauses in a background tab, so this asks
// the indexer how far it has read (Ponder's /status) until it has passed the receipt's block, then refreshes.

import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { indexer } from "@/lib/indexer";

const POLL_MS = 1_500;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Resolves true once the indexer has read `block` on `chainId`, or false after `ms` (the page then catches up on its own). */
export async function whenIndexed(chainId: number, block: bigint, ms = 25_000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const at = Object.values(await indexer.status()).find((c) => c.id === chainId)?.block.number;
      if (at != null && BigInt(at) >= block) return true;
    } catch {
      // the indexer is briefly unreachable: keep trying until the deadline
    }
    await sleep(POLL_MS);
  }
  return false;
}

/** Refetches every query under `keys` now (chain reads are already current) and again once the indexer passes `block`. */
export async function refreshWhenIndexed(qc: QueryClient, chainId: number, block: bigint, keys: QueryKey[]) {
  const refetch = () => Promise.all(keys.map((k) => qc.invalidateQueries({ queryKey: k })));
  void refetch();
  await whenIndexed(chainId, block);
  await refetch();
}
