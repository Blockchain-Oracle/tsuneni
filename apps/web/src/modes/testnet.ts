// Everything the app needs to know about Testnet, in one place: chains, contracts, tokens, explorers, the indexer.
// Contract addresses come from the deploy scripts' address book (packages/shared/addresses/testnet.json).
import book from "@tsuneni/shared/addresses/testnet.json";
import { reactiveMainnet } from "@tsuneni/shared";
import { type Address, type Hex, zeroAddress } from "viem";
import { mainnetConfig } from "./mainnet";
import { BUILD_MODE, indexerFor, type Mode } from "./env";
import type { ChainConfig, ModeConfig, Pool, PoolKey, Token } from "./types";
import { arbitrum, base, baseSepolia, reactiveTestnet, robinhood, unichain, unichainSepolia } from "viem/chains";

export type { ChainConfig, ChainId, ChainKey, ModeConfig, Pool, PoolKey, Token } from "./types";
export { BUILD_MODE, MODE_COOKIE, type Mode } from "./env";

/*
 * Two worlds, Testnet and Mainnet (Reactive forbids mixing them), in one app. The values below are live bindings:
 * `setMode()` reassigns them in the browser, and every module reading them at call time sees the new mode. The server
 * never reassigns them (one module graph serves every request), so it always renders the build's own mode; the
 * browser switches after hydration (ModeRoot). Anything computed from them once, at load, would go stale: compute
 * it in a function or a component instead.
 */
export let MODE: Mode = BUILD_MODE;
export let IS_TESTNET = BUILD_MODE === "testnet";
/** the mode as people read it, and the Watcher's fuel */
export let MODE_NAME = IS_TESTNET ? "Testnet" : "Mainnet beta";
export let FUEL = IS_TESTNET ? "lREACT" : "REACT";
/** where prices come from, as the UI names it */
export let POOL_TAG = IS_TESTNET ? "Testnet pool" : "Mainnet pool";
/** the other mode's app (the pill's link), when deployed */
export const OTHER_MODE_URL = process.env.NEXT_PUBLIC_OTHER_MODE_URL ?? "";

type BookPool = PoolKey & { poolId: string };
const pct = (fee: number) => `${(fee / 10_000).toFixed(2)}%`;
/** The landing's live-loop pool from the address book (SeedLoop.s.sol), once seeded. */
function loopPoolOf(entry: object, field: "loop" | "bench" = "loop"): Pool | undefined {
  const l = (entry as { loop?: BookPool; bench?: BookPool })[field];
  const tag = field === "loop" ? "live loop" : "bench";
  return l ? { id: l.poolId as Hex, key: { currency0: l.currency0, currency1: l.currency1, fee: l.fee, tickSpacing: l.tickSpacing, hooks: l.hooks }, label: `WETH/USDC ${pct(l.fee)} · ${tag}` } : undefined;
}
/** Try's pools from the address book (written by the generation-4 deploy); before it, every pool but the demo one. */
function tryPoolsOf(entry: object, fallback: Pool[]): Pool[] {
  const list = (entry as { tryPools?: BookPool[] }).tryPools;
  if (!list?.length) return fallback;
  return list.map((p) => ({ id: p.poolId as Hex, key: { currency0: p.currency0, currency1: p.currency1, fee: p.fee, tickSpacing: p.tickSpacing, hooks: p.hooks }, label: `WETH/USDC ${pct(p.fee)}` }));
}

const usdcLogo = "/logos/usdc.png";
const wethLogo = "/logos/weth.png";

