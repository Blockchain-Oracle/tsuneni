"use client";
// The rule card's owner controls (the rule flow "active": Pause · Resume · Act now · Delete). Each is one transaction
// on the Executor and goes through the same steps as every other action (the transaction flow): a read-back of what
// it will do and what it costs, signing, confirming, and a done state that says what's in place, with its hash.

import { Unit } from "@/components/marks/token-pair";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { ArrowRightIcon, CopyIcon, ListPlusIcon, Loader2Icon, MoreHorizontalIcon, PauseIcon, PencilIcon, PlayIcon, RadioTowerIcon, RefreshCwIcon, RotateCcwIcon, Trash2Icon, ZapIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { type Address, type Hex, parseEventLogs } from "viem";
import { useAccount } from "wagmi";
import { readContract, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useNetworkFee } from "@/features/data/use-network-fee";
import { refreshWhenIndexed } from "@/features/data/when-indexed";
import { isTestWallet } from "@/features/try/way-in";
import { positionManagerAbi } from "@/lib/chain";
import { shortHash, units } from "@/lib/format";
import type { RuleRow } from "@/lib/indexer";
import { permit2Allowance } from "@/lib/permit2";
import { ACTION, ACTION_GAS, canRenew, OUTCOME, OWNER_CALL_OVERHEAD, reasonText, STATUS, stateOf, stopWhy } from "@/lib/rules";
import { executorGas, onChain, wagmiConfig } from "@/lib/wagmi";
import { chainById, explorerTx } from "@/modes/testnet";
import { TRY_RULE_TTL_S } from "@/modes/try";

export type RuleCall = "pause" | "resume" | "act" | "retry" | "delete" | "renew" | "resend" | "edit" | "duplicate" | "next";
type Call = RuleCall;

type Phase =
  | { at: "idle" }
  | { at: "signing" }
  | { at: "confirming"; hash: Hex }
  | { at: "done"; hash: Hex; text: string; newId: bigint | null }
  | { at: "error"; text: string; hash?: Hex };

/** What Act now will do, by the rule's action, in the words of its card. */
const actNowText: Record<number, string> = {
  [ACTION.RERANGE]: "Re-centres the range on the price now, with one swap. Its rules move to the new position.",
  [ACTION.EXIT]: "Closes the position into your wallet now, whatever the price, paid out as the rule says.",
  [ACTION.COLLECT]: "Collects the fees to your wallet now. The position stays.",
  [ACTION.COMPOUND]: "Adds the fees back into the position now.",
  [ACTION.SWAP]: "Places the order now, within its price limit.",
  [ACTION.MOVE]: "Moves the position now, as the rule says.",
  [ACTION.REBALANCE]: "Rebalances your two tokens now, up to the rule's cap.",
};

function words(e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  return /reject|denied|declined/i.test(m) ? "You declined in your wallet. Nothing changed." : m.split("\n")[0]!.slice(0, 200);
}

/** Why a later step didn't happen, inside a sentence that says what did ("you declined it", or the error's line). */
function why(e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  return /reject|denied|declined/i.test(m) ? "you declined it" : m.split("\n")[0]!.slice(0, 160);
}

/** The card's menu. The dialog it opens lives with the page (it must outlive the card: a deleted rule leaves the list). */
export function RuleControls({ r, name, onPick, canAct = true, canEdit = false }: { r: RuleRow; name: string; onPick: (c: Call) => void; canAct?: boolean; canEdit?: boolean }) {
  const setOpen = onPick;
  const st = stateOf(r);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`${name}: more`}>
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuGroup>
            {canRenew(r) && (
              <DropdownMenuItem onSelect={() => setOpen("renew")}>
                <RotateCcwIcon /> Renew
              </DropdownMenuItem>
            )}
            {st === "mirroring" && (
              <DropdownMenuItem onSelect={() => setOpen("resend")}>
                <RadioTowerIcon /> Resend to the Watcher
              </DropdownMenuItem>
            )}
            {canRenew(r) ? null : st === "paused" ? (
              <DropdownMenuItem onSelect={() => setOpen("resume")}>
                <PlayIcon /> Resume
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onSelect={() => setOpen("pause")} disabled={st !== "watching" && st !== "mirroring"}>
                <PauseIcon /> Pause
              </DropdownMenuItem>
            )}
            {/* Act now isn't for a Move: its action needs the destination's live price, which Act now doesn't pass */}
            {canAct && (
              <DropdownMenuItem onSelect={() => setOpen("act")} disabled={st !== "watching" || r.action === ACTION.MOVE}>
                <ZapIcon /> Act now
              </DropdownMenuItem>
            )}
            {/* the trigger must hold: for a rule whose last try skipped or failed while the price is still past it */}
            {/* not for a rule watching the other chain (actNow would read this chain's price as that one's) or a
                trailing one (its best price lives in the Watcher): only Renew restarts those */}
            {canAct && st === "failing" && r.action !== ACTION.MOVE && (r.triggerChainId == null || r.triggerChainId === r.chainId) && !r.trail && (
              <DropdownMenuItem onSelect={() => setOpen("retry")}>
                <RefreshCwIcon /> Retry now
              </DropdownMenuItem>
            )}
            {/* a live or paused rule Add rule makes can be changed in place (a new version) */}
            {canEdit && ["watching", "mirroring", "paused", "failing", "unlisted"].includes(st) && [ACTION.RERANGE, ACTION.EXIT, ACTION.COLLECT, ACTION.COMPOUND].includes(r.action as 1) && (
              <DropdownMenuItem onSelect={() => setOpen("edit")}>
                <PencilIcon /> Edit
              </DropdownMenuItem>
            )}
            {/* a live exit without a next step: saved again with one, then the old one deleted (the add-rule dialog). Not
                a paused one (saving again would wake it) nor a trailing one (its step can't be built from a trail) */}
            {canEdit && r.action === ACTION.EXIT && (!r.next || r.next === "0") && !r.trail && ["watching", "mirroring"].includes(st) && (
              <DropdownMenuItem onSelect={() => setOpen("next")}>
                <ListPlusIcon /> Add a next step
              </DropdownMenuItem>
            )}
            {canEdit && [ACTION.RERANGE, ACTION.EXIT, ACTION.COLLECT, ACTION.COMPOUND].includes(r.action as 1) && (
              <DropdownMenuItem onSelect={() => setOpen("duplicate")}>
                <CopyIcon /> Duplicate
              </DropdownMenuItem>
            )}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem onSelect={() => setOpen("delete")} className="text-down">
              <Trash2Icon /> Delete
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

/** A rule that no longer acts says why on its card, with the fix beside it: Renew when it can start again. */
export function StoppedNote({ r, mine, onRenew }: { r: RuleRow; mine: boolean; onRenew?: () => void }) {
  const why = stopWhy(r);
  if (!why) return null;
  const renewable = canRenew(r);
  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md bg-down-soft px-3 py-2 text-sm">
      <span className="text-ink-2">
        {why}
        {!renewable && r.action === ACTION.MOVE && " Set the Move up again to start it."}
        {!renewable && r.action !== ACTION.MOVE && (r.stopReason === 21 || r.stopReason === 22) && " Its position is closed: nothing left to act on."}
      </span>
      {mine && renewable && onRenew && (
        <Button size="sm" variant="outline" onClick={onRenew}>
          <RotateCcwIcon data-icon="inline-start" /> Renew
        </Button>
      )}
    </div>
  );
}

