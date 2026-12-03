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
import { base as baseMainnet, baseSepolia, unichain as unichainMainnet, unichainSepolia } from "wagmi/chains";
import { testWallet } from "@/lib/test-wallet";
import { IS_TESTNET, testnet } from "@/modes/testnet";
import { EXECUTOR_HEADROOM } from "@/lib/executor-gas";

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
const icon = (logo: string) => ({ iconUrl: logo, iconBackground: "transparent" });
const testChains = [{ ...baseSepolia, ...icon("/logos/base.svg") }, { ...unichainSepolia, ...icon("/logos/unichain.svg") }] as const;
const mainChains = [{ ...baseMainnet, ...icon("/logos/base.svg") }, { ...unichainMainnet, ...icon("/logos/unichain.svg") }] as const;
// one build serves one mode (Reactive forbids mixing): the wallet sees that mode's two chains. Typed as all four, so
// code reading a ChainId compiles for either build.
const modeChains = (IS_TESTNET ? testChains : mainChains) as unknown as readonly [(typeof testChains)[0], (typeof testChains)[1], (typeof mainChains)[0], (typeof mainChains)[1]];

export const wagmiConfig = createConfig({
  chains: modeChains,
  // the test wallet is Testnet only (Try): Mainnet is your own wallet
  connectors: IS_TESTNET ? [...connectors, testWallet(rpcFor)] : connectors,
  transports: {
    [baseSepolia.id]: http(IS_TESTNET ? testnet.chains.base.rpc : undefined),
    [unichainSepolia.id]: http(IS_TESTNET ? testnet.chains.unichain.rpc : undefined),
    [baseMainnet.id]: http(IS_TESTNET ? undefined : testnet.chains.base.rpc),
    [unichainMainnet.id]: http(IS_TESTNET ? undefined : testnet.chains.unichain.rpc),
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
export { EXECUTOR_HEADROOM };

type ExecutorCall = { address: Address; abi: Abi; functionName: string; args?: readonly unknown[]; value?: bigint; chainId: number };

export async function executorGas(call: ExecutorCall, floor = 0n): Promise<bigint> {
  // a mode whose Executor isn't deployed yet (Mainnet before its deploy) has the zero address here: a payable call to it
  // would "succeed" as a plain transfer and lose the ETH. Every Executor write passes through this, so it stops here.
  if (/^0x0{40}$/i.test(call.address)) throw new Error("Tsuneni isn't deployed on this network yet. Nothing was sent.");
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