export const testnetConfig = {
  mode: "testnet" as const,
  indexer: indexerFor("testnet"),
  reactive: {
    id: 5318007,
    name: "Reactive Lasna",
    explorer: "https://lasna.reactscan.net",
    watcher: book.lasna.watcher as Address,
    copier: (book.lasna as { copier?: string }).copier as Address | undefined,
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
        "0x149f1d59df38d4e90abbfa7c3952233a0afb8258", // generation 4
      ],
      copyExecutor: (book.baseSepolia as { copyExecutor?: string }).copyExecutor as Address | undefined,
      universalRouter: ((book.baseSepolia as { universalRouter?: string }).universalRouter || zeroAddress) as Address,
      v4Quoter: "0x5e6b8b8afa7e5cef6c09dd2a67aba9fb12c75623" as Address,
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
      loopPool: loopPoolOf(book.baseSepolia),
      benchPool: loopPoolOf(book.baseSepolia, "bench"),
    },
    unichain: {
      key: "unichain",
      id: unichainSepolia.id,
      name: "Unichain Sepolia",
      logo: "/logos/unichain.svg",
      rpc: "https://unichain-sepolia-rpc.publicnode.com",
      explorer: "https://unichain-sepolia.blockscout.com",
      executor: book.unichainSepolia.executor as Address,
      pastExecutors: [
        "0xa208543856f9c4b48324073ccb554cfefca069b8",
        "0x3aaec535f3a8f63ec0cb345c83720484203123a0",
        "0x681165ef2e04a969a4cb9640ca65bf4f26764672",
        "0xa683b48fe94972467a5db215a77f1d7b49a8eff0", // generation 4
      ],
      copyExecutor: (book.unichainSepolia as { copyExecutor?: string }).copyExecutor as Address | undefined,
      universalRouter: ((book.unichainSepolia as { universalRouter?: string }).universalRouter || zeroAddress) as Address,
      v4Quoter: "0x572b9cdbcd8c2b8f3fe849b9d250f35284455d7f" as Address,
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
      benchPool: loopPoolOf(book.unichainSepolia, "bench"),
    },
  } satisfies ModeConfig["chains"],
  /** Our own Testnet wallet with S01–S03 positions and live rules: "View demo wallet". */
  demoWallet: "0xeB56Cd93bBFe22bD410D638bF37bBee915cC3664" as Address,
  demoLeader: (book as { demoLeader?: string }).demoLeader as Address | undefined,
} satisfies ModeConfig;

export { mainnetConfig };
export const configFor = (m: Mode): ModeConfig => (m === "testnet" ? testnetConfig : mainnetConfig);

/** The active mode's config (the name stays `testnet`, as every import has it). */
export let testnet: ModeConfig = configFor(BUILD_MODE);
/** A mode's chains in order: Base, Unichain, then the Mainnet-only ones that are deployed. */
const listOf = (c: ModeConfig): ChainConfig[] => Object.values(c.chains).filter((x): x is ChainConfig => !!x);
export let chainList: ChainConfig[] = listOf(testnet);

/** Every chain, both modes: for anything keyed by a chain id that may come from either (explorer links, clients). */
export const allChains: ChainConfig[] = [...listOf(testnetConfig), ...listOf(mainnetConfig)];
const TESTNET_IDS = new Set<number>([testnetConfig.chains.base.id, testnetConfig.chains.unichain.id, testnetConfig.reactive.id]);
/** Which mode a chain id belongs to (Reactive's two chains included). */
export const modeOfChain = (id: number): Mode => (TESTNET_IDS.has(id) ? "testnet" : "mainnet");

/** The chain a Move or a copy can reach from this one: Base and Unichain, whose Executors are each other's peers with
 *  Across routes between them. Arbitrum and Robinhood Chain have no peer: a Move there stays on its own chain. */
export function pairedChain(c: { key: string }): ChainConfig | undefined {
  const to = c.key === "base" ? "unichain" : c.key === "unichain" ? "base" : null;
  return to ? chainList.find((x) => x.key === to) : undefined;
}

/** One of the active mode's chains, by id (undefined for the other mode's). */
export function chainById(id: number): ChainConfig | undefined {
  return chainList.find((c) => c.id === id);
}
/** Any of the four chains, by id. */
export function anyChainById(id: number): ChainConfig | undefined {
  return allChains.find((c) => c.id === id);
}

