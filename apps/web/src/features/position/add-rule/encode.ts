// Draft → the contract's RuleInput (contracts/src/Types.sol), every field explicit. Prices become tick conditions
// through lib/price.ts so "falls to" and "rises to" mean what the user sees.
import type { Address, Hex } from "viem";
import { zeroAddress } from "viem";
import type { LivePosition } from "@/lib/chain";
import { type PriceFrame, priceAt, tickCondition } from "@/lib/price";
import type { RuleRow } from "@/lib/indexer";
import { ACTION, OPT, TRIGGER } from "@/lib/rules";
import { price as fmtPrice, priceText } from "@/lib/format";
import { chainById, poolOn } from "@/modes/testnet";

/** A typed price: thousands separators allowed ("3,006.7"). */
export const parsePrice = (s: string) => Number(s.replace(/,/g, ""));
/** A suggested price as people read it: the decimals every price on screen has ("4,031.21"). */
export const seedPrice = (p: number) => priceText(p);

export type Kind = "keep" | "exit" | "trailing" | "fees";

export type Draft = {
  kind: Kind;
  bufferPct: string; // keep: how far past an edge before acting
  centred: boolean; // keep: re-centre with a swap instead of the swap-free range
  feesToWallet: boolean;
  exitMode: "falls" | "rises" | "either";
  fallsTo: string;
  risesTo: string;
  payout: "both" | "quote" | "base";
  trailPct: string;
  feeMode: "collect" | "compound";
  intervalS: number;
  maxPerDay: number;
  slippagePct: string;
  maxDriftPct: string;
  /** seconds the trigger must hold before acting (the Watcher confirms it); 0 = at once */
  waitS: number;
  /** the most it pays for gas, in gwei per gas ("" = no ceiling) */
  maxGasGwei: string;
  /** exit: whose price it watches. "" = this position's pool; "chainId:poolId" = another pool, on either chain */
  watch: string;
  /** exit: a chained next step on this pool, saved with it and waiting until the exit is done: it trades what the
   *  exit paid out (one token) back into the other one at a price ("take profit, then buy back lower") */
  then: boolean;
  thenWhen: "falls" | "rises";
  thenAt: string;
  /** how long it lasts, in days (0 = until you delete it); a test wallet's rules renew weekly instead */
  endsDays: number;
  /** fees: act only when they're worth at least this much, in the quote token ("" = any amount) */
  minFeesQuote: string;
  /** fees: a saved rule's minimum as the contract holds it (currency1), kept while the field above is untouched */
  minFeesKeep: bigint;
  /** keep: also save a stop-loss with it (one transaction, two rules) */
  alsoExit: boolean;
  alsoExitAt: string;
  /** exit: take it out in this many steps (1 = all at once), each `stepGapPct` further than the last; every step
   *  takes an equal part of the position as it was (a third, then half of what's left, then the rest) */
  steps: number;
  stepGapPct: string;
  /** exit in steps on a rise: the last step trails instead of waiting at a level. Saved with the steps and armed at
   *  once, it takes out whatever is left if the price turns `trailPct` from its best since saving (so it also guards
   *  the whole position before the first step) */
  trailRest: boolean;
  /** exit: a saved step's share of what's left, in bps (0 = all), kept through an edit */
  shareBps: number;
  /** keep, exit, trailing: a second pool of the same pair on this chain that must agree before it acts ("" = none) */
  agreeWith: string;
  agreeKey: PoolKeyArg | null;
  agreePct: string;
};

type PoolKeyArg = { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address };

/** A price trigger on another pool: its chain, id, and the frame and tick spacing its levels are read in. */
export type TriggerAt = { chainId: number; poolId: Hex; frame: PriceFrame; spacing: number } | null;

