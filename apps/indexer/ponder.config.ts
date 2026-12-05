// Tsuneni's indexer, one deployment per mode (PONDER_MODE: Testnet unless "mainnet"). Read-only: it never sends
// anything, so "no backend in the loop" stays true.
// RPCs: PublicNode HTTPS + WebSocket on Base and Base
// Sepolia; Unichain's official RPC for history in both modes (PublicNode keeps too little, and on Mainnet asks for a
// personal token) + PublicNode WebSocket for new blocks; Reactive has no WebSocket and has blocked bursts, so it's
// polled slowly.
import { createConfig } from "ponder";
import {
  ExecutorV1Abi,
  ExecutorV2Abi,
  ExecutorV3Abi,
  ExecutorV4Abi,
  ExecutorV5Abi,
  CopierAbi,
  CopyExecutorAbi,
  PoolManagerAbi,
  PositionManagerAbi,
  PriceMoverAbi,
  TestnetFunderAbi,
  WatcherV1Abi,
  WatcherV2Abi,
  WatcherV3Abi,
} from "./abis/events";
import { BASE, DEAD, EXTRA_CHAINS, LASNA, MAINNET, POOLS, UNI, deployments } from "./src/deployments";

// the chains by name (Reactive forbids mixing the two worlds, so each mode is its own deployment)
const B = MAINNET ? "base" : "baseSepolia";
const U = MAINNET ? "unichain" : "unichainSepolia";
const R = MAINNET ? "reactive" : "lasna";
const rpc = (id: number, fallback: string) => process.env[`PONDER_RPC_URL_${id}`] ?? fallback;
const ws = (id: number, fallback: string) => process.env[`PONDER_WS_URL_${id}`] ?? fallback;
/** An optional cap on requests a second to a chain's RPC (`PONDER_MAX_RPS_<id>`): a cold backfill from one machine can
 *  trip a public RPC's per-IP limit (Unichain Sepolia's, 4 Dec), and Ponder then stops on the unhandled 429. */
const rps = (id: number) => (process.env[`PONDER_MAX_RPS_${id}`] ? { maxRequestsPerSecond: Number(process.env[`PONDER_MAX_RPS_${id}`]) } : {});
/** A contract name only Testnet deployed (earlier generations, the price movers, Try's funders): on Mainnet it points at
 *  a dead address for one block, so it indexes nothing and costs no log requests. */
const only = (address: unknown, startBlock: number | undefined, endBlock?: number) =>
  MAINNET ? { address: DEAD, startBlock, endBlock: startBlock } : { address: address as `0x${string}` | `0x${string}`[], startBlock, ...(endBlock ? { endBlock } : {}) };
// Retired generations (Executors and Watchers) end where generation 4 starts: their history stays indexed, and they leave the live
// log filter, which PublicNode caps at 10 addresses per request (an 11th stopped Base indexing on 2026-12-03).
const retired = (chain: typeof BASE | typeof UNI) => deployments.v4Start[chain];
/** Mainnet's other action chains (empty on Testnet, and for a chain not deployed yet): one entry per chain, built by f. */
const extra = <T,>(f: (c: (typeof EXTRA_CHAINS)[number]) => T) => Object.fromEntries(EXTRA_CHAINS.map((c) => [c.name, f(c)])) as Record<string, T>;

