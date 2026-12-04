"use client";
// A wallet's worth in dollars across the mode's chains (ETH, WETH and USDC: USDC at 1, ETH and WETH at the chain's
// first pool's price), and how much that moved since this time yesterday at yesterday's price. The drawer's balance
// line; positions aren't counted (their worth is on Portfolio).
import { useQueries } from "@tanstack/react-query";
import { ETH, pricePool, valueOf } from "@/features/tokens/tokens";
import { useWallet } from "@/features/data/hooks";
import { readSlot0 } from "@/lib/chain";
import { indexer } from "@/lib/indexer";
import { priceAt } from "@/lib/price";
import { chainList } from "@/modes/testnet";

const DAY = 86_400;

export type WalletValue = {
  /** null while any chain's balance or price is still unknown */
  total: number | null;
  /** today's move in dollars; null when yesterday's price isn't on record */
  change: number | null;
  /** today's move as a fraction of yesterday's worth */
  changePct: number | null;
  isError: boolean;
};

export function useWalletValue(address: string): WalletValue {
  const wallets = useWallet(address);
  const now = useQueries({
    queries: chainList.map((c) => {
      const pp = pricePool(c);
      return { queryKey: ["slot0", c.id, pp?.id], queryFn: () => readSlot0(c.id, pp!.id), enabled: !!pp, refetchInterval: 15_000 };
    }),
  });
  // two days of the pool's prices: the last one at or before yesterday is yesterday's price. The clock is read inside
  // the fetch (browser only), never while rendering, so a prerender has nothing time-dependent in it.
  const past = useQueries({
    queries: chainList.map((c) => {
      const pp = pricePool(c);
      return {
        queryKey: ["prices-day-ago", c.id, pp?.id],
        queryFn: async () => {
          const dayAgo = Math.floor(Date.now() / 1000) - DAY;
          return { dayAgo, points: await indexer.prices(c.id, pp!.id, dayAgo - DAY) };
        },
        enabled: !!pp,
        staleTime: 5 * 60_000,
      };
    }),
  });

  let total = 0;
  let before = 0;
  let known = true;
  let changeKnown = true;
  chainList.forEach((c, i) => {
    const w = wallets[i]?.data;
    const pp = pricePool(c);
    const s = now[i]?.data;
    if (!w || !pp || !s) {
      known = false;
      return;
    }
    const price = priceAt(pp.frame, s.tick);
    const day = past[i]?.data;
    const points = day?.points;
    const then = points?.filter((p) => Number(p.time) <= day!.dayAgo).at(-1);
    // no swap since yesterday: the price hasn't moved
    const oldPrice = then ? priceAt(pp.frame, then.tick) : points && points.length === 0 ? price : null;
    if (oldPrice == null) changeKnown = false;
    // native ETH once (a Mainnet chain also lists it among its tokens, at the zero address)
    const held = [{ token: ETH, raw: w.eth }, ...w.tokens.filter((t) => !/^0x0{40}$/i.test(t.address)).map((t) => ({ token: c.tokens.find((x) => x.address === t.address)!, raw: t.balance }))];
    for (const h of held) {
      if (!h.token) continue;
      total += valueOf(h.token, h.raw, price) ?? 0;
      before += valueOf(h.token, h.raw, oldPrice ?? price) ?? 0;
    }
  });
  const change = known && changeKnown ? total - before : null;
  return {
    total: known ? total : null,
    change,
    changePct: change != null && before > 0 ? change / before : null,
    isError: wallets.some((w) => w.isError) || now.some((q) => q.isError),
  };
}
