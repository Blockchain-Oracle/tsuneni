// Every Testnet contract generation, with the block it was deployed in (from Foundry's broadcast receipts), and
// which Watcher served which Executor. A new build is added here; older builds stay, because their loops are proof.
import type { Hex } from "viem";
import mainBook from "@tsuneni/shared/addresses/mainnet.json";

/** Which world this indexer serves (PONDER_MODE): Testnet unless it says "mainnet". Reactive forbids mixing them, so
 *  each runs as its own deployment with its own database schema. */
export const MAINNET = process.env.PONDER_MODE === "mainnet";

/** Base, Unichain and Reactive: Sepolia and Lasna on Testnet, mainnet on Mainnet. */
export const BASE = MAINNET ? 8453 : 84532;
export const UNI = MAINNET ? 130 : 1301;
export const LASNA = MAINNET ? 1597 : 5318007;

type ByChain<T> = Record<number, T>;

const testnetDeployments = {
  /** The first block worth reading on each chain (the first build). */
  start: { [BASE]: 66_232_713, [UNI]: 69_317_024, [LASNA]: 9_732_088 } as ByChain<number>,
  v2Start: { [BASE]: 66_260_736, [UNI]: 69_346_393, [LASNA]: 9_738_176 } as ByChain<number>,
  v3Start: { [BASE]: 66_393_024, [UNI]: 69_348_086, [LASNA]: 9_761_624 } as ByChain<number>,
  v4Start: { [BASE]: 66_527_463, [UNI]: 69_375_003, [LASNA]: 9_786_392 } as ByChain<number>,
  v5Start: { [BASE]: 67_105_278, [UNI]: 69_490_402, [LASNA]: 9_892_774 } as ByChain<number>,
  executors: {
    /** S01: the first build (retired after its incident) and the fixed build. */
    v1: {
      [BASE]: ["0xb31967a765b9675602187eaa5c60e1dfdd05840c", "0xc5ec758a6983ab8d1647013f149b108a795a43b6"],
      [UNI]: ["0xb31967a765b9675602187eaa5c60e1dfdd05840c", "0x3aaec535f3a8f63ec0cb345c83720484203123a0"],
    } as ByChain<Hex[]>,
    /** S02 */
    v2: {
      [BASE]: ["0x221a99aabf1d342b47215b74f0fa15f315564c91"],
      [UNI]: ["0xa208543856f9c4b48324073ccb554cfefca069b8"],
    } as ByChain<Hex[]>,
    /** S03, plus the polling-bot baseline's own instance (Base) */
    v3: {
      [BASE]: ["0x87c4aa23e698da905d30dd1be768cdcf29390945", "0x9316d6a386d1773d3c141d27be76a153de155ee3"],
      [UNI]: ["0x681165ef2e04a969a4cb9640ca65bf4f26764672"],
    } as ByChain<Hex[]>,
    /** S06 generation 4 (wait time, gas ceiling, renew, leave) */
    v4: {
      [BASE]: ["0x149f1d59df38d4e90abbfa7c3952233a0afb8258", "0xcfb101c535a79c3f9a1e2a323bd076ba32bc4aaf"],
      [UNI]: ["0xa683b48fe94972467a5db215a77f1d7b49a8eff0"],
    } as ByChain<Hex[]>,
    /** S16 generation 5 (ladders, fees Moves, a second pool's agreement, copy trading's protection rules) */
    v5: {
      [BASE]: ["0x44c58e6c289012a319fdf1679bc02fd2b1270791"],
      [UNI]: ["0x81748de9faeceb981dc37611a649924787dd3d62"],
    } as ByChain<Hex[]>,
  },
  /** Generation 5's CopyExecutors (follows and copies, one per action chain) and the one Copier on Lasna. */
  copyExecutors: {
    [BASE]: "0xd12782c17fdcbc1720ebcf5b8e745936814697f0",
    [UNI]: "0x2e7fbc0eba3e47235ec4da3bcf9884fceb96838e",
  } as ByChain<Hex>,
  copiers: ["0x134d8e9d822a527b07427cb3ffe86951628ba5d3"] as Hex[],
  /** The tokens whose transfers are a leader's swap legs (the Copier watches USDC and WETH). */
  tokens: {
    [BASE]: ["0x036cbd53842c5426634e7929541ec2318f3dcf7e", "0x4200000000000000000000000000000000000006"],
    [UNI]: ["0x31d0220469e10c4e71834a79b1f276d740d3768f", "0x4200000000000000000000000000000000000006"],
  } as ByChain<Hex[]>,
  /** Testnet only: the price movers ("Move the price", the demo mover) and Try's funders, from generation 4. */
  priceMovers: { [BASE]: "0x9d69777eefb0156e2cc7fa989a3e22436a879777", [UNI]: "0x7f6f3b0fb8a0f49bc33d2064f185036d1b89fe36" } as ByChain<Hex>,
  funders: { [BASE]: "0x04c89888f628174fba6efa8cf8f95abc4998719e", [UNI]: "0x61ec4263de7a7bfed39b48f795f80322d3e205fa" } as ByChain<Hex>,
  /** The bot baseline's Executors (generation 3, then 4 from 2026-12-03): their actions have no reactive leg. */
  baselineExecutors: ["0x9316d6a386d1773d3c141d27be76a153de155ee3", "0xcfb101c535a79c3f9a1e2a323bd076ba32bc4aaf"] as Hex[],
  watchers: {
    v1: [
      "0xb31967a765b9675602187eaa5c60e1dfdd05840c",
      "0x200e3e3a5e15498cdc2b2c31a33e7784db2a2095",
      "0x077b4577bde6fa8472492a383b320f156ee486c8",
      "0x96d1f4bd693c4f4b6861c86e5ac61d531ad674fc",
    ] as Hex[],
    v2: ["0x7350d6a5eba2a6305ca8b0fafd37f87f54fc0cb3", "0x562997f336dcb0dad8e21d43a314fca705c83ec4"] as Hex[],
    /** Generations 4 and 5 (the same events) */
    v3: ["0xff2cf14b3837f4f7639480115e71ab746b1c343a", "0x4b6f791d3cc1eae892e590de09a568562ff4966e"] as Hex[],
  },
  /** Uniswap v4's PositionManager: only its burns are indexed, to mark a position closed. */
  positionManager: {
    [BASE]: "0x4b2c77d209d3405f41a037ec6c77f7f5b8e2ca80",
    [UNI]: "0xf969aee60879c54baaed9f3ed26147db216fd664",
  } as ByChain<Hex>,
  poolManager: {
    [BASE]: "0x05e73354cfdd6745c338b50bcfdfa3aa6fa03408",
    [UNI]: "0x00b036b58a818b1bc34d502d3fe730db729e62ac",
  } as ByChain<Hex>,
  /** Uniswap's StateView lens (address from Uniswap's v4 deployments page, code checked on-chain). */
  stateView: {
    [BASE]: "0x571291b572ed32ce6751a2cb2486ebee8defb9b4",
    [UNI]: "0xc199f1072a74d4e905aba1a84d9a45e2546b6222",
  } as ByChain<Hex>,
};

