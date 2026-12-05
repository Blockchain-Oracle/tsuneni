// The AI connector's reads: positions, one position with its proof, the live loop and the latency evidence, each as a
// card's data (src/mcp/views.ts). The same sources and words as the app: the index for rules and actions, the chain
// for live price and amounts (lib/chain), lib/rules and lib/actions for every sentence. Read-only: nothing here signs.
import replay from "@tsuneni/shared/latency/price-replay.json";
import { type Address, getAddress, type Hex } from "viem";
import { actionTitle, backLine, swapLine } from "@/lib/actions";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { boardFigure, tiedRanks } from "@tsuneni/shared";
import { type LivePosition, clientFor, ownedPositionIds, readPosition, readSlot0 } from "@/lib/chain";
import { price as fmtPrice, quoteValue } from "@/lib/format";
import { pnlOf } from "@/features/position/pnl";
import { type ActionRow, type CashFlowRow, IndexerError, type LeaderWindow, type LpLeader, type PoolStats, type RuleRow, type TraderLeader, indexer } from "@/lib/indexer";
import { type PriceFrame, frameFor, priceAt } from "@/lib/price";
import { ACTION, NEEDS_YOU, glyphOf, nextTrigger, describe, outcome, ruleFrame, shortLabel, signedPct, stateLabel, stateOf, stateTone, stateRank, stopWhy, triggerTicks, watchesElsewhere } from "@/lib/rules";
import { jobName } from "@/lib/words";
import { valued } from "@/lib/valued";
import { mainnetLive } from "@/modes/mainnet";
import { DOCS_URL, IS_TESTNET, LIVE_LOOP, MODE, MODE_NAME, OTHER_MODE_URL, chainById, chainList, explorerTx, poolOn, testnet } from "@/modes/testnet";
import { LOOP_LIMITS, type LoopRow, loopState } from "@/server/loop";
import type { ActionV, ActivityData, CopyV, CopyingData, Frame, Hash, LeaderData, LeaderRowV, LeadersData, LoopData, LoopRowV, PositionData, PositionV, PositionsData, RuleRowV, RuleV, RulesData, WhyData } from "./views";
import { COPY_LP, copyTitle, copyWhy, followWhere, leaderWords, swapWords } from "@/features/follow/copy-words";
import { followState, followStateLabel } from "@/features/follow/follow";
import type { CopyRow } from "@/lib/indexer";
import { walletTabHref } from "@/lib/address";

/** Positions a list reads live (each is two multicall rounds on its chain). */
export const LIST_MAX = 8;
/** Position NFTs a list reads at most (each read is batched into its chain's multicall). */
const READ_MAX = 40;

const KNOWN_LOGOS: Record<string, string> = { ETH: "/logos/eth.png", WETH: "/logos/weth.png", USDC: "/logos/usdc.png", WBTC: "/logos/wbtc.png", USDG: "/logos/usdg.png", NVDA: "/logos/nvda.png", SPY: "/logos/spdr.png" };

export class NotFound extends Error {}

/** No such position here: say so, and point at the other chain (ids are per chain). */
export function notThere(tokenId: string, chainId: number): string {
  const here = chainById(chainId);
  const other = chainList.find((c) => c.id !== chainId);
  return `There's no position #${tokenId} on ${here?.name ?? "that chain"}.${other ? ` Position ids are per chain: it may be on ${other.name}.` : ""}`;
}

export function frameOf(app: string): Frame {
  const other = MODE === "testnet" ? "mainnet" : "testnet";
  return {
    mode: MODE,
    modeName: MODE_NAME,
    app,
    docs: DOCS_URL,
    other: {
      mode: other,
      name: other === "mainnet" ? "Mainnet beta" : "Testnet",
      // Mainnet answers only once its contracts are deployed and its app is named here
      live: !!OTHER_MODE_URL && (other === "mainnet" ? mainnetLive : true),
      app: OTHER_MODE_URL || null,
    },
    chains: chainList.map((c) => ({ id: c.id, name: c.name, rpc: c.rpc, explorer: c.explorer })),
  };
}

const abs = (app: string, path: string) => (path.startsWith("http") ? path : `${app}${path}`);

/** The index's pools (price now and how many rules watch each), kept 10 s: one list asks for every position at once. */
let poolsCache: { at: number; value: Map<string, PoolStats> } | null = null;
async function pools(): Promise<Map<string, PoolStats>> {
  if (poolsCache && Date.now() - poolsCache.at < 10_000) return poolsCache.value;
  const data = await indexer.pools().catch(() => null);
  const value = new Map((data?.pools ?? []).map((p) => [`${p.chainId}:${p.poolId.toLowerCase()}`, p]));
  poolsCache = { at: Date.now(), value };
  return value;
}

