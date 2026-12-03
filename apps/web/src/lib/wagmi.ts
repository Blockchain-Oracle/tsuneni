// Wallet connection (RainbowKit 2 + wagmi 2, SSR-safe storage). Browser-extension wallets always work; wallets that
// connect through WalletConnect (phone wallets, the WalletConnect QR) appear once the Reown project id is set in
// NEXT_PUBLIC_WC_PROJECT_ID.
import { connectorsForWallets } from "@rainbow-me/rainbowkit";
import {
  coinbaseWallet,
  injectedWallet,
  metaMaskWallet,
  rabbyWallet,
  rainbowWallet,
  walletConnectWallet,
} from "@rainbow-me/rainbowkit/wallets";
import type { Abi, Address } from "viem";
import { cookieStorage, createConfig, createStorage, http } from "wagmi";
import { baseSepolia, unichainSepolia } from "wagmi/chains";
import { testWallet } from "@/lib/test-wallet";
import { testnet } from "@/modes/testnet";

const projectId = process.env.NEXT_PUBLIC_WC_PROJECT_ID ?? "";
export const walletConnectReady = projectId.length > 0;

const connectors = connectorsForWallets(
  walletConnectReady
    ? [
        { groupName: "Popular", wallets: [metaMaskWallet, rabbyWallet, coinbaseWallet, rainbowWallet, walletConnectWallet] },
      ]
    : [{ groupName: "In this browser", wallets: [injectedWallet, rabbyWallet, coinbaseWallet] }],
  { appName: "Tsuneni", projectId: projectId || "none" },
);

/** Try on Testnet: the test wallet made in this browser (connected from "Try with a test wallet", not the modal). */
const rpcFor = (chainId: number) => (chainId === unichainSepolia.id ? testnet.chains.unichain.rpc : testnet.chains.base.rpc);

// RainbowKit draws each chain's icon: ours, so a chain looks the same in the wallet button and on the page
const base = { ...baseSepolia, iconUrl: "/logos/base.svg", iconBackground: "transparent" };
const unichain = { ...unichainSepolia, iconUrl: "/logos/unichain.svg", iconBackground: "transparent" };

export const wagmiConfig = createConfig({
  chains: [base, unichain],
  connectors: [...connectors, testWallet(rpcFor)],
  transports: {
    [baseSepolia.id]: http(testnet.chains.base.rpc),
    [unichainSepolia.id]: http(testnet.chains.unichain.rpc),
  },
  ssr: true,
  storage: createStorage({ storage: cookieStorage }),
});

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}

/** Before a write: the wallet on the chain it targets (silent for a test wallet; your own wallet asks to switch). */
export async function onChain(chainId: number) {
  const { getAccount, switchChain } = await import("wagmi/actions");
  if (getAccount(wagmiConfig).chainId !== chainId) await switchChain(wagmiConfig, { chainId: chainId as (typeof wagmiConfig)["chains"][number]["id"] });
}

/**
 * Gas for a write to our Executor: the estimate plus headroom, never below `floor`. The Executor makes some calls
 * under try/catch (subscribing to a new position so a close or transfer elsewhere stops its rules at once, a payout's
 * swap, Act now's action). An estimate is the least gas at which the outer call doesn't revert, so a caught call can
 * run out of gas without anything failing: on 3 Dec every Try position lost its subscription this way.
 */
export const EXECUTOR_HEADROOM = 250_000n;

type ExecutorCall = { address: Address; abi: Abi; functionName: string; args?: readonly unknown[]; value?: bigint; chainId: number };

export async function executorGas(call: ExecutorCall, floor = 0n): Promise<bigint> {
  const { getAccount, getPublicClient } = await import("wagmi/actions");
  const client = getPublicClient(wagmiConfig, { chainId: call.chainId as (typeof wagmiConfig)["chains"][number]["id"] });
  const estimate = await client.estimateContractGas({ ...call, account: getAccount(wagmiConfig).address } as Parameters<typeof client.estimateContractGas>[0]);
  const gas = estimate + EXECUTOR_HEADROOM;
  return gas > floor ? gas : floor;
}

/** Leave cleanly on one chain: every rule deleted, the budget and kept ETH sent to `to`. Its position
 * unsubscriptions run under try/catch, so it gets a generous floor (an estimate would starve them silently and
 * leave Tsuneni as those positions' subscriber). */
export async function writeLeave(chainId: number, executor: Address, to: Address) {
  const { writeContract } = await import("wagmi/actions");
  const { executorAbi } = await import("@tsuneni/shared/abis/executor");
  const gas = await executorGas({ address: executor, abi: executorAbi, functionName: "leave", args: [to], chainId }, 1_500_000n);
  return writeContract(wagmiConfig, { address: executor, abi: executorAbi, functionName: "leave", args: [to], chainId: chainId as (typeof wagmiConfig)["chains"][number]["id"], gas });
}