/** Which Executor each Watcher calls back, per action chain. */
const testnetServedBy: Record<string, ByChain<Hex>> = {
  "0xb31967a765b9675602187eaa5c60e1dfdd05840c": { [BASE]: "0xb31967a765b9675602187eaa5c60e1dfdd05840c" },
  "0x200e3e3a5e15498cdc2b2c31a33e7784db2a2095": { [UNI]: "0xb31967a765b9675602187eaa5c60e1dfdd05840c" },
  "0x077b4577bde6fa8472492a383b320f156ee486c8": { [BASE]: "0xc5ec758a6983ab8d1647013f149b108a795a43b6" },
  "0x96d1f4bd693c4f4b6861c86e5ac61d531ad674fc": { [UNI]: "0x3aaec535f3a8f63ec0cb345c83720484203123a0" },
  "0x7350d6a5eba2a6305ca8b0fafd37f87f54fc0cb3": {
    [BASE]: "0x221a99aabf1d342b47215b74f0fa15f315564c91",
    [UNI]: "0xa208543856f9c4b48324073ccb554cfefca069b8",
  },
  "0x562997f336dcb0dad8e21d43a314fca705c83ec4": {
    [BASE]: "0x87c4aa23e698da905d30dd1be768cdcf29390945",
    [UNI]: "0x681165ef2e04a969a4cb9640ca65bf4f26764672",
  },
  "0xff2cf14b3837f4f7639480115e71ab746b1c343a": {
    [BASE]: "0x149f1d59df38d4e90abbfa7c3952233a0afb8258",
    [UNI]: "0xa683b48fe94972467a5db215a77f1d7b49a8eff0",
  },
  "0x4b6f791d3cc1eae892e590de09a568562ff4966e": {
    [BASE]: "0x44c58e6c289012a319fdf1679bc02fd2b1270791",
    [UNI]: "0x81748de9faeceb981dc37611a649924787dd3d62",
  },
};

