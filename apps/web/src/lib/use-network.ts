"use client";
// One network filter for the whole app, kept in the URL (`?chain=base`): Explore, Portfolio (every section, its
// value and money panel), search, the Copy board and the wallet drawer all read it, so picking Base on one shows
// Base everywhere on that page, and a shared link keeps it.
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { type ChainConfig, chainList } from "@/modes/testnet";

export type Network = { key: string; chain: ChainConfig | undefined; chains: ChainConfig[]; set: (key: string) => void; has: (chainId: number) => boolean };

export function useNetwork(): Network {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const raw = params.get("chain");
  const chain = chainList.find((c) => c.key === raw);
  const key = chain ? chain.key : "all";
  const set = useCallback(
    (v: string) => {
      const next = new URLSearchParams(params.toString());
      if (v === "all" || !chainList.some((c) => c.key === v)) next.delete("chain");
      else next.set("chain", v);
      const q = next.toString();
      router.replace(`${path}${q ? `?${q}` : ""}`, { scroll: false });
    },
    [params, path, router],
  );
  return { key, chain, chains: chain ? [chain] : chainList, set, has: (id) => !chain || chain.id === id };
}
