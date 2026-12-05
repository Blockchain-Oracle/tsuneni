"use client";
// Hedge on Hyperliquid, on a Mainnet ETH/USDC position's page, drawn as one of the position's rules (RuleCard's grammar:
// glyph, name, state, one line of figures, actions under ⋯). The ETH the position holds is held short from the owner's
// own HyperAccount and resized by the Watcher about a second after the pool's price leaves a band. Setting it up is
// three steps on HyperEVM; the fine print lives on the docs' hedge page. One hedge per wallet: a re-range makes a new
// position, and the card on it offers to move the hedge there.

import { hedgeExecutorAbi } from "@tsuneni/shared/abis/hedgeExecutor";
import { hyperAccountAbi } from "@tsuneni/shared/abis/hyperAccount";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowUpDownIcon, CheckIcon, CopyIcon, ExternalLinkIcon, Loader2Icon, MoreHorizontalIcon, PauseIcon, PlayIcon, PlusIcon, RefreshCwIcon, XIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { type Address, type Hex, concat, encodeAbiParameters, erc20Abi, formatUnits, parseAbiParameters, parseEther, parseUnits, toHex, zeroAddress } from "viem";
import { useAccount, useBalance, useReadContract } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { DotParts } from "@/components/marks/dot-parts";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { StatusChip } from "@/components/marks/status-chip";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Slider } from "@/components/ui/slider";
import { TokenLogo, TokenPair } from "@/components/marks/token-pair";
import { StepDot } from "@/features/position/add-rule/sign-step";
import { Choices } from "@/features/ticket/choices";
import { Details } from "@/features/ticket/outcome";
import { card } from "@/features/ticket/price-card";
import { txError } from "@/lib/tx-error";
import type { LivePosition } from "@/lib/chain";
import { keepUnits, shortHash } from "@/lib/format";
import { cn } from "@/lib/utils";
import { onChain, wagmiConfig } from "@/lib/wagmi";
import { DOCS_URL, IS_TESTNET } from "@/modes/testnet";
import { HYPER, bandTicks, ethHeld, ethMax, hedgeable, toSz, useEthMark, useHedge, useMargin } from "./hedge";

const depositAbi = [{ type: "function", name: "depositFor", stateMutability: "nonpayable", inputs: [{ name: "recipient", type: "address" }, { name: "amount", type: "uint256" }, { name: "destinationDex", type: "uint32" }], outputs: [] }] as const;
const PERP_DEX = 0; // Hyperliquid's main perp dex (spot is 2^32 − 1)
const ACTIVE = 1;
const PAUSED = 2;
const COMPLETED = 4;
/** An ETH size as dollars at Hyperliquid's mark ("$531 of ETH"), or in ETH while the mark loads. */
const ofEth = (eth: number, mark: number | null | undefined) => (mark ? `${usd(eth * mark)} of ETH` : `${eth.toFixed(4)} ETH`);
const usd = (x: number) => `$${x.toLocaleString("en-GB", { maximumFractionDigits: x < 100 ? 2 : 0, minimumFractionDigits: x < 100 ? 2 : 0 })}`;

/** The position page's hedge card: nothing unless this is the owner's Mainnet ETH/USDC position on Base or Unichain. */
export function HedgeCard({ live }: { live: LivePosition }) {
  const { address } = useAccount();
  const mine = !!address && live.owner?.toLowerCase() === address.toLowerCase();
  if (IS_TESTNET || !mine || !hedgeable(live.chain.id, live.poolKey.currency0)) return null;
  return <HedgeCardBody live={live} owner={address!} />;
}