/** A rule's frame and the price it's read against: the watched pool's for a price trigger on another pool. */
function ruleLens(r: RuleRow, own: { frame: PriceFrame | undefined; price: number | null }, poolMap: Map<string, PoolStats>) {
  if (!watchesElsewhere(r) || !r.triggerPool) return own;
  const chain = chainById(r.triggerChainId ?? r.chainId);
  const pool = chain ? poolOn(chain, r.triggerPool) : undefined;
  const frame = chain && pool ? frameFor(chain, pool.key.currency0, pool.key.currency1) : undefined;
  const stats = poolMap.get(`${r.triggerChainId ?? r.chainId}:${r.triggerPool.toLowerCase()}`);
  return { frame, price: frame && stats ? priceAt(frame, stats.tick) : null };
}

export function ruleV(r: RuleRow, own: { frame: PriceFrame | undefined; price: number | null }, poolMap: Map<string, PoolStats>): RuleV {
  const lens = ruleLens(r, own, poolMap);
  const st = stateOf(r);
  const nt = st === "watching" || st === "mirroring" ? nextTrigger(r, lens.frame, lens.price) : null;
  return {
    key: r.id,
    ruleId: r.ruleId,
    glyph: glyphOf(r, lens.frame),
    name: jobName(r, lens.frame),
    words: describe(r, lens.frame),
    state: stateLabel[st],
    tone: stateTone[st],
    next:
      nt && lens.frame
        ? `${fmtPrice(nt.price)} ${lens.frame.quote.symbol} · ${signedPct(nt.pct)}`
        : null,
    short: shortLabel(r, lens.frame, lens.price),
    needsYou: NEEDS_YOU.includes(st) ? stopWhy(r) : null,
  };
}

/** Rules that still mean something on a position: not deleted, done or left on an older contract. */
const current = (r: RuleRow) => !["deleted", "completed", "retired"].includes(stateOf(r));

export function positionV(live: LivePosition, rules: RuleRow[], app: string, poolMap: Map<string, PoolStats>, flows: CashFlowRow[] | null = null): PositionV {
  const v = valued(live);
  const p = flows && v.frame && v.value != null && v.fees != null ? pnlOf(flows, v.frame, v.value, v.fees) : null;
  const chain = live.chain;
  const [s0, s1] = live.symbols;
  const base = v.frame?.base;
  const quote = v.frame?.quote;
  const logo = (t: { logo?: string; symbol: string } | undefined, sym: string) => {
    const path = t?.logo || KNOWN_LOGOS[(t?.symbol ?? sym).toUpperCase()];
    return path ? abs(app, path) : null;
  };
  const mine = rules
    .filter((r) => r.chainId === chain.id && r.tokenId === live.tokenId.toString() && current(r))
    .sort((a, b) => stateRank[stateOf(a)] - stateRank[stateOf(b)]);
  const views = mine.map((r) => ruleV(r, { frame: v.frame, price: v.price }, poolMap));
  const live_ = mine.filter((r) => ["watching", "mirroring"].includes(stateOf(r)));
  // the app's watch line notches (position-row.tsx notchesFor): a price trigger on this pool; a range rule's edges
  // already are the band, and a trigger on another pool doesn't belong on this price
  const notches = v.frame
    ? live_.filter((r) => r.trigger !== 1 && !watchesElsewhere(r)).flatMap((r) => triggerTicks(r).map((t) => ({ price: priceAt(v.frame!, t), kind: glyphOf(r, v.frame) })))
    : [];
  const keepNotches = v.frame
    ? live_.filter((r) => r.trigger === 1).flatMap((r) => triggerTicks(r).map((t) => ({ price: priceAt(v.frame!, t), kind: glyphOf(r, v.frame) })))
    : [];
  return {
    chainId: chain.id,
    chainKey: chain.key,
    chainName: chain.name,
    chainLogo: abs(app, chain.logo),
    tokenId: live.tokenId.toString(),
    poolId: live.poolId,
    frame: v.frame ? { inverted: v.frame.inverted, dec0: v.frame.dec0, dec1: v.frame.dec1 } : null,
    owner: live.owner,
    pair: base && quote ? `${base.symbol} / ${quote.symbol}` : `${s0} / ${s1}`,
    baseSymbol: base?.symbol ?? s0,
    quoteSymbol: quote?.symbol ?? s1,
    baseLogo: logo(base, base?.symbol ?? s0),
    quoteLogo: logo(quote, quote?.symbol ?? s1),
    feeTier: live.poolKey.fee >= 0x800000 ? "dynamic" : `${(live.poolKey.fee / 10000).toFixed(2)}%`,
    price: v.price,
    low: v.low,
    high: v.high,
    inRange: v.inRange,
    value: v.value,
    fees: v.fees,
    pnl: p ? { amount: p.pnl, pct: p.deposited > 0 ? (p.pnl / p.deposited) * 100 : null, deposited: p.deposited, since: p.since } : null,
    rules: views,
    watching: live_.length,
    notches,
    keepNotches,
    needsYou: live.liquidity > 0n && !v.inRange && live_.length === 0,
    url: `${app}/positions/v4/${chain.key}/${live.tokenId}`,
    approved: live.executorApproved,
    closed: live.liquidity === 0n,
  };
}

