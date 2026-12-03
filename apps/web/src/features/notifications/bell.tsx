"use client";
// The bell (flows/first-run.md, the shell's notification centre): what your rules did while you were away, newest
// first. Each line opens its proof; a rule that stopped on an open position says so. Unread = since you last opened
// it in this browser.

import { BellIcon } from "lucide-react";
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { useAccountIndex } from "@/features/data/hooks";
import { useNow } from "@/hooks/use-now";
import { ago, latency } from "@/lib/format";
import type { ActionRow, RuleRow } from "@/lib/indexer";
import { glyphOf, OUTCOME, reasonText, ruleName } from "@/lib/rules";
import { chainById } from "@/modes/testnet";

const SEEN = (address: string) => `tsuneni.seen.${address.toLowerCase()}`;
const SHOWN = 8;

// "Last looked" lives in this browser's storage, read through useSyncExternalStore so the server render (and the
// first client one) shows no count rather than a wrong one.
const seenListeners = new Set<() => void>();
function subscribeSeen(cb: () => void) {
  seenListeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    seenListeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}
function useSeen(address: string): [number, (t: number) => void] {
  const key = SEEN(address);
  const seen = useSyncExternalStore(
    subscribeSeen,
    () => Number(localStorage.getItem(key) ?? 0),
    () => Number.MAX_SAFE_INTEGER,
  );
  const mark = (t: number) => {
    localStorage.setItem(key, String(t));
    seenListeners.forEach((l) => l());
  };
  return [seen, mark];
}

function line(a: ActionRow, r: RuleRow | undefined) {
  // an owner-run action with a rule is Act now; without one it's Manage (re-centre or close by hand)
  const name = r ? ruleName[glyphOf(r)] : a.kind === "owner-run" ? "Manage" : "A rule";
  if (a.status === OUTCOME.DONE) {
    const moved = a.newTokenId ? ` · now #${a.newTokenId}` : "";
    // Act now: you ran it, not the trigger
    return { tone: "text-up", text: `${name} acted${a.kind === "owner-run" && r ? " (Act now)" : ""}${moved}` };
  }
  const why = a.reason != null ? (reasonText[a.reason] ?? `reason ${a.reason}`) : "";
  return a.status === OUTCOME.SKIPPED ? { tone: "text-ink-2", text: `${name} skipped: ${why}` } : { tone: "text-down", text: `${name} failed: ${why}` };
}

export function NotificationBell({ address }: { address: string }) {
  const idx = useAccountIndex(address);
  const now = useNow();
  const [seen, markSeen] = useSeen(address);
  // while it's open, "new" means new since the last look before this one
  const [lookedBefore, setLookedBefore] = useState<number | null>(null);
  const rules = new Map((idx.data?.rules ?? []).map((r) => [r.id, r]));
  const actions = (idx.data?.actions ?? [])
    .filter((a) => a.kind === "reactive" || a.kind === "owner-run" || a.kind === "arrival")
    .sort((x, y) => Number(y.callbackTimeMs ?? 0) - Number(x.callbackTimeMs ?? 0));
  const unread = actions.filter((a) => Number(a.callbackTimeMs ?? 0) > seen).length;

  return (
    <Popover
      onOpenChange={(open) => {
        if (!open) return setLookedBefore(null);
        setLookedBefore(seen);
        if (actions[0]) markSeen(Number(actions[0].callbackTimeMs ?? 0));
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={unread ? `What your rules did: ${unread} new` : "What your rules did"} className="relative">
          <BellIcon />
          {unread > 0 && (
            <span className="absolute top-1 right-1 flex min-w-4 items-center justify-center rounded-sm bg-signal px-1 text-[10px] leading-4 font-semibold text-signal-foreground num">{unread > 9 ? "9+" : unread}</span>
          )}
        </Button>
      </PopoverTrigger>
      {/* on a phone, nearly the screen's width with a margin; a 320 px panel on a desktop */}
      <PopoverContent align="end" collisionPadding={8} className="w-[calc(100vw-1rem)] p-0 sm:w-80">
        <div className="border-b px-4 py-3">
          <p className="text-sm font-medium">What your rules did</p>
          <p className="text-xs text-ink-3">Each opens its proof.</p>
        </div>
        {idx.isLoading ? (
          <div className="flex flex-col gap-3 px-4 py-4" aria-label="Loading">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : !idx.data && idx.isError ? (
          // the index down: unknown, never "nothing"
          <p className="px-4 py-6 text-center text-sm text-ink-2">Can&apos;t reach the index right now · retrying</p>
        ) : actions.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-ink-2">Nothing yet. When a rule acts, it shows here.</p>
        ) : (
          <ul className="max-h-96 divide-y overflow-y-auto">
            {actions.slice(0, SHOWN).map((a) => {
              const chain = chainById(a.chainId);
              if (!chain) return null;
              const l = line(a, a.ruleKey ? rules.get(a.ruleKey) : undefined);
              const at = Number(a.callbackTimeMs ?? 0);
              // a token order has no position: it opens on your Portfolio, where its row lives
              const isOrder = !a.tokenId || a.tokenId === "0";
              const href = isOrder ? `/account/${address}?action=${a.id}` : `/position/${chain.key}/${a.newTokenId ?? a.tokenId}?action=${a.id}`;
              const fresh = at > (lookedBefore ?? seen);
              const ms = a.proof?.latencyMs != null ? Number(a.proof.latencyMs) : null;
              return (
                <li key={a.id}>
                  <Link href={href} className="flex flex-col gap-0.5 px-4 py-2.5 hover:bg-muted/50">
                    <span className={`flex items-center gap-2 text-sm ${l.tone}`}>
                      {fresh && <span className="size-1.5 shrink-0 rounded-full bg-signal" aria-label="new" />}
                      {l.text}
                    </span>
                    <span className="text-xs text-ink-3 num">
                      {chain.name} · {isOrder ? "order" : `#${a.tokenId}`}
                      {ms != null ? ` · ${latency(ms, a.proof?.precision)}` : ""}
                      {at > 0 && now ? ` · ${ago(at, now)}` : ""}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        <Link href={`/account/${address}?tab=activity`} className="block border-t px-4 py-2.5 text-sm text-signal hover:bg-muted/50">
          All activity →
        </Link>
      </PopoverContent>
    </Popover>
  );
}
