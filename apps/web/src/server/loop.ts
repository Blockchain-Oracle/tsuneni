// The landing's one-tap live loop (Testnet only, server only). A press moves the loop pool's price past its position's
// far edge with the PriceMover: the loop key pays the gas, the mover's reserve pays the swap. That swap is the origin:
// the Watcher on Lasna reacts to it and calls back the Executor on Base Sepolia, which re-ranges the demo wallet's
// position there (the Keep-in-range rule moves to the new position and re-arms). The press is server-operated; the rule
// it sets off runs on-chain without any server.
//
// Limits, all checked here under one lock: one press in flight, a cooldown between presses, a daily cap that never
// exceeds what the rule may still do today (its on-chain maxPerDay), a per-IP cap, and a floor on the Watcher's fuel.
// The three transactions are found on-chain (the Executor's Ack on Base, the Watcher's Requested on Lasna), so a slow
// indexer never hides a press.
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { priceMoverAbi } from "@tsuneni/shared/abis/priceMover";
import { watcherAbi } from "@tsuneni/shared/abis/watcher";
import { type Hex, createPublicClient, createWalletClient, http, parseAbiItem, parseEther, parseEventLogs, toHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia, reactiveTestnet } from "viem/chains";
import { parseAbi } from "viem";
import { LIVE_LOOP, testnet } from "@/modes/testnet";
import { ledger } from "./try/db";

export const LOOP_LIMITS = {
  /** seconds between presses (the Watcher mirrors the carried rule well within it) */
  cooldownS: 45,
  /** presses a day in all (UTC); never more than the rule may still do today. A press costs the Watcher ≈ 0.077 lREACT
   *  (measured 2026-12-03: the swap, the Ack, the charge and the rule carried to the new position) */
  perDay: 12,
  /** presses a day per IP */
  perIpPerDay: 4,
  /** the Watcher keeps at least this much lREACT for everyone's rules */
  minFuel: parseEther("0.4"),
  /** a press with no callback after this long is shown as slow (still checked on later reads) */
  slowS: 60,
} as const;

const base = testnet.chains.base;
const pub = createPublicClient({ chain: baseSepolia, transport: http(base.rpc) });
const lasna = createPublicClient({ chain: reactiveTestnet, transport: http(reactiveTestnet.rpcUrls.default.http[0]) });
// lib/chain is the browser's (it reaches the wallet config): the two reads this needs, here
const positionManagerAbi = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "function getPoolAndPositionInfo(uint256 tokenId) view returns (PoolKey poolKey, uint256 info)",
]);
/** PositionInfo packs, from the lowest bit: 8 bits hasSubscriber · 24 tickLower · 24 tickUpper (v4-periphery). */
function decodePositionInfo(info: bigint) {
  const int24 = (v: bigint) => {
    const n = Number(v & 0xffffffn);
    return n >= 0x800000 ? n - 0x1000000 : n;
  };
  return { tickLower: int24(info >> 8n), tickUpper: int24(info >> 32n) };
}
const ACK = parseAbiItem("event Ack(uint64 indexed requestId, uint256 indexed ruleId, uint8 status, uint8 reason, uint256 tokenId)");
const REQUESTED = parseAbiItem("event Requested(uint256 indexed chainId, uint256 indexed ruleId, uint64 indexed requestId, uint256 tokenId, int24 tick, uint48 crossedAt)");

export type LoopRow = {
  id: number;
  status: "sending" | "sent" | "done" | "failed" | "slow";
  at: number;
  tx: Hex | null;
  originMs: number | null;
  fromTick: number | null;
  toTick: number | null;
  reactiveTx: Hex | null;
  callbackTx: Hex | null;
  callbackMs: number | null;
  latencyMs: number | null;
  /** the callback's outcome: 0 done · 1 skipped · 2 failed */
  outcome: number | null;
  error: string | null;
};

export type LoopState = {
  /** ready · busy (a press in flight) · cooldown · capped (today's presses used) · low-fuel · off (not set up, or the rule isn't active) */
  state: "ready" | "busy" | "cooldown" | "capped" | "low-fuel" | "off";
  nextAt: number | null;
  usedToday: number;
  cap: number;
  last: LoopRow | null;
};

