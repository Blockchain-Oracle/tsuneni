// What the bot says, in the app's words (apps/web/src/lib/rules.ts): rule kinds, outcomes, reasons, chains and links.
export const MODE = process.env.MODE === "mainnet" ? "mainnet" : "testnet";
export const APP_URL = (process.env.APP_URL ?? "https://app.tsuneni.84.46.247.92.sslip.io").replace(/\/$/, "");
export const INDEXER = (process.env.INDEXER_URL ?? "https://indexer-testnet.tsuneni.84.46.247.92.sslip.io").replace(/\/$/, "");
export const DOCS_URL = (process.env.DOCS_URL ?? "https://docs.tsuneni.84.46.247.92.sslip.io").replace(/\/$/, "");
/** Tsuneni's own demo wallet on Testnet: its rules run all day, so anyone can watch one act */
export const DEMO_WALLET = (process.env.DEMO_WALLET ?? (MODE === "testnet" ? "0xeB56Cd93bBFe22bD410D638bF37bBee915cC3664" : "")).toLowerCase();
export const TESTNET = MODE === "testnet";
/** The bot's @username, for t.me links that open one of its screens (set from getMe at start). */
export const BOT = { username: process.env.TELEGRAM_BOT_USERNAME ?? "TsuneniBot" };
export const startLink = (payload: string) => `https://t.me/${BOT.username}?start=${payload}`;

// The profile (set from code on every start: profile.ts)
export const COMMANDS = [
  { command: "start", description: "Home: your positions and what needs you" },
  { command: "positions", description: "Your positions, in range or out" },
  { command: "rules", description: "Your rules, what needs you first" },
  { command: "activity", description: "What your rules did, with proof" },
  { command: "settings", description: "What I send you, quiet hours, wallets" },
  { command: "mute", description: "Quiet me for a while" },
  { command: "status", description: "Is it running? Latency and the Watcher" },
  { command: "help", description: "What I do, and what I can't" },
];
export const ABOUT = "Tells you when your Uniswap rules act, with the proof. Your rules run on-chain without me.";
export const DESCRIPTION = `Tsuneni runs your own rules on your Uniswap positions on-chain, about a second after the swap.

I'm the messenger: I show your positions and rules, tell you when a rule acts or needs you, and open Tsuneni at the right screen when something needs your signature. I can't touch your positions, and I'll never ask for a seed phrase, a private key or a Telegram code.${TESTNET ? "\n\nTestnet: test funds only." : ""}`;

const CHAINS: Record<number, { name: string; tx: string }> =
  MODE === "mainnet"
    ? { 8453: { name: "Base", tx: "https://base.blockscout.com/tx/" }, 130: { name: "Unichain", tx: "https://unichain.blockscout.com/tx/" } }
    : { 84532: { name: "Base Sepolia", tx: "https://base-sepolia.blockscout.com/tx/" }, 1301: { name: "Unichain Sepolia", tx: "https://unichain-sepolia.blockscout.com/tx/" } };
export const REACTIVE_TX = MODE === "mainnet" ? "https://reactscan.net/tx/" : "https://lasna.reactscan.net/tx/";

export const chainName = (id: number | null | undefined) => (id != null ? (CHAINS[id]?.name ?? `chain ${id}`) : "?");
export const txUrl = (chainId: number | null | undefined, hash: string) => `${(chainId != null && CHAINS[chainId]?.tx) || ""}${hash}`;
export const chainKey = (id: number) => (id === 84532 || id === 8453 ? "base" : "unichain");

export type Rule = { trigger: number; action: number; tokenId: string | null; chainId: number; triggerChainId: number | null; status: number; expiresAt: string | null };

export function ruleName(r: Pick<Rule, "trigger" | "action">): string {
  switch (r.action) {
    case 1:
      return "Keep in range";
    case 2:
      return r.trigger === 5 ? "Trailing exit" : r.trigger === 4 ? "Exit, whichever first" : "Exit at a price";
    case 3:
      return "Collect fees";
    case 4:
      return "Compound";
    case 5:
      return "Token order";
    case 6:
      return "Move";
    case 7:
      return "Rebalance";
    default:
      return "Rule";
  }
}

/** What a done action did, in a few words. */
export function didWhat(action: number | null): string {
  switch (action) {
    case 1:
      return "Re-ranged";
    case 2:
      return "Closed";
    case 3:
      return "Collected the fees";
    case 4:
      return "Compounded the fees";
    case 5:
      return "Traded";
    case 6:
      return "Moved";
    case 7:
      return "Rebalanced";
    default:
      return "Acted";
  }
}

export const reasonText: Record<number, string> = {
  1: "rule not active",
  2: "rule changed since the trigger",
  3: "rule moved to a new position",
  4: "paused",
  5: "gas budget empty",
  6: "not the owner any more",
  7: "Tsuneni isn't allowed on this position",
  8: "price moved past your bound",
  9: "price came back",
  10: "range invalid",
  11: "the action reverted · nothing moved",
  12: "already handled",
  13: "out of gas",
  14: "already placed",
  15: "daily limit reached",
  16: "the fees were under your minimum",
  17: "balance or allowance short",
  18: "not time yet",
  19: "expired",
  20: "paid out as both tokens (the swap was skipped)",
  21: "the position was closed",
  22: "closed by you",
  23: "outside the bridge's limits",
  24: "unknown move",
  25: "wrong token arrived",
  26: "arrived short",
  27: "already opened",
  28: "couldn't open on arrival",
  29: "network gas above your ceiling",
  30: "price came back during the wait",
  31: "you left before it arrived (paid to your wallet)",
};

export const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const seconds = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
export const MODE_TAG = MODE === "mainnet" ? "Mainnet" : "Testnet";
