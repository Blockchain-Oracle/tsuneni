// "Make it trade" (Testnet only, server only): Tsuneni's demo trader swaps in the demo pool on Base Sepolia, so anyone
// following it sees their copy land about a second later. The trader's key pays the gas and its own tokens trade (it
// buys WETH with 0.1 USDC, then sells about as much WETH back, in turn). That swap is the origin: the
// Copier on Lasna hears the trader's two token legs and calls back each follower's CopyExecutor, which copies the trade
// into the follower's own wallet at the follower's size. The press is server-operated; the copies run on-chain without
// any server.
//
// Limits, all checked under one lock: one trade in flight, a cooldown, a daily cap, a per-IP cap, and a floor on the
// Copier's fuel (every follower's copy is a Copier reaction).
import { type Address, type Hex, createPublicClient, createWalletClient, encodeAbiParameters, encodePacked, erc20Abi, http, keccak256, parseAbi, parseAbiItem, parseEther, toHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia, reactiveTestnet } from "viem/chains";
import { testnet } from "@/modes/testnet";
import { ledger } from "./try/db";

export const TRADE_LIMITS = {
  /** seconds between trades (each fans out to every follower, a few per Copier reaction) */
  cooldownS: 60,
  /** trades a day in all (UTC) */
  perDay: 16,
  /** trades a day per IP */
  perIpPerDay: 4,
  /** the Copier keeps at least this much lREACT for everyone's copies (a trade with one follower costs it ≈ 0.07) */
  minFuel: parseEther("0.35"),
  /** what one buy spends, in USDC units (6 decimals): small beside the demo pool's depth, so a follower's copy at
   *  100% of its size still fills within 1% of the trader's price after the trader's own swap moved it */
  buyUsdc: 100_000n,
  /** the most one sell spends, in WETH wei (about the same value as a buy) */
  sellWeth: 25_000_000_000_000n,
} as const;

const base = testnet.chains.base;
const pool = base.pools[0]!;
const pub = createPublicClient({ chain: baseSepolia, transport: http(base.rpc) });
const lasna = createPublicClient({ chain: reactiveTestnet, transport: http(reactiveTestnet.rpcUrls.default.http[0]) });
/** The Universal Router whose v4 swap layout the contracts' fork tests use on Base Sepolia. */
const ROUTER = "0x492E6456D9528771018DeB9E87ef7750EF184104" as Address;
const routerAbi = parseAbi(["function execute(bytes commands, bytes[] inputs, uint256 deadline) payable"]);
const COPY_DONE = parseAbiItem("event CopyDone(uint256 indexed followId, bytes32 indexed eventKey, address indexed owner, uint8 status, uint8 reason, uint256 tokenId, uint256 spent, uint256 got)");
const COPY_SENT = parseAbiItem("event CopySent(uint256 indexed chainId, uint256 indexed followId, bytes32 indexed eventKey, uint8 action)");
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const USDC = base.tokens.find((t) => t.symbol === "USDC")!;
const WETH = base.tokens.find((t) => t.symbol === "WETH")!;

export type TradeRow = {
  id: number;
  status: "sending" | "sent" | "failed";
  side: "buy" | "sell" | null;
  at: number;
  tx: Hex | null;
  block: string | null;
  originMs: number | null;
  error: string | null;
};

export type TradeState = {
  /** ready · busy · cooldown · capped · low-fuel · empty (the trader holds too little) · off (not set up) */
  state: "ready" | "busy" | "cooldown" | "capped" | "low-fuel" | "empty" | "off";
  leader: Address | null;
  nextAt: number | null;
  usedToday: number;
  cap: number;
  last: TradeRow | null;
};

/** A follower's copy of one trade, found on-chain by its owner. */
export type CopyOf = { id: string; callbackTx: Hex; callbackMs: number; latencyMs: number | null; status: number; reason: number; spent: string; got: string } | null;

