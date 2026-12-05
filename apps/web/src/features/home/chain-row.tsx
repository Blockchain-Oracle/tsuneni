"use client";
// The hero's one row of where Tsuneni runs: each chain with its own mark, read from the live config (a chain shows
// once its contracts are deployed), and the Hyperliquid hedge once its Executor is. On Testnet, what runs only on
// Mainnet says so.
import { ChainLogo } from "@/components/marks/token-pair";
import { HYPER, hedgeLive } from "@/features/hedge/hedge";
import { cn } from "@/lib/utils";
import { allChains, DOCS_URL, IS_TESTNET } from "@/modes/testnet";

const NAMES: Record<string, string> = { base: "Base", unichain: "Unichain", arbitrum: "Arbitrum", robinhood: "Robinhood Chain" };

export function ChainRow({ className }: { className?: string }) {
  const testnetKeys = new Set(allChains.filter((c) => c.id === 84532 || c.id === 1301).map((c) => c.key));
  const seen = new Set<string>();
  const items = allChains
    .filter((c) => !seen.has(c.key) && !!seen.add(c.key))
    .map((c): { key: string; name: string; logo: string; tag?: string; title?: string } => ({
      key: c.key,
      name: NAMES[c.key] ?? c.name,
      logo: c.logo,
      tag: IS_TESTNET && !testnetKeys.has(c.key) ? "Mainnet" : undefined,
      title: c.notice === "non-us" ? "Stock tokens (NVDA, SPY) and memecoins. Not for US persons." : undefined,
    }));
  if (hedgeLive) items.push({ key: "hyper", name: "Hyperliquid hedge", logo: "/logos/hype.png", tag: IS_TESTNET ? "Mainnet" : undefined, title: `Short an LP position's ETH on Hyperliquid, from your own account on ${HYPER.name}` });
  return (
    <a href={`${DOCS_URL}/docs/guide/chains`} className={cn("group flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-2", className)} aria-label="Where it runs">
      <span className="label-micro">Runs on</span>
      {items.map((it) => (
        <span key={it.key} title={it.title} className="inline-flex items-center gap-1.5 group-hover:text-foreground">
          <ChainLogo chain={{ logo: it.logo, name: "" }} size={16} />
          {it.name}
          {it.tag && <span className="rounded-full bg-muted px-1.5 py-px text-[11px] text-ink-3">{it.tag}</span>}
        </span>
      ))}
    </a>
  );
}
