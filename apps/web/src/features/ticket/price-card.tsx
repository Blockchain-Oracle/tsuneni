"use client";
// The ticket's price card: "Sell when 1 ETH falls to" over a big editable price in the quote token, today's price
// under it (live every 4 s) with how far the level is from it, and chips that set the level a few % from the market.
// Built on the reference's limit price panel (card, label row with a flip, 36 px number, Market and ±% chips), with
// the type's direction choosing the chips' sign. Checks show under the number as you type.
import { ArrowDownUpIcon } from "lucide-react";
import { useId, useState } from "react";
import { TokenLogo } from "@/components/marks/token-pair";
import { Skeleton } from "@/components/ui/skeleton";
import { price as fmtPrice } from "@/lib/format";
import type { PriceFrame } from "@/lib/price";
import { cn } from "@/lib/utils";
import { type Direction, atPct, levelText, parseLevel, pctFrom } from "./levels";

export const chip =
  "inline-flex h-7 shrink-0 items-center justify-center rounded-full border border-surface3 px-2 text-sm font-[535] text-neutral2 outline-none hover:bg-surface1-hovered focus-visible:outline-1 focus-visible:outline-neutral2 disabled:pointer-events-none disabled:opacity-50 aria-pressed:bg-surface3 aria-pressed:text-neutral1";

export const card = "flex flex-col gap-1 rounded-xl bg-surface2 p-4";

/** A signed % with one decimal ("−7.8 %", "+3.0 %"). */
export const signed = (d: number) => `${d > 0 ? "+" : d < 0 ? "−" : ""}${Math.abs(d).toFixed(Math.abs(d) < 10 ? 1 : 0)} %`;

export function PriceCard({
  label,
  frame,
  market,
  direction,
  value,
  onChange,
  error,
  presets = [1, 5, 10],
  showMarket = false,
  disabled,
}: {
  /** "Sell when 1 ETH falls to" (the token's logo is drawn in) */
  label: { before: string; after: string };
  frame: PriceFrame;
  /** today's price (quote per base), null while it's read */
  market: number | null;
  direction: Direction;
  value: string;
  onChange: (v: string) => void;
  error?: string | null;
  presets?: number[];
  /** a Market chip (a level at today's price): off for a stop or a dip, where it would act at once */
  showMarket?: boolean;
  disabled?: boolean;
}) {
  const id = useId();
  // flipped: the price read the other way (1 USDC in ETH); the level stays in quote per base underneath
  const [flipped, setFlipped] = useState(false);
  const [flipText, setFlipText] = useState("");
  const level = parseLevel(value);
  const sign = direction === "falls" ? -1 : 1;
  const pct = market && level > 0 ? pctFrom(level, market) : null;
  const near = (p: number) => pct != null && Math.abs(pct - p) < 0.05;
  const [b, q] = flipped ? [frame.quote, frame.base] : [frame.base, frame.quote];
  const shown = flipped ? flipText : value;
  const set = (p: number) => {
    if (!market) return;
    const next = atPct(market, p);
    onChange(levelText(next));
    setFlipText(levelText(1 / next));
  };
  return (
    <div className={cn(card, error && "ring-1 ring-critical/60")} role="group" aria-labelledby={`${id}-label`}>
      <div className="flex items-center justify-between gap-3">
        <label id={`${id}-label`} htmlFor={id} className="flex items-center gap-1 text-sm text-neutral2">
          {label.before} 1 <TokenLogo token={b} size={16} /> <span className="text-neutral1">{b.symbol}</span> {label.after}
        </label>
        <button
          type="button"
          aria-label={`Show the price in ${flipped ? frame.quote.symbol : frame.base.symbol}`}
          onClick={() => {
            if (!flipped && level > 0) setFlipText(levelText(1 / level));
            setFlipped((f) => !f);
          }}
          className="rounded-md p-1 text-neutral2 outline-none hover:text-neutral1 focus-visible:outline-1 focus-visible:outline-neutral2"
        >
          <ArrowDownUpIcon className="size-4" aria-hidden />
        </button>
      </div>
      <div className="flex items-center gap-2">
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          value={shown}
          placeholder="0"
          aria-invalid={!!error || undefined}
          onChange={(e) => {
            const t = e.target.value.replace(/[^0-9.,]/g, "");
            if (flipped) {
              setFlipText(t);
              const x = parseLevel(t);
              onChange(x > 0 ? String(1 / x) : "");
            } else onChange(t);
          }}
          className="num min-w-0 flex-1 bg-transparent text-[36px] leading-[44px] font-[485] text-neutral1 outline-none placeholder:text-neutral3 disabled:opacity-60"
        />
        <span className="flex shrink-0 items-center gap-1 text-base text-neutral1">
          <TokenLogo token={q} size={20} /> {q.symbol}
        </span>
      </div>
      <div className="num min-h-5 text-sm text-neutral2" aria-live="polite">
        {error ? (
          <span className="text-critical">{error}</span>
        ) : market == null ? (
          <Skeleton className="h-4 w-40" />
        ) : (
          <>
            {pct != null && <span className={pct < 0 ? "text-critical" : "text-success"}>{signed(pct)}</span>}
            {pct != null && " from "}
            today&apos;s {fmtPrice(market)}
          </>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {showMarket && (
          <button type="button" className={chip} aria-pressed={near(0) || undefined} disabled={!market || disabled} onClick={() => set(0)}>
            Market
          </button>
        )}
        {presets.map((p) => (
          <button key={p} type="button" className={chip} aria-pressed={near(sign * p) || undefined} disabled={!market || disabled} onClick={() => set(sign * p)}>
            {sign > 0 ? "+" : "−"}
            {p} %
          </button>
        ))}
      </div>
    </div>
  );
}

/** A price shown read-only in the card's look (a trailing stop's live level, a buy's entry in a chain). */
export function PriceLine({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <span className="text-neutral2">{label}</span>
      <span className="num text-neutral1">
        {value}
        {sub && <span className="ml-1 text-neutral2">{sub}</span>}
      </span>
    </div>
  );
}

/** Today's price is needed to seed a level: a level `pct` % away, as input text. */
export const seedLevel = (market: number, pct: number) => levelText(atPct(market, pct));
