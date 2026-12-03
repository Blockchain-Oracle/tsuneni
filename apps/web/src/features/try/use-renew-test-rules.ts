"use client";
// A test wallet's rules expire a week after its last visit (the first-run flow "Persistence and loss"): on a visit,
// rules with less than six days left are renewed to seven, once per chain per browser session. The test wallet signs
// silently. Renewing moves only the expiry (`renewExpiry`: same version and status, so an action in flight still
// runs); each renewal is a rule event the Watcher mirrors, which costs its fuel, hence "near expiry only".
// A rule that trades through Permit2 (a token order, a next step, Rebalance) is renewed only while its signed token
// allowance outlasts the new expiry: past it the callback would be paid for and the trade refused.

import { useQueryClient } from "@tanstack/react-query";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { useEffect } from "react";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import type { RuleRow } from "@/lib/indexer";
import { permit2Allowance } from "@/lib/permit2";
import { ACTION, STATUS } from "@/lib/rules";
import { executorGas, onChain, wagmiConfig } from "@/lib/wagmi";
import { type ChainConfig, chainList, poolOn } from "@/modes/testnet";
import { TRY_RULE_TTL_S } from "@/modes/try";

const RENEW_WHEN_LEFT_S = 6 * 86_400;
const LIVE: number[] = [STATUS.ACTIVE, STATUS.PAUSED, STATUS.WAITING];

/** The tokens a rule pulls through Permit2 when it acts (none for a position's own rules). */
function permitTokens(chain: ChainConfig, r: RuleRow): string[] {
  if (r.action === ACTION.SWAP) return r.tokenIn ? [r.tokenIn] : [];
  if (r.action === ACTION.REBALANCE) {
    const p = r.actionPool ? poolOn(chain, r.actionPool) : undefined;
    return p ? [p.key.currency0, p.key.currency1] : [];
  }
  return [];
}

export function useRenewTestRules(address: string, rules: RuleRow[] | undefined, enabled: boolean) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled || !rules) return;
    const now = Math.floor(Date.now() / 1000);
    void (async () => {
      for (const chain of chainList) {
        const due = rules.filter(
          (r) =>
            r.chainId === chain.id &&
            r.executor.toLowerCase() === chain.executor.toLowerCase() &&
            LIVE.includes(r.status) &&
            r.expiresAt != null &&
            Number(r.expiresAt) > 0 &&
            Number(r.expiresAt) - now < RENEW_WHEN_LEFT_S &&
            // a Move keeps the lifetime of its arrival on the other chain: renewing only this side would outlive it
            r.action !== 6,
        );
        const flag = `tsuneni.renewed.${chain.id}.${address.toLowerCase()}`;
        if (!due.length || sessionStorage.getItem(flag)) continue;
        sessionStorage.setItem(flag, "1");
        try {
          const until = now + TRY_RULE_TTL_S;
          // each Permit2 token's allowance must outlast the renewal (read once per token)
          const ends = new Map<string, Promise<number>>();
          const lasts = (token: string) => {
            const k = token.toLowerCase();
            if (!ends.has(k)) ends.set(k, permit2Allowance(chain.id, address as `0x${string}`, token as `0x${string}`, chain.executor).then((a) => (a.amount > 0n ? a.expiration : 0)));
            return ends.get(k)!;
          };
          const ok = await Promise.all(due.map(async (r) => (await Promise.all(permitTokens(chain, r).map(lasts))).every((end) => end >= until)));
          const ids = due.filter((_, i) => ok[i]).map((r) => BigInt(r.ruleId));
          if (!ids.length) continue;
          await onChain(chain.id);
          const call = { address: chain.executor, abi: executorAbi, functionName: "renewExpiry", args: [ids, until], chainId: chain.id } as const;
          const hash = await writeContract(wagmiConfig, { ...call, gas: await executorGas(call) });
          const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: chain.id });
          if (receipt.status !== "success") throw new Error("reverted");
          void qc.invalidateQueries({ queryKey: ["account"] });
        } catch {
          // no ETH for gas, or a rule changed meanwhile: the next visit tries again
          sessionStorage.removeItem(flag);
        }
      }
    })();
  }, [address, rules, enabled, qc]);
}
