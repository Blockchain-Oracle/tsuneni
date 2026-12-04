"use client";
// Send from the test wallet (the app spec Settings → Test wallet: "Send (to any address, Testnet)"). Signed with
// the test wallet's own key, as Keep it is, so it works whichever wallet is connected. One token, one transfer, with
// the read-back every action has: what leaves, to whom, the fee, then the hash.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2Icon } from "lucide-react";
import { useState } from "react";
import { type Address, type Hex, createPublicClient, createWalletClient, encodeFunctionData, erc20Abi, formatUnits, getAddress, http, isAddress, parseUnits } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia, unichainSepolia } from "viem/chains";
import { ChainLogo, Unit } from "@/components/marks/token-pair";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { GAS_RESERVE, tokensOf } from "@/features/tokens/tokens";
import { shortHash, units } from "@/lib/format";
import { readTestWallet } from "@/lib/test-wallet";
import { type ChainConfig, chainList, explorerTx } from "@/modes/testnet";

type Phase = { at: "idle" } | { at: "sending" } | { at: "confirming"; hash: Hex } | { at: "done"; hash: Hex } | { at: "error"; text: string };

const viemChain = (c: ChainConfig) => (c.id === unichainSepolia.id ? unichainSepolia : baseSepolia);
const clients = (c: ChainConfig) => createPublicClient({ chain: viemChain(c), transport: http(c.rpc) });

