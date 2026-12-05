"use client";
// What your rules did and what needs you, for the account drawer (the shell's notification centre). Needs-you items
// come first, each with its fix: a rule that stopped on an open position, a token allowance an order fills from that
// ends soon, a chain's gas budget running low while rules run there, and the bot's position checks (out of range or
// near an edge with nothing keeping it in range, an order not filled). Each has Plan it for Ask Tsuneni. Then the
// latest actions, each opening its proof.
// Unread = since you last opened the drawer in this browser (useSeen).

import { useQueries } from "@tanstack/react-query";
import { MessageSquareTextIcon, TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAsk } from "@/features/agent/ask-context";
import { DotParts } from "@/components/marks/dot-parts";
import { AmountText, ChainBadge } from "@/components/marks/token-pair";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { Skeleton } from "@/components/ui/skeleton";
import { useAccountIndex, useBudgets } from "@/features/data/hooks";
import { useNow } from "@/hooks/use-now";
import { whyNot } from "@/lib/actions";
import { walletTabHref } from "@/lib/address";
import { readSlot0 } from "@/lib/chain";
import { amount as fmtAmount, toNumber } from "@/lib/format";
import type { ActionRow, RuleRow } from "@/lib/indexer";
import { frameFor } from "@/lib/price";
import { ACTION, canRenew, glyphOf, NEEDS_YOU, OUTCOME, type GlyphKind, stateOf } from "@/lib/rules";
import { actionVerb, jobName } from "@/lib/words";
import { cn } from "@/lib/utils";
import { chainById, poolOn } from "@/modes/testnet";
import { TRY_GRANT } from "@/modes/try";
import { isNotable, useSeen } from "./seen";

/** The pool's price frame for an action's rule (base/quote and decimals), when we know the pool. */
function frameOfRule(r: RuleRow | undefined) {
  const chain = r ? chainById(r.chainId) : undefined;
  const pool = chain && r?.actionPool ? poolOn(chain, r.actionPool) : undefined;
  return chain && pool ? frameFor(chain, pool.key.currency0, pool.key.currency1) : undefined;
}

const tokens = (raw: string | null, decimals: number) => (raw ? fmtAmount(toNumber(raw, decimals)) : "0");

export type ActionLine = { glyph: GlyphKind; tone: string; verb: string; caption: string; rule: string };

/**
 * One action as a verb over what moved ("Sold" · "0.0005 WETH → 2.04 USDC", "Re-ranged" · "#34602 → #34603").
 * Skips and failures say why; a token order that met no liquidity says it wasn't filled.
 */
export function actionLine(a: ActionRow, r: RuleRow | undefined): ActionLine {
  // an owner-run action with a rule is Act now; without one it's Manage (re-centre or close by hand)
  const rule = r ? jobName(r) + (a.kind === "owner-run" ? " · Act now" : "") : a.kind === "owner-run" ? "Manage" : "A rule";
  const glyph = r ? glyphOf(r) : ("keep" as const);
  if (a.status !== OUTCOME.DONE) {
    const why = whyNot(a, r) ?? "";
    return a.status === OUTCOME.SKIPPED ? { glyph, tone: "text-wait", verb: "Skipped", caption: why, rule } : { glyph, tone: "text-down", verb: "Failed", caption: why, rule };
  }
  if (a.swappedIn === "0") return { glyph, tone: "text-wait", verb: "Not filled", caption: "Tokens sent back", rule };
  const f = frameOfRule(r);
  if (f) {
    // token0/token1 → base/quote (the stable token is token0 on both testnets)
    const b0 = f.inverted ? "1" : "0";
    const amt = (which: "0" | "1", raw: string | null) => tokens(raw, which === "0" ? f.dec0 : f.dec1);
    const sym = (which: "0" | "1") => (which === b0 ? f.base.symbol : f.quote.symbol);
    if (r?.action === ACTION.SWAP && a.swappedIn) {
      const [inT, outT] = a.zeroForOne ? (["0", "1"] as const) : (["1", "0"] as const);
      return { glyph, tone: "text-up", verb: actionVerb(a, r, f), caption: `${amt(inT, a.swappedIn)} ${sym(inT)} → ${amt(outT, a.swappedOut)} ${sym(outT)}`, rule };
    }
    if (r?.action === ACTION.RERANGE || a.newTokenId) return { glyph, tone: "text-up", verb: "Re-ranged", caption: `#${a.fromTokenId ?? a.tokenId} → #${a.newTokenId}`, rule };
    if (r?.action === ACTION.EXIT) {
      const back = [a.returned0 && a.returned0 !== "0" ? `${amt("0", a.returned0)} ${sym("0")}` : null, a.returned1 && a.returned1 !== "0" ? `${amt("1", a.returned1)} ${sym("1")}` : null].filter(Boolean);
      return { glyph, tone: "text-up", verb: actionVerb(a, r, f), caption: `#${a.tokenId}${back.length ? ` · ${back.join(" + ")} back` : ""}`, rule };
    }
    if (r?.action === ACTION.COLLECT) return { glyph, tone: "text-up", verb: "Collected fees", caption: `#${a.tokenId}`, rule };
    if (r?.action === ACTION.COMPOUND) return { glyph, tone: "text-up", verb: "Compounded fees", caption: `#${a.tokenId}`, rule };
  }
  // the same verb the hover cards use: Moved, Rebalanced, … ("Acted" only when the rule isn't indexed)
  return { glyph, tone: "text-up", verb: actionVerb(a, r, f ?? undefined), caption: a.tokenId && a.tokenId !== "0" ? `#${a.tokenId}` : "Order", rule };
}