/** The day a renewed rule ends: a test wallet's week; an order (or an exit with a buy-back after it) no later than
 * its token allowance, capped at 30 days; a rule that never ended still never ends; otherwise 30 days. 0 = never. */
async function renewUntil(r: RuleRow, then: RuleRow | undefined, owner: Address, testWallet: boolean): Promise<{ until: number; lapsed: boolean }> {
  const now = Math.floor(Date.now() / 1000);
  const month = now + 30 * 86_400;
  const swap = r.action === ACTION.SWAP ? r : then?.action === ACTION.SWAP ? then : null;
  let cap = testWallet ? now + TRY_RULE_TTL_S : r.expiresAt && Number(r.expiresAt) > 0 ? month : 0;
  if (swap?.tokenIn) {
    const chain = chainById(r.chainId)!;
    const a = await permit2Allowance(chain.id, owner, swap.tokenIn as Address, chain.executor);
    if (a.amount === 0n || a.expiration <= now + 3600) return { until: 0, lapsed: true };
    cap = Math.min(cap || month, a.expiration);
  }
  return { until: cap, lapsed: false };
}

/** A paused rule's card says so, with the fix beside it (graph `rule-paused` → Resume). */
export function PausedNote({ mine, onResume }: { mine: boolean; onResume?: () => void }) {
  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted px-3 py-2 text-sm">
      <span className="text-ink-2">Paused · it won&apos;t act until {mine ? "you resume it" : "its owner resumes it"}</span>
      {mine && onResume && (
        <Button size="sm" variant="outline" onClick={onResume}>
          <PlayIcon data-icon="inline-start" /> Resume
        </Button>
      )}
    </div>
  );
}

