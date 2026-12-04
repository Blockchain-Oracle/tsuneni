"use client";

import { ActivityIcon, LayersIcon, SearchIcon, TrophyIcon, WalletIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { usePalette } from "@/features/palette/command-palette";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { useOnLeaders } from "@/hooks/use-on-leaders";
import { cn } from "@/lib/utils";
import { testnet } from "@/modes/testnet";

/** Phone and tablet navigation (under 1024 px) at the thumb: Portfolio, Pools, Leaders, Status, and Find (the same palette as ⌘K on a desktop). */
export function BottomTabs() {
  const { address } = useConnectedWallet();
  const pathname = usePathname();
  const palette = usePalette();
  const home = address ? `/account/${address}` : `/account/${testnet.demoWallet}`;
  const onLeaders = useOnLeaders();
  const onHome = pathname.startsWith("/account") && !onLeaders;
  if (pathname === "/pitch") return null;
  return (
    <nav aria-label="Places" className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
      <div className="mx-auto grid max-w-xl grid-cols-5">
        <Link href={home} aria-current={onHome ? "page" : undefined} className={cn("flex flex-col items-center gap-0.5 py-2 text-[11px]", onHome ? "text-foreground" : "text-ink-3")}>
          <WalletIcon className="size-5" /> Portfolio
        </Link>
        <Link href="/pools" aria-current={pathname.startsWith("/pool") ? "page" : undefined} className={cn("flex flex-col items-center gap-0.5 py-2 text-[11px]", pathname.startsWith("/pool") ? "text-foreground" : "text-ink-3")}>
          <LayersIcon className="size-5" /> Pools
        </Link>
        <Link href="/leaders" aria-current={onLeaders ? "page" : undefined} className={cn("flex flex-col items-center gap-0.5 py-2 text-[11px]", onLeaders ? "text-foreground" : "text-ink-3")}>
          <TrophyIcon className="size-5" /> Leaders
        </Link>
        <Link href="/status" aria-current={pathname === "/status" ? "page" : undefined} className={cn("flex flex-col items-center gap-0.5 py-2 text-[11px]", pathname === "/status" ? "text-foreground" : "text-ink-3")}>
          <ActivityIcon className="size-5" /> Status
        </Link>
        <button type="button" onClick={palette.open} className="flex flex-col items-center gap-0.5 py-2 text-[11px] text-ink-3">
          <SearchIcon className="size-5" /> Find
        </button>
      </div>
    </nav>
  );
}