function hashOf(app: string, label: string, chainId: number, hash: string): Hash {
  const reactive = chainId === testnet.reactive.id;
  const chain = reactive ? null : chainById(chainId);
  return {
    label,
    chain: reactive ? testnet.reactive.name : (chain?.name ?? `chain ${chainId}`),
    logo: abs(app, reactive ? "/logos/reactive-mark.svg" : (chain?.logo ?? "/logos/reactive-mark.svg")),
    hash,
    url: explorerTx(chainId, hash),
  };
}

export function actionV(a: ActionRow, rule: RuleRow | undefined, app: string): ActionV {
  const p = a.proof;
  const name = rule ? jobName(rule) : a.kind === "owner-run" ? "Your own action" : "Rule";
  const moved = a.newTokenId && a.newTokenId !== "0" && a.newTokenId !== a.tokenId ? ` → #${a.newTokenId}` : "";
  // a token order has no position to name it: its own short line does ("Buy WETH ≥ 7,260.9")
  const where = a.tokenId && a.tokenId !== "0" ? ` · #${a.tokenId}${moved}` : rule?.action === ACTION.SWAP ? ` · ${shortLabel(rule, ruleFrame(rule), null)}` : "";
  const extra = backLine(a, rule) ?? swapLine(a, rule);
  const status = outcome(a.status, a.kind, a.swappedIn);
  return {
    id: a.id,
    chainId: a.chainId,
    ruleKey: rule?.id ?? null,
    glyph: rule ? glyphOf(rule) : null,
    at: Number(a.callbackTimeMs ?? 0),
    outcome: status,
    title: actionTitle(a, rule),
    detail: `${name}${where}${extra ? ` · ${extra}` : ""}`,
    latencyMs: p?.latencyMs != null ? Number(p.latencyMs) : null,
    precision: p?.precision ?? null,
    swap: p?.originTx ? hashOf(app, "Swap", p.originChainId ?? a.chainId, p.originTx) : null,
    reaction: p?.reactiveTx ? hashOf(app, "Reactive", testnet.reactive.id, p.reactiveTx) : null,
    callback: hashOf(app, "Callback", a.chainId, a.callbackTx),
    proofUrl: a.owner ? `${app}/portfolio/${a.owner}?action=${encodeURIComponent(a.id)}` : `${app}/status`,
  };
}

/** A wallet's positions on both chains, the way Portfolio lists them: what it holds now (Blockscout) and what the index
 *  knows, each read live. No address = Tsuneni's demo wallet, said so in the answer. */
