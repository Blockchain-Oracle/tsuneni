"use client";

import { WifiOffIcon, WrenchIcon } from "lucide-react";
import { useOnline } from "@/hooks/use-online";
import { ModeLink } from "@/modes/mode-link";
import { useMode } from "@/modes/mode-root";

/** Testnet mode, said at the top of every page, as the account drawer's banner says it (green, dashed, a wrench), with
 *  the way to Mainnet one tap away: the header's wrench alone didn't tell a newcomer which mode they were in or how to
 *  leave it (Abu, 5 Dec). Mainnet shows none, as the reference does outside testnet mode. */
export function TestnetBanner() {
  const { mode } = useMode();
  if (mode !== "testnet") return null;
  return (
    <div role="status" className="flex min-h-9 flex-wrap items-center justify-center gap-x-2 gap-y-0.5 border-b border-dashed border-surface3 bg-success-secondary px-4 py-1.5 text-center text-sm text-success-hovered dark:text-success">
      <WrenchIcon className="size-4 shrink-0" aria-hidden />
      <span>
        You&apos;re in Testnet mode<span className="below-640:hidden"> · test funds and test prices, not real money</span>
      </span>
      <ModeLink to="mainnet" className="font-medium whitespace-nowrap underline underline-offset-4 hover:no-underline">
        Switch to Mainnet
      </ModeLink>
    </div>
  );
}

/** Offline: say so before anyone hits the wall; the last-known values stay on screen (TanStack keeps them). */
export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div role="status" className="flex items-center justify-center gap-2 bg-foreground px-4 py-1.5 text-center text-xs text-background">
      <WifiOffIcon className="size-3.5 shrink-0" />
      <span className="sm:hidden">Offline · showing the last values read</span>
      <span className="hidden sm:inline">Offline · showing the last values read · signing waits until you&apos;re back</span>
    </div>
  );
}
