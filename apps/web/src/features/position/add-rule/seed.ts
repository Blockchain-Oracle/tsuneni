// A link that opens Add rule already filled in: `/positions/v4/base/34622?add=exit&falls=2900`. The AI connector's
// "Open in Tsuneni" uses it, and so can any shared link. It only fills the form: the person still reviews the rule,
// sees its checks, and signs it in their own wallet.
import type { Draft } from "./encode";

export type Seed = Partial<
  Pick<Draft, "kind" | "exitMode" | "fallsTo" | "risesTo" | "payout" | "bufferPct" | "centred" | "trailPct" | "feeMode" | "intervalS" | "minFeesQuote" | "alsoExit" | "alsoExitAt">
>;

const KINDS = ["keep", "exit", "trailing", "fees"] as const;
const num = (s: string | null) => (s != null && s.trim() !== "" && Number.isFinite(Number(s.replace(/,/g, ""))) ? s.replace(/,/g, "") : null);

/** The seed in a link's query, or null for a plain `?add=1` (or none). Unknown values are dropped, never guessed. */
export function seedFromParams(p: URLSearchParams): Seed | null {
  const kind = KINDS.find((k) => k === p.get("add"));
  if (!kind) return null;
  const s: Seed = { kind };
  if (kind === "keep") {
    const buffer = num(p.get("buffer"));
    if (buffer) s.bufferPct = buffer;
    if (p.get("swapfree") === "1") s.centred = false;
    const stop = num(p.get("stop"));
    if (stop) Object.assign(s, { alsoExit: true, alsoExitAt: stop });
  }
  if (kind === "exit") {
    const falls = num(p.get("falls"));
    const rises = num(p.get("rises"));
    if (falls) s.fallsTo = falls;
    if (rises) s.risesTo = rises;
    s.exitMode = falls && rises ? "either" : rises ? "rises" : "falls";
  }
  if (kind === "exit" || kind === "trailing") {
    const payout = p.get("payout");
    if (payout === "both" || payout === "quote" || payout === "base") s.payout = payout;
  }
  if (kind === "trailing") {
    const trail = num(p.get("trail"));
    if (trail) s.trailPct = trail;
  }
  if (kind === "fees") {
    const fee = p.get("fee");
    if (fee === "collect" || fee === "compound") s.feeMode = fee;
    const every = num(p.get("every"));
    if (every && Number(every) >= 60) s.intervalS = Math.round(Number(every));
    const min = num(p.get("min"));
    if (min) s.minFeesQuote = min;
  }
  return s;
}

/** The query for a seed (the inverse of seedFromParams). */
export function seedQuery(s: Seed): string {
  const q = new URLSearchParams({ add: s.kind ?? "keep" });
  const put = (k: string, v: string | number | undefined | null) => v != null && v !== "" && q.set(k, String(v));
  if (s.kind === "keep") {
    put("buffer", s.bufferPct && s.bufferPct !== "0" ? s.bufferPct : null);
    if (s.centred === false) q.set("swapfree", "1");
    if (s.alsoExit) put("stop", s.alsoExitAt);
  }
  if (s.kind === "exit") {
    if (s.exitMode !== "rises") put("falls", s.fallsTo);
    if (s.exitMode !== "falls") put("rises", s.risesTo);
  }
  if ((s.kind === "exit" || s.kind === "trailing") && s.payout && s.payout !== "both") put("payout", s.payout);
  if (s.kind === "trailing") put("trail", s.trailPct);
  if (s.kind === "fees") {
    put("fee", s.feeMode);
    put("every", s.intervalS);
    put("min", s.minFeesQuote);
  }
  return q.toString();
}
