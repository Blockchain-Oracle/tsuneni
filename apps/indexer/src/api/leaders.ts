// The leaderboard (S17): LPs ranked by PnL to date and traders by a window's result at today's price, from what this
// index holds about Tsuneni's pools. Every figure is one the chain backs; what the index can't price is counted apart,
// never guessed. Plan and review: context/acceptance/S17-leaderboard.md.
import { db, publicClients } from "ponder:api";
import schema from "ponder:schema";
import { and, asc, desc, eq, gte, inArray, or } from "ponder";
import { amountsForLiquidity, feesOwed, priceAtTick, sqrtPriceAtTick } from "@tsuneni/shared";
import { type Hex, toHex } from "viem";
import { StateViewAbi } from "../../abis/events";
import { BASE, MAINNET, UNI, USDC_IS_0, WALLETS, deployments } from "../deployments";

export type LeaderKind = "lp" | "trader";
export type LeaderWindow = "24h" | "7d" | "30d" | "all";
export const WINDOW_S: Record<LeaderWindow, number | null> = { "24h": 86_400, "7d": 604_800, "30d": 2_592_000, all: null };

const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11" as const;
const CHAIN_NAME: Record<number, string> = { [BASE]: MAINNET ? "base" : "baseSepolia", [UNI]: MAINNET ? "unichain" : "unichainSepolia" };
const LIVE_RULE = [1, 3, 7]; // active, waiting, waiting for arrival
/** Only today's Executors run rules: an older generation's Watcher is paused, so its "active" rules never fire. */
const CURRENT_EXECUTORS = Object.values(Object.values(deployments.executors).at(-1)!).flat() as Hex[];
const ACTION_SWAP = 5; // a token order: a trade, unlike a re-range's or an exit's swap (managing a position)

/** USDC per ETH at a tick, in the pool's own orientation (USDC 6 decimals, the other side 18). */
function ethPrice(poolId: string, tick: number) {
  return USDC_IS_0[poolId] ? 1 / priceAtTick(tick, 6, 18) : priceAtTick(tick, 18, 6);
}

/** Two pool-ordered amounts worth in USDC at a tick. */
function worth(poolId: string, a0: bigint, a1: bigint, tick: number) {
  const usdcIs0 = USDC_IS_0[poolId];
  if (usdcIs0 === undefined) return null;
  const [usdc, eth] = usdcIs0 ? [a0, a1] : [a1, a0];
  return Number(usdc) / 1e6 + (Number(eth) / 1e18) * ethPrice(poolId, tick);
}

const label = (w: string) => WALLETS.labels[w] ?? null;

async function counts(wallets: string[]) {
  if (!wallets.length) return { rules: new Map<string, number>(), followers: new Map<string, number>() };
  const [rules, follows] = await Promise.all([
    db
      .select({ owner: schema.rule.owner })
      .from(schema.rule)
      .where(and(inArray(schema.rule.owner, wallets as Hex[]), inArray(schema.rule.status, LIVE_RULE), inArray(schema.rule.executor, CURRENT_EXECUTORS))),
    db.select({ leader: schema.follow.leader, owner: schema.follow.owner }).from(schema.follow).where(and(inArray(schema.follow.leader, wallets as Hex[]), eq(schema.follow.status, 1))),
  ]);
  const rulesBy = new Map<string, number>();
  for (const r of rules) rulesBy.set(r.owner.toLowerCase(), (rulesBy.get(r.owner.toLowerCase()) ?? 0) + 1);
  // a follower is a wallet, however many follows (positions, swaps; each chain) it keeps on the leader
  const fans = new Map<string, Set<string>>();
  for (const f of follows) fans.set(f.leader.toLowerCase(), (fans.get(f.leader.toLowerCase()) ?? new Set()).add(f.owner.toLowerCase()));
  return { rules: rulesBy, followers: new Map([...fans].map(([k, v]) => [k, v.size])) };
}

