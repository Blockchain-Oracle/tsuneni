"use client";
// Manage a position by hand (the position flow, the owner's actions): Collect fees, Re-centre the range on the price
// (its rules carry to the new position) and Close (paid out as both tokens or one). Each shows what it will do before
// it's signed and what happened after. Collect goes straight to the PositionManager; Re-centre and Close run in the
// Executor (one call each, the rules moved or stopped in the same transaction).

import { useQueryClient } from "@tanstack/react-query";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { ArrowDownUpIcon, ArrowRightIcon, ChevronDownIcon, CrosshairIcon, HandCoinsIcon, Loader2Icon, XCircleIcon, PlusCircleIcon, MinusCircleIcon, MoveHorizontalIcon, RefreshCcwIcon } from "lucide-react";
import { liquidityForAmounts } from "@tsuneni/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { type Hex, encodeAbiParameters, parseAbi, parseEventLogs } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { TokenLogo, Unit } from "@/components/marks/token-pair";
import { WatchLine } from "@/components/marks/watch-line";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useAccountIndex } from "@/features/data/hooks";
import { useNetworkFee } from "@/features/data/use-network-fee";
import { refreshWhenIndexed } from "@/features/data/when-indexed";
import { isTestWallet } from "@/features/try/way-in";
import { type LivePosition, positionManagerAbi } from "@/lib/chain";
import { amount, price as fmtPrice, quoteValue, shortHash, toNumber, units } from "@/lib/format";
import { type PriceFrame, priceAt, rangeAt, tickAt } from "@/lib/price";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { parsePrice, seedPrice } from "@/features/position/add-rule/encode";
import { ACTION, ACTION_GAS, OWNER_CALL_OVERHEAD } from "@/lib/rules";
import { executorGas, onChain, wagmiConfig } from "@/lib/wagmi";
import { explorerTx } from "@/modes/testnet";

/** A transaction deadline `s` seconds from now (read when the write is built, never during render). */
const deadlineIn = (s: number) => BigInt(Math.floor(Date.now() / 1000) + s);

export type ManageKind = "collect" | "compound" | "recenter" | "range" | "close";

const posmWriteAbi = parseAbi(["function modifyLiquidities(bytes unlockData, uint256 deadline) payable"]);
const transferAbi = parseAbi(["event Transfer(address indexed from, address indexed to, uint256 indexed id)"]);
const erc20TransferAbi = parseAbi(["event Transfer(address indexed from, address indexed to, uint256 value)"]);
const DECREASE_LIQUIDITY = 0x01;
const TAKE_PAIR = 0x11;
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

const INCREASE_LIQUIDITY = 0x00;
const CLOSE_CURRENCY = 0x12;

/** Compound: settle the fees, add them back as liquidity in the same range, and send what didn't fit to the owner, in
 *  one unlock. The liquidity is sized from the fees at today's price with 1 % to spare, so if the price moves before it
 *  lands the add needs no more than the fees (or reverts: it never pulls from the wallet). */
function compoundCall(live: LivePosition) {
  const liquidity = (liquidityForAmounts(live.sqrtPriceX96, live.tickLower, live.tickUpper, live.fees0, live.fees1) * 99n) / 100n;
  const code = (a: number) => a.toString(16).padStart(2, "0");
  const actions = `0x${code(DECREASE_LIQUIDITY)}${code(INCREASE_LIQUIDITY)}${code(CLOSE_CURRENCY)}${code(CLOSE_CURRENCY)}` as Hex;
  const params = [
    encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }], [live.tokenId, 0n, 0n, 0n, "0x"]),
    encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }], [live.tokenId, liquidity, live.fees0, live.fees1, "0x"]),
    encodeAbiParameters([{ type: "address" }], [live.poolKey.currency0]),
    encodeAbiParameters([{ type: "address" }], [live.poolKey.currency1]),
  ];
  return { data: encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [actions, params]), liquidity };
}

/** The range re-centred on the price, the same width, on the pool's spacing. */
export function centred(live: LivePosition) {
  const sp = live.poolKey.tickSpacing;
  const width = live.tickUpper - live.tickLower;
  const lower = Math.floor((live.tick - width / 2) / sp) * sp;
  return { lower, upper: lower + width, already: Math.abs(lower - live.tickLower) < sp };
}

type Phase =
  | { at: "idle" }
  | { at: "allowing" }
  | { at: "signing" }
  | { at: "confirming"; hash: Hex }
  | { at: "done"; hash: Hex; newId: bigint | null; back: [bigint, bigint] }
  | { at: "error"; text: string };

