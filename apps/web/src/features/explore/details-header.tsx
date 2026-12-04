"use client";
// What a pool's page and a token's page share at the top, as the reference builds both: the sticky header (it sticks
// under the app's header with a line beneath, and turns compact once the page has scrolled past 100 px, back under
// 60), and the Share menu (copy the link, or post it to X).

import { LinkIcon, Share2Icon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { toast } from "sonner";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export const iconBtn =
  "flex size-9 items-center justify-center rounded-full text-neutral2 outline-none hover:bg-surface1-hovered hover:text-neutral1 focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-neutral2 data-[state=open]:bg-surface1-hovered";

/** Compact past 100 px of scroll, full again under 60 (the gap keeps it from flickering at the edge). */
export function useScrollCompact() {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const on = () => setCompact((c) => (c ? window.scrollY > 60 : window.scrollY > 100));
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return compact;
}

export function StickyDetails({ compact, children }: { compact: boolean; children: ReactNode }) {
  return (
    <div className="sticky top-[72px] z-30 bg-surface1">
      <div className={cn("border-b border-surface3 transition-[padding] duration-200", compact ? "py-3" : "py-5")}>{children}</div>
    </div>
  );
}

const pageUrl = () => (typeof window === "undefined" ? "" : window.location.href.split("?")[0]!);
export const copyLink = () => navigator.clipboard.writeText(pageUrl()).then(() => toast.success("Link copied"));
export const shareToX = (text: string) => `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(pageUrl())}`;

/** Share: copy the link, or post it to X with a line about the page. */
export function ShareMenu({ text, className }: { text: string; className?: string }) {
  return (
    <DropdownMenu modal={false}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger aria-label="Share" className={cn(iconBtn, className)}>
            <Share2Icon className="size-[18px]" />
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Share</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-56 p-2">
        <DropdownMenuItem onSelect={copyLink}>
          <LinkIcon /> Copy link
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={shareToX(text)} target="_blank" rel="noreferrer">
            <XLogo /> Share to X
          </a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** X's mark, for "Share to X". */
export function XLogo() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-4 fill-current">
      <path d="M17.75 3h3.07l-6.7 7.66L22 21h-6.17l-4.83-6.32L5.47 21H2.4l7.17-8.2L2 3h6.33l4.37 5.77L17.75 3Zm-1.08 16.17h1.7L7.4 4.74H5.58l11.09 14.43Z" />
    </svg>
  );
}
