// One set of words for a copy, used by Activity, the proof sheet, the Following tab and the bell: what it did
// ("Copied a position", "Copied a buy of WETH") or why it didn't ("Skipped · the leader closed it first").

import type { CopyRow, FollowRow } from "@/lib/indexer";
import { shortHash, units } from "@/lib/format";
import { reasonText } from "@/lib/rules";
import { chainById, poolOn } from "@/modes/testnet";
import { tokenOf } from "./follow";

export const COPY_LP = 8;
export const COPY_SWAP = 9;

/** The amounts a swap copy moved: "1 USDC → 0.0003 WETH" (null when unknown or nothing moved). */
export function swapWords(c: Pick<CopyRow, "chainId" | "tokenIn" | "tokenOut" | "spent" | "got">) {
  const chain = chainById(c.chainId);
  const tin = chain && c.tokenIn ? tokenOf(chain, c.tokenIn) : undefined;
  const tout = chain && c.tokenOut ? tokenOf(chain, c.tokenOut) : undefined;
  if (!tin || !tout || !c.spent || c.spent === "0") return null;
  return `${units(c.spent, tin.decimals, 4)} ${tin.symbol} → ${units(c.got ?? "0", tout.decimals, 4)} ${tout.symbol}`;
}

/** The leader's swap said for the token that isn't the stable one, as the trader page says it: "bought WETH". */
export function leaderTrade(c: CopyRow) {
  const chain = chainById(c.chainId);
  const tin = chain && c.tokenIn ? tokenOf(chain, c.tokenIn) : undefined;
  const tout = chain && c.tokenOut ? tokenOf(chain, c.tokenOut) : undefined;
  if (!tin || !tout) return null;
  return tin.stable ? { verb: "bought", token: tout, paid: tin, amount: c.leaderOut, price: c.leaderIn } : { verb: "sold", token: tin, paid: tout, amount: c.leaderIn, price: c.leaderOut };
}

/** What the leader did, in a few words: "opened a position", "closed #812", "bought 0.0031 WETH for 10 USDC". */
export function leaderWords(c: CopyRow) {
  if (c.action === COPY_LP) return c.closing ? `closed position #${c.leaderTokenId ?? "?"}` : `opened position #${c.leaderTokenId ?? "?"}`;
  const t = leaderTrade(c);
  if (!t) return "traded";
  if (!t.amount || !t.price) return `${t.verb} ${t.token.symbol}`;
  return `${t.verb} ${units(t.amount, t.token.decimals, 4)} ${t.token.symbol} for ${units(t.price, t.paid.decimals, 4)} ${t.paid.symbol}`;
}

/** The row's title: the verb when it acted, else what it would have done. */
export function copyTitle(c: CopyRow) {
  const done = c.state === "done";
  if (c.action === COPY_LP) return c.closing ? (done ? "Closed a copied position" : "Close a copied position") : done ? "Copied a position" : "Copy a position";
  if (c.action === COPY_SWAP) {
    const chain = chainById(c.chainId);
    const tout = chain && c.tokenOut ? tokenOf(chain, c.tokenOut) : undefined;
    const tin = chain && c.tokenIn ? tokenOf(chain, c.tokenIn) : undefined;
    // the quote (stable) sold is a buy of the other token; the other way round a sale. One form, done or not, like a
    // position's: "Copied a buy of WETH", "Copy a buy of WETH" (with its Skipped chip)
    const what = tin?.stable ? tout?.symbol : tin?.symbol;
    const trade = `a ${tin?.stable ? "buy" : "sale"}${what ? ` of ${what}` : ""}`;
    return done ? `Copied ${trade}` : `Copy ${trade}`;
  }
  return done ? "Copied" : "Copy";
}

/** The outcome chip's words and tone for a copy that isn't simply done. */
export function copyChip(c: CopyRow): { label: string; tone: "wait" | "down" | "muted" | "signal" } | null {
  if (c.state === "done") return null;
  if (c.state === "sent") return { label: c.queued ? "Queued" : "On its way", tone: "signal" };
  if (c.state === "held") return { label: "Held", tone: "wait" };
  if (c.state === "failed") return { label: "Failed", tone: "down" };
  return { label: "Skipped", tone: "wait" };
}

/** A copy's own words where a rule's would mislead: a copy isn't "armed", and its slippage is measured from the price
 *  the leader got, so after the leader's own swap moved a thin pool, the copy finds nothing left inside it. */
const COPY_REASON: Record<number, string> = {
  32: "the pool couldn't fill it within your slippage of their price",
};

/** A copy's skip reason code in words. */
export const copyReason = (reason: number) => COPY_REASON[reason] ?? reasonText[reason] ?? `reason ${reason}`;

/** Why a copy didn't happen, in the same words as a rule's skip. */
export const copyWhy = (c: CopyRow) => (c.reason != null && c.state !== "done" ? copyReason(c.reason) : null);

/** "Positions in 0.30% · Base Sepolia" for a follow. */
export function followWhere(f: FollowRow) {
  const chain = chainById(f.chainId);
  const pool = chain && f.pool ? poolOn(chain, f.pool) : undefined;
  const from = f.sourceChainId && f.sourceChainId !== f.chainId ? chainById(f.sourceChainId) : undefined;
  return `${f.action === COPY_LP ? "Positions" : "Swaps"} in ${pool?.label ?? (f.pool ? shortHash(f.pool) : "a pool")}${from ? ` · from ${from.name}` : ""}`;
}
