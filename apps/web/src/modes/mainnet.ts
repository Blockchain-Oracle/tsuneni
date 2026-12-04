// Mainnet (live beta): Base and Unichain with the Watcher on Reactive mainnet. Addresses come from the address book
// (packages/shared/addresses/mainnet.json, each checked for code); the Executors and the Watcher fill in at the deploy.
// Its pools are the Watcher's allowlist: rules can only watch these.
import book from "@tsuneni/shared/addresses/mainnet.json";
import { type Address, type Hex, zeroAddress } from "viem";
import { indexerFor } from "./env";
import type { ModeConfig, Pool, PoolKey } from "./types";

type BookPool = PoolKey & { poolId: string };
const pct = (fee: number) => `${(fee / 10_000).toFixed(2)}%`;
const poolsOf = (list: BookPool[]): Pool[] =>
  list.map((p) => ({ id: p.poolId as Hex, key: { currency0: p.currency0, currency1: p.currency1, fee: p.fee, tickSpacing: p.tickSpacing, hooks: p.hooks }, label: `ETH/USDC ${pct(p.fee)}` }));

const eth = { address: zeroAddress, symbol: "ETH", name: "Ether", decimals: 18, logo: "/logos/eth.png" };
const weth = (address: string) => ({ address: address as Address, symbol: "WETH", name: "Wrapped Ether", decimals: 18, logo: "/logos/weth.png" });
const usdc = (address: string) => ({ address: address as Address, symbol: "USDC", name: "USD Coin", decimals: 6, logo: "/logos/usdc.png", stable: true });

export const mainnetConfig: ModeConfig = {
  mode: "mainnet",
  indexer: indexerFor("mainnet"),
  reactive: { id: 1597, name: "Reactive Network", explorer: "https://reactscan.net", watcher: (book.reactive.watcher || zeroAddress) as Address, copier: ((book.reactive as { copier?: string }).copier || undefined) as Address | undefined },
  chains: {
    base: {
      key: "base",
      id: 8453,
      name: "Base",
      logo: "/logos/base.svg",
      rpc: "https://base-rpc.publicnode.com",
      explorer: "https://base.blockscout.com",
      executor: (book.base.executor || zeroAddress) as Address,
      pastExecutors: [],
      copyExecutor: ((book.base as { copyExecutor?: string }).copyExecutor || undefined) as Address | undefined,
      universalRouter: ((book.base as { universalRouter?: string }).universalRouter || zeroAddress) as Address,
      v4Quoter: "0xe1a6c5803e3c44368b171bd680c7d32dfc92ca47" as Address,
      positionManager: book.base.positionManager as Address,
      stateView: book.base.stateView as Address,
      blockscoutApi: "https://base.blockscout.com/api/v2",
      // native ETH first: Mainnet's v4 liquidity sits in ETH pools
      tokens: [usdc(book.base.usdc), eth, weth(book.base.weth)],
      pools: poolsOf(book.base.pools as BookPool[]),
      tryPools: [],
    },
    unichain: {
      key: "unichain",
      id: 130,
      name: "Unichain",
      logo: "/logos/unichain.svg",
      rpc: "https://unichain-rpc.publicnode.com",
      explorer: "https://unichain.blockscout.com",
      executor: (book.unichain.executor || zeroAddress) as Address,
      pastExecutors: [],
      copyExecutor: ((book.unichain as { copyExecutor?: string }).copyExecutor || undefined) as Address | undefined,
      universalRouter: ((book.unichain as { universalRouter?: string }).universalRouter || zeroAddress) as Address,
      v4Quoter: "0xf885781cb68a0be66aa2ac7eda5fe72bde7da907" as Address,
      positionManager: book.unichain.positionManager as Address,
      stateView: book.unichain.stateView as Address,
      blockscoutApi: "https://unichain.blockscout.com/api/v2",
      tokens: [usdc(book.unichain.usdc), eth, weth(book.unichain.weth)],
      pools: poolsOf(book.unichain.pools as BookPool[]),
      tryPools: [],
    },
  },
  // our own small real position with live rules, once deployed (the deployer)
  demoWallet: "0xeB56Cd93bBFe22bD410D638bF37bBee915cC3664",
};

/** Deployed yet? Before the Executors exist, the Mainnet build says so instead of offering rules. */
export const mainnetLive = !!book.base.executor && !!book.unichain.executor && !!book.reactive.watcher;
