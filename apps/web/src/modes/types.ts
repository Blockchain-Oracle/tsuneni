// The shapes every mode's config fills (Testnet and Mainnet): chains, tokens, pools.
import type { Address, Hex } from "viem";

export type ChainKey = "base" | "unichain";

export type Token = {
  address: Address;
  symbol: string;
  name: string;
  decimals: number;
  logo: string;
  /** a stable quote: priced at 1 in "pool price" terms */
  stable?: boolean;
};

export type PoolKey = { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address };

/** Base Sepolia · Unichain Sepolia (Testnet), Base · Unichain (Mainnet) */
export type ChainId = 84532 | 1301 | 8453 | 130;

export type Pool = { id: Hex; key: PoolKey; label: string };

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
  /** "Move the price" (Testnet only: Mainnet prices move on their own) */
  priceMover?: Address;
  /** Try's funder (TestnetFunder), once deployed: grants test wallets their starting funds (Testnet only) */
  funder?: Address;
  blockscoutApi: string;
  tokens: Token[];
  pools: Pool[];
  /** Try's pools (never the demo pool): a new test position opens in the least busy one (Testnet only) */
  tryPools: Pool[];
  /** the landing's one-tap live loop: its own pool (named in Activity, never offered as a choice; Testnet, Base only) */
  loopPool?: Pool;
  /** the evidence pack's bench pool: measured loops only (named in Activity, never offered as a choice; Testnet) */
  benchPool?: Pool;
};

export type ModeConfig = {
  mode: "testnet" | "mainnet";
  indexer: string;
  reactive: { id: number; name: string; explorer: string; watcher: Address };
  chains: Record<ChainKey, ChainConfig>;
  /** our own wallet with positions and live rules: "View demo wallet" */
  demoWallet: Address;
};