type Raw = Record<string, unknown>;
const num = (x: unknown) => (x == null ? null : Number(x));
function toRow(r: Raw): TradeRow {
  return {
    id: Number(r.id),
    status: r.status as TradeRow["status"],
    side: (r.side as TradeRow["side"]) ?? null,
    at: new Date(r.created_at as string).getTime(),
    tx: (r.tx as Hex) ?? null,
    block: r.block == null ? null : String(r.block),
    originMs: num(r.origin_ms),
    error: (r.error as string) ?? null,
  };
}

async function blockMs(n: bigint): Promise<number> {
  const b = (await pub.request({ method: "eth_getBlockByNumber", params: [toHex(n), false] })) as { timestamp: Hex; timestampMs?: Hex };
  return b.timestampMs ? Number(BigInt(b.timestampMs)) : Number(BigInt(b.timestamp)) * 1000;
}

const leaderAddress = (): Address | null => {
  const key = process.env.DEMO_LEADER_KEY;
  return key ? privateKeyToAccount(key as Hex).address : null;
};

/** Which way the next trade goes: the other way from the last one (so the trader's holdings stay balanced), or
 *  whichever it can still afford. Null when it holds too little of either. */
async function nextSide(leader: Address, last: "buy" | "sell" | null): Promise<{ side: "buy" | "sell"; amountIn: bigint } | null> {
  const [usdc, weth] = await Promise.all([
    pub.readContract({ address: USDC.address, abi: erc20Abi, functionName: "balanceOf", args: [leader] }),
    pub.readContract({ address: WETH.address, abi: erc20Abi, functionName: "balanceOf", args: [leader] }),
  ]);
  const canBuy = usdc >= TRADE_LIMITS.buyUsdc;
  const canSell = weth >= 10_000_000_000_000n; // 0.00001 WETH
  if (!canBuy && !canSell) return null;
  const sell = canSell && (!canBuy || last === "buy");
  if (!sell) return { side: "buy", amountIn: TRADE_LIMITS.buyUsdc };
  const half = weth / 2n;
  return { side: "sell", amountIn: half < TRADE_LIMITS.sellWeth ? half : TRADE_LIMITS.sellWeth };
}

async function lastSide(): Promise<"buy" | "sell" | null> {
  const sql = await ledger();
  if (!sql) return null;
  const [row] = await sql`select side from try_ledger.trades where status = 'sent' and side is not null order by id desc limit 1`;
  return (row?.side as "buy" | "sell" | undefined) ?? null;
}

let cached: { at: number; value: TradeState } | null = null;
export async function tradeState(fresh = false): Promise<TradeState> {
  if (!fresh && cached && Date.now() - cached.at < 4_000) return cached.value;
  const value = await readState();
  cached = { at: Date.now(), value };
  return value;
}

async function readState(): Promise<TradeState> {
  const sql = await ledger();
  const leader = leaderAddress();
  const empty = { leader, nextAt: null, usedToday: 0, cap: TRADE_LIMITS.perDay, last: null };
  if (!sql || !leader || !testnet.reactive.copier || !base.copyExecutor) return { state: "off", ...empty };
  const [lastRaw] = await sql`select * from try_ledger.trades where status <> 'failed' or created_at > now() - interval '10 minutes' order by id desc limit 1`;
  const [{ n }] = await sql`select count(*)::int as n from try_ledger.trades where day = (now() at time zone 'utc')::date and status <> 'failed'`;
  const last = lastRaw ? toRow(lastRaw as Raw) : null;
  const [fuel, side] = await Promise.all([lasna.getBalance({ address: testnet.reactive.copier }).catch(() => null), lastSide().then((l) => nextSide(leader, l)).catch(() => null)]);
  const common = { leader, usedToday: n, cap: TRADE_LIMITS.perDay, last };
  if (fuel != null && fuel < TRADE_LIMITS.minFuel) return { state: "low-fuel", nextAt: null, ...common };
  if (!side) return { state: "empty", nextAt: null, ...common };
  if (n >= TRADE_LIMITS.perDay) return { state: "capped", nextAt: null, ...common };
  if (last && last.status === "sending") return { state: "busy", nextAt: null, ...common };
  const nextAt = last ? last.at + TRADE_LIMITS.cooldownS * 1000 : 0;
  if (nextAt > Date.now()) return { state: "cooldown", nextAt, ...common };
  return { state: "ready", nextAt: null, ...common };
}