/** How long ago, as the reference's activity writes it: "now", "5m", "3h", "2d", then a short date past a week. A
 *  clock time ("2:59") would read as a duration in a product about seconds. */
export function shortTime(ms: number, now: number) {
  const s = Math.max(0, (now - ms) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86_400) return `${Math.floor(s / 86_400)}d`;
  return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

const nowS = () => Math.floor(Date.now() / 1000);

/** Where an action's proof opens: its position (the new one after a re-range), or Portfolio for a token order. */
export function actionHref(a: ActionRow, address: string): string | null {
  const chain = chainById(a.chainId);
  if (!chain) return null;
  const isOrder = !a.tokenId || a.tokenId === "0";
  return isOrder ? `/portfolio/${address}?action=${a.id}` : `/positions/v4/${chain.key}/${a.newTokenId ?? a.tokenId}?action=${a.id}`;
}

/**
 * A toast each time one of your rules acts while you're here: the verb and the rule, what moved, and View to open the
 * proof. What the index already held when the page loaded never toasts (that's the drawer's Recent activity).
 */
/** One action as a toast: its verb and rule, the caption under it, and View, which opens it. */
export function toastAction(a: Inbox["actions"][number], address: string, inbox: Pick<Inbox, "rules">, go: (href: string) => void) {
  const href = actionHref(a, address);
  const l = actionLine(a, a.ruleKey ? inbox.rules.get(a.ruleKey) : undefined);
  const show = l.tone === "text-down" ? toast.error : l.tone === "text-wait" ? toast.warning : toast.success;
  show(`${l.verb} · ${l.rule}`, { id: a.id, description: l.caption, action: href ? { label: "View", onClick: () => go(href) } : undefined });
}

export function useActionToasts(address: string, inbox: Inbox) {
  const router = useRouter();
  const known = useRef<{ address: string; ids: Set<string> } | null>(null);
  const data = inbox.idx.data;
  useEffect(() => {
    if (!data) return;
    if (known.current?.address !== address) {
      known.current = { address, ids: new Set(inbox.actions.map((a) => a.id)) };
      return;
    }
    for (const a of inbox.actions) {
      if (known.current.ids.has(a.id)) continue;
      known.current.ids.add(a.id);
      toastAction(a, address, inbox, router.push);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the index answers again
  }, [data, address]);
}

/** One thing that needs you, with its fix (href) and, for Ask Tsuneni, the words its Plan it opens the panel with. */
export type NeedItem = { key: string; href: string; tone: "down" | "wait"; title: string; detail: string; at: number; ask?: string };

/** How near a range edge counts as near (the bot's default threshold): 2 % of the price, ≈ 198 ticks. */
const NEAR_EDGE_PCT = 2;
/** An order that met no liquidity stays a suggestion this long. */
const UNFILLED_FOR_MS = 3 * 86_400_000;
const pctOfTicks = (d: number) => (1.0001 ** d - 1) * 100;
const bare = (name: string | undefined) => name?.replace(/ Sepolia$/, "") ?? "";

/** Everything the drawer and the wallet button read: what needs you, the latest actions and the unread count. */
export function useInbox(address: string) {
  const idx = useAccountIndex(address);
  const budgets = useBudgets(address);
  const nowMs = useNow();
  const [seen, markSeen] = useSeen(address);
  const rules = new Map((idx.data?.rules ?? []).map((r) => [r.id, r]));
  const actions = (idx.data?.actions ?? []).filter(isNotable).sort((x, y) => Number(y.callbackTimeMs ?? 0) - Number(x.callbackTimeMs ?? 0));
  const live = (idx.data?.rules ?? []).filter((r) => stateOf(r) === "watching" || stateOf(r) === "mirroring");
  // a rule stops when its position closes too: only those on a position still open need you
  const open = new Set((idx.data?.positions ?? []).filter((p) => p.state === "open").map((p) => `${p.chainId}-${p.tokenId}`));
  // today's price of each pool an open position sits in, to tell in range from out (the same cache as the pool pages)
  const openIn = (idx.data?.positions ?? []).filter((p) => p.state === "open" && p.pool && p.lower != null && p.upper != null);
  const pools = [...new Set(openIn.map((p) => `${p.chainId}:${p.pool}`))];
  const slots = useQueries({
    queries: pools.map((k) => {
      const [chainId, poolId] = k.split(":") as [string, `0x${string}`];
      return { queryKey: ["slot0", Number(chainId), poolId], queryFn: () => readSlot0(Number(chainId), poolId), refetchInterval: 15_000 };
    }),
  });
  const tickOf = (chainId: number, pool: string) => slots[pools.indexOf(`${chainId}:${pool}`)]?.data?.tick;
  const watched = new Set(live.filter((r) => r.action === ACTION.RERANGE).map((r) => `${r.chainId}-${r.tokenId}`));
  const needs: NeedItem[] = [];
  for (const r of idx.data?.rules ?? []) {
    const st = stateOf(r);
    if (!NEEDS_YOU.includes(st)) continue;
    const order = !r.tokenId || r.tokenId === "0";
    if (!(st === "stopped" ? !order && open.has(`${r.chainId}-${r.tokenId}`) : order || open.has(`${r.chainId}-${r.tokenId}`))) continue;
    const c = chainById(r.chainId);
    needs.push({
      key: r.id,
      href: order ? walletTabHref(address, "rules") : `/positions/v4/${c?.key}/${r.tokenId}`,
      tone: "down",
      title: `${order ? "Order" : jobName(r)} ${st === "expired" ? "expired" : st === "unlisted" ? "isn't watched" : "stopped"}${order ? "" : ` on #${r.tokenId}`}`,
      detail: `${c?.name ?? ""} · ${canRenew(r) ? "see why and renew it" : "see why"}`,
      at: Number(r.updatedAt) * 1000,
      ask: `${order ? "My order" : `${jobName(r)} on my position #${r.tokenId}`} on ${bare(c?.name)} ${st === "expired" ? "expired" : "stopped"}. Why, and how do I set it again?`,
    });
    if (needs.length >= 3) break;
  }
  // the bot's position checks (apps/bot/src/alerts.ts), on today's state: out of range, or near an edge, with nothing
  // keeping it in range. Past two out of range they're one item (a wallet that let many drift reads as one job)
  const outs: { p: (typeof openIn)[number]; chain: ReturnType<typeof chainById> }[] = [];
  let edges = 0;
  for (const p of openIn) {
    if (watched.has(`${p.chainId}-${p.tokenId}`)) continue;
    const tick = tickOf(p.chainId, p.pool!);
    if (tick == null) continue;
    const c = chainById(p.chainId);
    if (tick < p.lower! || tick >= p.upper!) {
      outs.push({ p, chain: c });
      continue;
    }
    const pct = pctOfTicks(Math.min(tick - p.lower!, p.upper! - tick));
    if (pct > NEAR_EDGE_PCT || edges++ >= 2) continue;
    needs.push({
      key: `edge-${p.id}`,
      href: `/positions/v4/${c?.key}/${p.tokenId}`,
      tone: "wait",
      title: `#${p.tokenId} is ${pct.toFixed(1)}% from its range edge`,
      detail: `${c?.name ?? ""} · nothing keeps it in range`,
      at: 0,
      ask: `My position #${p.tokenId} on ${bare(c?.name)} is ${pct.toFixed(1)}% from its range edge with no rule on it. Plan keeping it in range.`,
    });
  }
  if (outs.length > 2) {
    const where = [...new Set(outs.map((o) => o.chain?.name ?? ""))].join(", ");
    const list = outs.map((o) => `#${o.p.tokenId} on ${bare(o.chain?.name)}`).join(", ");
    needs.push({
      key: "out-many",
      href: walletTabHref(address, "positions"),
      tone: "wait",
      title: `${outs.length} positions are out of range`,
      detail: `${where} · earning no fees · nothing keeps them in range`,
      at: 0,
      ask: `${outs.length} of my positions are out of range and nothing watches them: ${list}. Plan keeping them in range.`,
    });
  } else
    for (const { p, chain: c } of outs)
      needs.push({
        key: `out-${p.id}`,
        href: `/positions/v4/${c?.key}/${p.tokenId}`,
        tone: "wait",
        title: `#${p.tokenId} is out of range`,
        detail: `${c?.name ?? ""} · earning no fees · nothing keeps it in range`,
        at: 0,
        ask: `My position #${p.tokenId} on ${bare(c?.name)} is out of range and nothing watches it. Plan keeping it in range.`,
      });
  // a token order that met no liquidity within its slippage: its tokens came back and it completed (once the clock
  // reads: useNow is 0 on the server)
  for (const a of nowMs ? actions : []) {
    const r = a.ruleKey ? rules.get(a.ruleKey) : undefined;
    const at = Number(a.callbackTimeMs ?? 0);
    if (r?.action !== ACTION.SWAP || a.status !== OUTCOME.DONE || a.swappedIn !== "0" || nowMs - at > UNFILLED_FOR_MS) continue;
    const c = chainById(a.chainId);
    needs.push({
      key: `unfilled-${a.id}`,
      href: `/portfolio/${address}?action=${a.id}`,
      tone: "wait",
      title: "Order not filled",
      detail: `${c?.name ?? ""} · no liquidity within its slippage · tokens sent back`,
      at,
      ask: `My order on ${bare(c?.name)} wasn't filled: no liquidity within its slippage, and the tokens came back. Plan it again.`,
    });
    break;
  }
  // a token allowance a live order (or waiting next step) fills from, ending within three days
  const ordersLive = (idx.data?.rules ?? []).filter((r) => r.action === ACTION.SWAP && ["watching", "mirroring", "waiting"].includes(stateOf(r)));
  for (const b of budgets.flatMap((q) => q.data ?? []).filter((b) => b.current)) {
    for (const a of b.allowances) {
      if (a.expiration - nowS() >= 3 * 86_400 || !ordersLive.some((r) => r.chainId === b.chain.id && r.tokenIn?.toLowerCase() === a.token.toLowerCase())) continue;
      needs.push({
        key: `allow-${b.chain.id}-${a.token}`,
        href: `/explore/tokens/${b.chain.key}/${a.token.toLowerCase()}`,
        tone: "wait",
        title: `${a.symbol} allowance ends ${new Date(a.expiration * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`,
        detail: `${b.chain.name} · your orders on it stop filling then · place one again to extend it`,
        at: 0,
      });
    }
    // Try's top-up threshold: the rules there skip once it runs out
    if (b.balance < TRY_GRANT.budget.below && live.some((r) => r.chainId === b.chain.id))
      needs.push({
        key: `gas-${b.executor}`,
        href: `/portfolio/${address}`,
        tone: "wait",
        title: `Gas budget low on ${b.chain.name}`,
        detail: "Your rules there skip when it runs out · Top up",
        at: 0,
        ask: `My gas budget on ${bare(b.chain.name)} is low. How long will it last, and what does topping it up cost?`,
      });
  }
  const unread = actions.filter((a) => Number(a.callbackTimeMs ?? 0) > seen).length + needs.filter((n) => n.at > seen).length;
  const markRead = () => {
    const newest = Math.max(Number(actions[0]?.callbackTimeMs ?? 0), ...needs.map((n) => n.at));
    if (newest > seen) markSeen(newest);
  };
  return { idx, rules, actions, needs, unread, seen, markRead };
}

export type Inbox = ReturnType<typeof useInbox>;

/** Needs-you items, each with its fix, and Plan it: Ask Tsuneni opens with that event as the first message (the model
 *  runs only then). */
export function NeedsYou({ needs, onGo, limit }: { needs: NeedItem[]; onGo?: () => void; limit?: number }) {
  const ask = useAsk();
  if (needs.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1">
      {needs.slice(0, limit).map((n) => (
        <li key={n.key} className="flex items-center gap-1 rounded-md bg-surface2 pr-2 hover:bg-surface2-hovered">
          <Link href={n.href} onClick={onGo} className="flex min-w-0 flex-1 items-start gap-3 px-3 py-2.5">
            <TriangleAlertIcon className={cn("mt-0.5 size-4 shrink-0", n.tone === "down" ? "text-critical" : "text-warning")} aria-hidden />
            <span className="min-w-0">
              {/* the title's last two words stay together; the detail breaks only between its "·" parts, no line ending on a dot */}
              <span className={cn("block text-sm font-medium text-balance", n.tone === "down" && "text-critical")}>{n.title.replace(/ (\S+)$/, "\u00a0$1")}</span>
              <DotParts parts={n.detail.split(" · ")} className="text-xs text-neutral2" />
            </span>
          </Link>
          {n.ask && (
            <Button
              variant="secondary"
              size="sm"
              className="shrink-0 gap-1"
              onClick={() => {
                onGo?.();
                ask.ask(n.ask!);
              }}
            >
              {/* the header's Ask mark: Plan it opens that same panel */}
              <MessageSquareTextIcon className="size-4 text-neutral2" aria-hidden />
              Plan it
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The latest actions as activity rows: the rule's mark, the verb over what moved, the time. Each opens its proof. */
export function ActivityRows({ address, inbox, limit, freshAfter, onGo }: { address: string; inbox: Inbox; limit: number; freshAfter?: number; onGo?: () => void }) {
  const now = useNow();
  if (inbox.idx.isLoading)
    return (
      <div className="flex flex-col gap-3 py-1" aria-label="Loading">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton className="size-10 rounded-full" />
            <span className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-4 w-40" />
            </span>
          </div>
        ))}
      </div>
    );
  // the index down: unknown, never "nothing"
  if (!inbox.idx.data && inbox.idx.isError) return <p className="py-3 text-sm text-neutral2">Can&apos;t reach the index right now · retrying</p>;
  if (inbox.actions.length === 0) return <p className="py-3 text-sm text-neutral2">No activity yet. When a rule acts, it shows here.</p>;
  return (
    <ul className="flex flex-col">
      {inbox.actions.slice(0, limit).map((a) => {
        // a token order has no position: it opens on your Portfolio, where its row lives
        const href = actionHref(a, address);
        if (!href) return null;
        const l = actionLine(a, a.ruleKey ? inbox.rules.get(a.ruleKey) : undefined);
        const at = Number(a.callbackTimeMs ?? 0);
        const fresh = freshAfter != null && at > freshAfter;
        return (
          <li key={a.id}>
            <Link href={href} onClick={onGo} className="-mx-2 flex items-center gap-3 rounded-md px-2 py-2 hover:bg-surface1-hovered">
              <span className="relative flex size-10 shrink-0 items-center justify-center rounded-full bg-surface2">
                <RuleGlyph kind={l.glyph} size={24} weight={1.9} />
                {fresh && <span className="absolute top-0 right-0 size-2.5 rounded-full border-2 border-surface1 bg-accent1" aria-label="new" />}
                {chainById(a.chainId) && <ChainBadge chain={chainById(a.chainId)!} size={36} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-neutral2">
                  <span className={l.tone}>{l.verb}</span> · {l.rule}
                </span>
                <span className="block truncate text-base">
                  <AmountText text={l.caption} size={14} />
                </span>
              </span>
              <span className="shrink-0 self-start pt-0.5 text-xs text-neutral2 num">{at > 0 && now ? shortTime(at, now) : ""}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
