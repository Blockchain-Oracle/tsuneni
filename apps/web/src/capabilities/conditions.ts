// The availability graph's conditions (context/product-fidelity/capability-graph.yaml): each one's line of copy and
// its fix, so every surface says the same words and every "can't" links to its fix. Grows as each place renders from it.

import { testnet } from "@/modes/testnet";

export type Fix =
  | { kind: "connect-or-try"; copy: string }
  | { kind: "connect"; copy: string }
  | { kind: "retry"; copy: string }
  | { kind: "place"; href: string; copy: string };

export type Condition = {
  copy: string;
  fix?: Fix;
  /** show the public faucets (Base Sepolia, Unichain Sepolia, Circle USDC) */
  faucets?: boolean;
  /** show the wallet's address with copy and a QR code, so a visitor can fund it themselves */
  addressQr?: boolean;
};

const conditions = {
  "wallet-none": { copy: "Connect a wallet or try with a test wallet to {action}", fix: { kind: "connect-or-try", copy: "Try it / Connect" } },
  "try-mainnet": { copy: "Test wallets are Testnet only", fix: { kind: "connect", copy: "Connect your wallet" } },
  "try-limit": {
    copy: "Today's test funds for this wallet are used · more after 00:00 UTC",
    fix: { kind: "connect", copy: "Connect your own wallet" },
    faucets: true,
    addressQr: true,
  },
  "try-ip-limit": {
    copy: "Today's new test wallets for this network are used · more after 00:00 UTC",
    fix: { kind: "connect", copy: "Connect your own wallet" },
    faucets: true,
    addressQr: true,
  },
  "try-reserve-empty": { copy: "Test funds are refilling", fix: { kind: "connect", copy: "Connect your own wallet" }, faucets: true, addressQr: true },
  "test-funds-limit": { copy: "Today's test funds for your wallet are used · more after 00:00 UTC", faucets: true, addressQr: true },
  "funding-chain-failed": { copy: "Funding on {chain} didn't go through", fix: { kind: "retry", copy: "Retry" } },
  "funding-chain-unreadable": { copy: "Can't read {chain} right now", fix: { kind: "retry", copy: "Retry" } },
  "faucet-down": { copy: "Our faucet is down right now", fix: { kind: "place", href: "/status", copy: "See status" }, faucets: true },
  "funding-check-failed": { copy: "Couldn't confirm you're a person", fix: { kind: "retry", copy: "Try again" }, faucets: true },
  "keep-needs-wallet": { copy: "Connect your own wallet to keep these", fix: { kind: "connect", copy: "Connect your wallet" } },
  "try-pools-full": { copy: "Test pools are full right now", fix: { kind: "place", href: `/account/${testnet.demoWallet}`, copy: "Watch it live" } },
  "rule-mirroring": { copy: "Waiting for the Watcher to pick up this rule" },
  "price-mover-refilling": { copy: "The price mover is refilling", fix: { kind: "place", href: "/status#mover", copy: "See its reserve" } },
  "watcher-unhealthy": { copy: "The Watcher is paused for everyone · actions resume when it's funded", fix: { kind: "place", href: "/status", copy: "See status" } },
  "move-pool-not-ours": { copy: "The price mover only moves our test pools" },
  "move-too-far": { copy: "Too far for one move · the price mover goes up to about ±35% at a time" },
} satisfies Record<string, Condition>;

export type ConditionId = keyof typeof conditions;

/** A condition with its `{placeholders}` filled in. */
export function condition(id: ConditionId, vars: Record<string, string> = {}): Condition {
  const c: Condition = conditions[id];
  return { ...c, copy: c.copy.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? `{${k}}`) };
}