export async function positionsData(address: string | undefined, app: string, limit = LIST_MAX): Promise<PositionsData> {
  const show = Math.max(1, Math.min(READ_MAX, Math.floor(limit)));
  const who = (address ?? testnet.demoWallet) as Address;
  const demo = !address || who.toLowerCase() === testnet.demoWallet.toLowerCase();
  const problems: string[] = [];
  const [account, poolMap, ...held] = await Promise.all([
    indexer.account(who).catch((e) => {
      if (!(e instanceof IndexerError && e.message === "not indexed")) problems.push("the index didn't answer, so rules may be missing");
      return null;
    }),
    pools(),
    ...chainList.map((c) =>
      ownedPositionIds(c, who).catch(() => {
        problems.push(`${c.name}'s explorer didn't list the wallet's positions`);
        return [] as bigint[];
      }),
    ),
  ]);
  const keys = new Map<string, { chainId: number; tokenId: bigint }>();
  chainList.forEach((c, i) => held[i]!.forEach((id) => keys.set(`${c.id}:${id}`, { chainId: c.id, tokenId: id })));
  // the positions the index knows it holds in our pools: there even when an explorer refused to list them
  for (const h of account?.held ?? []) keys.set(`${h.chainId}:${h.tokenId}`, { chainId: h.chainId, tokenId: BigInt(h.tokenId) });
  for (const p of account?.positions ?? []) {
    if (p.state === "open" && p.owner?.toLowerCase() === who.toLowerCase()) keys.set(`${p.chainId}:${p.tokenId}`, { chainId: p.chainId, tokenId: BigInt(p.tokenId) });
  }
  const rules = account?.rules ?? [];
  // the ones with rules first, then the newest: a long-used wallet's list starts with what Tsuneni does for it
  const ruled = new Set(rules.filter(current).map((r) => `${r.chainId}:${r.tokenId}`));
  const order = [...keys.entries()].sort(([a, x], [b, y]) => Number(ruled.has(b)) - Number(ruled.has(a)) || (y.tokenId > x.tokenId ? 1 : -1));
  // read them all (to a cap), so the summary and the "needs you" order cover the whole wallet: its NFTs include closed
  // positions (no liquidity), which aren't counted or shown
  const candidates = order.slice(0, READ_MAX);
  const read = await Promise.all(candidates.map(([, k]) => readPosition(k.chainId, k.tokenId).catch(() => null)));
  const lives = read.filter((l): l is LivePosition => !!l && !l.missing && l.liquidity > 0n && l.owner?.toLowerCase() === who.toLowerCase());
  // each position's deposits and withdrawals across its lineage, one index call per chain (the app's PnL column)
  const flowsBy = new Map<string, CashFlowRow[]>();
  await Promise.all(
    chainList.map(async (c) => {
      const ids = lives.filter((l) => l.chain.id === c.id).map((l) => l.tokenId.toString());
      if (!ids.length) return;
      const got = await indexer.flows(c.id, ids).catch(() => null);
      for (const [id, f] of Object.entries(got ?? {})) flowsBy.set(`${c.id}:${id}`, f);
    }),
  );
  // what needs the person first (out of range, nothing watching), then out of range, then what rules watch, then value
  const all = lives
    .map((l) => positionV(l, rules, app, poolMap, flowsBy.get(`${l.chain.id}:${l.tokenId}`) ?? null))
    .sort((a, b) => Number(b.needsYou) - Number(a.needsYou) || Number(!b.inRange) - Number(!a.inRange) || b.watching - a.watching || (b.value ?? 0) - (a.value ?? 0));
  const quote = all.find((p) => p.value != null)?.quoteSymbol ?? "USDC";
  const known = all.filter((p) => p.pnl && p.quoteSymbol === quote);
  // gas owed holds back a contract's next action: counted where a rule still runs (the app's "needs you" line)
  const runsOn = new Set(
    rules.filter((r) => ["watching", "mirroring", "waiting", "arrival"].includes(stateOf(r))).map((r) => `${r.chainId}:${r.executor.toLowerCase()}`),
  );
  const owing = (account?.budgets ?? []).filter(
    (b) =>
      BigInt(b.owed || "0") > 0n &&
      (chainById(b.chainId)?.executor.toLowerCase() === b.executor.toLowerCase() || runsOn.has(`${b.chainId}:${b.executor.toLowerCase()}`)),
  ).length;
  return {
    view: "positions",
    frame: frameOf(app),
    address: who,
    demo,
    positions: all.slice(0, show),
    // open positions past the list, and position NFTs not read here at all (some may be closed)
    more: Math.max(0, all.length - show),
    unread: Math.max(0, order.length - candidates.length),
    partial: problems.length ? `${problems.join("; ")}.` : null,
    summary: {
      open: all.length,
      outOfRange: all.filter((p) => !p.inRange).length,
      unwatched: all.filter((p) => p.needsYou).length,
      watching: all.reduce((n, p) => n + p.watching, 0),
      value: all.reduce((n, p) => n + (p.quoteSymbol === quote ? (p.value ?? 0) : 0), 0),
      quote,
      pnl: known.length ? known.reduce((n, p) => n + p.pnl!.amount, 0) : null,
      pnlCount: known.length,
      owing,
    },
    accountUrl: `${app}/portfolio/${who}`,
    tryUrl: app,
    demoUrl: `${app}/portfolio/${testnet.demoWallet}`,
  };
}

/** One position with every rule and its latest actions, each with the three transactions. A re-ranged id follows its
 *  lineage to the position it became (said so). */
export async function positionData(chainId: number, tokenId: string, app: string): Promise<PositionData> {
  const chain = chainById(chainId);
  if (!chain) throw new NotFound(`Tsuneni on ${MODE_NAME} runs on ${chainList.map((c) => c.name).join(" and ")}.`);
  let id = tokenId;
  let from: string | null = null;
  let indexDown = false;
  const read = (t: string) =>
    indexer.position(chainId, t).catch((e) => {
      // "not indexed" is an answer (nothing yet); anything else means the index didn't answer
      if (!(e instanceof IndexerError && e.message === "not indexed")) indexDown = true;
      return null;
    });
  let idx = await read(id);
  for (let hop = 0; hop < 6 && idx?.position?.state === "replaced" && idx.position.replacedBy; hop++) {
    from = tokenId;
    id = idx.position.replacedBy;
    idx = await read(id);
  }
  const [live, poolMap] = await Promise.all([readPosition(chainId, BigInt(id)).catch(() => null), pools()]);
  if (!live || live.missing) throw new NotFound(notThere(tokenId, chain.id));
  const position = positionV(live, idx?.rules ?? [], app, poolMap, idx?.cashFlows ?? null);
  // rule numbers restart with each Executor generation: join on the indexer's key (chain, executor, number)
  const rulesById = new Map((idx?.rules ?? []).map((r) => [r.id, r]));
  const actions = (idx?.actions ?? [])
    .filter((a) => a.kind !== "baseline")
    .slice(0, 6)
    .map((a) => actionV(a, a.ruleKey ? rulesById.get(a.ruleKey) : undefined, app));
  return {
    view: "position",
    frame: frameOf(app),
    position,
    actions,
    addRuleUrl: `${position.url}?add=1`,
    from,
    partial: indexDown
      ? "The index didn't answer: its rules and history may be missing. Refresh in a moment."
      : position.closed
        ? `#${id} holds no liquidity now (closed or exited).`
        : null,
  };
}

