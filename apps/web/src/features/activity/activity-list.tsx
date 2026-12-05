"use client";

import { Pager, usePaged } from "@/components/ui/pager";
import { ChevronRightIcon, ExternalLinkIcon, FuelIcon, MinusCircleIcon, PlusCircleIcon, UsersIcon } from "lucide-react";
import Link from "next/link";
import { getAddress } from "viem";
import { usePathname, useSearchParams } from "next/navigation";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { StatusChip } from "@/components/marks/status-chip";
import { Stopwatch } from "@/components/marks/stopwatch";
import { AmountText, ChainLogo } from "@/components/marks/token-pair";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import baselineBook from "@tsuneni/shared/latency/testnet-baseline.json";
import { ago, shortHash, units } from "@/lib/format";
import type { ActionRow, CashFlowRow, CopyRow, FollowRow, LedgerRow, RuleRow } from "@/lib/indexer";
import { copyChip, copyTitle, copyWhy, leaderWords, swapWords } from "@/features/follow/copy-words";
import { ACTION, glyphOf, ruleFrame, shortLabel } from "@/lib/rules";
import { jobName } from "@/lib/words";
import { chainById, explorerTx, tokenOn, poolOn } from "@/modes/testnet";

/** The bot baseline's measured loop per bot transaction (apps/baseline), for its rows' stopwatch. */
const botMs = new Map(
  (baselineBook as unknown as { rows: { bot: { tx: string; latencyMs: number } }[] }).rows.map((r) => [r.bot.tx.toLowerCase(), r.bot.latencyMs]),
);

import { actionTitle, backLine, outcomeChip, rowTitle, swapLine } from "@/lib/actions";

export { actionTitle, backLine, swapLine };

/** A row's second line: items wrap whole, and no line starts or ends on "·" (DotParts' rule, for any children). Each item
 *  carries its dot in a hanging strip on its left; the line starts one strip to the left of its frame and clips that
 *  strip, so the first dot of every line is hidden. */
const META =
  "mt-0.5 -ml-[1.2em] flex flex-wrap items-center gap-y-0.5 text-xs whitespace-nowrap text-ink-3 [clip-path:inset(-4px_-4px_-4px_1.2em)] [&>*]:relative [&>*]:pl-[1.2em] [&>*]:before:absolute [&>*]:before:inset-y-0 [&>*]:before:left-0 [&>*]:before:flex [&>*]:before:w-[1.2em] [&>*]:before:items-center [&>*]:before:justify-center [&>*]:before:content-['·']";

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
        <span className="flex w-5 shrink-0 items-center justify-center">{added ? <PlusCircleIcon className="size-4 text-up" /> : <MinusCircleIcon className="size-4 text-ink-2" />}</span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-sm font-medium">{added ? "Added liquidity" : "Removed liquidity"}</span>
            <StatusChip tone="muted">Owner</StatusChip>
          </span>
          <span className={META}>
            <span className="inline-flex items-center gap-1.5">
              {chain && <ChainLogo chain={chain} size={12} />}
              <span className="font-mono">#{f.tokenId}</span>
            </span>
            {amounts && <span className="num"><AmountText text={amounts} size={11} /></span>}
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
  "copy-armed": "A copy armed its protection",
  followed: "Started copying a wallet",
  "follow-edited": "Copy settings edited",
  "follow-paused": "Copying paused",
  "follow-resumed": "Copying resumed",
  unfollowed: "Stopped following",
};

