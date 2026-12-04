// An action in words: what it did ("Re-ranged", "Skipped · price came back"), what a token order traded and what a
// payout sent back. Shared by Activity, the proof sheet and the AI connector's server.
import { units } from "@/lib/format";
import type { ActionRow, RuleRow } from "@/lib/indexer";
import { ACTION, outcome, reasonText } from "@/lib/rules";
import { chainById, poolOn, tokenOn } from "@/modes/testnet";

/** A token order's fill in its tokens: "0.0012 WETH for 4.1 USDC". */
export function swapLine(a: ActionRow, rule: RuleRow | undefined): string | null {
  const chain = chainById(a.chainId);
  const pool = chain && rule?.actionPool ? poolOn(chain, rule.actionPool) : undefined;
  if (!chain || !pool || !a.swappedIn || a.swappedIn === "0" || !a.swappedOut || a.zeroForOne == null) return null;
  const [tin, tout] = a.zeroForOne ? [pool.key.currency0, pool.key.currency1] : [pool.key.currency1, pool.key.currency0];
  const i = tokenOn(chain, tin);
  const o = tokenOn(chain, tout);
  return i && o ? `${units(a.swappedIn, i.decimals, 4)} ${i.symbol} for ${units(a.swappedOut, o.decimals, 4)} ${o.symbol}` : null;
}

const verb: Record<number, string> = {
  [ACTION.RERANGE]: "Re-ranged",
  [ACTION.EXIT]: "Exited",
  [ACTION.COLLECT]: "Collected fees",
  [ACTION.COMPOUND]: "Compounded fees",
  [ACTION.SWAP]: "Sold",
  [ACTION.MOVE]: "Moved",
  [ACTION.REBALANCE]: "Rebalanced",
};

/** What an exit (or any payout) sent back to the wallet, in the pool's two tokens. */
export function backLine(a: ActionRow, rule: RuleRow | undefined): string | null {
  const chain = chainById(a.chainId);
  const pool = chain && rule?.actionPool ? poolOn(chain, rule.actionPool) : undefined;
  if (!chain || !pool) return null;
  const parts = [
    [pool.key.currency0, a.returned0],
    [pool.key.currency1, a.returned1],
  ]
    .filter(([, v]) => v && v !== "0")
    .map(([t, v]) => {
      const tok = tokenOn(chain, t as string);
      return tok ? `${units(v as string, tok.decimals, 4)} ${tok.symbol}` : null;
    })
    .filter(Boolean);
  return parts.length ? `${parts.join(" + ")} returned to wallet` : null;
}

/** Why an action didn't act, in the bot's words too: reason 8 says whose limit the price moved past. */
export function whyNot(a: ActionRow, rule: RuleRow | undefined): string | null {
  if (a.status === 0 && a.swappedIn === "0") return "no liquidity within its slippage, so the tokens went back";
  if (a.reason == null) return null;
  if (a.reason === 8) return rule?.action === ACTION.SWAP ? "price moved past your order's limit" : "price moved past the drift limit";
  return reasonText[a.reason] ?? `reason ${a.reason}`;
}

/** An outcome's chip, the same on every surface: acted rows carry their verb and no chip; the rest say why, beside
 *  one chip (amber Not filled or Skipped, raspberry Failed). */
export function outcomeChip(a: ActionRow): { tone: "wait" | "down"; label: string } | null {
  const o = outcome(a.status, a.kind, a.swappedIn);
  if (o === "done" || o === "unknown") return null;
  if (a.status === 0) return { tone: "wait", label: "Not filled" };
  return o === "skipped" ? { tone: "wait", label: "Skipped" } : { tone: "down", label: "Failed" };
}

/** A row's title beside its chip: the verb when it acted, else why not ("Tokens sent back", "Price moved past …"). */
export function rowTitle(a: ActionRow, rule: RuleRow | undefined) {
  const o = outcome(a.status, a.kind, a.swappedIn);
  if (o === "done" || o === "unknown") return actionTitle(a, rule);
  if (a.status === 0) return "Tokens sent back";
  const why = whyNot(a, rule);
  return why ? why[0]!.toUpperCase() + why.slice(1) : o === "skipped" ? "Skipped" : "Failed";
}

/** The whole outcome in words, for text with no chip (the AI connector, the bot): "Re-ranged", "Not filled · tokens sent back". */
export function actionTitle(a: ActionRow, rule: RuleRow | undefined) {
  if (a.kind === "arrival") return "Arrived through Across";
  const done = rule ? (verb[rule.action] ?? "Acted") : a.kind === "owner-run" ? "Owner's own action" : "Acted";
  const o = outcome(a.status, a.kind, a.swappedIn);
  if (o === "done") return done;
  if (a.status === 0) return "Not filled · tokens sent back"; // no liquidity within its slippage
  const why = whyNot(a, rule);
  return `${o === "skipped" ? "Skipped" : "Failed"}${why ? ` · ${why}` : ""}`;
}