type Raw = Record<string, unknown>;
const num = (x: unknown) => (x == null ? null : Number(x));
function toRow(r: Raw): LoopRow {
  return {
    id: Number(r.id),
    status: r.status as LoopRow["status"],
    at: new Date(r.created_at as string).getTime(),
    tx: (r.tx as Hex) ?? null,
    originMs: num(r.origin_ms),
    fromTick: num(r.from_tick),
    toTick: num(r.to_tick),
    reactiveTx: (r.reactive_tx as Hex) ?? null,
    callbackTx: (r.callback_tx as Hex) ?? null,
    callbackMs: num(r.callback_ms),
    latencyMs: num(r.latency_ms),
    outcome: num(r.outcome),
    error: (r.error as string) ?? null,
  };
}

/** A Base Sepolia block's time in ms (it reports `timestampMs`; 200 ms blocks). */
async function blockMs(n: bigint): Promise<number> {
  const b = (await pub.request({ method: "eth_getBlockByNumber", params: [toHex(n), false] })) as { timestamp: Hex; timestampMs?: Hex };
  return b.timestampMs ? Number(BigInt(b.timestampMs)) : Number(BigInt(b.timestamp)) * 1000;
}

/** The rule's position now, its range, and how many times the Watcher let it act today (its own daily cap). */
async function ruleNow() {
  if (!LIVE_LOOP) return null;
  const [, , , v] = (await pub.readContract({ address: base.executor, abi: executorAbi, functionName: "getRule", args: [LIVE_LOOP.ruleId] })) as unknown as [
    unknown, unknown, unknown, { status: number; tokenId: bigint; maxPerDay: number },
  ];
  const [, info] = await pub.readContract({ address: base.positionManager, abi: positionManagerAbi, functionName: "getPoolAndPositionInfo", args: [v.tokenId] });
  const { tickLower, tickUpper } = decodePositionInfo(info);
  const m = (await lasna.readContract({ address: testnet.reactive.watcher, abi: watcherAbi, functionName: "rule", args: [BigInt(base.id), LIVE_LOOP.ruleId] })) as {
    doneToday: number; day: number; listed: boolean; maxPerDay: number;
  };
  const today = Math.floor(Date.now() / 86_400_000);
  const doneToday = m.day === today ? m.doneToday : 0;
  return { status: v.status, tokenId: v.tokenId, lower: tickLower, upper: tickUpper, listed: m.listed, left: Math.max(0, (m.maxPerDay || v.maxPerDay) - doneToday) };
}

async function poolTick(): Promise<number> {
  const [, tick] = await pub.readContract({
    address: base.stateView,
    abi: [{ type: "function", name: "getSlot0", stateMutability: "view", inputs: [{ type: "bytes32" }], outputs: [{ type: "uint160" }, { type: "int24" }, { type: "uint24" }, { type: "uint24" }] }] as const,
    functionName: "getSlot0",
    args: [LIVE_LOOP!.poolId],
  });
  return tick;
}

/** Where to send the price: two spacings past the edge the price is furthest from (so it leaves the range for sure). */
function targetOf(tick: number, lower: number, upper: number, spacing: number, home: number): number {
  if (tick < lower) return upper + 2 * spacing;
  if (tick >= upper) return lower - 2 * spacing;
  // in range (the first press): go back toward where the loop started
  return tick >= home ? lower - 2 * spacing : upper + 2 * spacing;
}

/** Today's state and the latest press, for the landing's card (kept 4 s: every visitor's card asks, and Lasna's RPC
 *  has refused bursts). */
let cached: { at: number; value: LoopState } | null = null;
export async function loopState(fresh = false): Promise<LoopState> {
  if (!fresh && cached && Date.now() - cached.at < 4_000) return cached.value;
  const value = await readState();
  cached = { at: Date.now(), value };
  return value;
}

async function readState(): Promise<LoopState> {
  const sql = await ledger();
  const empty = { nextAt: null, usedToday: 0, cap: LOOP_LIMITS.perDay, last: null };
  if (!sql || !LIVE_LOOP || !process.env.LOOP_KEY) return { state: "off", ...empty };
  const [lastRaw] = await sql`select * from try_ledger.loops where status <> 'failed' or created_at > now() - interval '10 minutes' order by id desc limit 1`;
  const [{ n }] = await sql`select count(*)::int as n from try_ledger.loops where day = (now() at time zone 'utc')::date and status <> 'failed'`;
  let last = lastRaw ? toRow(lastRaw as Raw) : null;
  if (last && (last.status === "sent" || last.status === "slow" || (last.status === "done" && !last.reactiveTx))) last = await settle(last.id);
  const [rule, fuel] = await Promise.all([ruleNow().catch(() => null), lasna.getBalance({ address: testnet.reactive.watcher }).catch(() => null)]);
  const cap = Math.min(LOOP_LIMITS.perDay, n + (rule?.left ?? 0));
  const common = { usedToday: n, cap, last };
  if (!rule || rule.status !== 1 || !rule.listed) return { state: "off", nextAt: null, ...common };
  if (fuel != null && fuel < LOOP_LIMITS.minFuel) return { state: "low-fuel", nextAt: null, ...common };
  if (n >= cap) return { state: "capped", nextAt: null, ...common };
  if (last && (last.status === "sending" || last.status === "sent")) return { state: "busy", nextAt: null, ...common };
  const nextAt = last ? last.at + LOOP_LIMITS.cooldownS * 1000 : 0;
  if (nextAt > Date.now()) return { state: "cooldown", nextAt, ...common };
  return { state: "ready", nextAt: null, ...common };
}

