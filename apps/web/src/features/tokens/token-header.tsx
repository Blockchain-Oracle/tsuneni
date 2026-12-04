"use client";
// A token page's head, as the reference draws it: "Tokens › WETH 0x4200…0006" (the address copies), then a header
// that sticks under the app's: the token's logo, its name with the symbol beside it, the network (a menu when the
// same token lives on another chain) and its address to copy, and Share and More on the right.

import { CheckIcon, ChevronDownIcon, ChevronRightIcon, CopyIcon, EllipsisIcon, ExternalLinkIcon, LinkIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { getAddress } from "viem";
import { ChainLogo, TokenMark } from "@/components/marks/token-pair";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { copyLink, iconBtn, ShareMenu, shareToX, StickyDetails, useScrollCompact, XLogo } from "@/features/explore/details-header";
import { shortHash } from "@/lib/format";
import { cn } from "@/lib/utils";
import { chainList } from "@/modes/testnet";
import { type ChainToken, tokenHref, tokensOf } from "./tokens";

function useCopy() {
  const [copied, setCopied] = useState(false);
  const copy = (text: string) =>
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  return { copied, copy };
}

export function TokenHeader({ t, name }: { t: ChainToken; name: string }) {
  const router = useRouter();
  const compact = useScrollCompact();
  const crumb = useCopy();
  const meta = useCopy();
  const { chain, token } = t;
  const address = t.native ? null : getAddress(token.address);
  const short = address ? shortHash(address, 6, 4).replace("…", "...") : null;
  // the same token on the other chains of this mode (by symbol: ETH, WETH and USDC each live on both)
  const elsewhere = chainList.flatMap((c) => tokensOf(c).filter((x) => x.token.symbol === token.symbol));
  const explorer = address ? `${chain.explorer}/token/${address}` : chain.explorer;
  const shareText = `${token.symbol} on ${chain.name}, with orders and rules that act in about a second`;
  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-2 flex items-center gap-1 pt-6 text-base text-neutral2 max-[641px]:pt-0">
        <Link href="/explore/tokens" className="hover:text-neutral1">
          Tokens
        </Link>
        <ChevronRightIcon className="size-4" aria-hidden />
        <span className="flex items-center gap-1.5 text-neutral1">
          {token.symbol}
          {address && (
            <button type="button" onClick={() => crumb.copy(address)} className="group flex items-center gap-1 text-neutral2 num hover:text-neutral1" aria-label={`Copy ${token.symbol}'s address`}>
              {short}
              {crumb.copied ? <CheckIcon className="size-3.5 text-success" /> : <CopyIcon className="size-3.5 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />}
            </button>
          )}
        </span>
      </nav>
      <StickyDetails compact={compact}>
        <header className="flex items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4 max-[451px]:gap-3">
            <span className="max-[641px]:hidden">
              <TokenMark token={token} chain={chain} size={compact ? 40 : 56} />
            </span>
            <span className="min-[641px]:hidden">
              <TokenMark token={token} chain={chain} size={compact ? 32 : 48} />
            </span>
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex min-w-0 items-baseline gap-2">
                <h1 className={cn("truncate font-normal transition-[font-size] duration-200", compact ? "text-lg leading-6" : "text-2xl leading-8 max-[641px]:text-lg max-[641px]:leading-6")}>{name}</h1>
                <h2 className={cn("shrink-0 text-lg leading-6 text-neutral2 uppercase max-[641px]:hidden", compact && "hidden")}>{token.symbol}</h2>
              </div>
              <div className={cn("flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-neutral2", compact && "hidden")}>
                {elsewhere.length > 1 ? (
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger className="flex items-center gap-1.5 rounded-md outline-none hover:text-neutral1 focus-visible:outline-1 focus-visible:outline-neutral2 data-[state=open]:text-neutral1" aria-label={`Network: ${chain.name}`}>
                      <ChainLogo chain={chain} size={16} /> {chain.name}
                      <ChevronDownIcon className="size-3.5" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-56 p-2">
                      {elsewhere.map((x) => (
                        <DropdownMenuItem key={x.chain.id} onSelect={() => router.push(tokenHref(x))}>
                          <ChainLogo chain={x.chain} size={20} /> {x.chain.name}
                          {x.chain.id === chain.id && <CheckIcon className="ml-auto text-accent1-ink" />}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  <span className="flex items-center gap-1.5">
                    <ChainLogo chain={chain} size={16} /> {chain.name}
                  </span>
                )}
                {address && (
                  <>
                    <span className="mx-1 h-4 w-px bg-surface3 max-[641px]:hidden" aria-hidden />
                    <button type="button" onClick={() => meta.copy(address)} className="flex items-center gap-1 num hover:text-neutral1 max-[641px]:hidden" aria-label={`Copy ${token.symbol}'s address`}>
                      {short}
                      {meta.copied ? <CheckIcon className="size-3.5 text-success" /> : <CopyIcon className="size-3.5" />}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <ShareMenu text={shareText} className="max-md:hidden" />
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger aria-label="More" className={iconBtn}>
                <EllipsisIcon className="size-5" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60 p-2">
                {address && (
                  <DropdownMenuItem onSelect={() => meta.copy(address)}>
                    <CopyIcon /> Copy address
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem asChild>
                  <a href={explorer} target="_blank" rel="noreferrer">
                    <ExternalLinkIcon /> View on the explorer
                  </a>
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
        </header>
      </StickyDetails>
    </>
  );
}
