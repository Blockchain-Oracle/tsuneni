// A rule in plain words, its glyph and its status, from the contract's numbers (contracts/src/Types.sol). Prices go
// through lib/price.ts so a tick condition always reads in the direction people see the price move.
import type { RuleRow } from "@/lib/indexer";
import { chainById, poolOn } from "@/modes/testnet";
import { type PriceFrame, directionOf, frameFor, priceAt, rangeAt } from "@/lib/price";
import { price as fmtPrice } from "@/lib/format";

export const TRIGGER = { OUT_OF_RANGE: 1, BELOW: 2, ABOVE: 3, EITHER: 4, TRAILING: 5, SCHEDULE: 6, LEADER: 7, FEES: 8 } as const;

/** An exit step's share of what's left ("33.3%"), or null for a whole exit (0 or 10,000 bps). */
export const stepShare = (r: Pick<RuleRow, "action" | "shareBps">) =>
  r.action === 2 && r.shareBps && r.shareBps > 0 && r.shareBps < 10_000 ? `${+(r.shareBps / 100).toFixed(1)}%` : null;

/** A ladder: exits saved in one batch on one position (consecutive rule numbers on one Executor, the same trigger),
 *  every step but the last taking a share. Returns the rules in their order with each ladder folded into one item,
 *  its steps in order, so a list draws it as one card. */
export function groupLadders<T extends Pick<RuleRow, "id" | "chainId" | "executor" | "ruleId" | "tokenId" | "action" | "trigger" | "shareBps">>(rules: T[]): (T | T[])[] {
  const rung = (r: T) => r.action === ACTION.EXIT && !!r.shareBps && r.shareBps > 0 && r.shareBps < 10_000;
  const byKey = new Map(rules.map((r) => [`${r.chainId}:${r.executor.toLowerCase()}:${r.ruleId}`, r]));
  const at = (r: T, d: number) => byKey.get(`${r.chainId}:${r.executor.toLowerCase()}:${BigInt(r.ruleId) + BigInt(d)}`);
  const ladderOf = new Map<string, T[]>();
  for (const r of rules) {
    if (!rung(r) || ladderOf.has(r.id)) continue;
    // start only at the ladder's first step: the rule before it isn't a step of the same ladder
    const prev = at(r, -1);
    if (prev && rung(prev) && prev.tokenId === r.tokenId && prev.trigger === r.trigger) continue;
    const steps = [r];
    // the next step: an exit at the same kind of level, or a trailing exit taking the rest (a ladder's trailing last step)
    const follows = (x: T) => x.trigger === r.trigger || (x.trigger === TRIGGER.TRAILING && !x.shareBps);
    for (let x = at(r, 1); x && x.action === ACTION.EXIT && x.tokenId === r.tokenId && follows(x) && rung(steps.at(-1)!); x = at(x, 1)) steps.push(x);
    if (steps.length > 1) for (const s of steps) ladderOf.set(s.id, steps);
  }
  const out: (T | T[])[] = [];
  const shown = new Set<T[]>();
  for (const r of rules) {
    const l = ladderOf.get(r.id);
    if (!l) out.push(r);
    else if (!shown.has(l)) {
      shown.add(l);
      out.push(l);
    }
  }
  return out;
}

/** The second pool a rule waits on to agree: "the 0.12% pool", or null. */
export function agreePoolName(r: Pick<RuleRow, "chainId" | "checkPool">): string | null {
  if (!r.checkPool || /^0x0*$/.test(r.checkPool)) return null;
  const chain = chainById(r.chainId);
  const pool = chain ? poolOn(chain, r.checkPool) : undefined;
  return `the ${pool?.label ?? "other"} pool`;
}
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
  | "order-rises"
  | "move"
  | "rebalance"
  | "price-trigger"
  | "copy-swap"
  | "copy-lp"
  | "hedge";

/** The rule's pool as the person reads it (base / quote), from its own chain and action pool. */
export function ruleFrame(r: { chainId?: number; actionPool?: string | null }): PriceFrame | undefined {
  const chain = r.chainId != null ? chainById(r.chainId) : undefined;
  const pool = chain && r.actionPool ? poolOn(chain, r.actionPool) : undefined;
  return chain && pool ? frameFor(chain, pool.key.currency0, pool.key.currency1) : undefined;
}

