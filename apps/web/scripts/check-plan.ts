// Checks the agent's plan check without a model or a wallet: a few plans for the demo wallet, each run through
// checkPlan (the tickets' level checks and encoders, the wallet's balances and Permit2, one save per chain, the 30-day
// check on real ETH prices), then every save simulated against its chain's deployed Executor from the demo wallet
// (createRules saves without permits, so this checks the rules' shape, not the pulls). Nothing is sent.
// Run from apps/web: JITI_ALIAS="{\"@\":\"$PWD/src\"}" ./node_modules/.bin/jiti scripts/check-plan.ts
import { executorAbi } from "@tsuneni/shared/abis/executor";
import type { Address } from "viem";
import { checkPlan, sameAsToken } from "@/agent/plan";
import type { PlanStep } from "@/agent/steps";
import { emptyPermits, type RuleInputArg } from "@/features/position/add-rule/encode";
import { clientFor, readSlot0 } from "@/lib/chain";
import { priceAt } from "@/lib/price";
import { tradePairs } from "@/features/trade/pair-list";
import { testnet } from "@/modes/testnet";

const owner = testnet.demoWallet as Address;
const pair = tradePairs()[0]!;
const market = priceAt(pair.frame, Number((await readSlot0(pair.chain.id, pair.pool.id)).tick));
const at = (pct: number) => Math.round(market * (1 + pct / 100));
console.log(`${pair.chain.name} ${pair.pool.label}: ${market.toFixed(2)}`);

const plans: [string, PlanStep[]][] = [
  ["stop + take profit", [{ kind: "order", chain: "base", side: "sell", type: "both", fallsTo: at(-5), risesTo: at(8), amount: 0.001 }]],
  ["two sells of WETH (one permit entry)", [
    { kind: "order", chain: "base", side: "sell", type: "sl", at: at(-6), amount: 0.001 },
    { kind: "order", chain: "base", side: "sell", type: "tp", at: at(10), amount: 0.001 },
  ]],
  ["buy the dip, then protect", [{ kind: "order", chain: "base", side: "buy", type: "dip", at: at(-4), amount: 1, thenTakeProfit: at(4), thenStop: at(-9) }]],
  ["trailing stop + recurring buy", [
    { kind: "order", chain: "base", side: "sell", type: "sl", trailPct: 5, amount: 0.001 },
    { kind: "recurring", chain: "base", side: "buy", each: 1, times: 5, every: "day" },
  ]],
  ["wrong side (must refuse)", [{ kind: "order", chain: "base", side: "sell", type: "sl", at: at(3), amount: 0.001 }]],
  ["two chains", [
    { kind: "order", chain: "base", side: "buy", type: "dip", at: at(-5), amount: 1 },
    { kind: "order", chain: "unichain", side: "buy", type: "dip", at: at(-5), amount: 1 },
  ]],
];

for (const [name, steps] of plans) {
  const t0 = Date.now();
  const p = await checkPlan(steps, owner, "https://app.example");
  console.log(`\n== ${name} · ${Date.now() - t0} ms · ok ${p.ok} · ${p.saves.length} save(s) · token ${sameAsToken(p.token, p.owner, p.saves)}`);
  for (const v of p.steps) {
    console.log(`  ${v.title}: ${v.words} · ${v.ends}`);
    for (const o of v.outcome) console.log(`    ${o.when}: ${o.then}`);
    for (const x of v.problems) console.log(`    PROBLEM ${x}`);
    for (const l of v.check?.lines ?? []) console.log(`    30d ${l}`);
  }
  for (const s of p.saves) {
    const inputs = JSON.parse(s.inputs, (k, v) => (["tokenId", "triggerChainId", "amount", "limit", "minFees", "destChainId", "maxGasPrice"].includes(k) && typeof v === "string" ? BigInt(v) : v)) as RuleInputArg[];
    const chain = testnet.chains.base.id === s.chainId ? testnet.chains.base : testnet.chains.unichain;
    const res = await clientFor(s.chainId)
      .simulateContract({ address: chain.executor, abi: executorAbi, functionName: "createRules", args: [inputs, emptyPermits], value: BigInt(s.topUp), account: owner })
      .then(() => "OK")
      .catch((e: Error) => `REVERT ${e.message.split("\n")[0]}`);
    console.log(`  save ${s.chain}: ${inputs.length} rule(s), pulls ${s.pulls.map((x) => `${x.symbol} ${x.amount}`).join(", ") || "none"}, top-up ${s.topUp} · simulate ${res}`);
    for (const pr of s.prompts) console.log(`    wallet: ${pr}`);
  }
}
