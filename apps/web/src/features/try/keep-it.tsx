"use client";
// Keep it (the first-run flow "Keep it"): move everything a test wallet holds into your own wallet, on both Testnet
// chains. The test wallet signs each step in this page (its key is in this browser): stop its rules and send its gas
// budget, then its positions, its tokens and its ETH (≈ 0.0002 kept for gas, so anything that lands later can be
// moved with Keep it again). Its rules are remembered per position, so each one can be set up again in your wallet.

import { useQueryClient } from "@tanstack/react-query";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { CheckIcon, Loader2Icon } from "lucide-react";
import { useState } from "react";
import { type Address, BaseError, ContractFunctionRevertedError, type Hex, createPublicClient, createWalletClient, erc20Abi, http, parseAbi } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia, unichainSepolia } from "viem/chains";
import { ChainLogo, AmountText } from "@/components/marks/token-pair";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { type ChainConfig, chainList, explorerTx } from "@/modes/testnet";
import { ownedPositionIds, readBudgets } from "@/lib/chain";
import { shortHash, units } from "@/lib/format";
import { indexer, type RuleRow } from "@/lib/indexer";
import { saveKept } from "@/lib/kept";
import { STATUS } from "@/lib/rules";
import { markTestWalletKept, readTestWallet } from "@/lib/test-wallet";
import { useQuery } from "@tanstack/react-query";

// safeTransferFrom: a recipient contract that can't hold ERC-721s refuses the step, rather than taking the position for good
const nftAbi = parseAbi(["function safeTransferFrom(address from, address to, uint256 tokenId)"]);
/** Left in the test wallet for gas: enough to move anything that lands later (Keep it again). */
const KEEP_FOR_GAS = 200_000_000_000_000n; // 0.0002 ETH

type Step = {
  key: string;
  chain: ChainConfig;
  label: string;
  kind: "leave" | "withdraw" | "claim" | "position" | "token" | "eth";
  executor?: Address;
  amount?: bigint;
  tokenId?: bigint;
  token?: Address;
  state: "todo" | "active" | "done" | "failed" | "skipped";
  hash?: Hex;
};

const viemChain = (c: ChainConfig) => (c.id === unichainSepolia.id ? unichainSepolia : baseSepolia);

/** What the test wallet holds on each chain, as the steps that move it. */
async function plan(from: Address): Promise<{ steps: Step[]; rules: RuleRow[]; transit: number | null }> {
  const account = await indexer.account(from).catch(() => null);
  const rules = (account?.rules ?? []).filter((r) => r.status !== STATUS.DELETED && r.status !== STATUS.COMPLETED);
  const steps: Step[] = [];
  for (const c of chainList) {
    const client = createPublicClient({ chain: viemChain(c), transport: http(c.rpc) });
    // a failed read is an error, never "it holds nothing": the ETH step would then leave positions behind as done
    const [budgets, owned] = await Promise.all([
      readBudgets(c, from, { strict: true }),
      ownedPositionIds(c, from).catch(() => {
        throw new Error(`Can't read the test wallet's positions on ${c.name} right now. Nothing has moved; try again in a minute.`);
      }),
    ]);
    const live = rules.filter((r) => r.chainId === c.id && r.executor.toLowerCase() === c.executor.toLowerCase());
    for (const b of budgets) {
      const keptEth = b.kept.find((k) => k.address === "0x0000000000000000000000000000000000000000")?.amount ?? 0n;
      if (b.current && (live.length > 0 || b.balance > 0n || keptEth > 0n))
        steps.push({ key: `leave-${c.id}`, chain: c, kind: "leave", executor: b.executor, label: `Stop ${live.length} rule${live.length === 1 ? "" : "s"} and send ${units(b.balance + keptEth, 18, 4)} ETH of gas budget`, state: "todo" });
      else if (!b.current && b.balance > 0n)
        steps.push({ key: `withdraw-${b.executor}`, chain: c, kind: "withdraw", executor: b.executor, amount: b.balance, label: `Send ${units(b.balance, 18, 4)} ETH of budget from an earlier Executor`, state: "todo" });
      // payouts the Executor holds for it (a token its wallet couldn't take; ETH on an earlier Executor, which Leave
      // doesn't reach): each claimed straight to your wallet
      for (const k of b.kept) {
        const eth = k.address === "0x0000000000000000000000000000000000000000";
        if (k.amount > 0n && (!eth || !b.current))
          steps.push({ key: `claim-${b.executor}-${k.address}`, chain: c, kind: "claim", executor: b.executor, token: k.address, amount: k.amount, label: `Claim ${units(k.amount, k.decimals, 5)} ${k.symbol} held for it`, state: "todo" });
      }
    }
    // positions it holds now (an index row may be stale: the chain decides)
    const ids = [...new Set([...owned, ...(account?.positions ?? []).filter((p) => p.chainId === c.id && p.state === "open").map((p) => BigInt(p.tokenId))].map(String))].map(BigInt);
    for (const id of ids) {
      // a revert means the position no longer exists (burned by a close or a move): skip it. Any other failure is a
      // read we didn't get, and stops the plan rather than leave a position behind
      const owner = await client
        .readContract({ address: c.positionManager, abi: parseAbi(["function ownerOf(uint256) view returns (address)"]), functionName: "ownerOf", args: [id] })
        .catch((e: unknown) => {
          if (e instanceof BaseError && e.walk((x) => x instanceof ContractFunctionRevertedError)) return null;
          throw new Error(`Can't read who holds position #${id} on ${c.name} right now. Nothing has moved; try again in a minute.`);
        });
      if (owner?.toLowerCase() === from.toLowerCase()) steps.push({ key: `pos-${c.id}-${id}`, chain: c, kind: "position", tokenId: id, label: `Send position #${id}`, state: "todo" });
    }
    for (const t of c.tokens) {
      const bal = await client.readContract({ address: t.address, abi: erc20Abi, functionName: "balanceOf", args: [from] });
      if (bal > 0n) steps.push({ key: `tok-${c.id}-${t.address}`, chain: c, kind: "token", token: t.address, amount: bal, label: `Send ${units(bal, t.decimals, 5)} ${t.symbol}`, state: "todo" });
    }
    steps.push({ key: `eth-${c.id}`, chain: c, kind: "eth", label: "Send its ETH (keeping ≈ 0.0002 for gas)", state: "todo" });
  }
  // a cross-chain Move still bridging lands in the test wallet after this: say so, and keep reminding
  // unknown (the index unreadable) counts as "maybe": the reminder stays until a read confirms nothing is in transit
  const transit = account ? account.moves.filter((m) => m.state === "bridging" && m.owner?.toLowerCase() === from.toLowerCase()).length : null;
  return { steps, rules, transit };
}