function loopRowV(r: LoopRow, app: string): LoopRowV {
  const chainId = LIVE_LOOP?.chainId ?? 84532;
  return {
    id: r.id,
    status: r.status,
    at: r.at,
    latencyMs: r.latencyMs,
    outcome: r.outcome,
    swap: r.tx ? hashOf(app, "Swap", chainId, r.tx) : null,
    reaction: r.reactiveTx ? hashOf(app, "Reactive", testnet.reactive.id, r.reactiveTx) : null,
    callback: r.callbackTx ? hashOf(app, "Callback", chainId, r.callbackTx) : null,
    error: r.error,
  };
}

async function medianLoop() {
  const l = await indexer.latency().catch(() => null);
  const base = l?.indexed.find((x) => x.pair.startsWith(`${chainList[0]!.id}->${chainList[0]!.id}`));
  return { l, median: base ? { ms: base.medianMs, p90: base.p90Ms, samples: base.samples } : null };
}

/** The demo position the loop's rule acts on now (it moves to a new id with every re-range), with its rules. */
async function loopPosition(app: string): Promise<PositionV | null> {
  if (!LIVE_LOOP) return null;
  const rule = (await clientFor(LIVE_LOOP.chainId).readContract({ address: chainById(LIVE_LOOP.chainId)!.executor, abi: executorAbi, functionName: "getRule", args: [LIVE_LOOP.ruleId] })) as unknown as [
    unknown, unknown, unknown, { tokenId: bigint },
  ];
  const tokenId = rule[3].tokenId;
  const [live, idx, poolMap] = await Promise.all([readPosition(LIVE_LOOP.chainId, tokenId), indexer.position(LIVE_LOOP.chainId, tokenId.toString()).catch(() => null), pools()]);
  return live.missing ? null : positionV(live, idx?.rules ?? [], app, poolMap);
}

/** The one-tap live loop (Testnet): today's state and the latest press. The card presses it itself. */
export async function loopData(app: string): Promise<LoopData> {
  const [st, { median }, position] = await Promise.all([
    IS_TESTNET ? loopState().catch(() => null) : Promise.resolve(null),
    medianLoop(),
    loopPosition(app).catch(() => null),
  ]);
  const chainId = LIVE_LOOP?.chainId ?? 84532;
  const lc = chainById(chainId);
  return {
    view: "loop",
    frame: frameOf(app),
    state: st?.state ?? "off",
    nextAt: st?.nextAt ?? null,
    usedToday: st?.usedToday ?? 0,
    cap: st?.cap ?? LOOP_LIMITS.perDay,
    last: st?.last ? loopRowV(st.last, app) : null,
    api: `${app}/api/loop`,
    chain: {
      id: chainId,
      name: lc?.name ?? "Base Sepolia",
      explorer: lc?.explorer ?? "",
      logo: abs(app, lc?.logo ?? "/logos/base.svg"),
      reactiveExplorer: testnet.reactive.explorer,
      reactiveLogo: abs(app, "/logos/reactive-mark.svg"),
    },
    positionUrl: position?.url ?? `${app}/portfolio/${testnet.demoWallet}`,
    median,
    position,
    proofUrl: st?.last?.callbackTx ? `${app}/portfolio/${testnet.demoWallet}?action=${chainId}-${st.last.callbackTx}` : null,
    limits: { cooldownS: LOOP_LIMITS.cooldownS, perIpPerDay: LOOP_LIMITS.perIpPerDay },
  };
}

/** The latency evidence: measured loops, the bot run beside them, and the 30-day price replay. */
export async function whyData(app: string): Promise<WhyData> {
  const { l, median } = await medianLoop();
  const bot = l?.pairedWithBot;
  const r = replay as unknown as { window: { days: number }; fastDrops: { perL: Record<string, { p90Bps: number; p99Bps: number }> } };
  const label: Record<string, string> = { "1": "Acting 1 s after the cross", "7": "7 s (Reactive before Omni)", "12": "12 s (a block-polling bot)", "60": "60 s (a slow bot)" };
  return {
    view: "why",
    frame: frameOf(app),
    median,
    bot: bot ? { pollMs: bot.botPollMs, medianMs: bot.bot.medianMs, p90Ms: bot.bot.p90Ms, samples: bot.bot.samples } : null,
    replay: { days: r.window.days, rows: ["1", "7", "12", "60"].filter((k) => r.fastDrops.perL[k]).map((k) => ({ label: label[k]!, p90Bp: r.fastDrops.perL[k]!.p90Bps, p99Bp: r.fastDrops.perL[k]!.p99Bps })) },
    url: `${app}/status`,
  };
}

