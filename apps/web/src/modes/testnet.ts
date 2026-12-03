// Everything the app needs to know about Testnet, in one place: chains, contracts, tokens, explorers, the indexer.
// Contract addresses come from the deploy scripts' address book (packages/shared/addresses/testnet.json).
import book from "@tsuneni/shared/addresses/testnet.json";
import { indexers } from "@tsuneni/shared";
import type { Address, Hex } from "viem";
import { baseSepolia, unichainSepolia } from "viem/chains";

export type ChainKey = "base" | "unichain";

export type Token = {
  address: Address;
  symbol: string;
  name: string;
  decimals: number;
  logo: string;
  /** a stable quote: priced at 1 in "Testnet pool price" terms */
  stable?: boolean;
};

export type PoolKey = { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address };

export type ChainId = typeof baseSepolia.id | typeof unichainSepolia.id;

export type ChainConfig = {
  key: ChainKey;
  id: ChainId;
  name: string;
  logo: string;
  rpc: string;
  explorer: string;
  executor: Address;
  /** older Executors: budgets and rules there still show (with their way out) */
  pastExecutors: Address[];
  baselineExecutor?: Address;
  positionManager: Address;
  stateView: Address;
  priceMover: Address;
  /** Try's funder (TestnetFunder), once deployed: grants test wallets their starting funds */
  funder?: Address;
  blockscoutApi: string;
  tokens: Token[];
  pools: Pool[];
  /** Try's pools (never the demo pool): a new test position opens in the least busy one */
  tryPools: Pool[];
};

export type Pool = { id: Hex; key: PoolKey; label: string };

type BookPool = PoolKey & { poolId: string };
const pct = (fee: number) => `${(fee / 10_000).toFixed(2)}%`;
/** Try's pools from the address book (written by the generation-4 deploy); before it, every pool but the demo one. */
function tryPoolsOf(entry: object, fallback: Pool[]): Pool[] {
  const list = (entry as { tryPools?: BookPool[] }).tryPools;
  if (!list?.length) return fallback;
  return list.map((p) => ({ id: p.poolId as Hex, key: { currency0: p.currency0, currency1: p.currency1, fee: p.fee, tickSpacing: p.tickSpacing, hooks: p.hooks }, label: `WETH/USDC ${pct(p.fee)}` }));
}

const usdcLogo = "/logos/usdc.png";
const wethLogo = "/logos/weth.png";

