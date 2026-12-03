// A rule in plain words, its glyph and its status, from the contract's numbers (contracts/src/Types.sol). Prices go
// through lib/price.ts so a tick condition always reads in the direction people see the price move.
import type { RuleRow } from "@/lib/indexer";
import { chainById, poolOn } from "@/modes/testnet";
import { type PriceFrame, directionOf, priceAt, rangeAt } from "@/lib/price";
import { price as fmtPrice } from "@/lib/format";

export const TRIGGER = { OUT_OF_RANGE: 1, BELOW: 2, ABOVE: 3, EITHER: 4, TRAILING: 5, SCHEDULE: 6 } as const;
export const ACTION = { RERANGE: 1, EXIT: 2, COLLECT: 3, COMPOUND: 4, SWAP: 5, MOVE: 6, REBALANCE: 7 } as const;

/** Rules that act more than once (contracts/src/Types.sol `isRecurring`): only these have a daily cap; the rest
 *  complete after they act. */
export const isRecurring = (r: { trigger: number; action: number }) =>
  r.action === ACTION.RERANGE || r.action === ACTION.COLLECT || r.action === ACTION.COMPOUND || r.action === ACTION.REBALANCE || (r.action === ACTION.SWAP && r.trigger === TRIGGER.SCHEDULE);

/**
 * Gas for one action, as the Watcher sends it with each callback (contracts/src/Watcher.sol `gasFor`). An owner's
 * Act now runs the same action, and the Executor catches a failed action, so the wallet's own estimate (the least
 * gas at which the outer call doesn't revert) would starve it: owner calls that end in an action pass this instead.
 */
export const ACTION_GAS: Record<number, bigint> = {
  [ACTION.RERANGE]: 1_300_000n,
  [ACTION.EXIT]: 900_000n,
  [ACTION.COLLECT]: 700_000n,
  [ACTION.COMPOUND]: 900_000n,
  [ACTION.SWAP]: 700_000n,
  [ACTION.MOVE]: 1_300_000n,
  [ACTION.REBALANCE]: 700_000n,
};
/** Room for the checks around the action (gate, drift, ack and charge) on top of the action's own gas. */
export const OWNER_CALL_OVERHEAD = 200_000n;
export const STATUS = { ACTIVE: 1, PAUSED: 2, WAITING: 3, COMPLETED: 4, DELETED: 5, STOPPED: 6, ARRIVAL: 7 } as const;
/** An action's outcome in the Executor's Ack (contracts/src/Types.sol). */
export const OUTCOME = { DONE: 0, SKIPPED: 1, FAILED: 2 } as const;
export const OPT = { SWAP: 1, FEES_TO_WALLET: 2 } as const;

export type GlyphKind =
  | "keep"
  | "exit-falls"
  | "exit-rises"
  | "either"
  | "trailing"
  | "fees"
  | "order"
  | "move"
  | "rebalance"
  | "price-trigger";

export function glyphOf(r: Pick<RuleRow, "trigger" | "action" | "triggerPool" | "actionPool">, frame?: PriceFrame): GlyphKind {
  if (r.action === ACTION.RERANGE) return "keep";
  if (r.action === ACTION.COLLECT || r.action === ACTION.COMPOUND) return "fees";
  if (r.action === ACTION.MOVE) return "move";
  if (r.action === ACTION.REBALANCE) return "rebalance";
  if (r.triggerPool && r.actionPool && r.triggerPool.toLowerCase() !== r.actionPool.toLowerCase()) return "price-trigger";
  if (r.action === ACTION.SWAP) return "order";
  if (r.trigger === TRIGGER.EITHER) return "either";
  if (r.trigger === TRIGGER.TRAILING) return "trailing";
  if (r.trigger === TRIGGER.BELOW || r.trigger === TRIGGER.ABOVE) {
    const dir = frame ? directionOf(frame, r.trigger === TRIGGER.BELOW ? "BELOW" : "ABOVE") : "falls";
    return dir === "falls" ? "exit-falls" : "exit-rises";
  }
  return "keep";
}