/** Every rule of a wallet that still acts or needs it, in the app's words: what needs you first. */
export async function rulesData(address: string, app: string): Promise<RulesData> {
  const [account, indexed] = await Promise.all([indexer.account(address).catch(() => null), pools()]);
  // pools the index doesn't list (the live loop's, a Try pool): their price is read on-chain, so every rule says how far its trigger is
  const poolMap = new Map(indexed);
  const missing = new Map<string, { chainId: number; poolId: Hex }>();
  for (const r of account?.rules ?? []) {
    if (!current(r)) continue;
    for (const [chainId, poolId] of [[r.chainId, r.actionPool], [r.triggerChainId || r.chainId, r.triggerPool]] as const)
      if (poolId && !poolMap.has(`${chainId}:${poolId.toLowerCase()}`)) missing.set(`${chainId}:${poolId.toLowerCase()}`, { chainId, poolId: poolId as Hex });
  }
  await Promise.all(
    [...missing.entries()].map(async ([k, p]) => {
      const s = await readSlot0(p.chainId, p.poolId).catch(() => null);
      if (s) poolMap.set(k, { chainId: p.chainId, poolId: p.poolId, tick: s.tick } as PoolStats);
    }),
  );
  // a stop needs its owner only while the position is still theirs (the app's rule): one closed on purpose, or a stopped
  // token order, stays in the list for the record without asking for anything
  const held = new Set(
    (account?.positions ?? []).filter((p) => p.state === "open" && p.owner?.toLowerCase() === address.toLowerCase()).map((p) => `${p.chainId}:${p.tokenId}`),
  );
  const rows: RuleRowV[] = [];
  for (const r of account?.rules ?? []) {
    if (!current(r)) continue;
    const chain = chainById(r.chainId);
    if (!chain) continue;
    const pool = r.actionPool ? poolOn(chain, r.actionPool) : undefined;
    const frame = pool ? frameFor(chain, pool.key.currency0, pool.key.currency1) : undefined;
    const stats = r.actionPool ? poolMap.get(`${r.chainId}:${r.actionPool.toLowerCase()}`) : undefined;
    const v = ruleV(r, { frame, price: frame && stats ? priceAt(frame, stats.tick) : null }, poolMap);
    const tokenId = r.tokenId && r.tokenId !== "0" ? r.tokenId : null;
    const asks = tokenId ? held.has(`${r.chainId}:${tokenId}`) : stateOf(r) !== "stopped";
    rows.push({
      ...v,
      needsYou: asks ? v.needsYou : null,
      chainId: chain.id,
      chainKey: chain.key,
      chainName: chain.name,
      tokenId,
      positionUrl: tokenId ? `${app}/positions/v4/${chain.key}/${tokenId}` : null,
      pair: frame ? `${frame.base.symbol} / ${frame.quote.symbol}` : null,
    });
  }
  const rank = (x: RuleRowV) => (x.needsYou ? 0 : x.tone === "signal" ? 1 : x.tone === "wait" ? 2 : 3);
  rows.sort((a, b) => rank(a) - rank(b) || Number(b.ruleId) - Number(a.ruleId));
  return { view: "rules", frame: frameOf(app), address, rules: rows, accountUrl: `${app}/portfolio/${address}` };
}

/** What a wallet's rules did, newest first, each with its three transactions. */
export async function activityData(address: string, app: string): Promise<ActivityData> {
  const account = await indexer.account(address).catch(() => null);
  const byKey = new Map((account?.rules ?? []).map((r) => [r.id, r]));
  const actions = (account?.actions ?? []).filter((a) => a.kind !== "baseline").map((a) => actionV(a, a.ruleKey ? byKey.get(a.ruleKey) : undefined, app));
  const lat = actions.map((a) => a.latencyMs).filter((x): x is number => x != null).sort((a, b) => a - b);
  return {
    view: "activity",
    frame: frameOf(app),
    address,
    actions,
    total: (account?.totals ?? []).reduce((n, t) => n + t.count, 0) || actions.length,
    median: lat.length ? lat[Math.floor(lat.length / 2)]! : null,
    accountUrl: `${app}/portfolio/${address}`,
  };
}

// ---------------------------------------------------------------- copy trading