export function defaultDraft(kind: Kind, price: number | null): Draft {
  const p = price ?? 0;
  return {
    kind,
    bufferPct: "0",
    centred: true, // Abu, 2026-12-02: stay in range by default; the swap-free range is one toggle away
    feesToWallet: false,
    exitMode: "falls",
    fallsTo: p ? seedPrice(p * 0.95) : "",
    risesTo: p ? seedPrice(p * 1.05) : "",
    payout: "both",
    trailPct: "3",
    feeMode: "collect",
    intervalS: 3600,
    maxPerDay: 6,
    slippagePct: "0.5",
    // fidelity: 60 s for Follow the price (a brush with an edge shouldn't re-range), 0 s for exits and every preset
    waitS: kind === "keep" ? 60 : 0,
    maxGasGwei: "",
    maxDriftPct: "1",
    watch: "",
    then: false,
    thenWhen: "falls",
    thenAt: "",
    endsDays: 0,
    minFeesQuote: "",
    minFeesKeep: 0n,
    alsoExit: false,
    alsoExitAt: p ? seedPrice(p * 0.9) : "",
    steps: 1,
    stepGapPct: "5",
    trailRest: false,
    shareBps: 0,
    agreeWith: "",
    agreeKey: null,
    agreePct: "1",
  };
}

/** The exit's own level, the one a next step is set against: the rise for "rises", else the fall. */
export const exitLevel = (d: Draft) => parsePrice(d.exitMode === "rises" ? d.risesTo : d.fallsTo);

/** A next step's starting price: 5% past the exit, the way it trades (buy the base back lower, sell it higher). */
export function seedThen(d: Draft): Pick<Draft, "thenWhen" | "thenAt"> {
  const at = exitLevel(d);
  const buysBase = d.payout !== "base";
  return { thenWhen: buysBase ? "falls" : "rises", thenAt: at > 0 ? seedPrice(at * (buysBase ? 0.95 : 1.05)) : "" };
}

export const pctToTicks = (pct: number) => Math.max(1, Math.round(Math.log(1 + pct / 100) / Math.log(1.0001)));
/** Ticks for a price that *falls* by `pct`: −ln(1 − p), not ln(1 + p) (a 50 % fall is 6,931 ticks, not 4,055). */
export const pctFallToTicks = (pct: number) => Math.max(1, Math.round(-Math.log(1 - Math.min(pct, 99.99) / 100) / Math.log(1.0001)));

export type RuleInputArg = {
  trigger: number;
  action: number;
  payout: number;
  options: number;
  slippageBps: number;
  maxPerDay: number;
  interval: number;
  expiresAt: number;
  below: number;
  above: number;
  trail: number;
  buffer: number;
  maxDrift: number;
  tokenId: bigint;
  triggerChainId: bigint;
  triggerPool: Hex;
  orderPool: { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address };
  tokenIn: Address;
  amount: bigint;
  limit: bigint;
  minFees: bigint;
  nextIndex: number;
  destChainId: bigint;
  moveId: Hex;
  maxFeeBps: number;
  targetBps: number;
  driftBps: number;
  wait: number;
  maxGasPrice: bigint;
  // generation 5
  shareBps: number;
  feeEdgeBps: number;
  agreeTicks: number;
  checkKey: { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address };
};

const ZERO32 = `0x${"0".repeat(64)}` as Hex;

/** Generation 5's fields, off: no ladder share (an exit takes all), no fee edge, no second pool to agree. */
export const GEN5_OFF = {
  shareBps: 0,
  feeEdgeBps: 0,
  agreeTicks: 0,
  checkKey: { currency0: zeroAddress, currency1: zeroAddress, fee: 0, tickSpacing: 0, hooks: zeroAddress },
} as const satisfies Pick<RuleInputArg, "shareBps" | "feeEdgeBps" | "agreeTicks" | "checkKey">;

export type Problem = { field: keyof Draft; text: string };

