"use client";
// On Testnet a pool's price is its own: test tokens, moved only by trades in the pool, so it isn't ETH's market price
// (on 2026-12-05 the Base Sepolia test pool sat at 4,479 while ETH traded at 1,394). Wherever a Testnet pool's price is
// shown as today's price, this marks it, and its card gives ETH's market price beside it. Mainnet's pools are the real
// ones, so it draws nothing there.
import { useQuery } from "@tanstack/react-query";
import { InfoIcon } from "lucide-react";
import type { ReactNode } from "react";
import { price as fmtPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import { IS_TESTNET } from "@/modes/testnet";
import { HoverPop } from "./action-hover";

/** Binance's market-data host first (served worldwide), then the main API; public, no key, CORS open. */
const HOSTS = ["https://data-api.binance.vision", "https://api.binance.com"];

/** ETH's market price (Binance ETH/USDT), read once a minute, on Testnet only. */
export function useEthMarket() {
  return useQuery({
    queryKey: ["eth-market"],
    enabled: IS_TESTNET,
    staleTime: 60_000,
    refetchInterval: 60_000,
    queryFn: async () => {
      for (const host of HOSTS) {
        try {
          const r = await fetch(`${host}/api/v3/ticker/price?symbol=ETHUSDT`, { signal: AbortSignal.timeout(6_000) });
          if (r.ok) return Number(((await r.json()) as { price: string }).price);
        } catch {
          // the next host
        }
      }
      throw new Error("ETH's market price didn't load");
    },
  });
}

/** "Test price ⓘ", beside a Testnet pool's price: what it is, and ETH's market price. `trigger` + `plain` put the same
 *  card on words in a sentence ("from the test price"), underlined dotted like every other word that explains itself. */
export function TestPrice({ className, trigger, plain }: { className?: string; trigger?: ReactNode; plain?: boolean }) {
  const m = useEthMarket();
  if (!IS_TESTNET) return null;
  return (
    <HoverPop
      label="Test price: why it isn't ETH's market price"
      trigger={
        trigger ?? (
          <span className="flex items-center gap-1">
            Test price <InfoIcon className="size-3" aria-hidden />
          </span>
        )
      }
      className={cn(!plain && "shrink-0 rounded-[6px] bg-surface2 px-1.5 py-0.5 text-[11px] leading-4 text-neutral2 no-underline hover:text-neutral1", className)}
    >
      <p className="text-sm font-medium">A test pool&apos;s own price</p>
      <p className="text-xs text-neutral2">Testnet pools hold test tokens, so nothing ties their price to the market: it moves only when someone trades in the pool.</p>
      <p className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-neutral2">ETH on the market</span>
        <span className="num">{m.data ? `${fmtPrice(m.data)} USDT` : m.isError ? "Can't read it now" : "…"}</span>
      </p>
      <p className="text-[11px] leading-4 text-neutral2">
        <a href="https://www.binance.com/en/trade/ETH_USDT" target="_blank" rel="noreferrer" className="underline decoration-neutral3 underline-offset-2 hover:text-neutral1">
          Binance ETH/USDT
        </a>
        . Mainnet uses the real pools, at the market price.
      </p>
    </HoverPop>
  );
}
