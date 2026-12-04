"use client";

import { useQueryClient } from "@tanstack/react-query";
import { copyExecutorAbi } from "@tsuneni/shared/abis/copyExecutor";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { ExternalLinkIcon, Loader2Icon } from "lucide-react";
import { useEffect, useState } from "react";
import { type Address, formatEther, parseEther } from "viem";
import { useAccount, useBalance, useSwitchChain, useWaitForTransactionReceipt, useWriteContract } from "wagmi";
import { AmountText, ChainLogo, Unit } from "@/components/marks/token-pair";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { amount as fmt, shortHash } from "@/lib/format";
import { executorGas } from "@/lib/wagmi";
import { type ChainConfig, explorerTx } from "@/modes/testnet";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: "top-up" | "withdraw";
  chain: ChainConfig;
  executor: Address;
  balance: bigint; // the budget now
  perAction: bigint | null; // measured median charge on this chain, if known
  /** settle a debt: the top-up repays what's owed first, so it opens prefilled with that amount */
  owed?: bigint;
  /** the chain's CopyExecutor: a follow's copy budget, charged per copy (its own contract, generation 5) */
  copy?: boolean;
};

/** Leave this much ETH in the wallet for its own transactions (wallet-gas-low). */
const GAS_RESERVE = parseEther("0.0003");

