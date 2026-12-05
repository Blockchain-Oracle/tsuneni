// What the AI connector's tools answer with: one shape per card, built on the server (src/mcp/data.ts, rule.ts) in the
// app's own words and drawn by the card (src/mcp/card). Types only, so the card's bundle carries none of the server.

import type { PlanView } from "@/agent/plan";
import type { PlanStep } from "@/agent/steps";
import type { GlyphKind } from "@/lib/rules";
import type { ChainKey } from "@/modes/types";

export type Mode = "testnet" | "mainnet";
export type Tone = "signal" | "wait" | "down" | "muted";

/** The mode this answer came from, and how to reach the other one. */
export type Frame = {
  mode: Mode;
  /** "Testnet" or "Mainnet beta" */
  modeName: string;
  /** the app this connector belongs to */
  app: string;
  docs: string;
  other: { mode: Mode; name: string; live: boolean; app: string | null };
  /** this mode's chains, for a wallet in the card that has to add or switch to one */
  chains: { id: number; name: string; rpc: string; explorer: string }[];
};

/** One transaction of the loop: the swap on its chain, the reaction on Reactive, or the callback. */
export type Hash = { label: string; chain: string; logo: string; hash: string; url: string };

export type RuleV = {
  key: string;
  ruleId: string;
  /** the app's mark for the rule's kind */
  glyph: GlyphKind;
  name: string;
  /** the rule in plain words, as the app says it */
  words: string;
  state: string;
  tone: Tone;
  /** the nearest trigger and how far the price must move, e.g. "2,900 USDC · −4.2%" */
  next: string | null;
  /** the app's one-line form for lists: "Keep 3,190.7 · +0.4%", "Exit 2,900 · −4.2%" */
  short: string;
  /** why it stopped, when it needs its owner */
  needsYou: string | null;
};

export type PositionV = {
  chainId: number;
  chainKey: ChainKey;
  chainName: string;
  chainLogo: string;
  tokenId: string;
  /** the v4 pool (for its price history) */
  poolId: string;
  /** how a pool tick reads as this position's price (lib/price.ts priceAt): token decimals and whether it's inverted */
  frame: { inverted: boolean; dec0: number; dec1: number } | null;
  owner: string | null;
  pair: string;
  baseSymbol: string;
  quoteSymbol: string;
  baseLogo: string | null;
  quoteLogo: string | null;
  feeTier: string;
  price: number | null;
  low: number | null;
  high: number | null;
  inRange: boolean;
  /** in the quote token */
  value: number | null;
  fees: number | null;
  /** across the position's lineage (re-ranges and moves), from indexed deposits and withdrawals, in the quote token:
   *  value now + fees now + withdrawn − deposited; % of what went in; since the first deposit */
  pnl: { amount: number; pct: number | null; deposited: number; since: number } | null;
  rules: RuleV[];
  /** rules that act on it now */
  watching: number;
  /** where those rules fire, on this position's own price (the app's watch line notches) */
  notches: { price: number; kind: GlyphKind }[];
  /** Follow the price's own levels (the range edges past its buffer): drawn on the position's own line, not in lists */
  keepNotches: { price: number; kind: GlyphKind }[];
  /** out of range with no rule watching: what needs the person first */
  needsYou: boolean;
  url: string;
  /** true when Tsuneni may act on it (approve-for-all to this chain's Executor) */
  approved: boolean;
  closed: boolean;
};

export type ActionV = {
  id: string;
  chainId: number;
  /** the rule that acted (its RuleV key), when the index knows it */
  ruleKey: string | null;
  /** its mark, as on the app's Activity row (null when the rule isn't known) */
  glyph: GlyphKind | null;
  at: number;
  outcome: "done" | "skipped" | "failed" | "unknown";
  title: string;
  /** the rule's name and what it did, e.g. "Follow the price · #34617 → #34620" */
  detail: string;
  latencyMs: number | null;
  /** the timing's precision ("ms" on Base Sepolia, "s" on Unichain Sepolia's whole-second blocks) */
  precision: string | null;
  /** the three transactions, each only when it is indexed */
  swap: Hash | null;
  reaction: Hash | null;
  callback: Hash;
  proofUrl: string;
};