/** A rule's glyph. An exit or an order is drawn falling or rising to its level, which needs the pool's frame: given,
 *  or found from the rule's own chain and pool (Activity, the bell and the landing pass none). */
export function glyphOf(r: Pick<RuleRow, "trigger" | "action" | "triggerPool" | "actionPool"> & { chainId?: number }, given?: PriceFrame): GlyphKind {
  const frame = given ?? ruleFrame(r);
  if (r.action === ACTION.RERANGE) return "keep";
  if (r.action === ACTION.COLLECT || r.action === ACTION.COMPOUND) return "fees";
  if (r.action === ACTION.MOVE) return "move";
  if (r.action === ACTION.REBALANCE) return "rebalance";
  if (r.triggerPool && r.actionPool && r.triggerPool.toLowerCase() !== r.actionPool.toLowerCase()) return "price-trigger";
  if (r.action === ACTION.SWAP) {
    // a token order fills when the price reaches its level: drawn falling to it or rising to it, as an exit is
    const dir = frame ? directionOf(frame, r.trigger === TRIGGER.BELOW ? "BELOW" : "ABOVE") : "falls";
    return dir === "falls" ? "order" : "order-rises";
  }
  if (r.trigger === TRIGGER.EITHER) return "either";
  if (r.trigger === TRIGGER.TRAILING) return "trailing";
  if (r.trigger === TRIGGER.BELOW || r.trigger === TRIGGER.ABOVE) {
    const dir = frame ? directionOf(frame, r.trigger === TRIGGER.BELOW ? "BELOW" : "ABOVE") : "falls";
    return dir === "falls" ? "exit-falls" : "exit-rises";
  }
  return "keep";
}