/** Checks a draft the way RuleBook._write does, in the user's terms. */
export function check(d: Draft, price: number | null): Problem[] {
  const out: Problem[] = [];
  const num = (s: string) => Number(s);
  const slip = num(d.slippagePct);
  if (!(slip > 0 && slip <= 50)) out.push({ field: "slippagePct", text: "Slippage must be above 0 and at most 50%" });
  const drift = num(d.maxDriftPct);
  if (!(drift > 0 && drift <= 50)) out.push({ field: "maxDriftPct", text: "Max price drift must be above 0 and at most 50%" });
  if (d.kind === "keep" && !(num(d.bufferPct) >= 0 && num(d.bufferPct) <= 20)) out.push({ field: "bufferPct", text: "Between 0 and 20%" });
  if (d.kind === "exit") {
    const f = parsePrice(d.fallsTo);
    const r = parsePrice(d.risesTo);
    if (d.exitMode !== "rises" && !(f > 0)) out.push({ field: "fallsTo", text: "Enter a price" });
    if (d.exitMode !== "falls" && !(r > 0)) out.push({ field: "risesTo", text: "Enter a price" });
    if (d.exitMode === "either" && f > 0 && r > 0 && f >= r) out.push({ field: "risesTo", text: "The upper price must be above the lower one" });
    if (price && d.exitMode !== "rises" && f >= price * 0.999) out.push({ field: "fallsTo", text: `Below the price now (${fmtPrice(price)}), or it acts at once` });
    if (price && d.exitMode !== "falls" && r <= price * 1.001) out.push({ field: "risesTo", text: `Above the price now (${fmtPrice(price)}), or it acts at once` });
  }
  if (d.kind === "exit" && d.then) {
    if (d.payout === "both") out.push({ field: "then", text: "Pay out in one token to trade it back" });
    const t = parsePrice(d.thenAt);
    if (!(t > 0)) out.push({ field: "thenAt", text: "Enter a price" });
    // on this pool's own price, the next step must sit past the exit, or it trades the moment the exit is done
    const levels = [d.exitMode !== "rises" ? parsePrice(d.fallsTo) : 0, d.exitMode !== "falls" ? parsePrice(d.risesTo) : 0].filter((x) => x > 0);
    if (!d.watch && t > 0 && levels.length) {
      if (d.thenWhen === "falls" && t >= Math.min(...levels)) out.push({ field: "thenAt", text: "Below the exit's price, or it trades as soon as the exit is done" });
      if (d.thenWhen === "rises" && t <= Math.max(...levels)) out.push({ field: "thenAt", text: "Above the exit's price, or it trades as soon as the exit is done" });
    }
  }
  if (!(d.waitS >= 0 && d.waitS <= 86_400)) out.push({ field: "waitS", text: "Between 0 and 86,400 seconds (a day)" });
  if (d.maxGasGwei.trim() && !(Number(d.maxGasGwei) > 0)) out.push({ field: "maxGasGwei", text: "A positive number, or empty for no ceiling" });
  if (d.kind === "trailing" && !(num(d.trailPct) >= 0.1 && num(d.trailPct) <= 50)) out.push({ field: "trailPct", text: "Between 0.1% and 50%" });
  if (d.kind === "fees" && d.intervalS < 60) out.push({ field: "intervalS", text: "At least a minute" });
  if (d.kind === "exit" && d.steps > 1) {
    const g = num(d.stepGapPct);
    if (!(g >= 0.5 && g <= 50)) out.push({ field: "stepGapPct", text: "Between 0.5% and 50%" });
    if (trailsRest(d) && !(num(d.trailPct) >= 0.1 && num(d.trailPct) <= 50)) out.push({ field: "trailPct", text: "Between 0.1% and 50%" });
  }
  if (d.agreeWith && d.kind !== "fees" && !(num(d.agreePct) > 0 && num(d.agreePct) <= 50)) out.push({ field: "agreePct", text: "Above 0 and at most 50%" });
  return out;
}

