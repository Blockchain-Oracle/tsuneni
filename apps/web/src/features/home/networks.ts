// Where Tsuneni runs, as the landing says it: every chain in the Mainnet address book and Hyperliquid (the hedge),
// named in either mode. This list is the landing's alone: the app's own pickers read only the deployed chains of the
// mode on screen (modes/*), so the Testnet app never offers a Mainnet-only network.

/** `role` names what a network is for when it isn't a chain your rules watch (Hyperliquid holds the hedge). */
export type Network = { key: string; name: string; logo: string; title?: string; role?: string };

export const NETWORKS: Network[] = [
  { key: "base", name: "Base", logo: "/logos/base.svg" },
  { key: "unichain", name: "Unichain", logo: "/logos/unichain.svg" },
  { key: "arbitrum", name: "Arbitrum", logo: "/logos/arbitrum.png" },
  { key: "robinhood", name: "Robinhood Chain", logo: "/logos/robinhood.png", title: "Stock tokens (NVDA, SPY) and memecoins. Not for US persons." },
  { key: "hyperliquid", name: "Hyperliquid", role: "hedge", logo: "/logos/hype.png", title: "Hedge an LP position's ETH on Hyperliquid, from your own account" },
];

/** The Mainnet beta's first deploy (MAINNET.md). */
export const MAINNET_SINCE = "4 Dec";
