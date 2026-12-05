"use client";
// The pool page's right rail, as the reference fills it: the Stats card (Pool balances over a bar in the tokens'
// colours, Total APR, TVL and 24H volume with their day's move, 24H fees; ours adds the live rules watching it), and
// the Links card (each token to its page, its address to copy, its explorer). Above 1024 px they stack in the rail;
// below it they sit after Transactions, unboxed.

import { CheckIcon, ChevronRightIcon, CopyIcon, ExternalLinkIcon, InfoIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { getAddress, zeroAddress } from "viem";
import { TokenLogo } from "@/components/marks/token-pair";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { moveOf } from "@/features/explore/money";
import { findToken, tokenHref } from "@/features/tokens/tokens";
import { pct, shortHash, toNumber } from "@/lib/format";
import type { PoolStats } from "@/lib/indexer";
import { type PriceFrame, priceAt } from "@/lib/price";
import { useNow } from "@/hooks/use-now";
import { cn } from "@/lib/utils";
import type { ChainConfig, Token } from "@/modes/testnet";
import { Delta, stable } from "./pool-chart-section";
import { tokenColor } from "./pool-charts";
import { historyNote, type PoolView, span } from "./pool-stats";

// dust reads "<0.0001" as it does everywhere else, never a bare 0 beside a pool that holds something
const compact = (x: number) =>
  x >= 1000 ? x.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 }) : x > 0 && x < 0.0001 ? "<0.0001" : x.toLocaleString("en-US", { maximumFractionDigits: x < 1 ? 4 : 2 });

function Item({ label, tip, children, delta }: { label: string; tip?: string; children: React.ReactNode; delta?: number | null }) {
  return (
    <div className="flex min-w-[180px] flex-col gap-2 below-1025:flex-1 below-1025:basis-0 below-641:min-w-[150px]">
      <span className="flex items-center gap-1 text-lg leading-6 text-neutral2">
        {label}
        {tip && (
          <Tooltip>
            <TooltipTrigger aria-label={`About ${label}`} className="text-neutral3 hover:text-neutral2">
              <InfoIcon className="size-4" />
            </TooltipTrigger>
            <TooltipContent className="max-w-64">{tip}</TooltipContent>
          </Tooltip>
        )}
      </span>
      <span className="flex flex-wrap items-center gap-x-2 below-1025:flex-col below-1025:items-start">
        <span className="text-4xl leading-[44px] font-[485] num below-1025:text-xl below-1025:leading-7">{children}</span>
        {/* a flat day, or a figure that fell to nothing (the 0 already says it), carries no move */}
        {delta != null && Math.abs(delta) >= 0.005 && delta > -99.995 && <Delta value={delta} className="py-1 text-lg" />}
      </span>
    </div>
  );
}