export function tokenOn(chain: ChainConfig, address: string): Token | undefined {
  return chain.tokens.find((t) => t.address.toLowerCase() === address.toLowerCase());
}

/** Any of our pools on a chain: the demo and trigger pools, and Try's. */
export function poolOn(chain: ChainConfig, poolId: string) {
  return [...chain.pools, ...chain.tryPools, ...(chain.loopPool ? [chain.loopPool] : []), ...(chain.benchPool ? [chain.benchPool] : [])].find((p) => p.id.toLowerCase() === poolId.toLowerCase());
}

/** The landing's one-tap live loop (Testnet, Base Sepolia): its pool, the demo wallet's Keep-in-range rule there, and
 *  the tick it started from (SeedLoop.s.sol writes it). Absent until seeded, and on Mainnet. */
type BookLoop = PoolKey & { poolId: string; ruleId: number; tokenId: number; home: number };
const bookLoop = (book.baseSepolia as { loop?: BookLoop }).loop;
const TESTNET_LOOP = bookLoop
  ? {
      chainId: baseSepolia.id,
      poolId: bookLoop.poolId as Hex,
      key: { currency0: bookLoop.currency0, currency1: bookLoop.currency1, fee: bookLoop.fee, tickSpacing: bookLoop.tickSpacing, hooks: bookLoop.hooks } as PoolKey,
      ruleId: BigInt(bookLoop.ruleId),
      home: bookLoop.home,
    }
  : null;
export let LIVE_LOOP = IS_TESTNET ? TESTNET_LOOP : null;

const listeners = new Set<() => void>();
/** Switch the browser to the other world. A no-op on the server, which always serves the build's own mode. */
export function setMode(m: Mode) {
  if (typeof window === "undefined" || m === MODE) return;
  MODE = m;
  IS_TESTNET = m === "testnet";
  MODE_NAME = IS_TESTNET ? "Testnet" : "Mainnet beta";
  FUEL = IS_TESTNET ? "lREACT" : "REACT";
  POOL_TAG = IS_TESTNET ? "Testnet pool" : "Mainnet pool";
  testnet = configFor(m);
  chainList = listOf(testnet);
  LIVE_LOOP = IS_TESTNET ? TESTNET_LOOP : null;
  for (const f of listeners) f();
}
export function onModeChange(f: () => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}

/** The documentation site (apps/docs). */
export const DOCS_URL = "https://docs.tsuneni.84.46.247.92.sslip.io";

/** An explorer page on any of the six chains (both modes' action chains and both Reactive chains). */
const explorerOf = (chainId: number) =>
  chainId === testnetConfig.reactive.id ? testnetConfig.reactive.explorer : chainId === mainnetConfig.reactive.id ? mainnetConfig.reactive.explorer : anyChainById(chainId)?.explorer;
export const explorerTx = (chainId: number, hash: string) => `${explorerOf(chainId)}/tx/${hash}`;
export const explorerAddress = (chainId: number, address: string) => `${explorerOf(chainId)}/address/${address}`;

/** viem's chain for Reactive in a mode: Lasna (Testnet) or Reactive mainnet. */
export const reactiveViemChain = (m: Mode = MODE) => (m === "testnet" ? reactiveTestnet : reactiveMainnet);

/** Below this the Watcher has about six reactions of fuel left (≈ 0.05 lREACT each on Lasna): the footer and Status
 * say "fuel low" before it runs out and reactions stop for everyone. (The same on Mainnet: REACT, same gas price.) */
export const WATCHER_LOW = 300_000_000_000_000_000n; // 0.3 lREACT / REACT

/** viem's chain object for one of this mode's chains (clients, wallet clients) */
const VIEM_CHAINS = [baseSepolia, unichainSepolia, base, unichain, arbitrum, robinhood] as const;
export const viemChain = (id: number) => VIEM_CHAINS.find((c) => c.id === id) ?? base;
