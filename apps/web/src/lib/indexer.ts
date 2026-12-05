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
  /** generation 5: an exit rung's share of the position's liquidity in bps (0 = all of it) */
  shareBps?: number | null;
  /** generation 5: a fees Move's edge over the current pool, in bps */
  feeEdgeBps?: number | null;
  /** generation 5: the second pool that must agree (0x00… = none) and how close, in ticks */
  checkPool?: string | null;
  agreeTicks?: number | null;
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
  kind:
    | "created" | "edited" | "paused" | "resumed" | "renewed" | "started" | "deleted" | "topped-up" | "funded" | "withdrew"
    // generation 5: a copy armed its protection rule; a follow's own changes
    | "copy-armed" | "followed" | "follow-edited" | "follow-paused" | "follow-resumed" | "unfollowed";
  ruleId: string | null;
  ruleKey: string | null;
  /** follow rows: the follow's id (chainId-copyExecutor-followId) */
  followKey?: string | null;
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
  /** position NFTs it holds in our pools (the index follows their Transfers): the list when an explorer won't answer */
  held?: { chainId: number; tokenId: string; poolId?: string | null }[];
  /** every action's count and cost per chain (the actions above are only the latest 40) */
  totals?: { chainId: number; count: number; charged: string }[];
  /** crossings the Watcher is holding before acting (a rule's wait) */
  waits?: { id: string; chainId: number; ruleId: string; tick: number; dueAt: string | null }[];
  /** rule changes and budget moves, newest first */
  ledger?: LedgerRow[];
  /** generation 5: the wallets this address follows, the Copier's state for each, its latest copies */
  follows?: FollowRow[];
  leaders?: LeaderRow[];
  copies?: CopyRow[];
  /** who follows this address, by kind and state */
  followers?: { action: number; status: number; count: number }[];
  copyTotals?: { chainId: number; count: number; charged: string }[];
  /** distinct wallets following this one now */
  followedBy?: number;
  /** each follow's copies by outcome: in all, and since 00:00 UTC */
  copyCounts?: { followKey: string; state: CopyRow["state"]; count: number; today: number }[];
};

/** A follow (generation 5's CopyExecutor): copy a wallet's positions (action 8) or swaps (action 9). */
export type FollowRow = {
  id: string;
  chainId: number;
  copyExecutor: string;
  followId: string;
  owner: string;
  leader: string;
  version: number;
  action: 8 | 9;
  /** 1 active · 2 paused · 5 ended */
  status: number;
  /** swaps: 0 both · 1 buys only · 2 sells only */
  side: number | null;
  payout: number | null;
  slippageBps: number | null;
  /** swaps: the share of the leader's size; positions: at most this share of the leader's liquidity (0 = 100 %) */
  shareBps: number | null;
  maxPerDay: number | null;
  interval: number | null;
  expiresAt: string | null;
  maxDrift: number | null;
  sourceChainId: number | null;
  pool: string | null;
  cap0: string | null;
  cap1: string | null;
  dayCap0: string | null;
  dayCap1: string | null;
  /** 0 none · 1 Follow the price · 2 an exit */
  protect: number | null;
  belowTicks: number | null;
  aboveTicks: number | null;
  /** positions: a copy worth less than this (in currency0) is skipped */
  minValue0: string | null;
  seq: string | null;
  savedTx: string;
  createdAt: string;
  updatedAt: string;
  mirroredVersion: number | null;
  /** on its leader's list on the Copier (false while its budget is short, or the leader is full) */
  listed: boolean | null;
};

/** The Copier's state for a followed wallet on one chain. */
export type LeaderRow = { id: string; chainId: number; address: string; positions: boolean | null; swaps: boolean | null; cappedDay: number | null; updatedAt: string };

/** One copy of a leader's event for one follow: its three legs and outcome. */
export type CopyRow = {
  id: string;
  chainId: number;
  copyExecutor: string;
  followId: string;
  followKey: string;
  eventKey: string;
  owner: string | null;
  leader: string | null;
  action: number | null;
  closing: boolean | null;
  state: "sent" | "held" | "done" | "skipped" | "failed";
  status: number | null;
  reason: number | null;
  tokenId: string | null;
  leaderTokenId: string | null;
  spent: string | null;
  got: string | null;
  /** swaps: the token the copy sold and the one it bought, and what the leader sold and bought */
  tokenIn?: string | null;
  tokenOut?: string | null;
  leaderIn?: string | null;
  leaderOut?: string | null;
  charged: string | null;
  fromFloat: string | null;
  reactiveTx: string | null;
  reactiveBlock: string | null;
  originChainId: number | null;
  originTx: string | null;
  originBlock: string | null;
  originTimeMs: string | null;
  callbackTx: string | null;
  callbackBlock: string | null;
  callbackTimeMs: string | null;
  gasUsed: string | null;
  latencyMs: string | null;
  precision: string | null;
  queued: boolean | null;
};