export const testnet = {
  mode: "testnet" as const,
  indexer: process.env.NEXT_PUBLIC_INDEXER_URL ?? indexers.testnet!,
  reactive: {
    id: 5318007,
    name: "Reactive Lasna",
    explorer: "https://lasna.reactscan.net",
    watcher: book.lasna.watcher as Address,
  },
  chains: {
    base: {
      key: "base",
      id: baseSepolia.id,
      name: "Base Sepolia",
      logo: "/logos/base.svg",
      rpc: "https://base-sepolia-rpc.publicnode.com",
      explorer: "https://base-sepolia.blockscout.com",
      executor: book.baseSepolia.executor as Address,
      pastExecutors: [
        "0x221a99aabf1d342b47215b74f0fa15f315564c91",
        "0xc5ec758a6983ab8d1647013f149b108a795a43b6",
        "0xb31967a765b9675602187eaa5c60e1dfdd05840c",
        "0x87c4aa23e698da905d30dd1be768cdcf29390945",
      ],
      baselineExecutor: book.baseSepolia.baselineExecutor as Address,
      positionManager: book.baseSepolia.positionManager as Address,
      stateView: "0x571291b572ed32ce6751a2cb2486ebee8defb9b4",
      priceMover: book.baseSepolia.priceMover as Address,
      funder: (book.baseSepolia as { testnetFunder?: string }).testnetFunder as Address | undefined,
      blockscoutApi: "https://base-sepolia.blockscout.com/api/v2",
      tokens: [
        { address: book.baseSepolia.usdc as Address, symbol: "USDC", name: "USD Coin", decimals: 6, logo: usdcLogo, stable: true },
        { address: book.baseSepolia.weth as Address, symbol: "WETH", name: "Wrapped Ether", decimals: 18, logo: wethLogo },
      ],
      pools: [
        { id: book.baseSepolia.testPool.poolId as Hex, key: book.baseSepolia.testPool as unknown as PoolKey, label: "WETH/USDC 0.30%" },
        { id: book.baseSepolia.triggerPool.poolId as Hex, key: book.baseSepolia.triggerPool as unknown as PoolKey, label: "WETH/USDC 0.20%" },
      ],
      tryPools: tryPoolsOf(book.baseSepolia, [
        { id: book.baseSepolia.triggerPool.poolId as Hex, key: book.baseSepolia.triggerPool as unknown as PoolKey, label: "WETH/USDC 0.20%" },
      ]),
    },
    unichain: {
      key: "unichain",
      id: unichainSepolia.id,
      name: "Unichain Sepolia",
      logo: "/logos/unichain.svg",
      rpc: "https://unichain-sepolia-rpc.publicnode.com",
      explorer: "https://unichain-sepolia.blockscout.com",
      executor: book.unichainSepolia.executor as Address,
      pastExecutors: ["0xa208543856f9c4b48324073ccb554cfefca069b8", "0x3aaec535f3a8f63ec0cb345c83720484203123a0", "0x681165ef2e04a969a4cb9640ca65bf4f26764672"],
      positionManager: book.unichainSepolia.positionManager as Address,
      stateView: "0xc199f1072a74d4e905aba1a84d9a45e2546b6222",
      priceMover: book.unichainSepolia.priceMover as Address,
      funder: (book.unichainSepolia as { testnetFunder?: string }).testnetFunder as Address | undefined,
      blockscoutApi: "https://unichain-sepolia.blockscout.com/api/v2",
      tokens: [
        { address: book.unichainSepolia.usdc as Address, symbol: "USDC", name: "USD Coin", decimals: 6, logo: usdcLogo, stable: true },
        { address: book.unichainSepolia.weth as Address, symbol: "WETH", name: "Wrapped Ether", decimals: 18, logo: wethLogo },
      ],
      pools: [
        { id: book.unichainSepolia.testPool.poolId as Hex, key: book.unichainSepolia.testPool as unknown as PoolKey, label: "WETH/USDC 0.30%" },
      ],
      tryPools: tryPoolsOf(book.unichainSepolia, [
        { id: book.unichainSepolia.testPool.poolId as Hex, key: book.unichainSepolia.testPool as unknown as PoolKey, label: "WETH/USDC 0.30%" },
      ]),
    },
  } satisfies Record<ChainKey, ChainConfig>,
  /** Our own Testnet wallet with S01–S03 positions and live rules: "View demo wallet". */
  demoWallet: "0xeB56Cd93bBFe22bD410D638bF37bBee915cC3664" as Address,
};

export const chainList: ChainConfig[] = [testnet.chains.base, testnet.chains.unichain];

export function chainById(id: number): ChainConfig | undefined {
  return chainList.find((c) => c.id === id);
}

export function tokenOn(chain: ChainConfig, address: string): Token | undefined {
  return chain.tokens.find((t) => t.address.toLowerCase() === address.toLowerCase());
}

/** Any of our pools on a chain: the demo and trigger pools, and Try's. */
export function poolOn(chain: ChainConfig, poolId: string) {
  return [...chain.pools, ...chain.tryPools].find((p) => p.id.toLowerCase() === poolId.toLowerCase());
}

/** The documentation site (apps/docs). */
export const DOCS_URL = "https://docs.tsuneni.84.46.247.92.sslip.io";

export const explorerTx = (chainId: number, hash: string) =>
  chainId === testnet.reactive.id ? `${testnet.reactive.explorer}/tx/${hash}` : `${chainById(chainId)?.explorer}/tx/${hash}`;
export const explorerAddress = (chainId: number, address: string) =>
  chainId === testnet.reactive.id
    ? `${testnet.reactive.explorer}/address/${address}`
    : `${chainById(chainId)?.explorer}/address/${address}`;

/** Below this the Watcher has about six reactions of fuel left (≈ 0.05 lREACT each on Lasna): the footer and Status
 * say "fuel low" before it runs out and reactions stop for everyone. */
export const WATCHER_LOW = 300_000_000_000_000_000n; // 0.3 lREACT