/** The S01 Watchers each served one chain. */
const testnetV1WatcherChain: Record<string, number> = {
  "0xb31967a765b9675602187eaa5c60e1dfdd05840c": BASE,
  "0x200e3e3a5e15498cdc2b2c31a33e7784db2a2095": UNI,
  "0x077b4577bde6fa8472492a383b320f156ee486c8": BASE,
  "0x96d1f4bd693c4f4b6861c86e5ac61d531ad674fc": UNI,
};

/** Our Testnet pools: Base USDC/WETH 0.30%, Base USDC/WETH 0.20% (trigger and Move target), Unichain USDC/WETH. */
const testnetPools: Hex[] = [
  "0xb336a66cece2b4e9427e3946a32016cc8db56a32e2f643a4456d6da1f616a0ea",
  "0x4ee8917e60950202d2786d8728efcb96fe8b2bc409079f4e43c6bf733484c8f1",
  "0xab9d806d5313d82d7b160cced684702e73e5eb7dddf0b943ae440982c1544ee0",
  // Try's pools (generation 4): two per chain, apart from the demo pool
  "0x033f9c6a29740ff07044ab5e63e2dff909793801a0b1e51496d9963765052937",
  "0x60699bde534426c5070e42608cfcbf1afc6bace2a0c4d71b9b1c2c82c19685e7",
  "0xe4e2e60fb6ea36b2e1b66f84b50ee68423eface045765eca9819e3361f138aa1",
  "0x4a9176e4273760713e04fa1a2175a5c125b13413adfeb8d8b9fa7522d012a525",
  // the evidence bench (fee 1200, each chain) and the landing's live loop (fee 1500, Base): without them the demo
  // wallet's positions there had no deposits on record, so no PnL (found 2026-12-03)
  "0xefe968865f94e1290b78befc36e89a204e4197090aabeafa27a8f5020b468ed1",
  "0xb4672d195120d8102229bbedcee57098b88fed2c0a6284305e3f73d34c060cc7",
  "0x89174582b77c206f0aa621a63e004f033196f4c53de10863eeea6051647f4590",
];

export const SYSTEM_CONTRACT = "0x8888888888888888888888888888888888888888";
export const CRON_EMITTER = "0x0000000000000000000000000000000000ffffff";

const testnetExplorers: ByChain<string> = {
  [BASE]: "https://base-sepolia.blockscout.com/tx/",
  [UNI]: "https://unichain-sepolia.blockscout.com/tx/",
  [LASNA]: "https://lasna.reactscan.net/tx/",
};

// ---------------------------------------------------------------- Mainnet (live beta)

/** A contract name the handlers know but Mainnet never deployed (earlier Testnet generations, the price movers, Try's
 *  funders): pointed here over a one-block range, so it indexes nothing. */
