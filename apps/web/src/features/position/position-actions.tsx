"use client";
// Manage a position by hand (flows/position.md, the owner's actions): Collect fees, Re-center the range on the price
// (its rules carry to the new position) and Close (paid out as both tokens or one). Each shows what it will do before
// it's signed and what happened after. Collect goes straight to the PositionManager; Re-center and Close run in the
// Executor (one call each, the rules moved or stopped in the same transaction).

import { useQueryClient } from "@tanstack/react-query";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { ArrowRightIcon, ChevronDownIcon, CrosshairIcon, HandCoinsIcon, Loader2Icon, XCircleIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { type Hex, encodeAbiParameters, parseAbi, parseEventLogs } from "viem";
import { useAccount } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { TokenLogo } from "@/components/marks/token-pair";
import { WatchLine } from "@/components/marks/watch-line";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { refreshWhenIndexed } from "@/features/data/when-indexed";
import { isTestWallet } from "@/features/try/way-in";
import { type LivePosition, positionManagerAbi } from "@/lib/chain";
import { price as fmtPrice, shortHash, units } from "@/lib/format";
import { type PriceFrame, rangeAt } from "@/lib/price";
import { ACTION, ACTION_GAS, OWNER_CALL_OVERHEAD } from "@/lib/rules";
import { executorGas, onChain, wagmiConfig } from "@/lib/wagmi";
import { explorerTx } from "@/modes/testnet";

export type ManageKind = "collect" | "recenter" | "close";

const posmWriteAbi = parseAbi(["function modifyLiquidities(bytes unlockData, uint256 deadline) payable"]);
const transferAbi = parseAbi(["event Transfer(address indexed from, address indexed to, uint256 indexed id)"]);
const erc20TransferAbi = parseAbi(["event Transfer(address indexed from, address indexed to, uint256 value)"]);
const DECREASE_LIQUIDITY = 0x01;
const TAKE_PAIR = 0x11;
const SLIPPAGE_BPS = 100;
const MAX_DRIFT = 100; // ticks (≈ 1 %)

/** Collect: decrease by 0 (which settles the fees) and take both tokens to the owner. */
function collectCall(live: LivePosition, to: Hex) {
  const actions = `0x${DECREASE_LIQUIDITY.toString(16).padStart(2, "0")}${TAKE_PAIR.toString(16).padStart(2, "0")}` as Hex;
  const params = [
    encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }], [live.tokenId, 0n, 0n, 0n, "0x"]),
    encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "address" }], [live.poolKey.currency0, live.poolKey.currency1, to]),
  ];
  return encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [actions, params]);
}

/** The range re-centred on the price, the same width, on the pool's spacing. */
export function centred(live: LivePosition) {
  const sp = live.poolKey.tickSpacing;
  const width = live.tickUpper - live.tickLower;
  const lower = Math.floor((live.tick - width / 2) / sp) * sp;
  return { lower, upper: lower + width, already: Math.abs(lower - live.tickLower) < sp };
}

type Phase = { at: "idle" } | { at: "allowing" } | { at: "signing" } | { at: "confirming"; hash: Hex } | { at: "done"; hash: Hex; newId: bigint | null; back: [bigint, bigint] } | { at: "error"; text: string };

const titles: Record<ManageKind, string> = { collect: "Collect fees", recenter: "Re-center the range", close: "Close the position" };

function explain(e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  if (/reject|denied|declined/i.test(m)) return "You declined in your wallet. Nothing changed.";
  if (/Drift|drift/.test(m)) return "The price moved while you were signing. Nothing changed; try again.";
  if (/insufficient funds/i.test(m)) return "Not enough ETH for the network fee. Nothing changed.";
  return m.split("\n")[0]!.slice(0, 200);
}