export type PositionsData = {
  view: "positions";
  frame: Frame;
  address: string;
  /** the answer is about Tsuneni's own demo wallet, not the person's */
  demo: boolean;
  positions: PositionV[];
  /** positions left out (the list shows the first few) */
  more: number;
  /** what couldn't be read, said plainly (the list may be short) */
  partial: string | null;
  /** position NFTs the wallet holds that weren't read (past the read cap), so the counts may be short */
  unread: number;
  /** across every open position read: what needs the person, at a glance */
  summary: {
    open: number;
    outOfRange: number;
    unwatched: number;
    watching: number;
    value: number;
    quote: string;
    /** the sum over the positions with a deposit on record (`pnlCount` of `open`), as the app's strip */
    pnl: number | null;
    pnlCount: number;
    /** contracts where the wallet owes gas and a rule still runs there (it holds back the next action) */
    owing: number;
  };
  accountUrl: string;
  tryUrl: string;
  demoUrl: string;
};

export type PositionData = {
  view: "position";
  frame: Frame;
  position: PositionV;
  actions: ActionV[];
  addRuleUrl: string;
  /** a re-ranged id: the position it was opened as */
  from: string | null;
  partial: string | null;
};

export type LoopRowV = {
  id: number;
  status: "sending" | "sent" | "done" | "failed" | "slow";
  at: number;
  latencyMs: number | null;
  outcome: number | null;
  swap: Hash | null;
  reaction: Hash | null;
  callback: Hash | null;
  error: string | null;
};

export type LoopData = {
  view: "loop";
  frame: Frame;
  state: "ready" | "busy" | "cooldown" | "capped" | "low-fuel" | "off";
  nextAt: number | null;
  usedToday: number;
  cap: number;
  last: LoopRowV | null;
  /** the app's loop endpoint: the card presses and follows it from the person's own browser */
  api: string;
  /** the demo position the loop re-ranges, and its page */
  positionUrl: string;
  /** measured swap → callback on Base Sepolia, over every indexed loop */
  median: { ms: number; p90: number; samples: number } | null;
  /** the chain the loop runs on (its explorer and logo, for the transactions a press adds) */
  chain: { id: number; name: string; explorer: string; logo: string; reactiveExplorer: string; reactiveLogo: string };
  /** the demo position the loop re-ranges now, with its Follow the price notches */
  position: PositionV | null;
  /** the latest press's proof in the app */
  proofUrl: string | null;
  limits: { cooldownS: number; perIpPerDay: number };
};

/** One unsigned transaction for the owner's wallet, in order. */
export type Step = {
  title: string;
  why: string;
  tx: { chainId: number; from: string; to: string; data: string; value: string; gas: string };
};

export type RuleKind = "keep" | "exit" | "trailing" | "fees";

export type RuleDraftV = {
  kind: RuleKind;
  glyph: GlyphKind;
  /** the settings as the app's form holds them (strings, like the form) */
  settings: Record<string, string | number | boolean>;
  name: string;
  /** what it will do, in the app's words */
  words: string;
  /** what's wrong with it, in the form's words, by the field it's about; empty when it can be saved */
  problems: { field: string; text: string }[];
  /** each typed price as the pool will see it: the level it fires at (snapped to the pool's spacing) and how far
   *  from the price now, the way Add rule says it under each field */
  levels: Partial<Record<"fallsTo" | "risesTo" | "stopAt", { fires: number; pct: number }>>;
  /** Follow the price: the two prices it re-ranges past (the range's edges past the buffer) */
  keepAt: [number, number] | null;
};

export type RuleData = {
  view: "rule";
  frame: Frame;
  position: PositionV;
  draft: RuleDraftV;
  /** Add rule in the app, filled in with this draft */
  openUrl: string;
  /** the unsigned steps for `owner`, when asked and the draft is sound */
  owner: string | null;
  steps: Step[] | null;
  /** the budget top-up the save carries, in ETH */
  topUpEth: string | null;
  /** why there are no steps (not the owner, a problem in the draft, a read that failed) */
  blocked: string | null;
};

export type WhyData = {
  view: "why";
  frame: Frame;
  median: { ms: number; p90: number; samples: number } | null;
  bot: { pollMs: number; medianMs: number; p90Ms: number; samples: number } | null;
  replay: { days: number; rows: { label: string; p90Bp: number; p99Bp: number }[] } | null;
  url: string;
};

