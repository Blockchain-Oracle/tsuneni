// A plan, checked: each step the agent drafted (./steps.ts) turned into the Executor's rules with the tickets' own
// level checks and encoders, checked against today's price and, with an owner, the wallet (balances, Permit2, the
// position's owner and approval, the gas budget), grouped into one save per chain, and given the 30-day check.
// Nothing here signs or holds a key. The plan's `token` binds what the card shows to what gets signed: at Approve the
// card asks /api/agent/check, which checks it all again and hands back the exact inputs only if nothing changed
// (context/acceptance/S18-agent.md, pre-mortem 2–4).
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { type Address, erc20Abi, getAddress, isAddress, parseUnits } from "viem";
import type { RuleInputArg } from "@/features/position/add-rule/encode";
import { checkBoth, checkLevel, trailError, trailLevel, trailTicks } from "@/features/ticket/levels";
import { topUpFor } from "@/features/trade/budget";
import {
  type Condition,
  DEFAULT_SLIPPAGE_BPS,
  EVERY,
  MAX_UINT160,
  MIX_EVERY,
  PROTECT_EXTRA_S,
  directionOf,
  fillOut,
  mixInput,
  orderInput,
  protectInputs,
  protectSize,
  recurringInput,
  recurringLifetime,
} from "@/features/trade/encode-order";
import { type Pair, nativeBase, tradePairs } from "@/features/trade/pair-list";
import { mergePulls } from "@/features/trade/pulls";
import { readBudgets, readSlot0, readWallet, clientFor } from "@/lib/chain";
import { amount as fmtAmount, price as fmtPrice, shortHash } from "@/lib/format";
import { PERMIT2 } from "@/lib/permit2-abi";
import { priceAt, rangeAt, tickCondition } from "@/lib/price";
import { type Drafted, ruleData } from "@/mcp/rule";
import { IS_TESTNET, MODE, MODE_NAME, type ChainConfig, type Token, chainList } from "@/modes/testnet";
import { type Candle, type Check, candles, chartPath, checkKeep, checkMix, checkOrder, checkRecurring, scaled } from "./replay";
import type { PlanStep } from "./steps";

/** A colour's one meaning on the card: a buy (green), a sell or a close (red), or neither (grey). */
export type Tone = "up" | "down" | "neutral";
/** A shortfall the card turns into the ticket's own fix (Wrap ETH, Swap, Get test funds), or into "use what the wallet
 *  holds": `fits` of the token, set on the step's `field`. */
export type Short = { chainId: number; poolId: string; token: Address; need: string; have: string; field: "amount" | "each"; fits: number };
/** A figure the card leads a step with, in large type: a level, a trail, an amount each time, a mix. */
export type Lead = { label: string; value: string; unit: string | null; sub: string | null; tone: Tone };
export type StepView = {
  kind: PlanStep["kind"];
  title: string;
  /** the step in words, figures and all (what the model and the connector read) */
  words: string;
  /** the step without its levels ("Sell 0.0003 WETH"): the card puts the levels under it, in large type */
  head: string;
  lead: Lead[];
  chainId: number | null;
  chain: string | null;
  pool: string | null;
  poolId: string | null;
  outcome: { when: string; then: string; tone: Tone }[];
  levels: { price: number; title: string; tone: Tone }[];
  check: Check | null;
  problems: string[];
  short: Short | null;
  /** a one-tap fix for a level on the wrong side of today's price: the same distance on the right side */
  suggest: { label: string; patch: Record<string, number> } | null;
  ends: string;
  /** a step that signs elsewhere (Copy, today) */
  link: { label: string; href: string } | null;
};
export type PullView = { token: Address; symbol: string; decimals: number; amount: string; approve?: string };
export type SaveView = {
  chainId: number;
  chain: string;
  /** the Executor's RuleInput[] as JSON, bigints as strings */
  inputs: string;
  pulls: PullView[];
  topUp: string;
  until: number;
  /** the wallet must first allow Tsuneni on its positions on this chain */
  positions: boolean;
  /** what the wallet will ask, in order */
  prompts: string[];
  summary: string;
  steps: number[];
};
export type PlanView = {
  id: string;
  token: string;
  /** after this the card checks again before it signs (seconds) */
  expiresAt: number;
  owner: Address | null;
  mode: string;
  steps: StepView[];
  saves: SaveView[];
  ok: boolean;
  path: { t: number; price: number }[] | null;
  /** the chain whose pool price the chart starts from; other chains' steps read their own price in their rows */
  pathChainId: number | null;
  pathNote: string;
  checkedAt: number;
};

const TOKEN_TTL_S = 15 * 60;
const SECRET = process.env.AGENT_SECRET || randomBytes(32).toString("hex");
// a Testnet pool's price is its own (test tokens, moved only by trades in it), so the replay says whose price it starts from
const HYPO_NOTE = IS_TESTNET ? "ETH's real last 30 days, from the test price. Not a forecast." : "ETH's real last 30 days, replayed. Not a forecast.";

