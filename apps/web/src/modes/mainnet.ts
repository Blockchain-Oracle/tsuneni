// Mainnet (live beta): Base, Unichain, Arbitrum and Robinhood Chain, with the Watcher on Reactive mainnet. Addresses
// come from the address book (packages/shared/addresses/mainnet.json, each checked for code); a chain joins the app once
// its Executor is deployed there. Its pools are the Watcher's allowlist: rules can only watch these.
import book from "@tsuneni/shared/addresses/mainnet.json";
import { type Address, type Hex, zeroAddress } from "viem";
import { indexerFor } from "./env";
import type { ChainConfig, ModeConfig, Pool, PoolKey, Token } from "./types";

type BookPool = PoolKey & { poolId: string };
// "0.05%", "0.01%", "0.25%": two decimals, as every pool label in the app
const pct = (fee: number) => `${(fee / 10_000).toFixed(2)}%`;
const symOf = (tokens: Token[], a: string) => tokens.find((t) => t.address.toLowerCase() === a.toLowerCase())?.symbol ?? "?";
// a stable quote goes second ("SPY/USDG"), whichever currency it is
const poolsOf = (list: BookPool[], tokens: Token[]): Pool[] =>
  list.map((p) => {
    const [a, b] = [symOf(tokens, p.currency0), symOf(tokens, p.currency1)];
    const stable0 = tokens.find((t) => t.address.toLowerCase() === p.currency0.toLowerCase())?.stable;
    return { id: p.poolId as Hex, key: { currency0: p.currency0, currency1: p.currency1, fee: p.fee, tickSpacing: p.tickSpacing, hooks: p.hooks }, label: `${stable0 ? `${b}/${a}` : `${a}/${b}`} ${pct(p.fee)}` };
  });

const eth = { address: zeroAddress, symbol: "ETH", name: "Ether", decimals: 18, logo: "/logos/eth.png" };
const weth = (address: string) => ({ address: address as Address, symbol: "WETH", name: "Wrapped Ether", decimals: 18, logo: "/logos/weth.png" });
const usdc = (address: string) => ({ address: address as Address, symbol: "USDC", name: "USD Coin", decimals: 6, logo: "/logos/usdc.png", stable: true });
const erc20 = (address: string, symbol: string, name: string, decimals: number, stable?: boolean, logo = ""): Token => ({ address: address as Address, symbol, name, decimals, logo, ...(stable ? { stable } : {}) });

const live = (a: string | undefined) => !!a && a !== zeroAddress;
type BookChain = { executor: string; copyExecutor: string; universalRouter: string; positionManager: string; stateView: string; usdc: string; weth: string; pools: BookPool[] };
const opt = (a: string | undefined) => (live(a) ? (a as Address) : undefined);

// Arbitrum: native USDC (Circle) and WBTC, Uniswap's v4 deployment (sdk-core addresses), Arbitrum's Blockscout
const arb = book.arbitrum as BookChain;
const arbTokens: Token[] = [usdc(arb.usdc), eth, weth(arb.weth), erc20("0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f", "WBTC", "Wrapped BTC", 8, false, "/logos/wbtc.png")];
const arbitrum: ChainConfig | undefined = live(arb.executor)
  ? {
      key: "arbitrum",
      id: 42161,
      name: "Arbitrum",
      logo: "/logos/arbitrum.png",
      rpc: "https://arb1.arbitrum.io/rpc", // PublicNode refuses Arbitrum logs without a personal token (5 Dec)
      explorer: "https://arbiscan.io",
      executor: arb.executor as Address,
      pastExecutors: [],
      copyExecutor: opt(arb.copyExecutor),
      universalRouter: arb.universalRouter as Address,
      v4Quoter: "0x8928074ca1b241d8ec02815881c1af11e8bc5219" as Address,
      positionManager: arb.positionManager as Address,
      stateView: arb.stateView as Address,
      blockscoutApi: "https://arbitrum.blockscout.com/api/v2",
      tokens: arbTokens,
      pools: poolsOf(arb.pools, arbTokens),
      tryPools: [],
    }
  : undefined;

// Robinhood Chain: USDG (Paxos's Global Dollar) is its dollar, and Robinhood's stock tokens trade against it and ETH
const rh = book.robinhood as BookChain;
const rhTokens: Token[] = [
  erc20(rh.usdc, "USDG", "Global Dollar", 6, true, "/logos/usdg.png"),
  eth,
  weth(rh.weth),
  erc20("0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC", "NVDA", "NVIDIA", 18, false, "/logos/nvda.png"),
  erc20("0x117cc2133c37B721F49dE2A7a74833232B3B4C0C", "SPY", "S&P 500 ETF", 18, false, "/logos/spdr.png"),
];
const robinhood: ChainConfig | undefined = live(rh.executor)
  ? {
      key: "robinhood",
      id: 4663,
      name: "Robinhood Chain",
      logo: "/logos/robinhood.png",
      rpc: "https://rpc.mainnet.chain.robinhood.com",
      explorer: "https://robinhoodchain.blockscout.com",
      executor: rh.executor as Address,
      pastExecutors: [],
      copyExecutor: opt(rh.copyExecutor),
      universalRouter: rh.universalRouter as Address,
      v4Quoter: "0x8dc178efb8111bb0973dd9d722ebeff267c98f94" as Address,
      positionManager: rh.positionManager as Address,
      stateView: rh.stateView as Address,
      blockscoutApi: "https://robinhoodchain.blockscout.com/api/v2",
      notice: "non-us",
      tokens: rhTokens,
      pools: poolsOf(rh.pools, rhTokens),
      tryPools: [],
    }
  : undefined;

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
      pools: poolsOf(book.base.pools as BookPool[], [usdc(book.base.usdc), eth]),
      tryPools: [],
    },
    unichain: {
      key: "unichain",
      id: 130,
      name: "Unichain",
      logo: "/logos/unichain.svg",
      rpc: "https://mainnet.unichain.org", // PublicNode refuses older Unichain logs without a personal token (5 Dec)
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
      pools: poolsOf(book.unichain.pools as BookPool[], [usdc(book.unichain.usdc), eth]),
      tryPools: [],
    },
    ...(arbitrum ? { arbitrum } : {}),
    ...(robinhood ? { robinhood } : {}),
  },
  // our own small real position with live rules, once deployed (the deployer)
  demoWallet: "0xeB56Cd93bBFe22bD410D638bF37bBee915cC3664",
};

/** Deployed yet? Before the Executors exist, the Mainnet build says so instead of offering rules. */
export const mainnetLive = !!book.base.executor && !!book.unichain.executor && !!book.reactive.watcher;
