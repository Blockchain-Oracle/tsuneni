"use client";
// Saving a ticket, the one way every Trade tab does it: the wallet on the right chain, the token's one-time approval to
// Permit2 when short, one PermitBatch signature adding to what the Executor may already pull, `createRules` with any
// gas-budget top-up, then the permission read back. `createRules` catches a failed permit (Executor.sol:327), so a stale
// signature would save an order that later skips for funds; the read-back says so and offers Fix (Permit2's own
// approve from the wallet). Errors read through txError, never a regex over the message.
import { useQueryClient } from "@tanstack/react-query";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { useState } from "react";
import { toast } from "sonner";
import type { Address, Hex } from "viem";
import { useAccount } from "wagmi";
import { readContract, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { useBudgets } from "@/features/data/hooks";
import { refreshWhenIndexed } from "@/features/data/when-indexed";
import { emptyPermits, type RuleInputArg } from "@/features/position/add-rule/encode";
import { isTestWallet } from "@/features/try/way-in";
import { topUpFor } from "./budget";
import { mergePulls } from "./pulls";
import { PERMIT2, permit2Abi } from "@/lib/permit2-abi";
import { approvePermit2, needsPermit2Approval, permit2Allowance, signPermit2Batch } from "@/lib/permit2";
import { positionManagerAbi } from "@/lib/chain";
import { txError } from "@/lib/tx-error";
import { executorGas, onChain, wagmiConfig } from "@/lib/wagmi";
import type { ChainConfig, Token } from "@/modes/testnet";
import { TRY_RULE_TTL_S } from "@/modes/try";

export const nowS = () => Math.floor(Date.now() / 1000);

/** What the Executor may pull for this save: `amount` is signed into the permit; `approve` is what the token's approval
 *  to Permit2 must cover (an "all of it" sell needs an unlimited one). */
export type Pull = { token: Token; amount: bigint; approve?: bigint };

export type SaveRequest = {
  chain: ChainConfig;
  owner: Address;
  /** builds the rules once the expiry is known (a test wallet's rules renew weekly instead) */
  inputs: (ruleExpiry: (until: number) => number) => RuleInputArg[];
  pulls: Pull[];
  /** the permit's expiry (seconds): the order's own end */
  until: number;
  /** the order in words, for the toast once it's saved */
  summary: string;
  /** rules on positions: the wallet must first allow the Executor on its positions (once per wallet and chain) */
  positions?: boolean;
};

/** What a save ended in, from its receipt: what the Ask panel's plan card hands back to the agent. */
export type SaveResult = { ok: true; hash: Hex; rules: number; short: Pull[] } | { ok: false; reason: string };

export type SavePhase =
  | { at: "idle" }
  | { at: "approving"; symbol: string }
  | { at: "allowing" }
  | { at: "signing" }
  | { at: "saving" }
  | { at: "confirming"; hash: Hex }
  | { at: "done"; hash: Hex; short: Pull[]; until: number }
  | { at: "fixing" }
  | { at: "error"; text: string };

export const busyPhase = (p: SavePhase) => p.at === "approving" || p.at === "allowing" || p.at === "signing" || p.at === "saving" || p.at === "confirming" || p.at === "fixing";

/** The gas budget this chain's Executor holds for `owner`: a short one is topped up by the save (repaying what's owed
 *  first, as the Executor's _credit does). `ready` is false until it's read, so Save never guesses. */
export function useTopUp(owner: Address | undefined, chainId: number) {
  const budgets = useBudgets(owner ?? "0x0000000000000000000000000000000000000000");
  const current = budgets.find((q) => q.data?.[0]?.chain.id === chainId)?.data?.find((b) => b.current);
  const topUp = current ? topUpFor(current.balance, current.owed) : 0n;
  return { topUp, ready: !!owner && !!current };
}

export function useSave() {
  const qc = useQueryClient();
  const { connector, address: account } = useAccount();
  const testWallet = isTestWallet(connector);
  const [phase, setPhase] = useState<SavePhase>({ at: "idle" });

  const run = async (req: SaveRequest, topUp: bigint): Promise<SaveResult> => {
    const { chain, owner } = req;
    // the rules go to whoever sends createRules: only the wallet the plan was checked for may save it
    if (!account || account.toLowerCase() !== owner.toLowerCase()) {
      const text = `This was checked for ${owner.slice(0, 6)}…${owner.slice(-4)}; the wallet connected now is another one. Check it again for this wallet.`;
      setPhase({ at: "error", text });
      return { ok: false, reason: text };
    }
    const pulls = mergePulls(req.pulls);
    try {
      await onChain(chain.id);
      if (req.positions) {
        const allowed = await readContract(wagmiConfig, { address: chain.positionManager, abi: positionManagerAbi, functionName: "isApprovedForAll", args: [owner, chain.executor], chainId: chain.id });
        if (!allowed) {
          setPhase({ at: "allowing" });
          const h = await writeContract(wagmiConfig, { address: chain.positionManager, abi: positionManagerAbi, functionName: "setApprovalForAll", args: [chain.executor, true], chainId: chain.id });
          await waitForTransactionReceipt(wagmiConfig, { hash: h, chainId: chain.id });
        }
      }
      for (const p of pulls) {
        if (await needsPermit2Approval(chain.id, owner, p.token.address, p.approve ?? p.amount, chain.executor)) {
          setPhase({ at: "approving", symbol: p.token.symbol });
          await approvePermit2(chain.id, p.token.address);
        }
      }
      setPhase({ at: "signing" });
      const permits = pulls.length
        ? await signPermit2Batch(
            chain.id,
            owner,
            chain.executor,
            pulls.map((p) => ({ token: p.token.address, amount: p.amount })),
            req.until,
          )
        : null;
      // a test wallet's rules renew weekly while its owner visits; your own wallet's end with their allowance
      const rules = req.inputs((until) => (testWallet ? Math.min(until, nowS() + TRY_RULE_TTL_S) : until));
      setPhase({ at: "saving" });
      const call = {
        address: chain.executor,
        abi: executorAbi,
        functionName: "createRules",
        args: [rules, permits ? { ...emptyPermits, ...permits } : emptyPermits],
        value: topUp,
        chainId: chain.id,
      } as const;
      const hash = await writeContract(wagmiConfig, { ...call, gas: await executorGas(call) });
      setPhase({ at: "confirming", hash });
      const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: chain.id });
      if (receipt.status !== "success") throw new Error("The transaction reverted on-chain. Nothing was saved.");
      // the permission read back: what the Executor may pull now, against what this order needs
      const now = nowS();
      const short: Pull[] = [];
      for (const p of pulls) {
        const a = await permit2Allowance(chain.id, owner, p.token.address, chain.executor);
        if (a.expiration <= now || a.amount < p.amount) short.push(p);
      }
      setPhase({ at: "done", hash, short, until: req.until });
      toast.success(short.length ? "Saved; its permission needs a fix" : "Saved", { description: req.summary });
      void refreshWhenIndexed(qc, chain.id, receipt.blockNumber, [["account"], ["budgets"]]);
      return { ok: true, hash, rules: rules.length, short };
    } catch (e) {
      const text = txError(e, "Nothing was saved.");
      setPhase({ at: "error", text });
      return { ok: false, reason: text };
    }
  };

  /** Fix: Permit2's own approve from the wallet, for each token whose permission didn't take. */
  const fix = async (chain: ChainConfig, short: Pull[], until: number, hash: Hex) => {
    try {
      setPhase({ at: "fixing" });
      await onChain(chain.id);
      for (const p of short) {
        const h = await writeContract(wagmiConfig, { address: PERMIT2, abi: permit2Abi, functionName: "approve", args: [p.token.address, chain.executor, p.amount, until], chainId: chain.id });
        await waitForTransactionReceipt(wagmiConfig, { hash: h, chainId: chain.id });
      }
      setPhase({ at: "done", hash, short: [], until });
    } catch (e) {
      setPhase({ at: "error", text: txError(e, "The order is saved; its permission still needs fixing.") });
    }
  };

  return { phase, run, fix, reset: () => setPhase({ at: "idle" }), testWallet };
}

/** Removes the Executor's Permit2 permission for a token (on cancelling the last open order that uses it). */
export async function revokePull(chain: ChainConfig, token: Address) {
  await onChain(chain.id);
  const h = await writeContract(wagmiConfig, { address: PERMIT2, abi: permit2Abi, functionName: "approve", args: [token, chain.executor, 0n, 0], chainId: chain.id });
  await waitForTransactionReceipt(wagmiConfig, { hash: h, chainId: chain.id });
  return h;
}
