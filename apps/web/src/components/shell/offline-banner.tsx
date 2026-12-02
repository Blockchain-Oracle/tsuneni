"use client";

import { WifiOffIcon } from "lucide-react";
import { useOnline } from "@/hooks/use-online";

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