export const DEAD = "0x000000000000000000000000000000000000dead" as Hex;
type BookChain = {
  executor: string; copyExecutor?: string; poolManager: string; positionManager: string; stateView: string; usdc?: string; weth?: string;
  pools: { poolId: string; currency0: string; currency1: string; tickSpacing: number }[]; startBlock?: number;
};
const mb = mainBook as unknown as {
  reactive: { watcher: string; copier?: string; startBlock?: number };
  base: BookChain;
  unichain: BookChain;
  arbitrum?: BookChain;
  robinhood?: BookChain;
};
const lc = (a: string) => (a || DEAD).toLowerCase() as Hex;
const ZERO = "0x0000000000000000000000000000000000000000";
/** Mainnet's other action chains (Arbitrum, Robinhood Chain), each indexed once its Executor is in the book: a chain that
 *  isn't deployed yet costs no RPC requests. Testnet has none. Arbitrum reads its official RPC: PublicNode's refuses
 *  logs older than its newest blocks without a personal token (5 Dec), even minutes after the deploy. */
export const EXTRA_CHAINS: { id: number; name: string; rpc: string; book: BookChain }[] = MAINNET
  ? [
      { id: 42161, name: "arbitrum", rpc: "https://arb1.arbitrum.io/rpc", book: mb.arbitrum },
      { id: 4663, name: "robinhood", rpc: "https://rpc.mainnet.chain.robinhood.com", book: mb.robinhood },
    ].filter((c): c is { id: number; name: string; rpc: string; book: BookChain } => !!c.book && !!c.book.executor && c.book.executor !== ZERO)
  : [];
/** A map with one entry per extra chain. */
const perExtra = <T,>(f: (c: (typeof EXTRA_CHAINS)[number]) => T): ByChain<T> => Object.fromEntries(EXTRA_CHAINS.map((c) => [c.id, f(c)]));
/** Every chain rules act on: Base and Unichain, plus Mainnet's deployed extras. */
export const ACTION_CHAINS: number[] = [BASE, UNI, ...EXTRA_CHAINS.map((c) => c.id)];
/** Ponder's name for each action chain (its key in ponder.config.ts). */
export const CHAIN_NAMES: ByChain<string> = {
  [BASE]: MAINNET ? "base" : "baseSepolia",
  [UNI]: MAINNET ? "unichain" : "unichainSepolia",
  ...perExtra((c) => c.name),
};
const allPools = () => [...mb.base.pools, ...mb.unichain.pools, ...EXTRA_CHAINS.flatMap((c) => c.book.pools)];
const allUsdc = () => [mb.base.usdc, mb.unichain.usdc, ...EXTRA_CHAINS.map((c) => c.book.usdc)].map((a) => (a ?? "").toLowerCase());
// the first block worth reading: each chain's deploy block (written at the deploy)
const mStart: ByChain<number> = { [8453]: mb.base.startBlock ?? 0, [130]: mb.unichain.startBlock ?? 0, [1597]: mb.reactive.startBlock ?? 0, ...perExtra((c) => c.book.startBlock ?? 0) };

// Mainnet starts at generation 5: every earlier name points at the dead address
const mainnetDeployments: typeof testnetDeployments = {
  start: mStart,
  v2Start: mStart,
  v3Start: mStart,
  v4Start: mStart,
  v5Start: mStart,
  executors: {
    v1: { [8453]: [DEAD], [130]: [DEAD] },
    v2: { [8453]: [DEAD], [130]: [DEAD] },
    v3: { [8453]: [DEAD], [130]: [DEAD] },
    v4: { [8453]: [DEAD], [130]: [DEAD] },
    v5: { [8453]: [lc(mb.base.executor)], [130]: [lc(mb.unichain.executor)], ...perExtra((c) => [lc(c.book.executor)]) },
  },
  copyExecutors: { [8453]: lc(mb.base.copyExecutor ?? ""), [130]: lc(mb.unichain.copyExecutor ?? ""), ...perExtra((c) => lc(c.book.copyExecutor ?? "")) },
  copiers: [lc(mb.reactive.copier ?? "")],
  tokens: {
    [8453]: [lc(mb.base.usdc ?? ""), lc(mb.base.weth ?? "")],
    [130]: [lc(mb.unichain.usdc ?? ""), lc(mb.unichain.weth ?? "")],
    ...perExtra((c) => [lc(c.book.usdc ?? ""), lc(c.book.weth ?? "")]),
  },
  priceMovers: { [8453]: DEAD, [130]: DEAD },
  funders: { [8453]: DEAD, [130]: DEAD },
  baselineExecutors: [] as Hex[],
  watchers: { v1: [DEAD], v2: [DEAD], v3: [lc(mb.reactive.watcher)] },
  positionManager: { [8453]: lc(mb.base.positionManager), [130]: lc(mb.unichain.positionManager), ...perExtra((c) => lc(c.book.positionManager)) },
  poolManager: { [8453]: lc(mb.base.poolManager), [130]: lc(mb.unichain.poolManager), ...perExtra((c) => lc(c.book.poolManager)) },
  stateView: { [8453]: lc(mb.base.stateView), [130]: lc(mb.unichain.stateView), ...perExtra((c) => lc(c.book.stateView)) },
};

