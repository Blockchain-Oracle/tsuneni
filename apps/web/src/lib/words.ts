// Our words in plain language, one place for every surface: what a rule is called by the job it does ("Stop loss",
// "Buy the dip", "Follow the price"), what an action did ("Bought 0.5 WETH for 2,050 USDC at 4,100"), and how long
// the loop took. The hover cards (features/ticket/action-hover.tsx), the ticket's open orders, the position page's
// Protection card and Portfolio's Activity read these, so a word means the same thing wherever it shows.
import { backLine, swapLine, whyNot } from "@/lib/actions";
import { latency, price as fmtPrice, toNumber, units } from "@/lib/format";
import type { ActionRow, RuleRow } from "@/lib/indexer";
import { type PriceFrame, directionOf, priceAt } from "@/lib/price";
import { ACTION, TRIGGER, outcome, ruleFrame } from "@/lib/rules";
import { chainById, tokenOn } from "@/modes/testnet";

type RuleLike = Pick<RuleRow, "trigger" | "action" | "tokenIn" | "triggerPool" | "actionPool" | "chainId">;

/** True when an order spends the quote token (USDC): it buys the base. */
export function isBuy(r: Pick<RuleRow, "tokenIn">, frame: PriceFrame | undefined) {
  return !!frame && !!r.tokenIn && r.tokenIn.toLowerCase() === frame.quote.address.toLowerCase();
}

/** What an order sells or spends, for its tag on a chart ("0.25 ETH", "all your ETH"); null for a rule that isn't an
 *  order (a position's rules work on the position). */
export function orderSize(r: Pick<RuleRow, "action" | "tokenIn" | "limit" | "chainId">): string | null {
  if (r.action !== ACTION.SWAP || !r.tokenIn || !r.limit || r.limit === "0") return null;
  const chain = chainById(r.chainId);
  const t = chain && tokenOn(chain, r.tokenIn);
  if (!t) return null;
  return BigInt(r.limit) >= 1n << 127n ? `all your ${t.symbol}` : `${units(r.limit, t.decimals, 4)} ${t.symbol}`;
}

/** A rule's name by the job it does. */
export function jobName(r: RuleLike, frame: PriceFrame | undefined = ruleFrame(r)): string {
  const dir = (t: number) => (frame ? directionOf(frame, t === TRIGGER.BELOW ? "BELOW" : "ABOVE") : "falls");
  switch (r.action) {
    case ACTION.SWAP: {
      const buy = isBuy(r, frame);
      if (r.trigger === TRIGGER.SCHEDULE) return buy ? "Recurring buy" : "Recurring sell";
      if (r.trigger === TRIGGER.TRAILING) return buy ? "Trailing buy" : "Trailing stop";
      if (r.trigger === TRIGGER.EITHER) return "Take profit or stop";
      if (r.trigger === TRIGGER.BELOW || r.trigger === TRIGGER.ABOVE) {
        const falls = dir(r.trigger) === "falls";
        return buy ? (falls ? "Buy the dip" : "Buy the pump") : falls ? "Stop loss" : "Take profit";
      }
      return buy ? "Buy order" : "Sell order";
    }
    case ACTION.RERANGE:
      return "Follow the price";
    case ACTION.EXIT:
      if (r.trigger === TRIGGER.EITHER) return "Close at either level";
      if (r.trigger === TRIGGER.TRAILING) return "Trailing close";
      if (r.trigger === TRIGGER.BELOW || r.trigger === TRIGGER.ABOVE) return dir(r.trigger) === "falls" ? "Close if it falls" : "Close if it rises";
      return "Close";
    case ACTION.COLLECT:
      return "Collect fees";
    case ACTION.COMPOUND:
      return "Compound fees";
    case ACTION.MOVE:
      return "Move it";
    case ACTION.REBALANCE:
      return "Keep a mix";
  }
  return "Rule";
}

