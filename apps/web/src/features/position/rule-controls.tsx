"use client";
// The rule card's owner controls (flows/rule.md "active": Pause · Delete · Act now): one transaction each on the
// Executor, its progress and result in a toast. Delete asks first; it can't be undone (Pause can).

import { useQueryClient } from "@tanstack/react-query";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { MoreHorizontalIcon, PauseIcon, PlayIcon, Trash2Icon, ZapIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { parseEventLogs } from "viem";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { refreshWhenIndexed } from "@/features/data/when-indexed";
import type { RuleRow } from "@/lib/indexer";
import { ACTION_GAS, OUTCOME, OWNER_CALL_OVERHEAD, reasonText, stateOf } from "@/lib/rules";
import { executorGas, onChain, wagmiConfig } from "@/lib/wagmi";
import { chainById } from "@/modes/testnet";

type Call = "pause" | "resume" | "act" | "delete";

function words(e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  return /reject|denied|declined/i.test(m) ? "You declined in your wallet. Nothing changed." : m.split("\n")[0]!.slice(0, 200);
}

export function RuleControls({ r, tick, name }: { r: RuleRow; tick: number; name: string }) {
  const qc = useQueryClient();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const chain = chainById(r.chainId)!;
  const st = stateOf(r);
  const id = BigInt(r.ruleId);

  const send = (call: Call) => {
    const job = (async () => {
      await onChain(chain.id);
      const hash =
        call === "pause" || call === "resume"
          ? await writeContract(wagmiConfig, { address: chain.executor, abi: executorAbi, functionName: "setRuleActive", args: [id, call === "resume"], chainId: chain.id })
          : call === "act"
            ? await (async () => {
                const act = { address: chain.executor, abi: executorAbi, functionName: "actNow", args: [id, true, tick], chainId: chain.id } as const;
                // the Executor catches a failed action, so never less than the gas the Watcher gives it
                return writeContract(wagmiConfig, { ...act, gas: await executorGas(act, (ACTION_GAS[r.action] ?? 1_300_000n) + OWNER_CALL_OVERHEAD) });
              })()
            : await writeContract(wagmiConfig, { address: chain.executor, abi: executorAbi, functionName: "deleteRules", args: [[id]], chainId: chain.id });
      const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: chain.id });
      if (receipt.status !== "success") throw new Error("The transaction reverted on-chain. Nothing changed.");
      // the toast turns to done when the card can show it (a few seconds), not when the receipt lands
      await refreshWhenIndexed(qc, chain.id, receipt.blockNumber, [["position-index"], ["account"], ["position-live"]]);
      if (call !== "act") return null;
      // Act now always lands: the Executor's ack says whether the action ran, was skipped, or failed, and why
      const logs = parseEventLogs({ abi: executorAbi, logs: receipt.logs });
      const ack = logs.find((l) => l.eventName === "Ack");
      const moved = logs.find((l) => l.eventName === "Lineage");
      if (ack?.eventName === "Ack" && ack.args.status !== OUTCOME.DONE) {
        throw new Error(`${name} didn't act: ${reasonText[ack.args.reason] ?? `reason ${ack.args.reason}`}`);
      }
      return moved?.eventName === "Lineage" ? `${name} acted · re-ranged into #${moved.args.newTokenId}` : `${name} acted`;
    })();
    toast.promise(job, {
      loading: call === "pause" ? `Pausing ${name}…` : call === "resume" ? `Resuming ${name}…` : call === "act" ? `${name}: acting now…` : `Deleting ${name}…`,
      success: (done) => (call === "pause" ? `${name} paused · it won't act until you resume it` : call === "resume" ? `${name} watching again` : call === "act" ? done! : `${name} deleted`),
      error: (e) => words(e),
    });
  };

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
              <DropdownMenuItem onSelect={() => send("resume")}>
                <PlayIcon /> Resume
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onSelect={() => send("pause")} disabled={st !== "watching" && st !== "mirroring" && st !== "waiting"}>
                <PauseIcon /> Pause
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => send("act")} disabled={st !== "watching"}>
              <ZapIcon /> Act now
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem onSelect={() => setConfirmDelete(true)} className="text-down">
              <Trash2Icon /> Delete
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {confirmDelete && (
        <Dialog open onOpenChange={(o) => !o && setConfirmDelete(false)}>
          <DialogContent className="sm:max-w-[400px]">
            <DialogHeader>
              <DialogTitle>Delete {name}?</DialogTitle>
              <DialogDescription>It stops watching for good. The position stays in your wallet; Pause instead if you may want it back.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setConfirmDelete(false)}>
                Keep it
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  setConfirmDelete(false);
                  send("delete");
                }}
              >
                Delete
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
