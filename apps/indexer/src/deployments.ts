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
  },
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
    v3: ["0xff2cf14b3837f4f7639480115e71ab746b1c343a"] as Hex[],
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
type BookChain = { executor: string; poolManager: string; positionManager: string; stateView: string; pools: { poolId: string }[]; startBlock?: number };
const mb = mainBook as unknown as { reactive: { watcher: string; startBlock?: number }; base: BookChain; unichain: BookChain };
const lc = (a: string) => (a || DEAD).toLowerCase() as Hex;
// the first block worth reading: each chain's deploy block (written at the deploy)
const mStart: ByChain<number> = { [8453]: mb.base.startBlock ?? 0, [130]: mb.unichain.startBlock ?? 0, [1597]: mb.reactive.startBlock ?? 0 };

const mainnetDeployments: typeof testnetDeployments = {
  start: mStart,
  v2Start: mStart,
  v3Start: mStart,
  v4Start: mStart,
  executors: {
    v1: { [8453]: [DEAD], [130]: [DEAD] },
    v2: { [8453]: [DEAD], [130]: [DEAD] },
    v3: { [8453]: [DEAD], [130]: [DEAD] },
    v4: { [8453]: [lc(mb.base.executor)], [130]: [lc(mb.unichain.executor)] },
  },
  priceMovers: { [8453]: DEAD, [130]: DEAD },
  funders: { [8453]: DEAD, [130]: DEAD },
  baselineExecutors: [] as Hex[],
  watchers: { v1: [DEAD], v2: [DEAD], v3: [lc(mb.reactive.watcher)] },
  positionManager: { [8453]: lc(mb.base.positionManager), [130]: lc(mb.unichain.positionManager) },
  poolManager: { [8453]: lc(mb.base.poolManager), [130]: lc(mb.unichain.poolManager) },
  stateView: { [8453]: lc(mb.base.stateView), [130]: lc(mb.unichain.stateView) },
};

export const deployments = MAINNET ? mainnetDeployments : testnetDeployments;
export const servedBy: Record<string, ByChain<Hex>> = MAINNET
  ? { [lc(mb.reactive.watcher)]: { [8453]: lc(mb.base.executor), [130]: lc(mb.unichain.executor) } }
  : testnetServedBy;
export const v1WatcherChain: Record<string, number> = MAINNET ? {} : testnetV1WatcherChain;
/** The pools we index (Testnet: ours; Mainnet: the Watcher's allowlist). */
export const POOLS: Hex[] = MAINNET ? [...mb.base.pools, ...mb.unichain.pools].map((p) => p.poolId.toLowerCase() as Hex) : testnetPools;
export const explorers: ByChain<string> = MAINNET
  ? { [8453]: "https://base.blockscout.com/tx/", [130]: "https://unichain.blockscout.com/tx/", [1597]: "https://reactscan.net/tx/" }
  : testnetExplorers;
