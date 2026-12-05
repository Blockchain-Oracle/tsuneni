// One way to write every number.

const SUBSCRIPT = "₀₁₂₃₄₅₆₇₈₉";

/** 0.0000016 → "0.0₅16": the zeros after the point counted in a subscript, as exchanges write it. Rounds to
 * `sig` significant digits through toExponential (toFixed would expose binary float error: 0.00007424 → …7423). */
function subscriptZeros(x: number, sig: number) {
  const [mantissa, exp] = x.toExponential(sig - 1).split("e");
  const zeros = -Number(exp) - 1;
  const digits = mantissa!.replace(".", "").replace(/0+$/, "");
  const sub = String(zeros)
    .split("")
    .map((d) => SUBSCRIPT[Number(d)])
    .join("");
  return `0.0${sub}${digits}`;
}

/** Token amounts: up to 6 significant digits, trailing zeros trimmed, tiny values in subscript-zero notation. */
export function amount(x: number, sig = 6): string {
  if (!Number.isFinite(x)) return "—";
  if (x === 0) return "0";
  const abs = Math.abs(x);
  const sign = x < 0 ? "−" : "";
  if (abs < 0.0001) return sign + subscriptZeros(abs, 4);
  if (abs >= 1e6) return sign + abs.toLocaleString("en-US", { maximumFractionDigits: 0 });
  return sign + Number(abs.toPrecision(sig)).toLocaleString("en-US", { maximumFractionDigits: 8 });
}

/** A token amount from base units. */
export function units(raw: bigint | string | number, decimals: number, sig = 6) {
  const v = typeof raw === "bigint" ? raw : BigInt(raw);
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const whole = abs / 10n ** BigInt(decimals);
  const frac = Number(abs % 10n ** BigInt(decimals)) / 10 ** decimals;
  return amount((neg ? -1 : 1) * (Number(whole) + frac), sig);
}

/** A wallet balance: as units(), except dust (a few wei of WETH, say) reads "< 0.0001" rather than "0.0₁₆18". */
export function balance(raw: bigint, decimals: number, sig = 6) {
  return raw > 0n && Number(raw) / 10 ** decimals < 0.0001 ? "< 0.0001" : units(raw, decimals, sig);
}

export function toNumber(raw: bigint | string, decimals: number) {
  const v = typeof raw === "bigint" ? raw : BigInt(raw);
  return Number(v) / 10 ** decimals;
}

/** How many decimals a price shows: two from 1,000 up ("1,336.12", as an exchange writes ETH), none from a million,
 *  and five significant figures below 1,000 ("728.71", "9.9714", "0.00074824"). The decimals are kept, never
 *  trimmed, so prices side by side line up ("1,336.00" beside "1,333.10", not "1,336" beside "1,333.1"). */
export function priceDecimals(x: number): number {
  const a = Math.abs(x);
  if (a >= 1e6) return 0;
  if (a >= 1000 || a === 0) return 2;
  return Math.min(12, Math.max(2, 4 - Math.floor(Math.log10(a))));
}

/** A price in an input or a sentence's level, grouped, with priceDecimals' decimals ("4,031.21"). */
export const priceText = (x: number) => {
  const d = priceDecimals(x);
  return x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: true });
};

/** Prices: priceDecimals' decimals with grouping; tiny ones in subscript-zero notation, huge ones compact. */
export function price(x: number): string {
  if (!Number.isFinite(x) || x <= 0) return "—";
  if (x < 0.0001) return subscriptZeros(x, 4);
  // a range edge far off the price ("1,061,800,000,000") would run out of its column: "1.062T"
  if (x >= 1e9) return x.toLocaleString("en-US", { notation: "compact", maximumSignificantDigits: 4 });
  return priceText(x);
}

/** A value in the quote token ("Testnet pool price" on Testnet), two decimals. */
export function quoteValue(x: number): string {
  if (!Number.isFinite(x)) return "—";
  const sign = x < 0 ? "−" : "";
  return sign + Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function signedQuote(x: number): string {
  if (!Number.isFinite(x)) return "—";
  return (x > 0 ? "+" : "") + quoteValue(x);
}

export function pct(x: number, signed = false): string {
  if (!Number.isFinite(x)) return "—";
  const v = Math.abs(x) >= 100 ? x.toFixed(0) : x.toFixed(1);
  return (signed && x > 0 ? "+" : x < 0 ? "−" : "") + v.replace("-", "") + "%";
}

/** A line that never parts a figure from its unit or counted word ("0.0003 ETH", "5 times", "4 Jan"), nor a wait's
 *  parts ("20 h 21 min"), nor a sign or a short word from the figure it leads to ("≈ 1.27", "≤ 0.001", "at 4,836.7",
 *  "falls to 4,255.6"): the space between them becomes a no-break space. */
export function keepUnits(s: string): string {
  return s
    .replace(/(\d) (?=[A-Za-z%])/g, "$1\u00a0")
    .replace(/\b(h|min|d) (?=\d)/g, "$1\u00a0")
    .replace(/([≈≤≥~]) (?=[+−-]?\d|$)/g, "$1\u00a0")
    .replace(/\b(at|to|from|by) (?=[+−-]?\d)/g, "$1\u00a0");
}

export function shortHash(h: string, head = 6, tail = 4) {
  return h.length <= head + tail + 2 ? h : `${h.slice(0, head)}…${h.slice(-tail)}`;
}

/** "3 min ago" under a day, then the date. */
export function ago(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 5) return "just now";
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export function dateTime(ms: number) {
  return new Date(ms).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "short",
  });
}

/** Latency in seconds to a tenth ("1.2 s"), the hero clock's unit on every surface (a figure in ms would claim more
 *  than the chains' clocks resolve); where an end is a whole-second chain, "≈ 2 s". */
export function latency(ms: number, precision: string | null | undefined) {
  if (precision === "s") return `≈ ${(ms / 1000).toFixed(0)} s`;
  return `${(ms / 1000).toFixed(1)} s`;
}

/** Reactive against the polling bot, in words that match the figures: how far apart at the median and at p90. */
export function versusBot(r: { medianMs: number; p90Ms: number }, b: { medianMs: number; p90Ms: number }): string {
  const s = (ms: number) => `${(Math.abs(ms) / 1000).toFixed(1)} s`;
  const med = r.medianMs - b.medianMs;
  const p90 = r.p90Ms - b.p90Ms;
  const at = (d: number, where: string) => (d === 0 ? `level at ${where}` : d > 0 ? `${s(d)} behind at ${where}` : `${s(d)} ahead at ${where}`);
  return `${at(med, "the median")}, ${at(p90, "p90")}`;
}

/** The median ETH (wei) one action has cost on a chain, from what the Executor charged this wallet; null before
 *  any charged action. Portfolio's money panel and Settings both turn a budget into "≈ N actions" with it. */
export function chargePerAction(actions: { chainId: number; charged: string | null }[] | undefined, chainId: number): bigint | null {
  const xs = (actions ?? []).filter((a) => a.chainId === chainId && a.charged && a.charged !== "0").map((a) => BigInt(a.charged!));
  if (!xs.length) return null;
  xs.sort((a, b) => (a < b ? -1 : 1));
  return xs[Math.floor(xs.length / 2)]!;
}

/** "4 Dec, 08:42" (local time): when our index began, the one way every surface says it ("Our index began …"). */
export function indexStart(sec: number): string {
  const d = new Date(sec * 1000);
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}`;
}
