"use client";
// The ticket's amount card, in an exchange ticket's grammar: "Sell" over a big amount with the token beside it, its
// value under it, then the share of the wallet (a slider with 25/50/75/100 stops and a typed %, always in view), and
// Avbl with what it all comes to at the order's price. At 100% a sell can also take what the wallet holds when it
// fires ("also sell what I add"): the order then sells the balance at that moment.
import Link from "next/link";
import { useState } from "react";
import { formatUnits, parseUnits } from "viem";
import { TokenLogo } from "@/components/marks/token-pair";
import { Slider } from "@/components/ui/slider";
import { amount as fmtAmount, price as fmtPrice, quoteValue } from "@/lib/format";
import type { Token } from "@/modes/testnet";
import { cn } from "@/lib/utils";
import { card } from "./price-card";

const STOPS = [0, 25, 50, 75, 100];
const fixLink = "text-neutral1 underline decoration-neutral3 underline-offset-2 outline-none hover:decoration-neutral1 focus-visible:outline-1 focus-visible:outline-neutral2";

/** The typed amount in raw units: 0n when empty, -1n when it isn't a number. */
export function parseAmount(text: string, decimals: number): bigint {
  const t = text.replace(/,/g, "").trim();
  if (!t) return 0n;
  try {
    return parseUnits(t, decimals);
  } catch {
    return -1n;
  }
}

/** Why an amount can't be used, or null. `all`: the order takes what's there when it fires. */
export function amountError(raw: bigint, balance: bigint | undefined, token: Token, all = false): string | null {
  if (all) return null;
  if (raw < 0n) return "Not a number";
  if (raw === 0n) return "Enter an amount";
  if (balance != null && raw > balance) return `More than your ${fmtAmount(Number(formatUnits(balance, token.decimals)))} ${token.symbol}`;
  return null;
}

