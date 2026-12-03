// Fuel: let go of pools the Watcher still listens to only for rules that have expired.
//
// The Watcher drops an expired rule lazily, on a swap that reaches its scan or on a cron tick. A swap that lands in a
// pool's quiet band returns before that scan, so a pool whose only rules have expired can keep costing a reaction on
// every swap. Re-announcing such a rule (Executor.reannounce, permissionless) makes the Watcher see it expired and
// unlist it, which unsubscribes the pool when it held the last reference.
//
// Safety: a rule is re-announced only when the Executor's own copy is expired too (a renewed rule would be live again
// and could act at once), and only for pools where every rule holding a reference is expired. Each re-announcement
// costs one reaction, so a pool is released only if it saw swaps recently (a pool nobody trades costs nothing).
//
//   node src/release-expired.ts          (lists; SEND=1 sends the reannounce transactions with the deployer key)
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Address, type Hex, createPublicClient, createWalletClient, http, keccak256, encodeAbiParameters, parseAbiItem } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia, unichainSepolia } from "viem/chains";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const book = JSON.parse(readFileSync(join(root, "packages/shared/addresses/testnet.json"), "utf8"));
const executorAbi = JSON.parse(readFileSync(join(root, "contracts/out/Executor.sol/Executor.json"), "utf8")).abi;
const watcherAbi = JSON.parse(readFileSync(join(root, "contracts/out/Watcher.sol/Watcher.json"), "utf8")).abi;
const lasna = createPublicClient({ transport: http("https://lasna-rpc.rnk.dev") });
const SWAP = parseAbiItem("event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)");
const LOOKBACK_DAYS = Number(process.env.LOOKBACK_DAYS ?? 3);

const chains = [
  { key: "baseSepolia", chain: baseSepolia, rpc: "https://base-sepolia-rpc.publicnode.com", blockS: 2 },
  { key: "unichainSepolia", chain: unichainSepolia, rpc: "https://sepolia.unichain.org", blockS: 1 },
] as const;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const now = BigInt(Math.floor(Date.now() / 1000));
const poolKey = (chainId: bigint, poolId: Hex) => keccak256(encodeAbiParameters([{ type: "uint256" }, { type: "bytes32" }], [chainId, poolId]));

type M = {
  owner: Address; status: number; listed: boolean; actionRef: boolean; targetRef: boolean; expiresAt: number;
  triggerChainId: bigint; triggerPool: Hex; actionPool: Hex; targetPool: Hex; targetChainId: bigint; inFlight: bigint; chainId: bigint;
};
type Holder = { chainId: bigint; ruleId: bigint; expired: boolean };
const holders = new Map<string, { chainId: bigint; poolId: Hex; rules: Holder[] }>();
const hold = (chainId: bigint, poolId: Hex, h: Holder) => {
  const k = poolKey(chainId, poolId);
  if (!holders.has(k)) holders.set(k, { chainId, poolId, rules: [] });
  holders.get(k)!.rules.push(h);
};

for (const c of chains) {
  const cfg = book[c.key];
  const pub = createPublicClient({ chain: c.chain, transport: http(c.rpc) });
  const next = (await pub.readContract({ address: cfg.executor, abi: executorAbi, functionName: "nextRuleId" })) as bigint;
  for (let id = 1n; id < next; id++) {
    const m = (await lasna.readContract({ address: book.lasna.watcher, abi: watcherAbi, functionName: "rule", args: [BigInt(c.chain.id), id] })) as M;
    await sleep(40);
    if (!m.listed && !m.actionRef && !m.targetRef) continue;
    // the Executor's own copy decides: expired there too, and nothing in flight
    const [, , , v] = (await pub.readContract({ address: cfg.executor, abi: executorAbi, functionName: "getRule", args: [id] })) as [
      Address, number, number, { status: number; expiresAt: number },
    ];
    const expired = m.inFlight === 0n && v.expiresAt !== 0 && BigInt(v.expiresAt) < now - 60n && m.expiresAt !== 0 && BigInt(m.expiresAt) < now;
    const h = { chainId: BigInt(c.chain.id), ruleId: id, expired };
    if (m.listed) hold(m.triggerChainId, m.triggerPool, h);
    if (m.actionRef) hold(BigInt(c.chain.id), m.actionPool, h);
    if (m.targetRef) hold(m.targetChainId, m.targetPool, h);
  }
  console.log(`${c.key}: ${next - 1n} rules read`);
}