const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const leaderName = (a: string | null) => (!a ? "a wallet" : a.toLowerCase() === testnet.demoLeader?.toLowerCase() ? "the demo trader" : shortAddr(a));

function copyV(c: CopyRow, app: string): CopyV {
  const chain = chainById(c.chainId);
  const origin = c.originChainId ?? c.chainId;
  return {
    title: copyTitle(c),
    leaderDid: `${leaderName(c.leader)} ${leaderWords(c)}`,
    moved: c.action === COPY_LP ? (c.tokenId && c.tokenId !== "0" ? `position #${c.tokenId}` : null) : swapWords({ ...c, tokenIn: c.tokenIn ?? null, tokenOut: c.tokenOut ?? null }),
    state: c.state,
    why: copyWhy(c),
    chainName: chain?.name ?? `chain ${c.chainId}`,
    latencyMs: c.latencyMs != null ? Number(c.latencyMs) : null,
    at: c.callbackTimeMs ? Number(c.callbackTimeMs) : c.originTimeMs ? Number(c.originTimeMs) : null,
    links: {
      leader: c.originTx ? explorerTx(origin, c.originTx) : null,
      reactive: c.reactiveTx ? `${testnet.reactive.explorer}/tx/${c.reactiveTx}` : null,
      copy: c.callbackTx ? explorerTx(c.chainId, c.callbackTx) : null,
    },
    proofUrl: `${app}/portfolio/${c.owner}?action=${encodeURIComponent(`copy:${c.id}`)}`,
  };
}

/** Whom a wallet copies, how each copy stands today, and its latest copied trades with their three transactions. */
export async function copyingData(address: string, app: string): Promise<CopyingData> {
  const a = await indexer.account(address).catch(() => null);
  const counts = a?.copyCounts ?? [];
  const sum = (key: string, state: CopyRow["state"] | null, field: "count" | "today") => counts.filter((x) => x.followKey === key && (!state || x.state === state)).reduce((n, x) => n + Number(x[field]), 0);
  const copying = (a?.follows ?? [])
    .filter((f) => f.status !== 5)
    .map((f) => ({
      leader: f.leader,
      leaderUrl: `${app}/portfolio/${f.leader}`,
      what: followWhere(f),
      state: followStateLabel[followState(f, a?.leaders ?? [])],
      copiesToday: sum(f.id, null, "today"),
      done: sum(f.id, "done", "count"),
      skipped: sum(f.id, "skipped", "count"),
    }));
  return {
    view: "copying",
    frame: frameOf(app),
    address,
    copying,
    copies: (a?.copies ?? []).slice(0, 10).map((c) => copyV(c, app)),
    copiedBy: a?.followedBy ?? 0,
    accountUrl: `${app}${walletTabHref(address, "copying")}`,
  };
}

/** A wallet as a leader: who copies it, whether the Copier watches it, what it did lately and how its copies went.
 *  Without an address on Testnet: Tsuneni's demo trader. */