export const ruleName: Record<GlyphKind, string> = {
  keep: "Follow the price",
  "exit-falls": "Close if it falls",
  "exit-rises": "Close if it rises",
  either: "Close at either level",
  trailing: "Trailing close",
  fees: "Collect fees",
  order: "Order",
  "order-rises": "Order",
  move: "Move it",
  rebalance: "Keep a mix",
  "price-trigger": "Another pool's price",
  "copy-swap": "Copy swaps",
  "copy-lp": "Copy positions",
  hedge: "Hedge on Hyperliquid",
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

/** What an exit pays out in: "both tokens" or "all in USDC" (payout 1 = token0, 2 = token1; USDC is token0 when the
 *  frame is inverted). */
export function payoutWords(r: Pick<RuleRow, "payout">, frame?: PriceFrame | null): string {
  if (!r.payout) return "both tokens";
  if (!frame) return `all in token${r.payout - 1}`;
  return `all in ${(r.payout === 1) === frame.inverted ? frame.quote.symbol : frame.base.symbol}`;
}

/** A trailing exit's turn as a percentage of the price people see. */
function trailPct(r: Pick<RuleRow, "trail">, frame?: PriceFrame): number {
  const ticks = Math.abs(r.trail ?? 0);
  const falls = frame ? (r.trail ?? 0) > 0 !== frame.inverted : true;
  return falls ? (1 - 1.0001 ** -ticks) * 100 : (1.0001 ** ticks - 1) * 100;
}

/** A ladder in one line: "Close in 3 steps · 2,084 / 1,982.3 / 1,885.6 USDC", or with a trailing last step
 *  "Close in 3 steps · 2,084 / 1,982.3 USDC, the rest on a 3.0% trail". */
export function ladderWords(steps: RuleRow[], frame?: PriceFrame | null): string {
  const f = frame ?? undefined;
  const last = steps.at(-1)!;
  const trails = last.trigger === TRIGGER.TRAILING;
  const levels = (trails ? steps.slice(0, -1) : steps).map((r) => {
    const t = r.trigger === TRIGGER.BELOW ? r.below : r.above;
    return f && t != null ? fmtPrice(priceAt(f, t)) : `tick ${t}`;
  });
  const q = f ? `\u00a0${f.quote.symbol}` : "";
  return `Close in ${steps.length} steps · ${levels.join(" / ")}${q}${trails ? `, the rest on a ${+trailPct(last, f).toFixed(1)}% trail` : ""}`;
}

export function describe(r: RuleRow, frame?: PriceFrame): string {
  // a fees Move compares two pools' earnings on a clock: said from the target's side
  if (r.action === ACTION.MOVE && r.trigger === TRIGGER.FEES) {
    return `Moves${moveDestination(r)} once it earns ${+((r.feeEdgeBps ?? 0) / 100).toFixed(1)}% more in fees than this one, checked every ${every(r.interval ?? 0)}`;
  }
  const text = describeTrigger(r, frame);
  const agree = agreePoolName(r);
  return (r.action === ACTION.MOVE ? text + moveDestination(r) : text) + (agree ? `, if ${agree} agrees` : "");
}

function describeTrigger(r: RuleRow, frame?: PriceFrame): string {
  const q = frame ? `\u00a0${frame.quote.symbol}` : "";
  const b = (frame?.base.symbol ?? "the price") + (watchesElsewhere(r) ? ` on ${watchedPoolName(r)}` : "");
  const p = (t: number | null) => (frame && t != null ? fmtPrice(priceAt(frame, t)) + q : `tick ${t}`);
  const sold = frame && r.tokenIn ? (r.tokenIn.toLowerCase() === frame.base.address.toLowerCase() ? [frame.base, frame.quote] : [frame.quote, frame.base]) : null;
  const share = stepShare(r);
  const what =
    r.action === ACTION.EXIT
      ? share
        ? `Takes ${share} out`
        : "Closes"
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
      // the price falls when the tick does (trail > 0) in a plain frame, or rises in an inverted one
      return `${what} if ${b} turns ${+trailPct(r, frame).toFixed(1)}% from its best`;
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
  8: "price moved past your limit",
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
  // generation 5
  32: "no liquidity within its slippage; still armed",
  33: "the second pool didn't agree; still armed",
  34: "the leader's price was too far from this pool's",
  35: "the other pool hasn't earned more yet",
  36: "the leader closed it before the copy",
  37: "not in a pool you copy into",
  38: "Permit2 allowance spent or expired",
  39: "you already closed the copy",
  40: "a direction you don't copy",
  41: "nothing to copy (caps spent or no balance)",
  42: "sold all its cap allows of that token; paused until you raise it",
  43: "worth less than your smallest copy",
};

/** Why the contract refused a rule (`BadRule(code)` in RuleBook, MoveBook and the CopyExecutor), in the product's
 *  words: every refusal says what to change. Codes are the contracts' own; one list for the Executor and the
 *  CopyExecutor (they share the numbers that mean the same). */
export const badRuleText: Record<number, string> = {
  1: "that trigger and action don't go together",
  2: "slippage must be above 0 and at most 50%",
  3: "the drift limit or buffer is out of bounds",
  4: "the expiry has already passed",
  5: "Follow the price acts only when the price leaves the range",
  6: "the lower price must be below the upper one",
  7: "a trailing close needs a trail",
  8: "the interval must be at least a minute",
  9: "pick a position",
  10: "a rule stays on its position: make a new one for another",
  11: "that token isn't one of this pool's",
  12: "an order can't use Follow the price's trigger",
  13: "an edit can't change the pool or the token",
  14: "the cap is below what it has already sold",
  15: "an edit can't change what the rule does",
  16: "that pool has no price yet",
  17: "an edit can't change the pool it watches",
  18: "Follow the price watches its own pool",
  19: "the pool it watches has no price yet",
  20: "a next step must come after its first step, in the same batch",
  21: "this rule has ended",
  22: "only an active or paused rule can do that",
  25: "a price is outside Uniswap's range",
  26: "a Move can't use a trailing trigger",
  27: "an edit can't change where a Move goes",
  28: "pick another pool of the same two tokens",
  29: "there's no Across route between these chains for this token yet",
  30: "the bridge fee cap is out of bounds",
  31: "the Move is missing its arrival id",
  32: "the target share or drift is out of bounds",
  33: "too little for the bridge's minimum",
  34: "this Move's arrival is already registered",
  35: "the arrival's pool, token, width or expiry is invalid",
  36: "no range fits at this price",
  37: "the v3 position's tokens aren't this pool's",
  38: "the wait can be at most a day",
  39: "a fees trigger moves a position to another pool on the same chain",
  40: "a partial share (up to 100%) is for closing a position only",
  41: "the second pool must be another fee tier of the same pair, and the rule must watch its own pool",
  42: "follow a wallet that isn't yours",
  43: "positions are copied on their own chain",
  44: "that protection doesn't fit this follow",
  45: "set a cap per copy (and a share of the leader's size for swaps)",
};

/** A contract refusal as one sentence: "The contract refused this rule: the wait can be at most a day." */
export const refusal = (code: unknown) => {
  const words = badRuleText[Number(code)];
  return words ? `The contract refused this rule: ${words}.` : `The contract refused this rule (BadRule ${String(code)}).`;
};

/** An action's outcome. An owner call or an arrival with no acknowledgement still succeeded: a reverted transaction
 * leaves no events, so it is never indexed. A token order that met no liquidity within its slippage reports done with
 * nothing swapped (the Executor sends the tokens back): no fill, so it reads as skipped. */
export const outcome = (status: number | null, kind?: string | null, swappedIn?: string | null) =>
  status === 0
    ? swappedIn === "0"
      ? "skipped"
      : "done"
    : status === 1
      ? "skipped"
      : status === 2
        ? "failed"
        : kind === "owner-run" || kind === "arrival"
          ? "done"
          : "unknown";

/** The trigger level nearest the price now and how far it is (signed %, + = the price must rise), buffer included. */
export function nextTrigger(r: RuleRow, frame: PriceFrame | undefined, now: number | null): { price: number; pct: number } | null {
  if (!frame || now == null || now <= 0) return null;
  const levels = triggerTicks(r).map((t) => priceAt(frame, t));
  if (!levels.length) return null;
  const price = levels.reduce((best, p) => (Math.abs(p - now) < Math.abs(best - now) ? p : best));
  return { price, pct: ((price - now) / now) * 100 };
}

/** How far a trigger is from the price: "+7.9%", "−0.4%", or "0.0%" when it rounds to zero (never a signed "−0.0%"). */
export const signedPct = (d: number) => (Math.abs(d) < 0.05 ? "0.0%" : `${d > 0 ? "+" : "−"}${Math.abs(d).toFixed(1)}%`);

/** Where a rule acts, without its name (the name sits beside it, from jobName): "4,518.7 · +0.9%", "≤ 2,900 · −4.1%",
 *  "3,415.2 / 3,904.9", "3.0% from the peak", "every 1 h". The pool's Rules table reads it under "Acts at". */
export function actsAt(r: RuleRow, frame: PriceFrame | undefined, now: number | null): string {
  const dist = (t: number) => (frame && now != null ? ` · ${signedPct(((priceAt(frame, t) - now) / now) * 100)}` : "");
  const p = (t: number | null) => (frame && t != null ? fmtPrice(priceAt(frame, t)) : "—");
  switch (r.trigger) {
    case TRIGGER.OUT_OF_RANGE: {
      const n = nextTrigger(r, frame, now);
      return n ? `${fmtPrice(n.price)} · ${signedPct(n.pct)}` : "Its range's edges";
    }
    case TRIGGER.BELOW:
    case TRIGGER.ABOVE: {
      const t = r.trigger === TRIGGER.BELOW ? r.below : r.above;
      const rises = frame ? directionOf(frame, r.trigger === TRIGGER.BELOW ? "BELOW" : "ABOVE") === "rises" : r.trigger === TRIGGER.ABOVE;
      const share = r.action === ACTION.SWAP ? null : stepShare(r);
      return `${share ? `${share} at ` : ""}${rises ? "≥" : "≤"} ${p(t)}${t != null ? dist(t) : ""}`;
    }
    case TRIGGER.EITHER: {
      if (!frame) return "Either level";
      const [lo, hi] = [priceAt(frame, r.below ?? 0), priceAt(frame, r.above ?? 0)].sort((a, b) => a - b);
      return `${fmtPrice(lo!)} / ${fmtPrice(hi!)}`;
    }
    case TRIGGER.TRAILING: {
      const t = Math.abs(r.trail ?? 0);
      const falls = frame ? (r.trail ?? 0) > 0 !== frame.inverted : true;
      return `${(falls ? (1 - 1.0001 ** -t) * 100 : (1.0001 ** t - 1) * 100).toFixed(1)}% from the ${falls ? "peak" : "low"}`;
    }
    case TRIGGER.SCHEDULE:
      return `every ${every(r.interval ?? 0)}`;
    case TRIGGER.FEES:
      return `fees +${+((r.feeEdgeBps ?? 0) / 100).toFixed(1)}%`;
  }
  return "—";
}

/** A rule in a few words, in the job names' verbs: "Re-ranges at 4,518.7 · +0.9%", "Closes at 3,415.2 · +7.9%",
 *  "Trailing 3.0%", "Collects every 1 h". */
export function shortLabel(r: RuleRow, frame: PriceFrame | undefined, now: number | null): string {
  const dist = (t: number) => {
    if (!frame || now == null) return "";
    const p = priceAt(frame, t);
    return ` · ${signedPct(((p - now) / now) * 100)}`;
  };
  const p = (t: number | null) => (frame && t != null ? fmtPrice(priceAt(frame, t)) : "");
  // a token order is no exit: "Buy WETH ≥ 7,260.9", "Sell WETH ≤ 2,900", from the base token's side like the price
  if (r.action === ACTION.SWAP && frame && (r.trigger === TRIGGER.BELOW || r.trigger === TRIGGER.ABOVE)) {
    const t = r.trigger === TRIGGER.BELOW ? r.below : r.above;
    const sells = r.tokenIn?.toLowerCase() === frame.base.address.toLowerCase();
    const rises = directionOf(frame, r.trigger === TRIGGER.BELOW ? "BELOW" : "ABOVE") === "rises";
    return `${sells ? "Sell" : "Buy"} ${frame.base.symbol} ${rises ? "≥" : "≤"} ${p(t)}${t != null ? dist(t) : ""}`;
  }
  switch (r.trigger) {
    case TRIGGER.OUT_OF_RANGE: {
      const n = nextTrigger(r, frame, now);
      return n ? `Re-ranges at ${fmtPrice(n.price)} · ${signedPct(n.pct)}` : "Follow the price"; // one form with "Closes at 3,904.9"
    }
    case TRIGGER.BELOW:
    case TRIGGER.ABOVE: {
      const t = r.trigger === TRIGGER.BELOW ? r.below : r.above;
      const share = stepShare(r);
      return `Closes ${share ? `${share} ` : ""}at ${p(t)}${t != null ? dist(t) : ""}`;
    }
    case TRIGGER.EITHER: {
      if (!frame) return "Closes at either level";
      const [lo, hi] = [priceAt(frame, r.below ?? 0), priceAt(frame, r.above ?? 0)].sort((a, b) => a - b);
      return `Closes at ${fmtPrice(lo!)} / ${fmtPrice(hi!)}`;
    }
    case TRIGGER.TRAILING: {
      // the same reading as describe(): a fall from the best (or a rise from the low), each its own way
      const t = Math.abs(r.trail ?? 0);
      const falls = frame ? (r.trail ?? 0) > 0 !== frame.inverted : true;
      return `Trailing ${(falls ? (1 - 1.0001 ** -t) * 100 : (1.0001 ** t - 1) * 100).toFixed(1)}%`;
    }
    case TRIGGER.SCHEDULE:
      return `${r.action === ACTION.COMPOUND ? "Compounds" : "Collects"} every ${every(r.interval ?? 0)}`;
    case TRIGGER.FEES:
      return `Move it · fees +${+((r.feeEdgeBps ?? 0) / 100).toFixed(1)}%`;
  }
  return ruleName[glyphOf(r, frame)];
}
