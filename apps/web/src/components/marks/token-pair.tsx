// Real logos: a token pair with its chain at the bottom right. An unknown token shows its symbol in a neutral square,
// never a made-up mark.
import Image from "next/image";
import type { ChainConfig, Token } from "@/modes/testnet";
import { cn } from "@/lib/utils";

/** Marks we know by symbol, for pairs outside our token list (native ETH is address zero, in no list). */
const KNOWN: Record<string, string> = { ETH: "/logos/eth.png", WETH: "/logos/weth.png", USDC: "/logos/usdc.png" };

export function TokenLogo({
  token,
  size = 24,
  className,
}: {
  token: Pick<Token, "logo" | "symbol"> | undefined;
  size?: number;
  className?: string;
}) {
  const logo = token?.logo || (token?.symbol ? KNOWN[token.symbol.toUpperCase()] : undefined);
  if (!logo)
    return (
      <span
        className={cn(
          "inline-flex items-center justify-center rounded-sm bg-muted font-semibold text-ink-2",
          size <= 28 ? "text-[8px]" : "text-[9px]",
          className,
        )}
        style={{ width: size, height: size }}
      >
        {token?.symbol?.slice(0, 3) ?? "?"}
      </span>
    );
  // logos with transparent backgrounds (ETH's diamond) sit on a solid disc so they read on paper and ink alike
  return (
    <span className={cn("inline-flex items-center justify-center overflow-hidden rounded-full bg-white", className)} style={{ width: size, height: size }}>
      <Image src={logo} alt={token!.symbol} width={size} height={size} />
    </span>
  );
}

export function ChainLogo({ chain, size = 14, className }: { chain: Pick<ChainConfig, "logo" | "name">; size?: number; className?: string }) {
  return <Image src={chain.logo} alt={chain.name} width={size} height={size} className={cn("rounded-[4px]", className)} />;
}

/** Any network the loop touches: an action chain's logo, or Reactive's mark for Lasna (where the Watcher runs). */
export function NetworkLogo({ chain, size = 14, className }: { chain?: Pick<ChainConfig, "logo" | "name">; size?: number; className?: string }) {
  return chain ? <ChainLogo chain={chain} size={size} className={className} /> : <Image src="/logos/reactive-mark.svg" alt="Reactive" width={size} height={size} className={className} />;
}

export function TokenPair({
  base,
  quote,
  chain,
  size = 28,
  symbols,
}: {
  base?: Token;
  quote?: Token;
  chain?: ChainConfig;
  size?: number;
  /** a pair outside our token list: its symbols, shown in neutral squares with the chain */
  symbols?: [string, string];
}) {
  if ((!base || !quote) && symbols) {
    // outside our token list: two smaller marks side by side, so a symbol square is never half hidden
    const m = Math.round(size * 0.78);
    return (
      <span className="relative inline-flex shrink-0 items-center gap-0.5" style={{ width: size * 1.66, height: size }}>
        <TokenLogo token={{ symbol: symbols[0], logo: "" }} size={m} />
        <TokenLogo token={{ symbol: symbols[1], logo: "" }} size={m} />
        {chain && (
          <span className="absolute -right-1.5 -bottom-1 z-[2] rounded-[4px] bg-card p-px">
            <ChainLogo chain={chain} size={Math.round(size * 0.4)} />
          </span>
        )}
      </span>
    );
  }
  if (!base || !quote)
    return (
      <span className="relative inline-flex shrink-0" style={{ width: size * 1.66, height: size }} aria-hidden>
        <span className="absolute right-0 animate-pulse rounded-full bg-muted" style={{ width: size, height: size }} />
        <span className="absolute left-0 animate-pulse rounded-full bg-muted ring-2 ring-card" style={{ width: size, height: size }} />
      </span>
    );
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size * 1.66, height: size }}>
      <TokenLogo token={quote} size={size} className="absolute right-0 ring-2 ring-card" />
      <TokenLogo token={base} size={size} className="absolute left-0 z-[1] ring-2 ring-card" />
      {chain && (
        <span className="absolute -right-1.5 -bottom-1 z-[2] rounded-[4px] bg-card p-px">
          <ChainLogo chain={chain} size={Math.round(size * 0.4)} />
        </span>
      )}
    </span>
  );
}
