"use client";
import { LReact } from "@/components/marks/lreact";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useQuery } from "@tanstack/react-query";
import { useNow } from "@/hooks/use-now";
import Image from "next/image";
import { LiveDot } from "@/components/marks/status-chip";
import { ChainLogo } from "@/components/marks/token-pair";
import { indexer } from "@/lib/indexer";
import { chainById, DOCS_URL, FUEL, testnet, WATCHER_LOW } from "@/modes/testnet";

/** Footer: the latest indexed block per chain and whether the index is keeping up (one call, every 10 s). */
export function StatusBar() {
  const deck = usePathname() === "/pitch";
  const { data, isError, dataUpdatedAt } = useQuery({ queryKey: ["indexer-status"], queryFn: indexer.status, refetchInterval: 10_000 });
  const watcher = useQuery({ queryKey: ["watcher"], queryFn: indexer.watcher, refetchInterval: 60_000 });
  const w = watcher.data;
  // about six reactions left: say so before it runs out (WATCHER_LOW in Status too)
  const low = !!w?.balance && BigInt(w.balance) < WATCHER_LOW;
  const empty = !!w?.balance && BigInt(w.balance) === 0n;
  const now = useNow();
  const rows = data
    ? Object.values(data).map((c) => ({ id: c.id, block: c.block.number, lagS: now ? Math.max(0, Math.round(now / 1000 - c.block.timestamp)) : 0 }))
    : [];
  const behind = rows.some((r) => r.lagS > 120);
  // the pitch is a deck: no footer under it
  if (deck) return null;
  return (
    <footer className="mt-auto border-t pb-14 lg:pb-0">
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-center gap-x-5 gap-y-1 px-4 py-2.5 text-xs text-ink-3 md:px-6">
        <span className="inline-flex items-center gap-1.5" title={dataUpdatedAt && now ? `Read ${Math.max(0, Math.round((now - dataUpdatedAt) / 1000))} s ago` : undefined}>
          <LiveDot tone={isError ? "down" : behind ? "wait" : "up"} />
          {isError ? "Index unreachable · showing what's cached" : behind ? "Index catching up" : "Index live"}
        </span>
        {w && (
          <a
            href={`${testnet.reactive.explorer}/address/${w.watcher}`}
            target="_blank"
            rel="noreferrer"
            className={w.state === "in-debt" || w.state === "paused" ? "inline-flex items-center gap-1.5 text-down" : low ? "inline-flex items-center gap-1.5 text-wait" : "inline-flex items-center gap-1.5 hover:text-foreground"}
            title={empty ? "The Watcher has no fuel yet: no rule can act until it's funded" : low ? `The Watcher's fuel is low: each reaction costs about 0.05 ${FUEL}` : undefined}
          >
            <LiveDot tone={w.state === "active" ? (low ? "wait" : "signal") : w.state === "in-debt" || w.state === "paused" ? "down" : "muted"} />
            Watcher {w.state === "active" ? (empty ? "waiting for fuel" : low ? "active · fuel low" : "active") : w.state === "in-debt" ? "in debt · reactions stopped" : w.state === "paused" ? "paused · reactions stopped" : "status unknown"}
            {w.balance && (
              <span className="num">
                · {(Number(w.balance) / 1e18).toFixed(2)} <LReact />
              </span>
            )}
          </a>
        )}
        {rows.map((r) => {
          const chain = chainById(r.id);
          return (
            // each chain's latest block: the logo and the number (its name in the tooltip); from 768 px only
            <span key={r.id} className="hidden items-center gap-1.5 num md:inline-flex" title={`${chain?.name ?? testnet.reactive.name} · ${r.lagS} s behind the chain head`}>
              {chain ? (
                <ChainLogo chain={chain} size={12} />
              ) : (
                <Image src="/logos/reactive-mark.svg" alt="Reactive" width={12} height={12}/>
              )}
              {r.block.toLocaleString("en-US")}
            </span>
          );
        })}
        {/* the links wrap as one group, never half on the status line and half under it */}
        <nav aria-label="Footer" className="ml-auto flex flex-wrap gap-x-5 gap-y-1">
        <Link href="/demo" className="hover:text-foreground">
          Demo
        </Link>
        <a href={DOCS_URL} className="hover:text-foreground">
          Docs
        </a>
        <Link href="/ai" className="hover:text-foreground">
          AI apps
        </Link>
        <Link href="/settings" className="hover:text-foreground">
          Settings
        </Link>
        <Link href="/terms" className="hover:text-foreground">
          Terms
        </Link>
        <Link href="/privacy" className="hover:text-foreground">
          Privacy
        </Link>
        </nav>
      </div>
    </footer>
  );
}
