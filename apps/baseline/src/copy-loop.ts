// Live copy loops (generation 5): the demo trader trades on Base Sepolia, and the demo wallet, which follows it,
// gets the copy about a second later through the whole path: the trader's transaction (the origin), the Copier's
// reaction on Lasna, and the CopyExecutor's callback into the demo wallet.
//
//   STEP=setup node src/copy-loop.ts   the trader's key (made once, ~/.secrets/tsuneni/demo-leader.key), its funding
//                                      and approvals, and the demo wallet's follows (a swap follow and a position
//                                      follow in the demo pool), then waits until the Copier lists them
//   STEP=swap  node src/copy-loop.ts   the trader swaps (SIDE=buy|sell, default alternates); waits for the copy
//   STEP=lp    node src/copy-loop.ts   the trader opens a position, waits for its copy, closes it, waits for that
//
// Each finished loop is appended to packages/shared/latency/testnet-copy-loops.json. Stops when the Copier's lREACT is
// under MIN_FUEL (default 0.3).
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Address, type Hex, createPublicClient, createWalletClient, encodeAbiParameters, encodePacked, erc20Abi, http, maxUint256, parseAbi, parseAbiItem, parseEther, toHex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const BOOK = join(root, "packages/shared/addresses/testnet.json");
const book = JSON.parse(readFileSync(BOOK, "utf8"));
const OUT = join(root, "packages/shared/latency/testnet-copy-loops.json");
const MIN_FUEL = parseEther(process.env.MIN_FUEL ?? "0.3");
const secrets = join(homedir(), ".secrets/tsuneni");
const readKey = (name: string) => `0x${readFileSync(join(secrets, name), "utf8").trim().replace(/^0x/, "")}` as Hex;

const base = book.baseSepolia;
const RPC = "https://base-sepolia-rpc.publicnode.com";
const pub = createPublicClient({ chain: baseSepolia, transport: http(RPC) });
const lasna = createPublicClient({ transport: http("https://lasna-rpc.rnk.dev") });
const follower = privateKeyToAccount(readKey("testnet-deployer.key")); // the demo wallet
const fwal = createWalletClient({ account: follower, chain: baseSepolia, transport: http(RPC) });

// the demo trader: a key of its own, made once and kept beside the others (mode 600)
const LEADER_KEY = "demo-leader.key";
if (!existsSync(join(secrets, LEADER_KEY))) {
  writeFileSync(join(secrets, LEADER_KEY), generatePrivateKey());
  chmodSync(join(secrets, LEADER_KEY), 0o600);
}
const leader = privateKeyToAccount(readKey(LEADER_KEY));
writeFileSync(join(secrets, "demo-leader.address"), leader.address);
const lwal = createWalletClient({ account: leader, chain: baseSepolia, transport: http(RPC) });

const PERMIT2 = "0x000000000022D473030F116dDEE9F6B43aC78BA3" as Address;
// the Universal Router whose v4 swap layout matches the repo's v4-periphery (the fork tests' router)
const ROUTER = "0x492E6456D9528771018DeB9E87ef7750EF184104" as Address;
const STATE_VIEW = "0x571291b572ed32ce6751a2cb2486ebee8defb9b4" as Address;
const USDC = base.usdc as Address;
const WETH = base.weth as Address;
const COPY_EXECUTOR = base.copyExecutor as Address;
const COPIER = book.lasna.copier as Address;
const POSM = base.positionManager as Address;
const pool = base.testPool;
const KEY = { currency0: pool.currency0 as Address, currency1: pool.currency1 as Address, fee: pool.fee as number, tickSpacing: pool.tickSpacing as number, hooks: pool.hooks as Address };

