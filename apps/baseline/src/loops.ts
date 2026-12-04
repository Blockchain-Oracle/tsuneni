// The evidence pack's live loops: many real ones, of every kind, on both chains, each through the whole path.
//
// Each loop opens a fresh small position on a chain's bench pool with one rule (Executor.openWithRules, the app's own
// path), moves the bench price past the rule's trigger with the PriceMover (the origin), and waits for the Executor's
// Ack (the callback); the Watcher's Requested on Lasna is the reaction between them. One loop at a time, so each
// price move sets off only its own rule. On these pools USDC is currency0, so a rising tick is ETH falling: a stop-loss
// is ABOVE a tick, a take-profit BELOW, and a trailing stop tracks the lowest tick (trail < 0). Before each loop, a bench
// whose price drifted near the edge of its seeded liquidity is moved back to the middle (outside it, a token order
// fills nothing); a loop's rule that didn't act is deleted, so it can't fire into the next loop.
//
//   PLAN="base:stop:5,base:tp:5,uni:stop:5,cross:stop:3,base:trail:3,base:order:3,uni:keep:5" node src/loops.ts
//
// Rows are appended to packages/shared/latency/testnet-loops.json (one per loop, misses included). Stops when the
// Watcher's lREACT falls under MIN_FUEL (default 0.5), keeping the rest for judges' rules.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Address, type Hex, createPublicClient, createWalletClient, http, parseAbi, parseAbiItem, parseEther, parseEventLogs, toHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia, unichainSepolia } from "viem/chains";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const book = JSON.parse(readFileSync(join(root, "packages/shared/addresses/testnet.json"), "utf8"));
// the Executor's ABI with its libraries' events (RuleSaved is emitted by RuleBook)
const executorAbi = [
  ...JSON.parse(readFileSync(join(root, "contracts/out/Executor.sol/Executor.json"), "utf8")).abi,
  ...JSON.parse(readFileSync(join(root, "contracts/out/RuleBook.sol/RuleBook.json"), "utf8")).abi.filter((x: { type: string }) => x.type === "event"),
];
const watcherAbi = JSON.parse(readFileSync(join(root, "contracts/out/Watcher.sol/Watcher.json"), "utf8")).abi;
const OUT = join(root, "packages/shared/latency/testnet-loops.json");
const MIN_FUEL = parseEther(process.env.MIN_FUEL ?? "0.5");

const key = `0x${readFileSync(join(homedir(), ".secrets/tsuneni/testnet-deployer.key"), "utf8").trim().replace(/^0x/, "")}` as Hex;
const account = privateKeyToAccount(key);
const lasna = createPublicClient({ transport: http("https://lasna-rpc.rnk.dev") });

type Side = "base" | "uni";
const CH = {
  base: { chain: baseSepolia, rpc: "https://base-sepolia-rpc.publicnode.com", cfg: book.baseSepolia, ms: true, fees: {} },
  uni: { chain: unichainSepolia, rpc: "https://sepolia.unichain.org", cfg: book.unichainSepolia, ms: false, fees: { maxFeePerGas: 6_000_000n, maxPriorityFeePerGas: 2_000_000n } },
} as const;
const pub = { base: createPublicClient({ chain: baseSepolia, transport: http(CH.base.rpc) }), uni: createPublicClient({ chain: unichainSepolia, transport: http(CH.uni.rpc) }) };
const wal = { base: createWalletClient({ account, chain: baseSepolia, transport: http(CH.base.rpc) }), uni: createWalletClient({ account, chain: unichainSepolia, transport: http(CH.uni.rpc) }) };

const mover = parseAbi(["function moveTo((address,address,uint24,int24,address),int24) returns (int24)", "function maxStep() view returns (int24)", "event Moved(bytes32 indexed poolId, int24 fromTick, int24 toTick, int24 targetTick, address indexed by)"]);
const stateView = parseAbi(["function getSlot0(bytes32) view returns (uint160, int24, uint24, uint24)"]);
const STATE_VIEW = { base: "0x571291b572ed32ce6751a2cb2486ebee8defb9b4", uni: "0xc199f1072a74d4e905aba1a84d9a45e2546b6222" } as const;
const ACK = parseAbiItem("event Ack(uint64 indexed requestId, uint256 indexed ruleId, uint8 status, uint8 reason, uint256 tokenId)");
const REQUESTED = parseAbiItem("event Requested(uint256 indexed chainId, uint256 indexed ruleId, uint64 indexed requestId, uint256 tokenId, int24 tick, uint48 crossedAt)");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ZERO32 = `0x${"0".repeat(64)}` as Hex;
const ZERO = "0x0000000000000000000000000000000000000000" as Address;

