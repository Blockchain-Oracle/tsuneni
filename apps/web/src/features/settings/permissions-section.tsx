"use client";
// Settings → Permissions and gas budgets (the money flow: "Allowances" and "Executor", each with its way out) and
// Leave cleanly (J9). Every Executor this wallet has dealt with, current and earlier, on both chains: whether it may
// act on your positions (revoke it), your gas budget there (withdraw it), and one flow that undoes all of it.

import { useQueries, useQueryClient } from "@tanstack/react-query";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { CheckIcon, InfoIcon, Loader2Icon, LogOutIcon, ShieldOffIcon } from "lucide-react";
import { useState } from "react";
import { type Abi, type Address, type Hex, erc20Abi, zeroAddress } from "viem";
import { useAccount } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { NetworkLogo, AmountText, Unit } from "@/components/marks/token-pair";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAccountIndex, useBudgets, useOwnedIds } from "@/features/data/hooks";
import { type FeeCall, useNetworkFee } from "@/features/data/use-network-fee";
import { refreshWhenIndexed } from "@/features/data/when-indexed";
import { BudgetDialog } from "@/features/money/budget-dialog";
import { isTestWallet } from "@/features/try/way-in";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { type Allowance, type BudgetLine, clientFor, type Kept, positionManagerAbi } from "@/lib/chain";
import { PERMIT2, permit2Abi } from "@/lib/permit2";
import { chargePerAction, shortHash, units } from "@/lib/format";
import type { RuleRow } from "@/lib/indexer";
import { onChain, wagmiConfig, writeLeave } from "@/lib/wagmi";
import { type ChainConfig, chainList, explorerTx } from "@/modes/testnet";
import { readV3Positions, v3NpmAbi, v3On } from "@/features/v3/v3";


function words(e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  return /reject|denied|declined/i.test(m) ? "You declined in your wallet. Nothing changed." : m.split("\n")[0]!.slice(0, 200);
}

/** Rules that can still act, on this Executor (rows from the indexer; their status is the Executor's). */
function liveRulesOn(rules: RuleRow[] | undefined, executor: Address) {
  return (rules ?? []).filter((r) => r.executor.toLowerCase() === executor.toLowerCase() && [1, 2, 3, 7].includes(r.status)).length;
}