const permit2Abi = parseAbi([
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
  "function allowance(address user, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
]);
const routerAbi = parseAbi(["function execute(bytes commands, bytes[] inputs, uint256 deadline) payable"]);
const posmAbi = parseAbi([
  "function modifyLiquidities(bytes unlockData, uint256 deadline) payable",
  "function nextTokenId() view returns (uint256)",
  "function setApprovalForAll(address operator, bool approved)",
  "function isApprovedForAll(address owner, address operator) view returns (bool)",
]);
const stateView = parseAbi(["function getSlot0(bytes32) view returns (uint160 sqrtPriceX96, int24 tick, uint24, uint24)"]);
const copyAbi = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "struct FollowInput { uint8 action; uint8 side; uint8 payout; uint16 slippageBps; uint16 shareBps; uint16 maxPerDay; uint32 interval; uint48 expiresAt; int24 maxDrift; uint64 sourceChainId; address leader; PoolKey pool; uint128 cap0; uint128 cap1; uint128 dayCap0; uint128 dayCap1; uint8 protect; int24 belowTicks; int24 aboveTicks; uint128 minValue0; }",
  "function follow(FollowInput[] inputs) payable returns (uint256[] ids)",
  "function followsOf(address user) view returns (uint256[])",
  "function budget(address) view returns (uint256)",
]);
const FOLLOW_SAVED = parseAbiItem(
  "event FollowSaved(uint256 indexed followId, address indexed owner, address indexed leader, uint64 seq, (uint32 version, uint8 action, uint8 status, uint8 side, uint8 payout, uint16 slippageBps, uint16 shareBps, uint16 maxPerDay, uint32 interval, uint48 expiresAt, int24 maxDrift, uint64 sourceChainId, address leader, bytes32 pool, uint128 cap0, uint128 cap1, uint128 dayCap0, uint128 dayCap1, uint8 protect, int24 belowTicks, int24 aboveTicks, uint128 minValue0) follow)",
);
const COPY_DONE = parseAbiItem("event CopyDone(uint256 indexed followId, bytes32 indexed eventKey, address indexed owner, uint8 status, uint8 reason, uint256 tokenId, uint256 spent, uint256 got)");
const MIRRORED = parseAbiItem("event FollowMirrored(uint256 indexed chainId, uint256 indexed followId, uint32 version, uint8 status, bool listed)");
const COPY_SENT = parseAbiItem("event CopySent(uint256 indexed chainId, uint256 indexed followId, bytes32 indexed eventKey, uint8 action)");
const COPY_HELD = parseAbiItem("event CopyHeld(uint256 indexed chainId, uint256 indexed followId, bytes32 indexed eventKey, uint8 reason)");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function send(w: typeof fwal, args: Parameters<typeof fwal.writeContract>[0], what: string) {
  const hash = await w.writeContract(args);
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`${what} reverted: ${hash}`);
  console.log(`  ${what}: ${hash}`);
  return r;
}
async function blockMs(n: bigint): Promise<number> {
  for (let i = 0; i < 30; i++) {
    const b = (await pub.request({ method: "eth_getBlockByNumber", params: [toHex(n), false] }).catch(() => null)) as { timestamp: Hex; timestampMs?: Hex } | null;
    if (b) return b.timestampMs ? Number(BigInt(b.timestampMs)) : Number(BigInt(b.timestamp)) * 1000;
    await sleep(500);
  }
  throw new Error(`block ${n} not served`);
}
async function fuel() {
  return lasna.getBalance({ address: COPIER });
}

// ------------------------------------------------------------------------------------------------- setup