/** Uncollected fees of open PositionManager positions, one multicall a chain (two reads each), in USDC. */
async function uncollected(open: { chainId: number; poolId: string; tokenId: bigint; lower: number; upper: number; tick: number }[]) {
  const out = new Map<string, number>();
  for (const chainId of [BASE, UNI]) {
    const mine = open.filter((p) => p.chainId === chainId);
    const client = (publicClients as Record<string, (typeof publicClients)[keyof typeof publicClients]>)[CHAIN_NAME[chainId]!];
    if (!mine.length || !client) continue;
    const sv = deployments.stateView[chainId]! as Hex;
    const pm = deployments.positionManager[chainId]! as Hex;
    const res = await client
      .multicall({
        multicallAddress: MULTICALL3,
        allowFailure: true,
        contracts: mine.flatMap((p) => [
          { address: sv, abi: StateViewAbi, functionName: "getPositionInfo", args: [p.poolId as Hex, pm, p.lower, p.upper, toHex(p.tokenId, { size: 32 })] } as const,
          { address: sv, abi: StateViewAbi, functionName: "getFeeGrowthInside", args: [p.poolId as Hex, p.lower, p.upper] } as const,
        ]),
      })
      .catch(() => null);
    if (!res) continue;
    mine.forEach((p, i) => {
      const info = res[2 * i];
      const inside = res[2 * i + 1];
      if (info?.status !== "success" || inside?.status !== "success") return;
      const [liquidity, last0, last1] = info.result as readonly [bigint, bigint, bigint];
      const [now0, now1] = inside.result as readonly [bigint, bigint];
      const v = worth(p.poolId, feesOwed(liquidity, now0, last0), feesOwed(liquidity, now1, last1), p.tick);
      if (v != null) out.set(`${p.chainId}-${p.tokenId}`, v);
    });
  }
  return out;
}

/**
 * LPs: every wallet that has held a PositionManager position in our pools. PnL to date = value now + uncollected fees +
 * withdrawn − deposited, each flow valued at its own block's price (the position page's measure); a transaction that
 * takes out and puts back in for the same wallet (a re-range, a manual move) counts only its net. A flow belongs to
 * the holder at the time; value now and fees to today's holder. A position whose deposits predate the index (its
 * liquidity nets below zero) is counted apart, not priced.
 */
