// Direct chain reads (viem): live price, position liquidity and amounts, uncollected fees, owner and approval,
// balances and gas budgets. ABI fragments follow v4-periphery's PositionManager and lens/StateView.
import { PERMIT2, permit2Abi } from "@/lib/permit2-abi";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { amountsForLiquidity, feesOwed } from "@tsuneni/shared";
import { type Address, type Hex, createPublicClient, encodeAbiParameters, erc20Abi, http, keccak256, pad, parseAbi, toHex, zeroAddress } from "viem";
import { type ChainConfig, anyChainById, chainById, MODE, reactiveViemChain, testnet, viemChain } from "@/modes/testnet";

export const positionManagerAbi = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "function getPoolAndPositionInfo(uint256 tokenId) view returns (PoolKey poolKey, uint256 info)",
  "function getPositionLiquidity(uint256 tokenId) view returns (uint128)",
  "function ownerOf(uint256 tokenId) view returns (address)",
  "function isApprovedForAll(address owner, address operator) view returns (bool)",
  "function getApproved(uint256 tokenId) view returns (address)",
  "function setApprovalForAll(address operator, bool approved)",
  "function approve(address spender, uint256 tokenId)",
]);

export const stateViewAbi = parseAbi([
  "function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
  "function getPositionInfo(bytes32 poolId, address owner, int24 tickLower, int24 tickUpper, bytes32 salt) view returns (uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128)",
  "function getFeeGrowthInside(bytes32 poolId, int24 tickLower, int24 tickUpper) view returns (uint256 feeGrowthInside0X128, uint256 feeGrowthInside1X128)",
  "function getLiquidity(bytes32 poolId) view returns (uint128)",
]);

// one client per chain, made on first use: either mode's two chains (the mode can switch in place), by id
const clients = new Map<number, ReturnType<typeof createPublicClient>>();

/** The Reactive chain, for the Watcher's views (Lasna on Testnet, Reactive mainnet on Mainnet). Its RPC has answered
 *  403 after bursts: read on demand, never on a timer. */
const reactiveClients = new Map<string, ReturnType<typeof createPublicClient>>();
export function reactiveClient(): ReturnType<typeof createPublicClient> {
  const had = reactiveClients.get(MODE);
  if (had) return had;
  const chain = reactiveViemChain(MODE);
  const c = createPublicClient({ chain, transport: http(chain.rpcUrls.default.http[0]) }) as ReturnType<typeof createPublicClient>;
  reactiveClients.set(MODE, c);
  return c;
}
const watcherAbi = parseAbi(["function poolRules(uint256 chainId, bytes32 poolId) view returns (bytes32[])", "function MAX_RULES_PER_POOL() view returns (uint256)"]);

/** How many rules the Watcher lists on a pool now, and its cap (`pool-rule-cap`). */
export async function poolLoad(chainId: number, poolId: Hex): Promise<{ rules: number; cap: number }> {
  const [list, cap] = await Promise.all([
    reactiveClient().readContract({ address: testnet.reactive.watcher, abi: watcherAbi, functionName: "poolRules", args: [BigInt(chainId), poolId] }),
    reactiveClient().readContract({ address: testnet.reactive.watcher, abi: watcherAbi, functionName: "MAX_RULES_PER_POOL" }).catch(() => 24n),
  ]);
  return { rules: list.length, cap: Number(cap) };
}

type Client = ReturnType<typeof createPublicClient>;
export function clientFor(chainId: number): Client {
  const had = clients.get(chainId);
  if (had) return had;
  const cfg = anyChainById(chainId);
  if (!cfg) throw new Error(`no client for chain ${chainId}`);
  const c = createPublicClient({ chain: viemChain(chainId), transport: http(cfg.rpc), batch: { multicall: true } }) as Client;
  clients.set(chainId, c);
  return c;
}

/** PositionInfo packs, from the lowest bit: 8 bits hasSubscriber · 24 tickLower · 24 tickUpper · 200 poolId (v4-periphery). */
export function decodePositionInfo(info: bigint) {
  const int24 = (v: bigint) => {
    const n = Number(v & 0xffffffn);
    return n >= 0x800000 ? n - 0x1000000 : n;
  };
  return { hasSubscriber: (info & 0xffn) !== 0n, tickLower: int24(info >> 8n), tickUpper: int24(info >> 32n) };
}