// pools held only by expired rules, with their recent swaps
const release: { chainId: bigint; poolId: Hex; rules: Holder[]; swaps: number }[] = [];
for (const [, p] of holders) {
  const live = p.rules.filter((r) => !r.expired).length;
  const c = chains.find((x) => BigInt(x.chain.id) === p.chainId)!;
  const pub = createPublicClient({ chain: c.chain, transport: http(c.rpc) });
  const head = await pub.getBlockNumber();
  const span = BigInt(Math.floor((LOOKBACK_DAYS * 86_400) / c.blockS));
  let swaps = 0;
  if (live === 0) {
    // in 40k-block steps (the public RPCs cap a log range)
    for (let from = head - span; from <= head; from += 40_000n) {
      const to = from + 39_999n > head ? head : from + 39_999n;
      const logs = await pub.getLogs({ address: book[c.key].poolManager, event: SWAP, args: { id: p.poolId }, fromBlock: from, toBlock: to });
      swaps += logs.length;
      await sleep(100);
    }
  }
  console.log(`${c.key} ${p.poolId.slice(0, 10)}… · ${p.rules.length} holding (${live} live)${live === 0 ? ` · ${swaps} swaps in ${LOOKBACK_DAYS} d` : ""}`);
  if (live === 0) release.push({ chainId: p.chainId, poolId: p.poolId, rules: p.rules, swaps });
}

// re-announce only where it pays: a pool that saw at least as many swaps as rules to re-announce
const worth = release.filter((r) => r.swaps >= r.rules.length);
const ids = new Map<bigint, Set<bigint>>();
for (const r of worth) for (const h of r.rules) (ids.get(h.chainId) ?? ids.set(h.chainId, new Set()).get(h.chainId)!).add(h.ruleId);
console.log(`\n${release.length} pools held only by expired rules; ${worth.length} saw enough swaps to be worth releasing`);
for (const [chainId, set] of ids) console.log(`chain ${chainId}: reannounce ${[...set].join(", ")}`);

if (process.env.SEND && ids.size) {
  const key = `0x${readFileSync(join(homedir(), ".secrets/tsuneni/testnet-deployer.key"), "utf8").trim().replace(/^0x/, "")}` as Hex;
  for (const [chainId, set] of ids) {
    const c = chains.find((x) => BigInt(x.chain.id) === chainId)!;
    const w = createWalletClient({ account: privateKeyToAccount(key), chain: c.chain, transport: http(c.rpc) });
    const pub = createPublicClient({ chain: c.chain, transport: http(c.rpc) });
    const extra = c.key === "unichainSepolia" ? { maxFeePerGas: 6_000_000n, maxPriorityFeePerGas: 2_000_000n } : {};
    // read each rule again right before sending: one renewed since the scan would be live again and could act at once
    const still: bigint[] = [];
    for (const id of set) {
      const [, , , v] = (await pub.readContract({ address: book[c.key].executor, abi: executorAbi, functionName: "getRule", args: [id] })) as [Address, number, number, { expiresAt: number }];
      if (v.expiresAt !== 0 && BigInt(v.expiresAt) < BigInt(Math.floor(Date.now() / 1000)) - 60n) still.push(id);
      else console.log(`${c.key}: rule ${id} was renewed, left alone`);
    }
    if (!still.length) continue;
    const hash = await w.writeContract({ address: book[c.key].executor, abi: executorAbi, functionName: "reannounce", args: [still], ...extra });
    const rc = await pub.waitForTransactionReceipt({ hash });
    console.log(`${c.key}: reannounce ${rc.status} ${hash}`);
    if (rc.status !== "success") throw new Error("reannounce reverted: stopping");
  }
}