export async function lpBoard(chain: number | null) {
  const where = chain ? and(eq(schema.cashFlow.viaPm, true), eq(schema.cashFlow.chainId, chain)) : eq(schema.cashFlow.viaPm, true);
  const [flows, owners, pools] = await Promise.all([
    db.select().from(schema.cashFlow).where(where).limit(200_000),
    db.select().from(schema.nftOwner).limit(200_000),
    db.select().from(schema.pool),
  ]);
  const poolOf = new Map(pools.map((p) => [`${p.chainId}-${p.poolId}`, p]));
  const holder = new Map(owners.map((o) => [o.id, o]));

  // positions: their net liquidity and range
  type Pos = { chainId: number; tokenId: bigint; poolId: string; lower: number; upper: number; liquidity: bigint; deposits: number; first: bigint };
  const positions = new Map<string, Pos>();
  for (const f of flows) {
    const k = `${f.chainId}-${f.tokenId}`;
    const p = positions.get(k) ?? { chainId: f.chainId, tokenId: f.tokenId, poolId: f.poolId, lower: f.lower ?? 0, upper: f.upper ?? 0, liquidity: 0n, deposits: 0, first: f.time };
    p.liquidity += f.liquidityDelta;
    if (f.liquidityDelta > 0n) p.deposits++;
    if (f.time < p.first) p.first = f.time;
    positions.set(k, p);
  }
  const unknown = new Set([...positions].filter(([, p]) => p.liquidity < 0n || p.deposits === 0).map(([k]) => k));

  // deposits and withdrawals per wallet, a re-range's transaction netted
  type Row = { deposited: number; withdrawn: number; value: number; fees: number; open: number; positions: Set<string>; since: bigint; unpriced: number };
  const rows = new Map<string, Row>();
  const row = (w: string) => {
    const r = rows.get(w) ?? { deposited: 0, withdrawn: 0, value: 0, fees: 0, open: 0, positions: new Set<string>(), since: 0n, unpriced: 0 };
    rows.set(w, r);
    return r;
  };
  const byTx = new Map<string, typeof flows>();
  for (const f of flows) {
    const k = `${f.chainId}-${f.tokenId}`;
    if (unknown.has(k) || !f.owner) continue;
    const g = `${f.owner}-${f.tx}`;
    byTx.set(g, [...(byTx.get(g) ?? []), f]);
  }
  for (const group of byTx.values()) {
    const w = group[0]!.owner!.toLowerCase();
    const r = row(w);
    const value = (f: (typeof group)[number]) => worth(f.poolId, f.amount0, f.amount1, f.tick) ?? 0;
    const add = (v: number) => (v > 0 ? (r.deposited += v) : (r.withdrawn += -v));
    const ins = group.some((f) => f.liquidityDelta > 0n);
    const outs = group.some((f) => f.liquidityDelta < 0n);
    if (ins && outs) add(group.reduce((s, f) => s + value(f), 0));
    else group.forEach((f) => add(value(f)));
    for (const f of group) {
      r.positions.add(`${f.chainId}-${f.tokenId}`);
      if (!r.since || f.time < r.since) r.since = f.time;
    }
  }

  // value now and uncollected fees, to today's holder
  const open: { key: string; chainId: number; poolId: string; tokenId: bigint; lower: number; upper: number; tick: number; owner: string; value: number }[] = [];
  for (const [k, p] of positions) {
    const h = holder.get(k);
    if (!h) continue;
    if (unknown.has(k)) {
      if (!h.burned) row(h.owner.toLowerCase()).unpriced++;
      continue;
    }
    if (p.liquidity <= 0n || h.burned) continue;
    const pool = poolOf.get(`${p.chainId}-${p.poolId}`);
    if (!pool) continue;
    const a = amountsForLiquidity(pool.tick, pool.sqrtPriceX96, p.lower, p.upper, p.liquidity);
    const v = worth(p.poolId, a.amount0, a.amount1, pool.tick);
    if (v == null) continue;
    open.push({ key: k, chainId: p.chainId, poolId: p.poolId, tokenId: p.tokenId, lower: p.lower, upper: p.upper, tick: pool.tick, owner: h.owner.toLowerCase(), value: v });
  }
  const fees = await uncollected(open);
  for (const o of open) {
    const r = row(o.owner);
    r.value += o.value;
    r.fees += fees.get(o.key) ?? 0;
    r.open++;
    r.positions.add(o.key);
  }

  const wallets = [...rows.keys()].filter((w) => !WALLETS.leftOut[w]);
  const { rules, followers } = await counts(wallets);
  return wallets
    .map((w) => {
      const r = rows.get(w)!;
      return {
        wallet: w,
        label: label(w),
        pnl: r.value + r.fees + r.withdrawn - r.deposited,
        value: r.value,
        fees: r.fees,
        deposited: r.deposited,
        withdrawn: r.withdrawn,
        open: r.open,
        positions: r.positions.size,
        unpriced: r.unpriced,
        since: r.since ? Number(r.since) : null,
        rules: rules.get(w) ?? 0,
        followers: followers.get(w) ?? 0,
      };
    })
    .filter((r) => r.deposited > 0 || r.open > 0)
    .sort((a, b) => b.pnl - a.pnl);
}

/**
 * Traders: every wallet that swapped in our pools in the window. Its result = USDC received − paid, plus ETH bought −
 * sold at the pool's price now (a markout of the window's trades, not a realised profit). Whose swap: a copy's is its
 * follower's, a token order's its rule owner's, any other the transaction's sender; price movers, Try's funders, the
 * bot baseline, and the swaps inside a re-range or an exit (managing a position, not trading) are left out.
 */
type Swap = typeof schema.poolPrice.$inferSelect;
/** A priced swap's USDC and ETH legs, the swapper's side (+ received, − paid). */
const legs = (s: Swap): [bigint, bigint] => (USDC_IS_0[s.poolId] ? [s.amount0!, s.amount1!] : [s.amount1!, s.amount0!]);
type Via = "wallet" | "copy" | "order";

/**
 * Whose trade each swap is: a copy's is its follower's, a token order's its rule owner's, any other the transaction's
 * sender. Price movers, Try's funders and the bot baseline are machines (no one), and the swaps inside a re-range or an
 * exit are a position's management, not a trade ("skip"). Loads the callbacks behind rule and copy swaps once.
 */