/** A plan drafted by tsuneni_plan, checked as Ask Tsuneni checks one (src/agent/plan.ts): each step in numbers, the
 *  30-day replay, what the wallet will ask; and a link that opens it in the app's Ask panel, checked again for the
 *  visitor's own wallet, with Approve. */
export type PlanData = {
  view: "plan";
  frame: Frame;
  /** the steps as asked, to check them again */
  steps: PlanStep[];
  plan: PlanView;
  /** checked for the demo wallet (the card says so instead of its address) */
  demo: boolean;
  /** each save's network fee in wei (as plan.saves), estimated on the server; null when it couldn't be */
  fees: (string | null)[];
  /** opens it in Tsuneni's Ask panel, beside the first step's ticket */
  openUrl: string;
};

export type CardData = PositionsData | PositionData | LoopData | RuleData | WhyData | PlanData;

/** A rule with where it lives (its position, or none for a token order / rebalance). */
export type RuleRowV = RuleV & { chainId: number; chainKey: ChainKey; chainName: string; tokenId: string | null; positionUrl: string | null; pair: string | null };

export type RulesData = {
  view: "rules";
  frame: Frame;
  address: string;
  /** needs you first, then watching, then the rest that still act */
  rules: RuleRowV[];
  accountUrl: string;
};

export type ActivityData = {
  view: "activity";
  frame: Frame;
  address: string;
  actions: ActionV[];
  /** every action's count per chain (the list holds the latest 40) */
  total: number;
  median: number | null;
  accountUrl: string;
};

/** A copy in words, with its three transactions (the leader's, the Copier's reaction, the copy). */
export type CopyV = {
  title: string;
  /** "0xdAD4…b178 swapped 0.5 USDC for 0.000116 WETH" */
  leaderDid: string;
  /** a swap copy's amounts, "0.25 USDC → 0.0000582 WETH" */
  moved: string | null;
  state: "sent" | "held" | "done" | "skipped" | "failed";
  why: string | null;
  chainName: string;
  latencyMs: number | null;
  at: number | null;
  links: { leader: string | null; reactive: string | null; copy: string | null };
  proofUrl: string;
};

export type CopyingV = {
  leader: string;
  leaderUrl: string;
  /** "Swaps in 0.30% · Base Sepolia" */
  what: string;
  state: string;
  copiesToday: number;
  done: number;
  skipped: number;
};

export type CopyingData = {
  view: "copying";
  frame: Frame;
  address: string;
  copying: CopyingV[];
  copies: CopyV[];
  /** distinct wallets copying this one now */
  copiedBy: number;
  accountUrl: string;
};

export type LeaderData = {
  view: "leader";
  frame: Frame;
  address: string;
  /** Tsuneni's demo trader on Testnet ("Make it trade") */
  demo: boolean;
  copiers: { positions: number; swaps: number };
  /** the Copier watches this wallet on these chains */
  watchedOn: string[];
  events: { kind: string; chainName: string; tx: string; txUrl: string; at: number | null; copies: Partial<Record<CopyV["state"], number>> }[];
  /** opens Copy for this wallet inside Tsuneni, to review and sign there */
  copyUrl: string;
};

/** One wallet on the board, in words ready to say. */
export type LeaderRowV = {
  rank: number;
  wallet: string;
  /** Tsuneni's own wallets on Testnet ("Demo trader") */
  label: string | null;
  /** LPs: PnL to date; traders: the window's PnL at today's price (USDC) */
  score: number;
  /** the score as every surface shows it ("+0.0591", "0.0000", "+0.70"): under a cent anywhere on the board, every row
   *  keeps four decimals; rows whose figure reads the same share a rank (1, 2, 2, 4) */
  figure: string;
  /** "+12.40 USDC PnL to date · 230.00 USDC open in 3 positions · 2 rules watching" */
  words: string;
  /** the same in a few words, for a row: "3 open positions · 2 rules watching" / "44 trades · 2.44 USDC traded" */
  short: string;
  copiers: number;
  accountUrl: string;
  copyUrl: string;
};

export type LeadersData = {
  view: "leaders";
  frame: Frame;
  kind: "lp" | "trader";
  /** traders only; LPs rank by profit to date */
  window: "24h" | "7d" | "30d" | "all" | null;
  chainName: string | null;
  /** how the board scores, in one sentence */
  scoring: string;
  total: number;
  rows: LeaderRowV[];
  /** the asked-for wallet's own row, when it is on the board */
  me: LeaderRowV | null;
};