export const ruleName: Record<GlyphKind, string> = {
  keep: "Keep in range",
  "exit-falls": "Exit",
  "exit-rises": "Exit",
  either: "Exit · whichever first",
  trailing: "Trailing exit",
  fees: "Fees",
  order: "Token order",
  move: "Move",
  rebalance: "Rebalance",
  "price-trigger": "Price trigger",
};

const every = (s: number) => (s % 3600 === 0 ? `${s / 3600} h` : s % 60 === 0 ? `${s / 60} min` : `${s} s`);

/** "Re-ranges if WETH leaves 2,910–3,420 USDC", in the frame's direction. */
/** A price trigger: the rule watches another pool (on this chain or the other) than the one it acts on. */
export function watchesElsewhere(r: Pick<RuleRow, "chainId" | "triggerChainId" | "triggerPool" | "actionPool">): boolean {
  if (r.triggerChainId != null && r.triggerChainId !== r.chainId) return true;
  return !!r.triggerPool && !!r.actionPool && r.triggerPool.toLowerCase() !== r.actionPool.toLowerCase();
}

/** "Unichain Sepolia's WETH/USDC 0.25% pool", for a rule that watches another pool. */
export function watchedPoolName(r: Pick<RuleRow, "chainId" | "triggerChainId" | "triggerPool">): string {
  const chain = chainById(r.triggerChainId ?? r.chainId);
  const pool = chain && r.triggerPool ? poolOn(chain, r.triggerPool) : undefined;
  return chain ? `${chain.name}'s ${pool?.label ?? "other"} pool` : "another pool";
}

/** Where a Move goes: "to Unichain Sepolia's WETH/USDC 0.25% pool". */
function moveDestination(r: RuleRow): string {
  const chain = chainById(r.destChainId ?? r.chainId);
  const pool = chain && r.targetPool ? poolOn(chain, r.targetPool) : undefined;
  return chain ? ` to ${chain.name}'s ${pool?.label ?? "other"} pool` : "";
}

export function describe(r: RuleRow, frame?: PriceFrame): string {
  const text = describeTrigger(r, frame);
  return r.action === ACTION.MOVE ? text + moveDestination(r) : text;
}

