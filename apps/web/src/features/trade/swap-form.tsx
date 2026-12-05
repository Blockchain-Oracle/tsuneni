"use client";
// Trade · Swap: a market swap in this pool, now. Sell over Buy with a flip between them, a live quote every 4 s, the
// rate and the least you'll get at the slippage chosen, then Review → Swap. An ERC-20 in goes through Permit2: its
// one-time approval when short, then one signature that the router uses in the same transaction. Native ETH pays with
// the transaction itself. If the quote moves past the slippage between review and sending, it asks again.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownIcon, ArrowUpRightIcon, CheckCircle2Icon, Loader2Icon } from "lucide-react";
import { useState } from "react";
import { type Address, formatUnits, type Hex } from "viem";
import { useAccount } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { toast } from "sonner";
import { TokenLogo } from "@/components/marks/token-pair";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { usePoolPrice } from "@/features/data/hooks";
import { AmountCard, amountError, parseAmount } from "@/features/ticket/amount-card";
import { Details } from "@/features/ticket/outcome";
import { card } from "@/features/ticket/price-card";
import { isTestWallet, useWayIn } from "@/features/try/way-in";
import { amount as fmtAmount, price as fmtPrice, shortHash, units } from "@/lib/format";
import { approvePermit2, needsPermit2Approval } from "@/lib/permit2";
import { priceAt } from "@/lib/price";
import { revertName, txError } from "@/lib/tx-error";
import { onChain, wagmiConfig } from "@/lib/wagmi";
import { explorerTx, type Token } from "@/modes/testnet";
import { nowS } from "./save";
import { minOutOf, quote, signRouterPermit, swapCall } from "./swap";
import type { Pair } from "./pairs";
import { TicketBar } from "./ticket-button";
import { Choices } from "./ticket-parts";
import type { Side } from "./encode-order";
import { useShortfall } from "./shortfall";
import { useTokenBalance } from "./use-balance";

const SLIPPAGE = [10, 50, 100] as const; // 0.1 / 0.5 / 1 %
const DEADLINE_S = 20 * 60;
const isNative = (t: Token) => /^0x0{40}$/i.test(t.address);

type Phase =
  | { at: "idle" }
  | { at: "review"; minOut: bigint; quoted: bigint }
  | { at: "approving" }
  | { at: "signing" }
  | { at: "swapping" }
  | { at: "confirming"; hash: Hex }
  | { at: "done"; hash: Hex; got: string }
  | { at: "error"; text: string };