export type LivePosition = {
  chain: ChainConfig;
  tokenId: bigint;
  owner: Address | null; // null when burned
  poolKey: { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address };
  poolId: Hex;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
  /** the pool's active liquidity at the current tick (StateView.getLiquidity) */
  poolLiquidity: bigint;
  sqrtPriceX96: bigint;
  tick: number;
  amount0: bigint;
  amount1: bigint;
  fees0: bigint;
  fees1: bigint;
  executorApproved: boolean;
  /** each currency's symbol and decimals, from our token list or the token itself (native ETH for address 0) */
  symbols: [string, string];
  /** true when the id was never minted (v4 returns an empty pool key instead of reverting) */
  missing: boolean;
  readAt: number;
};

/** A v4 pool's id: keccak256(abi.encode(PoolKey)). */
export function poolIdOf(key: { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address }): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
      [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks],
    ),
  );
}

/** Everything live about one position, in two multicall rounds. */
export async function readPosition(chainId: number, tokenId: bigint): Promise<LivePosition> {
  const chain = chainById(chainId)!;
  const c = clientFor(chainId);
  const posm = chain.positionManager;
  const [owner, poolAndInfo, liquidity] = await Promise.all([
    c.readContract({ address: posm, abi: positionManagerAbi, functionName: "ownerOf", args: [tokenId] }).catch(() => null),
    c.readContract({ address: posm, abi: positionManagerAbi, functionName: "getPoolAndPositionInfo", args: [tokenId] }),
    c.readContract({ address: posm, abi: positionManagerAbi, functionName: "getPositionLiquidity", args: [tokenId] }).catch(() => 0n),
  ]);
  const [rawKey, info] = poolAndInfo;
  const poolKey = { ...rawKey, fee: Number(rawKey.fee), tickSpacing: Number(rawKey.tickSpacing) };
  const poolId = poolIdOf(poolKey);
  const { tickLower, tickUpper } = decodePositionInfo(info);
  const salt = pad(toHex(tokenId), { size: 32 });
  const [slot0, last, inside, approved, poolLiquidity] = await Promise.all([
    c.readContract({ address: chain.stateView, abi: stateViewAbi, functionName: "getSlot0", args: [poolId] }),
    c.readContract({ address: chain.stateView, abi: stateViewAbi, functionName: "getPositionInfo", args: [poolId, posm, tickLower, tickUpper, salt] }),
    c.readContract({ address: chain.stateView, abi: stateViewAbi, functionName: "getFeeGrowthInside", args: [poolId, tickLower, tickUpper] }),
    owner
      ? c.readContract({ address: posm, abi: positionManagerAbi, functionName: "isApprovedForAll", args: [owner, chain.executor] })
      : Promise.resolve(false),
    c.readContract({ address: chain.stateView, abi: stateViewAbi, functionName: "getLiquidity", args: [poolId] }).catch(() => 0n),
  ]);
  const [sqrtPriceX96, tick] = slot0;
  const symbolOf = async (addr: Address) => {
    if (addr === "0x0000000000000000000000000000000000000000") return "ETH";
    const known = chain.tokens.find((t) => t.address.toLowerCase() === addr.toLowerCase());
    if (known) return known.symbol;
    return c.readContract({ address: addr, abi: erc20Abi, functionName: "symbol" }).catch(() => addr.slice(0, 6));
  };
  const missing = !owner && poolKey.currency0 === "0x0000000000000000000000000000000000000000" && poolKey.currency1 === "0x0000000000000000000000000000000000000000";
  const symbols = missing ? (["?", "?"] as [string, string]) : ((await Promise.all([symbolOf(poolKey.currency0), symbolOf(poolKey.currency1)])) as [string, string]);
  const { amount0, amount1 } = amountsForLiquidity(tick, sqrtPriceX96, tickLower, tickUpper, liquidity);
  return {
    chain,
    tokenId,
    owner,
    poolKey,
    poolId,
    tickLower,
    tickUpper,
    liquidity,
    poolLiquidity,
    sqrtPriceX96,
    tick,
    amount0,
    amount1,
    fees0: feesOwed(liquidity, inside[0], last[1]),
    fees1: feesOwed(liquidity, inside[1], last[2]),
    executorApproved: approved,
    symbols,
    missing,
    readAt: Date.now(),
  };
}

export async function readSlot0(chainId: number, poolId: Hex) {
  const chain = chainById(chainId)!;
  const [sqrtPriceX96, tick] = await clientFor(chainId).readContract({
    address: chain.stateView,
    abi: stateViewAbi,
    functionName: "getSlot0",
    args: [poolId],
  });
  return { sqrtPriceX96, tick, readAt: Date.now() };
}

export type WalletLine = { chain: ChainConfig; eth: bigint; tokens: { address: Address; balance: bigint }[] };

