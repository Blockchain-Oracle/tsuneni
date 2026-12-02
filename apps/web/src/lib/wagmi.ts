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
import { cookieStorage, createConfig, createStorage, http } from "wagmi";
import { baseSepolia, unichainSepolia } from "wagmi/chains";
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

export const wagmiConfig = createConfig({
  chains: [baseSepolia, unichainSepolia],
  connectors,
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
