"use client";

import { ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { StatusChip } from "@/components/marks/status-chip";
import { Stopwatch } from "@/components/marks/stopwatch";
import { ChainLogo } from "@/components/marks/token-pair";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import baselineBook from "@tsuneni/shared/latency/testnet-baseline.json";
import { ago, units } from "@/lib/format";
import type { ActionRow, RuleRow } from "@/lib/indexer";
import { ACTION, glyphOf, outcome, reasonText } from "@/lib/rules";
import { chainById, tokenOn } from "@/modes/testnet";

/** The bot baseline's measured loop per bot transaction (apps/baseline), for its rows' stopwatch. */
const botMs = new Map(
  (baselineBook as unknown as { rows: { bot: { tx: string; latencyMs: number } }[] }).rows.map((r) => [r.bot.tx.toLowerCase(), r.bot.latencyMs]),
);

/** A token order's fill in its tokens: "0.0012 WETH for 4.1 USDC". */
export function swapLine(a: ActionRow, rule: RuleRow | undefined): string | null {
  const chain = chainById(a.chainId);
  const pool = chain?.pools.find((x) => x.id.toLowerCase() === rule?.actionPool?.toLowerCase());
  if (!chain || !pool || !a.swappedIn || !a.swappedOut || a.zeroForOne == null) return null;
  const [tin, tout] = a.zeroForOne ? [pool.key.currency0, pool.key.currency1] : [pool.key.currency1, pool.key.currency0];
  const i = tokenOn(chain, tin);
  const o = tokenOn(chain, tout);
  return i && o ? `${units(a.swappedIn, i.decimals, 4)} ${i.symbol} for ${units(a.swappedOut, o.decimals, 4)} ${o.symbol}` : null;
}

const verb: Record<number, string> = {
  [ACTION.RERANGE]: "Re-ranged",
  [ACTION.EXIT]: "Exited",
  [ACTION.COLLECT]: "Collected fees",
  [ACTION.COMPOUND]: "Compounded fees",
  [ACTION.SWAP]: "Sold",
  [ACTION.MOVE]: "Moved",
  [ACTION.REBALANCE]: "Rebalanced",
};

export function actionTitle(a: ActionRow, rule: RuleRow | undefined) {
  if (a.kind === "arrival") return "Arrived through Across";
  const done = rule ? (verb[rule.action] ?? "Acted") : a.kind === "owner-run" ? "Owner's own action" : "Acted";
  const o = outcome(a.status, a.kind);
  if (o === "done") return done;
  const why = a.reason != null ? (reasonText[a.reason] ?? `reason ${a.reason}`) : "";
  return `${o === "skipped" ? "Skipped" : "Failed"}${why ? ` · ${why}` : ""}`;
}

export function useProofHref() {
  const pathname = usePathname();
  const params = useSearchParams();
  return (id: string) => {
    const next = new URLSearchParams(params.toString());
    next.set("action", id);
    return `${pathname}?${next.toString()}`;
  };
}

/** `unavailable`: the index can't be reached, so an empty list means unknown, not "nothing yet". */
export function ActivityList({ actions, rules, limit, empty, unavailable }: { actions: ActionRow[]; rules: RuleRow[]; limit?: number; empty?: string; unavailable?: boolean }) {
  const href = useProofHref();
  const byKey = new Map(rules.map((r) => [r.id, r]));
  const rows = limit ? actions.slice(0, limit) : actions;
  if (!rows.length)
    return (
      <Empty className="border border-dashed py-10">
        <EmptyHeader>
          <EmptyTitle>{unavailable ? "Can't reach the index right now" : "Nothing yet"}</EmptyTitle>
          {unavailable ? <EmptyDescription>Activity shows when it answers.</EmptyDescription> : empty && <EmptyDescription>{empty}</EmptyDescription>}
        </EmptyHeader>
      </Empty>
    );
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {rows.map((a) => {
        const rule = a.ruleKey ? byKey.get(a.ruleKey) : undefined;
        const chain = chainById(a.chainId);
        const o = outcome(a.status, a.kind);
        const p = a.proof;
        const ms = a.callbackTimeMs ? Number(a.callbackTimeMs) : null;
        return (
          <li key={a.id}>
            <Link
              href={href(a.id)}
              scroll={false}
              className="group flex items-center gap-3 px-4 py-3 outline-none hover:bg-muted/50 focus-visible:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-signal-soft">
                <RuleGlyph kind={rule ? glyphOf(rule) : "keep"} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium">{actionTitle(a, rule)}</span>
                  {a.kind === "owner-run" && <StatusChip tone="muted">Owner</StatusChip>}
                  {a.kind === "baseline" && <StatusChip tone="muted">Bot baseline</StatusChip>}
                  {o === "skipped" && <StatusChip tone="wait">Skipped</StatusChip>}
                  {o === "failed" && <StatusChip tone="down">Failed</StatusChip>}
                </span>
                <span className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-3">
                  {chain && <ChainLogo chain={chain} size={12} />}
                  {chain?.name}
                  {a.tokenId && a.tokenId !== "0" ? (
                    <span className="font-mono">#{a.fromTokenId && a.newTokenId ? `${a.fromTokenId} → #${a.newTokenId}` : a.tokenId}</span>
                  ) : a.newTokenId ? (
                    <span className="font-mono">#{a.newTokenId}</span>
                  ) : swapLine(a, rule) ? (
                    <span className="num">{swapLine(a, rule)}</span>
                  ) : null}
                  <span aria-hidden>·</span>
                  <span className="num">{ms ? ago(ms) : "—"}</span>
                </span>
              </span>
              {a.kind === "baseline" && botMs.has(a.callbackTx.toLowerCase()) && (
                <Stopwatch ms={botMs.get(a.callbackTx.toLowerCase())!} precision="ms" legs={[true, true]} names={["swap", "bot"]} className="items-end" />
              )}
              {a.kind === "reactive" && (
                <Stopwatch
                  ms={p?.latencyMs ? Number(p.latencyMs) : null}
                  precision={p?.precision}
                  legs={[!!p?.originTx, !!p?.reactiveTx, !!p?.callbackTx]}
                  className="items-end"
                />
              )}
              <ChevronRightIcon className="size-4 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5" aria-hidden />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
