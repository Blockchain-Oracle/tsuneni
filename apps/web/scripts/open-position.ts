// Open a position with Keep in range on Mainnet from a terminal, signed by your own key. It runs the same sequence as
// the app's Open a position (src/features/try/open-with-rules.ts) with the same rule encoding (add-rule/encode.ts),
// so the position, its rule and every later action show in the app and the index like any other:
//   1. USDC approved to Permit2 (a transaction, once per wallet)
//   2. Tsuneni's Executor allowed on your positions (a signature, used inside step 4)
//   3. Permit2: the Executor may pull this position's amounts once (a signature)
//   4. one Executor call: mint the position in your wallet, save Keep in range, top up its gas budget
// Without SEND=1 it only reads, checks and simulates. Your key stays in this process and is never printed.
//
// From the repo root:
//   KEY_FILE=~/.secrets/tsuneni/my-wallet.key apps/web/scripts/open-position.sh           (dry run)
//   KEY_FILE=~/.secrets/tsuneni/my-wallet.key SEND=1 apps/web/scripts/open-position.sh    (sends)
// Options: POOL=0.30 (Base ETH/USDC 0.30%, the default) or 0.05 · ETH=0.0055 (ETH in the position; the USDC follows
// the range) · WIDTH=1 (the range, ± % around today's price) · BUDGET=0.0005 (the gas budget to hold, ETH) · RPC=<url>

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { amountsForLiquidity } from "@tsuneni/shared";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { type Address, type Hex, createPublicClient, createWalletClient, erc20Abi, formatEther, formatUnits, http, maxUint256, parseAbi, parseEther, parseEventLogs, zeroAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { defaultDraft, emptyPermits, encode, pctToTicks } from "@/features/position/add-rule/encode";
import { EXECUTOR_HEADROOM } from "@/lib/executor-gas";
import { PERMIT2, permit2Abi } from "@/lib/permit2-abi";
import { frameFor, priceAt, rangeAt, tickAt } from "@/lib/price";
import { chainList, MODE } from "@/modes/testnet";

const APP = "https://mainnet.tsuneni.84.46.247.92.sslip.io";
const SLIPPAGE_BPS = 100; // as the app: 1 %
const MAX_DRIFT_PCT = 1; // the open reverts if the price moved more than this since the read
const GAS_RESERVE = parseEther("0.00005"); // the approval and the open on Base, with room

const stop = (text: string): never => {
  console.error(`\n✗ ${text}`);
  process.exit(1);
};
const fmt = (n: number, d = 2) => n.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });

if (MODE !== "mainnet") stop("Run it through scripts/open-position.sh, which loads the Mainnet addresses.");
const SEND = process.env.SEND === "1";
const chain = chainList.find((c) => c.key === "base") ?? stop("No Base in the Mainnet book.");
const fee = process.env.POOL === "0.05" ? 500 : 3000;
const pool = chain.pools.find((p) => p.key.fee === fee) ?? stop(`No ETH/USDC pool with fee ${fee} on Base.`);
const frame = frameFor(chain, pool.key.currency0, pool.key.currency1) ?? stop("Unknown tokens in that pool.");

// the key: read from a file (mode 600), never echoed
const keyPath = (process.env.KEY_FILE ?? "").replace(/^~(?=\/)/, homedir());
if (!keyPath) stop("Set KEY_FILE to the file holding your wallet's private key (one line, with or without 0x).");
let raw = "";
try {
  raw = readFileSync(keyPath, "utf8").trim();
} catch {
  stop(`Can't read ${keyPath}.`);
}
const account = privateKeyToAccount((raw.startsWith("0x") ? raw : `0x${raw}`) as Hex);
raw = "";
const owner = account.address;

const rpc = process.env.RPC ?? chain.rpc;
const pub = createPublicClient({ chain: base, transport: http(rpc) });
const wallet = createWalletClient({ account, chain: base, transport: http(rpc) });

const stateViewAbi = parseAbi(["function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)"]);
const nftAbi = parseAbi(["function isApprovedForAll(address owner, address operator) view returns (bool)", "event Transfer(address indexed from, address indexed to, uint256 indexed id)"]);

// ---------------------------------------------------------------- what it would do
const [sqrtPriceX96, tick] = await pub.readContract({ address: chain.stateView, abi: stateViewAbi, functionName: "getSlot0", args: [pool.id] });
const price = priceAt(frame, tick);
const width = Number(process.env.WIDTH ?? "1");
if (!(width > 0 && width <= 50)) stop("WIDTH is the range's half-width in %, between 0 and 50.");
const sp = pool.key.tickSpacing;
const ta = tickAt(frame, price * (1 - width / 100));
const tb = tickAt(frame, price * (1 + width / 100));
const lower = Math.floor(Math.min(ta, tb) / sp) * sp;
const upper = Math.ceil(Math.max(ta, tb) / sp) * sp;
const [low, high] = rangeAt(frame, lower, upper);

