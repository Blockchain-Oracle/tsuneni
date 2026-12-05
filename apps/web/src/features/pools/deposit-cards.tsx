"use client";
// Add liquidity's Deposit step, drawn as a swap ticket draws an amount: one card per token, each with a big number,
// the token, its value, the wallet's balance and Max. With both tokens, either card can be typed and the other follows
// the range's ratio. A press on a token chip picks putting in just one token; the other card then shows what about
// half of it turns into first (a swap in this pool, within 1%). A split bar under the cards says how the deposit
// divides. On arrival a line on the first card points down at its chip until a chip has been pressed once.

import { ArrowDownIcon, ArrowUpIcon, CheckIcon, ChevronDownIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { formatUnits } from "viem";
import { PairLogo, TokenLogo } from "@/components/marks/token-pair";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { amount as fmtAmount, quoteValue } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Token } from "@/modes/testnet";

export type DepositMode = "both" | "base" | "quote";

const HINT_KEY = "tsuneni:deposit-pick-seen";

export type DepositSide = {
  token: Token;
  /** what the card shows: the typed text, or the amount that follows from the other card */
  text: string;
  /** the wallet's balance, or null with no wallet */
  balance: bigint | null;
  /** the amount's value in the quote token (null on the quote token's own card) */
  value: number | null;
  error: string | null;
  /** this card follows: the other one is typed, or a swap makes it */
  follows: boolean;
};

