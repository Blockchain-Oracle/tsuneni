// Trade's tickets as the Executor's rules, pure (no wallet, no React): each ticket choice becomes one RuleInput, or two
// for "buy, then protect". The table is context/acceptance/J-jobs.md; levels come in already checked and snapped
// (features/ticket/levels.ts), so nothing here converts a price on its own.
import { type Address, type Hex, zeroAddress } from "viem";
import { GEN5_OFF, pctToTicks, type RuleInputArg } from "@/features/position/add-rule/encode";
import type { Fires } from "@/features/ticket/levels";
import { ACTION, TRIGGER } from "@/lib/rules";
import type { PoolKey } from "@/modes/testnet";

const ZERO32 = `0x${"0".repeat(64)}` as Hex;
export const MAX_UINT128 = (1n << 128n) - 1n;
export const MAX_UINT160 = (1n << 160n) - 1n;
/** Orders act at most this many times a day (the contract's default). */
export const MAX_PER_DAY = 6;
/** Fills: a price limit around the level, not a minimum out (chips 0.5 / 1 / 3 %). */
export const SLIPPAGE_CHOICES = [50, 100, 300] as const;
export const DEFAULT_SLIPPAGE_BPS = 100;
/** How long an order stays live (and its Permit2 allowance), in days. */
export const ENDS_IN_DAYS = [7, 30, 90] as const;
/** A protect step outlives its buy by this long: it can only start once the buy fills. */
export const PROTECT_EXTRA_S = 30 * 86_400;

export type Side = "sell" | "buy";
export type OrderType = "tp" | "sl" | "both" | "dip" | "pump";
export const SELL_TYPES: OrderType[] = ["tp", "sl", "both"];
export const BUY_TYPES: OrderType[] = ["dip", "pump"];
/** Which way the price must move for the type to act (Both has one of each). */
export const directionOf = (t: OrderType): "falls" | "rises" => (t === "sl" || t === "dip" ? "falls" : "rises");
/** Trailing is offered inside a stop loss (sells after a drop from the peak) and a dip buy (buys after a bounce). */
export const canTrail = (t: OrderType) => t === "sl" || t === "dip";

/** Where the order reads its price: this pool (null), another on this chain, or the other chain's. */
export type TriggerAt = { chainId: number; poolId: Hex } | null;

/** The condition part of a rule: one level, two (Both), or a trail. */
export type Condition = { kind: "one"; fires: Fires } | { kind: "both"; below: number; above: number } | { kind: "trail"; ticks: number };

/** Every field at rest; each encoder sets what its ticket means. */
function blank(orderPool: PoolKey): RuleInputArg {
  return {
    trigger: 0,
    action: 0,
    payout: 0,
    options: 0,
    slippageBps: DEFAULT_SLIPPAGE_BPS,
    maxPerDay: MAX_PER_DAY,
    interval: 0,
    expiresAt: 0,
    below: 0,
    above: 0,
    trail: 0,
    buffer: 0,
    maxDrift: pctToTicks(1),
    tokenId: 0n,
    triggerChainId: 0n,
    triggerPool: ZERO32,
    orderPool,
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
    wait: 0,
    maxGasPrice: 0n,
    ...GEN5_OFF,
  };
}

function conditionFields(c: Condition): Pick<RuleInputArg, "trigger" | "below" | "above" | "trail"> {
  if (c.kind === "trail") return { trigger: TRIGGER.TRAILING, below: 0, above: 0, trail: c.ticks };
  if (c.kind === "both") return { trigger: TRIGGER.EITHER, below: c.below, above: c.above, trail: 0 };
  return c.fires.trigger === "BELOW"
    ? { trigger: TRIGGER.BELOW, below: c.fires.tick, above: 0, trail: 0 }
    : { trigger: TRIGGER.ABOVE, below: 0, above: c.fires.tick, trail: 0 };
}

function triggerFields(at: TriggerAt, ownChainId: number): Pick<RuleInputArg, "triggerChainId" | "triggerPool"> {
  if (!at) return { triggerChainId: 0n, triggerPool: ZERO32 };
  return { triggerChainId: at.chainId === ownChainId ? 0n : BigInt(at.chainId), triggerPool: at.poolId };
}

export type OrderSpec = {
  chainId: number;
  pool: PoolKey;
  tokenIn: Address;
  condition: Condition;
  /** raw units to sell or spend; with `all`, whatever the wallet holds when it fires */
  amount: bigint;
  all?: boolean;
  slippageBps?: number;
  expiresAt: number;
  trigger?: TriggerAt;
};

/** One order: sell `tokenIn` (WETH) or spend it (USDC) when the condition holds. It fills at once, in full or in part,
 *  and completes; with nothing filled it stays armed. */
export function orderInput(s: OrderSpec): RuleInputArg {
  return {
    ...blank(s.pool),
    ...conditionFields(s.condition),
    ...triggerFields(s.trigger ?? null, s.chainId),
    action: ACTION.SWAP,
    slippageBps: s.slippageBps ?? DEFAULT_SLIPPAGE_BPS,
    expiresAt: s.expiresAt,
    tokenIn: s.tokenIn,
    amount: 0n, // no per-fire cap: the whole order fills at once
    limit: s.all ? MAX_UINT128 : s.amount,
  };
}