export function RuleTxDialog({
  call,
  r,
  then,
  tick,
  name,
  onSwitch,
  onClose,
}: {
  call: Call;
  r: RuleRow;
  /** its chained next step, if any (Renew renews a waiting one with it) */
  then?: RuleRow;
  tick: number;
  name: string;
  onSwitch: (c: Call) => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const router = useRouter();
  const { address, connector } = useAccount();
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const chain = chainById(r.chainId)!;
  const id = BigInt(r.ruleId);
  const busy = phase.at === "signing" || phase.at === "confirming";
  const testWallet = isTestWallet(connector);
  const position = r.tokenId && r.tokenId !== "0" ? `#${r.tokenId}` : null;
  const thenWaiting = then && then.status === STATUS.WAITING ? then : undefined;
  // Collect, Compound and Rebalance stay live after acting (a re-range's carry bumps the version itself)
  const recurringHeld = r.action === ACTION.COLLECT || r.action === ACTION.COMPOUND || r.action === ACTION.REBALANCE;

  // Renew: until when, and whether Tsuneni still has the position's permission (renewRules checks both)
  const renewPlan = useQuery({
    queryKey: ["renew-plan", r.id, address],
    enabled: call === "renew" && !!address,
    queryFn: async () => {
      const { until, lapsed } = await renewUntil(r, then, address!, testWallet);
      let allowed = true;
      if (position && r.action !== ACTION.SWAP) {
        const [all, one] = await Promise.all([
          readContract(wagmiConfig, { address: chain.positionManager, abi: positionManagerAbi, functionName: "isApprovedForAll", args: [address!, chain.executor], chainId: chain.id }),
          readContract(wagmiConfig, { address: chain.positionManager, abi: positionManagerAbi, functionName: "getApproved", args: [BigInt(r.tokenId!)], chainId: chain.id }).catch(() => "0x"),
        ]);
        allowed = all || String(one).toLowerCase() === chain.executor.toLowerCase();
      }
      return { until, lapsed, allowed };
    },
  });

  const toggle = { address: chain.executor, abi: executorAbi, functionName: "setRuleActive", args: [id, call === "resume"], chainId: chain.id } as const;
  const act = { address: chain.executor, abi: executorAbi, functionName: "actNow", args: [id, call !== "retry", tick], chainId: chain.id } as const;
  const remove = { address: chain.executor, abi: executorAbi, functionName: "deleteRules", args: [[id]], chainId: chain.id } as const;
  const renew = { address: chain.executor, abi: executorAbi, functionName: "renewRules", args: [[id], renewPlan.data?.until ?? 0], chainId: chain.id } as const;
  const resend = { address: chain.executor, abi: executorAbi, functionName: "reannounce", args: [[id]], chainId: chain.id } as const;
  const feeCall = call === "act" || call === "retry" ? act : call === "delete" ? remove : call === "renew" ? (renewPlan.data && !renewPlan.data.lapsed ? renew : null) : call === "resend" ? resend : toggle;
  // a renewal needs the position's permission first: its fee is the next step's, estimated once allowed
  const fee = useNetworkFee(phase.at === "idle" && (call !== "renew" || renewPlan.data?.allowed) ? feeCall : null, address);

  const run = async () => {
    // a renewal's first step (its next step's new end date) can land before the second is declined
    let extended = false;
    try {
      await onChain(chain.id);
      setPhase({ at: "signing" });
      if (call === "renew" && renewPlan.data && !renewPlan.data.allowed) {
        // the permission it lost (or never had on this position), then the renewal
        const h = await writeContract(wagmiConfig, { address: chain.positionManager, abi: positionManagerAbi, functionName: "setApprovalForAll", args: [chain.executor, true], chainId: chain.id });
        setPhase({ at: "confirming", hash: h });
        const rc = await waitForTransactionReceipt(wagmiConfig, { hash: h, chainId: chain.id });
        if (rc.status !== "success") throw new Error("The permission didn't go through. Nothing changed.");
        setPhase({ at: "signing" });
      }
      if (call === "renew" && thenWaiting) {
        // its next step waits for it and ends with it: extended first, so the exit can't act (once renewed) while the
        // step it starts has already lapsed
        const extend = { address: chain.executor, abi: executorAbi, functionName: "renewExpiry", args: [[BigInt(thenWaiting.ruleId)], renewPlan.data?.until ?? 0], chainId: chain.id } as const;
        const h0 = await writeContract(wagmiConfig, { ...extend, gas: await executorGas(extend) });
        setPhase({ at: "confirming", hash: h0 });
        const rc0 = await waitForTransactionReceipt(wagmiConfig, { hash: h0, chainId: chain.id });
        if (rc0.status !== "success") throw new Error("Extending its next step reverted. Nothing changed.");
        extended = true;
        setPhase({ at: "signing" });
      }
      const hash =
        call === "act" || call === "retry"
          ? // the Executor catches a failed action, so never less than the gas the Watcher gives it
            await writeContract(wagmiConfig, { ...act, gas: await executorGas(act, (ACTION_GAS[r.action] ?? 1_300_000n) + OWNER_CALL_OVERHEAD) })
          : call === "delete"
            ? await writeContract(wagmiConfig, { ...remove, gas: await executorGas(remove) })
            : call === "renew"
              ? await writeContract(wagmiConfig, { ...renew, gas: await executorGas(renew) })
              : call === "resend"
                ? await writeContract(wagmiConfig, { ...resend, gas: await executorGas(resend) })
                : await writeContract(wagmiConfig, { ...toggle, gas: await executorGas(toggle) });
      setPhase({ at: "confirming", hash });
      const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: chain.id });
      if (receipt.status !== "success") throw new Error("The transaction reverted on-chain. Nothing changed.");
      if (call === "retry" && recurringHeld) {
        const ack = parseEventLogs({ abi: executorAbi, logs: receipt.logs }).find((l) => l.eventName === "Ack");
        if (ack?.eventName === "Ack" && ack.args.status === OUTCOME.DONE) {
          // the Watcher never sees an owner's own act (request 0), so it still holds this rule after its failures: a
          // new version (renewRules, same end date) is what clears that, as a re-range's carry already does
          const restart = { address: chain.executor, abi: executorAbi, functionName: "renewRules", args: [[id], Number(r.expiresAt ?? 0)], chainId: chain.id } as const;
          // it has acted either way: a restart that's declined or fails says so, and leaves Renew as the way back
          try {
            setPhase({ at: "signing" });
            const h2 = await writeContract(wagmiConfig, { ...restart, gas: await executorGas(restart) });
            setPhase({ at: "confirming", hash: h2 });
            const rc2 = await waitForTransactionReceipt(wagmiConfig, { hash: h2, chainId: chain.id });
            if (rc2.status !== "success") throw new Error("the restart reverted on-chain");
            await refreshWhenIndexed(qc, chain.id, rc2.blockNumber, [["position-index"], ["account"], ["position-live"]]);
            setPhase({ at: "done", hash, newId: null, text: "Acted, and the Watcher calls it again from the next swap (its failure count is cleared)." });
          } catch (e2) {
            await refreshWhenIndexed(qc, chain.id, receipt.blockNumber, [["position-index"], ["account"], ["position-live"]]);
            setPhase({ at: "done", hash, newId: null, text: `Acted: its result is in the activity list. Its watch didn't restart (${why(e2)}), so the Watcher still holds it: Renew it from its menu.` });
          }
          return;
        }
      }
      // done when the card can show it (a few seconds), not when the receipt lands
      await refreshWhenIndexed(qc, chain.id, receipt.blockNumber, [["position-index"], ["account"], ["position-live"]]);
      if (call !== "act" && call !== "retry") {
        const until = renewPlan.data?.until ? new Date(renewPlan.data.until * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : null;
        const text =
          call === "pause"
            ? "Paused. It won't act until you resume it."
            : call === "resume"
              ? "Watching again, from the next swap."
              : call === "renew"
                ? `Renewed${until ? ` until ${until}` : ""}. The Watcher picks it up in a few seconds; if the price is already past its trigger, it acts at once.`
                : call === "resend"
                  ? "Sent again. The Watcher picks it up from this event within a few seconds."
                  : "Deleted. It won't act again; the position stays in your wallet.";
        setPhase({ at: "done", hash, newId: null, text });
        return;
      }
      // Act now always lands: the Executor's ack says whether the action ran, was skipped, or failed, and why
      const logs = parseEventLogs({ abi: executorAbi, logs: receipt.logs });
      const ack = logs.find((l) => l.eventName === "Ack");
      const moved = logs.find((l) => l.eventName === "Lineage");
      if (ack?.eventName === "Ack" && ack.args.status !== OUTCOME.DONE) {
        setPhase({ at: "error", hash, text: `It didn't act: ${reasonText[ack.args.reason] ?? `reason ${ack.args.reason}`}.` });
        return;
      }
      const newId = moved?.eventName === "Lineage" ? moved.args.newTokenId : null;
      setPhase({ at: "done", hash, newId, text: newId != null ? `Acted: re-ranged into #${newId}, with its rules.` : "Acted. Its result is in the activity list." });
    } catch (e) {
      setPhase({ at: "error", text: extended ? `Its next step now ends with the new date, but the renewal itself didn't go through (${why(e)}).` : words(e) });
    }
  };

  const titles: Record<Call, string> = { pause: `Pause ${name}?`, resume: `Resume ${name}?`, act: `${name}: act now?`, retry: `${name}: retry now?`, delete: `Delete ${name}?`, renew: `Renew ${name}?`, resend: `Resend ${name} to the Watcher?`, edit: `Edit ${name}`, duplicate: `Duplicate ${name}`, next: `Add a next step to ${name}` };
  const doneTitles: Record<Call, string> = { pause: `${name} paused`, resume: `${name} resumed`, act: `${name} acted`, retry: `${name} acted`, delete: `${name} deleted`, renew: `${name} renewed`, resend: `${name} sent again`, edit: `${name} saved`, duplicate: `${name} saved`, next: `${name} saved with its next step` };
  const title = titles[call];
  const doneTitle = doneTitles[call];
  const what =
    call === "pause"
      ? "It stops watching until you resume it. The position, its other rules and your gas budget stay as they are."
      : call === "resume"
        ? "It watches again from the next swap. If the price is already past its trigger, it acts at once."
        : call === "act"
          ? `${actNowText[r.action] ?? "Runs its action now."} It doesn't wait for the trigger.`
          : call === "retry"
            ? `Checks its trigger now, yourself, and acts only if the price is still past it (no Reactive call, no gas budget). If it isn't, nothing changes and it says why.${recurringHeld ? " If it acts, a second signature restarts its watch." : ""}`
          : call === "renew"
            ? `${stopWhy(r) ?? ""} Renewing starts it again as it was set, with its failure count cleared${thenWaiting ? ", and its next step ends with it" : ""}.`
            : call === "resend"
              ? "Saved, but the Watcher hasn't copied it yet. This sends the rule's event again so it can; it changes nothing else."
              : `It stops watching for good.${r.next ? " Its next step, if still waiting, is deleted with it." : ""}${position ? " The position stays in your wallet." : ""}`;
  const labels: Record<Call, string> = { pause: "Pause", resume: "Resume", act: "Act now", retry: "Retry now", delete: "Delete", renew: renewPlan.data && !renewPlan.data.allowed ? "Allow and renew" : "Renew", resend: "Resend", edit: "Save", duplicate: "Save", next: "Save" };
  const label = labels[call];
  const signing = testWallet ? "Signing with your test wallet…" : "Confirm in your wallet";
  const blocked = call === "renew" && (!renewPlan.data || renewPlan.data.lapsed);

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle>{phase.at === "done" ? doneTitle : title}</DialogTitle>
          <DialogDescription>{phase.at === "done" ? `${chain.name}${position ? ` · ${position}` : ""}` : what}</DialogDescription>
        </DialogHeader>

        {phase.at === "done" ? (
          <div className="flex flex-col gap-2 rounded-md bg-up-soft p-4 text-sm">
            <p className="font-medium text-up">{phase.text}</p>
            <a href={explorerTx(chain.id, phase.hash)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-signal-ink hover:underline">
              <span className="font-mono">{shortHash(phase.hash)}</span> on {chain.name}&apos;s explorer
            </a>
          </div>
        ) : (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            {position && (
              <>
                <dt className="text-ink-3">Position</dt>
                <dd className="num">
                  {position} · {chain.name}
                </dd>
              </>
            )}
            {call === "renew" && renewPlan.data && !renewPlan.data.lapsed && (
              <>
                <dt className="text-ink-3">Ends</dt>
                <dd className="num">
                  {renewPlan.data.until ? new Date(renewPlan.data.until * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "Never"}
                  {r.action === ACTION.SWAP || thenWaiting ? <span className="text-ink-3"> · with its token allowance</span> : testWallet ? <span className="text-ink-3"> · renewed on each visit</span> : null}
                </dd>
                {!renewPlan.data.allowed && (
                  <>
                    <dt className="text-ink-3">First</dt>
                    <dd>Allow Tsuneni on your positions again (one approval)</dd>
                  </>
                )}
              </>
            )}
            <dt className="text-ink-3">Network fee</dt>
            <dd className="num">
              {call === "renew" && renewPlan.data && !renewPlan.data.allowed
                ? "two small transactions, from your wallet"
                : fee.data != null
                  ? <>≈ {units(fee.data, 18, 2)} <Unit symbol="ETH" size={13} />, from your wallet</>
                  : fee.isError
                    ? "can't estimate right now"
                    : "…"}
            </dd>
          </dl>
        )}
        {call === "renew" && renewPlan.data?.lapsed && (
          <Alert>
            <AlertDescription>Its token allowance has ended, so it couldn&apos;t fill. Delete it and place the order again.</AlertDescription>
          </Alert>
        )}
        {call === "renew" && renewPlan.isError && (
          <Alert variant="destructive">
            <AlertDescription>Can&apos;t read its permission and allowance right now. Try again in a moment.</AlertDescription>
          </Alert>
        )}

        {phase.at === "confirming" && (
          <p className="flex items-center gap-2 text-xs text-ink-2">
            <Loader2Icon className="size-3.5 animate-spin" /> Confirming on {chain.name} ·
            <a href={explorerTx(chain.id, phase.hash)} target="_blank" rel="noreferrer" className="font-mono text-signal-ink">
              {shortHash(phase.hash)}
            </a>
          </p>
        )}
        {phase.at === "error" && (
          <Alert variant="destructive">
            <AlertDescription>
              {phase.text}
              {phase.hash && (
                <a href={explorerTx(chain.id, phase.hash)} target="_blank" rel="noreferrer" className="ml-1 font-mono text-signal-ink hover:underline">
                  {shortHash(phase.hash)}
                </a>
              )}
            </AlertDescription>
          </Alert>
        )}

        <DialogFooter>
          {phase.at === "done" ? (
            phase.newId != null ? (
              <Button asChild>
                <Link
                  href={`/positions/v4/${chain.key}/${phase.newId}`}
                  onClick={(e) => {
                    e.preventDefault();
                    router.push(`/positions/v4/${chain.key}/${phase.newId}`);
                    onClose();
                  }}
                >
                  Open #{phase.newId.toString()} <ArrowRightIcon data-icon="inline-end" />
                </Link>
              </Button>
            ) : (
              <Button onClick={onClose}>Done</Button>
            )
          ) : (
            <>
              {call === "delete" && phase.at === "idle" && (stateOf(r) === "watching" || stateOf(r) === "mirroring") && (
                <Button variant="outline" onClick={() => onSwitch("pause")}>
                  <PauseIcon data-icon="inline-start" /> Pause instead
                </Button>
              )}
              <Button onClick={run} disabled={busy || blocked} variant={call === "delete" ? "destructive" : "default"}>
                {busy && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
                {phase.at === "signing" ? signing : phase.at === "confirming" ? "Confirming…" : phase.at === "error" && !phase.hash ? "Try again" : label}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