export type LeaderEventRow = {
  id: string;
  chainId: number;
  leader: string | null;
  kind: "position" | "close" | "swap";
  /** a swap's side, said for WETH */
  side?: "buy" | "sell" | null;
  tx: string;
  block: string;
  timeMs: string | null;
  reactiveTx: string;
  left: string | null;
  dropped: boolean | null;
};
export type CopyData = {
  copy: CopyRow & { links: { origin: string | null; reactive: string | null; callback: string | null } };
  follow: FollowRow | null;
  leaderEvent: LeaderEventRow | null;
  armed: LedgerRow[];
};
export type LeaderData = {
  address: string;
  watched: LeaderRow[];
  followers: { chainId: number | null; action: number; status: number; listed: boolean | null; count: number }[];
  /** each event's copies by state, and the ones that didn't land by reason code ("-1" for none) */
  events: (LeaderEventRow & { copies: Partial<Record<CopyRow["state"], number>>; skips?: Record<string, number> })[];
  /** its trades in all and since 00:00 UTC, copies landed, and the median trade-to-copy time over `sample` copies */
  /** trades = every move (swaps and positions); swaps alone are what the Leaders board counts as trades */
  stats?: { trades: number; tradesToday: number; swaps?: number; swaps24h?: number; copies: number; medianCopyMs: number | null; sample: number };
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
  windows: Record<PoolWindowKey, PoolWindow> & { prev1d?: PoolWindow };
  historySince: string | null;
  /** what it held and its price a day ago; null when the index doesn't reach back that far */
  dayAgo?: { tick: number; tvl0: string; tvl1: string } | null;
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

/** One swap, deposit or withdrawal in our pools. Amounts are what went into the pool (+) or came out (−), raw; `rule`
 *  is set when a rule's callback did it (its owner is then the wallet). */
export type TxRow = {
  id: string;
  type: "swap" | "add" | "remove";
  chainId: number;
  poolId: string;
  time: string;
  block: string;
  tx: string;
  wallet: string | null;
  amount0: string;
  amount1: string;
  tokenId: string | null;
  /** the pool's tick right after it: value the row there */
  tick: number;
  rule: { actionId: string; ruleKey: string | null; kind: string | null } | null;
};
/** A pool's history bucket: a price candle in ticks, swaps, volume in and LP fees per side, and what it held at the end
 *  (raw). `t` is the bucket's start in unix s. */
export type PoolBucket = { t: number; o: number; h: number; l: number; c: number; n: number; in0: string; in1: string; fee0: string; fee1: string; tvl0: string; tvl1: string };

export type LeaderKind = "lp" | "trader";
export type LeaderWindow = "24h" | "7d" | "30d" | "all";
/** An LP on the board: profit to date = today's value of open positions + uncollected fees + withdrawn − deposited
 *  (USDC; each flow valued at its own block's price). `since` is the first deposit (unix s). */
export type LpLeader = {
  rank: number; wallet: string; label: string | null; pnl: number; value: number; fees: number; deposited: number; withdrawn: number;
  open: number; positions: number; unpriced: number; since: number | null; rules: number; followers: number;
};
/** A trader on the board: the window's trades marked at today's price (USDC in − out + ETH net × ETH now). `last` in unix s. */
export type TraderLeader = {
  rank: number; wallet: string; label: string | null; result: number; volume: number; trades: number; buys: number; sells: number;
  copied: number; orders: number; last: number; followers: number; copiesLanded: number;
};
/** One wallet's figure over time (USDC): an LP's PnL to date, or a trader's window at each moment's price. `change` is
 *  the last point minus the first (the window's move). `t` in unix s. */
/** One of a wallet's trades: its own side (+ received, − paid) in USDC and ETH, at the price the swap left. */
export type WalletTrade = { chainId: number; poolId: string; time: number; tx: string; side: "buy" | "sell"; usdc: number; eth: number; price: number; via: "wallet" | "copy" | "order" };
export type WalletPnl = { kind: LeaderKind; window: LeaderWindow; points: { t: number; v: number }[]; change: number | null };
export type LeadersData<R> = { now: number; kind: LeaderKind; window: LeaderWindow; chain: number | null; total: number; leftOut: number; rows: R[]; me: R | null };

/** One Reactive action on Explore's Activity: the action, its proof, its rule, and the three transactions' links. */
export type ActivityRow = ActionRow & { rule: RuleRow | null; links: { origin: string | null; reactive: string | null; callback: string } };
export type ActivityStats = {
  walletsWithRules: number;
  rulesWatching: number;
  /** in the last 24 h */
  actionsToday: number;
  actionsTotal: number;
  loops: number;
  medianMs: number | null;
  p90Ms: number | null;
  bot: { measuredAt: string; method: string; botPollMs: number; reactive: BotRun; bot: BotRun } | null;
};
export type ActivityPage = { rows: ActivityRow[]; next: string | null; stats?: ActivityStats };

export const indexer = {
  /** the board: LPs by profit to date, or traders by a window's result at today's price; `me` adds that wallet's row */
  leaders: <K extends LeaderKind>(kind: K, o: { window?: LeaderWindow; chain?: number; me?: string } = {}) =>
    get<LeadersData<K extends "lp" ? LpLeader : TraderLeader>>(
      `/leaders?kind=${kind}&window=${o.window ?? "7d"}${o.chain ? `&chain=${o.chain}` : ""}${o.me ? `&me=${o.me.toLowerCase()}` : ""}`,
    ),
  walletPnl: (address: string, kind: LeaderKind, window: LeaderWindow) => get<WalletPnl>(`/wallet/${address.toLowerCase()}/pnl?kind=${kind}&window=${window}`),
  /** a wallet's latest trades in our pools, newest first (its page's Trades tab) */
  walletTrades: (address: string) => get<{ trades: WalletTrade[] }>(`/wallet/${address.toLowerCase()}/trades`),
  pools: () => get<PoolsData>(`/pools`),
  /** every swap, deposit and withdrawal in our pools, newest first; `before` (unix s) pages back */
  transactions: (o: { chainId?: number; poolId?: string; before?: string; limit?: number } = {}) =>
    get<TxRow[]>(
      `/transactions?limit=${o.limit ?? 50}${o.chainId ? `&chainId=${o.chainId}` : ""}${o.poolId ? `&poolId=${o.poolId.toLowerCase()}` : ""}${o.before ? `&before=${o.before}` : ""}`,
    ),
  /** a pool's history from `since` (unix s) in `bucket`-second steps, at most 400 */
  poolSeries: (chainId: number, poolId: string, since: number, bucket: number) =>
    get<{ now: number; buckets: PoolBucket[] }>(`/pool/${chainId}/${poolId.toLowerCase()}/series?since=${since}&bucket=${bucket}`),
  pool: (chainId: number, poolId: string) => get<PoolData>(`/pool/${chainId}/${poolId}`),
  account: (address: string) => get<AccountData>(`/account/${address}`),
  /** older actions, before a cursor "ms:id" (the last row's callback time and id; Activity's Show older) */
  actionsBefore: (address: string, cursor: string) => get<ActionRow[]>(`/account/${address}/actions?before=${encodeURIComponent(cursor)}`),
  position: (chainId: number, tokenId: string) => get<PositionData>(`/position/${chainId}/${tokenId}`),
  action: (id: string) => get<ActionData>(`/action/${id}`),
  prices: (chainId: number, poolId: string, since = 0) => get<PricePoint[]>(`/pool/${chainId}/${poolId}/prices?since=${since}`),
  flows: (chainId: number, ids: string[]) => get<Record<string, CashFlowRow[]>>(`/flows/${chainId}?ids=${ids.join(",")}`),
  watcher: () =>
    get<{
      watcher: string; state: "active" | "in-debt" | "paused" | "unknown"; balance?: string; debt?: string; lastMirrorBlock?: string | null;
      /** generation 5: copy trading's own reactive contract (its fuel apart from the Watcher's) */
      copier?: { address: string; balance: string; debt: string; fuelFloor: string; state: "active" | "in-debt" | "paused" | "fuel-low" } | null;
    }>(`/watcher`),
  /** older copies, before a cursor "ms:id" (Following's history) */
  copiesBefore: (address: string, cursor: string) => get<CopyRow[]>(`/account/${address}/copies?before=${encodeURIComponent(cursor)}`),
  copy: (id: string) => get<CopyData>(`/copy/${id}`),
  leader: (address: string) => get<LeaderData>(`/leader/${address}`),
  status: () => get<Record<string, { id: number; block: { number: number; timestamp: number } }>>(`/status`),
  latency: () => get<LatencyData>(`/latency`),
  /** the latest reactions anyone's rules got, with proof and rule */
  recent: () => get<(ActionRow & { rule: RuleRow | null })[]>(`/recent`),
  /** every Reactive action, newest first, paged by a "ms:id" cursor; the first page carries the figures over it */
  activity: (o: { before?: string | null; chainId?: number; limit?: number } = {}) =>
    get<ActivityPage>(`/activity?limit=${o.limit ?? 30}${o.chainId ? `&chain=${o.chainId}` : ""}${o.before ? `&before=${encodeURIComponent(o.before)}` : ""}`),
};