/** One thing Tsuneni holds or may do on a chain: its label, the figure, and its own way out. */
function Row({ label, value, children }: { label: React.ReactNode; value: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-1.5">
      <span className="min-w-0 text-ink-2">{label}</span>
      <span className="flex flex-wrap items-center gap-2">
        <span className="num">{value}</span>
        {children}
      </span>
    </div>
  );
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
  const perAction = (l: BudgetLine) => chargePerAction(idx.data?.actions, l.chain.id);
  const loading = budgets.some((q) => q.isLoading);
  const shown = lines.filter((l) => l.current || l.approved || l.balance > 0n || l.owed > 0n || l.kept.length > 0 || l.allowances.length > 0);
  const singles = useSingleApprovals(address);
  const v3s = useV3Approvals(address);
  const toPermit2 = usePermit2Approvals(address);
  const [unapprovingToken, setUnapprovingToken] = useState<(typeof toPermit2)[number] | null>(null);
  const anything =
    shown.some((l) => l.approved || l.balance > 0n || l.kept.length > 0 || l.allowances.length > 0 || liveRulesOn(idx.data?.rules, l.executor) > 0) || singles.length > 0 || v3s.length > 0;
  // one token's limit (its row's Revoke) or every limit on that Executor ("Revoke all", shown with two or more)
  const [lockingDown, setLockingDown] = useState<{ line: BudgetLine; allowances: Allowance[] } | null>(null);
  const [toppingUp, setToppingUp] = useState<BudgetLine | null>(null);
  const [unapproving, setUnapproving] = useState<SingleApproval | null>(null);

  return (
    <section aria-labelledby="permissions" className="flex flex-col gap-4 rounded-lg border bg-card p-5">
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
              <li key={`${l.chain.id}-${l.executor}`} className="flex flex-col py-3">
                <span className="flex items-center gap-2 pb-1 font-medium">
                  <NetworkLogo chain={l.chain} size={14} /> {l.chain.name}
                  {!l.current && <span className="text-xs font-normal text-ink-3">· an earlier Executor</span>}
                </span>
                {/* one row per thing Tsuneni holds or may do here, the figure first, each with its own way out */}
                <Row label="Your positions" value={l.approved ? (rules ? `allowed · ${rules} rule${rules === 1 ? "" : "s"} use it` : "allowed") : "not allowed"}>
                  {l.approved && (
                    <Button variant="outline" size="sm" onClick={() => setRevoking(l)}>
                      <ShieldOffIcon data-icon="inline-start" /> Revoke permission
                    </Button>
                  )}
                </Row>
                <Row
                  label="Gas budget"
                  value={
                    <>
                      {units(l.balance, 18, 4)} <Unit symbol="ETH" size={13} />
                      {l.current && perAction(l) && <span className="text-ink-3"> · ≈ {Number(l.balance / perAction(l)!)} actions</span>}
                      {l.owed > 0n && <span className="text-down"> · you owe {units(l.owed, 18, 3)}</span>}
                    </>
                  }
                >
                  {l.current && (
                    <Button variant="outline" size="sm" onClick={() => setToppingUp(l)}>
                      Top up
                    </Button>
                  )}
                  {l.balance > 0n && (
                    <Button variant="outline" size="sm" onClick={() => setWithdrawing(l)}>
                      Withdraw
                    </Button>
                  )}
                </Row>
                {l.allowances.map((a) => (
                  <Row
                    key={a.token}
                    label={
                      <span className="inline-flex items-center gap-1.5">
                        {a.symbol} limit
                        <Tooltip>
                          <TooltipTrigger aria-label="What this limit is">
                            <InfoIcon className="size-3.5 text-ink-3" />
                          </TooltipTrigger>
                          <TooltipContent className="max-w-64">What the Executor may pull through Permit2 for your orders and next steps. The tokens stay in your wallet until one fills.</TooltipContent>
                        </Tooltip>
                      </span>
                    }
                    value={`${a.amount >= MAX_UINT160 / 2n ? "any amount" : units(a.amount, a.decimals, a.decimals === 6 ? 4 : 4)} · until ${new Date(a.expiration * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`}
                  >
                    <Button variant="outline" size="sm" onClick={() => setLockingDown({ line: l, allowances: [a] })}>
                      Revoke
                    </Button>
                  </Row>
                ))}
                {l.allowances.length > 1 && (
                  <div className="flex justify-end pt-1">
                    <Button variant="ghost" size="sm" onClick={() => setLockingDown({ line: l, allowances: l.allowances })}>
                      Revoke all {l.allowances.length} token limits on {l.chain.name}
                    </Button>
                  </div>
                )}
                {l.kept.length > 0 && (
                  <Row label="Held for you" value={<AmountText text={l.kept.map((k) => `${units(k.amount, k.decimals, 4)} ${k.symbol}`).join(" · ")} size={13} />}>
                    <Button variant="outline" size="sm" onClick={() => setClaiming(l)}>
                      Claim
                    </Button>
                  </Row>
                )}
              </li>
            );
          })}
          {/* a token's one-time approval to Permit2 (orders, Add liquidity, Open with rules use it) */}
          {toPermit2.length > 0 && (
            <li className="flex flex-col py-3">
              <span className="flex items-center gap-1.5 pb-1 font-medium">
                Approved to Permit2
                <Tooltip>
                  <TooltipTrigger aria-label="What this approval is">
                    <InfoIcon className="size-3.5 text-ink-3" />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-64">A one-time approval shared by every app that uses Permit2. Revoking it stops them all from pulling this token, not only Tsuneni.</TooltipContent>
                </Tooltip>
              </span>
              {toPermit2.map((a) => (
                <Row key={`${a.chain.id}-${a.token.address}`} label={`${a.token.symbol} · ${a.chain.name}`} value={a.amount > 1n << 200n ? "any amount" : units(a.amount, a.token.decimals, 4)}>
                  <Button variant="outline" size="sm" onClick={() => setUnapprovingToken(a)}>
                    Revoke
                  </Button>
                </Row>
              ))}
            </li>
          )}
          {/* a one-position approval (Manage gives it when a wallet allows a single position) */}
          {singles.map((a) => (
            <li key={`${a.chain.id}-${a.tokenId}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-center gap-2 font-medium">
                  <NetworkLogo chain={a.chain} size={14} /> {a.chain.name} · <span className="font-mono">#{a.tokenId.toString()}</span>
                </span>
                <span className="text-ink-2">May act on this one position{a.current ? "" : " (an earlier Executor)"}</span>
              </div>
              <Button variant="outline" size="sm" onClick={() => setUnapproving(a)}>
                <ShieldOffIcon data-icon="inline-start" /> Revoke
              </Button>
            </li>
          ))}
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
      {revoking && (
        <RevokeDialog
          line={revoking}
          rules={liveRulesOn(idx.data?.rules, revoking.executor)}
          singles={singles.filter((a) => a.executor.toLowerCase() === revoking.executor.toLowerCase()).length}
          onClose={() => setRevoking(null)}
        />
      )}
      {toppingUp && (
        <BudgetDialog open onOpenChange={(o) => !o && setToppingUp(null)} kind="top-up" chain={toppingUp.chain} executor={toppingUp.executor} balance={toppingUp.balance} perAction={null} owed={toppingUp.owed || undefined} />
      )}
      {withdrawing && (
        <BudgetDialog open onOpenChange={(o) => !o && setWithdrawing(null)} kind="withdraw" chain={withdrawing.chain} executor={withdrawing.executor} balance={withdrawing.balance} perAction={null} />
      )}
      {leaving && <LeaveDialog address={address} lines={shown} singles={singles} v3s={v3s} rules={idx.data?.rules} onClose={() => setLeaving(false)} />}
      {lockingDown && (
        <SimpleTxDialog
          title={`Revoke the ${lockingDown.allowances.map((a) => a.symbol).join(" and ")} limit${lockingDown.allowances.length > 1 ? "s" : ""} on ${lockingDown.line.chain.name}?`}
          what={`Tsuneni's Executor will no longer be able to pull ${lockingDown.allowances.map((a) => a.symbol).join(" or ")} through Permit2. Orders and next steps that need ${lockingDown.allowances.length > 1 ? "them" : "it"} skip ("balance or allowance short") until you allow ${lockingDown.allowances.length > 1 ? "them" : "it"} again.`}
          doneText={`Limit${lockingDown.allowances.length > 1 ? "s" : ""} revoked. Your tokens never left your wallet.`}
          chainId={lockingDown.line.chain.id}
          call={{ address: PERMIT2, abi: permit2Abi as Abi, functionName: "lockdown", args: [lockingDown.allowances.map((a) => ({ token: a.token, spender: lockingDown.line.executor }))], chainId: lockingDown.line.chain.id }}
          send={() =>
            writeContract(wagmiConfig, { address: PERMIT2, abi: permit2Abi, functionName: "lockdown", args: [lockingDown.allowances.map((a) => ({ token: a.token, spender: lockingDown.line.executor }))], chainId: lockingDown.line.chain.id })
          }
          label="Revoke"
          onClose={() => setLockingDown(null)}
        />
      )}
      {unapprovingToken && (
        <SimpleTxDialog
          title={`Revoke ${unapprovingToken.token.symbol}'s Permit2 approval on ${unapprovingToken.chain.name}?`}
          what={`No app can pull ${unapprovingToken.token.symbol} through Permit2 any more, Tsuneni included: orders on it stop filling until you approve it again (the next order asks).`}
          doneText="Approval revoked."
          chainId={unapprovingToken.chain.id}
          call={{ address: unapprovingToken.token.address, abi: erc20Abi as Abi, functionName: "approve", args: [PERMIT2, 0n], chainId: unapprovingToken.chain.id }}
          send={() => writeContract(wagmiConfig, { address: unapprovingToken.token.address, abi: erc20Abi, functionName: "approve", args: [PERMIT2, 0n], chainId: unapprovingToken.chain.id })}
          label="Revoke"
          onClose={() => setUnapprovingToken(null)}
        />
      )}
      {unapproving && (
        <SimpleTxDialog
          title={`Revoke #${unapproving.tokenId.toString()} on ${unapproving.chain.name}?`}
          what="Tsuneni will no longer be able to act on this position. Its rules stop at their next check; the position stays in your wallet."
          doneText="Revoked."
          chainId={unapproving.chain.id}
          call={{ address: unapproving.chain.positionManager, abi: positionManagerAbi as Abi, functionName: "approve", args: [zeroAddress, unapproving.tokenId], chainId: unapproving.chain.id }}
          send={() => writeContract(wagmiConfig, { address: unapproving.chain.positionManager, abi: positionManagerAbi, functionName: "approve", args: [zeroAddress, unapproving.tokenId], chainId: unapproving.chain.id })}
          label="Revoke"
          onClose={() => setUnapproving(null)}
        />
      )}
      {claiming && <LeaveDialog only="claim" address={address} lines={[claiming]} rules={idx.data?.rules} onClose={() => setClaiming(null)} />}
    </section>
  );
}

