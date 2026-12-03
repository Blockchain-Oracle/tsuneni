// The Testnet indexer's JSON routes (apps/indexer/src/api/index.ts). Read-only history, proof and latency; never in
// the loop. Bigints arrive as strings.
import { testnet } from "@/modes/testnet";

export type RuleRow = {
  id: string;
  chainId: number;
  executor: string;
  build: number;
  ruleId: string;
  owner: string;
  version: number;
  status: number;
  trigger: number;
  action: number;
  payout: number | null;
  options: number | null;
  slippageBps: number | null;
  maxPerDay: number | null;
  interval: number | null;
  lastAt: string | null;
  expiresAt: string | null;
  lower: number | null;
  upper: number | null;
  below: number | null;
  above: number | null;
  trail: number | null;
  buffer: number | null;
  maxDrift: number | null;
  tokenId: string | null;
  triggerChainId: number | null;
  triggerPool: string | null;
  actionPool: string | null;
  next: string | null;
  tokenIn: string | null;
  amount: string | null;
  /** an order's spend cap in its token's units, and what it has spent */
  limit?: string | null;
  spent?: string | null;
  destChainId: number | null;
  targetPool: string | null;
  targetBps: number | null;
  driftBps: number | null;
  seq: string | null;
  mirroredVersion: number | null;
  /** seconds a crossing must hold before it acts (0 = at once) */
  wait?: number | null;
  /** wei per gas: above it, the action skips (0 = no ceiling) */
  maxGasPrice?: string | null;
  /** collect and compound: the least the fees must be worth, in currency1 (0 = any) */
  minFees?: string | null;
  /** the Watcher dropped it after its expiry */
  expired?: boolean | null;
  /** the Watcher couldn't list it: its pool was at the rule cap */
  poolFull?: boolean | null;
  /** failed attempts in a row as the Watcher counts them; it stops calling at MAX_ATTEMPTS */
  attempts?: number | null;
  /** why the Executor stopped it (Reasons) */
  stopReason?: number | null;
  savedTx: string;
  updatedAt: string;
};

export type ProofRow = {
  id: string;
  chainId: number;
  executor: string;
  requestId: string;
  ruleId: string | null;
  watcher: string | null;
  reactiveTx: string | null;
  reactiveBlock: string | null;
  originKind: string | null;
  originChainId: number | null;
  originTx: string | null;
  originBlock: string | null;
  originTimeMs: string | null;
  callbackTx: string | null;
  callbackBlock: string | null;
  callbackTimeMs: string | null;
  latencyMs: string | null;
  requestTick: number | null;
  triggerTick: number | null;
  actionTick: number | null;
  precision: string | null;
  status: number | null;
  reason: number | null;
};

export type ActionRow = {
  id: string;
  chainId: number;
  executor: string;
  build: number;
  ruleId: string | null;
  ruleKey: string | null;
  owner: string | null;
  requestId: string | null;
  proofKey: string | null;
  kind: "reactive" | "owner-run" | "baseline" | "arrival" | null;
  status: number | null;
  reason: number | null;
  tokenId: string | null;
  fromTokenId: string | null;
  newTokenId: string | null;
  returned0: string | null;
  returned1: string | null;
  zeroForOne: boolean | null;
  swappedIn: string | null;
  swappedOut: string | null;
  charged: string | null;
  fromFloat: string | null;
  callbackTx: string;
  callbackBlock: string;
  callbackTimeMs: string | null;
  gasUsed: string | null;
  proof: ProofRow | null;
};

export type PositionRow = {
  id: string;
  chainId: number;
  tokenId: string;
  owner: string | null;
  pool: string | null;
  lower: number | null;
  upper: number | null;
  state: "open" | "replaced" | "closed";
  replacedBy: string | null;
  updatedAt: string;
};

export type MirrorRow = { id: string; watcher: string; version: number; status: number; tokenId: string | null; tx: string; block: string };
export type BudgetRow = { id: string; chainId: number; executor: string; user: string; balance: string; owed: string; updatedAt: string };
export type MoveRow = {
  id: string;
  owner: string | null;
  fromChainId: number | null;
  toChainId: number | null;
  state: string;
  amount: string | null;
  token: string | null;
  /** the Across deposit id on the first chain */
  depositId?: string | null;
  sentTx: string | null;
  sentTimeMs: string | null;
  arrivedTx: string | null;
  arrivedTimeMs: string | null;
  arrivedAmount: string | null;
  arrivedReason: number | null;
  opened: boolean | null;
  newTokenId: string | null;
};
export type CashFlowRow = { id: string; chainId: number; tokenId: string; poolId: string; liquidityDelta: string; amount0: string; amount1: string; tick: number; tx: string; block: string; time: string };

/** What an owner did that isn't an action: a rule change or a budget move (indexer `ledger`). */
export type LedgerRow = {
  id: string;
  chainId: number;
  executor: string;
  owner: string;
  kind: "created" | "edited" | "paused" | "resumed" | "renewed" | "started" | "deleted" | "topped-up" | "funded" | "withdrew";
  ruleId: string | null;
  ruleKey: string | null;
  version: number | null;
  amount: string | null;
  balance: string | null;
  tx: string;
  block: string;
  time: string;
};