export function ManageDialog({ kind, live, frame, onClose }: { kind: ManageKind; live: LivePosition; frame: PriceFrame; onClose: () => void }) {
  const { address, connector } = useAccount();
  const qc = useQueryClient();
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const [payout, setPayout] = useState<"both" | "quote" | "base">("both");
  const dec = live.symbols.map((_, i) => (i === 0 ? frame.dec0 : frame.dec1));
  const sym = live.symbols;
  const next = centred(live);
  const [low, high] = rangeAt(frame, next.lower, next.upper);
  const [nowLow, nowHigh] = rangeAt(frame, live.tickLower, live.tickUpper);
  const needsAllow = kind !== "collect" && !live.executorApproved;
  const noFees = kind === "collect" && live.fees0 === 0n && live.fees1 === 0n;
  const busy = phase.at === "allowing" || phase.at === "signing" || phase.at === "confirming";
  // payout codes (contracts/src/Types.sol): 0 both · 1 token0 · 2 token1; the quote is token0 when the frame is inverted
  const payoutCode = payout === "both" ? 0 : (payout === "quote") === frame.inverted ? 1 : 2;

  const run = async () => {
    if (!address) return;
    try {
      await onChain(live.chain.id);
      if (needsAllow) {
        setPhase({ at: "allowing" });
        const h = await writeContract(wagmiConfig, { address: live.chain.positionManager, abi: positionManagerAbi, functionName: "setApprovalForAll", args: [live.chain.executor, true], chainId: live.chain.id });
        await waitForTransactionReceipt(wagmiConfig, { hash: h, chainId: live.chain.id });
      }
      setPhase({ at: "signing" });
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);
      const hash =
        kind === "collect"
          ? await writeContract(wagmiConfig, { address: live.chain.positionManager, abi: posmWriteAbi, functionName: "modifyLiquidities", args: [collectCall(live, address), deadline], chainId: live.chain.id })
          : kind === "recenter"
            ? await (async () => {
                const call = { address: live.chain.executor, abi: executorAbi, functionName: "moveRange", args: [live.tokenId, next.lower, next.upper, true, SLIPPAGE_BPS, live.tick, MAX_DRIFT], chainId: live.chain.id } as const;
                return writeContract(wagmiConfig, { ...call, gas: await executorGas(call) });
              })()
            : await (async () => {
                const call = { address: live.chain.executor, abi: executorAbi, functionName: "closePosition", args: [live.tokenId, payoutCode, SLIPPAGE_BPS, live.tick, MAX_DRIFT], chainId: live.chain.id } as const;
                // the swap to one token is caught (a failed one pays out both): never less than an exit's gas
                return writeContract(wagmiConfig, { ...call, gas: await executorGas(call, payoutCode !== 0 ? ACTION_GAS[ACTION.EXIT]! + OWNER_CALL_OVERHEAD : 0n) });
              })();
      setPhase({ at: "confirming", hash });
      const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: live.chain.id });
      if (receipt.status !== "success") throw new Error("The transaction reverted on-chain. Nothing changed.");
      const minted = parseEventLogs({ abi: transferAbi, logs: receipt.logs, eventName: "Transfer" }).find(
        (l) => l.address.toLowerCase() === live.chain.positionManager.toLowerCase() && l.args.from === "0x0000000000000000000000000000000000000000",
      );
      // what reached the wallet: fees, the payout, or a re-centre's leftover (ERC-20 only; a native-ETH side shows on the explorer)
      const transfers = parseEventLogs({ abi: erc20TransferAbi, logs: receipt.logs, eventName: "Transfer" });
      const back = [live.poolKey.currency0, live.poolKey.currency1].map((cur) =>
        transfers.filter((l) => l.address.toLowerCase() === cur.toLowerCase() && l.args.to.toLowerCase() === address.toLowerCase()).reduce((sum, l) => sum + l.args.value, 0n),
      ) as [bigint, bigint];
      setPhase({ at: "done", hash, newId: minted?.args.id ?? null, back });
      void refreshWhenIndexed(qc, live.chain.id, receipt.blockNumber, [["position-live"], ["position-index"], ["wallet"], ["owned"], ["account"]]);
    } catch (e) {
      setPhase({ at: "error", text: explain(e) });
    }
  };

  const signing = isTestWallet(connector) ? "Signing with your test wallet…" : "Confirm in your wallet";
  const action = kind === "collect" ? "Collect" : kind === "recenter" ? "Re-center" : "Close position";

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{phase.at === "done" ? (kind === "collect" ? "Fees collected" : kind === "recenter" ? "Range re-centred" : "Position closed") : titles[kind]}</DialogTitle>
          <DialogDescription>
            {kind === "collect" ? "The fees it has earned go to your wallet. The position stays as it is." : kind === "recenter" ? "A new position the same width, centred on the price, with one swap. Its rules move with it." : "Everything comes out to your wallet, fees included, and its rules stop."}
          </DialogDescription>
        </DialogHeader>

        {phase.at === "done" ? (
          <div className="flex flex-col gap-2 rounded-md bg-up-soft p-4 text-sm">
            <p className="font-medium text-up">
              {kind === "collect" ? "In your wallet" : kind === "recenter" && phase.newId != null ? `Now #${phase.newId}` : "Paid out to your wallet"}
            </p>
            {(phase.back[0] > 0n || phase.back[1] > 0n) && (
              <ul className="flex flex-col gap-1">
                {kind === "recenter" && <li className="text-xs text-ink-2">Back in your wallet: what the swap couldn&apos;t fit in the new range</li>}
                {kind === "close" && payout !== "both" && phase.back[0] > 0n && phase.back[1] > 0n && (
                  <li className="text-xs text-ink-2">The swap to one token filled only partly within {SLIPPAGE_BPS / 100}%, so the rest came as it was</li>
                )}
                {[0, 1].map((i) =>
                  phase.back[i]! > 0n ? (
                    <li key={i} className="flex items-center gap-2">
                      <TokenLogo token={{ symbol: sym[i]!, logo: "" }} size={16} />
                      <span className="flex-1">{sym[i]}</span>
                      <span className="num">+{units(phase.back[i]!, dec[i]!, 6)}</span>
                    </li>
                  ) : null,
                )}
              </ul>
            )}
            <a href={explorerTx(live.chain.id, phase.hash)} target="_blank" rel="noreferrer" className="font-mono text-xs text-signal hover:underline">
              {shortHash(phase.hash)}
            </a>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {kind === "collect" && (
              <ul className="flex flex-col gap-2 rounded-lg border p-4 text-sm">
                {[0, 1].map((i) => (
                  <li key={i} className="flex items-center gap-2">
                    <TokenLogo token={{ symbol: sym[i]!, logo: "" }} size={18} />
                    <span className="flex-1">{sym[i]}</span>
                    <span className="num">{units(i === 0 ? live.fees0 : live.fees1, dec[i]!, 6)}</span>
                  </li>
                ))}
              </ul>
            )}
            {kind === "recenter" && (
              <div className="rounded-lg border p-4">
                {next.already ? (
                  <p className="text-sm text-ink-2">Already centred on the price · nothing to move.</p>
                ) : (
                  <>
                    <WatchLine low={low} high={high} price={null} inRange size="full" />
                    <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                      <dt className="text-ink-3">Now</dt>
                      <dd className="num">
                        {fmtPrice(nowLow)} – {fmtPrice(nowHigh)} {frame.quote.symbol}
                      </dd>
                      <dt className="text-ink-3">After</dt>
                      <dd className="num">
                        {fmtPrice(low)} – {fmtPrice(high)} {frame.quote.symbol}
                      </dd>
                      <dt className="text-ink-3">Swap</dt>
                      <dd>About half the position, within {SLIPPAGE_BPS / 100}% slippage · what doesn&apos;t fit comes back to your wallet</dd>
                    </dl>
                  </>
                )}
              </div>
            )}
            {kind === "close" && (
              <>
                <ul className="flex flex-col gap-2 rounded-lg border p-4 text-sm">
                  {[0, 1].map((i) => (
                    <li key={i} className="flex items-center gap-2">
                      <TokenLogo token={{ symbol: sym[i]!, logo: "" }} size={18} />
                      <span className="flex-1">{sym[i]}</span>
                      <span className="num">≈ {units((i === 0 ? live.amount0 + live.fees0 : live.amount1 + live.fees1), dec[i]!, 6)}</span>
                    </li>
                  ))}
                  <li className="text-xs text-ink-3">
                    {payout === "both" ? "Fees included" : `Fees included · the swap to one token fills within ${SLIPPAGE_BPS / 100}%; if it can't, you get both tokens`}
                  </li>
                </ul>
                <ToggleGroup type="single" variant="outline" size="sm" value={payout} onValueChange={(v) => v && setPayout(v as typeof payout)} aria-label="Pay out as" className="w-full">
                  <ToggleGroupItem value="both" className="flex-1 text-xs">
                    Both tokens
                  </ToggleGroupItem>
                  <ToggleGroupItem value="quote" className="flex-1 text-xs">
                    All {frame.quote.symbol}
                  </ToggleGroupItem>
                  <ToggleGroupItem value="base" className="flex-1 text-xs">
                    All {frame.base.symbol}
                  </ToggleGroupItem>
                </ToggleGroup>
              </>
            )}
            {needsAllow && <p className="text-xs text-ink-3">First, one approval: Tsuneni may act on your positions on {live.chain.name} (revoke any time in Settings).</p>}
            {noFees && <p className="text-sm text-ink-2">No fees to collect yet.</p>}
          </div>
        )}

        {phase.at === "confirming" && (
          <p className="flex items-center gap-2 text-xs text-ink-2">
            <Loader2Icon className="size-3.5 animate-spin" /> Confirming on {live.chain.name} ·
            <a href={explorerTx(live.chain.id, phase.hash)} target="_blank" rel="noreferrer" className="font-mono text-signal">
              {shortHash(phase.hash)}
            </a>
          </p>
        )}
        {phase.at === "error" && (
          <Alert variant="destructive">
            <AlertDescription>{phase.text}</AlertDescription>
          </Alert>
        )}

        <DialogFooter>
          {phase.at === "done" ? (
            kind === "recenter" && phase.newId != null ? (
              <Button asChild>
                <Link
                  href={`/position/${live.chain.key}/${phase.newId}`}
                  onClick={(e) => {
                    // navigate first, then close: the dialog unmounting mid-click must not drop the navigation
                    e.preventDefault();
                    router.push(`/position/${live.chain.key}/${phase.newId}`);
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
            <Button onClick={run} disabled={busy || noFees || (kind === "recenter" && next.already)} variant={kind === "close" ? "destructive" : "default"}>
              {busy && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
              {phase.at === "allowing" ? "Allowing…" : phase.at === "signing" ? signing : phase.at === "confirming" ? "Confirming…" : phase.at === "error" ? "Try again" : action}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The owner's Manage menu on a position. */
export function PositionActions({ onPick }: { onPick: (k: ManageKind) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">
          Manage <ChevronDownIcon data-icon="inline-end" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={() => onPick("collect")}>
            <HandCoinsIcon /> Collect fees
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onPick("recenter")}>
            <CrosshairIcon /> Re-center the range
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => onPick("close")} className="text-down">
          <XCircleIcon /> Close the position
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
