"use client";

import { ChevronRightIcon, ExternalLinkIcon, FuelIcon, MinusCircleIcon, PlusCircleIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { StatusChip } from "@/components/marks/status-chip";
import { Stopwatch } from "@/components/marks/stopwatch";
import { ChainLogo } from "@/components/marks/token-pair";
import baselineBook from "@tsuneni/shared/latency/testnet-baseline.json";
import { ago, units } from "@/lib/format";
import type { ActionRow, CashFlowRow, LedgerRow, RuleRow } from "@/lib/indexer";
import { ACTION, glyphOf, outcome, reasonText, ruleName } from "@/lib/rules";
import { chainById, explorerTx, tokenOn, poolOn } from "@/modes/testnet";

/** The bot baseline's measured loop per bot transaction (apps/baseline), for its rows' stopwatch. */
const botMs = new Map(
  (baselineBook as unknown as { rows: { bot: { tx: string; latencyMs: number } }[] }).rows.map((r) => [r.bot.tx.toLowerCase(), r.bot.latencyMs]),
);

/** A token order's fill in its tokens: "0.0012 WETH for 4.1 USDC". */
export function swapLine(a: ActionRow, rule: RuleRow | undefined): string | null {
  const chain = chainById(a.chainId);
  const pool = chain && rule?.actionPool ? poolOn(chain, rule.actionPool) : undefined;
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

/** What an exit (or any payout) sent back to the wallet, in the pool's two tokens. */
export function backLine(a: ActionRow, rule: RuleRow | undefined): string | null {
  const chain = chainById(a.chainId);
  const pool = chain && rule?.actionPool ? poolOn(chain, rule.actionPool) : undefined;
  if (!chain || !pool) return null;
  const parts = [
    [pool.key.currency0, a.returned0],
    [pool.key.currency1, a.returned1],
  ]
    .filter(([, v]) => v && v !== "0")
    .map(([t, v]) => {
      const tok = tokenOn(chain, t as string);
      return tok ? `${units(v as string, tok.decimals, 4)} ${tok.symbol}` : null;
    })
    .filter(Boolean);
  return parts.length ? `${parts.join(" + ")} back` : null;
}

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

/** A position's own liquidity change (Add, Remove, the opening deposit) as a row: "Added 0.35 USDC + 0.0001 WETH". */
function FlowRow({ f }: { f: CashFlowRow }) {
  const chain = chainById(f.chainId);
  const pool = chain ? poolOn(chain, f.poolId) : undefined;
  const t0 = chain && pool ? tokenOn(chain, pool.key.currency0) : undefined;
  const t1 = chain && pool ? tokenOn(chain, pool.key.currency1) : undefined;
  const added = BigInt(f.liquidityDelta) > 0n;
  const abs = (x: string) => (x.startsWith("-") ? x.slice(1) : x);
  const amounts = [t0 && BigInt(f.amount0) !== 0n && `${units(abs(f.amount0), t0.decimals, 4)} ${t0.symbol}`, t1 && BigInt(f.amount1) !== 0n && `${units(abs(f.amount1), t1.decimals, 4)} ${t1.symbol}`]
    .filter(Boolean)
    .join(" + ");
  return (
    <li>
      <a href={chain ? explorerTx(chain.id, f.tx as `0x${string}`) : "#"} target="_blank" rel="noreferrer" className="group flex items-center gap-3 px-4 py-3 hover:bg-muted/50">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted">{added ? <PlusCircleIcon className="size-4 text-up" /> : <MinusCircleIcon className="size-4 text-ink-2" />}</span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-sm font-medium">{added ? "Added liquidity" : "Removed liquidity"}</span>
            <StatusChip tone="muted">Owner</StatusChip>
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-3">
            {chain && <ChainLogo chain={chain} size={12} />}
            <span className="font-mono">#{f.tokenId}</span>
            {amounts && <span className="num">· {amounts}</span>}
            <span aria-hidden>·</span>
            <span className="num">{ago(Number(f.time) * 1000)}</span>
          </span>
        </span>
        <ExternalLinkIcon className="size-4 shrink-0 text-ink-3" aria-hidden />
      </a>
    </li>
  );
}

const ledgerTitle: Record<LedgerRow["kind"], string> = {
  created: "Rule saved",
  edited: "Rule edited",
  paused: "Rule paused",
  resumed: "Rule resumed",
  renewed: "Rule renewed",
  started: "Next step started",
  deleted: "Rule deleted",
  "topped-up": "Gas budget topped up",
  funded: "Gas budget funded by Try",
  withdrew: "Gas budget taken back",
};

/** A rule change or a budget move (not an action): what it was, on which rule, with its transaction. */
function LedgerItem({ l, rule }: { l: LedgerRow; rule: RuleRow | undefined }) {
  const chain = chainById(l.chainId);
  const budgetMove = l.kind === "topped-up" || l.kind === "funded" || l.kind === "withdrew";
  const detail = budgetMove
    ? `${l.kind === "withdrew" ? "−" : "+"}${units(l.amount ?? "0", 18, 4)} ETH · now ${units(l.balance ?? "0", 18, 4)} ETH`
    : rule
      ? `${ruleName[glyphOf(rule)]}${rule.tokenId && rule.tokenId !== "0" ? ` · #${rule.tokenId}` : " · order"}${l.version && l.version > 1 ? ` · v${l.version}` : ""}`
      : `rule ${l.ruleId ?? ""}`;
  return (
    <li>
      <a href={chain ? explorerTx(chain.id, l.tx as `0x${string}`) : "#"} target="_blank" rel="noreferrer" className="group flex items-center gap-3 px-4 py-3 hover:bg-muted/50">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted">
          {budgetMove ? <FuelIcon className="size-4 text-ink-2" /> : rule ? <RuleGlyph kind={glyphOf(rule)} /> : <PlusCircleIcon className="size-4 text-ink-2" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-sm font-medium">{ledgerTitle[l.kind]}</span>
            <StatusChip tone="muted">{l.kind === "funded" ? "Try" : "Owner"}</StatusChip>
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-3">
            {chain && <ChainLogo chain={chain} size={12} />}
            <span className="num">{detail}</span>
            <span aria-hidden>·</span>
            <span className="num">{ago(Number(l.time) * 1000)}</span>
          </span>
        </span>
        <ExternalLinkIcon className="size-4 shrink-0 text-ink-3" aria-hidden />
      </a>
    </li>
  );
}

/** `unavailable`: the index can't be reached, so an empty list means unknown, not "nothing yet". `flows`: the
 *  position's own liquidity changes; those made by an action (a re-range's, an exit's) are already its row. */
export function ActivityList({
  actions,
  rules,
  limit,
  empty,
  unavailable,
  flows = [],
  ledger = [],
}: {
  actions: ActionRow[];
  rules: RuleRow[];
  limit?: number;
  empty?: string;
  unavailable?: boolean;
  flows?: CashFlowRow[];
  /** rule changes and budget moves, merged in by time */
  ledger?: LedgerRow[];
}) {
  const href = useProofHref();
  const byKey = new Map(rules.map((r) => [r.id, r]));
  const actionTxs = new Set(actions.map((a) => a.callbackTx.toLowerCase()));
  const own = flows.filter((f) => !actionTxs.has(f.tx.toLowerCase()));
  // one list, newest first: actions by their callback time, flows by their block time
  const merged = [
    ...actions.map((a) => ({ at: a.callbackTimeMs ? Number(a.callbackTimeMs) : 0, a, f: null as CashFlowRow | null, l: null as LedgerRow | null })),
    ...own.map((f) => ({ at: Number(f.time) * 1000, a: null as ActionRow | null, f, l: null as LedgerRow | null })),
    ...ledger.map((l) => ({ at: Number(l.time) * 1000, a: null as ActionRow | null, f: null as CashFlowRow | null, l })),
  ].sort((x, y) => y.at - x.at);
  const entries = limit ? merged.slice(0, limit) : merged;
  if (!entries.length)
    return (
      <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-ink-2">
        {unavailable ? "Can't reach the index right now · activity shows when it answers." : `Nothing yet${empty ? ` · ${empty}` : "."}`}
      </p>
    );
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {entries.map((e) => {
        if (e.f) return <FlowRow key={e.f.id} f={e.f} />;
        if (e.l) return <LedgerItem key={e.l.id} l={e.l} rule={e.l.ruleKey ? byKey.get(e.l.ruleKey) : undefined} />;
        const a = e.a!;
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
                    <>
                      <span className="font-mono">#{a.fromTokenId && a.newTokenId ? `${a.fromTokenId} → #${a.newTokenId}` : a.tokenId}</span>
                      {/* an exit's payout: what reached the wallet */}
                      {backLine(a, rule) && <span className="num">· {backLine(a, rule)}</span>}
                    </>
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
