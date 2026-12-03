"use client";
// Collect all (surfaces/web.md Home: "uncollected fees with Collect all (one step per chain)"): every position with
// fees on a chain is settled and paid out in one PositionManager call (a DECREASE of 0 and a TAKE_PAIR per position),
// signed by the owner; one transaction per chain. The positions and their rules stay as they are.

import { useQueryClient } from "@tanstack/react-query";
import { CheckIcon, Loader2Icon } from "lucide-react";
import { useState } from "react";
import { type Hex, encodeAbiParameters, parseAbi } from "viem";
import { useAccount } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { ChainLogo } from "@/components/marks/token-pair";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { isTestWallet } from "@/features/try/way-in";
import type { LivePosition } from "@/lib/chain";
import { shortHash, units } from "@/lib/format";
import { onChain, wagmiConfig } from "@/lib/wagmi";
import { type ChainConfig, chainList, explorerTx, tokenOn } from "@/modes/testnet";

const posmAbi = parseAbi(["function modifyLiquidities(bytes unlockData, uint256 deadline) payable"]);
const DECREASE_LIQUIDITY = 0x01;
const TAKE_PAIR = 0x11;

/** One unlock that settles and takes every position's fees to `to`. */
function collectAllData(lives: LivePosition[], to: Hex) {
  const pair = `${DECREASE_LIQUIDITY.toString(16).padStart(2, "0")}${TAKE_PAIR.toString(16).padStart(2, "0")}`;
  const actions = `0x${pair.repeat(lives.length)}` as Hex;
  const params = lives.flatMap((l) => [
    encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }], [l.tokenId, 0n, 0n, 0n, "0x"]),
    encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "address" }], [l.poolKey.currency0, l.poolKey.currency1, to]),
  ]);
  return encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [actions, params]);
}

type Step = { chain: ChainConfig; lives: LivePosition[]; state: "todo" | "active" | "done" | "failed"; hash?: Hex };

/** What a chain's positions have earned, token by token. */
function feesOn(lives: LivePosition[]) {
  const by = new Map<string, bigint>();
  for (const l of lives) {
    by.set(l.poolKey.currency0, (by.get(l.poolKey.currency0) ?? 0n) + l.fees0);
    by.set(l.poolKey.currency1, (by.get(l.poolKey.currency1) ?? 0n) + l.fees1);
  }
  return [...by.entries()].filter(([, v]) => v > 0n);
}

export function CollectAllDialog({ positions, onClose }: { positions: LivePosition[]; onClose: () => void }) {
  const qc = useQueryClient();
  const { address, connector } = useAccount();
  const [steps, setSteps] = useState<Step[]>(() =>
    chainList
      .map((c) => ({ chain: c, lives: positions.filter((l) => l.chain.id === c.id && (l.fees0 > 0n || l.fees1 > 0n)), state: "todo" as const }))
      .filter((s) => s.lives.length > 0),
  );
  const [error, setError] = useState<string | null>(null);
  const running = steps.some((s) => s.state === "active");
  const finished = steps.length > 0 && steps.every((s) => s.state === "done");

  const run = async () => {
    if (!address) return;
    setError(null);
    for (const step of steps) {
      if (step.state === "done") continue;
      const mark = (state: Step["state"], hash?: Hex) => setSteps((all) => all.map((s) => (s.chain.id === step.chain.id ? { ...s, state, hash: hash ?? s.hash } : s)));
      mark("active");
      try {
        await onChain(step.chain.id);
        const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);
        const hash = await writeContract(wagmiConfig, { address: step.chain.positionManager, abi: posmAbi, functionName: "modifyLiquidities", args: [collectAllData(step.lives, address), deadline], chainId: step.chain.id });
        const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: step.chain.id });
        if (receipt.status !== "success") throw new Error("The transaction reverted on-chain.");
        mark("done", hash);
        void qc.invalidateQueries({ queryKey: ["position-live"] });
        void qc.invalidateQueries({ queryKey: ["wallet"] });
      } catch (e) {
        mark("failed");
        const m = e instanceof Error ? e.message : String(e);
        setError(/reject|denied|declined/i.test(m) ? "You declined in your wallet. Nothing changed on that chain." : m.split("\n")[0]!.slice(0, 200));
        return;
      }
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !running && onClose()}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle>{finished ? "Fees collected" : "Collect all fees"}</DialogTitle>
          <DialogDescription>
            {finished
              ? "In your wallet now. The positions and their rules stay as they were."
              : "Every position's fees to your wallet, one transaction per chain. The positions and their rules stay as they are."}
          </DialogDescription>
        </DialogHeader>
        {steps.length === 0 ? (
          <p className="text-sm text-ink-2">No fees to collect right now.</p>
        ) : (
          <ol className="flex flex-col gap-3 text-sm">
            {steps.map((s, i) => (
              <li key={s.chain.id} className="flex items-start gap-3">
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
                    <ChainLogo chain={s.chain} size={12} /> {s.chain.name} · {s.lives.length} position{s.lives.length === 1 ? "" : "s"}
                  </span>
                  <span className="text-xs text-ink-2 num">
                    {feesOn(s.lives)
                      .map(([token, amount]) => {
                        const t = tokenOn(s.chain, token);
                        return `${units(amount, t?.decimals ?? 18, 4)} ${t?.symbol ?? "?"}`;
                      })
                      .join(" + ")}
                  </span>
                  {s.hash && (
                    <a href={explorerTx(s.chain.id, s.hash)} target="_blank" rel="noreferrer" className="text-xs text-signal hover:underline">
                      <span className="font-mono">{shortHash(s.hash)}</span> on {s.chain.name}&apos;s explorer
                    </a>
                  )}
                </span>
              </li>
            ))}
          </ol>
        )}
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          {finished || steps.length === 0 ? (
            <Button onClick={onClose}>Done</Button>
          ) : (
            <Button onClick={run} disabled={running}>
              {running && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
              {running ? (isTestWallet(connector) ? "Signing with your test wallet…" : "Confirm each in your wallet") : error ? "Try again" : `Collect · ${steps.length} transaction${steps.length === 1 ? "" : "s"}`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
