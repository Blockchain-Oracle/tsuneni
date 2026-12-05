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
import type { Abi, Address, Chain } from "viem";
import { cookieStorage, createConfig, createStorage, http } from "wagmi";
import { arbitrum, base as baseMainnet, baseSepolia, hyperEvm, robinhood, unichain as unichainMainnet, unichainSepolia } from "wagmi/chains";
import { testWallet } from "@/lib/test-wallet";
import { allChains, BUILD_MODE, mainnetConfig, modeOfChain, MODE, testnetConfig } from "@/modes/testnet";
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
const rpcFor = (chainId: number) => (chainId === unichainSepolia.id ? testnetConfig.chains.unichain.rpc : testnetConfig.chains.base.rpc);

// RainbowKit draws each chain's icon: ours, so a chain looks the same in the wallet button and on the page
const icon = (logo: string) => ({ iconUrl: logo, iconBackground: "transparent" });
const testChains = [{ ...baseSepolia, ...icon("/logos/base.svg") }, { ...unichainSepolia, ...icon("/logos/unichain.svg") }] as const;
const mainChains = [
  { ...baseMainnet, ...icon("/logos/base.svg") },
  { ...unichainMainnet, ...icon("/logos/unichain.svg") },
  { ...arbitrum, ...icon("/logos/arbitrum.png") },
  { ...robinhood, ...icon("/logos/robinhood.png") },
  // the Hyperliquid hedge: a user's HyperAccount and hedges live on HyperEVM
  { ...hyperEvm, ...icon("/logos/hyperevm.svg") },
] as const;
// One app, two worlds (Reactive forbids mixing them in one rule, not in one wallet): the wallet knows all four chains,
// the build's own mode first (the chain a fresh connection lands on), and every write first checks its chain belongs
// to the mode on screen (`onChain`).
// Typed as plain chains (no per-chain formatters): Base and Unichain carry OP-stack formatters and the others none, and a
// union of both shapes, distributed over every contract hook's types, ran the type check out of memory (8 GB). Runtime
// keeps each chain's own formatters; the app reads nothing OP-specific (no deposit transactions, no L1 fee fields).
type Plain<C extends { id: number }> = Omit<Chain<undefined>, "id"> & { id: C["id"] };
const modeChains = (BUILD_MODE === "testnet" ? [...testChains, ...mainChains] : [...mainChains, ...testChains]) as unknown as readonly [
  Plain<(typeof testChains)[0]>,
  Plain<(typeof testChains)[1]>,
  Plain<(typeof mainChains)[0]>,
  Plain<(typeof mainChains)[1]>,
  Plain<(typeof mainChains)[2]>,
  Plain<(typeof mainChains)[3]>,
  Plain<(typeof mainChains)[4]>,
];

export const wagmiConfig = createConfig({
  chains: modeChains,
  // the test wallet is Testnet's (Try): the connect dialog offers it only there, and leaving Testnet disconnects it
  connectors: [...connectors, testWallet(rpcFor)],
  transports: {
    [baseSepolia.id]: http(testnetConfig.chains.base.rpc),
    [unichainSepolia.id]: http(testnetConfig.chains.unichain.rpc),
    [baseMainnet.id]: http(mainnetConfig.chains.base.rpc),
    [unichainMainnet.id]: http(mainnetConfig.chains.unichain.rpc),
    [arbitrum.id]: http(mainnetConfig.chains.arbitrum?.rpc ?? "https://arbitrum-one-rpc.publicnode.com"),
    [robinhood.id]: http(mainnetConfig.chains.robinhood?.rpc ?? "https://rpc.mainnet.chain.robinhood.com"),
    [hyperEvm.id]: http("https://rpc.hyperliquid.xyz/evm"),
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
  // a screen left over from the other mode (a dialog open across a switch) never writes to the wrong world
  if (modeOfChain(chainId) !== MODE) throw new Error(`This is a ${modeOfChain(chainId) === "testnet" ? "Testnet" : "Mainnet"} chain; switch modes in Settings first.`);
  // Robinhood Chain's stock tokens aren't for US persons: asked once, never blocked (lib/non-us.ts)
  const c = allChains.find((x) => x.id === chainId);
  if (c?.notice === "non-us") {
    const { confirmNonUs } = await import("@/lib/non-us");
    if (!(await confirmNonUs(c.name))) throw new Error(`${c.name} asks you to confirm you're not a US person first. Nothing was sent.`);
  }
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