async function attribution(swaps: Swap[]) {
  const machines = new Set<string>([
    ...Object.values(deployments.priceMovers),
    ...Object.values(deployments.funders),
    ...deployments.baselineExecutors,
  ].map((a) => a.toLowerCase()));
  const executors = new Set<string>(
    Object.values(deployments.executors).flatMap((byChain) => Object.values(byChain).flat()).map((a) => (a as string).toLowerCase()),
  );
  const copiers = new Set<string>(Object.values(deployments.copyExecutors).map((a) => a.toLowerCase()));

  const ruleTxs = [...new Set(swaps.filter((s) => s.sender && executors.has(s.sender)).map((s) => s.tx))];
  const copyTxs = [...new Set(swaps.filter((s) => s.sender && copiers.has(s.sender)).map((s) => s.tx))];
  const [actions, copies] = await Promise.all([
    ruleTxs.length
      ? db.select({ tx: schema.action.callbackTx, owner: schema.action.owner, kind: schema.action.kind, ruleKey: schema.action.ruleKey }).from(schema.action).where(inArray(schema.action.callbackTx, ruleTxs))
      : Promise.resolve([]),
    copyTxs.length ? db.select({ tx: schema.copy.callbackTx, owner: schema.copy.owner }).from(schema.copy).where(inArray(schema.copy.callbackTx, copyTxs as Hex[])) : Promise.resolve([]),
  ]);
  const ruleKeys = [...new Set(actions.map((a) => a.ruleKey).filter((k): k is string => !!k))];
  const rules = ruleKeys.length ? await db.select({ id: schema.rule.id, action: schema.rule.action }).from(schema.rule).where(inArray(schema.rule.id, ruleKeys)) : [];
  const ruleAction = new Map(rules.map((r) => [r.id, r.action]));
  const byRuleTx = new Map(actions.map((a) => [a.tx, a]));
  const byCopyTx = new Map(copies.map((c) => [c.tx, c]));

  return (s: Swap): { who: string | null; via: Via } | "skip" => {
    if (s.amount0 == null || s.amount1 == null || USDC_IS_0[s.poolId] === undefined) return "skip";
    // a swap that moved nothing (an order's price limit already passed: the pool still logs it) is no trade
    if (s.amount0 === 0n && s.amount1 === 0n) return "skip";
    if (s.sender && machines.has(s.sender)) return { who: null, via: "wallet" };
    if (s.sender && executors.has(s.sender)) {
      const a = byRuleTx.get(s.tx);
      if (a && a.kind !== "baseline" && a.ruleKey && ruleAction.get(a.ruleKey) === ACTION_SWAP) return { who: a.owner?.toLowerCase() ?? null, via: "order" };
      return "skip";
    }
    if (s.sender && copiers.has(s.sender)) return { who: byCopyTx.get(s.tx)?.owner?.toLowerCase() ?? null, via: "copy" };
    return { who: s.from?.toLowerCase() ?? null, via: "wallet" };
  };
}

export async function traderBoard(chain: number | null, window: LeaderWindow) {
  const secs = WINDOW_S[window];
  const since = secs ? BigInt(Math.floor(Date.now() / 1000) - secs) : 0n;
  const conds = [gte(schema.poolPrice.time, since)];
  if (chain) conds.push(eq(schema.poolPrice.chainId, chain));
  const [swaps, pools] = await Promise.all([db.select().from(schema.poolPrice).where(and(...conds)).limit(200_000), db.select().from(schema.pool)]);
  const poolOf = new Map(pools.map((p) => [`${p.chainId}-${p.poolId}`, p]));

  const whose = await attribution(swaps);

  type Row = { pools: Map<string, { usdc: bigint; eth: bigint }>; volume: number; trades: number; buys: number; sells: number; copied: number; orders: number; last: bigint };
  const rows = new Map<string, Row>();
  let leftOut = 0;
  for (const s of swaps) {
    const a = whose(s);
    if (a === "skip") continue;
    const { who, via } = a;
    if (!who || WALLETS.leftOut[who]) {
      leftOut++;
      continue;
    }
    const r = rows.get(who) ?? { pools: new Map(), volume: 0, trades: 0, buys: 0, sells: 0, copied: 0, orders: 0, last: 0n };
    const [usdc, eth] = legs(s);
    const k = `${s.chainId}-${s.poolId}`;
    const p = r.pools.get(k) ?? { usdc: 0n, eth: 0n };
    p.usdc += usdc;
    p.eth += eth;
    r.pools.set(k, p);
    r.volume += Math.abs(Number(usdc)) / 1e6;
    r.trades++;
    if (eth > 0n) r.buys++;
    else r.sells++;
    if (via === "copy") r.copied++;
    if (via === "order") r.orders++;
    if (s.time > r.last) r.last = s.time;
    rows.set(who, r);
  }

  const wallets = [...rows.keys()];
  const [{ followers }, landed] = await Promise.all([
    counts(wallets),
    wallets.length
      ? db.select({ leader: schema.copy.leader }).from(schema.copy).where(and(inArray(schema.copy.leader, wallets as Hex[]), eq(schema.copy.state, "done")))
      : Promise.resolve([]),
  ]);
  const copiesOf = new Map<string, number>();
  for (const c of landed) if (c.leader) copiesOf.set(c.leader.toLowerCase(), (copiesOf.get(c.leader.toLowerCase()) ?? 0) + 1);

  const board = wallets
    .map((w) => {
      const r = rows.get(w)!;
      let result = 0;
      for (const [k, p] of r.pools) {
        const pool = poolOf.get(k);
        const poolId = k.slice(k.indexOf("-") + 1);
        if (!pool) continue;
        result += Number(p.usdc) / 1e6 + (Number(p.eth) / 1e18) * ethPrice(poolId, pool.tick);
      }
      return {
        wallet: w,
        label: label(w),
        result,
        volume: r.volume,
        trades: r.trades,
        buys: r.buys,
        sells: r.sells,
        copied: r.copied,
        orders: r.orders,
        last: Number(r.last),
        followers: followers.get(w) ?? 0,
        copiesLanded: copiesOf.get(w) ?? 0,
      };
    })
    .sort((a, b) => b.result - a.result);
  return { board, leftOut };
}