export function HedgeCardBody({ live, owner }: { live: LivePosition; owner: Address }) {
  const h = useHedge(owner);
  const m = useMargin(h.data?.account);
  const mark = useEthMark();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const qc = useQueryClient();

  const held = ethHeld(live.liquidity, live.tickLower, live.tickUpper, live.tick);
  const st = h.data?.state;
  const live_ = st && (st.status === ACTIVE || st.status === PAUSED);
  const here = live_ && h.data?.tokenId === live.tokenId;
  const elsewhere = live_ && !here;

  // every write here is one transaction on HyperEVM, then the hedge and Hyperliquid's view are read again
  const send = async (label: string, write: () => Promise<Hex>) => {
    setBusy(label);
    setError(null);
    try {
      await onChain(HYPER.chainId);
      const hash = await write();
      const r = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: HYPER.chainId });
      if (r.status !== "success") throw new Error("The transaction reverted on HyperEVM.");
      void qc.invalidateQueries({ queryKey: ["hedge"] });
      void qc.invalidateQueries({ queryKey: ["hl-margin"] });
    } catch (e) {
      setError(hyperError(e));
    } finally {
      setBusy(null);
    }
  };
  const call = (label: string, functionName: "resync" | "setActive" | "closeHedge", args: readonly unknown[]) =>
    send(label, () => writeContract(wagmiConfig, { address: HYPER.hedgeExecutor, abi: hedgeExecutorAbi, functionName, args: args as never, chainId: HYPER.chainId }));
  const topUp = () => send("topup", () => writeContract(wagmiConfig, { address: HYPER.hedgeExecutor, abi: hedgeExecutorAbi, functionName: "topUp", value: parseEther("0.05"), chainId: HYPER.chainId }));
  // the account's free USDC to the owner's own Hyperliquid address: HyperCore's send asset (action 13) from the main perp
  // dex to the same dex, token 0 = USDC (8 decimals on HyperCore); only the owner can call `act`
  const withdrawable = m.data?.withdrawable ?? 0;
  // Hyperliquid takes 1 USDC on a first send to an address it hasn't seen: keep it back, or the send fails quietly
  const sendable = Math.max(0, withdrawable - 1);
  const withdraw = () =>
    send("withdraw", () => {
      const wei = parseUnits((Math.floor(sendable * 1e6) / 1e6).toFixed(6), 8);
      const action = concat(["0x01", toHex(13, { size: 3 }), encodeAbiParameters(parseAbiParameters("address, address, uint32, uint32, uint64, uint64"), [owner, zeroAddress, 0, 0, 0n, wei])]);
      return writeContract(wagmiConfig, { address: h.data!.account!, abi: hyperAccountAbi, functionName: "act", args: [action], chainId: HYPER.chainId });
    });
  const leftOpen = !live_ && st?.status === COMPLETED && !!m.data && Math.abs(m.data.szi) > 0;

  const p = h.data?.params;
  const hyperLink = h.data?.account && (
    <a href={`https://app.hyperliquid.xyz/explorer/address/${h.data.account}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-foreground">
      On <HyperMark /> Hyperliquid <ExternalLinkIcon className="size-3" aria-hidden />
    </a>
  );
  // a closed position keeps its card only while its hedge (or what's left of the short) is still there
  if (live.liquidity === 0n && !here && !leftOpen) return null;
  const lowFuel = (here || elsewhere) && !!h.data && h.data.budget < parseEther("0.005");

  // the rules' own card: glyph, name, state, one line of figures, actions under ⋯ (position-screen.tsx RuleCard)
  return (
    <section aria-label="Hedge on Hyperliquid" className="rounded-lg border bg-card p-4">
      <div className="flex items-start gap-3">
        <RuleGlyph kind="hedge" className="mt-0.5 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-medium">
              Hedge on <HyperMark /> Hyperliquid
            </span>
            {here ? (
              <span className="flex items-center gap-1">
                <StatusChip tone={st!.status === PAUSED ? "muted" : "signal"} live={st!.status !== PAUSED}>
                  {st!.status === PAUSED ? "Paused" : "Hedging"}
                </StatusChip>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label="Hedge: more" disabled={!!busy}>
                      {busy ? <Loader2Icon className="animate-spin" /> : <MoreHorizontalIcon />}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    <DropdownMenuItem onSelect={() => call("resync", "resync", [h.data!.id!])}>
                      <RefreshCwIcon /> Re-check now
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => call("pause", "setActive", [h.data!.id!, st!.status === PAUSED])}>
                      {st!.status === PAUSED ? <PlayIcon /> : <PauseIcon />} {st!.status === PAUSED ? "Resume" : "Pause"}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={topUp}>
                      <PlusIcon /> Top up 0.05 HYPE
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={() => call("close", "closeHedge", [h.data!.id!])}>
                      <XIcon /> Close the short
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </span>
            ) : (
              !h.isLoading &&
              !leftOpen && (
                <Button size="xs" variant={elsewhere ? "default" : "outline"} onClick={() => setOpen(true)}>
                  {elsewhere ? "Move it here" : "Set up"}
                </Button>
              )
            )}
          </div>

          {h.isLoading ? (
            <Skeleton className="mt-1.5 h-4 w-48" />
          ) : here ? (
            <>
              <p className="mt-0.5 text-sm text-ink-2 num">
                {m.data ? keepUnits(`Short ${ofEth(Math.abs(m.data.szi), mark.data)} · ${st!.status === PAUSED ? "paused, not adjusting" : `adjusts at ${usd(tickPrice(st!.below))} or ${usd(tickPrice(st!.above))}`}`) : "…"}
              </p>
              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-3 num">
                {m.data && <span>{Math.abs(m.data.szi).toFixed(4)} ETH</span>}
                {m.data && <span>margin {usd(m.data.value)}</span>}
                {m.data?.liqPx ? <span>liquidation {usd(m.data.liqPx)}</span> : null}
                {m.data && p && Math.abs(Math.abs(m.data.szi) - Number(p.hedged) / 10 ** HYPE_SZ) >= 0.0002 && <span className="text-wait">aims for {ofEth(Number(p.hedged) / 10 ** HYPE_SZ, mark.data)}</span>}
                {hyperLink}
              </div>
            </>
          ) : elsewhere ? (
            <p className="mt-0.5 text-sm text-ink-2">
              Follows{" "}
              <Link href={`/positions/v4/${live.chain.key}/${String(h.data!.tokenId ?? "")}`} className="underline decoration-neutral3 underline-offset-2 hover:text-foreground">
                #{String(h.data!.tokenId ?? "?")}
              </Link>
              , before its re-range
            </p>
          ) : leftOpen ? (
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-ink-2 num">
              {keepUnits(`${ofEth(Math.abs(m.data!.szi), mark.data)} still short`)}
              <button type="button" disabled={!!busy} className="text-signal-ink hover:underline" onClick={() => call("close", "closeHedge", [h.data!.id!])}>
                {busy === "close" ? "Closing…" : "Close again"}
              </button>
            </p>
          ) : (
            <p className="mt-0.5 text-sm text-ink-2 num">{keepUnits(`Short the ${ofEth(Number(formatUnits(held, 18)), mark.data)} it holds, adjusted as ETH moves`)}</p>
          )}

          {/* money left in the account once nothing is hedged: back to the owner's own Hyperliquid address */}
          {!here && !elsewhere && !leftOpen && h.data?.account && sendable >= 1 && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-3 num">
              <span>{usd(sendable)} free</span>
              <button type="button" disabled={!!busy} className="text-signal-ink hover:underline" onClick={withdraw}>
                {busy === "withdraw" ? "Withdrawing…" : "Withdraw"}
              </button>
              {hyperLink}
            </div>
          )}
          {lowFuel && (
            <p className="mt-1.5 text-xs text-critical num">
              {keepUnits(`Gas budget ${Number(formatUnits(h.data!.budget, 18)).toFixed(4)} HYPE`)} ·{" "}
              <button type="button" disabled={!!busy} className="hover:underline" onClick={topUp}>
                Top up
              </button>
            </p>
          )}
          {error && <p className="mt-1.5 text-xs text-critical">{error}</p>}
        </div>
      </div>
      {open && <HedgeDialog live={live} owner={owner} mark={mark.data ?? null} move={!!elsewhere} hedgeId={h.data?.id ?? null} fromTokenId={h.data?.tokenId ?? null} account={h.data?.account ?? null} onClose={() => setOpen(false)} />}
    </section>
  );
}

/** Hyperliquid's own mark, beside its name wherever the name shows. */
export function HyperMark({ size = 14 }: { size?: number }) {
  return <Image src="/logos/hype.png" alt="" width={size} height={size} className="inline-block shrink-0 rounded-[3px]" style={{ width: size, height: size }} />;
}

const HYPE_SZ = HYPER.szDecimals;

/** A pool tick as ETH's price in USDC (ETH is currency0, 18 decimals; USDC currency1, 6). */
const tickPrice = (tick: number) => 1.0001 ** tick * 1e12;
/** Hyperliquid's maintenance margin on ETH: half the initial margin at its 25× most, so 2% of the short's value. */
const MAINT = 1 / (2 * 25);
/** Where a short of `size` ETH at `px`, backed by `margin` USDC (cross), is liquidated (Hyperliquid's formula, side −1). */
const liqShort = (px: number, size: number, margin: number) => px + (margin - MAINT * size * px) / size / (1 + MAINT);
const BANDS = [1, 2, 5] as const;
const BUDGET = parseEther("0.05");
const fmtEth = (x: number) => `${x.toFixed(4)} ETH`;
const trimEth = (x: number) => x.toFixed(4).replace(/\.?0+$/, "");
const fmtLev = (x: number) => `${x < 10 ? x.toFixed(1) : Math.round(x)}×`;
/** A HyperEVM write's failure in plain words; the gas there is HYPE, not ETH. */
const hyperError = (e: unknown) => (/insufficient funds|exceeds the balance/i.test(String(e)) ? "Not enough HYPE on HyperEVM for this and its network fee. Nothing changed." : txError(e, "Nothing changed."));

type StepKey = "account" | "margin" | "hedge";
const STEPS: { k: StepKey; title: string }[] = [
  { k: "account", title: "Account" },
  { k: "margin", title: "Margin" },
  { k: "hedge", title: "Short" },
];

/**
 * The hedge's ticket, in an exchange's short-order grammar: the short's size in dollars (its ETH under it, a slider
 * over the ETH the position holds), the margin behind it with leverage and liquidation, when it adjusts with the
 * prices it adjusts at, the fine print folded, and one button that walks the three HyperEVM transactions (open the
 * account, deposit, short). Each step reads as done from the chain, so the ticket can be left and reopened.
 */
export function HedgeDialog({
  live,
  owner,
  mark,
  move,
  hedgeId,
  fromTokenId,
  account,
  onClose,
}: {
  live: LivePosition;
  owner: Address;
  mark: number | null;
  move: boolean;
  hedgeId: bigint | null;
  /** the position the hedge follows today, when it is moving here */
  fromTokenId?: bigint | null;
  account: Address | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const m = useMargin(account);
  const h = useHedge(owner);
  const usdcBal = useBalance({ address: owner, token: HYPER.usdc, chainId: HYPER.chainId });
  const hype = useBalance({ address: owner, chainId: HYPER.chainId });
  const allowance = useReadContract({ address: HYPER.usdc, abi: erc20Abi, functionName: "allowance", args: [owner, HYPER.depositWallet], chainId: HYPER.chainId, query: { enabled: !!account } });

  const [pct, setPct] = useState(100);
  const [usdText, setUsdText] = useState<string | null>(null);
  // the size is typed in dollars or in ETH, switched under the field as a swap box does; the other shows under it
  const [unit, setUnit] = useState<"usd" | "eth">("usd");
  const [marginText, setMarginText] = useState<string | null>(null);
  const [band, setBand] = useState<(typeof BANDS)[number]>(2);
  const [busy, setBusy] = useState<{ k: StepKey; at: "sign" | "wait" } | null>(null);
  const [sent, setSent] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [done, setDone] = useState<Hex | null>(null);

  // ETH's price: Hyperliquid's mark, or the pool's own while the mark loads
  const px = mark ?? tickPrice(live.tick);
  const held = ethHeld(live.liquidity, live.tickLower, live.tickUpper, live.tick);
  const most = ethMax(live.liquidity, live.tickLower, live.tickUpper);
  const heldEth = Number(formatUnits(held, 18));
  const heldUsd = heldEth * px;
  const base = live.chain.tokens.find((t) => t.address.toLowerCase() === live.poolKey.currency0.toLowerCase());
  const quote = live.chain.tokens.find((t) => t.address.toLowerCase() === live.poolKey.currency1.toLowerCase());
  const lowPx = tickPrice(live.tickLower);

  // the size: typed in dollars, kept as a share of the ETH the position holds (the contract's ratio)
  const ratioBps = Math.max(1, Math.min(10_000, Math.round(pct * 100)));
  const shortNow = (held * BigInt(ratioBps)) / 10_000n;
  const shortMost = (most * BigInt(ratioBps)) / 10_000n;
  const shortEth = Number(formatUnits(shortNow, 18));
  const mostEth = Number(formatUnits(shortMost, 18));
  const shortUsd = shortEth * px;
  const mostUsd = mostEth * px;
  // the cap the account enforces: everything the position could ever hold at this share, plus a tenth (0.0001 ETH units)
  const maxSz = (toSz(shortMost) * 11n) / 10n + 1n;
  const typed = usdText != null ? Number(usdText || "0") : null;
  const typedUsd = typed == null ? null : unit === "usd" ? typed : typed * px;
  const sizeError =
    heldUsd === 0
      ? null
      : typedUsd != null && typedUsd > heldUsd + 0.5
        ? unit === "usd"
          ? `More than the ${usd(heldUsd)} of ETH it holds`
          : `More than the ${fmtEth(heldEth)} it holds`
        : pct === 0 || typedUsd === 0
          ? "Enter a size"
          : shortUsd < 10
            ? "Hyperliquid's smallest order is $10"
            : null;
  const typeUsd = (t: string) => {
    const c = t.replace(/[^0-9.]/g, "");
    setUsdText(c);
    const n = Number(c);
    const inUsd = unit === "usd" ? n : n * px;
    if (heldUsd > 0 && Number.isFinite(inUsd)) setPct(Math.min(100, Math.max(0, (inUsd / heldUsd) * 100)));
  };
  const flip = () => {
    setUsdText(null);
    setUnit((u) => (u === "usd" ? "eth" : "usd"));
  };
  const slide = (p: number) => {
    setUsdText(null);
    setPct(Math.max(0, Math.min(100, p)));
  };

  // the margin: what's in the account (or deposited here and not yet seen by Hyperliquid), and what to add
  const inAccount = Math.max(m.data?.value ?? 0, sent);
  const need = Math.max(11, Math.ceil(mostUsd / 20));
  const suggested = Math.max(0, Math.ceil(Math.max(need, mostUsd * 0.5) - inAccount));
  const addText = marginText ?? (suggested > 0 ? String(suggested) : "");
  const add = Number(addText) || 0;
  const total = inAccount + add;
  const usdcAvbl = usdcBal.data ? Number(formatUnits(usdcBal.data.value, 6)) : null;
  const marginError = usdcAvbl != null && add > usdcAvbl + 1e-9 ? `More than your ${usdcAvbl.toFixed(2)} USDC on HyperEVM` : total < need ? `At least ${usd(need)} keeps the largest short under 20×` : null;
  const lev = total > 0 ? shortUsd / total : null;
  const levMost = total > 0 ? mostUsd / total : null;
  const liq = shortEth > 0 && total > 0 ? liqShort(px, shortEth, total) : null;

  // when it adjusts: the pool's price leaving a band around today's tick; the short then matches what the position holds
  const bt = bandTicks(band);
  const at = (tick: number) => {
    const e = Number(formatUnits((ethHeld(live.liquidity, live.tickLower, live.tickUpper, tick) * BigInt(ratioBps)) / 10_000n, 18));
    return { px: tickPrice(tick), eth: e };
  };
  const down = at(live.tick - bt);
  const up = at(live.tick + bt);

  const step: StepKey = move ? "hedge" : !account ? "account" : add > 0 ? "margin" : "hedge";
  const stepAt = STEPS.findIndex((x) => x.k === step);
  const hypeNeed = step === "hedge" && !move ? 0.052 : 0.002;
  const hypeHave = hype.data ? Number(formatUnits(hype.data.value, 18)) : null;
  const lowHype = hypeHave != null && hypeHave < hypeNeed;

  const run = async (k: StepKey) => {
    setBusy({ k, at: "sign" });
    setError(null);
    try {
      await onChain(HYPER.chainId);
      let hash: Hex;
      if (k === "account") {
        hash = await writeContract(wagmiConfig, { address: HYPER.hedgeExecutor, abi: hedgeExecutorAbi, functionName: "openAccount", args: [HYPER.ethPerp, maxSz * 10n ** BigInt(8 - HYPER.szDecimals)], chainId: HYPER.chainId });
      } else if (k === "margin") {
        const amt = parseUnits(String(add), 6);
        if ((allowance.data ?? 0n) < amt) {
          const a = await writeContract(wagmiConfig, { address: HYPER.usdc, abi: erc20Abi, functionName: "approve", args: [HYPER.depositWallet, amt], chainId: HYPER.chainId });
          setBusy({ k, at: "wait" });
          await waitForTransactionReceipt(wagmiConfig, { hash: a, chainId: HYPER.chainId });
          setBusy({ k, at: "sign" });
        }
        hash = await writeContract(wagmiConfig, { address: HYPER.depositWallet, abi: depositAbi, functionName: "depositFor", args: [account!, amt, PERP_DEX], chainId: HYPER.chainId });
      } else if (move && hedgeId) {
        hash = await writeContract(wagmiConfig, { address: HYPER.hedgeExecutor, abi: hedgeExecutorAbi, functionName: "updateHedge", args: [hedgeId, live.liquidity, live.tickLower, live.tickUpper, live.tokenId, live.tick], chainId: HYPER.chainId });
      } else {
        hash = await writeContract(wagmiConfig, {
          address: HYPER.hedgeExecutor,
          abi: hedgeExecutorAbi,
          functionName: "createHedge",
          args: [
            {
              asset: HYPER.ethPerp,
              tokenDecimals: 18,
              hedgeToken0: true,
              ratioBps,
              slippageBps: 50,
              band: bt,
              liquidity: live.liquidity,
              lower: live.tickLower,
              upper: live.tickUpper,
              tokenId: live.tokenId,
              maxSz,
              maxPerDay: 96,
              interval: 60,
              expiresAt: 0,
              triggerChainId: BigInt(live.chain.id),
              triggerPool: live.poolId,
              tick: live.tick,
            },
          ],
          value: BUDGET,
          chainId: HYPER.chainId,
        });
      }
      setBusy({ k, at: "wait" });
      const rc = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: HYPER.chainId });
      if (rc.status !== "success") throw new Error("The transaction reverted on HyperEVM.");
      if (k === "margin") {
        setSent(inAccount + add);
        setMarginText("");
      }
      if (k === "hedge") setDone(hash);
      void qc.invalidateQueries({ queryKey: ["hedge"] });
      void qc.invalidateQueries({ queryKey: ["hl-margin"] });
      void allowance.refetch();
      void usdcBal.refetch();
      void hype.refetch();
    } catch (e) {
      setError(hyperError(e));
    } finally {
      setBusy(null);
    }
  };

  const label = busy
    ? busy.at === "sign"
      ? "Confirm in your wallet"
      : "Confirming on HyperEVM…"
    : move
      ? "Move it here"
      : step === "account"
        ? "Open account"
        : step === "margin"
          ? keepUnits(`Deposit ${add.toLocaleString("en-GB")} USDC`)
          : unit === "eth"
            ? keepUnits(`Short ${trimEth(shortEth)} ETH`)
            : keepUnits(`Short ${usd(shortUsd)} of ETH`);
  const shorting = step === "hedge" && !move;
  const blocked = !busy && (move ? false : step === "account" ? !!sizeError : step === "margin" ? !!marginError : !!sizeError || !!marginError);
  const oldShort = m.data ? Math.abs(m.data.szi) : null;
  const moveRatio = h.data?.params?.ratioBps ?? 10_000;
  const moveTo = Number(formatUnits((held * BigInt(moveRatio)) / 10_000n, 18));

  const row = "flex items-baseline justify-between gap-3";

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      {/* no field takes focus on open: a phone's keyboard would cover the ticket */}
      <DialogContent className="gap-3 sm:max-w-[440px]" onOpenAutoFocus={(e) => e.preventDefault()}>
        {/* what is shorted (ETH, on Hyperliquid) and what it hedges (this position), said once, in the title */}
        <DialogHeader className="gap-1">
          <DialogTitle className="flex items-center gap-2">
            {move ? (
              "Move the hedge"
            ) : (
              <>
                Short ETH on <HyperMark size={18} /> Hyperliquid
              </>
            )}
          </DialogTitle>
          <DialogDescription asChild>
            <div className="num flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span className="text-neutral2">Hedges</span>
              <span className="inline-flex items-center gap-1.5 text-neutral1">
                <TokenPair base={base} quote={quote} chain={live.chain} size={16} />
                {base?.symbol ?? "ETH"}/{quote?.symbol ?? "USDC"} #{String(live.tokenId)}
              </span>
              <DotParts
                parts={[keepUnits(`ETH ${usd(px)}`), "How it works"]}
                render={(part) =>
                  part === "How it works" ? (
                    <a href={`${DOCS_URL}/docs/guide/hedge`} target="_blank" rel="noreferrer" className="text-signal-ink hover:underline">
                      {part}
                    </a>
                  ) : (
                    part
                  )
                }
              />
            </div>
          </DialogDescription>
        </DialogHeader>

        {done ? (
          <Alert>
            <CheckIcon />
            <AlertDescription className="flex flex-col gap-1">
              <span>Hedging. The first order lands on Hyperliquid in about a second.</span>
              <a href={`${HYPER.explorer}/tx/${done}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-signal-ink hover:underline">
                {shortHash(done)} on HyperEVM <ExternalLinkIcon className="size-3.5" aria-hidden />
              </a>
            </AlertDescription>
          </Alert>
        ) : move ? (
          <dl className={cn(card, "num gap-2 text-sm")}>
            <div className={row}>
              <dt className="text-neutral2">Position</dt>
              <dd className="text-right">
                {fromTokenId != null ? (
                  <Link href={`/positions/v4/${live.chain.key}/${fromTokenId}`} className="text-neutral2 underline decoration-neutral3 underline-offset-2 hover:text-neutral1">
                    #{String(fromTokenId)}
                  </Link>
                ) : (
                  "…"
                )}{" "}
                → #{String(live.tokenId)}
              </dd>
            </div>
            <div className={row}>
              <dt className="text-neutral2">Short</dt>
              <dd className="text-right">
                {oldShort != null && <span className="text-neutral2">{usd(oldShort * px)} → </span>}
                {usd(moveTo * px)}
                <span className="text-neutral2"> · {fmtEth(moveTo)}</span>
              </dd>
            </div>
          </dl>
        ) : (
          <>
            {/* the size: dollars typed, its ETH and its share of what the position holds under it */}
            <div className={cn(card, "p-3", sizeError && usdText != null && "ring-1 ring-critical/60")}>
              <div className={row}>
                <span className="text-sm text-neutral2">Size</span>
                <span className="num text-xs text-neutral2">{keepUnits(`Position holds ${fmtEth(heldEth)}`)}</span>
              </div>
              <div className="flex items-center gap-1">
                {unit === "usd" && (
                  <span className={cn("num text-[32px] leading-10 font-[485]", heldUsd > 0 ? "text-neutral1" : "text-neutral3")} aria-hidden>
                    $
                  </span>
                )}
                <input
                  inputMode="decimal"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label={unit === "usd" ? "How much ETH to short, in US dollars" : "How much ETH to short, in ETH"}
                  value={usdText ?? (heldUsd > 0 && shortUsd > 0 ? (unit === "usd" ? String(Math.round(shortUsd)) : trimEth(shortEth)) : "")}
                  placeholder="0"
                  disabled={heldUsd === 0}
                  onChange={(e) => typeUsd(e.target.value)}
                  onBlur={() => setUsdText(null)}
                  className="num min-w-0 flex-1 bg-transparent text-[32px] leading-10 font-[485] text-neutral1 outline-none placeholder:text-neutral3"
                />
                <span className="flex shrink-0 items-center gap-1.5 rounded-full border border-surface3 bg-surface1 py-1 pr-3 pl-1 text-base font-[535] text-neutral1">
                  <TokenLogo token={{ symbol: "ETH", logo: "/logos/eth.png" }} size={22} /> ETH
                </span>
              </div>
              <div className="num min-h-5 text-sm text-neutral2">
                {sizeError && usdText != null ? (
                  <span className="text-critical">{sizeError}</span>
                ) : heldUsd === 0 ? (
                  "It holds no ETH now: the short opens as ETH falls into its range"
                ) : (
                  <span className="flex items-center gap-2">
                    <button type="button" onClick={flip} aria-label={unit === "usd" ? "Type the size in ETH" : "Type the size in dollars"} className="inline-flex items-center gap-1 rounded-md text-neutral1 outline-none hover:text-neutral1 focus-visible:ring-1 focus-visible:ring-neutral3">
                      {unit === "usd" ? fmtEth(shortEth) : usd(shortUsd)}
                      <ArrowUpDownIcon className="size-3.5 text-neutral2" aria-hidden />
                    </button>
                    <span>{keepUnits(`${Math.round(pct)}% of its ETH`)}</span>
                  </span>
                )}
              </div>
              <div className="mt-2 flex flex-col gap-1.5">
                <Slider value={[pct]} min={0} max={100} step={1} onValueChange={([p]) => slide(p ?? 0)} aria-label="Share of the ETH your position holds" />
                <div className="flex justify-between">
                  {[0, 25, 50, 75, 100].map((x) => (
                    <button key={x} type="button" onClick={() => slide(x)} className={cn("num text-xs text-neutral2 outline-none hover:text-neutral1 focus-visible:text-neutral1", Math.abs(pct - x) < 0.5 && "font-[535] text-neutral1")}>
                      {x}%
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* the margin behind it, on HyperEVM; the first deposit opens the account on Hyperliquid */}
            <div className={cn(card, "p-3", marginError && "ring-1 ring-critical/60")}>
              <div className={row}>
                <span className="text-sm text-neutral2">{inAccount > 0 ? "Add margin" : "Margin"}</span>
                <span className="num text-xs text-neutral2">
                  {inAccount > 0 && keepUnits(`${usd(inAccount)} in the account · `)}
                  {keepUnits(`Avbl ${usdcAvbl == null ? "…" : usdcAvbl.toLocaleString("en-GB", { maximumFractionDigits: 2 })} USDC`)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  inputMode="decimal"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="Margin to deposit, in USDC"
                  value={addText}
                  placeholder="0"
                  onChange={(e) => setMarginText(e.target.value.replace(/[^0-9.]/g, ""))}
                  className="num min-w-0 flex-1 bg-transparent text-[32px] leading-10 font-[485] text-neutral1 outline-none placeholder:text-neutral3"
                />
                <span className="flex shrink-0 items-center gap-1.5 rounded-full border border-surface3 bg-surface1 py-1 pr-3 pl-1 text-base font-[535] text-neutral1">
                  <TokenLogo token={{ symbol: "USDC", logo: "/logos/usdc.png" }} size={22} /> USDC
                </span>
              </div>
              {marginError && (
                <p className="num text-sm text-critical">
                  {marginError}
                  {account && usdcAvbl != null && add > usdcAvbl && (
                    <>
                      {", or send it to "}
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 font-mono text-neutral1 underline decoration-neutral3 underline-offset-2"
                        onClick={() => {
                          void navigator.clipboard.writeText(account);
                          setCopied(true);
                        }}
                      >
                        {shortHash(account)} {copied ? <CheckIcon className="size-3" /> : <CopyIcon className="size-3" />}
                      </button>
                      {" on Hyperliquid"}
                    </>
                  )}
                </p>
              )}
            </div>

            {/* what it comes to: when it adjusts, the leverage and where it would be liquidated */}
            <div className="flex flex-col gap-2 px-1">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-neutral2">Adjust as ETH moves</span>
                <Choices label="Adjust the short as ETH moves" value={band} options={BANDS.map((b) => ({ key: b, label: `±${b}%` }))} onPick={setBand} className="flex-nowrap" />
              </div>
              <dl className="num flex flex-col gap-1 text-sm">
                <div className={row}>
                  <dt className="text-neutral2">{keepUnits(`ETH at ${usd(down.px)}`)}</dt>
                  <dd>{keepUnits(`short ${usd(down.eth * down.px)}`)}</dd>
                </div>
                <div className={row}>
                  <dt className="text-neutral2">{keepUnits(`ETH at ${usd(up.px)}`)}</dt>
                  <dd>{keepUnits(`short ${usd(up.eth * up.px)}`)}</dd>
                </div>
                <div className={row}>
                  <dt className="text-neutral2">Leverage</dt>
                  <dd>{lev != null ? <>{fmtLev(lev)} <span className="text-neutral2">· {fmtLev(levMost!)} at most</span></> : "—"}</dd>
                </div>
                <div className={row}>
                  <dt className="text-neutral2">Liquidation</dt>
                  <dd>{liq ? <>{keepUnits(`ETH ${usd(liq)}`)} <span className="text-neutral2">· +{Math.round(((liq - px) / px) * 100)}%</span></> : "—"}</dd>
                </div>
              </dl>
            </div>

            <Details
              rows={[
                { label: "Short at most", value: keepUnits(`${usd(mostUsd)} · ${fmtEth(mostEth)}`), tip: `All ETH, once ETH is under the position's range (${usd(lowPx)}).` },
                { label: "Gas budget", value: "0.05 HYPE", tip: "Pays each adjustment's callback on HyperEVM. Top it up from the card; what's left is yours to withdraw." },
                { label: "Fills within", value: "0.5% of the mark", tip: "Each adjustment is an immediate-or-cancel order. What doesn't fill is ordered again at the next move." },
                { label: "Adjusts at most", value: "once a minute · 96 a day" },
                { label: "Size cap", value: fmtEth(Number(maxSz) / 10 ** HYPE_SZ), tip: "Your account refuses any order past this: the most ETH the position can hold at this share, plus a tenth." },
                {
                  label: "Your account",
                  value: account ? (
                    <a href={`https://app.hyperliquid.xyz/explorer/address/${account}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono hover:underline">
                      {shortHash(account)} <ExternalLinkIcon className="size-3" aria-hidden />
                    </a>
                  ) : (
                    "Opened in step 1"
                  ),
                  tip: "A contract on HyperEVM that only you can withdraw from. It is its own account on Hyperliquid; Tsuneni can only adjust this short.",
                },
              ]}
            />
          </>
        )}

        {!done && (
          <div className="sticky -bottom-4 -mx-4 -mb-4 flex flex-col gap-2.5 bg-surface1 px-4 pt-1 pb-4 before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-4 before:bg-linear-to-t before:from-surface1 before:to-transparent before:content-[''] sm:-mx-6 sm:px-6">
            {!move && (
              <ol className="flex items-center gap-2 text-xs" aria-label="Steps on HyperEVM">
                {STEPS.map((x, i) => (
                  <li key={x.k} className={cn("flex items-center gap-1.5", i < STEPS.length - 1 && "flex-1")}>
                    <StepDot state={i < stepAt ? "done" : busy?.k === x.k ? "active" : "todo"} n={i + 1} />
                    <span className={cn("whitespace-nowrap", i === stepAt ? "font-[535] text-neutral1" : "text-neutral2")}>{x.title}</span>
                    {i < STEPS.length - 1 && <span className="mx-1 h-px flex-1 bg-surface3" aria-hidden />}
                  </li>
                ))}
              </ol>
            )}
            {lowHype && !busy && (
              <div className="num text-xs text-critical">
                <DotParts
                  parts={[keepUnits(`Needs ${hypeNeed} HYPE on HyperEVM`), keepUnits(`you have ${hypeHave!.toFixed(3)}`), "Get HYPE"]}
                  render={(part) =>
                    part === "Get HYPE" ? (
                      <a href="https://app.hyperliquid.xyz/portfolio" target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline underline-offset-2">
                        Get HYPE <ExternalLinkIcon className="size-3" aria-hidden />
                      </a>
                    ) : (
                      part
                    )
                  }
                />
              </div>
            )}
            {error && <p className="text-xs text-critical">{error}</p>}
            <Button
              variant={shorting ? "default" : "signal"}
              disabled={!!busy || blocked || lowHype || (shorting && shortNow === 0n)}
              // a short in the sell colour, as an exchange's Open Short; a disabled one stays the quiet grey
              className={cn("h-12 w-full rounded-[16px] text-base font-[535]", shorting && "bg-critical text-white hover:bg-critical/90 dark:text-surface1 disabled:bg-surface3 disabled:text-neutral2 dark:disabled:text-neutral2")}
              onClick={() => run(step)}
            >
              {busy && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
              {label}
            </Button>
          </div>
        )}
        {done && (
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Done
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
