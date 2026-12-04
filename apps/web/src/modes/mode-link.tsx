"use client";
// A link into the other mode, in place: it switches the mode (the drawer's Testnet mode switch does the same) and,
// with `href`, opens that page there. Opened in a new tab it carries `?mode=`, which the app applies on arrival.
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { BUILD_MODE, type Mode, OTHER_MODE_URL } from "@/modes/testnet";
import { useMode } from "./mode-root";

export function ModeLink({ to, href, className, children }: { to: Mode; href?: string; className?: string; children: ReactNode }) {
  const { switchTo } = useMode();
  const router = useRouter();
  const target = `${href ?? ""}${href?.includes("?") ? "&" : "?"}mode=${to}`;
  return (
    <a
      href={target}
      className={className}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        switchTo(to, { stay: !!href });
        if (href) router.push(href);
      }}
    >
      {children}
    </a>
  );
}

/** Where a mode's server-only parts live (its AI connector, its bot): this deployment for its own mode, the other
 *  deployment for the other one. */
export function originOf(mode: Mode): string {
  if (mode === BUILD_MODE) return typeof window === "undefined" ? "" : window.location.origin;
  return OTHER_MODE_URL.replace(/\/$/, "");
}