export function KeepItDialog({ to, onClose }: { to: Address; onClose: () => void }) {
  const qc = useQueryClient();
  const stored = readTestWallet();
  const from = stored ? privateKeyToAccount(stored.key).address : null;
  const planned = useQuery({ queryKey: ["keep-plan", from, to], queryFn: () => plan(from!), enabled: !!from, staleTime: Infinity, gcTime: 0 });
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shown = steps ?? planned.data?.steps ?? [];
  const running = shown.some((s) => s.state === "active");
  const finished = shown.length > 0 && shown.every((s) => s.state === "done" || s.state === "skipped");

  const run = async () => {
    if (!stored || !from || !planned.data) return;
    setError(null);
    // remember each position's rules before they're deleted: its page offers to set them up again in your wallet
    saveKept(planned.data.rules.filter((r) => r.tokenId && r.tokenId !== "0"));
    const account = privateKeyToAccount(stored.key);
    let list = steps ?? planned.data.steps;
    setSteps(list);
    const mark = (key: string, state: Step["state"], hash?: Hex) => {
      list = list.map((s) => (s.key === key ? { ...s, state, hash: hash ?? s.hash } : s));
      setSteps(list);
    };
    for (const step of list) {
      if (step.state === "done" || step.state === "skipped") continue;
      mark(step.key, "active");
      try {
        const c = step.chain;
        const wallet = createWalletClient({ account, chain: viemChain(c), transport: http(c.rpc) });
        const pub = createPublicClient({ chain: viemChain(c), transport: http(c.rpc) });
        let hash: Hex | null = null;
        if (step.kind === "leave") {
          // its caught unsubscribes need room: an estimate would starve them (lib/wagmi.ts executorGas)
          const est = await pub.estimateContractGas({ account, address: step.executor!, abi: executorAbi, functionName: "leave", args: [to] });
          const gas = est + 250_000n > 1_500_000n ? est + 250_000n : 1_500_000n;
          hash = await wallet.writeContract({ address: step.executor!, abi: executorAbi, functionName: "leave", args: [to], gas });
        } else if (step.kind === "withdraw") {
          hash = await wallet.writeContract({ address: step.executor!, abi: executorAbi, functionName: "withdraw", args: [step.amount!, to] });
        } else if (step.kind === "claim") {
          hash = await wallet.writeContract({ address: step.executor!, abi: executorAbi, functionName: "claim", args: [step.token!, to] });
        } else if (step.kind === "position") {
          hash = await wallet.writeContract({ address: c.positionManager, abi: nftAbi, functionName: "safeTransferFrom", args: [from, to, step.tokenId!] });
        } else if (step.kind === "token") {
          hash = await wallet.writeContract({ address: step.token!, abi: erc20Abi, functionName: "transfer", args: [to, step.amount!] });
        } else {
          // what's left after the steps above, minus gas for this send and what stays for later
          const [bal, fees] = await Promise.all([pub.getBalance({ address: from }), pub.estimateFeesPerGas()]);
          const cost = 21_000n * 2n * (fees.maxFeePerGas ?? 0n) + 50_000_000_000_000n; // + the L1 data fee's margin
          const amount = bal - KEEP_FOR_GAS - cost;
          if (amount <= 0n) {
            mark(step.key, "skipped");
            continue;
          }
          hash = await wallet.sendTransaction({ to, value: amount });
        }
        const receipt = await pub.waitForTransactionReceipt({ hash });
        if (receipt.status !== "success") throw new Error("The transaction reverted on-chain.");
        mark(step.key, "done", hash);
      } catch (e) {
        mark(step.key, "failed");
        const m = e instanceof Error ? e.message.split("\n")[0]!.slice(0, 160) : "It didn't go through.";
        setError(`${step.label} on ${step.chain.name}: ${m} The steps marked done are in your wallet already; Try again picks up here.`);
        return;
      }
    }
    markTestWalletKept(planned.data.transit !== 0);
    void qc.invalidateQueries();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !running && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>{finished ? "Moved to your wallet" : "Keep it: move everything to your wallet"}</DialogTitle>
          <DialogDescription>
            {finished
              ? `Everything the test wallet held is in ${shortHash(to)} now. Its rules stopped: each moved position offers to set them up again here, signed by your wallet.`
              : `From the test wallet ${from ? shortHash(from) : ""} to your wallet ${shortHash(to)}, on both test chains. The test wallet signs each step here: no pop-ups. Its rules stop (a position that changes hands can't keep another wallet's rules); you set them up again in your wallet.`}
          </DialogDescription>
        </DialogHeader>
        {!from ? (
          <p className="text-sm text-ink-2">This browser has no test wallet.</p>
        ) : planned.isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : planned.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{planned.error instanceof Error && planned.error.message.startsWith("Can't read") ? planned.error.message : "Can't read what the test wallet holds right now. Nothing has moved; try again in a moment."}</AlertDescription>
          </Alert>
        ) : (
          <ol className="flex flex-col gap-2 text-sm">
            {shown.map((s, i) => (
              <li key={s.key} className="flex items-start gap-3">
                <span
                  className={
                    s.state === "done" || s.state === "skipped"
                      ? "flex size-5 shrink-0 items-center justify-center rounded-full bg-up text-[11px] text-white"
                      : s.state === "failed"
                        ? "flex size-5 shrink-0 items-center justify-center rounded-full bg-down text-[11px] text-white"
                        : "flex size-5 shrink-0 items-center justify-center rounded-full border text-[11px] text-ink-2"
                  }
                >
                  {s.state === "done" || s.state === "skipped" ? <CheckIcon className="size-3" /> : s.state === "active" ? <Loader2Icon className="size-3 animate-spin" /> : i + 1}
                </span>
                <span className="flex flex-col gap-0.5">
                  <span className="flex items-center gap-1.5">
                    <ChainLogo chain={s.chain} size={12} /> <AmountText text={s.label} size={12} />
                    {s.state === "skipped" && <span className="text-ink-3"> · nothing to send</span>}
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
        {planned.data && planned.data.transit !== 0 && (
          <Alert>
            <AlertDescription>
              {planned.data.transit == null
                ? "Couldn't check for a cross-chain Move still bridging into the test wallet."
                : `${planned.data.transit === 1 ? "A cross-chain Move is" : `${planned.data.transit} cross-chain Moves are`} still bridging: what arrives lands in the test wallet after this.`}{" "}
              Portfolio keeps reminding you, and Keep it again moves anything that lands.
            </AlertDescription>
          </Alert>
        )}
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          {finished ? (
            <Button onClick={onClose}>Done</Button>
          ) : (
            <>
              <Button variant="outline" onClick={onClose} disabled={running}>
                Cancel
              </Button>
              <Button onClick={run} disabled={running || !planned.data || shown.length === 0}>
                {running && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
                {running ? "Moving…" : error ? "Try again" : `Move everything · ${shown.length} step${shown.length === 1 ? "" : "s"}`}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