const POINTS = 60;

/** Each pool's price path (every swap's tick and sqrt price, oldest first): "the price at t" is the last at or before t. */
async function pricePaths(keys: string[]) {
  const paths = new Map<string, { time: bigint; tick: number; sqrt: bigint }[]>();
  await Promise.all(
    keys.map(async (k) => {
      const [chainId, poolId] = [Number(k.slice(0, k.indexOf("-"))), k.slice(k.indexOf("-") + 1)];
      const rows = await db
        .select({ time: schema.poolPrice.time, tick: schema.poolPrice.tick, sqrt: schema.poolPrice.sqrtPriceX96 })
        .from(schema.poolPrice)
        .where(and(eq(schema.poolPrice.chainId, chainId), eq(schema.poolPrice.poolId, poolId as Hex)))
        .orderBy(asc(schema.poolPrice.block))
        .limit(200_000);
      paths.set(k, rows);
    }),
  );
  return (k: string, t: bigint, fallbackTick?: number) => {
    const path = paths.get(k) ?? [];
    let lo = 0;
    let hi = path.length - 1;
    let at = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (path[mid]!.time <= t) [at, lo] = [mid, mid + 1];
      else hi = mid - 1;
    }
    const p = path[Math.max(at, 0)];
    if (p) return { tick: p.tick, sqrt: p.sqrt };
    return fallbackTick == null ? null : { tick: fallbackTick, sqrt: sqrtPriceAtTick(fallbackTick) };
  };
}

/** The steps a series is sampled at: round times, so a chart's axis reads 09:00 and 09:30, not 09:34 and 10:03. */
const STEPS = [60, 300, 600, 900, 1800, 3600, 7200, 10_800, 21_600, 43_200, 86_400, 172_800, 345_600, 604_800];
function samples(start: bigint, end: bigint) {
  if (end <= start) return [end];
  const s = Number(start);
  const e = Number(end);
  const step = STEPS.find((x) => (e - s) / x <= POINTS - 2) ?? Math.ceil((e - s) / (POINTS - 2));
  // the window's own start and now, and every round step between them
  const out = [start];
  for (let t = Math.ceil(s / step) * step; t < e; t += step) if (t > s) out.push(BigInt(t));
  out.push(end);
  return out;
}

export type Series = { kind: LeaderKind; window: LeaderWindow; points: { t: number; v: number }[]; change: number | null };

/**
 * One wallet's figure over time, for its page's chart. An LP's PnL to date at each moment (its open positions valued at
 * that moment's pool price, plus what it had withdrawn, minus what it had deposited; today's point adds the fees
 * waiting), so the window's change is real. A trader's window trades marked at each moment's price, ending at the board's
 * result. 60 points from the window's start (or the first flow) to now.
 */