/** A fee minimum in the quote token, as the contract compares it: in currency1, at `price` (quote per base). */
export function minFeesRaw(quote: number, frame: PriceFrame, price: number | null): bigint {
  if (!(quote > 0)) return 0n;
  // the quote is currency0 when the frame is inverted (USDC/WETH): currency1 is then the base, worth `price` each
  const inCurrency1 = frame.inverted ? (price && price > 0 ? quote / price : 0) : quote;
  return BigInt(Math.floor(inCurrency1 * 10 ** frame.dec1));
}
/** The other way round, for showing a saved minimum. */
export function minFeesQuote(raw: bigint, frame: PriceFrame, price: number | null): number | null {
  const x = Number(raw) / 10 ** frame.dec1;
  return frame.inverted ? (price ? x * price : null) : x;
}

/** `at`: the position (a live one, or `{ tokenId: 0n, poolKey }` for the one `openWithRules` mints). `price` (quote per
 *  base) turns a fee minimum into the contract's units. */
export function encode(d: Draft, live: Pick<LivePosition, "tokenId" | "poolKey">, frame: PriceFrame, trigger: TriggerAt = null, expiresAt = 0, price: number | null = null): RuleInputArg {
  const spacing = live.poolKey.tickSpacing;
  const base: RuleInputArg = {
    trigger: TRIGGER.OUT_OF_RANGE,
    action: ACTION.RERANGE,
    payout: 0,
    options: 0,
    slippageBps: Math.round(Number(d.slippagePct) * 100),
    maxPerDay: d.maxPerDay,
    interval: 0,
    expiresAt,
    below: 0,
    above: 0,
    trail: 0,
    buffer: 0,
    maxDrift: pctToTicks(Number(d.maxDriftPct)),
    tokenId: live.tokenId,
    triggerChainId: 0n,
    triggerPool: ZERO32,
    orderPool: { currency0: zeroAddress, currency1: zeroAddress, fee: 0, tickSpacing: 0, hooks: zeroAddress },
    tokenIn: zeroAddress,
    amount: 0n,
    limit: 0n,
    minFees: 0n,
    nextIndex: 0,
    destChainId: 0n,
    moveId: ZERO32,
    maxFeeBps: 0,
    targetBps: 0,
    driftBps: 0,
    wait: Math.max(0, Math.min(86_400, Math.round(d.waitS))),
    maxGasPrice: d.maxGasGwei.trim() && Number(d.maxGasGwei) > 0 ? BigInt(Math.round(Number(d.maxGasGwei) * 1e9)) : 0n,
    ...GEN5_OFF,
    // a second pool that must agree: only on the position's own price (the contract's BadRule 41)
    ...(d.agreeKey && d.agreeWith && !trigger && d.kind !== "fees" && { checkKey: d.agreeKey, agreeTicks: pctToTicks(Number(d.agreePct)) }),
  };
  switch (d.kind) {
    case "keep":
      return {
        ...base,
        buffer: Number(d.bufferPct) > 0 ? pctToTicks(Number(d.bufferPct)) : 0,
        options: (d.centred ? OPT.SWAP : 0) | (d.feesToWallet ? OPT.FEES_TO_WALLET : 0),
      };
    case "exit": {
      // which of the pool's tokens is the quote: PAY_TOKEN0 = 1, PAY_TOKEN1 = 2
      const quoteIs0 = frame.inverted;
      const payout = d.payout === "both" ? 0 : d.payout === "quote" ? (quoteIs0 ? 1 : 2) : quoteIs0 ? 2 : 1;
      // a price trigger: the levels are the watched pool's ticks, read in its own frame and spacing
      const tf = trigger?.frame ?? frame;
      const ts = trigger?.spacing ?? spacing;
      const out = { ...base, action: ACTION.EXIT, payout, shareBps: d.shareBps, ...(trigger && { triggerChainId: BigInt(trigger.chainId), triggerPool: trigger.poolId }) };
      if (d.exitMode === "either") {
        const a = tickCondition(tf, "falls", parsePrice(d.fallsTo), ts);
        const b = tickCondition(tf, "rises", parsePrice(d.risesTo), ts);
        const below = a.trigger === "BELOW" ? a.tick : b.tick;
        const above = a.trigger === "ABOVE" ? a.tick : b.tick;
        return { ...out, trigger: TRIGGER.EITHER, below, above };
      }
      const c = tickCondition(tf, d.exitMode, parsePrice(d.exitMode === "falls" ? d.fallsTo : d.risesTo), ts);
      return c.trigger === "BELOW" ? { ...out, trigger: TRIGGER.BELOW, below: c.tick } : { ...out, trigger: TRIGGER.ABOVE, above: c.tick };
    }
    case "trailing": {
      // "exits if the price falls X% from its best": in an inverted frame a falling price is a rising tick, so the
      // contract tracks the lowest tick and fires above it (trail < 0); otherwise the highest tick and below (trail > 0)
      // on another pool, its best is tracked in that pool's ticks and frame
      const ticks = pctFallToTicks(Number(d.trailPct));
      const tf = trigger?.frame ?? frame;
      return {
        ...base,
        trigger: TRIGGER.TRAILING,
        action: ACTION.EXIT,
        trail: tf.inverted ? -ticks : ticks,
        ...(trigger && { triggerChainId: BigInt(trigger.chainId), triggerPool: trigger.poolId }),
      };
    }
    case "fees":
      return {
        ...base,
        trigger: TRIGGER.SCHEDULE,
        action: d.feeMode === "compound" ? ACTION.COMPOUND : ACTION.COLLECT,
        interval: d.intervalS,
        minFees: d.minFeesQuote.trim() ? minFeesRaw(parsePrice(d.minFeesQuote), frame, price) : d.minFeesKeep,
      };
  }
}

