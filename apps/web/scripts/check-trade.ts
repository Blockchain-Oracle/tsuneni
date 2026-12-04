// Checks the Trade ticket without a wallet. First, every price shown on a pool's price step reads back to that same
// step (the ticket moves a typed price onto the step it acts at). Then every ticket type, encoded by the app's own
// encoders, is simulated against the deployed Base Sepolia Executor (eth_call from the demo wallet as owner, no permits:
// createRules saves without one), printing OK or the revert per type. Nothing is sent.
// Run from apps/web: JITI_ALIAS="{\"@\":\"$PWD/src\"}" ./node_modules/.bin/jiti scripts/check-trade.ts
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { createPublicClient, http, parseUnits } from "viem";
import { baseSepolia } from "viem/chains";
import { emptyPermits } from "@/features/position/add-rule/encode";
import { checkBoth, checkLevel, levelText, parseLevel, snapLevel, trailTicks } from "@/features/ticket/levels";
import { mixInput, orderInput, protectInputs, protectSize, recurringInput } from "@/features/trade/encode-order";
import { frameFor, priceAt, tickAt, tickCondition } from "@/lib/price";
import { chainList, testnet } from "@/modes/testnet";

// 1 · price steps: a step's price, shown to 5 digits, must land on the same step again
let n = 0;
let bad = 0;
for (const c of chainList)
  for (const p of [...c.pools, ...c.tryPools]) {
    const f = frameFor(c, p.key.currency0, p.key.currency1);
    if (!f) continue;
    const sp = p.key.tickSpacing;
    for (const dir of ["falls", "rises"] as const)
      for (let x = 800; x < 9000; x *= 1.0037) {
        n++;
        const step = tickCondition(f, dir, x, sp).tick;
        const back = tickCondition(f, dir, parseLevel(levelText(snapLevel(f, dir, x, sp))), sp).tick;
        if (back !== step || Math.abs(step - tickAt(f, x)) > sp + 0.5) {
          bad++;
          if (bad < 5) console.log(`STEP  ${c.key} ${p.label} ${dir} ${x.toFixed(2)}: step ${step}, read back ${back}`);
        }
      }
  }
console.log(`${bad ? "FAIL" : "OK  "}  price steps: ${n - bad}/${n} read back to their step`);

// 2 · every ticket type against the deployed Executor
const chain = testnet.chains.base;
const pool = chain.pools[0]!;
const frame = frameFor(chain, pool.key.currency0, pool.key.currency1)!;
const client = createPublicClient({ chain: baseSepolia, transport: http("https://base-sepolia-rpc.publicnode.com") });
const [, tick] = await client.readContract({ address: chain.stateView, abi: [{ type: "function", name: "getSlot0", stateMutability: "view", inputs: [{ type: "bytes32" }], outputs: [{ type: "uint160" }, { type: "int24" }, { type: "uint24" }, { type: "uint24" }] }], functionName: "getSlot0", args: [pool.id] });
const market = priceAt(frame, tick);
console.log(`pool ${pool.label}, tick ${tick}, ETH ${market.toFixed(1)} USDC, inverted ${frame.inverted}`);
const sp = pool.key.tickSpacing;
const exp = Math.floor(Date.now() / 1000) + 30 * 86400;
const owner = testnet.demoWallet;
const base = { chainId: chain.id, pool: pool.key, slippageBps: 100, expiresAt: exp };
const sell = { ...base, tokenIn: frame.base.address, amount: parseUnits("0.001", 18) };
const buy = { ...base, tokenIn: frame.quote.address, amount: parseUnits("1", 6) };
const one = (dir: "falls" | "rises", pct: number) => checkLevel(frame, sp, tick, market, dir, String(market * (1 + pct / 100))).fires!;
const both = checkBoth(frame, sp, tick, market, String(market * 0.95), String(market * 1.05));
const dipAt = market * 0.95;
const tp = tickCondition(frame, "rises", dipAt * 1.08, sp), sl = tickCondition(frame, "falls", dipAt * 0.95, sp);
const other = testnet.chains.unichain.pools[0]!;
const otherFrame = frameFor(testnet.chains.unichain, other.key.currency0, other.key.currency1)!;
const cases: [string, ReturnType<typeof orderInput>[]][] = [
  ["Sell · Take profit", [orderInput({ ...sell, condition: { kind: "one", fires: one("rises", 5) } })]],
  ["Sell · Stop loss", [orderInput({ ...sell, condition: { kind: "one", fires: one("falls", -5) } })]],
  ["Sell · Stop loss · Trailing 5 %", [orderInput({ ...sell, condition: { kind: "trail", ticks: trailTicks("sell", 5, frame) } })]],
  ["Sell · Both", [orderInput({ ...sell, condition: { kind: "both", below: both.below, above: both.above } })]],
  ["Sell · All of it", [orderInput({ ...sell, all: true, condition: { kind: "one", fires: one("falls", -5) } })]],
  ["Buy · Dip", [orderInput({ ...buy, condition: { kind: "one", fires: one("falls", -5) } })]],
  ["Buy · Dip · Trailing 3 %", [orderInput({ ...buy, condition: { kind: "trail", ticks: trailTicks("buy", 3, frame) } })]],
  ["Buy · Pump", [orderInput({ ...buy, condition: { kind: "one", fires: one("rises", 5) } })]],
  ["Buy, then protect", protectInputs({ ...buy, condition: { kind: "one", fires: one("falls", -5) } }, { below: Math.min(tp.tick, sl.tick), above: Math.max(tp.tick, sl.tick), tokenIn: frame.base.address, amount: protectSize(buy.amount, 6, 18, dipAt, 100, pool.key.fee), expiresAt: exp + 30 * 86400 })],
  ["Watching another pool (same chain)", [orderInput({ ...sell, condition: { kind: "one", fires: one("falls", -5) }, trigger: { chainId: chain.id, poolId: chain.tryPools[0]!.id } })]],
  ["Watching the other chain", [orderInput({ ...sell, condition: { kind: "one", fires: tickCondition(otherFrame, "falls", market * 0.95, other.key.tickSpacing) }, trigger: { chainId: testnet.chains.unichain.id, poolId: other.id } })]],
  ["Recurring buy, daily ×10", [recurringInput({ chainId: chain.id, pool: pool.key, tokenIn: frame.quote.address, perBuy: parseUnits("1", 6), total: parseUnits("10", 6), interval: 86400, expiresAt: exp })]],
  ["Recurring sell, hourly", [recurringInput({ chainId: chain.id, pool: pool.key, tokenIn: frame.base.address, perBuy: parseUnits("0.0001", 18), total: parseUnits("0.001", 18), interval: 3600, expiresAt: exp })]],
  ["Keep a mix 50/50 ±5 %", [mixInput({ pool: pool.key, inverted: frame.inverted, quotePct: 50, driftPct: 5, interval: 21600, cap0: parseUnits("5", 6), cap1: parseUnits("0.001", 18), expiresAt: exp })]],
];
for (const [name, inputs] of cases) {
  try {
    const { result } = await client.simulateContract({ account: owner, address: chain.executor, abi: executorAbi, functionName: "createRules", args: [inputs, emptyPermits], value: 0n });
    console.log(`OK    ${name} → ids ${(result as bigint[]).join(", ")}`);
  } catch (e) {
    console.log(`FAIL  ${name}: ${(e as { shortMessage?: string }).shortMessage ?? (e as Error).message.split("\n")[0]}`);
  }
}