// the ETH typed; the USDC the range takes for it at today's price (the app's "both tokens" mode)
const ethIn = parseEther(process.env.ETH ?? "0.0055");
const baseIs0 = pool.key.currency0.toLowerCase() === frame.base.address.toLowerCase();
const ref = amountsForLiquidity(tick, sqrtPriceX96, lower, upper, 10n ** 15n);
const [rb, rq] = baseIs0 ? [ref.amount0, ref.amount1] : [ref.amount1, ref.amount0];
const usdcIn = rb === 0n ? 0n : (ethIn * rq) / rb;
const amount0 = baseIs0 ? ethIn : usdcIn;
const amount1 = baseIs0 ? usdcIn : ethIn;
const usdc = (baseIs0 ? pool.key.currency1 : pool.key.currency0) as Address;
const nativeIn = pool.key.currency0 === zeroAddress ? amount0 : 0n;

const holdBudget = parseEther(process.env.BUDGET ?? "0.0005");
const [budget, ethBal, usdcBal, usdcToPermit2, approved] = await Promise.all([
  pub.readContract({ address: chain.executor, abi: executorAbi, functionName: "budget", args: [owner] }) as Promise<bigint>,
  pub.getBalance({ address: owner }),
  pub.readContract({ address: usdc, abi: erc20Abi, functionName: "balanceOf", args: [owner] }),
  pub.readContract({ address: usdc, abi: erc20Abi, functionName: "allowance", args: [owner, PERMIT2] }),
  pub.readContract({ address: chain.positionManager, abi: nftAbi, functionName: "isApprovedForAll", args: [owner, chain.executor] }),
]);
const topUp = budget < holdBudget ? holdBudget - budget : 0n;
const needEth = nativeIn + topUp + GAS_RESERVE;

const keep = { ...defaultDraft("keep", price), slippagePct: "1" };
const rules = [encode(keep, { tokenId: 0n, poolKey: pool.key }, frame, null, 0)];

console.log(`
${SEND ? "Opening" : "Dry run (nothing is sent; SEND=1 sends)"} on Mainnet
  Wallet       ${owner}
  Pool         ETH/USDC ${fee / 10_000}% on Base · price ${fmt(price)} USDC
  Range        ${fmt(low)} – ${fmt(high)} USDC (±${width}%)
  Deposit      ${formatEther(ethIn)} ETH + ${fmt(Number(formatUnits(usdcIn, 6)))} USDC
  Rule         Keep in range: when the price leaves the range, it re-ranges around the new price (waits ${keep.waitS} s, at most ${keep.maxPerDay} a day)
  Gas budget   ${formatEther(holdBudget)} ETH to hold (now ${formatEther(budget)}; this adds ${formatEther(topUp)})
  You hold     ${formatEther(ethBal)} ETH (needs about ${formatEther(needEth)}) · ${fmt(Number(formatUnits(usdcBal, 6)))} USDC (needs ${fmt(Number(formatUnits(usdcIn, 6)))})`);

const short: string[] = [];
if (ethBal < needEth) short.push(`${formatEther(needEth - ethBal)} more ETH on Base`);
if (usdcBal < usdcIn) short.push(`${fmt(Number(formatUnits(usdcIn - usdcBal, 6)))} more USDC on Base`);
if (short.length) stop(`Not enough in the wallet: ${short.join(" and ")}. Nothing was sent.`);

// ---------------------------------------------------------------- 1 · USDC approved to Permit2 (once)
if (usdcToPermit2 < usdcIn) {
  if (!SEND) {
    console.log("\n  Step 1 would approve USDC to Permit2 (a transaction). The full simulation of the open runs after it, with SEND=1, before anything is opened.");
    console.log("\n✓ Checks passed. Run again with SEND=1 to open it.");
    process.exit(0);
  }
  const hash = await wallet.writeContract({ address: usdc, abi: erc20Abi, functionName: "approve", args: [PERMIT2, maxUint256] });
  console.log(`\n  1 · USDC approved to Permit2: https://basescan.org/tx/${hash}`);
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") stop("The approval reverted. Nothing else was sent.");
}

