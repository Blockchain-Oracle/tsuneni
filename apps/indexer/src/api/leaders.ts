// The leaderboard (S17): LPs ranked by PnL to date and traders by a window's result at today's price, from what this
// index holds about Tsuneni's pools. Every figure is one the chain backs; what the index can't price is counted apart,
// never guessed. Plan and review: context/acceptance/S17-leaderboard.md.
import { db, publicClients } from "ponder:api";
import schema from "ponder:schema";
import { and, gte, inArray, eq } from "ponder";
import { amountsForLiquidity, feesOwed, priceAtTick } from "@tsuneni/shared";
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
export async function traderBoard(chain: number | null, window: LeaderWindow) {
  const secs = WINDOW_S[window];
  const since = secs ? BigInt(Math.floor(Date.now() / 1000) - secs) : 0n;
  const conds = [gte(schema.poolPrice.time, since)];
  if (chain) conds.push(eq(schema.poolPrice.chainId, chain));
  const [swaps, pools] = await Promise.all([db.select().from(schema.poolPrice).where(and(...conds)).limit(200_000), db.select().from(schema.pool)]);
  const poolOf = new Map(pools.map((p) => [`${p.chainId}-${p.poolId}`, p]));

  const machines = new Set<string>([
    ...Object.values(deployments.priceMovers),
    ...Object.values(deployments.funders),
    ...deployments.baselineExecutors,
  ].map((a) => a.toLowerCase()));
  const executors = new Set<string>(
    Object.values(deployments.executors).flatMap((byChain) => Object.values(byChain).flat()).map((a) => (a as string).toLowerCase()),
  );
  const copiers = new Set<string>(Object.values(deployments.copyExecutors).map((a) => a.toLowerCase()));

  // the callbacks behind rule and copy swaps: their owners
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

  type Row = { pools: Map<string, { usdc: bigint; eth: bigint }>; volume: number; trades: number; buys: number; sells: number; copied: number; orders: number; last: bigint };
  const rows = new Map<string, Row>();
  let leftOut = 0;
  for (const s of swaps) {
    if (s.amount0 == null || s.amount1 == null || USDC_IS_0[s.poolId] === undefined) continue;
    let who: string | null = null;
    let via: "wallet" | "copy" | "order" = "wallet";
    if (s.sender && machines.has(s.sender)) who = null;
    else if (s.sender && executors.has(s.sender)) {
      const a = byRuleTx.get(s.tx);
      if (a && a.kind !== "baseline" && a.ruleKey && ruleAction.get(a.ruleKey) === ACTION_SWAP) [who, via] = [a.owner?.toLowerCase() ?? null, "order"];
      else continue; // a re-range's or an exit's swap: the position's management, on the LP side
    } else if (s.sender && copiers.has(s.sender)) [who, via] = [byCopyTx.get(s.tx)?.owner?.toLowerCase() ?? null, "copy"];
    else who = s.from?.toLowerCase() ?? null;
    if (!who || WALLETS.leftOut[who]) {
      leftOut++;
      continue;
    }
    const r = rows.get(who) ?? { pools: new Map(), volume: 0, trades: 0, buys: 0, sells: 0, copied: 0, orders: 0, last: 0n };
    const usdcIs0 = USDC_IS_0[s.poolId]!;
    const [usdc, eth] = usdcIs0 ? [s.amount0, s.amount1] : [s.amount1, s.amount0];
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