/** Whether a ladder's last step trails: only on a rise (taking profit in steps, the rest on a trailing stop). */
export const trailsRest = (d: Draft) => d.kind === "exit" && d.steps > 1 && d.exitMode === "rises" && d.trailRest;

/** An exit in steps: each step's level (the typed one first, then `stepGapPct` further each time) and its share of
 *  what's left then, so every step takes an equal part of the position as it was. The last takes the rest, at its
 *  level or, with `trailRest`, on a trail (`trail`: its level is then only where it would have been). */
export function ladderSteps(d: Draft): { at: number; shareBps: number; trail?: boolean }[] {
  const first = exitLevel(d);
  const g = Number(d.stepGapPct) / 100;
  const n = Math.max(1, Math.min(4, d.steps));
  return Array.from({ length: n }, (_, k) => ({
    at: first * (d.exitMode === "falls" ? (1 - g) ** k : (1 + g) ** k),
    shareBps: k === n - 1 ? 0 : Math.round(10_000 / (n - k)),
    ...(k === n - 1 && trailsRest(d) && { trail: true }),
  }));
}

/** The steps as rules, one transaction: each an exit at its level taking its share, and a trailing last step taking
 *  the rest (paid out like the others). Consecutive rule ids: the app groups them back into one ladder. */
export function encodeLadder(d: Draft, live: Pick<LivePosition, "tokenId" | "poolKey">, frame: PriceFrame, expiresAt = 0, price: number | null = null): RuleInputArg[] {
  const key = d.exitMode === "falls" ? "fallsTo" : "risesTo";
  return ladderSteps(d).map((s) => {
    const atLevel = encode({ ...d, [key]: String(s.at), shareBps: s.shareBps }, live, frame, null, expiresAt, price);
    if (!s.trail) return { ...atLevel, nextIndex: 0 };
    return { ...encode({ ...d, kind: "trailing" }, live, frame, null, expiresAt, price), payout: atLevel.payout, nextIndex: 0 };
  });
}

/** The token an exit pays out when it pays in one (the one a next step sells), and the one it buys. */
export function thenTokens(d: Draft, frame: PriceFrame) {
  return d.payout === "base" ? { sell: frame.base, buy: frame.quote } : { sell: frame.quote, buy: frame.base };
}

