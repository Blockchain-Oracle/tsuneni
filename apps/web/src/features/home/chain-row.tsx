"use client";
// The hero's reach, under its buttons: every network's mark in one overlapping stack (they fan out on hover) with how
// many, and a pill that says it is live on Mainnet. The stack leads to the "One Watcher. Every chain." section below,
// which names each one; the pill opens the Mainnet app from Testnet, and Status on Mainnet.
import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";
import { ChainLogo } from "@/components/marks/token-pair";
import { LiveDot } from "@/components/marks/status-chip";
import { cn } from "@/lib/utils";
import { ModeLink } from "@/modes/mode-link";
import { IS_TESTNET } from "@/modes/testnet";
import { MAINNET_SINCE, NETWORKS } from "./networks";

export function ChainRow({ className }: { className?: string }) {
  return (
    <div data-tour="chains" className={cn("flex w-fit max-w-full flex-wrap items-center gap-x-6 gap-y-4", className)}>
      <a href="#networks" className="group inline-flex items-center gap-3.5" aria-label={`Runs on ${NETWORKS.length} chains: ${NETWORKS.map((n) => n.name).join(", ")}`}>
        <span className="flex -space-x-2">
          {NETWORKS.map((n, i) => (
            <span
              key={n.key}
              title={n.name}
              style={{ zIndex: NETWORKS.length - i, "--i": i } as CSSProperties}
              className="relative flex size-10 items-center justify-center rounded-full border-[3px] border-background bg-surface2 transition-transform duration-300 ease-out group-hover:translate-x-[calc(var(--i)*6px)]"
            >
              <ChainLogo chain={{ logo: n.logo, name: "" }} size={22} />
            </span>
          ))}
        </span>
        <span className="flex flex-col leading-snug transition-transform duration-300 ease-out group-hover:translate-x-6">
          <span className="text-[15px] font-[535] text-foreground">{NETWORKS.length} chains</span>
          <span className="text-sm text-ink-3">one Watcher on Reactive</span>
        </span>
      </a>
      <LivePill />
    </div>
  );
}

/** "Live on Mainnet": the beta runs with real funds since its deploy. */
function LivePill() {
  const cls = "inline-flex h-9 items-center gap-2 rounded-full border border-up/30 bg-up-soft px-3.5 text-sm font-[535] whitespace-nowrap text-foreground transition-colors hover:border-up/60";
  const body = (
    <>
      <LiveDot tone="up" />
      {IS_TESTNET ? "Live on Mainnet" : `Live since ${MAINNET_SINCE}`}
      <ArrowRightIcon className="size-3.5 text-ink-2" aria-hidden />
    </>
  );
  return IS_TESTNET ? (
    <ModeLink to="mainnet" href="/" className={cls}>
      {body}
    </ModeLink>
  ) : (
    <Link href="/status" className={cls}>
      {body}
    </Link>
  );
}
