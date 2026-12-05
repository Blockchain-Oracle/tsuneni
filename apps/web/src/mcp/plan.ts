// tsuneni_plan: a plan drafted in plain steps (prices, amounts, how long) and checked the way Ask Tsuneni checks one
// (src/agent/plan.ts: the tickets' own encoders, today's prices, the wallet's balances, ETH's real last 30 days), with a
// link that opens it in the app's Ask panel, where it is checked again for the visitor's wallet and their own wallet
// approves it. Nothing is signed here.
import type { Abi, Address } from "viem";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { parseInputs } from "@/agent/inputs";
import { type PlanView, type SaveView, checkPlan } from "@/agent/plan";
import { planPath } from "@/agent/plan-link";
import type { PlanStep } from "@/agent/steps";
import { emptyPermits } from "@/features/position/add-rule/encode";
import { clientFor } from "@/lib/chain";
import { chainList, testnet } from "@/modes/testnet";
import { frameOf } from "./data";
import type { PlanData } from "./views";

/** The card draws a 30-day line, not a trading chart: every 4th hourly point (≈ 180) is plenty. */
const thin = (path: PlanView["path"]) => path && path.filter((_, i) => i % 4 === 0 || i === path.length - 1);

/** A save's network fee in wei, estimated as the app's card does (from the plan's wallet, else the demo wallet: the
 *  same call costs the same); null when the estimate fails (the card then says the wallet shows it). */
async function feeOf(s: SaveView, from: Address): Promise<string | null> {
  const chain = chainList.find((c) => c.id === s.chainId);
  if (!chain) return null;
  const c = clientFor(chain.id);
  try {
    const [gas, gasPrice] = await Promise.all([
      c.estimateContractGas({ address: chain.executor, abi: executorAbi as Abi, functionName: "createRules", args: [parseInputs(s.inputs), emptyPermits], value: BigInt(s.topUp), account: from }),
      c.getGasPrice(),
    ]);
    return (gas * gasPrice).toString();
  } catch {
    return null;
  }
}

export async function planData(steps: PlanStep[], owner: string | null, app: string): Promise<PlanData> {
  const plan = await checkPlan(steps, owner, app);
  const fees = await Promise.all(plan.saves.map((s) => feeOf(s, plan.owner ?? testnet.demoWallet)));
  return {
    view: "plan",
    frame: frameOf(app),
    steps,
    // the Executor's inputs stay on the server: the app encodes them again when the wallet approves
    plan: { ...plan, path: thin(plan.path), saves: plan.saves.map((s) => ({ ...s, inputs: "" })) },
    demo: !!plan.owner && plan.owner.toLowerCase() === testnet.demoWallet.toLowerCase(),
    fees,
    openUrl: `${app}${planPath(steps)}`,
  };
}

/** The plan as the model reads it: every figure from the check, so it can point at the card instead of repeating it. */
export function planCardText(d: PlanData): string {
  const p = d.plan;
  const lines = [`${d.frame.modeName} · ${p.ok ? "The plan checks out" : "The plan has problems"}${p.owner ? ` for ${p.owner}` : " (balances not checked: pass owner to check a wallet's)"}.`];
  p.steps.forEach((s, i) => {
    lines.push(`${i + 1}. ${s.title}${s.chain ? ` on ${s.chain}` : ""}${s.pool ? ` (${s.pool})` : ""}: ${s.words}. ${s.ends}`);
    for (const o of s.outcome) lines.push(`   ${o.when}: ${o.then}`);
    for (const x of s.problems) lines.push(`   PROBLEM: ${x}`);
    for (const l of s.check?.lines ?? []) lines.push(`   30-day replay (ETH's real last 30 days from today's price, not a forecast): ${l}`);
    if (s.link) lines.push(`   Signs in the app: ${s.link.label} ${s.link.href}`);
  });
  p.saves.forEach((s, k) => {
    const fee = d.fees[k];
    lines.push(`The wallet on ${s.chain} will ask: ${s.prompts.join(" → ")}${fee ? ` (network fee ≈ ${(Number(fee) / 1e18).toLocaleString("en-US", { maximumSignificantDigits: 2, minimumSignificantDigits: 2 })} ETH)` : ""}`);
  });
  lines.push(p.ok ? `To approve: ${d.openUrl} opens it in Tsuneni's Ask panel, checked again for the person's wallet; their own wallet approves it there.` : "Fix what's marked PROBLEM (ask the person when the fix is their choice) and call tsuneni_plan again.");
  return lines.join("\n");
}
