"use client";
// The pool page's head, as the reference draws it: "Pools › ETH / USDC", then a header that sticks under the app's
// (compact once the page scrolls): the pair's logos, the title with its flip (base and quote swap everywhere on the
// page), the chain, "v4 · 0.30%" and the pool id to copy on the second line, the pool's tag as a chip, and Explorer,
// Share and More on the right.

import { ArrowDownUpIcon, CheckIcon, ChevronRightIcon, CompassIcon, CopyIcon, EllipsisIcon, ExternalLinkIcon, LinkIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { zeroAddress } from "viem";
import { ChainLogo, TokenPair } from "@/components/marks/token-pair";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { copyLink, iconBtn, ShareMenu, shareToX, StickyDetails, useScrollCompact, XLogo } from "@/features/explore/details-header";
import { shortHash } from "@/lib/format";
import type { PriceFrame } from "@/lib/price";
import { cn } from "@/lib/utils";
import type { ChainConfig, Pool } from "@/modes/testnet";

export function PoolHeader({ chain, pool, shown, fee, tag, onFlip }: { chain: ChainConfig; pool: Pool; shown: PriceFrame; fee: string; tag: string | null; onFlip: () => void }) {
  const [copied, setCopied] = useState(false);
  const compact = useScrollCompact();
  const copyId = () =>
    navigator.clipboard.writeText(pool.id).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  const shareText = `${shown.base.symbol}/${shown.quote.symbol} on ${chain.name}, with rules that act in about a second`;
  const tokenHref = (t: PriceFrame["base"]) => `/explore/tokens/${chain.key}/${t.address === zeroAddress ? "eth" : t.address.toLowerCase()}`;
  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-2 flex items-center gap-1 pt-6 text-base text-neutral2 max-[641px]:pt-0">
        <Link href="/explore/pools" className="hover:text-neutral1">
          Pools
        </Link>
        <ChevronRightIcon className="size-4" aria-hidden />
        <span className="text-neutral1">
          {shown.base.symbol} / {shown.quote.symbol}
        </span>
      </nav>
      <StickyDetails compact={compact}>
        <header className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-3">
              <span className="max-md:hidden">
                <TokenPair base={shown.base} quote={shown.quote} size={compact ? 40 : 56} />
              </span>
              <span className="md:hidden">
                <TokenPair base={shown.base} quote={shown.quote} chain={chain} size={compact ? 32 : 40} />
              </span>
              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex items-center gap-2">
                  <h1 className={cn("truncate font-normal transition-[font-size] duration-200", compact ? "text-lg leading-6" : "text-2xl leading-8 max-md:text-xl")}>
                    <Link href={tokenHref(shown.base)} className="hover:text-neutral2">
                      {shown.base.symbol}
                    </Link>{" "}
                    /{" "}
                    <Link href={tokenHref(shown.quote)} className="hover:text-neutral2">
                      {shown.quote.symbol}
                    </Link>
                  </h1>
                  <button type="button" onClick={copyId} aria-label="Copy the pool id" className={`${iconBtn} size-7 md:hidden`}>
                    {copied ? <CheckIcon className="size-4 text-success" /> : <CopyIcon className="size-4" />}
                  </button>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button type="button" onClick={onFlip} aria-label={`Show prices in ${shown.base.symbol}`} className={`${iconBtn} size-7`}>
                        <ArrowDownUpIcon className="size-4" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>Show prices in {shown.base.symbol}</TooltipContent>
                  </Tooltip>
                </div>
                <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-neutral2", compact && "hidden")}>
                  <span className="flex items-center gap-1.5 max-md:hidden">
                    <ChainLogo chain={chain} size={16} /> {chain.name}
                  </span>
                  <span className="h-4 w-px bg-surface3 max-md:hidden" aria-hidden />
                  <span className="flex overflow-hidden rounded-md text-xs leading-5 num">
                    <span className="bg-surface3 px-1.5 text-neutral2">v4</span>
                    <span className="ml-px bg-surface3 px-1.5 text-neutral2">{fee}</span>
                  </span>
                  <span className="h-4 w-px bg-surface3 max-md:hidden" aria-hidden />
                  <button type="button" onClick={copyId} className="flex items-center gap-1 text-neutral2 num hover:text-neutral1 max-md:hidden" aria-label="Copy the pool id">
                    {shortHash(pool.id, 6, 4).replace("…", "...")}
                    {copied ? <CheckIcon className="size-3.5 text-success" /> : <CopyIcon className="size-3.5" />}
                  </button>
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <DropdownMenu modal={false}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuTrigger aria-label="Explorer" className={`${iconBtn} max-md:hidden`}>
                      <CompassIcon className="size-[18px]" />
                    </DropdownMenuTrigger>
                  </TooltipTrigger>
                  <TooltipContent>Explorer</TooltipContent>
                </Tooltip>
                <DropdownMenuContent align="end" className="w-56 p-2">
                  {[shown.base, shown.quote].map((t) => (
                    <DropdownMenuItem key={t.address} asChild>
                      <a href={t.address === zeroAddress ? chain.explorer : `${chain.explorer}/token/${t.address}`} target="_blank" rel="noreferrer" className="justify-between">
                        {t.symbol}
                        <ExternalLinkIcon className="text-neutral2" />
                      </a>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              <ShareMenu text={shareText} className="max-md:hidden" />
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger aria-label="More" className={iconBtn}>
                  <EllipsisIcon className="size-5" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56 p-2">
                  <DropdownMenuItem onSelect={copyId}>
                    <CopyIcon /> Copy pool ID
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={copyLink} className="md:hidden">
                    <LinkIcon /> Copy link
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild className="md:hidden">
                    <a href={shareToX(shareText)} target="_blank" rel="noreferrer">
                      <XLogo /> Share to X
                    </a>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
          {tag && !compact && <span className="w-fit rounded-full border border-surface3 px-2.5 py-0.5 text-xs text-neutral2">{tag}</span>}
        </header>
      </StickyDetails>
    </>
  );
}
