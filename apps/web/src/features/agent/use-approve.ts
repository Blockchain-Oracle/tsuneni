"use client";
// Approve on the plan card: the plan checked again on the server with the token it was drawn from (nothing signs if
// a figure moved), then each chain's save signed in order through the ticket's own useSave (allow positions, allow a
// token, the permission, createRules), each ending in its receipt. What comes back resolves ask_to_approve.
import { useState } from "react";
import type { Address } from "viem";
import { parseInputs } from "@/agent/inputs";
import type { PlanView, SaveView } from "@/agent/plan";
import type { PlanStep } from "@/agent/steps";
import type { ApproveOut, SavedOn } from "@/agent/tools";
import { type SaveRequest, useSave } from "@/features/trade/save";
import { originOf } from "@/modes/mode-link";
import { useMode } from "@/modes/mode-root";
import { type ChainConfig, type Token, chainList } from "@/modes/testnet";

export { parseInputs };

const tokenOf = (chain: ChainConfig, p: SaveView["pulls"][number]): Token =>
  chain.tokens.find((t) => t.address.toLowerCase() === p.token.toLowerCase()) ?? { address: p.token, symbol: p.symbol, name: p.symbol, decimals: p.decimals, logo: "" };

/** One save as useSave takes it; a test wallet's rules end within its week, as everywhere. */
function requestOf(s: SaveView, owner: Address): SaveRequest | null {
  const chain = chainList.find((c) => c.id === s.chainId);
  if (!chain) return null;
  const rules = parseInputs(s.inputs);
  return {
    chain,
    owner,
    inputs: (ruleExpiry) => rules.map((r) => ({ ...r, expiresAt: r.expiresAt ? ruleExpiry(r.expiresAt) : 0 })),
    pulls: s.pulls.map((p) => ({ token: tokenOf(chain, p), amount: BigInt(p.amount), ...(p.approve != null ? { approve: BigInt(p.approve) } : {}) })),
    until: s.until,
    summary: s.summary,
    positions: s.positions,
  };
}

export type CheckAnswer = { status: "fresh" | "same" | "changed"; plan: PlanView } | { error: string; message: string; retryIn?: number };

export function useApprove() {
  const { mode } = useMode();
  const save = useSave();
  const [checking, setChecking] = useState(false);
  const [running, setRunning] = useState<number | null>(null);
  const [saved, setSaved] = useState<SavedOn[]>([]);

  const check = async (steps: PlanStep[], owner: string | null, token?: string): Promise<CheckAnswer> => {
    setChecking(true);
    try {
      const res = await fetch(`${originOf(mode)}/api/agent/check`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ steps, owner, token }) });
      return (await res.json()) as CheckAnswer;
    } catch {
      return { error: "network", message: "Couldn't reach Tsuneni to check the plan. Check your connection." };
    } finally {
      setChecking(false);
    }
  };

  /** Sign every save in order; stop at the first that fails (the ones before it stay saved). `kept` are saves an
   *  earlier Approve already made (a partly saved plan's "Approve the rest"): skipped, and kept in the answer. */
  const sign = async (plan: PlanView, owner: Address, kept: SavedOn[] = []): Promise<ApproveOut> => {
    const done: SavedOn[] = [...kept];
    for (let i = 0; i < plan.saves.length; i++) {
      const s = plan.saves[i]!;
      if (kept.some((k) => k.chainId === s.chainId)) continue;
      const req = requestOf(s, owner);
      if (!req) return { outcome: "failed", reason: `${s.chain} isn't one of this mode's chains.` };
      setRunning(i);
      const r = await save.run(req, BigInt(s.topUp));
      if (!r.ok) {
        setRunning(null);
        const failed = [{ chain: s.chain, reason: r.reason }, ...plan.saves.slice(i + 1).map((x) => ({ chain: x.chain, reason: "Not tried: the save before it didn't go through." }))];
        return done.length ? { outcome: "partly saved", saves: done, failed } : { outcome: "failed", reason: r.reason };
      }
      done.push({ chainId: s.chainId, chain: s.chain, hash: r.hash, rules: r.rules });
      setSaved([...done]);
    }
    setRunning(null);
    return { outcome: "saved", saves: done };
  };

  return { check, sign, checking, running, saved, phase: save.phase, testWallet: save.testWallet, reset: save.reset };
}