export function SwapForm({ pair, owner, side = "sell" }: { pair: Pair; owner: Address | undefined; side?: Side }) {
  const { chain, pool, frame } = pair;
  const qc = useQueryClient();
  const wayIn = useWayIn();
  const { connector } = useAccount();
  // selling the base (ETH) for the quote (USDC), or the other way
  // a link can open it on either side (Order's "Swap USDC for WETH" opens it buying)
  const [sellBase, setSellBase] = useState(side !== "buy");
  const tIn = sellBase ? frame.base : frame.quote;
  const tOut = sellBase ? frame.quote : frame.base;
  const zeroForOne = tIn.address.toLowerCase() === pool.key.currency0.toLowerCase();
  const [text, setText] = useState("");
  const [slip, setSlip] = useState<number>(50);
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const balance = useTokenBalance(chain.id, tIn, owner);
  const outBalance = useTokenBalance(chain.id, tOut, owner);
  const raw = parseAmount(text, tIn.decimals);
  const amtErr = raw > 0n ? amountError(raw, owner ? balance : undefined, tIn) : null;
  const short = useShortfall({ pair, token: tIn, need: raw, balance: owner ? balance : undefined, owner, testWallet: isTestWallet(connector), offerSwap: false });
  const slot = usePoolPrice(chain.id, pool.id);
  const market = slot.data ? priceAt(frame, slot.data.tick) : null;

  const q = useQuery({
    queryKey: ["quote", chain.id, pool.id, zeroForOne, raw.toString()],
    queryFn: () => quote(chain, pool.key, zeroForOne, raw),
    enabled: raw > 0n,
    refetchInterval: 4_000,
    retry: false,
  });
  const quoted = q.data;
  const thin = q.isError && revertName(q.error) === "UnexpectedRevertBytes";
  const minOut = quoted != null ? minOutOf(quoted, slip) : null;
  const outText = quoted != null ? fmtAmount(Number(formatUnits(quoted, tOut.decimals)), 6) : "";
  const inNum = raw > 0n ? Number(formatUnits(raw, tIn.decimals)) : 0;
  const outNum = quoted != null ? Number(formatUnits(quoted, tOut.decimals)) : 0;
  // the rate the quote gives, as base in quote; and how far it is from the pool's price (the trade's own impact)
  const rate = inNum && outNum ? (sellBase ? outNum / inNum : inNum / outNum) : null;
  const impact = rate && market ? ((sellBase ? market - rate : rate - market) / market) * 100 : null;
  const busy = phase.at === "approving" || phase.at === "signing" || phase.at === "swapping" || phase.at === "confirming";
  const review = phase.at === "review" ? phase : null;
  // the quote moved below what was reviewed: ask before sending
  const moved = review && quoted != null && quoted < review.minOut;

  const send = async () => {
    if (!owner || quoted == null || minOut == null) return;
    try {
      await onChain(chain.id);
      let permit;
      if (!isNative(tIn)) {
        if (await needsPermit2Approval(chain.id, owner, tIn.address, raw)) {
          setPhase({ at: "approving" });
          await approvePermit2(chain.id, tIn.address);
        }
        setPhase({ at: "signing" });
        permit = await signRouterPermit(chain, owner, tIn.address, raw);
      }
      setPhase({ at: "swapping" });
      const call = swapCall(chain, pool.key, zeroForOne, raw, minOut, nowS() + DEADLINE_S, permit);
      const hash = await writeContract(wagmiConfig, call);
      setPhase({ at: "confirming", hash });
      const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: chain.id });
      if (receipt.status !== "success") throw new Error("The swap reverted on-chain: the price moved past your slippage. Nothing was swapped.");
      const got = `${fmtAmount(inNum, 6)} ${tIn.symbol} for ≈ ${outText} ${tOut.symbol}`;
      setPhase({ at: "done", hash, got });
      toast.success("Swapped", { description: got });
      void qc.invalidateQueries({ queryKey: ["account"] });
      void qc.invalidateQueries({ queryKey: ["readContract"] });
      void qc.invalidateQueries({ queryKey: ["balance"] });
    } catch (e) {
      setPhase({ at: "error", text: txError(e, "Nothing was swapped.", "The price moved past your slippage.") });
    }
  };

  if (phase.at === "done")
    return (
      <div className="flex flex-col gap-4" role="status">
        <div className="flex flex-col gap-2 rounded-xl bg-success/10 p-4">
          <p className="flex items-center gap-2 text-base font-[535] text-success">
            <CheckCircle2Icon className="size-5" aria-hidden /> Swapped
          </p>
          <p className="num text-sm text-neutral1">{phase.got}</p>
          <a href={explorerTx(chain.id, phase.hash)} target="_blank" rel="noreferrer" className="inline-flex w-fit items-center gap-0.5 text-sm text-accent1-ink hover:underline">
            <span className="num">{shortHash(phase.hash)}</span> on {chain.name}&apos;s explorer <ArrowUpRightIcon className="size-3.5" aria-hidden />
          </a>
        </div>
        <Button
          variant="secondary"
          className="h-12 rounded-[20px] text-base"
          onClick={() => {
            setPhase({ at: "idle" });
            setText("");
          }}
        >
          Swap again
        </Button>
      </div>
    );

  const button = !owner
    ? "Connect wallet"
    : !raw
      ? "Enter an amount"
      : amtErr
        ? `Not enough ${tIn.symbol}`
        : thin
          ? "Too large for this pool"
          : quoted == null
            ? "Getting a quote…"
            : "Review swap";

  return (
    <div className="flex flex-col gap-4">
      <div className="relative flex flex-col gap-1">
        <AmountCard
          label="Sell"
          token={tIn}
          value={text}
          onChange={(v) => {
            setText(v);
            if (phase.at !== "idle") setPhase({ at: "idle" });
          }}
          balance={owner ? balance : undefined}
          valueInQuote={sellBase ? (market ? inNum * market : null) : inNum}
          quoteSymbol={frame.quote.symbol}
          error={amtErr}
          fix={short.fix}
          connected={!!owner}
          worth={market ? { perUnit: sellBase ? market : 1 / market, symbol: tOut.symbol, at: market, verb: "Max sell" } : null}
        />
        {short.dialogs}
        <button
          type="button"
          aria-label={`Swap ${tOut.symbol} for ${tIn.symbol} instead`}
          disabled={busy}
          onClick={() => {
            setSellBase((s) => !s);
            setText(outText && quoted != null ? formatUnits(quoted, tOut.decimals) : "");
            setPhase({ at: "idle" });
          }}
          className="absolute left-1/2 z-10 flex size-10 -translate-x-1/2 items-center justify-center rounded-xl border-4 border-surface1 bg-surface2 text-neutral1 outline-none hover:bg-surface3 focus-visible:outline-1 focus-visible:outline-neutral2"
          style={{ top: "calc(50% - 20px)" }}
        >
          <ArrowDownIcon className="size-4" aria-hidden />
        </button>
        <div className={card}>
          <span className="text-sm text-neutral2">Buy</span>
          <div className="flex items-center gap-2">
            {raw > 0n && q.isFetching && quoted == null ? (
              <Skeleton className="h-11 flex-1" />
            ) : (
              <span className="num min-w-0 flex-1 truncate text-[36px] leading-[44px] font-[485] text-neutral1" aria-live="polite">
                {outText || <span className="text-neutral3">0</span>}
              </span>
            )}
            <span className="flex shrink-0 items-center gap-1.5 rounded-full border border-surface3 bg-surface1 py-1 pr-3 pl-1 text-base font-[535] text-neutral1">
              <TokenLogo token={tOut} size={24} /> {tOut.symbol}
            </span>
          </div>
          <div className="num flex min-h-5 items-center justify-between gap-3 text-sm text-neutral2">
            <span className={thin ? "text-critical" : undefined}>
              {thin ? `This pool can't fill ${fmtAmount(inNum, 6)} ${tIn.symbol} right now: try a smaller amount` : !sellBase && outNum && market ? `≈ ${fmtAmount(outNum * market, 6)} ${frame.quote.symbol}` : sellBase && outNum ? `≈ ${fmtAmount(outNum, 6)} ${frame.quote.symbol}` : ""}
            </span>
            {owner && <span>{outBalance == null ? "…" : `${fmtAmount(Number(formatUnits(outBalance, tOut.decimals)))} ${tOut.symbol}`}</span>}
          </div>
        </div>
      </div>

      {rate && (
        <p className="num flex items-center justify-between gap-3 px-1 text-sm text-neutral2">
          <span>
            1 {frame.base.symbol} = {fmtPrice(rate)} {frame.quote.symbol}
          </span>
          {impact != null && Math.abs(impact) >= 0.01 && <span className={impact > 3 ? "text-critical" : undefined}>{impact.toFixed(2)}% below the pool&apos;s price</span>}
        </p>
      )}

      <Details
        rows={[
          { label: "Max slippage", value: <Choices label="Max slippage" value={slip} options={SLIPPAGE.map((b) => ({ key: b, label: `${b / 100}%` }))} onPick={setSlip} className="justify-end" />, tip: "If the price moves more than this before the swap lands, it reverts and nothing is swapped." },
          { label: "You get at least", value: minOut != null ? `${units(minOut, tOut.decimals, 6)} ${tOut.symbol}` : "—" },
          { label: "Pool fee", value: `${(pool.key.fee / 10_000).toFixed(2)}%` },
          { label: "Route", value: `${tIn.symbol} → ${tOut.symbol} in one pool on ${chain.name}` },
          ...(!isNative(tIn) ? [{ label: "Permission", value: `Exactly this ${tIn.symbol}, for 30 minutes`, tip: "One Permit2 signature lets the swap router take exactly this amount in this transaction." }] : []),
        ]}
      />

      {phase.at === "error" && (
        <Alert variant="destructive">
          <AlertDescription>{phase.text}</AlertDescription>
        </Alert>
      )}

      <TicketBar>
      {review ? (
        <div className="flex flex-col gap-3 rounded-xl border border-surface3 p-4">
          <p className="text-sm text-neutral2">You swap</p>
          <p className="num text-lg text-neutral1">
            {fmtAmount(inNum, 6)} {tIn.symbol} → ≥ {units(review.minOut, tOut.decimals, 6)} {tOut.symbol}
          </p>
          {moved && (
            <Alert>
              <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                Quote updated: now ≈ {outText} {tOut.symbol}.
                <Button size="sm" variant="outline" onClick={() => quoted != null && setPhase({ at: "review", quoted, minOut: minOutOf(quoted, slip) })}>
                  Accept
                </Button>
              </AlertDescription>
            </Alert>
          )}
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <Button variant="secondary" className="h-12 rounded-[20px]" onClick={() => setPhase({ at: "idle" })}>
              Back
            </Button>
            <Button variant="signal" className="h-12 rounded-[20px] text-base" disabled={!!moved} onClick={() => void send()}>
              Swap
            </Button>
          </div>
        </div>
      ) : (
        <Button
          variant={owner ? "signal" : "signal-soft"}
          className="h-14 w-full rounded-[20px] text-lg font-[535]"
          disabled={busy || (!!owner && (!raw || !!amtErr || thin || quoted == null))}
          onClick={() => (!owner ? wayIn.open({ action: "swap" }) : quoted != null && minOut != null && setPhase({ at: "review", quoted, minOut }))}
        >
          {busy && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
          {phase.at === "approving"
            ? `Approving ${tIn.symbol} for Permit2…`
            : phase.at === "signing"
              ? isTestWallet(connector)
                ? "Signing with your test wallet…"
                : "Sign in your wallet"
              : phase.at === "swapping"
                ? "Swapping…"
                : phase.at === "confirming"
                  ? "Confirming…"
                  : button}
        </Button>
      )}
      </TicketBar>
    </div>
  );
}