export function SendDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const stored = readTestWallet();
  const from = stored ? privateKeyToAccount(stored.key).address : null;
  const [chainKey, setChainKey] = useState(chainList[0]!.key);
  const chain = chainList.find((c) => c.key === chainKey)!;
  const tokens = tokensOf(chain);
  const [tokenKey, setTokenKey] = useState(tokens[0]!.key);
  const t = tokens.find((x) => x.key === tokenKey) ?? tokens[0]!;
  const [value, setValue] = useState("");
  const [to, setTo] = useState("");
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  // after a failed send, changing anything is a new attempt: back to idle, so its fee is estimated again
  const edit = <T,>(set: (v: T) => void) => (v: T) => {
    if (phase.at === "error") setPhase({ at: "idle" });
    set(v);
  };

  // every token's balance on this chain, in one read
  const balances = useQuery({
    queryKey: ["test-wallet-send", chain.id, from],
    enabled: !!from,
    queryFn: async () => {
      const c = clients(chain);
      return Object.fromEntries(
        await Promise.all(
          tokens.map(async (x) => [x.key, x.native ? await c.getBalance({ address: from! }) : await c.readContract({ address: x.token.address, abi: erc20Abi, functionName: "balanceOf", args: [from!] })] as const),
        ),
      ) as Record<string, bigint>;
    },
  });
  const have = balances.data?.[t.key];
  // ETH: Max keeps gas for the wallet's own transactions, as Wrap does (`wallet-gas-low`)
  const max = have == null ? null : t.native ? (have > GAS_RESERVE ? have - GAS_RESERVE : 0n) : have;
  let raw: bigint | null = null;
  try {
    raw = value.trim() ? parseUnits(value.trim().replace(/,/g, ""), t.token.decimals) : null;
  } catch {
    raw = null;
  }
  const dest = isAddress(to.trim()) ? getAddress(to.trim()) : null;
  const amountProblem = value.trim() && raw == null ? "Enter an amount" : raw != null && raw <= 0n ? "More than zero" : raw != null && max != null && raw > max ? (t.native ? "More than you can send and keep gas" : `More ${t.token.symbol} than it holds`) : null;
  const toProblem = to.trim() && !dest ? "Not an address" : dest && from && dest.toLowerCase() === from.toLowerCase() ? "That's this test wallet" : null;
  const ready = !!raw && !!dest && !amountProblem && !toProblem;

  const tx = (): { to: Address; value: bigint; data?: Hex } =>
    t.native ? { to: dest!, value: raw! } : { to: t.token.address, value: 0n, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [dest!, raw!] }) };
  const fee = useQuery({
    queryKey: ["test-wallet-send-fee", chain.id, t.key, dest, raw?.toString()],
    enabled: phase.at === "idle" && ready && !!from,
    queryFn: async () => {
      const c = clients(chain);
      const [gas, fees] = await Promise.all([c.estimateGas({ account: from!, ...tx() }), c.estimateFeesPerGas()]);
      return gas * fees.maxFeePerGas;
    },
    retry: 0,
  });
  const busy = phase.at === "sending" || phase.at === "confirming";

  const run = async () => {
    if (!stored || !ready) return;
    try {
      setPhase({ at: "sending" });
      const wallet = createWalletClient({ account: privateKeyToAccount(stored.key), chain: viemChain(chain), transport: http(chain.rpc) });
      const hash = await wallet.sendTransaction(tx());
      setPhase({ at: "confirming", hash });
      const receipt = await clients(chain).waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error("The transfer reverted on-chain. Nothing left the wallet.");
      void balances.refetch();
      void qc.invalidateQueries({ queryKey: ["wallet"] });
      setPhase({ at: "done", hash });
    } catch (e) {
      setPhase({ at: "error", text: (e instanceof Error ? e.message : String(e)).split("\n")[0]!.slice(0, 200) });
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>{phase.at === "done" ? "Sent" : "Send from the test wallet"}</DialogTitle>
          <DialogDescription>Testnet funds only. The test wallet signs it here, with no pop-up.</DialogDescription>
        </DialogHeader>
        {phase.at === "done" ? (
          <div className="flex flex-col gap-2 rounded-md bg-up-soft p-4 text-sm">
            <p className="font-medium text-up">
              {units(raw!, t.token.decimals, 6)} <Unit symbol={t.token.symbol} logo={t.token.logo} /> sent to <span className="font-mono">{shortHash(dest!)}</span> on {chain.name}.
            </p>
            <a href={explorerTx(chain.id, phase.hash)} target="_blank" rel="noreferrer" className="text-xs text-signal-ink hover:underline">
              <span className="font-mono">{shortHash(phase.hash)}</span> on {chain.name}&apos;s explorer
            </a>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-3">
              <ToggleGroup type="single" variant="outline" size="sm" value={chainKey} onValueChange={(k) => k && !busy && (setChainKey(k as typeof chainKey), setTokenKey(tokensOf(chainList.find((c) => c.key === k)!)[0]!.key), setValue(""))}>
                {chainList.map((c) => (
                  <ToggleGroupItem key={c.key} value={c.key} className="gap-1.5 text-xs">
                    <ChainLogo chain={c} size={12} /> {c.name.replace(" Sepolia", "")}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <ToggleGroup type="single" variant="outline" size="sm" value={t.key} onValueChange={(k) => k && !busy && (setTokenKey(k), setValue(""))}>
                {tokens.map((x) => (
                  <ToggleGroupItem key={x.key} value={x.key} className="text-xs">
                    {x.token.symbol}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
            <Field data-invalid={!!amountProblem || undefined}>
              <FieldLabel htmlFor="send-amount">Amount</FieldLabel>
              <div className="flex gap-2">
                <Input id="send-amount" inputMode="decimal" placeholder="0.0" value={value} onChange={(e) => edit(setValue)(e.target.value)} className="num" aria-invalid={!!amountProblem || undefined} disabled={busy} />
                <Button variant="outline" onClick={() => max != null && edit(setValue)(formatUnits(max, t.token.decimals))} disabled={max == null || max === 0n || busy}>
                  Max
                </Button>
              </div>
              {amountProblem ? (
                <FieldError>{amountProblem}</FieldError>
              ) : (
                <FieldDescription className="num">
                  It holds {have != null ? units(have, t.token.decimals, t.token.stable ? 4 : 6) : "…"} <Unit symbol={t.token.symbol} logo={t.token.logo} size={12} />
                  {t.native ? " · Max keeps 0.0003 ETH for gas" : ""}
                </FieldDescription>
              )}
            </Field>
            <Field data-invalid={!!toProblem || undefined}>
              <FieldLabel htmlFor="send-to">To</FieldLabel>
              <Input id="send-to" placeholder="0x…" value={to} onChange={(e) => edit(setTo)(e.target.value)} className="font-mono text-sm" aria-invalid={!!toProblem || undefined} disabled={busy} spellCheck={false} autoComplete="off" />
              {toProblem ? <FieldError>{toProblem}</FieldError> : <FieldDescription>Any address on {chain.name}</FieldDescription>}
            </Field>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-ink-3">Leaves the test wallet</dt>
              <dd className="num">{ready ? <>{units(raw!, t.token.decimals, 6)} <Unit symbol={t.token.symbol} logo={t.token.logo} /></> : "—"}</dd>
              <dt className="text-ink-3">Network fee</dt>
              <dd className="num">{fee.data != null ? <>≈ {units(fee.data, 18, 2)} <Unit symbol="ETH" /></> : ready ? (fee.isError ? "can't estimate right now" : "…") : "—"}</dd>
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
            <Button onClick={run} disabled={busy || !ready || !stored}>
              {busy && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
              {phase.at === "sending" ? "Signing with your test wallet…" : phase.at === "confirming" ? "Confirming…" : phase.at === "error" ? "Try again" : "Send"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
