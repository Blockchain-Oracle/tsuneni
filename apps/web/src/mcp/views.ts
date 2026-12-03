// What the AI connector's tools answer with: one shape per card, built on the server (src/mcp/data.ts, rule.ts) in the
// app's own words and drawn by the card (src/mcp/card). Types only, so the card's bundle carries none of the server.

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
  name: string;
  /** the rule in plain words, as the app says it */
  words: string;
  state: string;
  tone: Tone;
  /** the nearest trigger and how far the price must move, e.g. "2,900 USDC · −4.2%" */
  next: string | null;
  /** why it stopped, when it needs its owner */
  needsYou: string | null;
};

export type PositionV = {
  chainId: number;
  chainKey: "base" | "unichain";
  chainName: string;
  chainLogo: string;
  tokenId: string;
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
  rules: RuleV[];
  /** rules that act on it now */
  watching: number;
  url: string;
  /** true when Tsuneni may act on it (approve-for-all to this chain's Executor) */
  approved: boolean;
  closed: boolean;
};

export type ActionV = {
  id: string;
  chainId: number;
  at: number;
  outcome: "done" | "skipped" | "failed" | "unknown";
  title: string;
  /** the rule's name and what it did, e.g. "Keep in range · #34617 → #34620" */
  detail: string;
  latencyMs: number | null;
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
  accountUrl: string;
  tryUrl: string;
};

export type PositionData = {
  view: "position";
  frame: Frame;
  position: PositionV;
  actions: ActionV[];
  addRuleUrl: string;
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
  /** the settings as the app's form holds them (strings, like the form) */
  settings: Record<string, string | number | boolean>;
  name: string;
  /** what it will do, in the app's words */
  words: string;
  /** what's wrong with it, in the form's words; empty when it can be saved */
  problems: string[];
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

export type CardData = PositionsData | PositionData | LoopData | RuleData | WhyData;