/** What an action did, as a verb: a token order bought or sold, by the side it spent. */
export function actionVerb(a: Pick<ActionRow, "kind">, rule: RuleLike | undefined, frame: PriceFrame | undefined = rule ? ruleFrame(rule) : undefined): string {
  if (a.kind === "arrival") return "Arrived";
  if (!rule) return a.kind === "owner-run" ? "Your own action" : "Acted";
  switch (rule.action) {
    case ACTION.RERANGE:
      return "Re-ranged";
    case ACTION.EXIT:
      return "Closed";
    case ACTION.COLLECT:
      return "Collected fees";
    case ACTION.COMPOUND:
      return "Compounded fees";
    case ACTION.SWAP:
      return isBuy(rule, frame) ? "Bought" : "Sold";
    case ACTION.MOVE:
      return "Moved";
    case ACTION.REBALANCE:
      return "Rebalanced";
  }
  return "Acted";
}

/** The seconds from the swap that triggered it to the action, when the index has all three legs. */
export function loopTime(a: Pick<ActionRow, "proof">): string | null {
  const p = a.proof;
  return p?.latencyMs ? latency(Number(p.latencyMs), p.precision) : null;
}

/**
 * The action in one line, in numbers: what moved the price, what it did, what came back.
 * "ETH at 4,306 left 4,044–4,491 · moved to a new range in 1.6 s · 7.43 USDC back to your wallet".
 */
export function actionStory(a: ActionRow, rule: RuleRow | undefined): string {
  const frame = rule ? ruleFrame(rule) : undefined;
  const o = outcome(a.status, a.kind, a.swappedIn);
  const took = loopTime(a);
  const inS = took ? ` in ${took}` : "";
  const at = frame && a.proof?.triggerTick != null ? fmtPrice(priceAt(frame, a.proof.triggerTick)) : null;
  const base = frame?.base.symbol ?? "the price";
  if (o !== "done") {
    if (a.status === 0) return `${at ? `${base} reached ${at}, but ` : ""}nothing could fill within your price limit, so your tokens stayed in your wallet. It stays armed.`;
    const why = whyNot(a, rule);
    return `${o === "skipped" ? "Skipped" : "Failed"}${why ? `: ${why}` : ""}.`;
  }
  const back = backLine(a, rule);
  const backS = back ? ` · ${back.replace("returned to wallet", "back to your wallet")}` : "";
  if (!rule) return `Acted${inS}.`;
  switch (rule.action) {
    case ACTION.RERANGE:
      // the rule's stored range is the new one after it acts, so the old edges aren't named here
      return `${at ? `${base} at ${at}` : "The price"} left your range · moved your liquidity to a range around it${inS}${backS}`;
    case ACTION.EXIT:
      return `${at ? `${base} reached ${at}` : "Your level came"} · closed the position${inS}${backS}`;
    case ACTION.SWAP:
    case ACTION.REBALANCE: {
      const fill = swapLine(a, rule);
      return `${at ? `${base} at ${at} · ` : ""}${fill ? `${isBuy(rule, frame) ? "spent" : "sold"} ${fill}` : "traded"}${inS}`;
    }
    case ACTION.COLLECT:
      return `Collected the fees your position earned${inS}${backS}`;
    case ACTION.COMPOUND:
      return `Put the fees your position earned back into it${inS}`;
    case ACTION.MOVE:
      return `Moved your position${inS}${backS}`;
  }
  return `Acted${inS}.`;
}

/** What the action cost from the gas budget, in ETH ("0.00004 ETH"), when the index has it. */
export function chargedLine(a: Pick<ActionRow, "charged" | "chainId">): string | null {
  if (!a.charged || a.charged === "0") return null;
  const chain = chainById(a.chainId);
  const eth = toNumber(a.charged, 18);
  return `${eth < 0.00001 ? "< 0.00001" : +eth.toPrecision(2)} ETH from your gas budget${chain ? ` on ${chain.name}` : ""}`;
}

/** The token a rule spends, by symbol (an order's tokenIn), or null. */
export function spends(r: RuleRow): string | null {
  const chain = chainById(r.chainId);
  return chain && r.tokenIn ? (tokenOn(chain, r.tokenIn)?.symbol ?? null) : null;
}