async function setup() {
  console.log(`demo trader ${leader.address} · demo wallet ${follower.address}`);
  // funding: gas and a little of each token, from the demo wallet
  const [eth, usdc, weth] = await Promise.all([
    pub.getBalance({ address: leader.address }),
    pub.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [leader.address] }),
    pub.readContract({ address: WETH, abi: erc20Abi, functionName: "balanceOf", args: [leader.address] }),
  ]);
  if (eth < parseEther("0.0001")) {
    const hash = await fwal.sendTransaction({ to: leader.address, value: parseEther("0.0003") });
    await pub.waitForTransactionReceipt({ hash });
    console.log(`  gas to the trader: ${hash}`);
  }
  if (usdc < 1_000_000n) await send(fwal, { address: USDC, abi: erc20Abi, functionName: "transfer", args: [leader.address, 3_000_000n] }, "3 USDC to the trader");
  if (weth < 100_000_000_000_000n) await send(fwal, { address: WETH, abi: erc20Abi, functionName: "transfer", args: [leader.address, 200_000_000_000_000n] }, "0.0002 WETH to the trader");
  // the trader's approvals: each token to Permit2, then Permit2 to the router (swaps) and the PositionManager (positions)
  for (const t of [USDC, WETH]) {
    const a = await pub.readContract({ address: t, abi: erc20Abi, functionName: "allowance", args: [leader.address, PERMIT2] });
    if (a < 1n << 200n) await send(lwal, { address: t, abi: erc20Abi, functionName: "approve", args: [PERMIT2, maxUint256] }, `trader: ${t === USDC ? "USDC" : "WETH"} to Permit2`);
    for (const spender of [ROUTER, POSM]) {
      const [amt] = await pub.readContract({ address: PERMIT2, abi: permit2Abi, functionName: "allowance", args: [leader.address, t, spender] });
      if (amt < 1n << 150n) await send(lwal, { address: PERMIT2, abi: permit2Abi, functionName: "approve", args: [t, spender, (1n << 160n) - 1n, 2 ** 48 - 1] }, `trader: Permit2 ${t === USDC ? "USDC" : "WETH"} to ${spender === ROUTER ? "the router" : "the PositionManager"}`);
    }
  }
  // the follower: its tokens through Permit2 to the CopyExecutor, approve-for-all (a copy closes with its leader's)
  const until = Math.floor(Date.now() / 1000) + 30 * 86_400;
  for (const [t, amt] of [[USDC, 4_000_000n], [WETH, 400_000_000_000_000n]] as const) {
    const a = await pub.readContract({ address: t, abi: erc20Abi, functionName: "allowance", args: [follower.address, PERMIT2] });
    if (a < 1n << 200n) await send(fwal, { address: t, abi: erc20Abi, functionName: "approve", args: [PERMIT2, maxUint256] }, "demo wallet: token to Permit2");
    await send(fwal, { address: PERMIT2, abi: permit2Abi, functionName: "approve", args: [t, COPY_EXECUTOR, amt, until] }, `demo wallet: Permit2 ${t === USDC ? "4 USDC" : "0.0004 WETH"} to the CopyExecutor`);
  }
  if (!(await pub.readContract({ address: POSM, abi: posmAbi, functionName: "isApprovedForAll", args: [follower.address, COPY_EXECUTOR] })))
    await send(fwal, { address: POSM, abi: posmAbi, functionName: "setApprovalForAll", args: [COPY_EXECUTOR, true] }, "demo wallet: approve-for-all to the CopyExecutor");
  const common = { payout: 0, slippageBps: 200, maxPerDay: 48, interval: 0, expiresAt: until, maxDrift: 200, sourceChainId: 0n, leader: leader.address, pool: KEY, dayCap0: 0n, dayCap1: 0n, protect: 0, belowTicks: 0, aboveTicks: 0 };
  const inputs = [
    { ...common, action: 9, side: 0, shareBps: 5_000, cap0: 1_000_000n, cap1: 200_000_000_000_000n, minValue0: 0n },
    { ...common, action: 8, side: 0, shareBps: 0, cap0: 1_000_000n, cap1: 200_000_000_000_000n, minValue0: 50_000n },
  ];
  const r = await send(fwal, { address: COPY_EXECUTOR, abi: copyAbi, functionName: "follow", args: [inputs], value: parseEther("0.00006") }, "demo wallet: follow the trader (swaps and positions)");
  const ids = (await pub.getLogs({ address: COPY_EXECUTOR, event: FOLLOW_SAVED, fromBlock: r.blockNumber, toBlock: r.blockNumber })).map((l) => l.args.followId!);
  console.log(`  follows ${ids.join(", ")}; waiting for the Copier to list them…`);
  const from = (await lasna.getBlockNumber()) - 50n;
  for (let i = 0; i < 60; i++) {
    const logs = await lasna.getLogs({ address: COPIER, event: MIRRORED, fromBlock: from });
    const listed = ids.filter((id) => logs.some((l) => l.args.followId === id && l.args.listed));
    if (listed.length === ids.length) {
      console.log(`  listed on the Copier (${logs.map((l) => l.transactionHash).join(", ")})`);
      const b = JSON.parse(readFileSync(BOOK, "utf8"));
      b.demoLeader = leader.address;
      b.baseSepolia.demoFollows = ids.map(String);
      writeFileSync(BOOK, `${JSON.stringify(b, null, 2)}\n`);
      return;
    }
    await sleep(5_000);
  }
  throw new Error("the Copier didn't list the follows within 5 minutes");
}

// ------------------------------------------------------------------------------------------------- loops

type Row = { kind: string; ok: boolean; followId: string; origin: { tx: Hex; block: string; timeMs: number }; reactive: Hex | null; callback: { tx: Hex; block: string; timeMs: number; status: number; reason: number; tokenId: string; spent: string; got: string } | null; latencyMs: number | null; at: string };
function save(row: Row) {
  const all = existsSync(OUT) ? (JSON.parse(readFileSync(OUT, "utf8")) as { rows: Row[] }).rows : [];
  all.push(row);
  writeFileSync(OUT, `${JSON.stringify({ note: "Live copy loops on Base Sepolia: the demo trader's transaction, the Copier's reaction on Lasna, the copy's callback into the demo wallet (apps/baseline/src/copy-loop.ts).", rows: all }, null, 2)}\n`);
}