type Phase = { at: "idle" } | { at: "signing" } | { at: "confirming"; hash: Hex } | { at: "done"; hash: Hex } | { at: "error"; text: string };

const MAX_UINT160 = (1n << 160n) - 1n;

type SingleApproval = { chain: ChainConfig; tokenId: bigint; executor: Address; current: boolean };

/** One-position approvals to any of our Executors (current or earlier) on the positions this wallet holds. */
/** Each token's one-time approval to Permit2 (shared by every app that uses Permit2), on each chain. */
function usePermit2Approvals(address: Address) {
  const q = useQueries({
    queries: chainList.map((c) => ({
      queryKey: ["permit2-approvals", c.id, address.toLowerCase()],
      queryFn: async () =>
        (
          await Promise.all(
            c.tokens.map(async (t) => ({
              chain: c,
              token: t,
              amount: (await clientFor(c.id).readContract({ address: t.address, abi: erc20Abi, functionName: "allowance", args: [address, PERMIT2] }).catch(() => 0n)) as bigint,
            })),
          )
        ).filter((x) => x.amount > 0n),
      staleTime: 30_000,
    })),
  });
  return q.flatMap((x) => x.data ?? []);
}

/** Uniswap v3 positions the Executor may take (Move to v4 asks for this): all of them, or one by one. Leave cleanly
 *  revokes these too, so "no permissions" stays true for v3. */
