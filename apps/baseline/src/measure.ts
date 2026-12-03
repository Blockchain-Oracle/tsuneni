// The latency comparison: Reactive (the Watcher) vs a polling bot, on the same swaps.
//
// N matching token orders ("sell a little WETH once the tick falls to level i", i.e. once ETH has risen to it) are
// saved on both Executors: the Reactive one and the bot's own instance. The price then steps down one level at a time;
// each step's swap is the origin of exactly one Reactive order and one bot order. Latency for both = the action's block
// time − the swap's block time (Base Sepolia `timestampMs`). Results: per-sample rows, median and p90 for each side, gas
// for each side, and every skipped or missing sample, written to packages/shared/latency/testnet-baseline.json.
//
// Each order sells WETH, which pushes the tick back up through the band the PriceMover's step just crossed: that swap
// is proof there's liquidity there. Selling USDC instead pushed the tick further down, past where the test pool's
// liquidity ends (the demo's Keep in range re-ranges its position to just above a falling price), so 23 orders filled
// nothing (2026-12-03); before generation 5 each of those still moved the price 3% through the empty band and set off
// the next level's order.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Address, type Hex, decodeEventLog, parseAbi } from "viem";
import { type BotStats, runBot } from "./bot.ts";
import { base, blockTimeMs, book, executorAbi, lasna, pub, sleep, tickOf, wallet, watcherAbi } from "./chain.ts";

const N = Number(process.env.SAMPLES ?? 10);
const STEP = Number(process.env.STEP_TICKS ?? 100); // ticks between levels
const POLL_MS = Number(process.env.POLL_MS ?? 1000);
// NO_BOT=1: the bot is switched off (a keeper that's down): Reactive's orders alone, and no bot action is expected
const NO_BOT = !!process.env.NO_BOT;
const SELL = 500_000_000_000n; // 0.0000005 WETH per order (≈ 0.002 USDC): small, so a fill barely moves the price
const BASE_CHAIN = 84532n;
const PERMIT2 = "0x000000000022D473030F116dDEE9F6B43aC78BA3" as Address;

const deployer = wallet("testnet-deployer.key");
const owner = deployer.account.address;
const mover = parseAbi(["function moveTo((address,address,uint24,int24,address),int24) returns (int24)"]);
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function allowance(address,address) view returns (uint256)", "function approve(address,uint256) returns (bool)"]);
const permit2 = parseAbi(["function allowance(address,address,address) view returns (uint160,uint48,uint48)", "function approve(address,address,uint160,uint48)"]);
const ackEvent = executorAbi.find((x: { type: string; name?: string }) => x.type === "event" && x.name === "Ack");
const key = [base.testPool.currency0, base.testPool.currency1, base.testPool.fee, base.testPool.tickSpacing, base.testPool.hooks] as const;
const WETH = key[1] as Address; // currency1 on the test pool (USDC is currency0)

function order(below: number) {
  return {
    trigger: 2, action: 5, payout: 0, options: 0, slippageBps: 300, maxPerDay: 0, interval: 0, expiresAt: 0,
    below, above: 0, trail: 0, buffer: 0, maxDrift: 600, tokenId: 0n, triggerChainId: 0n,
    triggerPool: `0x${"0".repeat(64)}` as Hex,
    orderPool: { currency0: key[0], currency1: key[1], fee: key[2], tickSpacing: key[3], hooks: key[4] },
    tokenIn: WETH, amount: SELL, limit: SELL, minFees: 0n, nextIndex: 0,
    destChainId: 0n, moveId: `0x${"0".repeat(64)}` as Hex, maxFeeBps: 0, targetBps: 0, driftBps: 0,
    wait: 0, maxGasPrice: 0n, // generation 4: no wait time, no gas ceiling (the bot has neither)
  };
}
const noPermits = {
  nftDeadline: 0n, nftNonce: 0n, nftSig: "0x" as Hex,
  batch: { details: [], spender: owner, sigDeadline: 0n }, batchSig: "0x" as Hex,
};

