"use client";
// Settings → Permissions and gas budgets (flows/money.md: "Allowances" and "Executor", each with its way out) and
// Leave cleanly (J9). Every Executor this wallet has dealt with, current and earlier, on both chains: whether it may
// act on your positions (revoke it), your gas budget there (withdraw it), and one flow that undoes all of it.

import { useQueryClient } from "@tanstack/react-query";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { CheckIcon, Loader2Icon, LogOutIcon, ShieldOffIcon } from "lucide-react";
import { useState } from "react";
import type { Address, Hex } from "viem";
import { useAccount } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { NetworkLogo } from "@/components/marks/token-pair";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useAccountIndex, useBudgets } from "@/features/data/hooks";
import { useNetworkFee } from "@/features/data/use-network-fee";
import { refreshWhenIndexed } from "@/features/data/when-indexed";
import { BudgetDialog } from "@/features/money/budget-dialog";
import { isTestWallet } from "@/features/try/way-in";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { type BudgetLine, type Kept, positionManagerAbi } from "@/lib/chain";
import { shortHash, units } from "@/lib/format";
import type { RuleRow } from "@/lib/indexer";
import { onChain, wagmiConfig } from "@/lib/wagmi";
import { explorerTx } from "@/modes/testnet";


function words(e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  return /reject|denied|declined/i.test(m) ? "You declined in your wallet. Nothing changed." : m.split("\n")[0]!.slice(0, 200);
}

/** Rules that can still act, on this Executor (rows from the indexer; their status is the Executor's). */
function liveRulesOn(rules: RuleRow[] | undefined, executor: Address) {
  return (rules ?? []).filter((r) => r.executor.toLowerCase() === executor.toLowerCase() && [1, 2, 3, 7].includes(r.status)).length;
}

export function PermissionsSection() {
  const { address } = useConnectedWallet();
  if (!address) return null;
  return <Permissions address={address} />;
}

