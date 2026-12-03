// The AI connector's reads: positions, one position with its proof, the live loop and the latency evidence, each as a
// card's data (src/mcp/views.ts). The same sources and words as the app: the index for rules and actions, the chain
// for live price and amounts (lib/chain), lib/rules and lib/actions for every sentence. Read-only: nothing here signs.
import replay from "@tsuneni/shared/latency/price-replay.json";
import type { Address } from "viem";
import { actionTitle, backLine, swapLine } from "@/lib/actions";
import { type LivePosition, ownedPositionIds, readPosition } from "@/lib/chain";
import { price as fmtPrice } from "@/lib/format";
import { type ActionRow, IndexerError, type PoolStats, type RuleRow, indexer } from "@/lib/indexer";
import { type PriceFrame, frameFor, priceAt } from "@/lib/price";
import { NEEDS_YOU, glyphOf, nextTrigger, describe, ruleName, stateLabel, stateOf, stateTone, stateRank, stopWhy, watchesElsewhere } from "@/lib/rules";
import { valued } from "@/lib/valued";
import { mainnetLive } from "@/modes/mainnet";
import { DOCS_URL, IS_TESTNET, LIVE_LOOP, MODE, MODE_NAME, OTHER_MODE_URL, chainById, chainList, explorerTx, poolOn, testnet } from "@/modes/testnet";
import { LOOP_LIMITS, type LoopRow, loopState } from "@/server/loop";
import type { ActionV, Frame, Hash, LoopData, LoopRowV, PositionData, PositionV, PositionsData, RuleV, WhyData } from "./views";

/** Positions a list reads live (each is two multicall rounds on its chain). */
export const LIST_MAX = 8;

const KNOWN_LOGOS: Record<string, string> = { ETH: "/logos/eth.png", WETH: "/logos/weth.png", USDC: "/logos/usdc.png" };

export class NotFound extends Error {}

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
    name: ruleName[glyphOf(r, lens.frame)],
    words: describe(r, lens.frame),
    state: stateLabel[st],
    tone: stateTone[st],
    next:
      nt && lens.frame
        ? `${fmtPrice(nt.price)} ${lens.frame.quote.symbol} · ${Math.abs(nt.pct) < 0.05 ? "at the price now" : `${nt.pct > 0 ? "+" : "−"}${Math.abs(nt.pct).toFixed(1)}%`}`
        : null,
    needsYou: NEEDS_YOU.includes(st) ? stopWhy(r) : null,
  };
}

/** Rules that still mean something on a position: not deleted, done or left on an older contract. */
const current = (r: RuleRow) => !["deleted", "completed", "retired"].includes(stateOf(r));