export function AmountCard({
  label,
  token,
  value,
  onChange,
  balance,
  valueInQuote,
  quoteSymbol,
  error,
  all,
  onAll,
  connected = true,
  fix,
  worth,
}: {
  label: string;
  token: Token;
  value: string;
  onChange: (v: string) => void;
  /** the wallet's balance of `token` (raw), undefined while read or with no wallet */
  balance: bigint | undefined;
  /** the typed amount's value in the quote token, when known */
  valueInQuote: number | null;
  quoteSymbol: string;
  error?: string | null;
  /** at 100%, "also sell what I add before it fires": the order takes the wallet's balance when it fires (sells only) */
  all?: boolean;
  onAll?: (on: boolean) => void;
  connected?: boolean;
  /** a way out when the amount is more than the wallet holds (wrap, swap, test funds), shown after the reason */
  fix?: { label: string; href?: string; onClick?: () => void } | null;
  /** what the whole balance comes to, for the "Max sell ≈ …" row: one unit of `token` in `symbol`, at price `at` */
  worth?: { perUnit: number; symbol: string; at: number | null; verb: string } | null;
}) {
  const raw = parseAmount(value, token.decimals);
  const pct = balance && balance > 0n && raw > 0n ? Math.min(100, Number((raw * 10_000n) / balance) / 100) : 0;
  const usable = connected && !!balance && balance > 0n;
  // the % box: what's typed while it has focus, else the slider's share
  const [pctText, setPctText] = useState<string | null>(null);
  const setPct = (p: number) => {
    if (balance == null) return;
    const x = (balance * BigInt(Math.round(Math.max(0, Math.min(100, p)) * 100))) / 10_000n;
    onChange(x === 0n ? "" : trim(formatUnits(x, token.decimals)));
    // below 100% the order sells a set amount: "what I add" no longer applies
    if (p < 100 && all) onAll?.(false);
  };
  const typed = (v: string) => {
    onChange(v.replace(/[^0-9.,]/g, ""));
    if (all) onAll?.(false);
  };
  const showError = !!error && (value.trim() !== "" || all);
  const bal = balance != null ? Number(formatUnits(balance, token.decimals)) : null;
  const full = pct >= 99.995;
  return (
    <div className={cn(card, showError && "ring-1 ring-critical/60")}>
      <span className="text-sm text-neutral2">{label}</span>
      <div className="flex items-center gap-2">
        <input
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          aria-label={`${label} amount in ${token.symbol}`}
          value={value}
          placeholder="0"
          aria-invalid={showError || undefined}
          onChange={(e) => typed(e.target.value)}
          className="num min-w-0 flex-1 bg-transparent text-[36px] leading-[44px] font-[485] text-neutral1 outline-none placeholder:text-neutral3"
        />
        <span className="flex shrink-0 items-center gap-1.5 rounded-full border border-surface3 bg-surface1 py-1 pr-3 pl-1 text-base font-[535] text-neutral1">
          <TokenLogo token={token} size={24} /> {token.symbol}
        </span>
      </div>
      <div className="num min-h-5 text-sm text-neutral2">
        <span className={showError ? "text-critical" : undefined}>
          {showError ? (
            <>
              {error}
              {fix && (
                <>
                  {" · "}
                  {fix.href ? (
                    <Link href={fix.href} scroll={false} className={fixLink}>
                      {fix.label}
                    </Link>
                  ) : (
                    <button type="button" onClick={fix.onClick} className={fixLink}>
                      {fix.label}
                    </button>
                  )}
                </>
              )}
            </>
          ) : all ? (
            `All your ${token.symbol} when it fires, with what you add`
          ) : valueInQuote != null && raw > 0n ? (
            `≈ ${quoteValue(valueInQuote)} ${quoteSymbol}`
          ) : (
            ""
          )}
        </span>
      </div>

      {/* the share of the wallet, as an exchange ticket draws it: a slider with its stops and a typed %, always in
          view (greyed until a wallet with this token is connected) */}
      <div className="mt-3 flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 pt-2">
          <Slider value={[pct]} min={0} max={100} step={1} onValueChange={([p]) => setPct(p ?? 0)} disabled={!usable} aria-label={`Share of your ${token.symbol}`} />
          <div className="flex justify-between">
            {STOPS.map((x) => (
              <button
                key={x}
                type="button"
                disabled={!usable}
                onClick={() => setPct(x)}
                className={cn("num text-xs text-neutral2 outline-none hover:text-neutral1 focus-visible:text-neutral1 disabled:pointer-events-none disabled:text-neutral3", usable && Math.abs(pct - x) < 0.5 && "font-[535] text-neutral1")}
              >
                {x}%
              </button>
            ))}
          </div>
        </div>
        <label className={cn("flex h-9 w-[72px] shrink-0 items-center rounded-xl border border-surface3 bg-surface1 pr-2.5 pl-2 text-sm focus-within:border-neutral3", !usable && "opacity-50")}>
          <input
            inputMode="decimal"
            autoComplete="off"
            disabled={!usable}
            aria-label={`Share of your ${token.symbol}, in percent`}
            value={pctText ?? (pct > 0 ? String(Math.round(pct * 100) / 100) : "")}
            placeholder="0"
            onFocus={() => setPctText(pct > 0 ? String(Math.round(pct * 100) / 100) : "")}
            onBlur={() => setPctText(null)}
            onChange={(e) => {
              const t = e.target.value.replace(/[^0-9.]/g, "");
              setPctText(t);
              const n = Number(t);
              if (t !== "" && Number.isFinite(n) && n <= 100) setPct(n);
              if (t === "") setPct(0);
            }}
            className="num w-full min-w-0 bg-transparent text-right text-neutral1 outline-none placeholder:text-neutral3"
          />
          <span className="text-neutral2">%</span>
        </label>
      </div>

      {onAll && usable && full && (
        <label className="mt-3 flex items-center gap-2 text-sm text-neutral1">
          <input type="checkbox" checked={!!all} onChange={(e) => onAll(e.target.checked)} className="size-4 shrink-0 rounded-[3px] accent-[var(--color-signal)]" />
          Also sell {token.symbol} I add before it fires
        </label>
      )}

      <dl className="num mt-3 flex flex-col gap-1 border-t border-surface3 pt-3 text-xs">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-neutral2">Avbl</dt>
          <dd className="text-neutral1">{!connected ? "Connect to use your balance" : bal == null ? "…" : `${fmtAmount(bal)} ${token.symbol}`}</dd>
        </div>
        {worth && connected && (
          <div className="flex items-center justify-between gap-3">
            <dt className="text-neutral2">{worth.verb}</dt>
            <dd className="text-neutral1">
              {connected && bal != null && worth.perUnit > 0 ? `≈ ${fmtAmount(bal * worth.perUnit)} ${worth.symbol}` : "—"}
              {worth.at != null && <span className="text-neutral2"> at {fmtPrice(worth.at)}</span>}
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
}

/** A raw amount as input text without trailing zeros or more than 8 decimals. */
function trim(s: string) {
  const [i, f = ""] = s.split(".");
  const frac = f.slice(0, 8).replace(/0+$/, "");
  return frac ? `${i}.${frac}` : i!;
}
