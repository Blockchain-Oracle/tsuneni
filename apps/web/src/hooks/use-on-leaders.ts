"use client";

import { usePathname } from "next/navigation";
import { useMounted } from "./use-mounted";

/** On the Leaders board, or on a wallet's page opened from it (`?from=leaders`): the nav lights Leaders there, not
 *  Portfolio. The query is read once mounted, without useSearchParams, so the shell needs no Suspense boundary. */
export function useOnLeaders(): boolean {
  const pathname = usePathname();
  const mounted = useMounted();
  if (pathname === "/leaders") return true;
  return mounted && pathname.startsWith("/account") && new URLSearchParams(window.location.search).get("from") === "leaders";
}
