"use client";
// The bell (the first-run flow, the shell's notification centre): what your rules did while you were away, newest
// first. Each line opens its proof; a rule that stopped on an open position says so. Unread = since you last opened
// it in this browser.

import { BellIcon, TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { isNotable, useSeen } from "./seen";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { useAccountIndex, useBudgets } from "@/features/data/hooks";
import { TRY_GRANT } from "@/modes/try";
import { useNow } from "@/hooks/use-now";
import { ago, amount as fmtAmount, latency, toNumber } from "@/lib/format";
import type { ActionRow, RuleRow } from "@/lib/indexer";
import { ACTION, canRenew, glyphOf, NEEDS_YOU, OUTCOME, ruleName, stateOf } from "@/lib/rules";
import { whyNot } from "@/lib/actions";
import { AmountText } from "@/components/marks/token-pair";
import { frameFor } from "@/lib/price";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { chainById, poolOn } from "@/modes/testnet";

const SHOWN = 8;

/** The pool's price frame for an action's rule (base/quote and decimals), when we know the pool. */
function frameOfRule(r: RuleRow | undefined) {
  const chain = r ? chainById(r.chainId) : undefined;
  const pool = chain && r?.actionPool ? poolOn(chain, r.actionPool) : undefined;
  return chain && pool ? frameFor(chain, pool.key.currency0, pool.key.currency1) : undefined;
}

const tokens = (raw: string | null, decimals: number) => (raw ? fmtAmount(toNumber(raw, decimals)) : "0");

/**
 * What happened, in rule.md's words with the amounts: "Sold 0.0005 WETH → 2.04 USDC", "Re-ranged #34602 → #34603",
 * "Exited #34604 · 0.0011 WETH + 3.1 USDC back". Skips and failures say why.
 */
function line(a: ActionRow, r: RuleRow | undefined) {
  // an owner-run action with a rule is Act now; without one it's Manage (re-centre or close by hand)
  const name = r ? ruleName[glyphOf(r)] : a.kind === "owner-run" ? "Manage" : "A rule";
  const glyph = r ? glyphOf(r) : ("keep" as const);
  if (a.status !== OUTCOME.DONE) {
    // the same words and colours as Activity and the proof sheet: a skip waits (amber), a failure is raspberry
    const why = whyNot(a, r) ?? "";
    return a.status === OUTCOME.SKIPPED ? { glyph, tone: "text-wait", text: `${name} skipped: ${why}` } : { glyph, tone: "text-down", text: `${name} failed: ${why}` };
  }
  // a token order that met no liquidity within its slippage: nothing swapped, the tokens went back
  if (a.swappedIn === "0") return { glyph, tone: "text-wait", text: `${name} not filled: tokens sent back` };
  const f = frameOfRule(r);
  const via = a.kind === "owner-run" && r ? " (Act now)" : "";
  let text = `${name} acted${via}`;
  if (f) {
    // token0/token1 → base/quote (the stable token is token0 on both testnets)
    const b0 = f.inverted ? "1" : "0";
    const amt = (which: "0" | "1", raw: string | null) => tokens(raw, which === "0" ? f.dec0 : f.dec1);
    const sym = (which: "0" | "1") => (which === b0 ? f.base.symbol : f.quote.symbol);
    if (r?.action === ACTION.SWAP && a.swappedIn) {
      const [inT, outT] = a.zeroForOne ? (["0", "1"] as const) : (["1", "0"] as const);
      text = `${inT === b0 ? "Sold" : "Spent"} ${amt(inT, a.swappedIn)} ${sym(inT)} → ${amt(outT, a.swappedOut)} ${sym(outT)}${via}`;
    } else if (r?.action === ACTION.RERANGE || a.newTokenId) {
      text = `Re-ranged #${a.fromTokenId ?? a.tokenId} → #${a.newTokenId}${via}`;
    } else if (r?.action === ACTION.EXIT) {
      const back = [a.returned0 && a.returned0 !== "0" ? `${amt("0", a.returned0)} ${sym("0")}` : null, a.returned1 && a.returned1 !== "0" ? `${amt("1", a.returned1)} ${sym("1")}` : null].filter(Boolean);
      text = `Exited #${a.tokenId}${back.length ? ` · ${back.join(" + ")} back` : ""}${via}`;
    } else if (r?.action === ACTION.COLLECT) {
      text = `Collected fees on #${a.tokenId}${via}`;
    } else if (r?.action === ACTION.COMPOUND) {
      text = `Compounded fees on #${a.tokenId}${via}`;
    }
  }
  return { glyph, tone: "text-up", text };
}

const nowS = () => Math.floor(Date.now() / 1000);

export function NotificationBell({ address }: { address: string }) {
  const idx = useAccountIndex(address);
  const now = useNow();
  const [seen, markSeen] = useSeen(address);
  // while it's open, "new" means new since the last look before this one
  const [lookedBefore, setLookedBefore] = useState<number | null>(null);
  const rules = new Map((idx.data?.rules ?? []).map((r) => [r.id, r]));
  const actions = (idx.data?.actions ?? [])
    .filter(isNotable)
    .sort((x, y) => Number(y.callbackTimeMs ?? 0) - Number(x.callbackTimeMs ?? 0));
  // what needs you, above what happened: a rule that stopped (on a position), a chain's gas budget running low
  // while rules run there (Try's top-up threshold), each with its fix
  const budgets = useBudgets(address);
  const live = (idx.data?.rules ?? []).filter((r) => stateOf(r) === "watching" || stateOf(r) === "mirroring");
  // a rule stops when its position closes too: only those on a position still open need you
  const open = new Set((idx.data?.positions ?? []).filter((p) => p.state === "open").map((p) => `${p.chainId}-${p.tokenId}`));
  // stopped on a position still open, or one the Watcher stopped calling (failed, expired, pool full): order or position
  const stopped = (idx.data?.rules ?? [])
    .filter((r) => {
      const st = stateOf(r);
      if (!NEEDS_YOU.includes(st)) return false;
      const order = !r.tokenId || r.tokenId === "0";
      return st === "stopped" ? !order && open.has(`${r.chainId}-${r.tokenId}`) : order || open.has(`${r.chainId}-${r.tokenId}`);
    })
    .slice(0, 3);
  const low = budgets
    .flatMap((q) => q.data ?? [])
    .filter((b) => b.current && b.balance < TRY_GRANT.budget.below && live.some((r) => r.chainId === b.chain.id));
  // a token allowance a live order (or waiting next step) fills from, ending within three days
  const ordersLive = (idx.data?.rules ?? []).filter((r) => r.action === 5 && ["watching", "mirroring", "waiting"].includes(stateOf(r)));
  const ending = budgets
    .flatMap((q) => q.data ?? [])
    .filter((b) => b.current)
    .flatMap((b) =>
      b.allowances
        .filter((a) => a.expiration - nowS() < 3 * 86_400 && ordersLive.some((r) => r.chainId === b.chain.id && r.tokenIn?.toLowerCase() === a.token.toLowerCase()))
        .map((a) => ({ chain: b.chain, a })),
    );
  const unread = actions.filter((a) => Number(a.callbackTimeMs ?? 0) > seen).length + stopped.filter((r) => Number(r.updatedAt) * 1000 > seen).length;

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
        {(stopped.length > 0 || low.length > 0 || ending.length > 0) && (
          <ul className="divide-y border-b bg-wait-soft/40">
            {stopped.map((r) => {
              const c = chainById(r.chainId);
              const order = !r.tokenId || r.tokenId === "0";
              const st = stateOf(r);
              return (
                <li key={r.id}>
                  <Link href={order ? `/account/${address}?tab=rules` : `/position/${c?.key}/${r.tokenId}`} className="flex items-start gap-2 px-4 py-2.5 text-sm hover:bg-muted/50">
                    <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-down" aria-hidden />
                    <span>
                      <span className="block text-down">
                        {order ? "Order" : ruleName[glyphOf(r)]} {st === "expired" ? "expired" : st === "unlisted" ? "isn't watched" : "stopped"}
                        {order ? "" : ` on #${r.tokenId}`}
                      </span>
                      <span className="block text-xs text-ink-3">
                        {c?.name} · {canRenew(r) ? "see why and renew it" : "see why"}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
            {ending.map(({ chain, a }) => (
              <li key={`${chain.id}-${a.token}`}>
                <Link href={`/token/${chain.key}/${a.token.toLowerCase()}`} className="flex items-start gap-2 px-4 py-2.5 text-sm hover:bg-muted/50">
                  <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-wait" aria-hidden />
                  <span>
                    <span className="block">
                      {a.symbol} allowance ends {new Date(a.expiration * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                    </span>
                    <span className="block text-xs text-ink-3">{chain.name} · your orders on it stop filling then · place one again to extend it</span>
                  </span>
                </Link>
              </li>
            ))}
            {low.map((b) => (
              <li key={b.executor}>
                <Link href={`/account/${address}`} className="flex items-start gap-2 px-4 py-2.5 text-sm hover:bg-muted/50">
                  <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-wait" aria-hidden />
                  <span>
                    <span className="block">Gas budget low on {b.chain.name}</span>
                    <span className="block text-xs text-ink-3">Your rules there skip when it runs out · Top up</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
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
                      <RuleGlyph kind={l.glyph} className="shrink-0" />
                      <span className="min-w-0"><AmountText text={l.text} size={12} /></span>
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
        <Link href={`/account/${address}?tab=activity`} className="block border-t px-4 py-2.5 text-sm text-signal-ink hover:bg-muted/50">
          All activity →
        </Link>
      </PopoverContent>
    </Popover>
  );
}