export async function walletSeries(wallet: string, kind: LeaderKind, window: LeaderWindow): Promise<Series> {
  const w = wallet.toLowerCase() as Hex;
  const now = BigInt(Math.floor(Date.now() / 1000));
  const secs = WINDOW_S[window];
  // a window reaching back past the index's first swap starts there: its 60 points span the hours the index holds,
  // not a flat line over days it never saw (Mainnet's index began 4 Dec)
  const [first] = await db.select({ time: schema.poolPrice.time }).from(schema.poolPrice).orderBy(asc(schema.poolPrice.block)).limit(1);
  const asked = secs ? now - BigInt(secs) : null;
  const from = asked != null && first && asked < first.time ? first.time : asked;
  const pools = await db.select().from(schema.pool);
  const poolOf = new Map(pools.map((p) => [`${p.chainId}-${p.poolId}`, p]));

  if (kind === "lp") {
    const flows = (await db.select().from(schema.cashFlow).where(and(eq(schema.cashFlow.owner, w), eq(schema.cashFlow.viaPm, true))).limit(50_000)).sort((a, b) => Number(a.time - b.time));
    if (!flows.length) return { kind, window, points: [], change: null };
    // positions this wallet's own flows can price (as the board: no deposit on record, or more out than in, is left out)
    const net = new Map<string, { liquidity: bigint; deposits: number }>();
    for (const f of flows) {
      const k = `${f.chainId}-${f.tokenId}`;
      const n = net.get(k) ?? { liquidity: 0n, deposits: 0 };
      n.liquidity += f.liquidityDelta;
      if (f.liquidityDelta > 0n) n.deposits++;
      net.set(k, n);
    }
    const priced = flows.filter((f) => {
      const n = net.get(`${f.chainId}-${f.tokenId}`)!;
      return n.liquidity >= 0n && n.deposits > 0;
    });
    const priceAt = await pricePaths([...new Set(priced.map((f) => `${f.chainId}-${f.poolId}`))]);
    // deposits and withdrawals in time order, a transaction that takes out and puts back netted
    const groups = new Map<string, typeof priced>();
    for (const f of priced) groups.set(f.tx, [...(groups.get(f.tx) ?? []), f]);
    const moves = [...groups.values()]
      .map((g) => {
        const v = g.reduce((sum, f) => sum + (worth(f.poolId, f.amount0, f.amount1, f.tick) ?? 0), 0);
        const both = g.some((f) => f.liquidityDelta > 0n) && g.some((f) => f.liquidityDelta < 0n);
        return both ? [{ time: g[0]!.time, v }] : g.map((f) => ({ time: f.time, v: worth(f.poolId, f.amount0, f.amount1, f.tick) ?? 0 }));
      })
      .flat()
      .sort((a, b) => Number(a.time - b.time));
    const start = from ?? priced[0]!.time;
    const points = samples(start < priced[0]!.time && !from ? priced[0]!.time : start, now).map((t) => {
      let paid = 0;
      for (const m of moves) if (m.time <= t) paid += m.v; // + deposited, − withdrawn
      const liq = new Map<string, { f: (typeof priced)[number]; liquidity: bigint }>();
      for (const f of priced) {
        if (f.time > t) break;
        const k = `${f.chainId}-${f.tokenId}`;
        const l = liq.get(k) ?? { f, liquidity: 0n };
        l.liquidity += f.liquidityDelta;
        liq.set(k, l);
      }
      let value = 0;
      for (const { f, liquidity } of liq.values()) {
        if (liquidity <= 0n || f.lower == null || f.upper == null) continue;
        const k = `${f.chainId}-${f.poolId}`;
        const p = priceAt(k, t, poolOf.get(k)?.tick);
        if (!p) continue;
        const a = amountsForLiquidity(p.tick, p.sqrt, f.lower, f.upper, liquidity);
        value += worth(f.poolId, a.amount0, a.amount1, p.tick) ?? 0;
      }
      return { t: Number(t), v: value - paid };
    });
    // today's point: the fees waiting on its open positions (the board's figure)
    const open = [...net]
      .filter(([, n]) => n.liquidity > 0n && n.deposits > 0)
      .map(([k]) => priced.find((f) => `${f.chainId}-${f.tokenId}` === k)!)
      .filter((f) => f.lower != null && f.upper != null && poolOf.has(`${f.chainId}-${f.poolId}`))
      .map((f) => ({ chainId: f.chainId, poolId: f.poolId, tokenId: f.tokenId, lower: f.lower!, upper: f.upper!, tick: poolOf.get(`${f.chainId}-${f.poolId}`)!.tick }));
    const fees = open.length ? await uncollected(open) : new Map<string, number>();
    const last = points.at(-1);
    if (last) last.v += [...fees.values()].reduce((a, b) => a + b, 0);
    return { kind, window, points, change: points.length > 1 ? points.at(-1)!.v - points[0]!.v : null };
  }

  // a trader: its swaps, a token order's and a copy's included (they ran in a callback sent by someone else)
  const [orders, copies] = await Promise.all([
    db.select({ tx: schema.action.callbackTx }).from(schema.action).where(eq(schema.action.owner, w)).limit(50_000),
    db.select({ tx: schema.copy.callbackTx }).from(schema.copy).where(eq(schema.copy.owner, w)).limit(50_000),
  ]);
  const txs = [...new Set([...orders, ...copies].map((x) => x.tx).filter((x): x is Hex => !!x))];
  const mine = or(eq(schema.poolPrice.from, w), ...(txs.length ? [inArray(schema.poolPrice.tx, txs)] : []))!;
  const swaps = await db
    .select()
    .from(schema.poolPrice)
    .where(from ? and(mine, gte(schema.poolPrice.time, from)) : mine)
    .orderBy(asc(schema.poolPrice.block))
    .limit(50_000);
  const whose = await attribution(swaps);
  const trades = swaps.filter((s) => {
    const a = whose(s);
    return a !== "skip" && a.who === w;
  });
  if (!trades.length) return { kind, window, points: [], change: null };
  const priceAt = await pricePaths([...new Set(trades.map((s) => `${s.chainId}-${s.poolId}`))]);
  const points = samples(from ?? trades[0]!.time, now).map((t) => {
    const held = new Map<string, { usdc: bigint; eth: bigint }>();
    for (const s of trades) {
      if (s.time > t) break;
      const k = `${s.chainId}-${s.poolId}`;
      const h = held.get(k) ?? { usdc: 0n, eth: 0n };
      const [usdc, eth] = legs(s);
      h.usdc += usdc;
      h.eth += eth;
      held.set(k, h);
    }
    let v = 0;
    for (const [k, h] of held) {
      const p = priceAt(k, t, poolOf.get(k)?.tick);
      if (!p) continue;
      v += Number(h.usdc) / 1e6 + (Number(h.eth) / 1e18) * ethPrice(k.slice(k.indexOf("-") + 1), p.tick);
    }
    return { t: Number(t), v };
  });
  return { kind, window, points, change: points.length > 1 ? points.at(-1)!.v - points[0]!.v : null };
}

