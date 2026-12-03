// PnL across a position's lineage, from indexed cash flows (PoolManager ModifyLiquidity, valued at that block's
// price). A transaction that both takes liquidity out and puts it back in (a re-range or a manual move) moves the
// user's money between positions, so only its net counts: what didn't go back in (the rebalancing swap's leftover,
// returned to the wallet; on a thin pool the price-limited swap can leave a lot) is money out. Fees collected
// outside Tsuneni aren't in the flows, which the screen says.
import { toNumber } from "@/lib/format";
import type { CashFlowRow } from "@/lib/indexer";
import { type PriceFrame, priceAt } from "@/lib/price";

export type Pnl = { deposited: number; withdrawn: number; pnl: number; since: number; flows: number };

export function pnlOf(flows: CashFlowRow[], frame: PriceFrame, valueNow: number, feesNow: number): Pnl | null {
  if (!flows.length) return null;
  const byTx = new Map<string, CashFlowRow[]>();
  for (const f of flows) byTx.set(f.tx, [...(byTx.get(f.tx) ?? []), f]);
  let deposited = 0;
  let withdrawn = 0;
  const valueOf = (f: CashFlowRow) => {
    const a0 = toNumber(f.amount0, frame.dec0);
    const a1 = toNumber(f.amount1, frame.dec1);
    const [base, quote] = frame.inverted ? [a1, a0] : [a0, a1];
    return quote + base * priceAt(frame, f.tick);
  };
  const count = (v: number) => {
    if (v > 0) deposited += v;
    else withdrawn += -v;
  };
  for (const group of byTx.values()) {
    const ins = group.some((f) => BigInt(f.liquidityDelta) > 0n);
    const outs = group.some((f) => BigInt(f.liquidityDelta) < 0n);
    if (ins && outs) count(group.reduce((s, f) => s + valueOf(f), 0)); // inside the lineage: its net only
    else group.forEach((f) => count(valueOf(f)));
  }
  return {
    deposited,
    withdrawn,
    pnl: valueNow + feesNow + withdrawn - deposited,
    since: Number(flows[0]!.time) * 1000,
    flows: flows.length,
  };
}