const bench = (s: Side) => {
  const b = CH[s].cfg.bench;
  return { id: b.poolId as Hex, key: [b.currency0, b.currency1, b.fee, b.tickSpacing, b.hooks] as const, obj: { currency0: b.currency0, currency1: b.currency1, fee: b.fee, tickSpacing: b.tickSpacing, hooks: b.hooks }, spacing: b.tickSpacing as number };
};
async function tickOf(s: Side): Promise<number> {
  const [, t] = await pub[s].readContract({ address: STATE_VIEW[s], abi: stateView, functionName: "getSlot0", args: [bench(s).id] });
  return t;
}
async function blockMs(s: Side, n: bigint): Promise<number> {
  // a public RPC can answer null for a block another of its nodes just gave a receipt in: ask again for a while
  for (let i = 0; i < 30; i++) {
    const b = (await pub[s].request({ method: "eth_getBlockByNumber", params: [toHex(n), false] }).catch(() => null)) as { timestamp: Hex; timestampMs?: Hex } | null;
    if (b) return b.timestampMs ? Number(BigInt(b.timestampMs)) : Number(BigInt(b.timestamp)) * 1000;
    await sleep(500);
  }
  throw new Error(`block ${n} on ${s} not served`);
}
async function move(s: Side, target: number) {
  const hash = await wal[s].writeContract({ address: CH[s].cfg.priceMover, abi: mover, functionName: "moveTo", args: [bench(s).key, target], ...CH[s].fees });
  const r = await pub[s].waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`move reverted on ${s}`);
  return { hash, block: r.blockNumber };
}

/**
 * Bring a bench back inside its seeded liquidity (SeedBench's one wide position: `lower`/`upper` in the book) before a
 * loop saves its rule. The plan's moves don't cancel out (stop, cross, trail and order loops move the price up,
 * take-profits down: about +1,300 ticks per full plan on Base), and past the position's edge a move swaps nothing and a
 * token order has nothing to fill against. It runs while no rule of ours watches the bench, so it sets nothing off and
 * the Watcher (unsubscribed from a pool with no live rule) spends no lREACT on it.
 */
async function recentre(s: Side) {
  const b = CH[s].cfg.bench;
  if (typeof b.lower !== "number" || typeof b.upper !== "number") return; // an older book: no seeded range recorded
  const sp = bench(s).spacing;
  const margin = 8 * sp; // a loop moves the price at most d + 2 spacings = 7 spacings from where it starts
  let t = await tickOf(s);
  if (t >= b.lower + margin && t <= b.upper - margin) return;
  const mid = Math.round((b.lower + b.upper) / 2 / sp) * sp;
  const step = Number(await pub[s].readContract({ address: CH[s].cfg.priceMover, abi: mover, functionName: "maxStep" }));
  console.log(`${s} bench at ${t}, outside ${b.lower + margin}..${b.upper - margin}: back to ${mid}`);
  for (let i = 0; i < 4 && t !== mid; i++) {
    await move(s, Math.abs(mid - t) > step ? t + Math.sign(mid - t) * step : mid);
    t = await tickOf(s);
  }
}

/** Delete a loop's rule that is still armed (no callback, or skipped: from generation 5 a token order that found
 *  nothing to fill stays armed), so a later loop's move can't set it off. */
async function retire(s: Side, ruleId: bigint) {
  const { request } = await pub[s].simulateContract({ account, address: CH[s].cfg.executor, abi: executorAbi, functionName: "deleteRules", args: [[ruleId]], ...CH[s].fees });
  await pub[s].waitForTransactionReceipt({ hash: await wal[s].writeContract(request as never) });
}