/** What the exit should pay out in its one token, valued at the exit's level: the most the next step may sell. The
 *  order also stops at the wallet's balance, so it never trades money the exit didn't bring unless the wallet held some. */
export function thenSpend(d: Draft, held: { base: number; quote: number }, frame: PriceFrame): bigint {
  const at = exitLevel(d);
  if (!(at > 0)) return 0n;
  const units = d.payout === "base" ? held.base + held.quote / at : held.quote + held.base * at;
  const dec = d.payout === "base" ? frame.base.decimals : frame.quote.decimals;
  // four significant figures, rounded down, in the token's units
  const sig = Number(units.toPrecision(4));
  return BigInt(Math.floor(Math.min(units, sig) * 10 ** Math.min(dec, 8))) * 10n ** BigInt(Math.max(0, dec - 8));
}

/** The next step: a token order on this pool, saved in the same batch and waiting (the exit's `nextIndex` names it). */
export function encodeThen(d: Draft, live: Pick<LivePosition, "poolKey">, frame: PriceFrame, limit: bigint, expiresAt = 0): RuleInputArg {
  const c = tickCondition(frame, d.thenWhen, parsePrice(d.thenAt), live.poolKey.tickSpacing);
  return {
    trigger: c.trigger === "BELOW" ? TRIGGER.BELOW : TRIGGER.ABOVE,
    action: ACTION.SWAP,
    payout: 0,
    options: 0,
    slippageBps: Math.round(Number(d.slippagePct) * 100),
    maxPerDay: d.maxPerDay,
    interval: 0,
    expiresAt,
    below: c.trigger === "BELOW" ? c.tick : 0,
    above: c.trigger === "ABOVE" ? c.tick : 0,
    trail: 0,
    buffer: 0,
    maxDrift: pctToTicks(Number(d.maxDriftPct)),
    tokenId: 0n,
    triggerChainId: 0n,
    triggerPool: ZERO32,
    orderPool: live.poolKey,
    tokenIn: thenTokens(d, frame).sell.address,
    amount: 0n, // the whole of it at once
    limit,
    minFees: 0n,
    nextIndex: 0,
    destChainId: 0n,
    moveId: ZERO32,
    maxFeeBps: 0,
    targetBps: 0,
    driftBps: 0,
    wait: 0,
    maxGasPrice: d.maxGasGwei.trim() && Number(d.maxGasGwei) > 0 ? BigInt(Math.round(Number(d.maxGasGwei) * 1e9)) : 0n,
    ...GEN5_OFF,
  };
}

export const emptyPermits = {
  nftDeadline: 0n,
  nftNonce: 0n,
  nftSig: "0x" as Hex,
  batch: { details: [] as { token: Address; amount: bigint; expiration: number; nonce: number }[], spender: zeroAddress as Address, sigDeadline: 0n },
  batchSig: "0x" as Hex,
};

/** The other way round: a saved position rule as a draft, so Edit opens on what it does now. `tf` is the frame its
 *  levels are read in (the watched pool's, for a price trigger). Null for rules Add rule doesn't make (orders, Move,
 *  Rebalance). */
