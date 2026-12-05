"use client";
// The Hyperliquid hedge card and its setup dialog in every state, for review before the hedge Executor is deployed.
// The figures are a sample position on Base's ETH/USDC 0.05% pool (a review tool, not product data): the hooks read
// them from `HedgePreview` instead of HyperEVM and Hyperliquid.
import { sqrtPriceAtTick, amountsForLiquidity } from "@tsuneni/shared";
import { useState } from "react";
import { type Address, parseEther } from "viem";
import { Button } from "@/components/ui/button";
import { HedgeCardBody, HedgeDialog } from "@/features/hedge/hedge-card";
import { type HedgeState, type Margin, HedgePreview } from "@/features/hedge/hedge";
import type { LivePosition } from "@/lib/chain";
import { confirmNonUs } from "@/lib/non-us";
import { mainnetConfig } from "@/modes/testnet";

const TICK = -204480; // ETH ≈ 1,318 USDC
const LOWER = -205480;
const UPPER = -203480;
const LIQ = 300_000_000_000_000n; // ≈ 0.40 ETH and 530 USDC
const OWNER = mainnetConfig.demoWallet as Address;
const ACCOUNT = "0x5c3A1e0fB9c7d2E4a6B8C0d2E4F6a8B0c2D4e6F8" as Address;
const MARK = 1318.6;

function sample(tokenId: bigint): LivePosition {
  const chain = mainnetConfig.chains.base;
  const pool = chain.pools[0]!;
  const sqrt = sqrtPriceAtTick(TICK);
  const a = amountsForLiquidity(TICK, sqrt, LOWER, UPPER, LIQ);
  return {
    chain,
    tokenId,
    owner: OWNER,
    poolKey: pool.key,
    poolId: pool.id,
    tickLower: LOWER,
    tickUpper: UPPER,
    liquidity: LIQ,
    poolLiquidity: LIQ * 40n,
    sqrtPriceX96: sqrt,
    tick: TICK,
    amount0: a.amount0,
    amount1: a.amount1,
    fees0: 0n,
    fees1: 0n,
    executorApproved: true,
    symbols: ["ETH", "USDC"],
    missing: false,
    readAt: 0,
  };
}

const LIVE = sample(412_088n);
const none: HedgeState = { account: null, id: null, params: null, state: null, tokenId: null, budget: 0n };
const hedge = (o: { status: number; tokenId?: bigint; budget?: bigint }): HedgeState => ({
  account: ACCOUNT,
  id: 3n,
  params: { ratioBps: 10_000, slippageBps: 50, band: 198, liquidity: LIQ, maxSz: 8_800n, hedged: 4_030n },
  state: { status: o.status, version: 2, below: TICK - 198, above: TICK + 198, ref: TICK, lower: LOWER, upper: UPPER, lastAt: 0, expiresAt: 0 },
  tokenId: o.tokenId ?? LIVE.tokenId,
  budget: o.budget ?? parseEther("0.0412"),
});
const margin = (o: Partial<Margin> = {}): Margin => ({ value: 268.42, withdrawable: 21.3, szi: -0.403, entryPx: 1318.6, liqPx: 1952.1, pnl: 2.14, ...o });

const CARDS: { title: string; hedge: HedgeState; margin: Margin | null }[] = [
  { title: "No hedge yet", hedge: none, margin: null },
  { title: "Hedging this position", hedge: hedge({ status: 1 }), margin: margin() },
  { title: "Paused, its HYPE nearly out", hedge: hedge({ status: 2, budget: parseEther("0.003") }), margin: margin() },
  { title: "Following an older position (after a re-range)", hedge: hedge({ status: 1, tokenId: 411_950n }), margin: margin() },
  { title: "Closed, part of the short left", hedge: hedge({ status: 4 }), margin: margin({ szi: -0.0124 }) },
  { title: "Closed, USDC free to withdraw", hedge: hedge({ status: 4 }), margin: margin({ szi: 0, withdrawable: 268.42, liqPx: null }) },
];

const DIALOGS: { label: string; hedge: HedgeState; margin: Margin | null; move?: boolean }[] = [
  { label: "Step 1 · account", hedge: none, margin: null },
  { label: "Step 2 · margin", hedge: { ...none, account: ACCOUNT }, margin: margin({ value: 0, withdrawable: 0, szi: 0, liqPx: null }) },
  { label: "Step 3 · the hedge", hedge: { ...none, account: ACCOUNT }, margin: margin({ value: 600, withdrawable: 600, szi: 0, liqPx: null }) },
  { label: "Move it here", hedge: hedge({ status: 1, tokenId: 411_950n }), margin: margin(), move: true },
];

export function HedgeGallery({ Section }: { Section: (p: { title: string; children: React.ReactNode }) => React.ReactNode }) {
  const [dialog, setDialog] = useState<number | null>(null);
  const d = dialog != null ? DIALOGS[dialog]! : null;
  return (
    <Section title="Hedge on Hyperliquid (sample position, before deploy)">
      <div className="grid gap-4 lg:grid-cols-2">
        {CARDS.map((c) => (
          <div key={c.title} className="flex flex-col gap-2">
            <p className="text-xs text-neutral2">{c.title}</p>
            <HedgePreview.Provider value={{ hedge: c.hedge, margin: c.margin, mark: MARK }}>
              <HedgeCardBody live={LIVE} owner={OWNER} />
            </HedgePreview.Provider>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {DIALOGS.map((x, i) => (
          <Button key={x.label} size="sm" variant="outline" onClick={() => setDialog(i)}>
            {x.label}
          </Button>
        ))}
        {/* the question before a first write on Robinhood Chain (answered here, it is remembered in this browser) */}
        <Button size="sm" variant="outline" onClick={() => void confirmNonUs("Robinhood Chain")}>
          Robinhood confirm
        </Button>
      </div>
      {d && (
        <HedgePreview.Provider value={{ hedge: d.hedge, margin: d.margin, mark: MARK }}>
          <HedgeDialog live={LIVE} owner={OWNER} mark={MARK} move={!!d.move} hedgeId={d.hedge.id} fromTokenId={d.hedge.tokenId} account={d.hedge.account} onClose={() => setDialog(null)} />
        </HedgePreview.Provider>
      )}
    </Section>
  );
}