export const deployments = MAINNET ? mainnetDeployments : testnetDeployments;

/** Today's Executor on each action chain (the newest generation): the only one the live Watcher calls back, so the
 *  only one whose rules count as watching. The bot baseline's Executor is never in it. */
export const currentExecutors: ByChain<Hex[]> = {
  [BASE]: deployments.executors.v5[BASE] ?? [],
  [UNI]: deployments.executors.v5[UNI] ?? [],
  ...perExtra((c) => deployments.executors.v5[c.id] ?? []),
};

/** Wallets the leaderboard names (Tsuneni's own, real and public) or leaves out (machines that trade for a
 *  measurement, not for profit), per mode. */
export const WALLETS: { labels: Record<string, string>; leftOut: Record<string, string> } = MAINNET
  ? { labels: {}, leftOut: {} }
  : {
      labels: {
        "0xdad48fac1faf10815b48a6d460d279c929b9b178": "Demo trader",
        "0xeb56cd93bbfe22bd410d638bf37bbee915cc3664": "Demo wallet",
      },
      leftOut: { "0xc61006dbbee4117e804485637da6cccf7608f7b7": "the bot baseline" },
    };

/** Which side of each pool is USDC (the other is WETH or native ETH, 18 decimals): Testnet's pools all sort USDC
 *  first (0x036c…, 0x31d0… below WETH's 0x4200…); Mainnet's are read from the book. */
export const USDC_IS_0: Record<string, boolean> = MAINNET
  ? Object.fromEntries(
      // a pool with no dollar side (ETH/NVDA) is left out: the boards skip its swaps rather than value them wrong
      allPools()
        .filter((p) => allUsdc().includes(p.currency0.toLowerCase()) || allUsdc().includes(p.currency1.toLowerCase()))
        .map((p) => [p.poolId.toLowerCase(), allUsdc().includes(p.currency0.toLowerCase())]),
    )
  : Object.fromEntries(testnetPools.map((p) => [p, true]));
/** Which CopyExecutor each Copier calls back, per action chain. */
export const copyServedBy: Record<string, ByChain<Hex>> = Object.fromEntries(
  deployments.copiers.map((c) => [c, deployments.copyExecutors]),
);
export const servedBy: Record<string, ByChain<Hex>> = MAINNET
  ? { [lc(mb.reactive.watcher)]: { [8453]: lc(mb.base.executor), [130]: lc(mb.unichain.executor), ...perExtra((c) => lc(c.book.executor)) } }
  : testnetServedBy;
export const v1WatcherChain: Record<string, number> = MAINNET ? {} : testnetV1WatcherChain;
/** Each Mainnet pool's tick spacing (from the book): its liquidity predates this index, so it is read off the chain. */
export const SPACING: Record<string, number> = MAINNET
  ? Object.fromEntries(allPools().map((p) => [p.poolId.toLowerCase(), p.tickSpacing]))
  : {};
/** The pools we index (Testnet: ours; Mainnet: the Watcher's allowlist). */
export const POOLS: Hex[] = MAINNET ? allPools().map((p) => p.poolId.toLowerCase() as Hex) : testnetPools;
export const explorers: ByChain<string> = MAINNET
  ? {
      [8453]: "https://base.blockscout.com/tx/",
      [130]: "https://unichain.blockscout.com/tx/",
      [1597]: "https://reactscan.net/tx/",
      [42161]: "https://arbiscan.io/tx/",
      [4663]: "https://robinhoodchain.blockscout.com/tx/",
    }
  : testnetExplorers;