export function draftFrom(r: RuleRow, frame: PriceFrame, tf: PriceFrame = frame, spacing = 1): Draft | null {
  const pctOf = (ticks: number) => Number(((1.0001 ** ticks - 1) * 100).toPrecision(3)).toString();
  const agree = r.checkPool && !/^0x0*$/.test(r.checkPool) ? r.checkPool : "";
  const agreeChain = agree ? chainById(r.chainId) : undefined;
  const common = {
    ...defaultDraft("keep", null),
    agreeWith: agree,
    agreeKey: agree && agreeChain ? (poolOn(agreeChain, agree)?.key ?? null) : null,
    agreePct: r.agreeTicks ? pctOf(r.agreeTicks) : "1",
    shareBps: r.shareBps ?? 0,
    slippagePct: ((r.slippageBps ?? 50) / 100).toString(),
    maxDriftPct: pctOf(r.maxDrift ?? 100),
    maxPerDay: r.maxPerDay ?? 6,
    waitS: r.wait ?? 0,
    maxGasGwei: r.maxGasPrice && r.maxGasPrice !== "0" ? (Number(r.maxGasPrice) / 1e9).toString() : "",
  };
  if (r.action === ACTION.RERANGE) {
    return { ...common, kind: "keep", bufferPct: r.buffer ? pctOf(r.buffer) : "0", centred: !!((r.options ?? 0) & OPT.SWAP), feesToWallet: !!((r.options ?? 0) & OPT.FEES_TO_WALLET) };
  }
  if (r.action === ACTION.COLLECT || r.action === ACTION.COMPOUND) {
    return { ...common, kind: "fees", feeMode: r.action === ACTION.COMPOUND ? "compound" : "collect", intervalS: r.interval ?? 3600, minFeesKeep: BigInt(r.minFees ?? 0) };
  }
  if (r.action !== ACTION.EXIT) return null;
  const quoteIs0 = frame.inverted;
  const payout: Draft["payout"] = !r.payout ? "both" : (r.payout === 1) === quoteIs0 ? "quote" : "base";
  const own = !r.triggerPool || (r.triggerChainId === r.chainId && r.triggerPool.toLowerCase() === (r.actionPool ?? "").toLowerCase());
  const watch = own ? "" : `${r.triggerChainId}:${r.triggerPool}`;
  if (r.trigger === TRIGGER.TRAILING) {
    const ticks = Math.abs(r.trail ?? 0);
    const exact = (1 - 1.0001 ** -ticks) * 100;
    // the fewest figures that convert back to the same ticks
    let trailPct = Number(exact.toPrecision(3)).toString();
    for (let k = 2; k <= 8; k++) {
      const text = Number(exact.toPrecision(k)).toString();
      if (pctFallToTicks(Number(text)) === ticks) {
        trailPct = text;
        break;
      }
    }
    return { ...common, kind: "trailing", payout, trailPct, watch };
  }
  // a falling tick is a falling price unless the frame is inverted
  const belowIsFall = !tf.inverted;
  // the level as people read it (a price's usual decimals), or with just enough more figures that saving it unchanged
  // lands on the same tick (the usual decimals can round past it, and the snap then moves the level one spacing)
  const at = (t: number | null, dir: "falls" | "rises") => {
    if (t == null) return "";
    // a price a quarter tick inside the level's snapping side, so float error in log() can't round it past
    const down = tf.inverted ? dir === "rises" : dir === "falls";
    const p = priceAt(tf, down ? t - 0.25 : t + 0.25);
    const seeded = seedPrice(p);
    if (tickCondition(tf, dir, parsePrice(seeded), spacing).tick === t) return seeded;
    for (let k = 6; k <= 12; k++) {
      const text = p.toLocaleString("en-US", { maximumSignificantDigits: k, useGrouping: true });
      if (tickCondition(tf, dir, parsePrice(text), spacing).tick === t) return text;
    }
    return seeded;
  };
  if (r.trigger === TRIGGER.EITHER) {
    return {
      ...common,
      kind: "exit",
      payout,
      watch,
      exitMode: "either",
      fallsTo: at(belowIsFall ? r.below : r.above, "falls"),
      risesTo: at(belowIsFall ? r.above : r.below, "rises"),
    };
  }
  const tick = r.trigger === TRIGGER.BELOW ? r.below : r.above;
  const falls = (r.trigger === TRIGGER.BELOW) === belowIsFall;
  return { ...common, kind: "exit", payout, watch, exitMode: falls ? "falls" : "rises", fallsTo: falls ? at(tick, "falls") : "", risesTo: falls ? "" : at(tick, "rises") };
}