type Snap = { live: LivePosition; frame: PriceFrame };

const titles: Record<ManageKind, string> = { collect: "Collect fees", compound: "Compound fees", recenter: "Re-centre the range", range: "Move the range", close: "Close the position" };
const doneTitles: Record<ManageKind, string> = { collect: "Fees collected", compound: "Fees compounded", recenter: "Range re-centred", range: "Range moved", close: "Position closed" };
const SLIPPAGES = [50, 100, 200]; // bps; 0.5 % by default (the position flow)
const FAR_DEADLINE = 0xffffffffffn; // only for estimating Collect's fee; the real call sets ten minutes

function explain(e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  if (/reject|denied|declined/i.test(m)) return "You declined in your wallet. Nothing changed.";
  if (/Drift|drift/.test(m)) return "The price moved while you were signing. Nothing changed; try again.";
  if (/insufficient funds/i.test(m)) return "Not enough ETH for the network fee. Nothing changed.";
  return m.split("\n")[0]!.slice(0, 200);
}

/**
 * `opened` is the position as the dialog opened; `live` is the latest read (gone or blank once it's burned). The
 * dialog reads the latest while you review and freezes what it showed when you press the button, so the done state
 * still names the tokens after the position is gone.
 */
export function ManageDialog({
  kind,
  opened,
  live: liveNow,
  frame: frameNow,
  stopping,
  onClose,
}: {
  kind: ManageKind;
  opened: Snap;
  live?: LivePosition;
  frame?: PriceFrame;
  /** the names of the rules on this position, which Close stops and Re-centre carries */
  stopping: string[];
  onClose: () => void;
}) {
  const { address, connector } = useAccount();
  const qc = useQueryClient();
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const [payout, setPayout] = useState<"both" | "quote" | "base">("both");
  const [slip, setSlip] = useState(SLIPPAGES[0]!);
  const [frozen, setFrozen] = useState<Snap | null>(null);
  // the rules as the dialog opened: after a re-centre they belong to the new position, and the done state names them
  const [rulesAtOpen] = useState(stopping);
  const account = useAccountIndex(kind === "close" && address ? address : "");
  const { live, frame } = frozen ?? (liveNow?.owner && frameNow && liveNow.tokenId === opened.live.tokenId ? { live: liveNow, frame: frameNow } : opened);

  const dec = [frame.dec0, frame.dec1];
  const sym = live.symbols;
  // Move the range: the range you type, snapped outward to the pool's spacing; Re-centre: the same width on the price
  const [nowLow0, nowHigh0] = rangeAt(frame, live.tickLower, live.tickUpper);
  const [lowStr, setLowStr] = useState(() => seedPrice(nowLow0));
  const [highStr, setHighStr] = useState(() => seedPrice(nowHigh0));
  const custom = (() => {
    const a = parsePrice(lowStr);
    const b = parsePrice(highStr);
    if (!(a > 0) || !(b > 0)) return { error: "Enter both prices" } as const;
    if (b <= a) return { error: "The high must be above the low" } as const;
    const sp = live.poolKey.tickSpacing;
    const [t1, t2] = [tickAt(frame, a), tickAt(frame, b)].sort((x, y) => x - y) as [number, number];
    const lower = Math.floor(t1 / sp) * sp;
    const upper = Math.ceil(t2 / sp) * sp;
    if (upper - lower < sp) return { error: "That range is narrower than the pool allows" } as const;
    return { lower, upper, already: lower === live.tickLower && upper === live.tickUpper } as const;
  })();
  const rangeError = kind === "range" && "error" in custom ? custom.error : null;
  const next = kind === "range" && !("error" in custom) ? custom : kind === "range" ? { lower: live.tickLower, upper: live.tickUpper, already: true } : centred(live);
  // Re-centre and Move range are one Executor call (moveRange), its rules carried to the new position
  const moving = kind === "recenter" || kind === "range";
  const [low, high] = rangeAt(frame, next.lower, next.upper);
  const [nowLow, nowHigh] = rangeAt(frame, live.tickLower, live.tickUpper);
  const px = priceAt(frame, live.tick);
  const inQuote = (a0: bigint, a1: bigint) => {
    const [x0, x1] = [toNumber(a0, frame.dec0), toNumber(a1, frame.dec1)];
    const [b, q] = frame.inverted ? [x1, x0] : [x0, x1];
    return q + b * px;
  };
  // the network fee in the quote token (an ETH pair only), so it can be set against what the fees are worth
  const feeQuoteOf = (wei: bigint | undefined) => (wei != null && /^W?ETH$/.test(frame.base.symbol) ? toNumber(wei, 18) * priceAt(frame, live.tick) : null);
  // Collect and Compound touch only the fees, straight through the PositionManager (no Executor, no permission)
  const feesOnly = kind === "collect" || kind === "compound";
  const worth = feesOnly ? inQuote(live.fees0, live.fees1) : inQuote(live.amount0 + live.fees0, live.amount1 + live.fees1);
  const oneToken = payout === "quote" ? { sym: frame.quote.symbol, amt: worth } : payout === "base" ? { sym: frame.base.symbol, amt: worth / px } : null;

  // a position without rules needs only this one position; rules need approve-for-all (a re-range mints a new id)
  const approvedOne = useReadContract({
    address: live.chain.positionManager,
    abi: positionManagerAbi,
    functionName: "getApproved",
    args: [live.tokenId],
    chainId: live.chain.id,
    query: { enabled: !feesOnly && !live.executorApproved && !!live.owner },
  });
  const allowOne = rulesAtOpen.length === 0;
  const needsAllow = !feesOnly && !live.executorApproved && approvedOne.data?.toLowerCase() !== live.chain.executor.toLowerCase();
  const compound = kind === "compound" ? compoundCall(live) : null;
  // Compound also needs the fees to add up to some liquidity (a position out of range compounds only one side)
  const noFees = feesOnly && ((live.fees0 === 0n && live.fees1 === 0n) || (compound != null && compound.liquidity === 0n));
  const busy = phase.at === "allowing" || phase.at === "signing" || phase.at === "confirming";
  // payout codes (contracts/src/Types.sol): 0 both · 1 token0 · 2 token1; the quote is token0 when the frame is inverted
  const payoutCode = payout === "both" ? 0 : (payout === "quote") === frame.inverted ? 1 : 2;

  const recenterCall = { address: live.chain.executor, abi: executorAbi, functionName: "moveRange", args: [live.tokenId, next.lower, next.upper, true, slip, live.tick, MAX_DRIFT], chainId: live.chain.id } as const;
  const closeCall = { address: live.chain.executor, abi: executorAbi, functionName: "closePosition", args: [live.tokenId, payoutCode, slip, live.tick, MAX_DRIFT], chainId: live.chain.id } as const;
  const executorCall = moving ? recenterCall : closeCall;
  const collect = (to: Hex, deadline: bigint) =>
    ({
      address: live.chain.positionManager,
      abi: posmWriteAbi,
      functionName: "modifyLiquidities",
      args: [compound ? compound.data : collectCall(live, to), deadline],
      chainId: live.chain.id,
    }) as const;
  const fee = useNetworkFee(
    phase.at !== "idle" && phase.at !== "error" ? null : feesOnly ? (address && !noFees ? collect(address, FAR_DEADLINE) : null) : needsAllow || (moving && next.already) ? null : executorCall,
    address,
  );

  const feeQuote = feeQuoteOf(fee.data ?? undefined);

  const run = async () => {
    if (!address) return;
    setFrozen({ live, frame });
    try {
      await onChain(live.chain.id);
      if (needsAllow) {
        setPhase({ at: "allowing" });
        const h = allowOne
          ? await writeContract(wagmiConfig, { address: live.chain.positionManager, abi: positionManagerAbi, functionName: "approve", args: [live.chain.executor, live.tokenId], chainId: live.chain.id })
          : await writeContract(wagmiConfig, { address: live.chain.positionManager, abi: positionManagerAbi, functionName: "setApprovalForAll", args: [live.chain.executor, true], chainId: live.chain.id });
        await waitForTransactionReceipt(wagmiConfig, { hash: h, chainId: live.chain.id });
      }
      setPhase({ at: "signing" });
      const hash =
        feesOnly
          ? await writeContract(wagmiConfig, collect(address, deadlineIn(600)))
          : // the Executor catches some calls (the new position's subscription, a payout's swap): headroom, and never
            // less than an exit's gas for a one-token close
            moving
            ? await writeContract(wagmiConfig, { ...recenterCall, gas: await executorGas(recenterCall) })
            : await writeContract(wagmiConfig, { ...closeCall, gas: await executorGas(closeCall, payoutCode !== 0 ? ACTION_GAS[ACTION.EXIT]! + OWNER_CALL_OVERHEAD : 0n) });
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
      setFrozen(null);
      setPhase({ at: "error", text: explain(e) });
    }
  };

  const signing = isTestWallet(connector) ? "Signing with your test wallet…" : "Confirm in your wallet";
  const action = kind === "collect" ? "Collect" : kind === "compound" ? "Compound" : kind === "recenter" ? "Re-centre" : kind === "range" ? "Move the range" : "Close position";
  const done = phase.at === "done";
  const rulesLine = rulesAtOpen.length ? `${rulesAtOpen.length === 1 ? "Its rule" : `Its ${rulesAtOpen.length} rules`} (${rulesAtOpen.join(", ")})` : null;
  const one = rulesAtOpen.length === 1; // verb agreement: "its rule stops", "its 2 rules stop"
  // after a close: does anything else on this chain still use Tsuneni? If not, offer the way out (money.md)
  const othersHere = (account.data?.rules ?? []).filter(
    (r) => r.chainId === live.chain.id && r.executor.toLowerCase() === live.chain.executor.toLowerCase() && [1, 2, 3, 7].includes(r.status) && r.tokenId !== live.tokenId.toString(),
  ).length;
  // fees are often below a cent: show their real size instead of "0.00"
  const worthText = worth !== 0 && Math.abs(worth) < 0.01 ? amount(worth, 3) : quoteValue(worth);

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      {/* no focus jump on open: the ring on the first button read as already chosen (keyboard users tab in as usual) */}
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-[480px]" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{done ? doneTitles[kind] : titles[kind]}</DialogTitle>
          <DialogDescription>
            {done
              ? kind === "collect"
                ? "The fees are in your wallet. The position stays as it was."
                : kind === "compound"
                  ? "The fees are back in the position, earning in the same range."
                  : kind === "recenter"
                  ? "A new position, the same width, centred on the price."
                  : kind === "range"
                    ? "A new position in the range you set."
                    : "Everything came out to your wallet, fees included."
              : kind === "collect"
                ? "The fees it has earned go to your wallet. The position stays as it is."
                : kind === "compound"
                  ? "The fees it has earned go back into the position, in the same range. What doesn't fit at today's price comes to your wallet."
                  : kind === "recenter"
                  ? "A new position the same width, centred on the price, with one swap."
                  : kind === "range"
                    ? "A new position in the range you set, rebalanced with one swap. Its rules move with it."
                    : "Everything comes out to your wallet, fees included."}
          </DialogDescription>
        </DialogHeader>

        {phase.at === "done" ? (
          <div className="flex flex-col gap-2 rounded-md bg-up-soft p-4 text-sm">
            <p className="font-medium text-up">
              {kind === "collect" ? "In your wallet" : kind === "compound" ? `Added to #${live.tokenId}` : moving && phase.newId != null ? `Now #${phase.newId}` : "Paid out to your wallet"}
            </p>
            {(phase.back[0] > 0n || phase.back[1] > 0n) && (
              <ul className="flex flex-col gap-1">
                {moving && <li className="text-xs text-ink-2">Back in your wallet: what the swap couldn&apos;t fit in the new range</li>}
                {kind === "compound" && (
                  <li className="text-xs text-ink-2 num">
                    Added ≈ {units(live.fees0 > phase.back[0] ? live.fees0 - phase.back[0] : 0n, dec[0]!, 4)} {sym[0]} + {units(live.fees1 > phase.back[1] ? live.fees1 - phase.back[1] : 0n, dec[1]!, 4)} {sym[1]}. Back in your wallet: what didn&apos;t fit the range at today&apos;s price
                  </li>
                )}
                {kind === "close" && payout !== "both" && phase.back[0] > 0n && phase.back[1] > 0n && (
                  <li className="text-xs text-ink-2">The swap to one token filled only partly within {slip / 100}%, so the rest came as it was</li>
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
            {rulesLine && !feesOnly && (
              <p className="text-ink-2">{kind === "close" ? `${rulesLine} stopped.` : `${rulesLine} moved to #${phase.newId}.`}</p>
            )}
            {kind === "close" && account.data && othersHere === 0 && (
              <p className="text-ink-2">
                Nothing else on {live.chain.name} uses Tsuneni now. Take your gas budget back or revoke its permission in{" "}
                <Link href="/settings" className="text-signal underline-offset-2 hover:underline" onClick={onClose}>
                  Settings
                </Link>
                .
              </p>
            )}
            <a href={explorerTx(live.chain.id, phase.hash)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-signal hover:underline">
              <span className="font-mono">{shortHash(phase.hash)}</span> on {live.chain.name}&apos;s explorer
            </a>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {feesOnly && (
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
            {kind === "range" && (
              <div className="grid grid-cols-2 gap-3">
                <Field data-invalid={!!rangeError}>
                  <FieldLabel htmlFor="range-low">Low ({frame.quote.symbol})</FieldLabel>
                  <Input id="range-low" inputMode="decimal" value={lowStr} onChange={(e) => setLowStr(e.target.value)} disabled={busy} className="num" />
                </Field>
                <Field data-invalid={!!rangeError}>
                  <FieldLabel htmlFor="range-high">High ({frame.quote.symbol})</FieldLabel>
                  <Input id="range-high" inputMode="decimal" value={highStr} onChange={(e) => setHighStr(e.target.value)} disabled={busy} className="num" />
                </Field>
                <p className={`col-span-2 text-xs ${rangeError ? "text-down" : "text-ink-3"}`}>
                  {rangeError ?? `${frame.base.symbol} is ${fmtPrice(px)} now. The ends snap to the pool's spacing.`}
                </p>
              </div>
            )}
            {moving && !rangeError && (
              <div className="flex flex-col gap-4 rounded-lg border p-4">
                {next.already ? (
                  <p className="text-sm text-ink-2">{kind === "range" ? "That's the range it has now · nothing to move." : "Already centred on the price · nothing to move."}</p>
                ) : (
                  <>
                    <WatchLine
                      low={low}
                      high={high}
                      price={px}
                      size="full"
                      notches={[
                        { price: nowLow, kind: "keep", label: "now" },
                        { price: nowHigh, kind: "keep", label: "now" },
                      ]}
                    />
                    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                      <dt className="text-ink-3">Now</dt>
                      <dd className="num">
                        {fmtPrice(nowLow)} – {fmtPrice(nowHigh)} {frame.quote.symbol}
                      </dd>
                      <dt className="text-ink-3">After</dt>
                      <dd className="num">
                        {fmtPrice(low)} – {fmtPrice(high)} {frame.quote.symbol}
                      </dd>
                      <dt className="text-ink-3">Takes out</dt>
                      <dd className="num">
                        ≈ {units(live.amount0 + live.fees0, dec[0]!, 6)} {sym[0]} + {units(live.amount1 + live.fees1, dec[1]!, 6)} {sym[1]}
                      </dd>
                    </dl>
                    <p className="text-sm text-ink-2">One swap of about half the position, within the slippage below; what doesn&apos;t fit comes back to your wallet.</p>
                  </>
                )}
              </div>
            )}
            {kind === "close" && (
              <>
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
                <ul className="flex flex-col gap-2 rounded-lg border p-4 text-sm">
                  {oneToken ? (
                    <>
                      <li className="flex items-center gap-2">
                        <TokenLogo token={{ symbol: oneToken.sym, logo: "" }} size={18} />
                        <span className="flex-1">{oneToken.sym}</span>
                        <span className="num">≈ {amount(oneToken.amt)}</span>
                      </li>
                      <li className="text-xs text-ink-2">
                        At least {amount(oneToken.amt * (1 - slip / 10_000))} {oneToken.sym}; if the swap can&apos;t fill within {slip / 100}%, the rest comes as it is
                      </li>
                    </>
                  ) : (
                    [0, 1].map((i) => (
                      <li key={i} className="flex items-center gap-2">
                        <TokenLogo token={{ symbol: sym[i]!, logo: "" }} size={18} />
                        <span className="flex-1">{sym[i]}</span>
                        <span className="num">≈ {units(i === 0 ? live.amount0 + live.fees0 : live.amount1 + live.fees1, dec[i]!, 6)}</span>
                      </li>
                    ))
                  )}
                </ul>
              </>
            )}
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-ink-3">Position</dt>
              <dd className="num">
                #{live.tokenId.toString()} · {live.chain.name}
              </dd>
              {!(moving && next.already) && (
                <>
                  <dt className="text-ink-3">{feesOnly ? "Worth" : "Value"}</dt>
                  <dd className="num">
                    ≈ {worthText} <Unit symbol={frame.quote.symbol} logo={frame.quote.logo} size={13} />
                    {!feesOnly && <span className="text-ink-3"> · fees included</span>}
                  </dd>
                </>
              )}
              {rulesLine && !feesOnly && (
                <>
                  <dt className="text-ink-3">Rules</dt>
                  <dd>{kind === "close" ? `${rulesLine} ${one ? "stops" : "stop"}` : `${rulesLine} ${one ? "moves" : "move"} to the new position`}</dd>
                </>
              )}
              {(moving ? !next.already : kind === "close" && payout !== "both") && (
                <>
                  <dt className="self-center text-ink-3">Slippage</dt>
                  <dd>
                    <ToggleGroup type="single" variant="outline" size="sm" value={String(slip)} onValueChange={(v) => v && setSlip(Number(v))} aria-label="Slippage">
                      {SLIPPAGES.map((b) => (
                        <ToggleGroupItem key={b} value={String(b)} className="px-3 text-xs">
                          {b / 100}%
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  </dd>
                </>
              )}
              {!noFees && !(moving && next.already) && (
                <>
                  <dt className="text-ink-3">Network fee</dt>
                  <dd className="num">
                    {needsAllow ? "shown after the approval" : fee.data != null ? <>≈ {units(fee.data, 18, 2)} <Unit symbol="ETH" size={13} /></> : fee.isError ? "can't estimate right now" : "…"}
                    {feeQuote != null && <span className="text-ink-3"> · ≈ {feeQuote < 0.01 ? amount(feeQuote, 2) : quoteValue(feeQuote)} <Unit symbol={frame.quote.symbol} logo={frame.quote.logo} size={13} /></span>}
                  </dd>
                </>
              )}
            </dl>
            {feesOnly && !noFees && feeQuote != null && feeQuote > worth && (
              <p className="text-sm text-wait">The network fee is more than these fees are worth: waiting for more fees costs less.</p>
            )}
            {needsAllow && (
              <p className="text-sm text-ink-2">
                {allowOne
                  ? `First, one approval: Tsuneni may move #${live.tokenId} for you. It covers this position only.`
                  : `First, one approval: Tsuneni may act on your positions on ${live.chain.name}, which their rules need. You can revoke it in Settings.`}
              </p>
            )}
            {noFees && (
              <p className="text-sm text-ink-2">
                {kind === "compound" && (live.fees0 > 0n || live.fees1 > 0n)
                  ? "These fees are too small to add any liquidity at today's price. Wait for more, or take them with Manage → Collect fees."
                  : `No fees to ${kind === "compound" ? "compound" : "collect"} right now.`}
              </p>
            )}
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
            moving && phase.newId != null ? (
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
            ) : kind === "close" && address ? (
              <>
                <Button variant="outline" onClick={onClose}>
                  Done
                </Button>
                <Button asChild>
                  <Link
                    href={`/account/${address}`}
                    onClick={(e) => {
                      e.preventDefault();
                      router.push(`/account/${address}`);
                      onClose();
                    }}
                  >
                    Your portfolio <ArrowRightIcon data-icon="inline-end" />
                  </Link>
                </Button>
              </>
            ) : (
              <Button onClick={onClose}>Done</Button>
            )
          ) : (
            <>
            <Button variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={run} disabled={busy || noFees || (moving && next.already) || !!rangeError} variant={kind === "close" ? "destructive" : "default"}>
              {busy && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
              {phase.at === "allowing" ? "Allowing…" : phase.at === "signing" ? signing : phase.at === "confirming" ? "Confirming…" : phase.at === "error" ? "Try again" : needsAllow ? `Allow, then ${action.toLowerCase()}` : action}
            </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The owner's Manage menu on a position. */
/** The owner's menu on a position. `onMovePrice` (Testnet) adds the test tool that moves the pool's price, in its own
 *  group so it stays out of the real actions. */
export function PositionActions({ onPick, onLiquidity, onMovePrice }: { onPick: (k: ManageKind) => void; onLiquidity: (k: "add" | "remove") => void; onMovePrice?: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">
          Manage <ChevronDownIcon data-icon="inline-end" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={() => onLiquidity("add")}>
            <PlusCircleIcon /> Add liquidity
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onLiquidity("remove")}>
            <MinusCircleIcon /> Remove part
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onPick("collect")}>
            <HandCoinsIcon /> Collect fees
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onPick("compound")}>
            <RefreshCcwIcon /> Compound fees
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onPick("recenter")}>
            <CrosshairIcon /> Re-centre the range
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onPick("range")}>
            <MoveHorizontalIcon /> Move the range
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => onPick("close")} className="text-down">
          <XCircleIcon /> Close the position
        </DropdownMenuItem>
        {onMovePrice && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel className="label-micro">Testnet</DropdownMenuLabel>
              <DropdownMenuItem onSelect={onMovePrice}>
                <ArrowDownUpIcon /> Move the price
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