function describeTrigger(r: RuleRow, frame?: PriceFrame): string {
  const q = frame ? `\u00a0${frame.quote.symbol}` : "";
  const b = (frame?.base.symbol ?? "the price") + (watchesElsewhere(r) ? ` on ${watchedPoolName(r)}` : "");
  const p = (t: number | null) => (frame && t != null ? fmtPrice(priceAt(frame, t)) + q : `tick ${t}`);
  const sold = frame && r.tokenIn ? (r.tokenIn.toLowerCase() === frame.base.address.toLowerCase() ? [frame.base, frame.quote] : [frame.quote, frame.base]) : null;
  const what =
    r.action === ACTION.EXIT
      ? "Exits"
      : r.action === ACTION.SWAP
        ? // said from the base token's side, as the price is: an order spending the quote token buys the base
          sold && frame
          ? sold[0]!.address.toLowerCase() === frame.base.address.toLowerCase()
            ? `Sells ${frame.base.symbol} for ${frame.quote.symbol}`
            : `Buys ${frame.base.symbol} with ${frame.quote.symbol}`
          : "Trades"
        : r.action === ACTION.MOVE
          ? "Moves"
          : "Acts";
  switch (r.trigger) {
    case TRIGGER.OUT_OF_RANGE: {
      if (!frame || r.lower == null || r.upper == null) return "Re-ranges when the price leaves the range";
      // the levels it acts at: the range edges pushed out by the rule's buffer, so a brush with an edge doesn't fire it
      const [lo, hi] = rangeAt(frame, r.lower - (r.buffer ?? 0), r.upper + (r.buffer ?? 0));
      return `Re-ranges if ${b} goes past ${fmtPrice(lo)} or ${fmtPrice(hi)}${q}`;
    }
    case TRIGGER.BELOW:
    case TRIGGER.ABOVE: {
      const t = r.trigger === TRIGGER.BELOW ? r.below : r.above;
      const dir = frame ? directionOf(frame, r.trigger === TRIGGER.BELOW ? "BELOW" : "ABOVE") : "falls";
      return `${what} if ${b} ${dir === "falls" ? "falls to" : "rises to"} ${p(t)}`;
    }
    case TRIGGER.EITHER: {
      if (!frame) return `${what} at whichever level comes first`;
      const [lo, hi] = [priceAt(frame, r.below ?? 0), priceAt(frame, r.above ?? 0)].sort((x, y) => x - y);
      return `${what} if ${b} falls to ${fmtPrice(lo!)} or rises to ${fmtPrice(hi!)}${q}`;
    }
    case TRIGGER.TRAILING: {
      const ticks = Math.abs(r.trail ?? 0);
      // the price falls when the tick does (trail > 0) in a plain frame, or rises in an inverted one
      const falls = frame ? (r.trail ?? 0) > 0 !== frame.inverted : true;
      const pctMove = falls ? (1 - 1.0001 ** -ticks) * 100 : (1.0001 ** ticks - 1) * 100;
      return `${what} if ${b} turns ${pctMove.toFixed(1)}% from its best`;
    }
    case TRIGGER.SCHEDULE:
      if (r.action === ACTION.REBALANCE) {
        // the contract keeps currency0's share by value: the quote token's when the frame is inverted (USDC is token0)
        const t = (r.targetBps ?? 0) / 100;
        const quotePct = frame ? (frame.inverted ? t : 100 - t) : t;
        const pair = frame ? `${frame.base.symbol}/${frame.quote.symbol}` : "two tokens";
        return `Keeps ${+quotePct.toFixed(2)}% of your ${pair} in ${frame?.quote.symbol ?? "the first"}, ±${+((r.driftBps ?? 0) / 100).toFixed(2)}%, checked every ${every(r.interval ?? 0)}`;
      }
      return `${r.action === ACTION.COMPOUND ? "Compounds" : "Collects"} fees every ${every(r.interval ?? 0)}`;
  }
  return "Custom rule";
}

/** The rule's trigger levels as ticks, for the watch line's notches. */
export function triggerTicks(r: RuleRow): number[] {
  // another pool's levels don't belong on this position's price
  if (watchesElsewhere(r)) return [];
  switch (r.trigger) {
    case TRIGGER.OUT_OF_RANGE:
      return [r.lower, r.upper].filter((t): t is number => t != null).map((t, i) => (i === 0 ? t - (r.buffer ?? 0) : t + (r.buffer ?? 0)));
    case TRIGGER.BELOW:
      return r.below != null ? [r.below] : [];
    case TRIGGER.ABOVE:
      return r.above != null ? [r.above] : [];
    case TRIGGER.EITHER:
      return [r.below, r.above].filter((t): t is number => t != null);
  }
  return [];
}

export type RuleState =
  | "watching"
  | "mirroring"
  | "paused"
  | "waiting"
  | "completed"
  | "deleted"
  | "stopped"
  | "arrival"
  | "retired"
  | "expired"
  | "failing"
  | "unlisted";

/** The Watcher stops calling a rule after this many failed attempts in a row (Watcher.maxAttempts); an edit or a
 * renewal clears the count. */
export const MAX_ATTEMPTS = 3;

const nowS = () => Math.floor(Date.now() / 1000);

/** A rule's state as the product shows it. A rule saved on an older contract no longer acts: the mode's Watcher
 * watches only the current Executor on each chain, so it's "retired" whatever its stored status. A live rule the
 * Watcher no longer acts on says why: it expired, it failed MAX_ATTEMPTS times, or its pool's list was full. */