/** Waits for a follow's CopyDone after `block`, and the Copier's CopySent (or CopyHeld) for it on Lasna. */
async function copyOf(followId: bigint, fromBlock: bigint, kind: string, origin: { tx: Hex; block: bigint }) {
  const lasnaFrom = (await lasna.getBlockNumber()) - 20n;
  const originMs = await blockMs(origin.block);
  for (let i = 0; i < 90; i++) {
    const done = (await pub.getLogs({ address: COPY_EXECUTOR, event: COPY_DONE, args: { followId }, fromBlock })).at(-1);
    const held = (await lasna.getLogs({ address: COPIER, event: COPY_HELD, args: { followId }, fromBlock: lasnaFrom })).at(-1);
    if (done) {
      const sent = (await lasna.getLogs({ address: COPIER, event: COPY_SENT, args: { followId }, fromBlock: lasnaFrom })).at(-1);
      const ms = await blockMs(done.blockNumber);
      const row: Row = {
        kind, ok: done.args.status === 0, followId: String(followId),
        origin: { tx: origin.tx, block: String(origin.block), timeMs: originMs },
        reactive: sent?.transactionHash ?? null,
        callback: { tx: done.transactionHash, block: String(done.blockNumber), timeMs: ms, status: done.args.status!, reason: done.args.reason!, tokenId: String(done.args.tokenId), spent: String(done.args.spent), got: String(done.args.got) },
        latencyMs: ms - originMs, at: new Date().toISOString(),
      };
      save(row);
      console.log(`  ${kind}: status ${row.callback!.status} reason ${row.callback!.reason} · ${row.latencyMs} ms\n    origin   ${origin.tx}\n    reactive ${row.reactive}\n    callback ${done.transactionHash}${row.callback!.tokenId !== "0" ? `\n    position #${row.callback!.tokenId}` : ""}${row.callback!.spent !== "0" ? `\n    spent ${row.callback!.spent} got ${row.callback!.got}` : ""}`);
      return row;
    }
    if (held) {
      console.log(`  ${kind}: held by the Copier, reason ${held.args.reason} (${held.transactionHash})`);
      save({ kind, ok: false, followId: String(followId), origin: { tx: origin.tx, block: String(origin.block), timeMs: originMs }, reactive: held.transactionHash, callback: null, latencyMs: null, at: new Date().toISOString() });
      return null;
    }
    await sleep(2_000);
  }
  console.log(`  ${kind}: no copy within 3 minutes`);
  return null;
}

function follows() {
  const ids = (book.baseSepolia.demoFollows as string[] | undefined)?.map(BigInt);
  if (!ids?.length) throw new Error("run STEP=setup first");
  return { swap: ids[0]!, lp: ids[1]! };
}

async function swap() {
  const { swap: followId } = follows();
  const usdc = await pub.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [leader.address] });
  const weth = await pub.readContract({ address: WETH, abi: erc20Abi, functionName: "balanceOf", args: [leader.address] });
  // buy WETH with USDC, or sell WETH: whichever the trader holds more of in value, unless SIDE says
  const buy = process.env.SIDE ? process.env.SIDE === "buy" : usdc > 1_000_000n;
  const zeroForOne = buy === (KEY.currency0.toLowerCase() === USDC.toLowerCase());
  const amountIn = buy ? 500_000n : weth / 2n;
  if (amountIn === 0n) throw new Error("the trader has nothing to sell");
  const params = [
    encodeAbiParameters(
      [{ type: "tuple", components: [{ name: "poolKey", type: "tuple", components: [{ name: "currency0", type: "address" }, { name: "currency1", type: "address" }, { name: "fee", type: "uint24" }, { name: "tickSpacing", type: "int24" }, { name: "hooks", type: "address" }] }, { name: "zeroForOne", type: "bool" }, { name: "amountIn", type: "uint128" }, { name: "amountOutMinimum", type: "uint128" }, { name: "hookData", type: "bytes" }] }],
      [{ poolKey: KEY, zeroForOne, amountIn, amountOutMinimum: 0n, hookData: "0x" }],
    ),
    encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [zeroForOne ? KEY.currency0 : KEY.currency1, amountIn]),
    encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [zeroForOne ? KEY.currency1 : KEY.currency0, 0n]),
  ];
  const input = encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [encodePacked(["uint8", "uint8", "uint8"], [0x06, 0x0c, 0x0f]), params]);
  console.log(`trader ${buy ? "buys WETH with 0.5 USDC" : `sells ${amountIn} wei WETH`}`);
  const r = await send(lwal, { address: ROUTER, abi: routerAbi, functionName: "execute", args: [encodePacked(["uint8"], [0x10]), [input], BigInt(Math.floor(Date.now() / 1000) + 120)] }, "trader swap");
  return copyOf(followId, r.blockNumber, buy ? "swap:buy" : "swap:sell", { tx: r.transactionHash, block: r.blockNumber });
}