export type TradeResult = { ok: true; trade: TradeRow } | { ok: false; condition: TradeState["state"] | "ip-capped" | "failed"; state?: TradeState; error?: string };

/** One trade: checked and reserved under a lock, then swapped through the router and its origin recorded. */
export async function fireTrade(ip: string): Promise<TradeResult> {
  const sql = await ledger();
  const key = process.env.DEMO_LEADER_KEY;
  if (!sql || !key) return { ok: false, condition: "off" };
  const st = await tradeState(true);
  if (st.state !== "ready") return { ok: false, condition: st.state, state: st };

  const reserved = await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('tsuneni-demo-trade'))`;
    const [last] = await tx`select status, created_at from try_ledger.trades where status <> 'failed' order by id desc limit 1`;
    if (last && last.status === "sending") return { error: "busy" as const };
    if (last && Date.now() - new Date(last.created_at as string).getTime() < TRADE_LIMITS.cooldownS * 1000) return { error: "cooldown" as const };
    const [{ n }] = await tx`select count(*)::int as n from try_ledger.trades where day = (now() at time zone 'utc')::date and status <> 'failed'`;
    if (n >= TRADE_LIMITS.perDay) return { error: "capped" as const };
    const [{ m }] = await tx`select count(*)::int as m from try_ledger.trades where day = (now() at time zone 'utc')::date and ip = ${ip} and status <> 'failed'`;
    if (m >= TRADE_LIMITS.perIpPerDay) return { error: "ip-capped" as const };
    const [row] = await tx`insert into try_ledger.trades (ip) values (${ip}) returning id`;
    return { id: Number(row!.id), error: null };
  });
  if (reserved.error) return { ok: false, condition: reserved.error };

  const fail = async (e: unknown) => {
    const msg = (e instanceof Error ? e.message : String(e)).split("\n")[0]!.slice(0, 200);
    await sql`update try_ledger.trades set status = 'failed', error = ${msg}, updated_at = now() where id = ${reserved.id}`;
    cached = null;
    return { ok: false as const, condition: "failed" as const, error: msg };
  };
  try {
    const account = privateKeyToAccount(key as Hex);
    const wallet = createWalletClient({ account, chain: baseSepolia, transport: http(base.rpc) });
    const plan = await nextSide(account.address, await lastSide());
    if (!plan) return await fail(new Error("The demo trader holds too little to trade."));
    const k = pool.key;
    const sellsUsdc = plan.side === "buy";
    const zeroForOne = sellsUsdc === (k.currency0.toLowerCase() === USDC.address.toLowerCase());
    const [cin, cout] = zeroForOne ? [k.currency0, k.currency1] : [k.currency1, k.currency0];
    // v4 through the Universal Router: SWAP_EXACT_IN_SINGLE, SETTLE_ALL (Permit2 pulls the trader's token), TAKE_ALL
    const keyT = { type: "tuple", components: [{ name: "currency0", type: "address" }, { name: "currency1", type: "address" }, { name: "fee", type: "uint24" }, { name: "tickSpacing", type: "int24" }, { name: "hooks", type: "address" }] } as const;
    const params = [
      encodeAbiParameters(
        [{ type: "tuple", components: [{ name: "poolKey", ...keyT }, { name: "zeroForOne", type: "bool" }, { name: "amountIn", type: "uint128" }, { name: "amountOutMinimum", type: "uint128" }, { name: "hookData", type: "bytes" }] }],
        [{ poolKey: k, zeroForOne, amountIn: plan.amountIn, amountOutMinimum: 0n, hookData: "0x" }],
      ),
      encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [cin, plan.amountIn]),
      encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [cout, 0n]),
    ];
    const input = encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [encodePacked(["uint8", "uint8", "uint8"], [0x06, 0x0c, 0x0f]), params]);
    const call = { address: ROUTER, abi: routerAbi, functionName: "execute", args: [encodePacked(["uint8"], [0x10]), [input], BigInt(Math.floor(Date.now() / 1000) + 120)] } as const;
    // a dry run first: a swap that would revert never goes out
    const { request } = await pub.simulateContract({ ...call, account });
    const hash = await wallet.writeContract(request);
    await sql`update try_ledger.trades set tx = ${hash}, side = ${plan.side}, updated_at = now() where id = ${reserved.id}`;
    const receipt = await pub.waitForTransactionReceipt({ hash, timeout: 30_000 });
    if (receipt.status !== "success") return await fail(new Error("The swap reverted on Base Sepolia."));
    const originMs = await blockMs(receipt.blockNumber);
    const [row] = await sql`update try_ledger.trades set status = 'sent', block = ${receipt.blockNumber.toString()}, origin_ms = ${originMs}, updated_at = now() where id = ${reserved.id} returning *`;
    cached = null;
    return { ok: true, trade: toRow(row as Raw) };
  } catch (e) {
    return await fail(e);
  }
}

/** The Copier's names for a trade (contracts/src/Copier.sol `_eventKey`): one per token leg of the trader's
 *  transaction (the leg that completes the pair names the copy). Kept per trade: a receipt never changes. */
const keysOf = new Map<string, Hex[]>();
async function eventKeys(tx: Hex, leader: Address): Promise<Hex[]> {
  const hit = keysOf.get(tx);
  if (hit) return hit;
  const r = await pub.getTransactionReceipt({ hash: tx });
  const who = `0x${leader.slice(2).toLowerCase().padStart(64, "0")}`;
  const keys = r.logs
    .filter((l) => l.topics[0] === TRANSFER && (l.topics[1]?.toLowerCase() === who || l.topics[2]?.toLowerCase() === who))
    .map((l) => keccak256(encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "uint256" }], [BigInt(base.id), BigInt(tx), BigInt(l.logIndex)])));
  keysOf.set(tx, keys);
  return keys;
}

type IndexedCopy = {
  id: string; state: string; status: number | null; reason: number | null; reactiveTx: Hex | null; callbackTx: Hex | null;
  callbackTimeMs: string | null; latencyMs: string | null; spent: string | null; got: string | null;
};

/** A copy as the indexer recorded it (null until indexed). */
async function indexedCopy(copyId: string): Promise<IndexedCopy | null> {
  const r = await fetch(`${testnet.indexer}/copy/${copyId}`, { signal: AbortSignal.timeout(4_000) }).catch(() => null);
  if (!r?.ok) return null;
  const body = (await r.json().catch(() => null)) as { copy?: IndexedCopy } | null;
  return body?.copy ?? null;
}

/** An older trade, past what the RPCs answer in one range (Lasna ~10,000 blocks, Base Sepolia ~50,000): its copy for
 *  `owner` as the indexer has it, through that wallet's follow of the trader. */
async function indexedCopyOf(keys: Hex[], owner: Address, leader: Address, originMs: number | null): Promise<{ reactiveTx: Hex | null; copy: CopyOf }> {
  const r = await fetch(`${testnet.indexer}/account/${owner}`, { signal: AbortSignal.timeout(4_000) }).catch(() => null);
  const body = r?.ok ? ((await r.json().catch(() => null)) as { follows?: { followId: string; leader: string; chainId: number; action: number; copyExecutor: string }[] } | null) : null;
  const f = body?.follows?.find((x) => x.chainId === base.id && x.action === 9 && x.leader.toLowerCase() === leader.toLowerCase());
  if (!f) return { reactiveTx: null, copy: null };
  for (const k of keys) {
    const id = `${base.id}-${f.copyExecutor.toLowerCase()}-${f.followId}-${k.toLowerCase()}`;
    const c = await indexedCopy(id);
    if (!c) continue;
    if (!c.callbackTx || c.status == null) return { reactiveTx: c.reactiveTx, copy: null };
    return {
      reactiveTx: c.reactiveTx,
      copy: {
        id,
        callbackTx: c.callbackTx,
        callbackMs: Number(c.callbackTimeMs ?? 0),
        latencyMs: c.latencyMs != null ? Number(c.latencyMs) : c.callbackTimeMs && originMs != null ? Number(c.callbackTimeMs) - originMs : null,
        status: c.status,
        reason: c.reason ?? 0,
        spent: c.spent ?? "0",
        got: c.got ?? "0",
      },
    };
  }
  return { reactiveTx: null, copy: null };
}

/** A trade as it stands: the Copier's reaction on Lasna once there, and (with `owner`) that follower's copy, found by
 *  its CopyDone on Base Sepolia under the trade's event key. */
export async function tradeOf(id: number, owner: Address | null): Promise<{ trade: TradeRow; reactiveTx: Hex | null; copy: CopyOf } | null> {
  const sql = await ledger();
  if (!sql) return null;
  const [raw] = await sql`select * from try_ledger.trades where id = ${id}`;
  if (!raw) return null;
  const trade = toRow(raw as Raw);
  const leader = leaderAddress();
  if (!trade.tx || !trade.block || !leader || !base.copyExecutor || !testnet.reactive.copier) return { trade, reactiveTx: null, copy: null };
  const keys = await eventKeys(trade.tx, leader).catch(() => [] as Hex[]);
  if (!keys.length) return { trade, reactiveTx: null, copy: null };
  const head = await lasna.getBlockNumber().catch(() => null);
  // Lasna makes about a block a second: look back as far as the trade is old (plus margin), within what its RPC
  // answers whole (a 50,000-block range came back cut short; 10,000 is safe)
  const back = BigInt(Math.min(10_000, Math.ceil((Date.now() - trade.at) / 1000) + 300));
  const [sent, done] = await Promise.all([
    head ? lasna.getLogs({ address: testnet.reactive.copier, event: COPY_SENT, args: { chainId: BigInt(base.id), eventKey: keys }, fromBlock: head - back, toBlock: head }).catch(() => []) : [],
    owner ? pub.getLogs({ address: base.copyExecutor, event: COPY_DONE, args: { eventKey: keys, owner }, fromBlock: BigInt(trade.block), toBlock: "latest" }).catch(() => []) : [],
  ]);
  let reactiveTx: Hex | null = sent[0]?.transactionHash ?? null;
  const l = done[0];
  if (!l) {
    // nothing in range: an older trade is past what the RPCs answer, and the indexer has it
    if (owner && (!reactiveTx || Date.now() - trade.at > 5 * 60_000)) {
      const old = await indexedCopyOf(keys, owner, leader, trade.originMs).catch(() => null);
      if (old && (old.copy || old.reactiveTx)) return { trade, reactiveTx: old.reactiveTx ?? reactiveTx, copy: old.copy };
    }
    return { trade, reactiveTx, copy: null };
  }
  // the indexer's copy id (apps/indexer `copyKey`): the proof sheet opens it as ?action=copy:<id>
  const copyId = `${base.id}-${base.copyExecutor.toLowerCase()}-${l.args.followId}-${l.args.eventKey!.toLowerCase()}`;
  // an older trade's reaction is past that window: a landed copy was reacted to, and the indexer has the hash
  if (!reactiveTx) reactiveTx = (await indexedCopy(copyId))?.reactiveTx ?? null;
  const ms = await blockMs(l.blockNumber);
  return {
    trade,
    reactiveTx,
    copy: {
      id: copyId,
      callbackTx: l.transactionHash,
      callbackMs: ms,
      latencyMs: trade.originMs != null ? ms - trade.originMs : null,
      status: l.args.status!,
      reason: l.args.reason!,
      spent: String(l.args.spent),
      got: String(l.args.got),
    },
  };
}
