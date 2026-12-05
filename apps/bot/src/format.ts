// One way to write every number: the app's rules (apps/web/src/lib/format.ts), so the bot and the app agree.
const SUBSCRIPT = "₀₁₂₃₄₅₆₇₈₉";
function subscriptZeros(x: number, sig: number) {
  const [mantissa, exp] = x.toExponential(sig - 1).split("e");
  const zeros = -Number(exp) - 1;
  const digits = mantissa!.replace(".", "").replace(/0+$/, "");
  return `0.0${String(zeros)
    .split("")
    .map((d) => SUBSCRIPT[Number(d)])
    .join("")}${digits}`;
}

/** How many decimals a price shows (the app's priceDecimals): two from 1,000 up, none from a million, five significant
 *  figures below 1,000. Kept, never trimmed, so prices side by side line up ("1,336.00" beside "1,333.10"). */
function priceDecimals(a: number): number {
  if (a >= 1e6) return 0;
  if (a >= 1000) return 2;
  return Math.min(12, Math.max(2, 4 - Math.floor(Math.log10(a))));
}
export function price(x: number): string {
  if (!Number.isFinite(x) || x <= 0) return "—";
  if (x < 0.0001) return subscriptZeros(x, 4);
  if (x >= 1e9) return x.toLocaleString("en-US", { notation: "compact", maximumSignificantDigits: 4 });
  const d = priceDecimals(x);
  return x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
}
export function money(x: number): string {
  if (!Number.isFinite(x)) return "—";
  return (x < 0 ? "−" : "") + Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
/** A change with its sign. Under a cent it keeps four decimals (never "0.00" next to "+1.8%"); a true zero has no sign. */
export const signed = (x: number) => {
  if (!Number.isFinite(x)) return "—";
  const a = Math.abs(x);
  if (a < 0.00005) return "0.00";
  return `${x > 0 ? "+" : "−"}${a.toLocaleString("en-US", a < 0.01 ? { minimumFractionDigits: 4, maximumFractionDigits: 4 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
export function pct(x: number, sign = true): string {
  if (!Number.isFinite(x)) return "—";
  const v = Math.abs(x) >= 100 ? Math.abs(x).toFixed(0) : Math.abs(x).toFixed(1);
  if (Number(v) === 0) return "0.0%";
  return `${sign && x > 0 ? "+" : x < 0 ? "−" : ""}${v}%`;
}
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const shortHash = (h: string) => (h.length <= 12 ? h : `${h.slice(0, 6)}…${h.slice(-4)}`);
export function ago(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 5) return "just now";
  if (s < 60) return `${s} s ago`;
  if (s < 3570) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}
export const date = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
/** Latency, always in seconds so lists compare at a glance: "0.8 s", "1.2 s". */
export const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}\u00a0s`;
/** A pool tick as the position's price (apps/web/src/lib/price.ts priceAt). */
export function tickPrice(tick: number, f: { inverted: boolean; dec0: number; dec1: number }): number {
  const raw = 1.0001 ** tick * 10 ** (f.dec0 - f.dec1);
  return f.inverted ? 1 / raw : raw;
}
/** Escape for Telegram HTML. */
export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
