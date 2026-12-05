// Real logos: a token pair with its chain at the bottom right. A token with no logo shows its symbol's first letter on
// a neutral disc (as the bot draws it), never a made-up mark.
import Image from "next/image";
import type { ChainConfig, Token } from "@/modes/testnet";
import { keepUnits } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Marks we know by symbol, for pairs outside our token list (native ETH is address zero, in no list). */
const KNOWN: Record<string, string> = { ETH: "/logos/eth.png", WETH: "/logos/weth.png", USDC: "/logos/usdc.png", WBTC: "/logos/wbtc.png", USDG: "/logos/usdg.png", NVDA: "/logos/nvda.png", SPY: "/logos/spdr.png" };

export function TokenLogo({
  token,
  size = 24,
  className,
  behind = false,
}: {
  token: Pick<Token, "logo" | "symbol"> | undefined;
  size?: number;
  className?: string;
  /** the second mark of a pair, its left third under the first: a letter centres in the part left showing */
  behind?: boolean;
}) {
  const logo = token?.logo || (token?.symbol ? KNOWN[token.symbol.toUpperCase()] : undefined);
  // one letter, sized to the disc and centred: three letters at 8 px overran a 14 px disc beside an amount, and in a
  // pair the base covers the quote's left third ("USDG" read "SD"); the symbol is always written beside the mark
  if (!logo)
    return (
      <span
        role="img"
        aria-label={token?.symbol ?? "Unknown token"}
        className={cn("inline-flex items-center justify-center rounded-full bg-surface3-solid leading-none font-semibold text-neutral1 shadow-[inset_0_0_0_1px_var(--surface3)]", className)}
        style={{
          width: size,
          height: size,
          fontSize: Math.max(8, Math.round(size * 0.46)),
          // clear of the first mark on the left and of the chain badge at the bottom right
          ...(behind ? { paddingLeft: Math.round(size * 0.34), paddingBottom: Math.round(size * 0.15) } : {}),
        }}
      >
        {token?.symbol?.charAt(0).toUpperCase() ?? "?"}
      </span>
    );
  // logos with transparent backgrounds (ETH's diamond) sit on a solid disc so they read on paper and ink alike; its
  // inset hairline paints under the image, so it edges only a transparent logo (the white disc on a white sheet)
  return (
    <span className={cn("inline-flex items-center justify-center overflow-hidden rounded-full bg-white shadow-[inset_0_0_0_1px_rgb(0_0_0/0.3)]", className)} style={{ width: size, height: size }}>
      <Image src={logo} alt={token!.symbol} width={size} height={size} />
    </span>
  );
}

/** A token's unit after an amount, with its logo, so nobody guesses which token a number is in: "1,234.50 ◉ USDC".
 *  Sits in running text (the logo drops to the text's middle); `size` follows the text: 12 for xs, 14 for sm. */
export function Unit({
  symbol,
  logo,
  size = 14,
  className,
}: {
  symbol: string;
  logo?: string;
  size?: number;
  className?: string;
}) {
  return (
    <span className={cn("whitespace-nowrap", className)}>
      <TokenLogo token={{ symbol, logo: logo ?? "" }} size={size} className="mr-[0.3em] align-[-0.2em]" />
      {symbol}
    </span>
  );
}

/** An amount followed by a known token ("0.0012 WETH", "−4.10 USDC", "0.0₅16 ETH"); prices and words don't match. */
const AMOUNT = /([+−-]?\d[\d,]*(?:\.[\d₀-₉]+)?) ?\s?(ETH|WETH|USDC)\b/g;

/** A line built as text by the shared helpers (swapLine, backLine, the bell's lines): each amount gets its token's
 *  logo, the rest stays as written, its other figures kept with their units. */
export function AmountText({ text, size = 12 }: { text: string; size?: number }) {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(AMOUNT)) {
    out.push(keepUnits(text.slice(last, m.index)));
    out.push(
      <span key={m.index} className="whitespace-nowrap">
        {m[1]} <Unit symbol={m[2]!} size={size} />
      </span>,
    );
    last = m.index! + m[0].length;
  }
  out.push(keepUnits(text.slice(last)));
  return <>{out}</>;
}