// ---------------------------------------------------------------- 2 · the Executor allowed on your positions
const now = Math.floor(Date.now() / 1000);
const permits = { ...emptyPermits };
if (!approved) {
  const nonce = BigInt(Math.floor(Math.random() * 2 ** 48)) * 256n + BigInt(Math.floor(Math.random() * 256)); // unordered
  const deadline = BigInt(now + 30 * 60);
  permits.nftDeadline = deadline;
  permits.nftNonce = nonce;
  permits.nftSig = await account.signTypedData({
    domain: { name: "Uniswap v4 Positions NFT", chainId: chain.id, verifyingContract: chain.positionManager },
    types: { PermitForAll: [{ name: "operator", type: "address" }, { name: "approved", type: "bool" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }] },
    primaryType: "PermitForAll",
    message: { operator: chain.executor, approved: true, nonce, deadline },
  });
}

// ---------------------------------------------------------------- 3 · Permit2: these amounts, once, within 30 minutes
const tokens = [
  { token: pool.key.currency0 as Address, amount: amount0 },
  { token: pool.key.currency1 as Address, amount: amount1 },
].filter((t) => t.amount > 0n && t.token !== zeroAddress);
const MAX_UINT160 = (1n << 160n) - 1n;
const details = await Promise.all(
  tokens.map(async (t) => {
    // added to what an open order may still pull, never replacing it (as the app's permit2Details)
    const [held, expiration, nonce] = await pub.readContract({ address: PERMIT2, abi: permit2Abi, functionName: "allowance", args: [owner, t.token, chain.executor] });
    const live = expiration > now;
    const amount = (live ? held : 0n) + t.amount;
    return { token: t.token, amount: amount > MAX_UINT160 ? MAX_UINT160 : amount, expiration: live && expiration > now + 3600 ? expiration : now + 3600, nonce };
  }),
);
const sigDeadline = BigInt(now + 30 * 60);
permits.batch = { details, spender: chain.executor, sigDeadline };
permits.batchSig = await account.signTypedData({
  domain: { name: "Permit2", chainId: chain.id, verifyingContract: PERMIT2 },
  types: {
    PermitBatch: [{ name: "details", type: "PermitDetails[]" }, { name: "spender", type: "address" }, { name: "sigDeadline", type: "uint256" }],
    PermitDetails: [{ name: "token", type: "address" }, { name: "amount", type: "uint160" }, { name: "expiration", type: "uint48" }, { name: "nonce", type: "uint48" }],
  },
  primaryType: "PermitBatch",
  message: { details, spender: chain.executor, sigDeadline },
});

// ---------------------------------------------------------------- 4 · one call: mint, save the rule, top up
const call = {
  account,
  address: chain.executor,
  abi: executorAbi,
  functionName: "openWithRules",
  args: [
    { key: pool.key, lower, upper, amount0, amount1, swap: false, slippageBps: SLIPPAGE_BPS, expectedTick: tick, maxDrift: pctToTicks(MAX_DRIFT_PCT) },
    rules,
    permits,
  ],
  value: topUp + nativeIn,
} as const;
try {
  await pub.simulateContract(call as unknown as Parameters<typeof pub.simulateContract>[0]);
} catch (e) {
  stop(`The open would revert, so nothing was sent: ${(e instanceof Error ? e.message : String(e)).split("\n").slice(0, 3).join(" ")}`);
}
if (!SEND) {
  console.log("\n✓ Simulated: the open goes through. Run again with SEND=1 to open it.");
  process.exit(0);
}
// headroom so the new position's subscription (a call the Executor catches) isn't starved by the estimate
const gas = (await pub.estimateContractGas(call as unknown as Parameters<typeof pub.estimateContractGas>[0])) + EXECUTOR_HEADROOM;
const hash = await wallet.writeContract({ ...(call as unknown as Parameters<typeof wallet.writeContract>[0]), gas });
console.log(`  4 · Open sent: https://basescan.org/tx/${hash}`);
const receipt = await pub.waitForTransactionReceipt({ hash });
if (receipt.status !== "success") stop("The open reverted on-chain. Nothing was opened.");
const minted = parseEventLogs({ abi: nftAbi, logs: receipt.logs, eventName: "Transfer" }).find(
  (l) => l.address.toLowerCase() === chain.positionManager.toLowerCase() && l.args.from === zeroAddress && l.args.to.toLowerCase() === owner.toLowerCase(),
);
const id = minted?.args.id;
console.log(`
✓ Opened${id != null ? ` position #${id}` : ""} with Keep in range, in block ${receipt.blockNumber}.
  In the app: ${id != null ? `${APP}/position/base/${id}` : `${APP}/account/${owner}`}`);