function Permissions({ address }: { address: Address }) {
  const budgets = useBudgets(address);
  const idx = useAccountIndex(address);
  const [revoking, setRevoking] = useState<BudgetLine | null>(null);
  const [withdrawing, setWithdrawing] = useState<BudgetLine | null>(null);
  const [claiming, setClaiming] = useState<BudgetLine | null>(null);
  const [leaving, setLeaving] = useState(false);
  const lines = budgets.flatMap((q) => q.data ?? []);
  const loading = budgets.some((q) => q.isLoading);
  const shown = lines.filter((l) => l.current || l.approved || l.balance > 0n || l.owed > 0n || l.kept.length > 0);
  const anything = shown.some((l) => l.approved || l.balance > 0n || l.kept.length > 0 || liveRulesOn(idx.data?.rules, l.executor) > 0);

  return (
    <section aria-labelledby="permissions" className="flex flex-col gap-4 rounded-xl border bg-card p-5">
      <div>
        <h2 id="permissions" className="font-medium">
          Permissions and gas budgets
        </h2>
        <p className="mt-0.5 text-sm text-ink-2">What Tsuneni may do with this wallet, and the ETH it holds for your rules.</p>
      </div>
      {loading ? (
        <Skeleton className="h-24 w-full" />
      ) : (
        <ul className="divide-y text-sm">
          {shown.map((l) => {
            const rules = liveRulesOn(idx.data?.rules, l.executor);
            return (
              <li key={`${l.chain.id}-${l.executor}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex items-center gap-2 font-medium">
                    <NetworkLogo chain={l.chain} size={14} /> {l.chain.name}
                    {!l.current && <span className="text-xs font-normal text-ink-3">· an earlier Executor</span>}
                  </span>
                  <span className="text-ink-2">
                    {l.approved ? `May act on your positions${rules ? ` · ${rules} rule${rules === 1 ? "" : "s"} use it` : ""}` : "No permission over your positions"}
                    {" · "}
                    <span className="whitespace-nowrap">
                      gas budget <span className="num">{units(l.balance, 18, 3)}</span> ETH
                    </span>
                    {l.owed > 0n && (
                      <span className="text-down" title="The shared float covered an action your budget couldn't; your next top-up repays it first">
                        {" "}
                        · you owe the shared float {units(l.owed, 18, 3)} ETH
                      </span>
                    )}
                  </span>
                  {l.kept.length > 0 && (
                    <span className="text-ink-2">
                      Held for you: <span className="num">{l.kept.map((k) => `${units(k.amount, k.decimals, 4)} ${k.symbol}`).join(" · ")}</span>{" "}
                      <span className="text-ink-3">(a payout your wallet couldn&apos;t take when it was sent)</span>
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  {l.kept.length > 0 && (
                    <Button variant="outline" size="sm" onClick={() => setClaiming(l)}>
                      Claim
                    </Button>
                  )}
                  {l.balance > 0n && (
                    <Button variant="outline" size="sm" onClick={() => setWithdrawing(l)}>
                      Withdraw
                    </Button>
                  )}
                  {l.approved && (
                    <Button variant="outline" size="sm" onClick={() => setRevoking(l)}>
                      <ShieldOffIcon data-icon="inline-start" /> Revoke
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {anything && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <p className="text-sm text-ink-2">Leave cleanly: stop every rule, take every budget back, revoke every permission.</p>
          <Button variant="outline" size="sm" onClick={() => setLeaving(true)}>
            <LogOutIcon data-icon="inline-start" /> Leave cleanly
          </Button>
        </div>
      )}
      {revoking && <RevokeDialog line={revoking} rules={liveRulesOn(idx.data?.rules, revoking.executor)} onClose={() => setRevoking(null)} />}
      {withdrawing && (
        <BudgetDialog open onOpenChange={(o) => !o && setWithdrawing(null)} kind="withdraw" chain={withdrawing.chain} executor={withdrawing.executor} balance={withdrawing.balance} perAction={null} />
      )}
      {leaving && <LeaveDialog address={address} lines={shown} rules={idx.data?.rules} onClose={() => setLeaving(false)} />}
      {claiming && <LeaveDialog only="claim" address={address} lines={[claiming]} rules={idx.data?.rules} onClose={() => setClaiming(null)} />}
    </section>
  );
}

type Phase = { at: "idle" } | { at: "signing" } | { at: "confirming"; hash: Hex } | { at: "done"; hash: Hex } | { at: "error"; text: string };

function RevokeDialog({ line, rules, onClose }: { line: BudgetLine; rules: number; onClose: () => void }) {
  const qc = useQueryClient();
  const { address, connector } = useAccount();
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const call = { address: line.chain.positionManager, abi: positionManagerAbi, functionName: "setApprovalForAll", args: [line.executor, false], chainId: line.chain.id } as const;
  const fee = useNetworkFee(phase.at === "idle" ? call : null, address);
  const busy = phase.at === "signing" || phase.at === "confirming";

  const run = async () => {
    try {
      await onChain(line.chain.id);
      setPhase({ at: "signing" });
      const hash = await writeContract(wagmiConfig, call);
      setPhase({ at: "confirming", hash });
      const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: line.chain.id });
      if (receipt.status !== "success") throw new Error("The transaction reverted on-chain. Nothing changed.");
      await refreshWhenIndexed(qc, line.chain.id, receipt.blockNumber, [["budgets"], ["account"], ["position-live"]]);
      setPhase({ at: "done", hash });
    } catch (e) {
      setPhase({ at: "error", text: words(e) });
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle>{phase.at === "done" ? "Permission revoked" : `Revoke on ${line.chain.name}?`}</DialogTitle>
          <DialogDescription>
            {phase.at === "done"
              ? `Tsuneni can no longer act on your positions on ${line.chain.name}.`
              : `Tsuneni will no longer be able to act on your positions on ${line.chain.name}. They stay in your wallet.`}
          </DialogDescription>
        </DialogHeader>
        {phase.at === "done" ? (
          <a href={explorerTx(line.chain.id, phase.hash)} target="_blank" rel="noreferrer" className="text-xs text-signal hover:underline">
            <span className="font-mono">{shortHash(phase.hash)}</span> on {line.chain.name}&apos;s explorer
          </a>
        ) : (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-ink-3">Rules</dt>
            <dd>{rules ? `${rules} rule${rules === 1 ? "" : "s"} on ${line.chain.name} stop at their next check ("not allowed")` : "None use it"}</dd>
            <dt className="text-ink-3">Gas budget</dt>
            <dd className="num">{units(line.balance, 18, 3)} ETH stays until you withdraw it</dd>
            <dt className="text-ink-3">Network fee</dt>
            <dd className="num">{fee.data != null ? `≈ ${units(fee.data, 18, 2)} ETH` : fee.isError ? "can't estimate right now" : "…"}</dd>
          </dl>
        )}
        {phase.at === "error" && (
          <Alert variant="destructive">
            <AlertDescription>{phase.text}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          {phase.at === "done" ? (
            <Button onClick={onClose}>Done</Button>
          ) : (
            <Button variant="destructive" onClick={run} disabled={busy}>
              {busy && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
              {phase.at === "signing" ? (isTestWallet(connector) ? "Signing with your test wallet…" : "Confirm in your wallet") : phase.at === "confirming" ? "Confirming…" : phase.at === "error" ? "Try again" : "Revoke"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A finished step's label: "Stop 2 rules and return…" → "Stopped 2 rules and returned…". */
const pastTense = (label: string) =>
  label.replace(/^Stop /, "Stopped ").replace(" and return ", " and returned ").replace(/^Return /, "Returned ").replace(/^Revoke /, "Revoked ").replace(/^Claim /, "Claimed ");

type Step = { key: string; line: BudgetLine; kind: "leave" | "withdraw" | "revoke" | "claim"; token?: Kept; label: string; state: "todo" | "active" | "done" | "failed"; hash?: Hex };

/** A kept payout comes back with `claim(token, to)`; `leave` returns kept ETH itself on the current Executor. */
const claimSteps = (l: BudgetLine, where: string, leaving: boolean): Step[] =>
  l.kept
    .filter((k) => !(leaving && l.current && k.address === "0x0000000000000000000000000000000000000000"))
    .map((k) => ({ key: `claim-${l.executor}-${k.address}`, line: l, kind: "claim", token: k, label: `Claim ${units(k.amount, k.decimals, 4)} ${k.symbol} held for you on ${where}`, state: "todo" }));

/** J9: on each Executor, stop the rules and take the budget back (`leave` on the current one, `withdraw` on an
 *  earlier one), then revoke each permission. Each finished step stays done; a failure says what's in place. */
function LeaveDialog({ address, lines, rules, onClose, only }: { address: Address; lines: BudgetLine[]; rules: RuleRow[] | undefined; onClose: () => void; only?: "claim" }) {
  const qc = useQueryClient();
  const { connector } = useAccount();
  const [steps, setSteps] = useState<Step[]>(() =>
    only === "claim"
      ? lines.flatMap((l) => claimSteps(l, `${l.chain.name}${l.current ? "" : " (earlier Executor)"}`, false))
      : [
          ...lines.flatMap((l): Step[] => {
            const n = liveRulesOn(rules, l.executor);
            const where = `${l.chain.name}${l.current ? "" : " (earlier Executor)"}`;
            const keptEth = l.kept.some((k) => k.address === "0x0000000000000000000000000000000000000000");
            if (l.current && (n > 0 || l.balance > 0n || l.owed > 0n || keptEth))
              return [{ key: `leave-${l.executor}`, line: l, kind: "leave", label: `${n ? `Stop ${n} rule${n === 1 ? "" : "s"} and return` : "Return"} ${units(l.balance, 18, 3)} ETH on ${where}`, state: "todo" }, ...claimSteps(l, where, true)];
            if (!l.current && l.balance > 0n) return [{ key: `withdraw-${l.executor}`, line: l, kind: "withdraw", label: `Return ${units(l.balance, 18, 3)} ETH on ${where}`, state: "todo" }, ...claimSteps(l, where, false)];
            return claimSteps(l, where, false);
          }),
          ...lines.filter((l) => l.approved).map((l): Step => ({ key: `revoke-${l.executor}`, line: l, kind: "revoke", label: `Revoke the permission on ${l.chain.name}${l.current ? "" : " (earlier Executor)"}`, state: "todo" })),
        ],
  );
  const [error, setError] = useState<string | null>(null);
  const running = steps.some((s) => s.state === "active");
  const finished = steps.length > 0 && steps.every((s) => s.state === "done");

  const run = async () => {
    setError(null);
    const doneNow = steps.filter((s) => s.state === "done").map((s) => s.label.toLowerCase());
    for (const step of steps) {
      if (step.state === "done") continue;
      const mark = (state: Step["state"], hash?: Hex) => setSteps((all) => all.map((s) => (s.key === step.key ? { ...s, state, hash: hash ?? s.hash } : s)));
      mark("active");
      try {
        const l = step.line;
        await onChain(l.chain.id);
        const hash =
          step.kind === "leave"
            ? await writeContract(wagmiConfig, { address: l.executor, abi: executorAbi, functionName: "leave", args: [address], chainId: l.chain.id })
            : step.kind === "withdraw"
              ? await writeContract(wagmiConfig, { address: l.executor, abi: executorAbi, functionName: "withdraw", args: [l.balance, address], chainId: l.chain.id })
              : step.kind === "claim"
                ? await writeContract(wagmiConfig, { address: l.executor, abi: executorAbi, functionName: "claim", args: [step.token!.address, address], chainId: l.chain.id })
                : await writeContract(wagmiConfig, { address: l.chain.positionManager, abi: positionManagerAbi, functionName: "setApprovalForAll", args: [l.executor, false], chainId: l.chain.id });
        const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: l.chain.id });
        if (receipt.status !== "success") throw new Error("The transaction reverted on-chain.");
        mark("done", hash);
        doneNow.push(step.label.toLowerCase());
        void refreshWhenIndexed(qc, l.chain.id, receipt.blockNumber, [["budgets"], ["account"], ["position-live"]]);
      } catch (e) {
        mark("failed");
        setError(`${words(e)} ${doneNow.length ? `Done so far: ${doneNow.join("; ")}.` : "Nothing has changed yet."}`);
        return;
      }
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !running && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{only === "claim" ? (finished ? "Claimed" : "Claim what's held for you") : finished ? "You've left cleanly" : "Leave cleanly"}</DialogTitle>
          <DialogDescription>
            {only === "claim"
              ? finished
                ? "It's in your wallet now."
                : "One transaction per token, sent to this wallet."
              : finished
                ? "No rules left, every budget and held payout back in your wallet, no permissions. Your positions and tokens stayed in your wallet throughout."
                : "One transaction per step. Your positions and tokens stay in your wallet."}
          </DialogDescription>
        </DialogHeader>
        <ol className="flex flex-col gap-2 text-sm">
          {steps.map((s, i) => (
            <li key={s.key} className="flex items-start gap-3">
              <span
                className={
                  s.state === "done"
                    ? "flex size-5 shrink-0 items-center justify-center rounded-full bg-up text-[11px] text-white"
                    : s.state === "failed"
                      ? "flex size-5 shrink-0 items-center justify-center rounded-full bg-down text-[11px] text-white"
                      : "flex size-5 shrink-0 items-center justify-center rounded-full border text-[11px] text-ink-2"
                }
              >
                {s.state === "done" ? <CheckIcon className="size-3" /> : s.state === "active" ? <Loader2Icon className="size-3 animate-spin" /> : i + 1}
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="flex items-center gap-1.5">
                  <NetworkLogo chain={s.line.chain} size={12} /> {s.state === "done" ? pastTense(s.label) : s.label}
                </span>
                {s.hash && (
                  <a href={explorerTx(s.line.chain.id, s.hash)} target="_blank" rel="noreferrer" className="text-xs text-signal hover:underline">
                    <span className="font-mono">{shortHash(s.hash)}</span> on {s.line.chain.name}&apos;s explorer
                  </a>
                )}
              </span>
            </li>
          ))}
        </ol>
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          {finished ? (
            <Button onClick={onClose}>Done</Button>
          ) : (
            <Button variant={only === "claim" ? "default" : "destructive"} onClick={run} disabled={running || steps.length === 0}>
              {running && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
              {running ? (isTestWallet(connector) ? "Signing with your test wallet…" : "Confirm each step in your wallet") : error ? "Try again" : `${only === "claim" ? "Claim" : "Leave"} · ${steps.length} step${steps.length === 1 ? "" : "s"}`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