type V3Approval = { chain: ChainConfig; all: boolean; tokenId?: bigint };
function useV3Approvals(address: Address): V3Approval[] {
  const q = useQueries({
    queries: chainList.map((c) => ({
      queryKey: ["v3-approvals", c.id, address.toLowerCase()],
      enabled: !!v3On(c.id),
      queryFn: async (): Promise<V3Approval[]> => {
        const v3 = v3On(c.id)!;
        const all = await clientFor(c.id).readContract({ address: v3.npm, abi: v3NpmAbi, functionName: "isApprovedForAll", args: [address, c.executor] }).catch(() => false);
        if (all) return [{ chain: c, all: true }];
        const ps = await readV3Positions(c, address).catch(() => []);
        return ps.filter((p) => p.approved).map((p) => ({ chain: c, all: false, tokenId: p.tokenId }));
      },
      staleTime: 30_000,
    })),
  });
  return q.flatMap((x) => x.data ?? []);
}

function useSingleApprovals(address: Address): SingleApproval[] {
  const owned = useOwnedIds(address);
  const q = useQueries({
    queries: chainList.map((c, i) => ({
      queryKey: ["single-approvals", c.id, address.toLowerCase(), (owned[i]?.data ?? []).join(",")],
      enabled: !!owned[i]?.data?.length,
      queryFn: async () => {
        const ids = owned[i]!.data!;
        const ours = [c.executor, ...c.pastExecutors].map((e) => e.toLowerCase());
        const got = await Promise.all(
          ids.map((id) =>
            clientFor(c.id)
              .readContract({ address: c.positionManager, abi: positionManagerAbi, functionName: "getApproved", args: [id] })
              .then((a) => ({ id, a: (a as string).toLowerCase() }))
              .catch(() => null),
          ),
        );
        return got
          .filter((g): g is { id: bigint; a: string } => !!g && ours.includes(g.a))
          .map((g) => ({ chain: c, tokenId: g.id, executor: g.a as Address, current: g.a === c.executor.toLowerCase() }));
      },
      staleTime: 30_000,
    })),
  });
  return q.flatMap((x) => x.data ?? []);
}