function rule(over: Record<string, unknown>) {
  return {
    trigger: 0, action: 0, payout: 0, options: 0, slippageBps: 300, maxPerDay: 0, interval: 0, expiresAt: 0,
    below: 0, above: 0, trail: 0, buffer: 0, maxDrift: 600, tokenId: 0n, triggerChainId: 0n, triggerPool: ZERO32,
    orderPool: { currency0: ZERO, currency1: ZERO, fee: 0, tickSpacing: 0, hooks: ZERO }, tokenIn: ZERO, amount: 0n,
    limit: 0n, minFees: 0n, nextIndex: 0, destChainId: 0n, moveId: ZERO32, maxFeeBps: 0, targetBps: 0, driftBps: 0,
    wait: 0, maxGasPrice: 0n,
    // generation 5: no ladder share, fees edge or second pool
    shareBps: 0, feeEdgeBps: 0, agreeTicks: 0, checkKey: { currency0: ZERO, currency1: ZERO, fee: 0, tickSpacing: 0, hooks: ZERO },
    ...over,
  };
}
const noPermits = { nftDeadline: 0n, nftNonce: 0n, nftSig: "0x" as Hex, batch: { details: [], spender: account.address, sigDeadline: 0n }, batchSig: "0x" as Hex };

/** Open a small position around the price on a chain's bench with the given rules; returns the new rule ids. */
async function openWith(s: Side, rules: ReturnType<typeof rule>[]) {
  const t = await tickOf(s);
  const sp = bench(s).spacing;
  const mid = Math.floor(t / sp) * sp;
  const o = { key: bench(s).obj, lower: mid - 4 * sp, upper: mid + 4 * sp, amount0: 50_000n, amount1: 20_000_000_000_000n, swap: false, slippageBps: 300, expectedTick: t, maxDrift: 600 };
  const exec = CH[s].cfg.executor as Address;
  const { request } = await pub[s].simulateContract({ account, address: exec, abi: executorAbi, functionName: "openWithRules", args: [o, rules, noPermits], ...CH[s].fees });
  const hash = await wal[s].writeContract({ ...request, gas: (request.gas ?? 2_500_000n) * 2n } as never);
  const r = await pub[s].waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`openWithRules reverted on ${s}`);
  const ids = parseEventLogs({ abi: executorAbi, logs: r.logs, eventName: "RuleSaved" }).map((l) => (l as unknown as { args: { ruleId: bigint } }).args.ruleId);
  return { ids, tick: t };
}
async function orderRule(s: Side, rules: ReturnType<typeof rule>[]) {
  const exec = CH[s].cfg.executor as Address;
  const { request } = await pub[s].simulateContract({ account, address: exec, abi: executorAbi, functionName: "createRules", args: [rules, noPermits], ...CH[s].fees });
  const hash = await wal[s].writeContract({ ...request, gas: (request.gas ?? 1_000_000n) * 2n } as never);
  const r = await pub[s].waitForTransactionReceipt({ hash });
  const ids = parseEventLogs({ abi: executorAbi, logs: r.logs, eventName: "RuleSaved" }).map((l) => (l as unknown as { args: { ruleId: bigint } }).args.ruleId);
  return ids;
}

/** Wait until the Watcher lists a rule (it reacts to the save), so the move that follows is what fires it. */
async function listed(s: Side, ruleId: bigint) {
  for (let i = 0; i < 30; i++) {
    const m = (await lasna.readContract({ address: book.lasna.watcher, abi: watcherAbi, functionName: "rule", args: [BigInt(CH[s].chain.id), ruleId] }).catch(() => null)) as { listed: boolean } | null;
    if (m?.listed) return true;
    await sleep(2000);
  }
  return false;
}

/** The callback for a rule after a block, and the Watcher's reaction that requested it. */
async function outcome(s: Side, ruleId: bigint, fromBlock: bigint) {
  for (let i = 0; i < 45; i++) {
    const acks = await pub[s].getLogs({ address: CH[s].cfg.executor, event: ACK, args: { ruleId }, fromBlock, toBlock: "latest" }).catch(() => []);
    const a = acks.find((l) => l.args.requestId !== 0n);
    if (a) {
      const head = await lasna.getBlockNumber();
      const req = await lasna.getLogs({ address: book.lasna.watcher, event: REQUESTED, args: { chainId: BigInt(CH[s].chain.id), ruleId, requestId: a.args.requestId }, fromBlock: head - 2_000n, toBlock: head }).catch(() => []);
      return { callbackTx: a.transactionHash, callbackBlock: a.blockNumber, status: a.args.status!, reason: a.args.reason!, reactiveTx: req[0]?.transactionHash ?? null, requestId: a.args.requestId!.toString() };
    }
    await sleep(1000);
  }
  return null;
}

