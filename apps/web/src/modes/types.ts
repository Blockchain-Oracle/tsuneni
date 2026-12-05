// The shapes every mode's config fills (Testnet and Mainnet): chains, tokens, pools.
import type { Address, Hex } from "viem";

/** Base and Unichain run in both modes; Arbitrum and Robinhood Chain are Mainnet only (Reactive's testnet reaches
 *  neither). */
export type ChainKey = "base" | "unichain" | "arbitrum" | "robinhood";
export type ExtraChainKey = Exclude<ChainKey, "base" | "unichain">;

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

/** Base Sepolia · Unichain Sepolia (Testnet), Base · Unichain · Arbitrum · Robinhood Chain (Mainnet) */
export type ChainId = 84532 | 1301 | 8453 | 130 | 42161 | 4663;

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
  /** generation 5: follows and their copies land here (its own gas budget); absent before it is deployed */
  copyExecutor?: Address;
  baselineExecutor?: Address;
  positionManager: Address;
  stateView: Address;
  /** Trade's Swap: the Universal Router (2.1.2, from the address book) and v4's quoter (Uniswap's v4 deployments,
   *  `refs/uniswap-sdks/sdks/sdk-core/src/addresses.ts`; each checked on-chain to name this chain's PoolManager) */
  universalRouter: Address;
  v4Quoter: Address;
  /** "Move the price" (Testnet only: Mainnet prices move on their own) */
  priceMover?: Address;
  /** Try's funder (TestnetFunder), once deployed: grants test wallets their starting funds (Testnet only) */
  funder?: Address;
  blockscoutApi: string;
  /** a word every rule on this chain carries before it is saved (Robinhood Chain: its stock tokens are not for US
   *  persons, so the ticket asks once) */
  notice?: "non-us";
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
  /** the Watcher runs rules; the Copier (generation 5) watches followed wallets, on its own fuel */
  reactive: { id: number; name: string; explorer: string; watcher: Address; copier?: Address };
  /** Base and Unichain always; the Mainnet-only chains once their Executors are deployed */
  chains: Record<"base" | "unichain", ChainConfig> & Partial<Record<ExtraChainKey, ChainConfig>>;
  /** our own wallet with positions and live rules: "View demo wallet" */
  demoWallet: Address;
  /** Try's demo trader (a server key, Testnet only): a visitor follows it and presses Make it trade */
  demoLeader?: Address;
};