export function PoolStatsCard({ day, shown, loading }: { day: PoolView; shown: PriceFrame; loading: boolean }) {
  const s: PoolStats | null = day.stats;
  const now = useNow();
  if (loading || !s)
    return (
      <section className="flex flex-col gap-6 rounded-[20px] bg-surface2 p-5 below-1025:bg-transparent below-1025:px-0" aria-label="Stats">
        <Skeleton className="h-6 w-28" />
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-10 w-44" />
          </div>
        ))}
      </section>
    );
  const { frame, price } = day;
  // what the pool holds of each token, in the page's order
  const raw = { base: frame.inverted ? s.tvl1 : s.tvl0, quote: frame.inverted ? s.tvl0 : s.tvl1 };
  const held = { base: toNumber(raw.base, frame.base.decimals), quote: toNumber(raw.quote, frame.quote.decimals) };
  const side = shown.base.address === frame.base.address ? [frame.base, frame.quote] : [frame.quote, frame.base];
  const amounts = shown.base.address === frame.base.address ? [held.base, held.quote] : [held.quote, held.base];
  const values = shown.base.address === frame.base.address ? [held.base * (price ?? 0), held.quote] : [held.quote, held.base * (price ?? 0)];
  const share = values[0]! + values[1]! > 0 ? values[0]! / (values[0]! + values[1]!) : 0.5;
  const tvlThen = s.dayAgo ? (() => {
    const p = priceAt(frame, s.dayAgo.tick);
    const a0 = toNumber(s.dayAgo.tvl0, frame.dec0);
    const a1 = toNumber(s.dayAgo.tvl1, frame.dec1);
    const [b, q] = frame.inverted ? [a1, a0] : [a0, a1];
    return q + b * p;
  })() : null;
  const prev = s.windows.prev1d;
  const prevVol = prev && price != null ? (() => {
    const a0 = toNumber(prev.in0, frame.dec0);
    const a1 = toNumber(prev.in1, frame.dec1);
    const [b, q] = frame.inverted ? [a1, a0] : [a0, a1];
    return q + b * price;
  })() : null;
  const twoDays = s.historySince && now > 0 ? day.covered >= 86_400 && now / 1000 - Number(s.historySince) >= 2 * 86_400 : false;
  const partial = day.covered > 0 && day.covered < 86_400;
  return (
    <section
      className="flex flex-col gap-6 rounded-[20px] bg-surface2 p-5 below-1025:flex-row below-1025:flex-wrap below-1025:justify-between below-1025:bg-transparent below-1025:px-0"
      aria-label="Stats"
    >
      <h2 className="text-2xl leading-9 below-1025:w-full">Stats</h2>
      <div className="flex min-w-[180px] flex-col gap-2 below-1025:w-full">
        <span className="text-lg leading-6 text-neutral2">Pool balances</span>
        <div className="flex items-center justify-between gap-3 text-base num">
          {side.map((t, i) => (
            <span key={t.address} className="flex items-center gap-1.5">
              <span className="from-1025:hidden">
                <TokenLogo token={t} size={20} />
              </span>
              {compact(amounts[i]!)} {t.symbol}
            </span>
          ))}
        </div>
        <div className="flex h-2 gap-px overflow-hidden rounded-[5px] below-1025:hidden" aria-hidden>
          <span style={{ width: `${share * 100}%`, background: tokenColor(side[0]!.symbol) }} />
          <span className="flex-1" style={{ background: tokenColor(side[1]!.symbol) }} />
        </div>
      </div>
      <Item label="Total APR" tip={day.apr != null ? `The fees its liquidity earned over ${span(day.covered)}, a year at that pace, against today's TVL` : (day.aprWhy === "under a day of history" ? `Our index holds ${span(day.covered)} of this pool so far` : (day.aprWhy ?? undefined))}>
        {day.apr != null ? pct(day.apr) : "—"}
      </Item>
      <Item label="TVL" delta={moveOf(day.tvl, tvlThen)}>
        {stable(day.tvl)}
      </Item>
      <Item label={partial ? `Volume, last ${span(day.covered)}` : "24H volume"} tip={historyNote("1d", day.covered) ?? undefined} delta={twoDays ? moveOf(day.volume, prevVol) : undefined}>
        {stable(day.volume)}
      </Item>
      <Item label={partial ? `Fees, last ${span(day.covered)}` : "24H fees"}>{stable(day.fees)}</Item>
      <Item label="Rules watching" tip="Live rules on this pool, each checked by Reactive about a second after every swap">
        {(day.rules ?? 0).toLocaleString("en-US")}
      </Item>
    </section>
  );
}

function LinkRow({ chain, token }: { chain: ChainConfig; token: Token }) {
  const [copied, setCopied] = useState(false);
  const native = token.address.toLowerCase() === zeroAddress;
  const t = findToken(chain, token.address);
  const pill = "flex items-center gap-2 rounded-[20px] bg-surface3 text-sm text-neutral1 outline-none hover:bg-surface3-hovered focus-visible:outline-1 focus-visible:outline-neutral2";
  return (
    <div className="flex items-center justify-between gap-3">
      <Link href={t ? tokenHref(t) : "/explore/tokens"} className="flex min-w-0 items-center gap-2 text-base hover:text-neutral2">
        <TokenLogo token={token} size={20} />
        <span className="truncate text-neutral2 from-451:below-1025:inline hidden">{token.name}</span>
        <span className="below-451:text-neutral1 below-1025:text-neutral2">{token.symbol}</span>
        <ChevronRightIcon className="size-4 shrink-0 text-neutral2" aria-hidden />
      </Link>
      <div className="flex shrink-0 items-center gap-2">
        {!native && (
          <button
            type="button"
            className={cn(pill, "px-3 py-2 num")}
            onClick={() =>
              navigator.clipboard.writeText(getAddress(token.address)).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              })
            }
            aria-label={`Copy ${token.symbol}'s address`}
          >
            {shortHash(getAddress(token.address), 6, 4).replace("…", "...")}
            {copied ? <CheckIcon className="size-4 text-success" /> : <CopyIcon className="size-4 text-neutral2" />}
          </button>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <a href={native ? chain.explorer : `${chain.explorer}/token/${token.address}`} target="_blank" rel="noreferrer" className={cn(pill, "p-2")} aria-label={`${token.symbol} on the explorer`}>
              <ExternalLinkIcon className="size-4 text-neutral2" />
            </a>
          </TooltipTrigger>
          <TooltipContent>View on the explorer</TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}

export function PoolLinks({ chain, shown }: { chain: ChainConfig; shown: PriceFrame }) {
  return (
    <section className="flex flex-col gap-6 p-5 below-1025:p-0" aria-label="Links">
      <h2 className="text-2xl leading-8">Links</h2>
      <div className="flex flex-col gap-4">
        <LinkRow chain={chain} token={shown.base} />
        <LinkRow chain={chain} token={shown.quote} />
      </div>
    </section>
  );
}