type Row = Record<string, unknown>;
const rows: Row[] = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")).rows ?? [] : [];
function save() {
  const done = rows.filter((r) => r.status === 0 && typeof r.latencyMs === "number");
  const groups = new Map<string, number[]>();
  for (const r of done) {
    const k = `${r.kind} · ${r.originChain}→${r.actionChain}`;
    groups.set(k, [...(groups.get(k) ?? []), r.latencyMs as number]);
  }
  const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil((p / 100) * xs.length) - 1)];
  const summary = [...groups.entries()].map(([k, xs]) => ({ group: k, loops: xs.length, medianMs: pct(xs, 50), p90Ms: pct(xs, 90) }));
  writeFileSync(
    OUT,
    `${JSON.stringify(
      {
        method:
          "Each loop opens a fresh position on its chain's bench pool with one rule (Executor.openWithRules), moves the bench price past the trigger with the PriceMover (origin), and waits for the Executor's Ack (callback); the Watcher's Requested on Lasna is the reaction. Latency = callback block time − origin block time: milliseconds on Base Sepolia (timestampMs), whole seconds when an end is on Unichain Sepolia. Misses and skips are kept.",
        updatedAt: new Date().toISOString(),
        loops: rows.length,
        done: done.length,
        summary,
        rows,
      },
      (_, v) => (typeof v === "bigint" ? v.toString() : v),
      2,
    )}\n`,
  );
}

async function fuelOk() {
  const b = await lasna.getBalance({ address: book.lasna.watcher });
  if (b < MIN_FUEL) console.log(`Watcher at ${Number(b) / 1e18} lREACT: stopping to keep fuel for everyone's rules`);
  return b >= MIN_FUEL;
}

/** One loop of a kind; `s` is the action chain (cross: the origin is Base, the action Unichain). */
async function loop(kind: string, s: Side) {
  const sp = bench(s).spacing;
  const d = 5 * sp; // ≈ 1.2 % away
  const origin: Side = kind === "cross" ? "base" : s;
  await recentre(origin);
  const t0 = await tickOf(origin);
  let ruleId: bigint;
  let firstTarget: number | null = null;
  let target: number;
  if (kind === "stop") {
    ruleId = (await openWith(s, [rule({ trigger: 3, action: 2, above: t0 + d })])).ids[0]!;
    target = t0 + d + 2 * sp;
  } else if (kind === "tp") {
    ruleId = (await openWith(s, [rule({ trigger: 2, action: 2, below: t0 - d })])).ids[0]!;
    target = t0 - d - 2 * sp;
  } else if (kind === "trail") {
    // a trailing stop: it tracks ETH's best (the lowest tick) and exits when ETH falls d from it
    ruleId = (await openWith(s, [rule({ trigger: 5, action: 2, trail: -d })])).ids[0]!;
    firstTarget = t0 - 3 * sp; // ETH rises a little: a new best
    target = t0 - 3 * sp + d + 2 * sp; // then falls past the trail
  } else if (kind === "cross") {
    const bb = bench("base");
    ruleId = (await openWith("uni", [rule({ trigger: 3, action: 2, above: t0 + 5 * bb.spacing, triggerChainId: 84532n, triggerPool: bb.id })])).ids[0]!;
    target = t0 + 5 * bb.spacing + 2 * bb.spacing;
  } else if (kind === "order") {
    // sell 0.01 USDC for WETH when ETH falls: pulled through Permit2 when it fires
    ruleId = (await orderRule(s, [rule({ trigger: 3, action: 5, above: t0 + d, orderPool: bench(s).obj, tokenIn: bench(s).obj.currency0, amount: 10_000n, limit: 10_000n })]))[0]!;
    target = t0 + d + 2 * sp;
  } else throw new Error(`unknown kind ${kind}`);

  if (!(await listed(s, ruleId))) {
    rows.push({ kind, originChain: origin, actionChain: s, ruleId: ruleId.toString(), status: null, note: "not listed in 60 s", at: new Date().toISOString() });
    await retire(s, ruleId).catch(() => {});
    return;
  }
  if (firstTarget != null) {
    await move(origin, firstTarget);
    await sleep(4000); // the Watcher sees the new best
  }
  // the action chain's block before the move (cross-chain: the callback lands on the other chain)
  const from = s === origin ? null : await pub[s].getBlockNumber();
  const m = await move(origin, target);
  const originMs = await blockMs(origin, m.block);
  const o = await outcome(s, ruleId, from ?? m.block);
  const row: Row = {
    kind, originChain: origin, actionChain: s, ruleId: ruleId.toString(), at: new Date().toISOString(),
    originTx: m.hash, originBlock: m.block.toString(), originMs,
    reactiveTx: o?.reactiveTx ?? null, callbackTx: o?.callbackTx ?? null, requestId: o?.requestId ?? null,
    status: o ? o.status : null, reason: o ? o.reason : null,
  };
  if (o) {
    row.callbackMs = await blockMs(s, o.callbackBlock);
    row.latencyMs = (row.callbackMs as number) - originMs;
    row.precision = CH[origin].ms && CH[s].ms ? "ms" : "s";
  }
  rows.push(row);
  console.log(`${kind} ${origin}→${s} rule ${ruleId}: ${o ? `${row.latencyMs} ms (status ${o.status}, reason ${o.reason})` : "no callback in 45 s"}`);
  if (!o || o.status !== 0) await retire(s, ruleId).catch((e) => console.log(`rule ${ruleId} left armed: ${(e instanceof Error ? e.message : String(e)).split("\n")[0]}`));
}