const nowS = () => Math.floor(Date.now() / 1000);
const json = (x: unknown) => JSON.stringify(x, (_, v) => (typeof v === "bigint" ? v.toString() : v));
/** A typed amount in a token's raw units (12 decimals at most: plenty for a chat). */
const raw = (x: number, decimals: number) => parseUnits(x.toFixed(Math.min(decimals, 12)), decimals);
const human = (r: bigint, t: Pick<Token, "decimals">) => Number(r) / 10 ** t.decimals;
/** What the wallet holds, rounded down to 6 significant digits (a "use what it holds" never asks for more). */
const fitsIn = (x: number) => {
  if (!(x > 0)) return 0;
  const f = 10 ** (6 - Math.ceil(Math.log10(x)));
  return Math.floor(x * f) / f;
};
/** A price as the ticket rounds a typed level. */
const round1 = (x: number) => Math.round(x * 10) / 10;
const dateIn = (s: number) => new Date(s * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

function pairOf(chainKey: string, poolId?: string): Pair | null {
  const pairs = tradePairs().filter((p) => p.chain.key === chainKey);
  return (poolId ? pairs.find((p) => p.pool.id.toLowerCase() === poolId.toLowerCase()) : pairs[0]) ?? null;
}

/** Reads shared across a plan's steps: a pool's price, a wallet's balances and budget on a chain. */
function reads(owner: Address | null) {
  const slots = new Map<string, Promise<{ tick: number }>>();
  const wallets = new Map<number, Promise<Map<string, bigint>>>();
  const budgets = new Map<number, Promise<{ balance: bigint; owed: bigint; approved: boolean } | null>>();
  return {
    slot: (chainId: number, poolId: string) => {
      const k = `${chainId}:${poolId}`;
      if (!slots.has(k)) slots.set(k, readSlot0(chainId, poolId as `0x${string}`).then((s) => ({ tick: Number(s.tick) })));
      return slots.get(k)!;
    },
    balances: (chain: ChainConfig) => {
      if (!owner) return Promise.resolve(null);
      if (!wallets.has(chain.id))
        wallets.set(
          chain.id,
          readWallet(chain, owner).then((w) => new Map([["eth", w.eth], ...w.tokens.map((t) => [t.address.toLowerCase(), t.balance] as [string, bigint])])),
        );
      return wallets.get(chain.id)!;
    },
    budget: (chain: ChainConfig) => {
      if (!owner) return Promise.resolve(null);
      if (!budgets.has(chain.id)) budgets.set(chain.id, readBudgets(chain, owner).then((b) => b.find((x) => x.current) ?? null).catch(() => null));
      return budgets.get(chain.id)!;
    },
  };
}

type Built = { view: StepView; chain: ChainConfig | null; inputs: RuleInputArg[]; pulls: { token: Token; amount: bigint; approve?: bigint }[]; until: number; positions: boolean };

function blankView(kind: PlanStep["kind"], title: string): StepView {
  return { kind, title, words: "", head: "", lead: [], chainId: null, chain: null, pool: null, poolId: null, outcome: [], levels: [], check: null, problems: [], short: null, suggest: null, ends: "", link: null };
}

/** How far a level sits from today's price, as the ticket says it ("−5.0 %"). */
const pctFrom = (level: number, market: number) => {
  const x = (level / market - 1) * 100;
  return `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(1)}%`;
};
/** A one-level order's level, by name: what the chart's tag says. */
const levelName = (s: Extract<PlanStep, { kind: "order" }>) => (s.side === "buy" ? "Buy" : s.type === "tp" ? "Take profit" : "Stop");

async function orderStep(s: Extract<PlanStep, { kind: "order" }>, r: ReturnType<typeof reads>, path: Candle[] | null): Promise<Built> {
  const out: Built = { view: blankView("order", "Order"), chain: null, inputs: [], pulls: [], until: 0, positions: false };
  const v = out.view;
  const pair = pairOf(s.chain, s.pool);
  if (!pair) return { ...out, view: { ...v, problems: [`No ${s.pool ? "such pool" : "pool"} to trade on ${s.chain} in ${MODE_NAME}.`] } };
  const { chain, pool, frame } = pair;
  const { base, quote } = frame;
  Object.assign(v, { chainId: chain.id, chain: chain.name, pool: pool.label, poolId: pool.id });
  out.chain = chain;
  const sellTypes = ["tp", "sl", "both"];
  if ((s.side === "sell") !== sellTypes.includes(s.type)) v.problems.push(s.side === "sell" ? "A sell is a take profit, a stop loss or both." : "A buy is a dip or a pump.");
  if (s.side === "sell" && nativeBase(frame)) v.problems.push(`On ${MODE_NAME}, ${base.symbol} is native: an order can't sell it (Permit2 moves tokens only). Buying works.`);
  const { tick } = await r.slot(chain.id, pool.id);
  const market = priceAt(frame, tick);
  const spacing = pool.key.tickSpacing;
  const trail = s.trailPct != null;
  if (trail && s.type !== "sl" && s.type !== "dip") v.problems.push("A trail works with a stop loss (sell) or a dip buy.");
  const slip = s.slippagePct ? Math.round(s.slippagePct * 100) : DEFAULT_SLIPPAGE_BPS;
  const days = s.days ?? 30;

  // the condition, checked the way the ticket's price card checks it
  let cond: Condition | null = null;
  let firesAt: number | null = null;
  const levels: StepView["levels"] = [];
  if (trail) {
    const err = trailError(s.trailPct!);
    if (err) v.problems.push(`Trail: ${err}.`);
    else {
      cond = { kind: "trail", ticks: trailTicks(s.side, s.trailPct!, frame) };
      firesAt = trailLevel(s.side, market, s.trailPct!);
      levels.push({ price: firesAt, title: s.side === "sell" ? "Trailing stop now" : "Trailing buy now", tone: s.side === "sell" ? "down" : "up" });
    }
  } else if (s.type === "both") {
    if (!s.fallsTo || !s.risesTo) v.problems.push("Both needs a stop (fallsTo) and a take profit (risesTo).");
    else {
      const b = checkBoth(frame, spacing, tick, market, String(s.fallsTo), String(s.risesTo));
      for (const e of [b.fall.error, b.rise.error, b.clash]) if (e) v.problems.push(e);
      const fallWrong = s.fallsTo >= market;
      const riseWrong = s.risesTo <= market;
      if (fallWrong && riseWrong) v.suggest = { label: `Swap them: stop ${fmtPrice(s.risesTo)}, take profit ${fmtPrice(s.fallsTo)}`, patch: { fallsTo: s.risesTo, risesTo: s.fallsTo } };
      else if (fallWrong) v.suggest = { label: `Stop at ${fmtPrice(round1(2 * market - s.fallsTo))} (${pctFrom(round1(2 * market - s.fallsTo), market)})`, patch: { fallsTo: round1(2 * market - s.fallsTo) } };
      else if (riseWrong) v.suggest = { label: `Take profit at ${fmtPrice(round1(2 * market - s.risesTo))} (${pctFrom(round1(2 * market - s.risesTo), market)})`, patch: { risesTo: round1(2 * market - s.risesTo) } };
      if (b.fall.fires && b.rise.fires && !b.clash) {
        cond = { kind: "both", below: b.below, above: b.above };
        levels.push({ price: b.rise.firesAt!, title: "Take profit", tone: "down" }, { price: b.fall.firesAt!, title: "Stop", tone: "down" });
      }
    }
  } else if (!s.at) v.problems.push("Give the price it acts at.");
  else {
    const c = checkLevel(frame, spacing, tick, market, directionOf(s.type), String(s.at));
    if (c.error) v.problems.push(c.error);
    if (c.fires) {
      cond = { kind: "one", fires: c.fires };
      firesAt = c.firesAt;
      levels.push({ price: c.firesAt!, title: levelName(s), tone: s.side === "sell" ? "down" : "up" });
    }
    // the wrong side of today's price: offer the same distance on the right side
    const dir = directionOf(s.type);
    const alt = round1(2 * market - s.at);
    if (c.error && (dir === "falls" ? s.at >= market : s.at <= market) && alt > 0) v.suggest = { label: `Set ${fmtPrice(alt)} (${pctFrom(alt, market)})`, patch: { at: alt } };
  }

  // the amount: a sell spends the base token (or all of it when it fires), a buy spends the quote token
  const tokenIn = s.side === "sell" ? base : quote;
  const sellAll = s.side === "sell" && !!s.all;
  const amt = sellAll ? 0n : s.amount ? raw(s.amount, tokenIn.decimals) : 0n;
  if (!sellAll && amt === 0n) v.problems.push(`Give the amount of ${tokenIn.symbol} it ${s.side === "sell" ? "sells" : "spends"}.`);
  const bal = await r.balances(chain);
  const have = bal?.get(tokenIn.address.toLowerCase());
  if (have != null && !sellAll && amt > have) {
    v.problems.push(`The wallet holds ${fmtAmount(fitsIn(human(have, tokenIn)))} ${tokenIn.symbol}; this needs ${fmtAmount(human(amt, tokenIn))}.`);
    v.short = { chainId: chain.id, poolId: pool.id, token: tokenIn.address, need: amt.toString(), have: have.toString(), field: "amount", fits: fitsIn(human(have, tokenIn)) };
  }
  if (have != null && sellAll && have === 0n) v.problems.push(`The wallet holds no ${base.symbol} for it to sell.`);

  // buy, then protect: sells what the buy brings, at a take profit above the buy and a stop below it
  const protecting = s.side === "buy" && (s.thenTakeProfit != null || s.thenStop != null);
  let sellAmount = 0n;
  let tpTick = 0;
  let slTick = 0;
  if (protecting) {
    if (trail) v.problems.push("Then protect works after a fixed-price buy, not a trailing one.");
    if (!s.thenTakeProfit || !s.thenStop) v.problems.push("Then protect needs both a take profit and a stop.");
    else if (firesAt) {
      if (s.thenTakeProfit <= firesAt) v.problems.push(`Set the take profit above the buy at ${fmtPrice(firesAt)}.`);
      if (s.thenStop >= firesAt) v.problems.push(`Set the stop below the buy at ${fmtPrice(firesAt)}.`);
      tpTick = tickCondition(frame, "rises", s.thenTakeProfit, spacing).tick;
      slTick = tickCondition(frame, "falls", s.thenStop, spacing).tick;
      if (tpTick === slTick) v.problems.push("The two prices land on the same price step.");
      sellAmount = protectSize(amt, quote.decimals, base.decimals, firesAt, slip, pool.key.fee);
      levels.push({ price: s.thenTakeProfit, title: "Then take profit", tone: "down" }, { price: s.thenStop, title: "Then stop", tone: "down" });
    }
  }

  const until = nowS() + days * 86_400;
  out.until = protecting ? until + PROTECT_EXTRA_S : until;
  const amtNum = human(amt, tokenIn);
  const amtWords = sellAll ? `all your ${base.symbol}` : `${fmtAmount(amtNum)} ${tokenIn.symbol}`;
  const levelWords = trail ? `a ${s.trailPct}% trail` : s.type === "both" ? `${fmtPrice(levels[0]?.price ?? s.risesTo ?? 0)} or ${fmtPrice(levels[1]?.price ?? s.fallsTo ?? 0)}` : fmtPrice(firesAt ?? s.at ?? 0);
  v.title = s.side === "sell" ? (trail ? "Trailing stop" : s.type === "tp" ? "Take profit" : s.type === "sl" ? "Stop loss" : "Take profit or stop") : trail ? "Trailing buy" : s.type === "dip" ? "Buy the dip" : "Buy the pump";
  v.words = s.side === "sell" ? `Sell ${amtWords} at ${levelWords}` : `Buy ${base.symbol} with ${amtWords} at ${levelWords}`;
  v.head = `${s.side === "sell" ? `Sell ${amtWords}` : `Buy ${base.symbol} with ${amtWords}`}${protecting ? ", then protect it" : ""}`;
  v.ends = `Ends ${dateIn(until)}${protecting ? `; its protect step ends ${dateIn(out.until)}` : ""}`;
  v.levels = levels;
  const gets = (lvl: number) => (sellAll ? `sells all your ${base.symbol} then` : s.side === "sell" ? `you get ≈ ${fmtAmount(fillOut("sell", amtNum, lvl, pool.key.fee))} ${quote.symbol}` : `you get ≈ ${fmtAmount(fillOut("buy", amtNum, lvl, pool.key.fee))} ${base.symbol}`);
  if (trail && firesAt) v.outcome.push({ when: s.side === "sell" ? `If ${base.symbol} drops ${s.trailPct}% from its peak (today ${fmtPrice(firesAt)})` : `If ${base.symbol} bounces ${s.trailPct}% from its low (today ${fmtPrice(firesAt)})`, then: gets(firesAt), tone: s.side === "sell" ? "down" : "up" });
  else for (const l of levels.filter((x) => !x.title.startsWith("Then"))) v.outcome.push({ when: `If ${base.symbol} ${l.price < market ? "falls" : "rises"} to ${fmtPrice(l.price)}`, then: gets(l.price), tone: l.tone });
  // the card's figures: each level in large type, how far it is from today and what it brings
  const brings = (lvl: number) => (sellAll ? pctFrom(lvl, market) : `${pctFrom(lvl, market)} · you get ≈ ${fmtAmount(fillOut(s.side, amtNum, lvl, pool.key.fee))} ${s.side === "sell" ? quote.symbol : base.symbol}`);
  const lead = (label: string, price: number, tone: Tone, sub: string | null) => ({ label, value: fmtPrice(price), unit: quote.symbol, sub, tone });
  if (trail && firesAt) v.lead.push(lead(s.side === "sell" ? `${s.trailPct}% under its peak, now` : `${s.trailPct}% over its low, now`, firesAt, s.side === "sell" ? "down" : "up", brings(firesAt)));
  else if (cond) for (const l of levels.filter((x) => !x.title.startsWith("Then"))) v.lead.push(lead(s.type === "both" ? `${l.title} at` : `When ${base.symbol} ${l.price < market ? "falls" : "rises"} to`, l.price, l.tone, brings(l.price)));
  if (protecting && sellAmount > 0n && s.thenTakeProfit && s.thenStop) {
    const sa = human(sellAmount, base);
    // the same figures as every other level: how far from today, and what it brings
    const thenGets = (lvl: number) => `${pctFrom(lvl, market)} · sells ≤ ${fmtAmount(sa)} ${base.symbol} · you get ≈ ${fmtAmount(sa * lvl * (1 - pool.key.fee / 1e6))} ${quote.symbol}`;
    v.lead.push(lead("Then take profit at", s.thenTakeProfit, "down", thenGets(s.thenTakeProfit)), lead("Then stop at", s.thenStop, "down", thenGets(s.thenStop)));
    v.outcome.push({ when: `Then if it rises to ${fmtPrice(s.thenTakeProfit)}`, then: `sells ≤ ${fmtAmount(sa)} ${base.symbol}, ≈ ${fmtAmount(sa * s.thenTakeProfit * (1 - pool.key.fee / 1e6))} ${quote.symbol}`, tone: "up" });
    v.outcome.push({ when: `or falls to ${fmtPrice(s.thenStop)}`, then: `sells ≤ ${fmtAmount(sa)} ${base.symbol}, ≈ ${fmtAmount(sa * s.thenStop * (1 - pool.key.fee / 1e6))} ${quote.symbol}`, tone: "down" });
  }
  // the 30-day check only for a condition that stands (a level on the wrong side has nothing to test)
  if (path && cond) {
    const p = scaled(path, market);
    v.check = checkOrder(p, {
      side: s.side,
      trailPct: trail ? s.trailPct : undefined,
      at: s.type !== "both" ? (firesAt ?? undefined) : undefined,
      dir: s.type !== "both" ? directionOf(s.type) : undefined,
      fallsTo: s.type === "both" ? levels.find((l) => l.title === "Stop")?.price : undefined,
      risesTo: s.type === "both" ? levels.find((l) => l.title === "Take profit")?.price : undefined,
      then: protecting && s.thenStop && s.thenTakeProfit ? { fallsTo: s.thenStop, risesTo: s.thenTakeProfit } : undefined,
    });
  }
  // a level that can't stand (the wrong side of today's price, too close) still goes on the chart, grey and named as
  // typed, so the card shows where it sits against today's price; it has no outcome and no replay
  if (!cond && !trail) {
    const typed = s.type === "both" ? [{ price: s.fallsTo, title: "Stop" }, { price: s.risesTo, title: "Take profit" }] : [{ price: s.at, title: levelName(s) }];
    const shown = typed.filter((l): l is { price: number; title: string } => !!l.price);
    v.levels = [...levels, ...shown.map((l) => ({ ...l, tone: "neutral" as const }))];
    v.lead = shown.map((l) => ({ label: s.type === "both" ? `${l.title} at` : `When ${base.symbol} ${directionOf(s.type)} to`, value: fmtPrice(l.price), unit: quote.symbol, sub: pctFrom(l.price, market), tone: "neutral" as const }));
  }
  if (v.problems.length || !cond) return out;
  const spec = { chainId: chain.id, pool: pool.key, tokenIn: tokenIn.address, condition: cond, amount: amt, all: sellAll, slippageBps: slip, expiresAt: until };
  out.inputs = protecting
    ? protectInputs(spec, { below: Math.min(tpTick, slTick), above: Math.max(tpTick, slTick), tokenIn: base.address, amount: sellAmount, slippageBps: slip, expiresAt: out.until })
    : [orderInput(spec)];
  out.pulls = sellAll ? [{ token: base, amount: MAX_UINT160, approve: 1n << 255n }] : [{ token: tokenIn, amount: amt }];
  if (protecting) out.pulls.push({ token: base, amount: sellAmount });
  return out;
}

async function recurringStep(s: Extract<PlanStep, { kind: "recurring" }>, r: ReturnType<typeof reads>, path: Candle[] | null): Promise<Built> {
  const out: Built = { view: blankView("recurring", s.side === "buy" ? "Recurring buy" : "Recurring sell"), chain: null, inputs: [], pulls: [], until: 0, positions: false };
  const v = out.view;
  const pair = pairOf(s.chain, s.pool);
  if (!pair) return { ...out, view: { ...v, problems: [`No pool to trade on ${s.chain} in ${MODE_NAME}.`] } };
  const { chain, pool, frame } = pair;
  const { base, quote } = frame;
  Object.assign(v, { chainId: chain.id, chain: chain.name, pool: pool.label, poolId: pool.id });
  out.chain = chain;
  if (s.side === "sell" && nativeBase(frame)) v.problems.push(`On ${MODE_NAME}, ${base.symbol} is native: a recurring order can't sell it. Buying works.`);
  const tokenIn = s.side === "buy" ? quote : base;
  const per = raw(s.each, tokenIn.decimals);
  const total = per * BigInt(s.times);
  const interval = EVERY.find((e) => e.label === s.every)!.s;
  const life = recurringLifetime(per, total, interval);
  const { tick } = await r.slot(chain.id, pool.id);
  const market = priceAt(frame, tick);
  const bal = await r.balances(chain);
  const have = bal?.get(tokenIn.address.toLowerCase());
  if (have != null && per > have) {
    v.problems.push(`The wallet holds ${fmtAmount(fitsIn(human(have, tokenIn)))} ${tokenIn.symbol}; the first one needs ${fmtAmount(s.each)}.`);
    v.short = { chainId: chain.id, poolId: pool.id, token: tokenIn.address, need: per.toString(), have: have.toString(), field: "each", fits: fitsIn(human(have, tokenIn)) };
  }
  out.until = nowS() + life;
  v.words = s.side === "buy" ? `Buy ${base.symbol} with ${fmtAmount(s.each)} ${quote.symbol} every ${s.every}, ${s.times} times` : `Sell ${fmtAmount(s.each)} ${base.symbol} every ${s.every}, ${s.times} times`;
  v.head = `${s.side === "buy" ? "Buy" : "Sell"} ${base.symbol} every ${s.every}, ${s.times} times`;
  v.ends = `The first runs in 1 ${s.every}; the last by ${dateIn(out.until)}`;
  const each = (s.side === "buy" ? s.each / market : s.each * market) * (1 - pool.key.fee / 1e6);
  const tone: Tone = s.side === "buy" ? "up" : "down";
  v.lead = [
    { label: "Each time", value: fmtAmount(s.each), unit: tokenIn.symbol, sub: `≈ ${fmtAmount(each)} ${s.side === "buy" ? base.symbol : quote.symbol} at today's price`, tone },
    { label: "In all", value: fmtAmount(s.each * s.times), unit: tokenIn.symbol, sub: null, tone },
  ];
  v.outcome.push({ when: `Every ${s.every}`, then: `${s.side === "buy" ? "buys" : "sells"} ≈ ${fmtAmount(each)} ${s.side === "buy" ? base.symbol : quote.symbol} at today's price`, tone: "neutral" });
  if (path) v.check = checkRecurring(scaled(path, market), { side: s.side, times: s.times, intervalMs: interval * 1000 });
  if (v.problems.length) return out;
  out.inputs = [recurringInput({ chainId: chain.id, pool: pool.key, tokenIn: tokenIn.address, perBuy: per, total, interval, expiresAt: out.until })];
  out.pulls = [{ token: tokenIn, amount: total }];
  return out;
}

async function mixStep(s: Extract<PlanStep, { kind: "mix" }>, r: ReturnType<typeof reads>, path: Candle[] | null, owner: Address | null): Promise<Built> {
  const out: Built = { view: blankView("mix", "Keep a mix"), chain: null, inputs: [], pulls: [], until: 0, positions: false };
  const v = out.view;
  const pair = pairOf(s.chain, s.pool);
  if (!pair) return { ...out, view: { ...v, problems: [`No pool on ${s.chain} in ${MODE_NAME}.`] } };
  const { chain, pool, frame } = pair;
  const { base, quote } = frame;
  Object.assign(v, { chainId: chain.id, chain: chain.name, pool: pool.label, poolId: pool.id });
  out.chain = chain;
  if (nativeBase(frame)) v.problems.push(`On ${MODE_NAME}, ${base.symbol} is native: Keep a mix needs two tokens Permit2 can move.`);
  const { tick } = await r.slot(chain.id, pool.id);
  const market = priceAt(frame, tick);
  const bal = await r.balances(chain);
  const b = bal?.get(base.address.toLowerCase()) ?? null;
  const q = bal?.get(quote.address.toLowerCase()) ?? null;
  const total = b != null && q != null ? human(b, base) * market + human(q, quote) : null;
  const nowPct = total ? (human(q!, quote) / total) * 100 : null;
  const every = MIX_EVERY.find((e) => e.label === s.every)!.s;
  const days = s.days ?? 30;
  v.words = `Keep ${100 - s.quotePct}% ${base.symbol} · ${s.quotePct}% ${quote.symbol}, acting when off by ${s.offByPct}%`;
  v.head = `${base.symbol} and ${quote.symbol}, rebalanced when off by ${s.offByPct}%`;
  v.lead = [{ label: "Keep", value: `${100 - s.quotePct} / ${s.quotePct}`, unit: `${base.symbol} / ${quote.symbol}`, sub: null, tone: "neutral" }];
  v.ends = `Checks at most every ${s.every}; ends ${dateIn(nowS() + days * 86_400)}`;
  if (!owner) v.problems.push("Connect a wallet: Keep a mix works on what the wallet holds.");
  else if (!total) v.problems.push(`The wallet holds no ${base.symbol} or ${quote.symbol} on ${chain.name}.`);
  else {
    const off = nowPct! - s.quotePct;
    v.lead.push({ label: "Today", value: `${Math.round(100 - nowPct!)} / ${Math.round(nowPct!)}`, unit: null, sub: Math.abs(off) > s.offByPct ? `it would ${off > 0 ? "buy" : "sell"} ≈ ${fmtAmount((Math.abs(off) / 100) * total)} ${quote.symbol} of ${base.symbol} first` : "inside the band", tone: Math.abs(off) > s.offByPct ? (off > 0 ? "up" : "down") : "neutral" });
    v.outcome.push({
      when: `Today ${Math.round(100 - nowPct!)} / ${Math.round(nowPct!)}`,
      then: Math.abs(off) > s.offByPct ? `it would ${off > 0 ? "buy" : "sell"} ≈ ${fmtAmount((Math.abs(off) / 100) * total)} ${quote.symbol} of ${base.symbol} on its first check` : "inside the band: nothing to do yet",
      tone: "neutral",
    });
  }
  if (path) v.check = checkMix(scaled(path, market), { quotePct: s.quotePct, offByPct: s.offByPct, everyMs: every * 1000, startQuotePct: nowPct ?? s.quotePct });
  if (v.problems.length || b == null || q == null) return out;
  const cap0 = base.address.toLowerCase() === pool.key.currency0.toLowerCase() ? b : q;
  const cap1 = base.address.toLowerCase() === pool.key.currency1.toLowerCase() ? b : q;
  out.until = nowS() + days * 86_400;
  out.inputs = [mixInput({ pool: pool.key, inverted: frame.inverted, quotePct: s.quotePct, driftPct: s.offByPct, interval: every, cap0, cap1, expiresAt: out.until })];
  out.pulls = [...(b > 0n ? [{ token: base, amount: b }] : []), ...(q > 0n ? [{ token: quote, amount: q }] : [])];
  return out;
}

async function protectStep(s: Extract<PlanStep, { kind: "protect" }>, path: Candle[] | null, owner: Address | null, app: string): Promise<Built> {
  const out: Built = { view: blankView("protect", "Protect"), chain: null, inputs: [], pulls: [], until: 0, positions: false };
  const v = out.view;
  const chain = chainList.find((c) => c.key === s.chain);
  if (!chain) return { ...out, view: { ...v, problems: [`No ${s.chain} in ${MODE_NAME}.`] } };
  out.chain = chain;
  let got: Drafted | null = null;
  let d: Awaited<ReturnType<typeof ruleData>>;
  try {
    d = await ruleData({ chainId: chain.id, tokenId: s.tokenId, kind: s.rule, fallsTo: s.fallsTo, risesTo: s.risesTo, payout: s.payout, bufferPct: s.bufferPct, stopAt: s.stopAt, trailPct: s.trailPct, feeMode: s.feeMode, everyHours: s.everyHours }, app, (x) => {
      got = x;
    });
  } catch (e) {
    return { ...out, view: { ...v, chainId: chain.id, chain: chain.name, problems: [e instanceof Error ? e.message : "Can't read that position."] } };
  }
  const drafted = got as Drafted | null;
  Object.assign(v, { chainId: chain.id, chain: chain.name, pool: `#${s.tokenId} · ${d.position.pair}`, poolId: null, title: d.draft.name, words: d.draft.words, head: d.draft.words, ends: "Until you delete it" });
  v.problems.push(...d.draft.problems.map((p) => p.text));
  const L = d.draft.levels;
  if (L.fallsTo) v.levels.push({ price: L.fallsTo.fires, title: "Close if it falls", tone: "down" });
  if (L.risesTo) v.levels.push({ price: L.risesTo.fires, title: "Close if it rises", tone: "down" });
  if (L.stopAt) v.levels.push({ price: L.stopAt.fires, title: "Stop", tone: "down" });
  if (d.draft.keepAt) v.levels.push({ price: d.draft.keepAt[0], title: "Re-ranges below", tone: "neutral" }, { price: d.draft.keepAt[1], title: "Re-ranges above", tone: "neutral" });
  // the levels lead the card; a fee rule has none, and its words say it all
  v.lead = v.levels.map((l) => ({ label: l.title === "Stop" ? "Stop at" : l.title.startsWith("Close") ? `${l.title} to` : l.title, value: fmtPrice(l.price), unit: drafted?.frame.quote.symbol ?? null, sub: null, tone: l.tone }));
  if (v.lead.length) v.head = d.position.pair;
  if (drafted && owner) {
    if (!drafted.live.owner || drafted.live.owner.toLowerCase() !== owner.toLowerCase()) v.problems.push(`${shortHash(owner)} doesn't own #${s.tokenId}: only its owner can add rules to it.`);
    out.positions = !drafted.live.executorApproved;
  }
  if (path && drafted?.price) {
    const p = scaled(path, drafted.price);
    if (s.rule === "keep") {
      const [lower, upper] = rangeAt(drafted.frame, drafted.live.tickLower, drafted.live.tickUpper);
      v.check = checkKeep(p, { lower, upper, bufferPct: s.bufferPct ?? 0, maxPerDay: drafted.inputs[0]?.maxPerDay ?? 24 });
    } else if (s.rule === "exit") v.check = checkOrder(p, { side: "sell", at: L.fallsTo?.fires ?? L.risesTo?.fires, dir: L.fallsTo && !L.risesTo ? "falls" : "rises", fallsTo: L.fallsTo && L.risesTo ? L.fallsTo.fires : undefined, risesTo: L.fallsTo && L.risesTo ? L.risesTo.fires : undefined });
    else if (s.rule === "trailing") v.check = checkOrder(p, { side: "sell", trailPct: s.trailPct ?? 3 });
    else v.check = { lines: [`It acts every ${s.everyHours ?? 1} h when there are fees: up to ${Math.floor((30 * 24) / (s.everyHours ?? 1))} times in 30 days.`], markers: [] };
  }
  if (v.problems.length || !drafted) return out;
  out.inputs = drafted.inputs;
  return out;
}

function copyStep(s: Extract<PlanStep, { kind: "copy" }>, app: string): Built {
  const v = blankView("copy", s.what === "swaps" ? "Copy their trades" : "Copy their liquidity");
  v.words = `Copy ${shortHash(s.leader)}'s ${s.what === "swaps" ? "trades" : "liquidity"} with ${fmtAmount(s.putIn)} USDC${s.perTrade ? `, at most ${fmtAmount(s.perTrade)} a trade` : ""}`;
  v.head = `Copy ${shortHash(s.leader)}'s ${s.what === "swaps" ? "trades" : "liquidity"}`;
  v.lead = [{ label: "Put in", value: fmtAmount(s.putIn), unit: "USDC", sub: s.perTrade ? `at most ${fmtAmount(s.perTrade)} USDC a trade` : null, tone: "neutral" }];
  v.ends = "You can pause or stop it any time";
  if (!IS_TESTNET) v.problems.push("On Mainnet every pool is native ETH/USDC, and copying can't run in a native pool yet.");
  v.link = { label: "Review in Copy", href: `${app}/portfolio/${getAddress(s.leader)}?copy=1` };
  return { view: v, chain: null, inputs: [], pulls: [], until: 0, positions: false };
}

/** The ERC-20 approvals to Permit2 a pull still needs (once per token per wallet). */
async function needsTokenApproval(chain: ChainConfig, owner: Address, pulls: { token: Token; amount: bigint; approve?: bigint }[]) {
  const c = clientFor(chain.id);
  const out: Token[] = [];
  for (const p of pulls) {
    const allowed = (await c.readContract({ address: p.token.address, abi: erc20Abi, functionName: "allowance", args: [owner, PERMIT2] }).catch(() => 0n)) as bigint;
    if (allowed < (p.approve ?? p.amount)) out.push(p.token);
  }
  return out;
}

/** What binds a plan: the saves' contents and the owner, without the clock (a re-check minutes later still matches). */
function digest(owner: Address | null, saves: SaveView[]) {
  const stable = saves.map((s) => ({ c: s.chainId, i: JSON.parse(s.inputs).map((x: Record<string, unknown>) => ({ ...x, expiresAt: 0 })), p: s.pulls, t: s.topUp, a: s.positions }));
  return createHmac("sha256", SECRET).update(json({ owner, stable })).digest("hex");
}
const sign = (body: string) => createHmac("sha256", SECRET).update(body).digest("hex");

/** A plan's token: its digest and expiry, signed. */
function tokenFor(owner: Address | null, saves: SaveView[], expiresAt: number) {
  const body = `${digest(owner, saves)}.${expiresAt}`;
  return `${body}.${sign(body)}`;
}

/** Whether a token is ours, still fresh, and names exactly these saves. */
export function sameAsToken(token: string, owner: Address | null, saves: SaveView[]): "same" | "changed" | "expired" | "bad" {
  const [d, exp, mac] = token.split(".");
  if (!d || !exp || !mac) return "bad";
  const want = Buffer.from(sign(`${d}.${exp}`), "hex");
  const got = Buffer.from(mac, "hex");
  if (want.length !== got.length || !timingSafeEqual(want, got)) return "bad";
  if (Number(exp) < nowS()) return "expired";
  return d === digest(owner, saves) ? "same" : "changed";
}

/** Check a plan: every step, the wallet when there is one, one save per chain, the 30-day check. */
export async function checkPlan(steps: PlanStep[], ownerText: string | null, app: string): Promise<PlanView> {
  const owner = ownerText && isAddress(ownerText) ? (getAddress(ownerText) as Address) : null;
  const r = reads(owner);
  const path = await candles().catch(() => null);
  const built: Built[] = [];
  for (const s of steps) {
    try {
      if (s.kind === "order") built.push(await orderStep(s, r, path));
      else if (s.kind === "recurring") built.push(await recurringStep(s, r, path));
      else if (s.kind === "mix") built.push(await mixStep(s, r, path, owner));
      else if (s.kind === "protect") built.push(await protectStep(s, path, owner, app));
      else built.push(copyStep(s, app));
    } catch (e) {
      const v = blankView(s.kind, "Step");
      v.problems.push(`Couldn't check this step: ${e instanceof Error ? e.message.split("\n")[0] : "a read failed"}. Try again in a moment.`);
      built.push({ view: v, chain: null, inputs: [], pulls: [], until: 0, positions: false });
    }
  }

  // one save per chain, in the order the steps first name it; a step's "then" index shifts by the inputs before it
  const saves: SaveView[] = [];
  const chains = [...new Map(built.filter((b) => b.chain && b.inputs.length).map((b) => [b.chain!.id, b.chain!])).values()];
  for (const chain of chains) {
    const mine = built.map((b, i) => ({ b, i })).filter(({ b }) => b.chain?.id === chain.id && b.inputs.length);
    const inputs: RuleInputArg[] = [];
    for (const { b } of mine) {
      const offset = inputs.length;
      inputs.push(...b.inputs.map((x) => ({ ...x, nextIndex: x.nextIndex ? x.nextIndex + offset : 0 })));
    }
    const pulls = mergePulls(mine.flatMap(({ b }) => b.pulls));
    const until = Math.max(...mine.map(({ b }) => b.until), 0);
    const positions = mine.some(({ b }) => b.positions);
    const budget = await r.budget(chain);
    // no wallet yet: what a new wallet's first save adds (an empty budget)
    const topUp = budget ? topUpFor(budget.balance, budget.owed) : owner ? 0n : topUpFor(0n, 0n);
    const approvals = owner ? await needsTokenApproval(chain, owner, pulls).catch(() => []) : [];
    const prompts = [
      ...(positions ? ["Allow Tsuneni on your positions (once per wallet)"] : []),
      ...approvals.map((t) => `Allow ${t.symbol} for orders (once per wallet)`),
      ...(pulls.length ? [`Sign the permission for ${pulls.map((p) => p.token.symbol).join(" and ")} (no fee)`] : []),
      `Save ${inputs.length === 1 ? "the rule" : `the ${inputs.length} rules`}${topUp > 0n ? ", adding to your gas budget" : ""} (network fee)`,
    ];
    saves.push({
      chainId: chain.id,
      chain: chain.name,
      inputs: json(inputs),
      pulls: pulls.map((p) => ({ token: p.token.address, symbol: p.token.symbol, decimals: p.token.decimals, amount: p.amount.toString(), ...(p.approve != null ? { approve: p.approve.toString() } : {}) })),
      topUp: topUp.toString(),
      until,
      positions,
      prompts,
      summary: mine.map(({ b }) => b.view.words).join("; "),
      steps: mine.map(({ i }) => i),
    });
  }

  const views = built.map((b) => b.view);
  const ok = views.every((v) => !v.problems.length) && (saves.length > 0 || views.some((v) => v.link));
  const expiresAt = nowS() + TOKEN_TTL_S;
  // the chart starts from the first step with levels (else the first whose check marks the line: a recurring buy has
  // no levels); with neither, there's nothing to draw
  const first = built.find((b) => b.view.levels.length && b.chain && b.view.poolId) ?? built.find((b) => b.chain && b.view.poolId && b.view.check?.markers.length);
  const market = first?.chain && first.view.poolId ? priceAt(pairOf(first.chain.key, first.view.poolId)!.frame, (await r.slot(first.chain.id, first.view.poolId)).tick) : null;
  // a step on another chain replays from its own pool's price, so its line names that chain ("3,203.5 today on
  // Unichain"): the chart shows the first chain's price, and two "today" figures would otherwise read as one
  for (const b of built) {
    const c = b.view.check;
    if (!c || !b.chain || !first?.chain || b.chain.id === first.chain.id) continue;
    const on = b.chain.name.replace(/ Sepolia$/, "");
    c.lines = c.lines.map((l, k) => (l.includes(" today,") ? l.replace(" today,", ` today on ${on},`) : k === 0 ? `On ${on}: ${l}` : l));
  }
  return {
    id: digest(owner, saves).slice(0, 16),
    token: tokenFor(owner, saves, expiresAt),
    expiresAt,
    owner,
    mode: MODE,
    steps: views,
    saves,
    ok,
    path: path && market ? chartPath(scaled(path, market)) : null,
    pathChainId: path && market ? (first?.chain?.id ?? null) : null,
    pathNote: path ? HYPO_NOTE : "The 30-day check couldn't read past prices just now.",
    checkedAt: Date.now(),
  };
}