export function BudgetDialog({ open, onOpenChange, kind, chain, executor, balance, perAction, owed, copy }: Props) {
  const { address, chainId } = useAccount();
  const wallet = useBalance({ address, chainId: chain.id, query: { enabled: open && !!address } });
  const { switchChain, isPending: switching } = useSwitchChain();
  const write = useWriteContract();
  const receipt = useWaitForTransactionReceipt({ hash: write.data, chainId: chain.id });
  const qc = useQueryClient();
  const [value, setValue] = useState(owed ? formatEther(owed) : "");

  useEffect(() => {
    if (receipt.isSuccess) {
      qc.invalidateQueries({ queryKey: ["budgets"] });
      qc.invalidateQueries({ queryKey: ["copy-access"] });
    }
  }, [receipt.isSuccess, qc]);

  const spendable = wallet.data ? (wallet.data.value > GAS_RESERVE ? wallet.data.value - GAS_RESERVE : 0n) : 0n;
  const max = kind === "withdraw" ? balance : spendable;
  let wei: bigint | null = null;
  try {
    wei = value ? parseEther(value as `${number}`) : null;
  } catch {
    wei = null;
  }
  const tooMuch = wei != null && wei > max;
  const wrongChain = chainId !== chain.id;
  const busy = write.isPending || (receipt.isLoading && !!write.data);

  const presets =
    kind === "withdraw"
      ? [25n, 50n, 75n, 100n].map((p) => ({ label: p === 100n ? "Max" : `${p}%`, wei: (balance * p) / 100n }))
      : perAction
        ? [10n, 50n, 100n].map((n) => ({ label: `≈ ${n} actions`, wei: perAction * n }))
        : [parseEther("0.0005"), parseEther("0.001"), parseEther("0.002")].map((w) => ({ label: `${formatEther(w)} ETH`, wei: w }));

  const [guard, setGuard] = useState<string | null>(null);
  const submit = async () => {
    if (!wei || !address) return;
    setGuard(null);
    try {
      // every Executor write through the gas helper (it also refuses an Executor that isn't deployed)
      if (copy && kind === "top-up") {
        const call = { address: executor, abi: copyExecutorAbi, functionName: "topUp", value: wei, chainId: chain.id } as const;
        write.writeContract({ ...call, gas: await executorGas(call) });
      } else if (copy) {
        const call = { address: executor, abi: copyExecutorAbi, functionName: "withdrawBudget", args: [wei], chainId: chain.id } as const;
        write.writeContract({ ...call, gas: await executorGas(call) });
      } else if (kind === "top-up") {
        const call = { address: executor, abi: executorAbi, functionName: "topUp", value: wei, chainId: chain.id } as const;
        write.writeContract({ ...call, gas: await executorGas(call) });
      } else {
        const call = { address: executor, abi: executorAbi, functionName: "withdraw", args: [wei, address], chainId: chain.id } as const;
        write.writeContract({ ...call, gas: await executorGas(call) });
      }
    } catch (e) {
      setGuard(e instanceof Error ? e.message.split("\n")[0]! : String(e));
    }
  };

  // done only when the Executor itself recorded it (its BudgetChanged), never on a bare receipt
  const done = receipt.data?.status === "success" && receipt.data.logs.some((l) => l.address.toLowerCase() === executor.toLowerCase());
  const rejected = write.error && /reject|denied/i.test(write.error.message);
  const failed = (write.error && !rejected) || receipt.isError || receipt.data?.status === "reverted" || (receipt.data?.status === "success" && !done) || !!guard;

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ChainLogo chain={chain} size={16} />
            {owed ? "Settle what you owe" : kind === "top-up" ? (copy ? "Top up your copy budget" : "Top up your gas budget") : copy ? "Withdraw from your copy budget" : "Withdraw from your gas budget"}
          </DialogTitle>
          <DialogDescription>
            {owed
              ? `A skip on ${chain.name} was paid from the house float. A top-up repays it first; the rest goes to your budget.`
              : kind === "top-up"
              ? copy
                ? `Pays for each copy of a wallet you follow on ${chain.name}, at cost. Skips are charged too.`
                : `Pays for your rules' actions on ${chain.name}. Skips are charged too.`
              : copy
                ? `Sent back to your wallet on ${chain.name}. Copies there wait while it's empty.`
                : `Sent back to your wallet on ${chain.name}. Rules on this chain stop when it's empty.`}
          </DialogDescription>
        </DialogHeader>

        {done ? (
          <div className="rounded-md bg-up-soft p-4 text-sm">
            <p className="font-medium text-up">{owed ? "Settled" : kind === "top-up" ? "Budget topped up" : "Withdrawn to your wallet"}</p>
            <a href={explorerTx(chain.id, write.data!)} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 font-mono text-xs text-signal-ink underline-offset-2 hover:underline">
              {shortHash(write.data!)} <ExternalLinkIcon className="size-3" />
            </a>
          </div>
        ) : (
          <Field data-invalid={tooMuch || undefined}>
            <FieldLabel htmlFor="budget-amount">Amount (ETH)</FieldLabel>
            <Input
              id="budget-amount"
              inputMode="decimal"
              placeholder="0.000"
              value={value}
              onChange={(e) => setValue(e.target.value.replace(",", "."))}
              aria-invalid={tooMuch || undefined}
              className="num h-11 text-lg"
              disabled={busy}
            />
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              className="mt-2 w-full"
              value=""
              onValueChange={(v) => {
                const p = presets.find((x) => x.label === v);
                if (p) setValue(formatEther(p.wei > max ? max : p.wei));
              }}
            >
              {presets.map((p) => (
                <ToggleGroupItem key={p.label} value={p.label} className="flex-1 text-xs" disabled={busy}>
                  <AmountText text={p.label} size={12} />
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <FieldDescription className="num">
              {tooMuch
                ? kind === "withdraw"
                  ? "More than your budget"
                  : "More than your wallet can spare (it keeps 0.0003 ETH for its own gas)"
                : kind === "withdraw"
                  ? <>Budget {fmt(Number(formatEther(balance)))} <Unit symbol="ETH" size={11} /></>
                  : <>Wallet {wallet.data ? fmt(Number(formatEther(wallet.data.value))) : "…"} <Unit symbol="ETH" size={11} /> · keeps 0.0003 for gas</>}
            </FieldDescription>
          </Field>
        )}

        {rejected && <p className="text-sm text-ink-2">You declined in your wallet. Nothing was sent.</p>}
        {failed && <p className="text-sm text-down">{guard ?? "The transaction failed. Nothing moved; try again."}</p>}
        {busy && write.data && (
          <p className="flex items-center gap-2 text-sm text-ink-2">
            <Loader2Icon className="size-4 animate-spin" /> Confirming on {chain.name} ·
            <a href={explorerTx(chain.id, write.data)} target="_blank" rel="noreferrer" className="font-mono text-xs text-signal-ink">
              {shortHash(write.data)}
            </a>
          </p>
        )}

        <DialogFooter>
          {done ? (
            <Button onClick={() => onOpenChange(false)}>Close</Button>
          ) : wrongChain ? (
            <Button onClick={() => switchChain({ chainId: chain.id })} disabled={switching}>
              {switching && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
              Switch to {chain.name}
            </Button>
          ) : (
            <Button onClick={() => void submit()} disabled={!wei || wei === 0n || tooMuch || busy}>
              {busy && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
              {write.isPending ? "Confirm in your wallet" : busy ? "Confirming…" : kind === "top-up" ? "Top up" : "Withdraw"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