/** A rule change or a budget move (not an action): what it was, on which rule, with its transaction. */
function LedgerItem({ l, rule, follow }: { l: LedgerRow; rule: RuleRow | undefined; follow?: FollowRow }) {
  const chain = chainById(l.chainId);
  const budgetMove = l.kind === "topped-up" || l.kind === "funded" || l.kind === "withdrew";
  // the CopyExecutor keeps its own budget (it pays copies): its moves say "Copy budget"
  const copyBudget = budgetMove && !!chain?.copyExecutor && l.executor.toLowerCase() === chain.copyExecutor.toLowerCase();
  const title = copyBudget ? ledgerTitle[l.kind].replace("Gas budget", "Copy budget") : ledgerTitle[l.kind];
  const followRow = l.kind === "followed" || l.kind === "follow-edited" || l.kind === "follow-paused" || l.kind === "follow-resumed" || l.kind === "unfollowed";
  const detail = budgetMove
    ? `${l.kind === "withdrew" ? "−" : "+"}${units(l.amount ?? "0", 18, 4)} ETH · now ${units(l.balance ?? "0", 18, 4)} ETH`
    : followRow
      ? `${follow ? `${shortHash(follow.leader)} · ${follow.action === 8 ? "positions" : "swaps"}` : "a wallet"}${l.version && l.version > 1 ? ` · v${l.version}` : ""}`
      : rule
      ? `${jobName(rule)}${rule.tokenId && rule.tokenId !== "0" ? ` · #${rule.tokenId}` : " · order"}${l.version && l.version > 1 ? ` · v${l.version}` : ""}`
      : `rule ${l.ruleId ?? ""}`;
  return (
    <li>
      <a href={chain ? explorerTx(chain.id, l.tx as `0x${string}`) : "#"} target="_blank" rel="noreferrer" className="group flex items-center gap-3 px-4 py-3 hover:bg-muted/50">
        <span className="flex w-5 shrink-0 items-center justify-center">
          {budgetMove ? <FuelIcon className="size-4 text-ink-2" /> : followRow ? <UsersIcon className="size-4 text-ink-2" /> : rule ? <RuleGlyph kind={glyphOf(rule)} /> : <PlusCircleIcon className="size-4 text-ink-2" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-sm font-medium">{title}</span>
            <StatusChip tone="muted">{l.kind === "funded" ? "Try" : "Owner"}</StatusChip>
          </span>
          <span className={META}>
            <span className="inline-flex items-center gap-1.5">
              {chain && <ChainLogo chain={chain} size={12} />}
              <span className="num"><AmountText text={detail} size={11} /></span>
            </span>
            <span className="num">{ago(Number(l.time) * 1000)}</span>
          </span>
        </span>
        <ExternalLinkIcon className="size-4 shrink-0 text-ink-3" aria-hidden />
      </a>
    </li>
  );
}

/** A copy of a followed wallet's move: what it did (or why not), the wallet it copied, and its clock. */
function CopyItem({ c }: { c: CopyRow }) {
  const href = useProofHref();
  const chain = chainById(c.chainId);
  const chip = copyChip(c);
  const moved = c.state === "done" ? swapWords(c) : null;
  const why = copyWhy(c);
  const at = Number(c.callbackTimeMs ?? c.originTimeMs ?? 0);
  const who = c.leader ? shortHash(getAddress(c.leader)) : "a wallet";
  return (
    <li>
      <Link
        href={href(`copy:${c.id}`)}
        scroll={false}
        className="group flex items-center gap-3 px-4 py-3 outline-none hover:bg-muted/50 focus-visible:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <span className="flex w-5 shrink-0 items-center justify-center">
          <RuleGlyph kind={c.action === 8 ? "copy-lp" : "copy-swap"} className={c.state === "done" ? undefined : "text-ink-3"} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-medium sm:truncate">{copyTitle(c)}</span>
            {chip && <StatusChip tone={chip.tone}>{chip.label}</StatusChip>}
          </span>
          <span className={META}>
            <span className="inline-flex items-center gap-1.5" title={chain?.name}>
              {chain && <ChainLogo chain={chain} size={12} />}
              {/* a landed swap shows your amounts and whom it copied; otherwise what they did (theirs and yours on one
                  line pushed the time onto a line by itself) */}
              <span>{moved ? `from ${who}` : `${who} ${leaderWords(c)}`}</span>
            </span>
            {c.tokenId && c.tokenId !== "0" && c.action === 8 && <span className="font-mono">#{c.tokenId}</span>}
            {moved && <span className="num"><AmountText text={moved} size={11} /></span>}
            {why && <span className="text-wait">{why}</span>}
            <span className="num whitespace-nowrap">{at ? ago(at) : "—"}</span>
          </span>
        </span>
        <Stopwatch ms={c.latencyMs ? Number(c.latencyMs) : null} precision={c.precision} legs={[!!c.originTx, !!c.reactiveTx, !!c.callbackTx]} names={["their tx", "reactive", "copy"]} className="items-end" />
        <ChevronRightIcon className="size-4 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5" aria-hidden />
      </Link>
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
  copies = [],
  follows = [],
  pageSize,
  more,
  resetOn,
}: {
  actions: ActionRow[];
  rules: RuleRow[];
  limit?: number;
  empty?: string;
  unavailable?: boolean;
  flows?: CashFlowRow[];
  /** rule changes and budget moves, merged in by time */
  ledger?: LedgerRow[];
  /** copies of followed wallets (generation 5), merged in by time */
  copies?: CopyRow[];
  /** the follows the ledger's follow rows name */
  follows?: FollowRow[];
  /** rows a page, with ‹ › under the list (Portfolio's Activity tab); `more` loads older ones from the index */
  pageSize?: number;
  more?: { has: boolean; loading: boolean; next: () => unknown };
  /** a filter's key: changing it goes back to page 1 */
  resetOn?: string;
}) {
  const href = useProofHref();
  const byKey = new Map(rules.map((r) => [r.id, r]));
  const actionTxs = new Set(actions.map((a) => a.callbackTx.toLowerCase()));
  const own = flows.filter((f) => !actionTxs.has(f.tx.toLowerCase()));
  // one list, newest first: actions by their callback time, flows by their block time
  const followBy = new Map(follows.map((f) => [f.id, f]));
  type Entry = { at: number; a: ActionRow | null; f: CashFlowRow | null; l: LedgerRow | null; c: CopyRow | null };
  const none = { a: null, f: null, l: null, c: null };
  const merged: Entry[] = [
    // a fees Move's routine check that found the other pool not ahead yet (reason 35) is quiet: its rule card says
    // when it last looked; Activity keeps what acted or needs you
    ...actions.filter((a) => !(a.status === 1 && a.reason === 35)).map((a) => ({ ...none, at: a.callbackTimeMs ? Number(a.callbackTimeMs) : 0, a })),
    ...own.map((f) => ({ ...none, at: Number(f.time) * 1000, f })),
    ...ledger.map((l) => ({ ...none, at: Number(l.time) * 1000, l })),
    ...copies.map((c) => ({ ...none, at: Number(c.callbackTimeMs ?? c.originTimeMs ?? 0), c })),
  ].sort((x, y) => y.at - x.at);
  const paged = usePaged(merged, pageSize ?? Math.max(1, merged.length), { more, resetOn });
  const entries = limit ? merged.slice(0, limit) : pageSize ? paged.rows : merged;
  if (!entries.length)
    return (
      <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-ink-2">
        {unavailable ? "Shows when the index answers." : `Nothing yet${empty ? ` · ${empty}` : "."}`}
      </p>
    );
  return (
    <div className="flex flex-col gap-3">
    <ul className="divide-y rounded-lg border bg-card">
      {entries.map((e) => {
        if (e.f) return <FlowRow key={e.f.id} f={e.f} />;
        if (e.l) return <LedgerItem key={e.l.id} l={e.l} rule={e.l.ruleKey ? byKey.get(e.l.ruleKey) : undefined} follow={e.l.followKey ? followBy.get(e.l.followKey) : undefined} />;
        if (e.c) return <CopyItem key={e.c.id} c={e.c} />;
        const a = e.a!;
        const rule = a.ruleKey ? byKey.get(a.ruleKey) : undefined;
        const chain = chainById(a.chainId);
        const chip = outcomeChip(a);
        const p = a.proof;
        const ms = a.callbackTimeMs ? Number(a.callbackTimeMs) : null;
        // a token order has no position to name it: its rule's short line does ("Buy WETH ≥ 7,260.9")
        const order = !(a.tokenId && a.tokenId !== "0") && !a.newTokenId && rule?.action === ACTION.SWAP ? shortLabel(rule, ruleFrame(rule), null) : null;
        return (
          <li key={a.id}>
            <Link
              href={href(a.id)}
              scroll={false}
              className="group flex items-center gap-3 px-4 py-3 outline-none hover:bg-muted/50 focus-visible:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <span className="flex w-5 shrink-0 items-center justify-center">
                <RuleGlyph kind={rule ? glyphOf(rule) : "keep"} />
              </span>
              <span className="min-w-0 flex-1">
                {/* a phone wraps the title instead of cutting it: the half that says where the money went matters */}
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-sm font-medium sm:truncate">{rowTitle(a, rule)}</span>
                  {chip && <StatusChip tone={chip.tone}>{chip.label}</StatusChip>}
                  {a.kind === "owner-run" && <StatusChip tone="muted">Owner</StatusChip>}
                  {a.kind === "baseline" && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="cursor-help">
                          <StatusChip tone="muted">Bot baseline</StatusChip>
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>A polling bot run on the same swaps, for the comparison on Status</TooltipContent>
                    </Tooltip>
                  )}
                </span>
                {/* wraps by item, never inside one: the chain's name gives way on a phone (its logo stays) */}
                <span className={META}>
                  {/* the chain's logo leads the first item; its name gives way on a phone */}
                  <span className="inline-flex items-center gap-1.5" title={chain?.name}>
                    {chain && <ChainLogo chain={chain} size={12} />}
                    {/* a token order names itself in this item ("Buy WETH ≥ 7,260.9"), as a position does with its #id:
                        so on a phone, where the chain's name gives way, no dot follows the lone mark */}
                    <span className="hidden sm:inline">
                      {chain?.name}
                      {order && " ·"}
                    </span>
                    {a.tokenId && a.tokenId !== "0" ? (
                      <span className="font-mono">#{a.fromTokenId && a.newTokenId ? `${a.fromTokenId} → #${a.newTokenId}` : a.tokenId}</span>
                    ) : a.newTokenId ? (
                      <span className="font-mono">#{a.newTokenId}</span>
                    ) : order ? (
                      <span>{order}</span>
                    ) : null}
                  </span>
                  {/* an exit's payout (what reached the wallet), else a token order's fill */}
                  {a.tokenId && a.tokenId !== "0" ? backLine(a, rule) && <span className="num"><AmountText text={backLine(a, rule)!} size={11} /></span> : !a.newTokenId && swapLine(a, rule) && <span className="num"><AmountText text={swapLine(a, rule)!} size={11} /></span>}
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
    {pageSize && <Pager p={paged} />}
    </div>
  );
}
