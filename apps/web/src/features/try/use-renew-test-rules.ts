"use client";
// A test wallet's rules expire a week after its last visit (flows/first-run.md "Persistence and loss"): on a visit,
// rules with less than six days left are renewed to seven, once per chain per browser session. The test wallet signs
// silently. Renewing moves only the expiry (`renewExpiry`: same version and status, so an action in flight still
// runs); each renewal is a rule event the Watcher mirrors, which costs its fuel, hence "near expiry only".

import { useQueryClient } from "@tanstack/react-query";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { useEffect } from "react";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import type { RuleRow } from "@/lib/indexer";
import { STATUS } from "@/lib/rules";
import { onChain, wagmiConfig } from "@/lib/wagmi";
import { chainList } from "@/modes/testnet";
import { TRY_RULE_TTL_S } from "@/modes/try";

const RENEW_WHEN_LEFT_S = 6 * 86_400;
const LIVE: number[] = [STATUS.ACTIVE, STATUS.PAUSED, STATUS.WAITING];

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
          await onChain(chain.id);
          const hash = await writeContract(wagmiConfig, {
            address: chain.executor,
            abi: executorAbi,
            functionName: "renewExpiry",
            args: [due.map((r) => BigInt(r.ruleId)), now + TRY_RULE_TTL_S],
            chainId: chain.id,
          });
          await waitForTransactionReceipt(wagmiConfig, { hash, chainId: chain.id });
          void qc.invalidateQueries({ queryKey: ["account"] });
        } catch {
          // no ETH for gas, or a rule changed meanwhile: the next visit tries again
          sessionStorage.removeItem(flag);
        }
      }
    })();
  }, [address, rules, enabled, qc]);
}