export function positionV(live: LivePosition, rules: RuleRow[], app: string, poolMap: Map<string, PoolStats>): PositionV {
  const v = valued(live);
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
  return {
    chainId: chain.id,
    chainKey: chain.key,
    chainName: chain.name,
    chainLogo: abs(app, chain.logo),
    tokenId: live.tokenId.toString(),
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
    rules: views,
    watching: mine.filter((r) => ["watching", "mirroring"].includes(stateOf(r))).length,
    url: `${app}/position/${chain.key}/${live.tokenId}`,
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
  const name = rule ? ruleName[glyphOf(rule)] : a.kind === "owner-run" ? "Your own action" : "Rule";
  const moved = a.newTokenId && a.newTokenId !== "0" && a.newTokenId !== a.tokenId ? ` → #${a.newTokenId}` : "";
  const where = a.tokenId && a.tokenId !== "0" ? ` · #${a.tokenId}${moved}` : "";
  const extra = backLine(a, rule) ?? swapLine(a, rule);
  const status = a.status === 0 ? "done" : a.status === 1 ? "skipped" : a.status === 2 ? "failed" : a.kind === "owner-run" || a.kind === "arrival" ? "done" : "unknown";
  return {
    id: a.id,
    chainId: a.chainId,
    at: Number(a.callbackTimeMs ?? 0),
    outcome: status,
    title: actionTitle(a, rule),
    detail: `${name}${where}${extra ? ` · ${extra}` : ""}`,
    latencyMs: p?.latencyMs != null ? Number(p.latencyMs) : null,
    swap: p?.originTx ? hashOf(app, "Swap", p.originChainId ?? a.chainId, p.originTx) : null,
    reaction: p?.reactiveTx ? hashOf(app, "Reaction", testnet.reactive.id, p.reactiveTx) : null,
    callback: hashOf(app, "Callback", a.chainId, a.callbackTx),
    proofUrl: a.owner ? `${app}/account/${a.owner}?action=${encodeURIComponent(a.id)}` : `${app}/status`,
  };
}

/** A wallet's positions on both chains, the way Portfolio lists them: what it holds now (Blockscout) and what the index
 *  knows, each read live. No address = Tsuneni's demo wallet, said so in the answer. */
export async function positionsData(address: string | undefined, app: string): Promise<PositionsData> {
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
  for (const p of account?.positions ?? []) {
    if (p.state === "open" && p.owner?.toLowerCase() === who.toLowerCase()) keys.set(`${p.chainId}:${p.tokenId}`, { chainId: p.chainId, tokenId: BigInt(p.tokenId) });
  }
  const rules = account?.rules ?? [];
  // the ones with rules first, then the newest: a long-used wallet's list starts with what Tsuneni does for it
  const ruled = new Set(rules.filter(current).map((r) => `${r.chainId}:${r.tokenId}`));
  const order = [...keys.entries()].sort(([a, x], [b, y]) => Number(ruled.has(b)) - Number(ruled.has(a)) || (y.tokenId > x.tokenId ? 1 : -1));
  // read twice the list's length at most: a wallet's NFTs include closed positions (no liquidity), which aren't shown
  const candidates = order.slice(0, LIST_MAX * 2);
  const read = await Promise.all(candidates.map(([, k]) => readPosition(k.chainId, k.tokenId).catch(() => null)));
  const lives = read.filter((l): l is LivePosition => !!l && !l.missing && l.liquidity > 0n && l.owner?.toLowerCase() === who.toLowerCase());
  const all = lives.map((l) => positionV(l, rules, app, poolMap)).sort((a, b) => b.watching - a.watching || (b.value ?? 0) - (a.value ?? 0));
  return {
    view: "positions",
    frame: frameOf(app),
    address: who,
    demo,
    positions: all.slice(0, LIST_MAX),
    // open positions past the list, and position NFTs not read here at all (some may be closed)
    more: Math.max(0, all.length - LIST_MAX) + Math.max(0, order.length - candidates.length),
    partial: problems.length ? `${problems.join("; ")}.` : null,
    accountUrl: `${app}/account/${who}`,
    tryUrl: app,
  };
}

/** One position with every rule and its latest actions, each with the three transactions. A re-ranged id follows its
 *  lineage to the position it became (said so). */
export async function positionData(chainId: number, tokenId: string, app: string): Promise<PositionData> {
  const chain = chainById(chainId);
  if (!chain) throw new NotFound(`Tsuneni on ${MODE_NAME} runs on ${chainList.map((c) => c.name).join(" and ")}.`);
  let id = tokenId;
  let note: string | null = null;
  let idx = await indexer.position(chainId, id).catch(() => null);
  for (let hop = 0; hop < 6 && idx?.position?.state === "replaced" && idx.position.replacedBy; hop++) {
    const into: string = idx.position.replacedBy;
    note = `#${tokenId} was re-ranged by its rule; this is the position it became, #${into}.`;
    id = into;
    idx = await indexer.position(chainId, id).catch(() => null);
  }
  const [live, poolMap] = await Promise.all([readPosition(chainId, BigInt(id)).catch(() => null), pools()]);
  if (!live || live.missing) throw new NotFound(`There's no position #${tokenId} on ${chain.name}.`);
  const position = positionV(live, idx?.rules ?? [], app, poolMap);
  if (position.closed && !note) note = `#${id} holds no liquidity now (closed or exited).`;
  const rulesById = new Map((idx?.rules ?? []).map((r) => [`${r.chainId}:${r.ruleId}`, r]));
  const actions = (idx?.actions ?? [])
    .filter((a) => a.kind !== "baseline")
    .slice(0, 6)
    .map((a) => actionV(a, a.ruleId ? rulesById.get(`${a.chainId}:${a.ruleId}`) : undefined, app));
  return {
    view: "position",
    frame: frameOf(app),
    position,
    actions,
    addRuleUrl: `${position.url}?add=1`,
    partial: [note, idx ? null : "The index has nothing on it yet, so its rules and history may be missing."].filter(Boolean).join(" ") || null,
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
    reaction: r.reactiveTx ? hashOf(app, "Reaction", testnet.reactive.id, r.reactiveTx) : null,
    callback: r.callbackTx ? hashOf(app, "Callback", chainId, r.callbackTx) : null,
    error: r.error,
  };
}

async function medianLoop() {
  const l = await indexer.latency().catch(() => null);
  const base = l?.indexed.find((x) => x.pair.startsWith(`${chainList[0]!.id}->${chainList[0]!.id}`));
  return { l, median: base ? { ms: base.medianMs, p90: base.p90Ms, samples: base.samples } : null };
}

/** The one-tap live loop (Testnet): today's state and the latest press. The card presses it itself. */
export async function loopData(app: string): Promise<LoopData> {
  const [st, { median }] = await Promise.all([IS_TESTNET ? loopState().catch(() => null) : Promise.resolve(null), medianLoop()]);
  return {
    view: "loop",
    frame: frameOf(app),
    state: st?.state ?? "off",
    nextAt: st?.nextAt ?? null,
    usedToday: st?.usedToday ?? 0,
    cap: st?.cap ?? LOOP_LIMITS.perDay,
    last: st?.last ? loopRowV(st.last, app) : null,
    api: `${app}/api/loop`,
    positionUrl: LIVE_LOOP ? `${app}/account/${testnet.demoWallet}` : app,
    median,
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