/**
 * What a buy can be counted on to bring in, in the base token's raw units: the spend at the level, less a margin for
 * the price moving within the slippage (twice, to be safe) and the pool's fee. The protect step sells at most this, so
 * it never reaches far into ETH held before (Codex pre-mortem #1, ActionBook.sol:184 pulls from the whole balance).
 *  `level` is quote per base; `feePips` the pool's fee (3000 = 0.30 %).
 */
export function protectSize(spendRaw: bigint, quoteDecimals: number, baseDecimals: number, level: number, slippageBps: number, feePips: number): bigint {
  if (spendRaw <= 0n || !(level > 0)) return 0n;
  const spend = Number(spendRaw) / 10 ** quoteDecimals;
  const out = (spend / (level * (1 + (2 * slippageBps) / 10_000))) * (1 - feePips / 1_000_000);
  // six significant figures are plenty; floor so it never asks for more than the estimate
  return BigInt(Math.floor(out * 10 ** Math.min(baseDecimals, 12))) * 10n ** BigInt(Math.max(0, baseDecimals - 12));
}

/** What a fill at `level` brings (before slippage): a sell gets quote, a buy gets base, less the pool's fee. */
export const fillOut = (side: Side, amount: number, level: number, feePips: number) => (side === "sell" ? amount * level : amount / level) * (1 - feePips / 1_000_000);

/** Buy, then protect: the buy (step 1) names the sell (step 2) as its next; the sell waits until the buy completes,
 *  then sells at most `sellAmount` at whichever of its two levels comes first. */
export function protectInputs(buy: OrderSpec, sell: { below: number; above: number; tokenIn: Address; amount: bigint; expiresAt: number; slippageBps?: number }): RuleInputArg[] {
  return [
    { ...orderInput(buy), nextIndex: 2 },
    orderInput({ chainId: buy.chainId, pool: buy.pool, tokenIn: sell.tokenIn, condition: { kind: "both", below: sell.below, above: sell.above }, amount: sell.amount, slippageBps: sell.slippageBps, expiresAt: sell.expiresAt }),
  ];
}

/** Recurring buys or sells: `perBuy` every `interval` seconds until `total` is spent. The first runs one interval after
 *  saving (RuleBook sets lastAt at creation). */
export const EVERY = [
  { s: 3_600, label: "hour" },
  { s: 86_400, label: "day" },
  { s: 604_800, label: "week" },
] as const;
export type Every = (typeof EVERY)[number]["s"];

export function recurringInput(s: { chainId: number; pool: PoolKey; tokenIn: Address; perBuy: bigint; total: bigint; interval: number; expiresAt: number; slippageBps?: number }): RuleInputArg {
  return {
    ...blank(s.pool),
    trigger: TRIGGER.SCHEDULE,
    action: ACTION.SWAP,
    interval: s.interval,
    // enough fires a day for the interval (an hourly buy fires up to 24 times a day)
    maxPerDay: Math.max(MAX_PER_DAY, Math.ceil(86_400 / s.interval)),
    slippageBps: s.slippageBps ?? DEFAULT_SLIPPAGE_BPS,
    expiresAt: s.expiresAt,
    tokenIn: s.tokenIn,
    amount: s.perBuy,
    limit: s.total,
  };
}

/** How long a recurring order needs to run to spend its total: one extra interval for the first wait, plus a day. */
export const recurringLifetime = (perBuy: bigint, total: bigint, interval: number) =>
  perBuy > 0n ? (Number((total + perBuy - 1n) / perBuy) + 1) * interval + 86_400 : 0;

/** "Act at most every": how often Keep a mix may trade. */
export const MIX_EVERY = [
  { s: 3_600, label: "1 h" },
  { s: 21_600, label: "6 h" },
  { s: 86_400, label: "1 day" },
] as const;

/**
 * Keep a mix: the wallet's two tokens held at a split by value. `quotePct` is the share kept in the quote token (USDC);
 * the contract's `targetBps` is currency0's share, which is USDC's when the frame is inverted. Caps are what it may
 * sell of each (0 means no cap, so a cap of nothing is sent as 1 wei).
 */
export function mixInput(s: { pool: PoolKey; inverted: boolean; quotePct: number; driftPct: number; interval: number; cap0: bigint; cap1: bigint; expiresAt: number }): RuleInputArg {
  return {
    ...blank(s.pool),
    trigger: TRIGGER.SCHEDULE,
    action: ACTION.REBALANCE,
    interval: s.interval,
    expiresAt: s.expiresAt,
    amount: s.cap0 || 1n,
    limit: s.cap1 || 1n,
    targetBps: Math.round((s.inverted ? s.quotePct : 100 - s.quotePct) * 100),
    driftBps: Math.round(s.driftPct * 100),
  };
}