/** A network's logo as a squircle (corners at 30 % of its size), the shape every chain badge takes. */
export function ChainLogo({ chain, size = 14, className }: { chain: Pick<ChainConfig, "logo" | "name">; size?: number; className?: string }) {
  return <Image src={chain.logo} alt={chain.name} width={size} height={size} className={cn("shrink-0", className)} style={{ borderRadius: size * 0.3 }} />;
}

/** The chain badge on a token or pair: 40 % of the logo, bottom right, edged with the page's colour. */
export function ChainBadge({ chain, size }: { chain: Pick<ChainConfig, "logo" | "name">; size: number }) {
  const s = Math.max(10, Math.round(size * 0.4));
  return (
    <span className="absolute -right-1 -bottom-0.5 z-[2] inline-flex bg-surface1 p-[1.5px]" style={{ borderRadius: s * 0.3 + 1.5 }}>
      <ChainLogo chain={chain} size={s} />
    </span>
  );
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
  /** a pair outside our token list: its symbols' letters on neutral discs, with the chain */
  symbols?: [string, string];
}) {
  if ((!base || !quote) && symbols) {
    // outside our token list: two smaller marks side by side, so a letter disc is never half hidden
    const m = Math.round(size * 0.78);
    return (
      <span className="relative inline-flex shrink-0 items-center gap-0.5" style={{ width: size * 1.66, height: size }}>
        <TokenLogo token={{ symbol: symbols[0], logo: "" }} size={m} />
        <TokenLogo token={{ symbol: symbols[1], logo: "" }} size={m} />
        {chain && <ChainBadge chain={chain} size={size} />}
      </span>
    );
  }
  if (!base || !quote)
    return (
      <span className="relative inline-flex shrink-0" style={{ width: size * 1.66, height: size }} aria-hidden>
        <span className="load-sweep absolute right-0 rounded-full bg-neutral3" style={{ width: size, height: size }} />
        <span className="load-sweep absolute left-0 rounded-full bg-neutral3 ring-2 ring-surface1" style={{ width: size, height: size }} />
      </span>
    );
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size * 1.66, height: size }}>
      <TokenLogo token={quote} size={size} behind className="absolute right-0 ring-2 ring-surface1" />
      <TokenLogo token={base} size={size} className="absolute left-0 z-[1] ring-2 ring-surface1" />
      {chain && <ChainBadge chain={chain} size={size} />}
    </span>
  );
}

/** A pair as one disc, as Explore draws it: the base token's left half beside the quote token's right half with a
 *  hairline between them, and the chain badge at the bottom right. */
export function PairLogo({ base, quote, chain, size = 32 }: { base: Token; quote: Token; chain?: ChainConfig; size?: number }) {
  const half = size / 2;
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }} aria-hidden>
      <span className="absolute top-0 left-0 overflow-hidden rounded-l-full" style={{ width: half - 1, height: size }}>
        <TokenLogo token={base} size={size} />
      </span>
      <span className="absolute top-0 right-0 overflow-hidden rounded-r-full" style={{ width: half - 1, height: size }}>
        <TokenLogo token={quote} size={size} className="-translate-x-1/2" />
      </span>
      {chain && <ChainBadge chain={chain} size={size} />}
    </span>
  );
}

/** One token's logo with its chain badge (Explore's token rows and transaction amounts). */
export function TokenMark({ token, chain, size = 32, className }: { token: Pick<Token, "logo" | "symbol">; chain?: ChainConfig; size?: number; className?: string }) {
  return (
    <span className={cn("relative inline-flex shrink-0", className)} style={{ width: size, height: size }}>
      <TokenLogo token={token} size={size} />
      {chain && <ChainBadge chain={chain} size={size} />}
    </span>
  );
}