export type FireResult = { ok: true; loop: LoopRow } | { ok: false; condition: LoopState["state"] | "ip-capped" | "failed"; state?: LoopState; error?: string };

/** One press: checked and reserved under a lock, then the move is sent and its origin recorded. */
export async function fireLoop(ip: string): Promise<FireResult> {
  const sql = await ledger();
  const key = process.env.LOOP_KEY;
  if (!sql || !LIVE_LOOP || !key) return { ok: false, condition: "off" };
  const st = await loopState(true);
  if (st.state !== "ready") return { ok: false, condition: st.state, state: st };
  const rule = await ruleNow();
  if (!rule) return { ok: false, condition: "off" };

  // reserve the press: the same checks again under the lock (two presses at once can't both pass)
  const reserved = await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('tsuneni-loop'))`;
    const [last] = await tx`select status, created_at from try_ledger.loops where status <> 'failed' order by id desc limit 1`;
    if (last && (last.status === "sending" || last.status === "sent")) return { error: "busy" as const };
    if (last && Date.now() - new Date(last.created_at as string).getTime() < LOOP_LIMITS.cooldownS * 1000) return { error: "cooldown" as const };
    const [{ n }] = await tx`select count(*)::int as n from try_ledger.loops where day = (now() at time zone 'utc')::date and status <> 'failed'`;
    if (n >= st.cap) return { error: "capped" as const };
    const [{ m }] = await tx`select count(*)::int as m from try_ledger.loops where day = (now() at time zone 'utc')::date and ip = ${ip} and status <> 'failed'`;
    if (m >= LOOP_LIMITS.perIpPerDay) return { error: "ip-capped" as const };
    const [row] = await tx`insert into try_ledger.loops (ip) values (${ip}) returning id`;
    return { id: Number(row!.id), error: null };
  });
  if (reserved.error) return { ok: false, condition: reserved.error };

  const fail = async (e: unknown) => {
    const msg = (e instanceof Error ? e.message : String(e)).split("\n")[0]!.slice(0, 200);
    await sql`update try_ledger.loops set status = 'failed', error = ${msg}, updated_at = now() where id = ${reserved.id}`;
    return { ok: false as const, condition: "failed" as const, error: msg };
  };
  try {
    const tick = await poolTick();
    const target = targetOf(tick, rule.lower, rule.upper, LIVE_LOOP.key.tickSpacing, LIVE_LOOP.home);
    const account = privateKeyToAccount(key as Hex);
    const wallet = createWalletClient({ account, chain: baseSepolia, transport: http(base.rpc) });
    if (!base.priceMover) throw new Error("No PriceMover on Base Sepolia.");
    const call = { address: base.priceMover, abi: priceMoverAbi, functionName: "moveTo", args: [LIVE_LOOP.key, target] } as const;
    // a dry run first: a move that would revert (reserve, step limit) never goes out
    const { request } = await pub.simulateContract({ ...call, account });
    const hash = await wallet.writeContract(request);
    await sql`update try_ledger.loops set tx = ${hash}, from_tick = ${tick}, to_tick = ${target}, updated_at = now() where id = ${reserved.id}`;
    const receipt = await pub.waitForTransactionReceipt({ hash, timeout: 30_000 });
    if (receipt.status !== "success") return await fail(new Error("The move reverted on Base Sepolia."));
    const moved = parseEventLogs({ abi: priceMoverAbi, logs: receipt.logs, eventName: "Moved" })[0] as unknown as { args: { toTick: number } } | undefined;
    const originMs = await blockMs(receipt.blockNumber);
    const [row] = await sql`update try_ledger.loops set status = 'sent', block = ${receipt.blockNumber.toString()}, origin_ms = ${originMs},
      to_tick = ${moved?.args.toTick ?? target}, updated_at = now() where id = ${reserved.id} returning *`;
    cached = null;
    return { ok: true, loop: toRow(row as Raw) };
  } catch (e) {
    return await fail(e);
  }
}

/** A press as it stands: its callback and Reactive transaction looked up on-chain until found. */
export async function settle(id: number): Promise<LoopRow | null> {
  const sql = await ledger();
  if (!sql || !LIVE_LOOP) return null;
  const [raw] = await sql`select * from try_ledger.loops where id = ${id}`;
  if (!raw) return null;
  const row = raw as Raw;
  // a press settled while Lasna's logs couldn't be read has its callback but not its reaction: look again for a while
  if (row.status === "done" && !row.reactive_tx && row.request_id != null && Date.now() - new Date(row.created_at as string).getTime() < 2 * 3_600_000) {
    const tx = await requestTx(BigInt(row.request_id as string));
    if (!tx) return toRow(row);
    const [r] = await sql`update try_ledger.loops set reactive_tx = ${tx}, updated_at = now() where id = ${id} returning *`;
    return toRow(r as Raw);
  }
  if ((row.status !== "sent" && row.status !== "slow") || row.block == null) return toRow(row);
  const from = BigInt(row.block as string);
  // presses are one at a time, and each moves the price past the rule's trigger once: the first Ack after the move is
  // this press's callback
  const acks = await pub.getLogs({ address: base.executor, event: ACK, args: { ruleId: LIVE_LOOP.ruleId }, fromBlock: from, toBlock: "latest" }).catch(() => []);
  const ack = acks.find((l) => l.args.requestId !== 0n);
  if (!ack) {
    // the Watcher's reaction usually lands a moment before the callback: show it as soon as it's there (the only
    // request for this rule since the move, as presses are one at a time)
    if (!row.reactive_tx && row.origin_ms != null) {
      const head = await lasna.getBlockNumber().catch(() => null);
      const reqs = head
        ? await lasna
            .getLogs({ address: testnet.reactive.watcher, event: REQUESTED, args: { chainId: BigInt(base.id), ruleId: LIVE_LOOP.ruleId }, fromBlock: head - 120n, toBlock: head })
            .catch(() => [])
        : [];
      const after = [];
      for (const l of reqs.slice(-3)) {
        const b = await lasna.getBlock({ blockNumber: l.blockNumber }).catch(() => null);
        if (b && Number(b.timestamp) * 1000 >= Number(row.origin_ms) - 1_000) after.push(l);
      }
      if (after[0]) {
        const [r] = await sql`update try_ledger.loops set reactive_tx = ${after[0].transactionHash}, updated_at = now() where id = ${id} returning *`;
        Object.assign(row, r);
      }
    }
    const age = Date.now() - new Date(row.created_at as string).getTime();
    if (row.status === "sent" && age > LOOP_LIMITS.slowS * 1000) {
      const [r] = await sql`update try_ledger.loops set status = 'slow', updated_at = now() where id = ${id} returning *`;
      return toRow(r as Raw);
    }
    return toRow(row);
  }
  const callbackMs = await blockMs(ack.blockNumber);
  // the request this callback answers; a Lasna read that fails keeps the reaction already found (never null over it)
  const reactive = (await requestTx(ack.args.requestId!)) ?? ((row.reactive_tx as Hex | null) || null);
  const [r] = await sql`update try_ledger.loops set status = 'done', callback_tx = ${ack.transactionHash}, callback_ms = ${callbackMs},
    latency_ms = ${callbackMs - Number(row.origin_ms)}, request_id = ${ack.args.requestId!.toString()}, outcome = ${ack.args.status ?? null},
    reactive_tx = ${reactive}, updated_at = now() where id = ${id} returning *`;
  return toRow(r as Raw);
}

/** The Watcher's request on Lasna for the loop rule's callback `requestId` (its Reactive transaction); null when Lasna
 *  can't be read right now. */
async function requestTx(requestId: bigint): Promise<Hex | null> {
  if (!LIVE_LOOP) return null;
  const head = await lasna.getBlockNumber().catch(() => null);
  if (head == null) return null;
  const logs = await lasna
    .getLogs({ address: testnet.reactive.watcher, event: REQUESTED, args: { chainId: BigInt(base.id), ruleId: LIVE_LOOP.ruleId, requestId }, fromBlock: head - 3_000n, toBlock: head })
    .catch(() => []);
  return logs[0]?.transactionHash ?? null;
}