export function stateOf(r: RuleRow): RuleState {
  const terminal = r.status === STATUS.DELETED || r.status === STATUS.COMPLETED;
  if (!terminal && r.executor.toLowerCase() !== chainById(r.chainId)?.executor.toLowerCase()) return "retired";
  const live = r.status === STATUS.ACTIVE || r.status === STATUS.PAUSED || r.status === STATUS.WAITING;
  if (live && (r.expired || (r.expiresAt != null && Number(r.expiresAt) > 0 && Number(r.expiresAt) <= nowS()))) return "expired";
  switch (r.status) {
    case STATUS.ACTIVE:
      if ((r.attempts ?? 0) >= MAX_ATTEMPTS) return "failing";
      if (r.poolFull) return "unlisted";
      return r.mirroredVersion != null && r.mirroredVersion >= r.version ? "watching" : "mirroring";
    case STATUS.PAUSED:
      return "paused";
    case STATUS.WAITING:
      return "waiting";
    case STATUS.COMPLETED:
      return "completed";
    case STATUS.DELETED:
      return "deleted";
    case STATUS.STOPPED:
      return "stopped";
    case STATUS.ARRIVAL:
      return "arrival";
  }
  return "paused";
}

export const stateLabel: Record<RuleState, string> = {
  watching: "Watching",
  mirroring: "Mirroring",
  paused: "Paused",
  waiting: "Next step",
  completed: "Completed",
  deleted: "Deleted",
  stopped: "Stopped",
  arrival: "Waiting for arrival",
  retired: "Older contract",
  expired: "Expired",
  failing: "Stopped acting",
  unlisted: "Not watched",
};

/** States where the rule no longer acts and needs its owner (shown in red, counted by the bell and the Portfolio). */
export const NEEDS_YOU: RuleState[] = ["stopped", "failing", "expired", "unlisted"];

/** Why a rule that needs you stopped, in a sentence for its card. */
export function stopWhy(r: RuleRow): string | null {
  const st = stateOf(r);
  if (st === "failing") return `Its action failed ${r.attempts ?? MAX_ATTEMPTS} times in a row, so the Watcher stopped calling it.`;
  if (st === "expired") return "It reached its end date, so the Watcher dropped it.";
  if (st === "unlisted") return "Its pool already has the most rules the Watcher checks on one swap, so this one isn't watched.";
  if (st === "stopped") return r.stopReason ? `Stopped: ${reasonText[r.stopReason] ?? `reason ${r.stopReason}`}.` : "Stopped.";
  return null;
}

/** A rule that needs you can start again (renewRules) unless its position is gone or it's a Move (its arrival on
 * the other chain has its own lifetime: set the Move up again). */
export function canRenew(r: RuleRow): boolean {
  const st = stateOf(r);
  if (r.action === ACTION.MOVE) return false;
  // the contract's renew checks the rule's position, and a Rebalance has none (it reverts): set it up again instead
  if (r.action === ACTION.REBALANCE) return false;
  if (st === "failing" || st === "expired" || st === "unlisted") return r.status !== STATUS.WAITING;
  // stopped: only when the position may still be the owner's (permission removed, or it came back)
  return st === "stopped" && (r.stopReason === 6 || r.stopReason === 7);
}

/** The chip colour for each state: live ones in the signal colour, trouble in down, the rest quiet. */
export const stateTone: Record<RuleState, "signal" | "wait" | "down" | "muted"> = {
  watching: "signal",
  mirroring: "wait",
  paused: "muted", // look.md keeps amber for waiting, mirroring and skipped; a paused rule is simply off
  waiting: "wait",
  arrival: "wait",
  stopped: "down",
  completed: "muted",
  deleted: "muted",
  retired: "muted",
  expired: "down",
  failing: "down",
  unlisted: "down",
};

/** Order for lists: what acts now first, what no longer acts last. */
export const stateRank: Record<RuleState, number> = { failing: 0, unlisted: 0, expired: 0, stopped: 0, watching: 1, mirroring: 2, waiting: 3, arrival: 4, paused: 5, completed: 6, retired: 7, deleted: 8 };