export type AccountData = {
  address: string;
  rules: RuleRow[];
  mirrors: MirrorRow[];
  positions: PositionRow[];
  actions: ActionRow[];
  budgets: BudgetRow[];
  moves: MoveRow[];
  /** every action's count and cost per chain (the actions above are only the latest 40) */
  totals?: { chainId: number; count: number; charged: string }[];
  /** crossings the Watcher is holding before acting (a rule's wait) */
  waits?: { id: string; chainId: number; ruleId: string; tick: number; dueAt: string | null }[];
  /** rule changes and budget moves, newest first */
  ledger?: LedgerRow[];
};

export type PositionData = {
  chainId: number;
  tokenId: string;
  position: PositionRow | null;
  lineage: PositionRow[];
  rules: RuleRow[];
  mirrors: MirrorRow[];
  actions: ActionRow[];
  cashFlows: CashFlowRow[];
  waits?: { id: string; chainId: number; ruleId: string; tick: number; dueAt: string | null }[];
};

export type ActionData = { action: ActionRow; rule: RuleRow | null; before: PositionRow | null; after: PositionRow | null; move: MoveRow | null };
export type PricePoint = { time: string; tick: number; block: string };

export class IndexerError extends Error {}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${testnet.indexer}${path}`, { cache: "no-store" });
  if (res.status === 404) throw new IndexerError("not indexed");
  if (!res.ok) throw new IndexerError(`indexer ${res.status}`);
  return res.json() as Promise<T>;
}

export type LatencyPath = {
  pair: string;
  samples: number;
  medianMs: number;
  p90Ms: number;
  minMs: number;
  maxMs: number;
  precision: string;
  /** loops per half second, 0–5 s, the last bucket 5 s and slower (absent on an indexer from before it) */
  buckets?: number[];
};
export type BotRun = { samples: number; missingOrSkipped: number; medianMs: number; p90Ms: number; minMs: number; maxMs: number; medianGas?: number };
export type LatencyData = {
  indexed: LatencyPath[];
  pairedWithBot: { measuredAt: string; method: string; botPollMs: number; reactive: BotRun; bot: BotRun } | null;
};

/** One pool's volume and fees over a window (raw token units, one side per swap: the input). */
export type PoolWindow = { swaps: number; in0: string; in1: string; fee0: string; fee1: string };
export type PoolWindowKey = "1d" | "1w" | "1m";
/** A pool as the indexer sees it: price, active liquidity, what its ranges hold now, activity by window. */
export type PoolStats = {
  chainId: number;
  poolId: string;
  tick: number;
  sqrtPriceX96: string;
  liquidity: string;
  updatedAt: string;
  tvl0: string;
  tvl1: string;
  windows: Record<PoolWindowKey, PoolWindow>;
  historySince: string | null;
  rulesWatching?: number;
};
export type PoolsData = { now: number; pools: PoolStats[] };
export type PoolData = {
  now: number;
  pool: PoolStats;
  ranges: { lower: number; upper: number; liquidity: string }[];
  swaps: { time: string; tx: string; tick: number; amount0: string | null; amount1: string | null }[];
  positions: { tokenId: string; owner: string | null; lower: number | null; upper: number | null }[];
  rules: RuleRow[];
};

export const indexer = {
  pools: () => get<PoolsData>(`/pools`),
  pool: (chainId: number, poolId: string) => get<PoolData>(`/pool/${chainId}/${poolId}`),
  account: (address: string) => get<AccountData>(`/account/${address}`),
  /** older actions, before a cursor "ms:id" (the last row's callback time and id; Activity's Show older) */
  actionsBefore: (address: string, cursor: string) => get<ActionRow[]>(`/account/${address}/actions?before=${encodeURIComponent(cursor)}`),
  position: (chainId: number, tokenId: string) => get<PositionData>(`/position/${chainId}/${tokenId}`),
  action: (id: string) => get<ActionData>(`/action/${id}`),
  prices: (chainId: number, poolId: string, since = 0) => get<PricePoint[]>(`/pool/${chainId}/${poolId}/prices?since=${since}`),
  flows: (chainId: number, ids: string[]) => get<Record<string, CashFlowRow[]>>(`/flows/${chainId}?ids=${ids.join(",")}`),
  watcher: () => get<{ watcher: string; state: "active" | "in-debt" | "paused" | "unknown"; balance?: string; debt?: string; lastMirrorBlock?: string | null }>(`/watcher`),
  status: () => get<Record<string, { id: number; block: { number: number; timestamp: number } }>>(`/status`),
  latency: () => get<LatencyData>(`/latency`),
  /** the latest reactions anyone's rules got, with proof and rule */
  recent: () => get<(ActionRow & { rule: RuleRow | null })[]>(`/recent`),
};
