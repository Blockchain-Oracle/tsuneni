"use client";
// Wrap ETH into WETH, or unwrap it back (state `token-native-eth`: orders and pools trade WETH). One transaction on
// the chain's WETH contract, with the same read-back → sign → confirm → done steps as every other action.

import { useQueryClient } from "@tanstack/react-query";
import { Loader2Icon } from "lucide-react";
import { useState } from "react";
import { type Hex, erc20Abi, formatEther, parseEther } from "viem";
import { useAccount, useBalance, useReadContract } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { ChainLogo, Unit } from "@/components/marks/token-pair";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useNetworkFee } from "@/features/data/use-network-fee";
import { isTestWallet } from "@/features/try/way-in";
import { shortHash, units } from "@/lib/format";
import { onChain, wagmiConfig } from "@/lib/wagmi";
import { type ChainConfig, explorerTx } from "@/modes/testnet";
import { GAS_RESERVE, weth, wethAbi } from "./tokens";

type Phase = { at: "idle" } | { at: "signing" } | { at: "confirming"; hash: Hex } | { at: "done"; hash: Hex; wei: bigint } | { at: "error"; text: string };

function words(e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  return /reject|denied|declined/i.test(m) ? "You declined in your wallet. Nothing changed." : m.split("\n")[0]!.slice(0, 200);
}

export function WrapDialog({ chain, direction, onClose }: { chain: ChainConfig; direction: "wrap" | "unwrap"; onClose: () => void }) {
  const qc = useQueryClient();
  const { address, connector } = useAccount();
  const w = weth(chain);
  const eth = useBalance({ address, chainId: chain.id, query: { enabled: !!address } });
  const wethBal = useReadContract({ address: w.address, abi: erc20Abi, functionName: "balanceOf", args: address ? [address] : undefined, chainId: chain.id, query: { enabled: !!address } });
  const [value, setValue] = useState("");
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const have = direction === "wrap" ? eth.data?.value : wethBal.data;
  // wrapping "Max" leaves gas for the wallet's own transactions (`wallet-gas-low`)
  const max = have == null ? null : direction === "wrap" ? (have > GAS_RESERVE ? have - GAS_RESERVE : 0n) : have;
  let wei: bigint | null = null;
  try {
    wei = value.trim() ? parseEther(value.trim().replace(/,/g, "") as `${number}`) : null;
  } catch {
    wei = null;
  }
  const problem =
    value.trim() && wei == null ? "Enter an amount" : wei != null && wei <= 0n ? "More than zero" : wei != null && max != null && wei > max ? (direction === "wrap" ? "More than you can wrap and keep gas" : "More WETH than you hold") : null;
  const call =
    direction === "wrap"
      ? ({ address: w.address, abi: wethAbi, functionName: "deposit", args: [], value: wei ?? 0n, chainId: chain.id } as const)
      : ({ address: w.address, abi: wethAbi, functionName: "withdraw", args: [wei ?? 0n], chainId: chain.id } as const);
  const fee = useNetworkFee(phase.at === "idle" && wei && !problem ? call : null, address);
  const busy = phase.at === "signing" || phase.at === "confirming";
  const from = direction === "wrap" ? "ETH" : "WETH";
  const to = direction === "wrap" ? "WETH" : "ETH";

  const run = async () => {
    if (!wei) return;
    try {
      await onChain(chain.id);
      setPhase({ at: "signing" });
      const hash =
        direction === "wrap"
          ? await writeContract(wagmiConfig, { address: w.address, abi: wethAbi, functionName: "deposit", value: wei, chainId: chain.id })
          : await writeContract(wagmiConfig, { address: w.address, abi: wethAbi, functionName: "withdraw", args: [wei], chainId: chain.id });
      setPhase({ at: "confirming", hash });
      const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: chain.id });
      if (receipt.status !== "success") throw new Error("The transaction reverted on-chain. Nothing changed.");
      void qc.invalidateQueries({ queryKey: ["wallet"] });
      void eth.refetch();
      void wethBal.refetch();
      setPhase({ at: "done", hash, wei });
    } catch (e) {
      setPhase({ at: "error", text: words(e) });
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle>{phase.at === "done" ? (direction === "wrap" ? "Wrapped" : "Unwrapped") : direction === "wrap" ? "Wrap ETH into WETH" : "Unwrap WETH into ETH"}</DialogTitle>
          <DialogDescription className="flex items-center gap-1.5">
            <ChainLogo chain={chain} size={12} /> {chain.name} · one for one, through the WETH contract
          </DialogDescription>
        </DialogHeader>
        {phase.at === "done" ? (
          <div className="flex flex-col gap-2 rounded-md bg-up-soft p-4 text-sm">
            <p className="font-medium text-up">
              {units(phase.wei, 18, 6)} {from} is now {units(phase.wei, 18, 6)} {to} in your wallet.
            </p>
            <a href={explorerTx(chain.id, phase.hash)} target="_blank" rel="noreferrer" className="text-xs text-signal-ink hover:underline">
              <span className="font-mono">{shortHash(phase.hash)}</span> on {chain.name}&apos;s explorer
            </a>
          </div>
        ) : (
          <>
            <Field data-invalid={!!problem || undefined}>
              <FieldLabel htmlFor="wrap-amount">{from} to {direction}</FieldLabel>
              <div className="flex gap-2">
                <Input id="wrap-amount" inputMode="decimal" placeholder="0.0" value={value} onChange={(e) => setValue(e.target.value)} className="num" aria-invalid={!!problem || undefined} disabled={busy} />
                <Button variant="outline" onClick={() => max != null && setValue(formatEther(max))} disabled={max == null || max === 0n || busy}>
                  Max
                </Button>
              </div>
              {problem ? (
                <FieldError>{problem}</FieldError>
              ) : (
                <FieldDescription className="num">
                  You have {have != null ? units(have, 18, 6) : "…"} {from}
                  {direction === "wrap" ? " · Max keeps 0.0003 ETH for gas" : ""}
                </FieldDescription>
              )}
            </Field>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-ink-3">You get</dt>
              <dd className="num">{wei && !problem ? `${units(wei, 18, 6)} ${to}` : "—"}</dd>
              <dt className="text-ink-3">Network fee</dt>
              <dd className="num">{fee.data != null ? <>≈ {units(fee.data, 18, 2)} <Unit symbol="ETH" /></> : wei && !problem ? (fee.isError ? "can't estimate right now" : "…") : "—"}</dd>
            </dl>
          </>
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
            <Button onClick={run} disabled={busy || !wei || !!problem}>
              {busy && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
              {phase.at === "signing" ? (isTestWallet(connector) ? "Signing with your test wallet…" : "Confirm in your wallet") : phase.at === "confirming" ? "Confirming…" : phase.at === "error" ? "Try again" : direction === "wrap" ? "Wrap" : "Unwrap"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