/** Skip and failure reasons (contracts/src/Types.sol `Reasons`), in the product's words (the rule flow). */
export const reasonText: Record<number, string> = {
  1: "rule not active",
  2: "rule changed since the trigger",
  3: "rule moved to a new position",
  4: "paused",
  5: "gas budget empty",
  6: "not the owner any more",
  7: "Tsuneni isn't allowed on this position",
  8: "price moved past your bound",
  9: "price came back",
  10: "range invalid",
  11: "the action reverted · nothing moved",
  12: "already handled",
  13: "out of gas",
  14: "already placed",
  15: "daily limit reached",
  16: "the fees were under your minimum",
  17: "balance or allowance short",
  18: "not time yet",
  19: "expired",
  20: "paid out as both tokens (the swap was skipped)",
  21: "the position was closed",
  22: "closed by you",
  23: "outside the bridge's limits",
  24: "unknown move",
  25: "wrong token arrived",
  26: "arrived short",
  27: "already opened",
  28: "couldn't open on arrival",
  29: "network gas above your ceiling",
  30: "price came back during the wait",
  31: "you left before it arrived (paid to your wallet)",
};

/** An action's outcome. An owner call or an arrival with no acknowledgement still succeeded: a reverted transaction
 * leaves no events, so it is never indexed. */
export const outcome = (status: number | null, kind?: string | null) =>
  status === 0 ? "done" : status === 1 ? "skipped" : status === 2 ? "failed" : kind === "owner-run" || kind === "arrival" ? "done" : "unknown";

/** The trigger level nearest the price now and how far it is (signed %, + = the price must rise), buffer included. */
export function nextTrigger(r: RuleRow, frame: PriceFrame | undefined, now: number | null): { price: number; pct: number } | null {
  if (!frame || now == null || now <= 0) return null;
  const levels = triggerTicks(r).map((t) => priceAt(frame, t));
  if (!levels.length) return null;
  const price = levels.reduce((best, p) => (Math.abs(p - now) < Math.abs(best - now) ? p : best));
  return { price, pct: ((price - now) / now) * 100 };
}

const signedPct = (d: number) => `${d > 0 ? "+" : "−"}${Math.abs(d).toFixed(1)}%`;

/** A rule in a few words for chips: "Keep in range", "Exit 3,415.2 · +7.9%", "Trail 3.0%", "Fees · 1 h". */
export function shortLabel(r: RuleRow, frame: PriceFrame | undefined, now: number | null): string {
  const dist = (t: number) => {
    if (!frame || now == null) return "";
    const p = priceAt(frame, t);
    const d = ((p - now) / now) * 100;
    return ` · ${d > 0 ? "+" : "−"}${Math.abs(d).toFixed(1)}%`;
  };
  const p = (t: number | null) => (frame && t != null ? fmtPrice(priceAt(frame, t)) : "");
  switch (r.trigger) {
    case TRIGGER.OUT_OF_RANGE: {
      const n = nextTrigger(r, frame, now);
      return n ? `Keep · ${fmtPrice(n.price)} · ${signedPct(n.pct)}` : "Keep in range";
    }
    case TRIGGER.BELOW:
      return `Exit ${p(r.below)}${r.below != null ? dist(r.below) : ""}`;
    case TRIGGER.ABOVE:
      return `Exit ${p(r.above)}${r.above != null ? dist(r.above) : ""}`;
    case TRIGGER.EITHER: {
      if (!frame) return "Exit · either";
      const [lo, hi] = [priceAt(frame, r.below ?? 0), priceAt(frame, r.above ?? 0)].sort((a, b) => a - b);
      return `Exit ${fmtPrice(lo!)} / ${fmtPrice(hi!)}`;
    }
    case TRIGGER.TRAILING: {
      // the same reading as describe(): a fall from the best (or a rise from the low), each its own way
      const t = Math.abs(r.trail ?? 0);
      const falls = frame ? (r.trail ?? 0) > 0 !== frame.inverted : true;
      return `Trail ${(falls ? (1 - 1.0001 ** -t) * 100 : (1.0001 ** t - 1) * 100).toFixed(1)}%`;
    }
    case TRIGGER.SCHEDULE:
      return `${r.action === ACTION.COMPOUND ? "Compound" : "Collect"} · ${every(r.interval ?? 0)}`;
  }
  return ruleName[glyphOf(r, frame)];
}
