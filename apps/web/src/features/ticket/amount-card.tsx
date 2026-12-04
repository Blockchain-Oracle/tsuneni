"use client";
// The ticket's amount card: "Sell" over a big amount with the token beside it, its value in the quote token under it,
// the wallet's balance with Max, and a 0–25–50–75–100 % slider (an exchange ticket's). A sell can instead take "all
// of it when it fires": no amount, the wallet's balance at that moment.
import Link from "next/link";
import { formatUnits, parseUnits } from "viem";
import { TokenLogo } from "@/components/marks/token-pair";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { amount as fmtAmount, quoteValue } from "@/lib/format";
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
  /** "All of it when it fires" (sells only) */
  all?: boolean;
  onAll?: (on: boolean) => void;
  connected?: boolean;
  /** a way out when the amount is more than the wallet holds (wrap, swap, test funds), shown after the reason */
  fix?: { label: string; href?: string; onClick?: () => void } | null;
}) {
  const raw = parseAmount(value, token.decimals);
  const pct = balance && balance > 0n && raw > 0n ? Math.min(100, Number((raw * 10_000n) / balance) / 100) : 0;
  const setPct = (p: number) => {
    if (balance == null) return;
    const x = (balance * BigInt(Math.round(p * 100))) / 10_000n;
    onChange(x === 0n ? "" : trim(formatUnits(x, token.decimals)));
  };
  const showError = !!error && (value.trim() !== "" || all);
  return (
    <div className={cn(card, showError && "ring-1 ring-critical/60")}>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-neutral2">{label}</span>
        {onAll && (
          <label className="flex items-center gap-2 text-sm text-neutral2">
            All of it when it fires
            <Switch checked={!!all} onCheckedChange={onAll} size="sm" aria-label="Sell all of it when it fires" />
          </label>
        )}
      </div>
      <div className="flex items-center gap-2">
        {all ? (
          <span className="flex-1 text-[36px] leading-[44px] font-[485] text-neutral2">All</span>
        ) : (
          <input
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            aria-label={`${label} amount in ${token.symbol}`}
            value={value}
            placeholder="0"
            aria-invalid={showError || undefined}
            onChange={(e) => onChange(e.target.value.replace(/[^0-9.,]/g, ""))}
            className="num min-w-0 flex-1 bg-transparent text-[36px] leading-[44px] font-[485] text-neutral1 outline-none placeholder:text-neutral3"
          />
        )}
        <span className="flex shrink-0 items-center gap-1.5 rounded-full border border-surface3 bg-surface1 py-1 pr-3 pl-1 text-base font-[535] text-neutral1">
          <TokenLogo token={token} size={24} /> {token.symbol}
        </span>
      </div>
      <div className="num flex min-h-5 items-center justify-between gap-3 text-sm text-neutral2">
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
          ) : all ? `Whatever ${token.symbol} your wallet holds then` : valueInQuote != null && raw > 0n ? `≈ ${quoteValue(valueInQuote)} ${quoteSymbol}` : ""}
        </span>
        {connected && (
          <span className="flex items-center gap-1.5">
            {balance == null ? "…" : `${fmtAmount(Number(formatUnits(balance, token.decimals)))} ${token.symbol}`}
            {!all && balance != null && balance > 0n && (
              <button type="button" onClick={() => setPct(100)} className="rounded-full bg-surface3 px-2 py-0.5 text-xs font-[535] text-neutral1 outline-none hover:bg-surface3-hovered focus-visible:outline-1 focus-visible:outline-neutral2">
                Max
              </button>
            )}
          </span>
        )}
      </div>
      {!all && connected && (
        <div className="mt-3 flex flex-col gap-1.5">
          <Slider value={[pct]} min={0} max={100} step={1} onValueChange={([p]) => setPct(p ?? 0)} disabled={!balance} aria-label={`Share of your ${token.symbol}`} />
          <div className="flex justify-between">
            {STOPS.map((s) => (
              <button
                key={s}
                type="button"
                disabled={!balance}
                onClick={() => setPct(s)}
                className={cn("num text-xs text-neutral3 outline-none hover:text-neutral1 focus-visible:text-neutral1 disabled:pointer-events-none", Math.abs(pct - s) < 0.5 && "text-neutral1")}
              >
                {s} %
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** A raw amount as input text without trailing zeros or more than 8 decimals. */
function trim(s: string) {
  const [i, f = ""] = s.split(".");
  const frac = f.slice(0, 8).replace(/0+$/, "");
  return frac ? `${i}.${frac}` : i!;
}
