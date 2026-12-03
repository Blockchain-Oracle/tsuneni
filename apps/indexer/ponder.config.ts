// Tsuneni's indexer (Testnet). Read-only: it never sends anything, so "no backend in the loop" stays true.
// RPCs follow context/product-fidelity/integrations/wallets-chains-indexer.md: PublicNode HTTPS + WebSocket on Base
// Sepolia; Unichain Sepolia's official RPC for history (PublicNode keeps too little) + PublicNode WebSocket for new
// blocks; Lasna has no WebSocket and has blocked bursts, so it's polled slowly.
import { createConfig } from "ponder";
import {
  ExecutorV1Abi,
  ExecutorV2Abi,
  ExecutorV3Abi,
  ExecutorV4Abi,
  PoolManagerAbi,
  PositionManagerAbi,
  PriceMoverAbi,
  TestnetFunderAbi,
  WatcherV1Abi,
  WatcherV2Abi,
  WatcherV3Abi,
} from "./abis/events";
import { BASE, LASNA, POOLS, UNI, deployments } from "./src/deployments";

export default createConfig({
  ordering: "multichain",
  chains: {
    baseSepolia: {
      id: BASE,
      rpc: process.env.PONDER_RPC_URL_84532 ?? "https://base-sepolia-rpc.publicnode.com",
      ws: process.env.PONDER_WS_URL_84532 ?? "wss://base-sepolia-rpc.publicnode.com",
      ethGetLogsBlockRange: 10_000,
    },
    unichainSepolia: {
      id: UNI,
      rpc: process.env.PONDER_RPC_URL_1301 ?? "https://sepolia.unichain.org",
      ws: process.env.PONDER_WS_URL_1301 ?? "wss://unichain-sepolia-rpc.publicnode.com",
      ethGetLogsBlockRange: 1_000,
    },
    lasna: {
      id: LASNA,
      rpc: process.env.PONDER_RPC_URL_5318007 ?? "https://lasna-rpc.rnk.dev",
      pollingInterval: 5_000,
      ethGetLogsBlockRange: 5_000,
    },
  },
  contracts: {
    ExecutorV1: {
      abi: ExecutorV1Abi,
      includeTransactionReceipts: true,
      chain: {
        baseSepolia: { address: deployments.executors.v1[BASE], startBlock: deployments.start[BASE] },
        unichainSepolia: { address: deployments.executors.v1[UNI], startBlock: deployments.start[UNI] },
      },
    },
    ExecutorV2: {
      abi: ExecutorV2Abi,
      includeTransactionReceipts: true,
      chain: {
        baseSepolia: { address: deployments.executors.v2[BASE], startBlock: deployments.v2Start[BASE] },
        unichainSepolia: { address: deployments.executors.v2[UNI], startBlock: deployments.v2Start[UNI] },
      },
    },
    ExecutorV3: {
      abi: ExecutorV3Abi,
      includeTransactionReceipts: true,
      chain: {
        baseSepolia: { address: deployments.executors.v3[BASE], startBlock: deployments.v3Start[BASE] },
        unichainSepolia: { address: deployments.executors.v3[UNI], startBlock: deployments.v3Start[UNI] },
      },
    },
    ExecutorV4: {
      abi: ExecutorV4Abi,
      includeTransactionReceipts: true,
      chain: {
        baseSepolia: { address: deployments.executors.v4[BASE], startBlock: deployments.v4Start[BASE] },
        unichainSepolia: { address: deployments.executors.v4[UNI], startBlock: deployments.v4Start[UNI] },
      },
    },
    PriceMover: {
      abi: PriceMoverAbi,
      chain: {
        baseSepolia: { address: deployments.priceMovers[BASE], startBlock: deployments.v4Start[BASE] },
        unichainSepolia: { address: deployments.priceMovers[UNI], startBlock: deployments.v4Start[UNI] },
      },
    },
    TestnetFunder: {
      abi: TestnetFunderAbi,
      chain: {
        baseSepolia: { address: deployments.funders[BASE], startBlock: deployments.v4Start[BASE] },
        unichainSepolia: { address: deployments.funders[UNI], startBlock: deployments.v4Start[UNI] },
      },
    },
    WatcherV1: {
      abi: WatcherV1Abi,
      chain: { lasna: { address: deployments.watchers.v1, startBlock: deployments.start[LASNA] } },
    },
    WatcherV2: {
      abi: WatcherV2Abi,
      chain: { lasna: { address: deployments.watchers.v2, startBlock: deployments.v2Start[LASNA] } },
    },
    WatcherV3: {
      abi: WatcherV3Abi,
      chain: { lasna: { address: deployments.watchers.v3, startBlock: deployments.v4Start[LASNA] } },
    },
    PoolManager: {
      abi: PoolManagerAbi,
      chain: {
        baseSepolia: { address: deployments.poolManager[BASE], startBlock: deployments.start[BASE] },
        unichainSepolia: { address: deployments.poolManager[UNI], startBlock: deployments.start[UNI] },
      },
      filter: [
        { event: "Swap", args: { id: POOLS } },
        { event: "ModifyLiquidity", args: { id: POOLS } },
      ],
    },
    // burns only (to = 0): an exit, a close from Manage, or a burn in any other app closes the position here
    PositionManager: {
      abi: PositionManagerAbi,
      chain: {
        baseSepolia: { address: deployments.positionManager[BASE], startBlock: deployments.start[BASE] },
        unichainSepolia: { address: deployments.positionManager[UNI], startBlock: deployments.start[UNI] },
      },
      filter: { event: "Transfer", args: { to: "0x0000000000000000000000000000000000000000" } },
    },
  },
});