export function DepositCards({
  base,
  quote,
  mode,
  onMode,
  sides,
  onType,
  onMax,
  shareBase,
  total,
  busy,
}: {
  base: Token;
  quote: Token;
  mode: DepositMode;
  onMode: (m: DepositMode) => void;
  sides: [DepositSide, DepositSide];
  onType: (which: 0 | 1, text: string) => void;
  onMax: (which: 0 | 1) => void;
  /** the base token's share of the deposit's value, 0..1, when known */
  shareBase: number | null;
  /** the deposit's value in the quote token */
  total: number | null;
  busy: boolean;
}) {
  // the hint stays until a chip has been pressed once on this device
  const [seen, setSeen] = useState(() => typeof window !== "undefined" && window.localStorage.getItem(HINT_KEY) === "1");
  const markSeen = () => {
    if (seen) return;
    setSeen(true);
    window.localStorage.setItem(HINT_KEY, "1");
  };
  const typedIdx = mode === "quote" ? 1 : 0;

  return (
    <div className="flex flex-col gap-3">
      <div className="relative flex flex-col gap-1">
        {/* "and": both tokens go in together, as a swap ticket marks its two sides */}
        <span
          className="absolute left-1/2 z-10 flex size-9 -translate-x-1/2 items-center justify-center rounded-xl border-4 border-surface1 bg-surface2 text-neutral2"
          style={{ top: "calc(50% - 18px)" }}
          aria-hidden
        >
          {mode === "both" ? <PlusIcon className="size-4" /> : mode === "base" ? <ArrowDownIcon className="size-4" /> : <ArrowUpIcon className="size-4" />}
        </span>
        {sides.map((s, i) => {
          const which = i as 0 | 1;
          const swapped = mode !== "both" && i !== typedIdx;
          return (
            <TokenCard
              key={s.token.address}
              side={s}
              unit={quote.symbol}
              label={swapped ? `Swapped into ${s.token.symbol} first` : mode === "both" ? (i === 0 ? "You put in" : "Beside it, at your range's ratio") : "You put in"}
              readOnly={swapped || busy}
              swapped={swapped}
              onChange={(t) => onType(which, t)}
              onMax={() => onMax(which)}
              autoFocus={i === typedIdx}
              // it steps aside once an amount is typed, and returns next time until a chip has been pressed
              hint={i === 0 && !seen && !busy && !sides[typedIdx]!.text}
              chip={
                <TokenChip
                  token={s.token}
                  base={base}
                  quote={quote}
                  mode={mode}
                  disabled={busy}
                  onOpen={markSeen}
                  onPick={(m) => {
                    markSeen();
                    onMode(m);
                  }}
                />
              }
            />
          );
        })}
      </div>

      {/* how the deposit divides: both tokens always go in, at the range's ratio */}
      {shareBase != null && (
        <div className="flex flex-col gap-1.5 px-1">
          <div className="flex h-1.5 overflow-hidden rounded-full bg-surface3" aria-hidden>
            <span className="bg-accent1" style={{ width: `${Math.round(shareBase * 100)}%` }} />
          </div>
          <div className="num flex items-center justify-between gap-3 text-xs text-neutral2">
            <span className="flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-accent1" aria-hidden />
              {Math.round(shareBase * 100)}% {base.symbol}
            </span>
            {total != null && total > 0 && <span className="text-neutral1">≈ {quoteValue(total)} {quote.symbol} in all</span>}
            <span className="flex items-center gap-1.5">
              {Math.round((1 - shareBase) * 100)}% {quote.symbol}
              <span className="size-1.5 rounded-full bg-neutral3" aria-hidden />
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function TokenCard({
  side,
  unit,
  label,
  readOnly,
  swapped,
  onChange,
  onMax,
  autoFocus,
  hint,
  chip,
}: {
  side: DepositSide;
  unit: string;
  label: string;
  readOnly: boolean;
  swapped: boolean;
  onChange: (t: string) => void;
  onMax: () => void;
  autoFocus: boolean;
  /** on arrival, a line on the label row pointing down at the chip (inside the card, so it covers nothing) */
  hint: boolean;
  chip: React.ReactNode;
}) {
  const { token, text, balance, value, error } = side;
  const id = `deposit-${token.symbol.toLowerCase()}`;
  const bad = !!error && text.trim() !== "";
  return (
    <div className={cn("flex flex-col gap-1 rounded-xl p-4", swapped ? "border border-dashed border-surface3" : "bg-surface2", bad && "ring-1 ring-critical/60")}>
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-sm text-neutral2">
          {label}
        </label>
        {hint && (
          <span className="flex items-center gap-1 text-xs text-accent1-ink">
            Tap a token to put in just one <ArrowDownIcon className="size-3" aria-hidden />
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          autoFocus={autoFocus}
          readOnly={readOnly}
          tabIndex={swapped ? -1 : undefined}
          aria-label={`${token.symbol} amount`}
          aria-invalid={bad || undefined}
          value={swapped && text ? `≈ ${text}` : text}
          placeholder="0"
          onChange={(e) => onChange(e.target.value.replace(/[^0-9.,]/g, ""))}
          className={cn("num min-w-0 flex-1 truncate bg-transparent text-[32px] leading-[40px] font-[485] outline-none placeholder:text-neutral3", swapped ? "text-neutral2" : "text-neutral1")}
        />
        {chip}
      </div>
      <div className="num flex min-h-5 items-center justify-between gap-3 text-sm text-neutral2">
        <span className={cn("min-w-0 truncate", bad && "text-critical")}>{bad ? error : swapped ? "A swap in this pool, within 1%" : value != null && value > 0 ? `≈ ${quoteValue(value)} ${unit}` : ""}</span>
        {balance != null && !swapped && (
          <span className="flex shrink-0 items-center gap-2">
            {fmtAmount(Number(formatUnits(balance, token.decimals)))} {token.symbol}
            {balance > 0n && !readOnly && (
              <button type="button" onClick={onMax} className="rounded-full bg-surface3 px-2 py-0.5 text-xs text-neutral1 outline-none hover:bg-neutral3/40 focus-visible:outline-1 focus-visible:outline-neutral2">
                Max
              </button>
            )}
          </span>
        )}
      </div>
    </div>
  );
}

/** The token chip: a press picks both tokens or just one. */
function TokenChip({
  token,
  base,
  quote,
  mode,
  disabled,
  onOpen,
  onPick,
}: {
  token: Token;
  base: Token;
  quote: Token;
  mode: DepositMode;
  disabled: boolean;
  onOpen: () => void;
  onPick: (m: DepositMode) => void;
}) {
  const items: { m: DepositMode; title: string; line: string; logo: React.ReactNode }[] = [
    { m: "both", title: `${base.symbol} and ${quote.symbol}`, line: "Both go in, at the range's ratio", logo: <PairLogo base={base} quote={quote} size={28} /> },
    { m: "base", title: `Only ${base.symbol}`, line: `About half becomes ${quote.symbol} first`, logo: <TokenLogo token={base} size={28} /> },
    { m: "quote", title: `Only ${quote.symbol}`, line: `About half becomes ${base.symbol} first`, logo: <TokenLogo token={quote} size={28} /> },
  ];
  return (
    <DropdownMenu onOpenChange={(o) => o && onOpen()}>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <button
          type="button"
          aria-label={`${token.symbol}: put in both tokens or only one`}
          className="flex shrink-0 items-center gap-1.5 rounded-full border border-surface3 bg-surface1 py-1 pr-2 pl-1 text-base font-[535] text-neutral1 outline-none hover:bg-surface2 focus-visible:outline-1 focus-visible:outline-neutral2 data-[state=open]:bg-surface2"
        >
          <TokenLogo token={token} size={24} /> {token.symbol}
          <ChevronDownIcon className="size-4 text-neutral2" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {items.map((x) => (
          <DropdownMenuItem key={x.m} onSelect={() => onPick(x.m)} className="items-center gap-3">
            {x.logo}
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-sm">{x.title}</span>
              <span className="text-xs font-normal text-neutral2">{x.line}</span>
            </span>
            {mode === x.m && <CheckIcon className="text-accent1" aria-label="chosen" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
