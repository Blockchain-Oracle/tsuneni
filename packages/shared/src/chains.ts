import { base, baseSepolia, unichain, unichainSepolia, reactiveTestnet } from "viem/chains";
import { defineChain } from "viem";

/** Reactive mainnet (1597) isn't in viem's chain list; Lasna (5318007) is `reactiveTestnet`. */
export const reactiveMainnet = defineChain({
  id: 1597,
  name: "Reactive Network",
  nativeCurrency: { name: "REACT", symbol: "REACT", decimals: 18 },
  rpcUrls: { default: { http: ["https://mainnet-rpc.rnk.dev"] } },
  blockExplorers: { default: { name: "Reactscan", url: "https://reactscan.net" } },
});

export type Mode = "testnet" | "mainnet";

/** One world at a time: Reactive forbids mixing mainnet and testnet chains. */
export const chains = {
  testnet: { reactive: reactiveTestnet, base: baseSepolia, unichain: unichainSepolia },
  mainnet: { reactive: reactiveMainnet, base, unichain },
} as const;