/** Native ETH and the mode's tokens, per chain. */
export async function readWallet(chain: ChainConfig, user: Address): Promise<WalletLine> {
  const c = clientFor(chain.id);
  // native ETH (the zero address, in Mainnet's token list) has no balanceOf: it's the native balance
  const native = (a: Address) => a === zeroAddress;
  const [eth, ...balances] = await Promise.all([
    c.getBalance({ address: user }),
    ...chain.tokens.map((t) => (native(t.address) ? Promise.resolve(0n) : c.readContract({ address: t.address, abi: erc20Abi, functionName: "balanceOf", args: [user] }))),
  ]);
  return { chain, eth, tokens: chain.tokens.map((t, i) => ({ address: t.address, balance: native(t.address) ? eth : balances[i]! })) };
}

/** A payout the wallet refused when it was sent (or a cross-chain arrival it couldn't take), kept for it at the Executor. */
export type Kept = { address: Address; symbol: string; decimals: number; amount: bigint };
/** A live Permit2 allowance from the user to an Executor (token orders, a next step, open with rules). */
export type Allowance = { token: Address; symbol: string; decimals: number; amount: bigint; expiration: number };
export type BudgetLine = { chain: ChainConfig; executor: Address; current: boolean; balance: bigint; owed: bigint; approved: boolean; kept: Kept[]; allowances: Allowance[] };

/** The user's gas budget and what's owed at each Executor (current and past), plus the v4 approval per Executor.
 *  `strict` throws on any unreadable budget, debt or kept payout instead of reading it as zero: a plan that moves
 *  funds (Keep it) must never skip one it couldn't see. */
export async function readBudgets(chain: ChainConfig, user: Address, opts: { strict?: boolean } = {}): Promise<BudgetLine[]> {
  const c = clientFor(chain.id);
  const soft = <T,>(p: Promise<T>, fallback: T) => (opts.strict ? p : p.catch(() => fallback));
  const executors = [chain.executor, ...chain.pastExecutors];
  return Promise.all(
    executors.map(async (executor, i) => {
      const keepable = [{ address: zeroAddress as Address, symbol: "ETH", decimals: 18 }, ...chain.tokens.filter((t) => t.address !== zeroAddress)];
      const now = Math.floor(Date.now() / 1000);
      const [balance, owed, approved, allowed, ...held] = await Promise.all([
        soft(c.readContract({ address: executor, abi: executorAbi, functionName: "budget", args: [user] }), 0n),
        soft(c.readContract({ address: executor, abi: executorAbi, functionName: "owed", args: [user] }), 0n),
        c.readContract({ address: chain.positionManager, abi: positionManagerAbi, functionName: "isApprovedForAll", args: [user, executor] }),
        // what this Executor may still pull through Permit2, per token (live ones only)
        Promise.all(
          chain.tokens.map((t) =>
            c
              .readContract({ address: PERMIT2, abi: permit2Abi, functionName: "allowance", args: [user, t.address, executor] })
              .then(([amount, expiration]) => ({ token: t.address, symbol: t.symbol, decimals: t.decimals, amount, expiration: Number(expiration) }))
              .catch(() => null),
          ),
        ),
        ...keepable.map((t) => soft(c.readContract({ address: executor, abi: executorAbi, functionName: "claimable", args: [user, t.address] }), 0n)),
      ]);
      const kept = keepable.map((t, j) => ({ address: t.address, symbol: t.symbol, decimals: t.decimals, amount: held[j] as bigint })).filter((k) => k.amount > 0n);
      const allowances = (allowed as (Allowance | null)[]).filter((a): a is Allowance => !!a && a.amount > 0n && a.expiration > now);
      return { chain, executor, current: i === 0, balance: balance as bigint, owed: owed as bigint, approved: approved as boolean, kept, allowances };
    }),
  );
}

/** The wallet's v4 position NFTs on a chain, from Blockscout's holdings (keyless). Throws when Blockscout can't answer. */
export async function ownedPositionIds(chain: ChainConfig, user: Address): Promise<bigint[]> {
  const ids: bigint[] = [];
  let next: string | null = "";
  for (let page = 0; page < 5 && next !== null; page++) {
    const url: string = `${chain.blockscoutApi}/addresses/${user}/nft?type=ERC-721${next}`;
    const res = await fetch(url, { headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(`blockscout ${res.status}`);
    const body = (await res.json()) as {
      items: { id: string; token: { address_hash?: string; address?: string } }[];
      next_page_params: Record<string, string> | null;
    };
    for (const item of body.items) {
      const addr = (item.token.address_hash ?? item.token.address ?? "").toLowerCase();
      if (addr === chain.positionManager.toLowerCase()) ids.push(BigInt(item.id));
    }
    next = body.next_page_params ? "&" + new URLSearchParams(body.next_page_params).toString() : null;
  }
  return ids;
}