async function saveOrders(executor: Address, levels: number[]): Promise<Map<number, bigint>> {
  const before = (await pub.readContract({ address: executor, abi: executorAbi, functionName: "rulesOf", args: [owner] })) as bigint[];
  const hash = await deployer.writeContract({
    address: executor, abi: executorAbi, functionName: "createRules", args: [levels.map(order), noPermits],
  });
  await pub.waitForTransactionReceipt({ hash });
  const after = (await pub.readContract({ address: executor, abi: executorAbi, functionName: "rulesOf", args: [owner] })) as bigint[];
  const ids = after.slice(before.length);
  return new Map(levels.map((l, i) => [l, ids[i]]));
}

/** The first Ack for `ruleId` at or after `fromBlock`. */
async function ackFor(executor: Address, ruleId: bigint, fromBlock: bigint) {
  const logs = await pub.getLogs({
    address: executor, event: ackEvent, args: { ruleId }, fromBlock, toBlock: "latest",
  });
  if (!logs.length) return undefined;
  const l = logs[0];
  const { args } = decodeEventLog({ abi: executorAbi, data: l.data, topics: l.topics }) as unknown as {
    args: { status: number; reason: number };
  };
  const receipt = await pub.getTransactionReceipt({ hash: l.transactionHash });
  return { tx: l.transactionHash, block: l.blockNumber, status: args.status, reason: args.reason, gas: receipt.gasUsed };
}

function pct(xs: number[], p: number) {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return NaN;
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
}

/** This script's orders still active on an Executor (a token order below a level on the test pool), by level: those
 *  that sell WETH as this run does (`current`), and any other (`stale`: an earlier run's USDC orders, to delete). */
async function activeOrders(executor: Address): Promise<{ current: Map<number, bigint>; stale: bigint[] }> {
  const ids = (await pub.readContract({ address: executor, abi: executorAbi, functionName: "rulesOf", args: [owner] })) as bigint[];
  const current = new Map<number, bigint>();
  const stale: bigint[] = [];
  for (const id of ids) {
    const [, , , v] = (await pub.readContract({ address: executor, abi: executorAbi, functionName: "getRule", args: [id] })) as [
      Address, number, number, { status: number; trigger: number; action: number; amount: bigint; below: number; tokenIn: Address; actionPool: Hex },
    ];
    if (v.status !== 1 || v.action !== 5 || v.trigger !== 2 || v.actionPool.toLowerCase() !== base.testPool.poolId.toLowerCase()) continue;
    if (v.tokenIn.toLowerCase() === WETH.toLowerCase() && v.amount === SELL) current.set(v.below, id);
    else stale.push(id);
  }
  return { current, stale };
}

/** The owner's WETH and its Permit2 allowance to each Executor that sells it (the bot's had only USDC's). */
async function wethReady(executors: Address[]) {
  const need = SELL * BigInt(N * executors.length);
  const have = await pub.readContract({ address: WETH, abi: erc20, functionName: "balanceOf", args: [owner] });
  if (have < need) throw new Error(`the owner holds ${have} wei of WETH; ${N} samples need ${need}: wrap some first (WETH.deposit)`);
  if ((await pub.readContract({ address: WETH, abi: erc20, functionName: "allowance", args: [owner, PERMIT2] })) < need) {
    await pub.waitForTransactionReceipt({ hash: await deployer.writeContract({ address: WETH, abi: erc20, functionName: "approve", args: [PERMIT2, 2n ** 256n - 1n] }) });
  }
  const now = Math.floor(Date.now() / 1000);
  for (const executor of executors) {
    const [amount, expiration] = await pub.readContract({ address: PERMIT2, abi: permit2, functionName: "allowance", args: [owner, WETH, executor] });
    if (amount >= need && expiration > now + 3600) continue;
    await pub.waitForTransactionReceipt({ hash: await deployer.writeContract({ address: PERMIT2, abi: permit2, functionName: "approve", args: [WETH, executor, 2n ** 160n - 1n, 2 ** 48 - 1] }) });
    console.log(`Permit2: WETH allowed to ${executor}`);
  }
}