/** Keep in range on a chain's bench: one rule that re-ranges and re-arms; each move past its far edge is one loop. */
async function keepLoops(s: Side, n: number) {
  const sp = bench(s).spacing;
  await recentre(s);
  const { ids } = await openWith(s, [rule({ trigger: 1, action: 1, maxPerDay: 40, options: 0 })]);
  const ruleId = ids[0]!;
  await listed(s, ruleId);
  const posm = parseAbi(["function getPoolAndPositionInfo(uint256) view returns ((address,address,uint24,int24,address), uint256)"]);
  for (let i = 0; i < n && (await fuelOk()); i++) {
    const [, , , v] = (await pub[s].readContract({ address: CH[s].cfg.executor, abi: executorAbi, functionName: "getRule", args: [ruleId] })) as [unknown, unknown, unknown, { tokenId: bigint }];
    const [, info] = await pub[s].readContract({ address: CH[s].cfg.positionManager, abi: posm, functionName: "getPoolAndPositionInfo", args: [v.tokenId] });
    const i24 = (x: bigint) => { const k = Number(x & 0xffffffn); return k >= 0x800000 ? k - 0x1000000 : k; };
    const lower = i24(info >> 8n);
    const upper = i24(info >> 32n);
    const t = await tickOf(s);
    const target = t < lower ? upper + 2 * sp : t >= upper ? lower - 2 * sp : i % 2 ? upper + 2 * sp : lower - 2 * sp;
    const m = await move(s, target);
    const originMs = await blockMs(s, m.block);
    const o = await outcome(s, ruleId, m.block);
    const row: Row = { kind: "keep", originChain: s, actionChain: s, ruleId: ruleId.toString(), at: new Date().toISOString(), originTx: m.hash, originBlock: m.block.toString(), originMs, reactiveTx: o?.reactiveTx ?? null, callbackTx: o?.callbackTx ?? null, requestId: o?.requestId ?? null, status: o ? o.status : null, reason: o ? o.reason : null };
    if (o) {
      row.callbackMs = await blockMs(s, o.callbackBlock);
      row.latencyMs = (row.callbackMs as number) - originMs;
      row.precision = CH[s].ms ? "ms" : "s";
    }
    rows.push(row);
    save();
    console.log(`keep ${s} rule ${ruleId}: ${o ? `${row.latencyMs} ms (status ${o.status})` : "no callback in 45 s"}`);
    await sleep(6000); // the carried rule is mirrored before the next move
  }
  // done: delete it, so the bench's later moves don't set it off
  await retire(s, ruleId);
}

const plan = (process.env.PLAN ?? "base:stop:1").split(",").map((x) => x.split(":")) as [Side | "cross", string, string][];
for (const [where, kind, n] of plan) {
  if (kind === "keep") {
    await keepLoops(where as Side, Number(n)).catch((e) => console.log(`${where}:keep failed: ${(e instanceof Error ? e.message : String(e)).split("\n")[0]}`));
    continue;
  }
  for (let i = 0; i < Number(n); i++) {
    if (!(await fuelOk())) break;
    try {
      await loop(kind === "stop" && where === "cross" ? "cross" : kind, where === "cross" ? "uni" : (where as Side));
    } catch (e) {
      console.log(`${where}:${kind} failed: ${(e instanceof Error ? e.message : String(e)).split("\n")[0]}`);
      rows.push({ kind, originChain: where, status: null, note: `error: ${(e instanceof Error ? e.message : String(e)).split("\n")[0]!.slice(0, 160)}`, at: new Date().toISOString() });
    }
    save();
    await sleep(3000);
  }
}
save();
console.log(`saved ${OUT}`);