export async function leaderData(address: string | undefined, app: string): Promise<LeaderData> {
  const who = (address ?? testnet.demoLeader ?? "").toLowerCase();
  if (!who) throw new NotFound("Pass the wallet to copy (0x…).");
  const d = await indexer.leader(who).catch(() => null);
  const active = (d?.followers ?? []).filter((f) => f.status === 1);
  return {
    view: "leader",
    frame: frameOf(app),
    address: who,
    demo: who === testnet.demoLeader?.toLowerCase(),
    copiers: { positions: active.filter((f) => f.action === 8).reduce((n, f) => n + f.count, 0), swaps: active.filter((f) => f.action === 9).reduce((n, f) => n + f.count, 0) },
    watchedOn: (d?.watched ?? []).filter((w) => w.positions || w.swaps).map((w) => chainById(w.chainId)?.name ?? `chain ${w.chainId}`),
    events: (d?.events ?? []).slice(0, 8).map((e) => ({
      kind: e.kind === "swap" ? "swapped" : e.kind === "close" ? "closed a position" : "opened a position",
      chainName: chainById(e.chainId)?.name ?? `chain ${e.chainId}`,
      tx: e.tx,
      txUrl: explorerTx(e.chainId, e.tx),
      at: e.timeMs ? Number(e.timeMs) : null,
      copies: e.copies,
    })),
    copyUrl: `${app}/portfolio/${who}?copy=1`,
  };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A board's figures and ranks as every surface shows them (`@tsuneni/shared` board.ts): four decimals when any row is
 *  under a cent, and rows that read the same share a rank. The bot draws these as given; the web board uses the same rule. */
type Fig = (x: number) => string;
const tied = (rows: LeaderRowV[]) => {
  const ranks = tiedRanks(rows.map((r) => r.figure));
  return rows.map((r, i) => ({ ...r, rank: ranks[i]! }));
};
// your own row: as shown when it is on the board; past it, still tied with a shown row whose figure reads the same
const mine = (rows: LeaderRowV[], me: LeaderRowV | null) => (me ? (rows.find((r) => r.wallet === me.wallet) ?? { ...me, rank: rows.find((r) => r.figure === me.figure)?.rank ?? me.rank }) : null);

function lpRowV(r: LpLeader, app: string, fig: Fig): LeaderRowV {
  const parts = [
    `${fig(r.pnl)} USDC PnL to date`,
    r.open ? `${quoteValue(r.value)} USDC in ${plural(r.open, "open position")}` : "no open positions",
    r.fees > 0.005 ? `${quoteValue(r.fees)} USDC fees uncollected` : "",
    r.rules ? `${plural(r.rules, "rule")} watching` : "",
    r.unpriced ? `${plural(r.unpriced, "position")} not priced (no deposit on record)` : "",
  ];
  const short = [r.open ? `${plural(r.open, "open position")}` : "no open positions", r.rules ? `${plural(r.rules, "rule")} watching` : "", r.followers ? plural(r.followers, "copier") : ""];
  return { rank: r.rank, wallet: getAddress(r.wallet), label: r.label, score: r.pnl, figure: fig(r.pnl), words: parts.filter(Boolean).join(" · "), short: short.filter(Boolean).join(" · "), copiers: r.followers, accountUrl: `${app}/portfolio/${r.wallet}`, copyUrl: `${app}/portfolio/${r.wallet}?copy=1` };
}

function traderRowV(r: TraderLeader, app: string, fig: Fig): LeaderRowV {
  const parts = [
    `${fig(r.result)} USDC PnL at today's price`,
    `${plural(r.trades, "trade")} (${[r.buys ? `${r.buys} bought` : "", r.sells ? `${r.sells} sold` : ""].filter(Boolean).join(", ")})`,
    `${quoteValue(r.volume)} USDC traded`,
    r.copied ? `${r.copied} as ${r.copied === 1 ? "a copy" : "copies"} of others` : "",
    r.orders ? `${plural(r.orders, "token order")}` : "",
    r.copiesLanded ? `${plural(r.copiesLanded, "copy", "copies")} of it landed so far` : "",
  ];
  const short = [plural(r.trades, "trade"), `${quoteValue(r.volume)} USDC traded`, r.followers ? plural(r.followers, "copier") : ""];
  return { rank: r.rank, wallet: getAddress(r.wallet), label: r.label, score: r.result, figure: fig(r.result), words: parts.filter(Boolean).join(" · "), short: short.filter(Boolean).join(" · "), copiers: r.followers, accountUrl: `${app}/portfolio/${r.wallet}`, copyUrl: `${app}/portfolio/${r.wallet}?copy=1` };
}

/** The board: LPs by profit to date, or traders by a window's trades marked at today's price, from the indexer. */
export async function leadersData(kind: "lp" | "trader", window: LeaderWindow, chainId: number | null, me: string | undefined, app: string): Promise<LeadersData> {
  const o = { window, chain: chainId ?? undefined, me };
  if (kind === "lp") {
    const d = await indexer.leaders("lp", o);
    // figures and ties over the whole board the indexer sent (as the web board reads it), then the top ten shown
    const fig = boardFigure(d.rows.map((r) => r.pnl));
    const all = tied(d.rows.map((r) => lpRowV(r, app, fig)));
    const rows = all.slice(0, 10);
    return {
      view: "leaders", frame: frameOf(app), kind, window: null, chainName: chainId ? chainById(chainId)?.name ?? null : null,
      scoring: "PnL to date per wallet, in USDC: what its open positions are worth at today's price, plus fees not yet collected, plus everything it withdrew, minus everything it deposited (each deposit and withdrawal valued at the price of its own block). A re-range's withdraw and re-deposit in one transaction count as moving, not as profit.",
      total: d.total, rows, me: mine(all, d.me ? lpRowV(d.me, app, fig) : null),
    };
  }
  const d = await indexer.leaders("trader", o);
  const fig = boardFigure(d.rows.map((r) => r.result));
  const all = tied(d.rows.map((r) => traderRowV(r, app, fig)));
  const rows = all.slice(0, 10);
  return {
    view: "leaders", frame: frameOf(app), kind, window, chainName: chainId ? chainById(chainId)?.name ?? null : null,
    scoring: `Each wallet's swaps in the window, marked at today's price: USDC received minus USDC paid, plus the ETH it bought minus the ETH it sold, valued at ETH's price now. A copy counts for its follower and a token order for its owner; price movers, Tsuneni's funders and the polling bot are left out${d.leftOut ? ` (${plural(d.leftOut, "swap")} in this window)` : ""}, and so are the swaps inside a re-range or an exit.`,
    total: d.total, rows, me: mine(all, d.me ? traderRowV(d.me, app, fig) : null),
  };
}