const t0 = await tickOf(base.testPool.poolId);
await wethReady(NO_BOT ? [base.executor] : [base.executor, base.baselineExecutor]);
let levels: number[];
let reactiveIds: Map<number, bigint>;
let botIds: Map<number, bigint>;
if (process.env.RESUME) {
  // reuse a stopped run's orders (each new order costs the Watcher a mirror): pair the levels still active on both
  // sides and below the price; delete orders already past their trigger, and earlier runs' USDC orders, so they can't
  // fire into a sample
  const ra = await activeOrders(base.executor);
  const ba = await activeOrders(base.baselineExecutor);
  const r = ra.current;
  const b = ba.current;
  const listed = async (id: bigint) =>
    ((await lasna.readContract({ address: book.lasna.watcher, abi: watcherAbi, functionName: "rule", args: [BASE_CHAIN, id] })) as {
      listed: boolean;
    }).listed;
  const candidates = [...r.keys()].filter((l) => b.has(l) && l < t0).sort((x, y) => y - x);
  levels = [];
  for (const l of candidates) if (levels.length < N && (await listed(r.get(l)!))) levels.push(l);
  for (const [executor, m, old] of [[base.executor, r, ra.stale], [base.baselineExecutor, b, ba.stale]] as const) {
    const stale = [...[...m.entries()].filter(([l]) => !levels.includes(l)).map(([, id]) => id), ...old];
    if (stale.length) {
      const hash = await deployer.writeContract({ address: executor, abi: executorAbi, functionName: "deleteRules", args: [stale] });
      await pub.waitForTransactionReceipt({ hash });
    }
  }
  reactiveIds = new Map(levels.map((l) => [l, r.get(l)!]));
  botIds = new Map(levels.map((l) => [l, b.get(l)!]));
  console.log(`resuming · tick ${t0} · ${levels.length} paired levels ${levels.join(", ")}`);
} else {
  // the bot pays its actions from the owner's budget on its own Executor: an empty one makes every bot action a skip
  // (reason 5), so the comparison would have nothing on the bot's side
  if (!NO_BOT) {
    const botBudget = (await pub.readContract({ address: base.baselineExecutor, abi: executorAbi, functionName: "budget", args: [owner] })) as bigint;
    if (botBudget < 20_000_000_000_000n) throw new Error(`the bot's budget on ${base.baselineExecutor} is ${botBudget} wei: topUp() it first (≈ 0.0002 ETH)`);
  }
  // orders a stopped run left active would fire into this run's samples: delete them first (RESUME reuses them instead)
  for (const executor of [base.executor, base.baselineExecutor]) {
    const { current, stale } = await activeOrders(executor);
    const left = [...current.values(), ...stale];
    if (left.length) {
      const hash = await deployer.writeContract({ address: executor, abi: executorAbi, functionName: "deleteRules", args: [left] });
      await pub.waitForTransactionReceipt({ hash });
      console.log(`deleted ${left.length} orders a stopped run left on ${executor}`);
    }
  }
  levels = Array.from({ length: N }, (_, i) => t0 - STEP * (i + 1));
  console.log(`tick ${t0} · ${N} levels from ${levels[0]} to ${levels[N - 1]} · bot polls every ${POLL_MS} ms`);
  reactiveIds = await saveOrders(base.executor, levels);
  botIds = NO_BOT ? new Map() : await saveOrders(base.baselineExecutor, levels);
}

// the Watcher mirrors the Reactive orders
for (let i = 0; i < 30; i++) {
  const listed = await Promise.all(
    [...reactiveIds.values()].map(async (id) => {
      const m = (await lasna.readContract({
        address: book.lasna.watcher, abi: watcherAbi, functionName: "rule", args: [BASE_CHAIN, id],
      }).catch(() => undefined)) as { listed: boolean } | undefined;
      return m?.listed;
    }),
  ).catch(() => []);
  if (listed.length === levels.length && listed.every(Boolean)) break;
  await sleep(2000);
}

let stopped = false;
const stats: BotStats = { polls: 0, rpcCalls: 0, startedAt: 0, endedAt: 0 };
const bot = NO_BOT ? Promise.resolve() : runBot({ pollMs: POLL_MS, executor: base.baselineExecutor, poolId: base.testPool.poolId, owner, stop: () => stopped, stats });
await sleep(NO_BOT ? 0 : 4000); // the bot has loaded its rules

