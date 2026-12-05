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
  { command: "leaders", description: "Top LPs and traders to copy" },
  { command: "settings", description: "Alerts, mute, quiet hours, wallets" },
  ...(TESTNET ? [{ command: "loop", description: "Run the live loop on Testnet" }] : []),
  { command: "status", description: "Measured latency and the Watcher" },
  { command: "help", description: "What I do, and what I can't" },
];
/** The app's hero (apps/web/src/features/home/ways-in.tsx), word for word: the bot's banners and its profile say the same. */
export const HERO = "Your Uniswap rules, run on-chain in about a second.";
export const HERO_SUB = "Re-range, exit or move when the price says. No bot, and it never leaves your wallet.";
export const ABOUT = "Your Uniswap rules, run on-chain in about a second. I tell you when they act, with the proof.";
// before Start: two lines (context/product-fidelity/surfaces/telegram.md T7)
export const DESCRIPTION = `${HERO} ${HERO_SUB}

I tell you when they act, with the proof. I can't touch your funds.${TESTNET ? " Testnet: test funds, and the test pools' own prices." : ""}`;

const CHAINS: Record<number, { name: string; tx: string }> =
  MODE === "mainnet"
    ? { 8453: { name: "Base", tx: "https://base.blockscout.com/tx/" }, 130: { name: "Unichain", tx: "https://unichain.blockscout.com/tx/" } }
    : { 84532: { name: "Base Sepolia", tx: "https://base-sepolia.blockscout.com/tx/" }, 1301: { name: "Unichain Sepolia", tx: "https://unichain-sepolia.blockscout.com/tx/" } };
export const REACTIVE_TX = MODE === "mainnet" ? "https://reactscan.net/tx/" : "https://lasna.reactscan.net/tx/";

/** The tokens copies trade, per chain (packages/shared/addresses/<mode>.json): a swap copy's alert names them. */
const WETH = { symbol: "WETH", decimals: 18 };
const USDC = { symbol: "USDC", decimals: 6 };
const TOKENS: Record<number, Record<string, { symbol: string; decimals: number }>> =
  MODE === "mainnet"
    ? {
        8453: { "0x4200000000000000000000000000000000000006": WETH, "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913": USDC },
        130: { "0x4200000000000000000000000000000000000006": WETH, "0x078d782b760474a361dda0af3839290b0ef57ad6": USDC },
      }
    : {
        84532: { "0x4200000000000000000000000000000000000006": WETH, "0x036cbd53842c5426634e7929541ec2318f3dcf7e": USDC },
        1301: { "0x4200000000000000000000000000000000000006": WETH, "0x31d0220469e10c4e71834a79b1f276d740d3768f": USDC },
      };
export const tokenOf = (chainId: number, address: string | null | undefined) => (address ? TOKENS[chainId]?.[address.toLowerCase()] : undefined);
/** Tsuneni's demo trader on Testnet ("Make it trade"): its copies are told as the demo trader's. */
export const DEMO_LEADER = (process.env.DEMO_LEADER ?? (MODE === "testnet" ? "0xdAD48Fac1fAF10815b48a6D460D279c929b9b178" : "")).toLowerCase();
/** A raw token amount in its own units, at most 4 significant decimals: "0.0000582", "0.25". */
export function units(raw: string | bigint, decimals: number): string {
  const n = Number(raw) / 10 ** decimals;
  if (n === 0) return "0";
  if (n >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 4 });
  return n.toPrecision(3).replace(/0+$/, "").replace(/\.$/, "");
}

export const chainName = (id: number | null | undefined) => (id != null ? (CHAINS[id]?.name ?? `chain ${id}`) : "?");
export const txUrl = (chainId: number | null | undefined, hash: string) => `${(chainId != null && CHAINS[chainId]?.tx) || ""}${hash}`;
export const chainKey = (id: number) => (id === 84532 || id === 8453 ? "base" : "unichain");

export type Rule = { trigger: number; action: number; tokenId: string | null; chainId: number; triggerChainId: number | null; status: number; expiresAt: string | null };

export function ruleName(r: Pick<Rule, "trigger" | "action">): string {
  switch (r.action) {
    case 1:
      return "Follow the price";
    case 2:
      return r.trigger === 5 ? "Trailing close" : r.trigger === 4 ? "Close at either level" : "Close at a price";
    case 3:
      return "Collect fees";
    case 4:
      return "Compound fees";
    case 5:
      return "Order";
    case 6:
      return "Move it";
    case 7:
      return "Keep a mix";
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
  8: "price moved past your limit",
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
  // generation 5
  32: "no liquidity within its slippage; still armed",
  33: "the second pool didn't agree; still armed",
  34: "the leader's price was too far from this pool's",
  35: "the other pool hasn't earned more yet",
  36: "the leader closed it before the copy",
  37: "not in a pool you copy into",
  38: "Permit2 allowance spent or expired",
  39: "you already closed the copy",
  40: "a direction you don't copy",
  41: "nothing to copy (caps spent or no balance)",
  42: "sold all its cap allows of that token; paused until you raise it",
  43: "worth less than your smallest copy",
};

export const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const seconds = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
export const MODE_TAG = MODE === "mainnet" ? "Mainnet" : "Testnet";