/** One of a wallet's trades on its page: what it bought or sold in USDC and ETH (its own side: + received, − paid),
 *  at the price the swap left, and how it was made (its own swap, a copy, a token order). */
export type WalletTrade = { chainId: number; poolId: string; time: number; tx: string; side: "buy" | "sell"; usdc: number; eth: number; price: number; via: Via };

/** A wallet's latest trades in our pools, newest first: the same swaps, attributed the same way, the traders board ranks. */
export async function walletTrades(wallet: string, limit = 50): Promise<{ trades: WalletTrade[] }> {
  const w = wallet.toLowerCase() as Hex;
  const [orders, copies] = await Promise.all([
    db.select({ tx: schema.action.callbackTx }).from(schema.action).where(eq(schema.action.owner, w)).limit(50_000),
    db.select({ tx: schema.copy.callbackTx }).from(schema.copy).where(eq(schema.copy.owner, w)).limit(50_000),
  ]);
  const txs = [...new Set([...orders, ...copies].map((x) => x.tx).filter((x): x is Hex => !!x))];
  const mine = or(eq(schema.poolPrice.from, w), ...(txs.length ? [inArray(schema.poolPrice.tx, txs)] : []))!;
  const swaps = await db.select().from(schema.poolPrice).where(mine).orderBy(desc(schema.poolPrice.block)).limit(Math.max(limit * 4, 200));
  const whose = await attribution(swaps);
  const trades: WalletTrade[] = [];
  for (const s of swaps) {
    const a = whose(s);
    if (a === "skip" || a.who !== w) continue;
    const [usdc, eth] = legs(s);
    trades.push({
      chainId: s.chainId,
      poolId: s.poolId,
      time: Number(s.time),
      tx: s.tx,
      side: eth > 0n ? "buy" : "sell",
      usdc: Number(usdc) / 1e6,
      eth: Number(eth) / 1e18,
      price: ethPrice(s.poolId, s.tick),
      via: a.via,
    });
    if (trades.length >= limit) break;
  }
  return { trades };
}