const Q96 = 1n << 96n;
const sqrtAt = (tick: number) => BigInt(Math.floor(Math.sqrt(1.0001 ** tick) * 2 ** 48)) * (1n << 48n);
function liquidityFor(sqrtP: bigint, lower: number, upper: number, amount0: bigint, amount1: bigint) {
  const sa = sqrtAt(lower);
  const sb = sqrtAt(upper);
  const l0 = (amount0 * ((sqrtP * sb) / Q96)) / (sb - sqrtP);
  const l1 = (amount1 * Q96) / (sqrtP - sa);
  return l0 < l1 ? l0 : l1;
}

async function lp() {
  const { lp: followId } = follows();
  const [sqrtP, tick] = await pub.readContract({ address: STATE_VIEW, abi: stateView, functionName: "getSlot0", args: [pool.poolId] });
  const sp = KEY.tickSpacing;
  const lower = Math.floor((tick - 600) / sp) * sp;
  const upper = Math.ceil((tick + 600) / sp) * sp;
  const usdcIs0 = KEY.currency0.toLowerCase() === USDC.toLowerCase();
  const [a0, a1] = usdcIs0 ? [400_000n, 60_000_000_000_000n] : [60_000_000_000_000n, 400_000n];
  const liquidity = (liquidityFor(sqrtP, lower, upper, a0, a1) * 95n) / 100n;
  const tokenId = await pub.readContract({ address: POSM, abi: posmAbi, functionName: "nextTokenId" });
  const keyT = { type: "tuple", components: [{ name: "currency0", type: "address" }, { name: "currency1", type: "address" }, { name: "fee", type: "uint24" }, { name: "tickSpacing", type: "int24" }, { name: "hooks", type: "address" }] } as const;
  const mint = encodeAbiParameters(
    [keyT, { type: "int24" }, { type: "int24" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "address" }, { type: "bytes" }],
    [KEY, lower, upper, liquidity, (a0 * 11n) / 10n, (a1 * 11n) / 10n, leader.address, "0x"],
  );
  const settle = encodeAbiParameters([{ type: "address" }, { type: "address" }], [KEY.currency0, KEY.currency1]);
  const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 120);
  console.log(`trader opens #${tokenId} in the demo pool, ticks ${lower} to ${upper}`);
  const r = await send(lwal, { address: POSM, abi: posmAbi, functionName: "modifyLiquidities", args: [encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [encodePacked(["uint8", "uint8"], [0x02, 0x0d]), [mint, settle]]), deadline()] }, "trader mint");
  const opened = await copyOf(followId, r.blockNumber, "lp:open", { tx: r.transactionHash, block: r.blockNumber });
  if (!opened?.ok) return;
  await sleep(8_000);
  if ((await fuel()) < MIN_FUEL) return console.log("Copier fuel under MIN_FUEL: leaving the position open");
  const burn = encodeAbiParameters([{ type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }], [tokenId, 0n, 0n, "0x"]);
  const take = encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "address" }], [KEY.currency0, KEY.currency1, leader.address]);
  console.log(`trader closes #${tokenId}`);
  const b = await send(lwal, { address: POSM, abi: posmAbi, functionName: "modifyLiquidities", args: [encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [encodePacked(["uint8", "uint8"], [0x03, 0x11]), [burn, take]]), deadline()] }, "trader burn");
  await copyOf(followId, b.blockNumber, "lp:close", { tx: b.transactionHash, block: b.blockNumber });
}

const step = process.env.STEP ?? "swap";
const f = await fuel();
console.log(`Copier fuel ${Number(f) / 1e18} lREACT`);
if (step !== "setup" && f < MIN_FUEL) {
  console.log("under MIN_FUEL: stopping");
  process.exit(0);
}
if (step === "setup") await setup();
else if (step === "swap") await swap();
else if (step === "lp") await lp();
else throw new Error(`unknown STEP ${step}`);