export default createConfig({
  ordering: "multichain",
  chains: {
    [B]: {
      id: BASE,
      rpc: rpc(BASE, MAINNET ? "https://base-rpc.publicnode.com" : "https://base-sepolia-rpc.publicnode.com"),
      ws: ws(BASE, MAINNET ? "wss://base-rpc.publicnode.com" : "wss://base-sepolia-rpc.publicnode.com"),
      ethGetLogsBlockRange: 10_000,
      ...rps(BASE),
    },
    [U]: {
      id: UNI,
      // history from the official RPC in both modes: PublicNode's Unichain refuses older logs without a personal token (5 Dec)
      rpc: rpc(UNI, MAINNET ? "https://mainnet.unichain.org" : "https://sepolia.unichain.org"),
      ws: ws(UNI, MAINNET ? "wss://unichain-rpc.publicnode.com" : "wss://unichain-sepolia-rpc.publicnode.com"),
      ethGetLogsBlockRange: 1_000,
      ...rps(UNI),
    },
    [R]: {
      id: LASNA,
      rpc: rpc(LASNA, MAINNET ? "https://mainnet-rpc.rnk.dev" : "https://lasna-rpc.rnk.dev"),
      // Reactive mainnet makes a block about every 0.8 s and its public RPC keeps no old history: Ponder's search for a
      // block 180 s back guesses one block a second, lands too new, then bisects from block 0 into pruned blocks and
      // stalls at startup (4 Dec). So Reactive's reorg window is off on Mainnet: the indexer only reads, and a reaction
      // undone by a reorg would stay listed until the next re-index.
      ...(MAINNET ? { reorgWindow: 0 } : {}),
      pollingInterval: 5_000,
      ethGetLogsBlockRange: 5_000,
      ...rps(LASNA),
    },
    // Arbitrum and Robinhood Chain: polled over HTTPS (no keyless WebSocket we trust)
    ...extra((c) => ({ id: c.id, rpc: rpc(c.id, c.rpc), pollingInterval: 2_000, ethGetLogsBlockRange: 10_000, ...rps(c.id) })),
  },
  contracts: {
    ExecutorV1: {
      abi: ExecutorV1Abi,
      includeTransactionReceipts: true,
      chain: {
        [B]: only(deployments.executors.v1[BASE], deployments.start[BASE], retired(BASE)),
        [U]: only(deployments.executors.v1[UNI], deployments.start[UNI], retired(UNI)),
      },
    },
    ExecutorV2: {
      abi: ExecutorV2Abi,
      includeTransactionReceipts: true,
      chain: {
        [B]: only(deployments.executors.v2[BASE], deployments.v2Start[BASE], retired(BASE)),
        [U]: only(deployments.executors.v2[UNI], deployments.v2Start[UNI], retired(UNI)),
      },
    },
    ExecutorV3: {
      abi: ExecutorV3Abi,
      includeTransactionReceipts: true,
      chain: {
        [B]: only(deployments.executors.v3[BASE], deployments.v3Start[BASE], retired(BASE)),
        [U]: only(deployments.executors.v3[UNI], deployments.v3Start[UNI], retired(UNI)),
      },
    },
    ExecutorV4: {
      abi: ExecutorV4Abi,
      includeTransactionReceipts: true,
      chain: {
        [B]: { address: deployments.executors.v4[BASE], startBlock: deployments.v4Start[BASE] },
        [U]: { address: deployments.executors.v4[UNI], startBlock: deployments.v4Start[UNI] },
      },
    },
    ExecutorV5: {
      abi: ExecutorV5Abi,
      includeTransactionReceipts: true,
      chain: {
        [B]: { address: deployments.executors.v5[BASE], startBlock: deployments.v5Start[BASE] },
        [U]: { address: deployments.executors.v5[UNI], startBlock: deployments.v5Start[UNI] },
        ...extra((c) => ({ address: deployments.executors.v5[c.id], startBlock: deployments.v5Start[c.id] })),
      },
    },
    // copy trading: follows and each copy's outcome on the action chains, the Copier's reactions on Reactive
    CopyExecutor: {
      abi: CopyExecutorAbi,
      includeTransactionReceipts: true,
      chain: {
        [B]: { address: deployments.copyExecutors[BASE], startBlock: deployments.v5Start[BASE] },
        [U]: { address: deployments.copyExecutors[UNI], startBlock: deployments.v5Start[UNI] },
        ...extra((c) => ({ address: deployments.copyExecutors[c.id], startBlock: deployments.v5Start[c.id] })),
      },
    },
    Copier: {
      abi: CopierAbi,
      chain: { [R]: { address: deployments.copiers, startBlock: deployments.v5Start[LASNA] } },
    },
    PriceMover: {
      abi: PriceMoverAbi,
      chain: {
        [B]: only(deployments.priceMovers[BASE], deployments.v4Start[BASE]),
        [U]: only(deployments.priceMovers[UNI], deployments.v4Start[UNI]),
      },
    },
    TestnetFunder: {
      abi: TestnetFunderAbi,
      chain: {
        [B]: only(deployments.funders[BASE], deployments.v4Start[BASE]),
        [U]: only(deployments.funders[UNI], deployments.v4Start[UNI]),
      },
    },
    WatcherV1: {
      abi: WatcherV1Abi,
      chain: { [R]: only(deployments.watchers.v1, deployments.start[LASNA], deployments.v4Start[LASNA]) },
    },
    WatcherV2: {
      abi: WatcherV2Abi,
      chain: { [R]: only(deployments.watchers.v2, deployments.v2Start[LASNA], deployments.v4Start[LASNA]) },
    },
    WatcherV3: {
      abi: WatcherV3Abi,
      chain: { [R]: { address: deployments.watchers.v3, startBlock: deployments.v4Start[LASNA] } },
    },
    PoolManager: {
      abi: PoolManagerAbi,
      chain: {
        [B]: { address: deployments.poolManager[BASE], startBlock: deployments.start[BASE] },
        [U]: { address: deployments.poolManager[UNI], startBlock: deployments.start[UNI] },
        ...extra((c) => ({ address: deployments.poolManager[c.id], startBlock: deployments.start[c.id] })),
      },
      filter: [
        { event: "Swap", args: { id: POOLS } },
        { event: "ModifyLiquidity", args: { id: POOLS } },
      ],
    },
    // every Transfer: a burn (to = 0) closes the position here, and a position in our pools keeps its holder (the
    // leaderboard's LPs); the handler writes only for positions our pools' flows have named
    PositionManager: {
      abi: PositionManagerAbi,
      chain: {
        [B]: { address: deployments.positionManager[BASE], startBlock: deployments.start[BASE] },
        [U]: { address: deployments.positionManager[UNI], startBlock: deployments.start[UNI] },
        ...extra((c) => ({ address: deployments.positionManager[c.id], startBlock: deployments.start[c.id] })),
      },
    },
  },
});