/** One transaction with a read-back, signing, confirming and a done state (revoking an allowance or an approval). */
function SimpleTxDialog({
  title,
  what,
  doneText,
  chainId,
  call,
  send,
  label,
  onClose,
}: {
  title: string;
  what: string;
  doneText: string;
  chainId: number;
  /** for the fee read-back */
  call: FeeCall;
  /** the same call, sent (typed at the call site) */
  send: () => Promise<Hex>;
  label: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { address, connector } = useAccount();
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const fee = useNetworkFee(phase.at === "idle" ? call : null, address);
  const busy = phase.at === "signing" || phase.at === "confirming";
  const chain = chainList.find((c) => c.id === chainId)!;
  const run = async () => {
    try {
      await onChain(chainId);
      setPhase({ at: "signing" });
      const hash = await send();
      setPhase({ at: "confirming", hash });
      const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: chainId as (typeof wagmiConfig)["chains"][number]["id"] });
      if (receipt.status !== "success") throw new Error("The transaction reverted on-chain. Nothing changed.");
      void qc.invalidateQueries({ queryKey: ["budgets"] });
      void qc.invalidateQueries({ queryKey: ["single-approvals"] });
      void qc.invalidateQueries({ queryKey: ["permit2-approvals"] });
      setPhase({ at: "done", hash });
    } catch (e) {
      setPhase({ at: "error", text: words(e) });
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle>{phase.at === "done" ? doneText : title}</DialogTitle>
          <DialogDescription>{phase.at === "done" ? chain.name : what}</DialogDescription>
        </DialogHeader>
        {phase.at === "done" ? (
          <a href={explorerTx(chainId, phase.hash)} target="_blank" rel="noreferrer" className="text-xs text-signal-ink hover:underline">
            <span className="font-mono">{shortHash(phase.hash)}</span> on {chain.name}&apos;s explorer
          </a>
        ) : (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-ink-3">Network fee</dt>
            <dd className="num">{fee.data != null ? <>≈ {units(fee.data, 18, 2)} <Unit symbol="ETH" size={13} /></> : fee.isError ? "can't estimate right now" : "…"}</dd>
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
              {phase.at === "signing" ? (isTestWallet(connector) ? "Signing with your test wallet…" : "Confirm in your wallet") : phase.at === "confirming" ? "Confirming…" : phase.at === "error" ? "Try again" : label}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Clears the all-positions approval. A position allowed on its own (getApproved) keeps its permission until its own
 *  Revoke (listed under the chains), so the dialog says how many those are rather than "no longer able". */
function RevokeDialog({ line, rules, singles, onClose }: { line: BudgetLine; rules: number; singles: number; onClose: () => void }) {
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
              ? `Tsuneni can no longer act on your positions on ${line.chain.name}${singles ? `, except ${singles} you allowed one by one (each with its own Revoke below)` : ""}.`
              : `Tsuneni will no longer be able to act on your positions on ${line.chain.name}${singles ? `, except ${singles} position${singles === 1 ? "" : "s"} you allowed one by one: those have their own Revoke below` : ""}. They stay in your wallet.`}
          </DialogDescription>
        </DialogHeader>
        {phase.at === "done" ? (
          <a href={explorerTx(line.chain.id, phase.hash)} target="_blank" rel="noreferrer" className="text-xs text-signal-ink hover:underline">
            <span className="font-mono">{shortHash(phase.hash)}</span> on {line.chain.name}&apos;s explorer
          </a>
        ) : (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-ink-3">Rules</dt>
            <dd>{rules ? `${rules} rule${rules === 1 ? "" : "s"} on ${line.chain.name} stop at their next check ("not allowed")` : "None use it"}</dd>
            <dt className="text-ink-3">Gas budget</dt>
            <dd className="num">{units(line.balance, 18, 3)} <Unit symbol="ETH" size={13} /> stays until you withdraw it</dd>
            <dt className="text-ink-3">Network fee</dt>
            <dd className="num">{fee.data != null ? <>≈ {units(fee.data, 18, 2)} <Unit symbol="ETH" size={13} /></> : fee.isError ? "can't estimate right now" : "…"}</dd>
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


type Step = {
  key: string;
  line: BudgetLine;
  kind: "leave" | "withdraw" | "revoke" | "claim" | "lockdown" | "unapprove" | "v3unapprove";
  /** v3: every position (setApprovalForAll) rather than one */
  v3All?: boolean;
  token?: Kept;
  tokenId?: bigint;
  label: string;
  state: "todo" | "active" | "done" | "failed";
  hash?: Hex;
};

/** A kept payout comes back with `claim(token, to)`; `leave` returns kept ETH itself on the current Executor. */
const claimSteps = (l: BudgetLine, where: string, leaving: boolean): Step[] =>
  l.kept
    .filter((k) => !(leaving && l.current && k.address === "0x0000000000000000000000000000000000000000"))
    .map((k) => ({ key: `claim-${l.executor}-${k.address}`, line: l, kind: "claim", token: k, label: `Claim ${units(k.amount, k.decimals, 4)} ${k.symbol} held for you on ${where}`, state: "todo" }));

/** J9: on each Executor, stop the rules and take the budget back (`leave` on the current one, `withdraw` on an
 *  earlier one), then revoke each permission. Each finished step stays done; a failure says what's in place. */
function LeaveDialog({
  address,
  lines,
  rules,
  onClose,
  only,
  singles = [],
  v3s = [],
}: {
  address: Address;
  lines: BudgetLine[];
  rules: RuleRow[] | undefined;
  onClose: () => void;
  only?: "claim";
  singles?: SingleApproval[];
  v3s?: V3Approval[];
}) {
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
          ...lines
            .filter((l) => l.allowances.length > 0)
            .map((l): Step => ({ key: `lockdown-${l.executor}`, line: l, kind: "lockdown", label: `Revoke token allowances (${l.allowances.map((a) => a.symbol).join(", ")}) on ${l.chain.name}${l.current ? "" : " (earlier Executor)"}`, state: "todo" })),
          ...singles.flatMap((a): Step[] => {
            const line = lines.find((l) => l.executor.toLowerCase() === a.executor.toLowerCase());
            return line ? [{ key: `unapprove-${a.chain.id}-${a.tokenId}`, line, kind: "unapprove", tokenId: a.tokenId, label: `Revoke the approval on #${a.tokenId} (${a.chain.name})`, state: "todo" }] : [];
          }),
          ...v3s.flatMap((a): Step[] => {
            const line = lines.find((l) => l.current && l.chain.id === a.chain.id);
            return line
              ? [
                  {
                    key: `v3-${a.chain.id}-${a.all ? "all" : a.tokenId}`,
                    line,
                    kind: "v3unapprove",
                    tokenId: a.tokenId,
                    v3All: a.all,
                    label: a.all ? `Revoke the permission on your v3 positions (${a.chain.name})` : `Revoke the approval on v3 #${a.tokenId} (${a.chain.name})`,
                    state: "todo",
                  },
                ]
              : [];
          }),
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
            ? await writeLeave(l.chain.id, l.executor, address)
            : step.kind === "withdraw"
              ? await writeContract(wagmiConfig, { address: l.executor, abi: executorAbi, functionName: "withdraw", args: [l.balance, address], chainId: l.chain.id })
              : step.kind === "claim"
                ? await writeContract(wagmiConfig, { address: l.executor, abi: executorAbi, functionName: "claim", args: [step.token!.address, address], chainId: l.chain.id })
                : step.kind === "lockdown"
                  ? await writeContract(wagmiConfig, { address: PERMIT2, abi: permit2Abi, functionName: "lockdown", args: [l.allowances.map((a) => ({ token: a.token, spender: l.executor }))], chainId: l.chain.id })
                  : step.kind === "unapprove"
                    ? await writeContract(wagmiConfig, { address: l.chain.positionManager, abi: positionManagerAbi, functionName: "approve", args: [zeroAddress, step.tokenId!], chainId: l.chain.id })
                    : step.kind === "v3unapprove"
                      ? step.v3All
                        ? await writeContract(wagmiConfig, { address: v3On(l.chain.id)!.npm, abi: v3NpmAbi, functionName: "setApprovalForAll", args: [l.executor, false], chainId: l.chain.id })
                        : await writeContract(wagmiConfig, { address: v3On(l.chain.id)!.npm, abi: v3NpmAbi, functionName: "approve", args: [zeroAddress, step.tokenId!], chainId: l.chain.id })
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
                ? "No rules left, every budget and held payout back in your wallet, and Tsuneni can no longer act on your positions or pull your tokens. Each token's one-time approval to Permit2 stays: other apps share it (revoke it above if you want). Your positions and tokens stayed in your wallet throughout."
                : "One transaction per step. Your positions and tokens stay in your wallet."}
          </DialogDescription>
        </DialogHeader>
        <ol className="flex flex-col gap-2 text-sm">
          {steps.map((s, i) => (
            <li key={s.key} className="flex items-start gap-3">
              <span
                className={
                  s.state === "done"
                    ? "flex size-5 shrink-0 items-center justify-center rounded-full bg-up text-xs text-white"
                    : s.state === "failed"
                      ? "flex size-5 shrink-0 items-center justify-center rounded-full bg-down text-xs text-white"
                      : "flex size-5 shrink-0 items-center justify-center rounded-full border text-xs text-ink-2"
                }
              >
                {s.state === "done" ? <CheckIcon className="size-3" /> : s.state === "active" ? <Loader2Icon className="size-3 animate-spin" /> : i + 1}
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="flex items-center gap-1.5">
                  <NetworkLogo chain={s.line.chain} size={12} /> <AmountText text={s.state === "done" ? pastTense(s.label) : s.label} size={12} />
                </span>
                {s.hash && (
                  <a href={explorerTx(s.line.chain.id, s.hash)} target="_blank" rel="noreferrer" className="text-xs text-signal-ink hover:underline">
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
