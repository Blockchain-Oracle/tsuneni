"use client";
// The rule card's owner controls (flows/rule.md "active": Pause · Resume · Act now · Delete). Each is one transaction
// on the Executor and goes through the same steps as every other action (flows/transaction.md): a read-back of what
// it will do and what it costs, signing, confirming, and a done state that says what's in place, with its hash.

import { useQueryClient } from "@tanstack/react-query";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { ArrowRightIcon, Loader2Icon, MoreHorizontalIcon, PauseIcon, PlayIcon, Trash2Icon, ZapIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { type Hex, parseEventLogs } from "viem";
import { useAccount } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useNetworkFee } from "@/features/data/use-network-fee";
import { refreshWhenIndexed } from "@/features/data/when-indexed";
import { isTestWallet } from "@/features/try/way-in";
import { shortHash, units } from "@/lib/format";
import type { RuleRow } from "@/lib/indexer";
import { ACTION, ACTION_GAS, OUTCOME, OWNER_CALL_OVERHEAD, reasonText, stateOf } from "@/lib/rules";
import { executorGas, onChain, wagmiConfig } from "@/lib/wagmi";
import { chainById, explorerTx } from "@/modes/testnet";

export type RuleCall = "pause" | "resume" | "act" | "delete";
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

/** The card's menu. The dialog it opens lives with the page (it must outlive the card: a deleted rule leaves the list). */
export function RuleControls({ r, name, onPick, canAct = true }: { r: RuleRow; name: string; onPick: (c: Call) => void; canAct?: boolean }) {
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
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuGroup>
            {st === "paused" ? (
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

export function RuleTxDialog({ call, r, tick, name, onSwitch, onClose }: { call: Call; r: RuleRow; tick: number; name: string; onSwitch: (c: Call) => void; onClose: () => void }) {
  const qc = useQueryClient();
  const router = useRouter();
  const { address, connector } = useAccount();
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const chain = chainById(r.chainId)!;
  const id = BigInt(r.ruleId);
  const busy = phase.at === "signing" || phase.at === "confirming";

  const toggle = { address: chain.executor, abi: executorAbi, functionName: "setRuleActive", args: [id, call === "resume"], chainId: chain.id } as const;
  const act = { address: chain.executor, abi: executorAbi, functionName: "actNow", args: [id, true, tick], chainId: chain.id } as const;
  const remove = { address: chain.executor, abi: executorAbi, functionName: "deleteRules", args: [[id]], chainId: chain.id } as const;
  const fee = useNetworkFee(phase.at === "idle" ? (call === "act" ? act : call === "delete" ? remove : toggle) : null, address);

  const run = async () => {
    try {
      await onChain(chain.id);
      setPhase({ at: "signing" });
      const hash =
        call === "act"
          ? // the Executor catches a failed action, so never less than the gas the Watcher gives it
            await writeContract(wagmiConfig, { ...act, gas: await executorGas(act, (ACTION_GAS[r.action] ?? 1_300_000n) + OWNER_CALL_OVERHEAD) })
          : call === "delete"
            ? await writeContract(wagmiConfig, remove)
            : await writeContract(wagmiConfig, toggle);
      setPhase({ at: "confirming", hash });
      const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: chain.id });
      if (receipt.status !== "success") throw new Error("The transaction reverted on-chain. Nothing changed.");
      // done when the card can show it (a few seconds), not when the receipt lands
      await refreshWhenIndexed(qc, chain.id, receipt.blockNumber, [["position-index"], ["account"], ["position-live"]]);
      if (call !== "act") {
        const text = call === "pause" ? "Paused. It won't act until you resume it." : call === "resume" ? "Watching again, from the next swap." : "Deleted. It won't act again; the position stays in your wallet.";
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
      setPhase({ at: "error", text: words(e) });
    }
  };

  const title = call === "pause" ? `Pause ${name}?` : call === "resume" ? `Resume ${name}?` : call === "act" ? `${name}: act now?` : `Delete ${name}?`;
  const doneTitle = call === "pause" ? `${name} paused` : call === "resume" ? `${name} resumed` : call === "act" ? `${name} acted` : `${name} deleted`;
  const what =
    call === "pause"
      ? "It stops watching until you resume it. The position, its other rules and your gas budget stay as they are."
      : call === "resume"
        ? "It watches again from the next swap. If the price is already past its trigger, it acts at once."
        : call === "act"
          ? `${actNowText[r.action] ?? "Runs its action now."} It doesn't wait for the trigger.`
          : `It stops watching for good.${r.next ? " Its next step, if still waiting, is deleted with it." : ""}${r.tokenId && r.tokenId !== "0" ? " The position stays in your wallet." : ""}`;
  const label = call === "pause" ? "Pause" : call === "resume" ? "Resume" : call === "act" ? "Act now" : "Delete";
  const signing = isTestWallet(connector) ? "Signing with your test wallet…" : "Confirm in your wallet";
  const position = r.tokenId && r.tokenId !== "0" ? `#${r.tokenId}` : null;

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
            <a href={explorerTx(chain.id, phase.hash)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-signal hover:underline">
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
            <dt className="text-ink-3">Network fee</dt>
            <dd className="num">{fee.data != null ? `≈ ${units(fee.data, 18, 2)} ETH, from your wallet` : fee.isError ? "can't estimate right now" : "…"}</dd>
          </dl>
        )}

        {phase.at === "confirming" && (
          <p className="flex items-center gap-2 text-xs text-ink-2">
            <Loader2Icon className="size-3.5 animate-spin" /> Confirming on {chain.name} ·
            <a href={explorerTx(chain.id, phase.hash)} target="_blank" rel="noreferrer" className="font-mono text-signal">
              {shortHash(phase.hash)}
            </a>
          </p>
        )}
        {phase.at === "error" && (
          <Alert variant="destructive">
            <AlertDescription>
              {phase.text}
              {phase.hash && (
                <a href={explorerTx(chain.id, phase.hash)} target="_blank" rel="noreferrer" className="ml-1 font-mono text-signal hover:underline">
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
                  href={`/position/${chain.key}/${phase.newId}`}
                  onClick={(e) => {
                    e.preventDefault();
                    router.push(`/position/${chain.key}/${phase.newId}`);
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
              <Button onClick={run} disabled={busy} variant={call === "delete" ? "destructive" : "default"}>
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