const rows = [];
for (const level of levels) {
  const hash = await deployer.writeContract({
    address: base.priceMover, abi: mover, functionName: "moveTo", args: [key, level - STEP / 2],
  });
  const origin = await pub.waitForTransactionReceipt({ hash });
  const originMs = await blockTimeMs(origin.blockNumber);
  let reactive;
  let botAck;
  for (let i = 0; i < 40 && !(reactive && (botAck || NO_BOT)); i++) {
    await sleep(1000);
    reactive ??= await ackFor(base.executor, reactiveIds.get(level)!, origin.blockNumber);
    if (!NO_BOT) botAck ??= await ackFor(base.baselineExecutor, botIds.get(level)!, origin.blockNumber);
  }
  const row = {
    level,
    origin: { tx: hash, block: Number(origin.blockNumber), timeMs: originMs },
    reactive: reactive && { ...reactive, block: Number(reactive.block), gas: Number(reactive.gas), latencyMs: (await blockTimeMs(reactive.block)) - originMs },
    bot: botAck && { ...botAck, block: Number(botAck.block), gas: Number(botAck.gas), latencyMs: (await blockTimeMs(botAck.block)) - originMs },
  };
  rows.push(row);
  console.log(`level ${level}: reactive ${row.reactive?.latencyMs ?? "—"} ms (status ${row.reactive?.status}) · bot ${row.bot?.latencyMs ?? "—"} ms (status ${row.bot?.status})`);
  await sleep(2000);
}
stopped = true;
await bot;

const done = (side: "reactive" | "bot") => rows.filter((r) => r[side]?.status === 0).map((r) => r[side]!.latencyMs);
const summary = (side: "reactive" | "bot") => {
  const xs = done(side);
  const gas = rows.filter((r) => r[side]?.status === 0).map((r) => r[side]!.gas);
  return {
    samples: xs.length,
    missingOrSkipped: rows.length - xs.length,
    medianMs: pct(xs, 50),
    p90Ms: pct(xs, 90),
    minMs: Math.min(...xs),
    maxMs: Math.max(...xs),
    medianGas: pct(gas, 50),
  };
};
const spanS = (stats.endedAt - stats.startedAt) / 1000;
const result = {
  measuredAt: new Date().toISOString(),
  chain: "Base Sepolia (84532)",
  botOff: NO_BOT,
  // what the bot actually did over the run: its real tick-read cadence and RPC calls (a day's worth at that rate)
  botObserved: NO_BOT
    ? null
    : { polls: stats.polls, rpcCalls: stats.rpcCalls, seconds: Math.round(spanS), meanPollMs: Math.round((spanS * 1000) / Math.max(1, stats.polls)), rpcCallsPerDay: Math.round((stats.rpcCalls / Math.max(1, spanS)) * 86_400) },
  method:
    "One swap per level is the origin of one Reactive order and one bot order. Latency = action block timestampMs − origin block timestampMs (Base Sepolia, 200 ms blocks). The bot polls the pool tick over the public RPC and sends `execute` to its own Executor instance; the Reactive path is the Watcher on Lasna calling back through the callback proxy.",
  botPollMs: POLL_MS,
  reactive: summary("reactive"),
  bot: summary("bot"),
  rows,
  contracts: { reactiveExecutor: base.executor, botExecutor: base.baselineExecutor, watcher: book.lasna.watcher },
};
// one file per setting, never overwritten by another (testnet-baseline-200ms.json, -1000ms, -12000ms, -off); the
// 1-second run is also the indexer's paired comparison (testnet-baseline.json)
const dir = join(dirname(fileURLToPath(import.meta.url)), "../../../packages/shared/latency");
const out = join(dir, `testnet-baseline-${NO_BOT ? "off" : `${POLL_MS}ms`}.json`);
mkdirSync(dir, { recursive: true });
const body = `${JSON.stringify(result, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2)}\n`;
writeFileSync(out, body);
if (!NO_BOT && POLL_MS === 1000) writeFileSync(join(dir, "testnet-baseline.json"), body);
console.log(JSON.stringify({ reactive: result.reactive, bot: result.bot }, null, 2));
console.log(`saved ${out}`);
