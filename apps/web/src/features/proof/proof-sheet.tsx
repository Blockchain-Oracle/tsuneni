"use client";

import { acrossWords, useAcrossStatus } from "@/features/data/across";
import { ArrowRightIcon, CheckIcon, CopyIcon, ExternalLinkIcon, LinkIcon, MinusIcon, Undo2Icon, XIcon } from "lucide-react";
import Link from "next/link";
import { useMedia } from "@/hooks/use-media";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { StatusChip } from "@/components/marks/status-chip";
import { legNames, Stopwatch } from "@/components/marks/stopwatch";
import { AmountText, ChainLogo, NetworkLogo, Unit } from "@/components/marks/token-pair";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Timeline, TimelineContent, TimelineHeader, TimelineIndicator, TimelineItem, TimelineSeparator, TimelineTitle } from "@/components/ui/cubby-ui/timeline";
import baselineBook from "@tsuneni/shared/latency/testnet-baseline.json";
import { actionTitle, useProofHref } from "@/features/activity/activity-list";
import { outcomeChip, whyNot } from "@/lib/actions";
import { useAction, useCopy } from "@/features/data/hooks";
import { CopyBody } from "@/features/follow/copy-proof";
import { dateTime, latency, price as fmtPrice, shortHash, units } from "@/lib/format";
import type { ActionData } from "@/lib/indexer";
import { frameFor, priceAt, rangeAt } from "@/lib/price";
import { describe, glyphOf, outcome, reasonText, stateLabel, stateOf } from "@/lib/rules";
import { jobName } from "@/lib/words";
import { chainById, explorerTx, testnet, tokenOn, poolOn } from "@/modes/testnet";
import { walletTabHref } from "@/lib/address";

function Hash({ chainId, hash }: { chainId: number; hash: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <a href={explorerTx(chainId, hash)} target="_blank" rel="noreferrer" className="font-mono text-xs text-signal-ink underline-offset-2 hover:underline">
        {shortHash(hash)}
      </a>
      <Button variant="ghost" size="icon-xs" aria-label="Copy hash" onClick={() => navigator.clipboard.writeText(hash).then(() => toast.success("Hash copied"))}>
        <CopyIcon />
      </Button>
      <a href={explorerTx(chainId, hash)} target="_blank" rel="noreferrer" aria-label="Open on the explorer" className="text-ink-3 hover:text-foreground">
        <ExternalLinkIcon className="size-3.5" />
      </a>
    </span>
  );
}

/** A leg's mark: a check when it acted, else the outcome's own (amber minus for a skip, amber return for a no-fill,
 *  raspberry cross for a failure), so a step that didn't act never wears the success check. */
type Mark = "skipped" | "unfilled" | "failed";
const markClass: Record<Mark, string> = { skipped: "bg-wait text-background", unfilled: "bg-wait text-background", failed: "bg-down text-background" };
const MarkIcon = ({ mark }: { mark?: Mark }) =>
  mark === "failed" ? <XIcon className="size-3.5" /> : mark === "unfilled" ? <Undo2Icon className="size-3.5" /> : mark === "skipped" ? <MinusIcon className="size-3.5" /> : <CheckIcon className="size-3.5" />;

export function Leg({ step, title, chainId, hash, at, mark, children }: { step: number; title: string; chainId: number | null; hash: string | null; at?: string | null; mark?: Mark; children?: React.ReactNode }) {
  const chain = chainId ? chainById(chainId) : undefined;
  const reactive = chainId === testnet.reactive.id;
  return (
    <TimelineItem step={step} className="not-last:pb-7">
      <TimelineHeader>
        <TimelineSeparator />
        <TimelineTitle className="flex flex-col gap-0.5">
          <span>{title}</span>
          <span className="flex items-center gap-1.5 text-xs font-normal text-ink-3">
            {chain || reactive ? <NetworkLogo chain={chain} size={12} /> : null}
            {chain?.name ?? (reactive ? testnet.reactive.name : "—")}
          </span>
        </TimelineTitle>
        <TimelineIndicator className={mark && hash ? markClass[mark] : undefined}>{hash ? <MarkIcon mark={mark} /> : null}</TimelineIndicator>
      </TimelineHeader>
      <TimelineContent className="flex flex-col gap-1">
        {hash && chainId ? <Hash chainId={chainId} hash={hash} /> : <span className="text-xs text-ink-3">Not indexed yet</span>}
        {at && <span className="text-xs text-ink-3 num">{at}</span>}
        {children}
      </TimelineContent>
    </TimelineItem>
  );
}

/** "+600 ms", or "≈ 2 s" when an end is on a whole-second chain (no plus before an estimate). */
const later = (ms: number, precision?: string | null) => {
  const t = latency(ms, precision);
  return t.startsWith("≈") ? t : `+${t}`;
};

/** The bot baseline's measured loops (apps/baseline): each level's swap, the bot's action and Reactive's, timed. */
type BaselineRow = { level: number; origin: { tx: string; timeMs: number }; reactive: { tx: string; latencyMs: number }; bot: { tx: string; latencyMs: number } };
const baselineRows = (baselineBook as unknown as { rows: BaselineRow[] }).rows;

function Body({ data }: { data: ActionData }) {
  const { action: a, rule, before, after, move } = data;
  const proofHref = useProofHref();
  const p = a.proof;
  const chain = chainById(a.chainId)!;
  // the action's pool; an owner call names none, and then the chain's pools tell the pair when they all share it
  const samePair = chain.pools.every((x) => x.key.currency0 === chain.pools[0]!.key.currency0 && x.key.currency1 === chain.pools[0]!.key.currency1);
  const pool = poolOn(chain, rule?.actionPool ?? before?.pool ?? after?.pool ?? "") ?? (samePair ? chain.pools[0] : undefined);
  const frame = pool ? frameFor(chain, pool.key.currency0, pool.key.currency1) : undefined;
  const o = outcome(a.status, a.kind, a.swappedIn);
  const tok0 = pool ? tokenOn(chain, pool.key.currency0) : undefined;
  const tok1 = pool ? tokenOn(chain, pool.key.currency1) : undefined;
  const reactiveLoop = a.kind === "reactive";
  const step = !p ? 3 : p.callbackTx ? 4 : p.reactiveTx ? 3 : 2;
  const range = (pos: typeof before) => (frame && pos?.lower != null && pos.upper != null ? rangeAt(frame, pos.lower, pos.upper) : null);
  const r0 = range(before);
  const r1 = range(after);
  const trigger = p?.triggerTick ?? p?.requestTick ?? null;

  // the bot's own loop for this action, measured block to block like Reactive's
  const bot = a.kind === "baseline" ? baselineRows.find((r) => r.bot.tx.toLowerCase() === a.callbackTx.toLowerCase()) : undefined;
  // a cross-chain Move: this action is its arrival, or the action that sent it
  const arrival = a.kind === "arrival" && move ? move : null;
  const sent = !arrival && move && move.sentTx?.toLowerCase() === a.callbackTx.toLowerCase() ? move : null;
  const from = arrival?.fromChainId ? chainById(arrival.fromChainId) : undefined;
  const to = sent?.toChainId ? chainById(sent.toChainId) : undefined;
  const moveMs = (m: typeof move) => (m?.sentTimeMs && m.arrivedTimeMs ? Number(m.arrivedTimeMs) - Number(m.sentTimeMs) : null);
  const moved = arrival?.token ? tokenOn(chain, arrival.token) ?? (from ? tokenOn(from, arrival.token) : undefined) : undefined;
  const owner = a.owner ?? before?.owner ?? after?.owner ?? null;

  // a token order that met no liquidity within its slippage: the Executor swapped nothing and sent the tokens back
  const unfilled = a.status === 0 && a.swappedIn === "0";
  const chip = outcomeChip(a);
  const name = rule ? jobName(rule, frame) : null;
  // the title says what acted (the verb) or which rule checked; the chip beside it says how it ended
  const title = arrival ? `Arrived from ${from?.name ?? "the other chain"}` : o === "done" ? actionTitle(a, rule ?? undefined) : (name ?? "Action");
  const why = o !== "done" ? whyNot(a, rule ?? undefined) : null;
  const mark: Mark | undefined = unfilled ? "unfilled" : o === "skipped" ? "skipped" : o === "failed" ? "failed" : undefined;
  // after a skip or a no-fill: where its rule lives now, and the way there (a position's page, or the token's for an order)
  const ruleHome = rule ? (rule.tokenId && rule.tokenId !== "0" ? `/positions/v4/${chain.key}/${rule.tokenId}` : rule.tokenIn ? `/explore/tokens/${chain.key}/${rule.tokenIn.toLowerCase()}` : null) : null;
  // one phrase from the rule alone, so every action of the same rule says the same thing
  const ruleState = rule ? stateOf(rule) : null;
  const ruleNow = !rule || !ruleState
    ? null
    : ruleState === "completed"
      ? rule.tokenId && rule.tokenId !== "0" ? "This rule has ended" : "This order has ended"
      : ruleState === "watching"
        ? "Still watching"
        : `Now ${stateLabel[ruleState].toLowerCase()}`;

  return (
    <div className="flex flex-col gap-6 px-5 pb-8">
      {/* the sheet is at most 460 px wide: the title, then the clock, then what changed, one above the other */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {rule && <RuleGlyph kind={glyphOf(rule, frame)} />}
          <span className="text-lg font-semibold"><AmountText text={title} size={16} /></span>
          {o === "done" && <StatusChip tone="up">Done</StatusChip>}
          {chip && <StatusChip tone={chip.tone}>{chip.label}</StatusChip>}
          {a.kind === "baseline" && <StatusChip tone="muted">Bot baseline · its own contract</StatusChip>}
          {a.kind === "owner-run" && <StatusChip tone="muted">Owner-run</StatusChip>}
          {arrival && <StatusChip tone="muted">Across</StatusChip>}
        </div>
        {reactiveLoop ? (
          <span title={p?.precision === "s" ? "Block to block, to the second: an end is on a whole-second chain" : "Block to block on Base's millisecond clock"}>
            <Stopwatch ms={p?.latencyMs ? Number(p.latencyMs) : null} precision={p?.precision} legs={[!!p?.originTx, !!p?.reactiveTx, !!p?.callbackTx]} names={legNames(p?.originKind)} size="lg" />
          </span>
        ) : bot ? (
          <span title="Block to block on Base's millisecond clock: the swap's block to the bot's">
            <Stopwatch ms={bot.bot.latencyMs} precision="ms" legs={[true, true]} names={["swap", "bot"]} size="lg" />
          </span>
        ) : arrival && moveMs(arrival) != null ? (
          <span title="Sent to arrived, to the second: Unichain's blocks carry whole seconds">
            <Stopwatch ms={moveMs(arrival)} precision="s" legs={[true, true]} names={["sent", "arrived"]} size="lg" />
          </span>
        ) : null}
        <div className="min-w-0">
          <p className="text-sm text-ink-2">
            {after && before ? (
              <>
                <Link href={`/positions/v4/${chain.key}/${before.tokenId}`} className="font-mono text-signal-ink hover:underline">#{before.tokenId}</Link>
                {r0 && <span className="whitespace-nowrap num"> · {fmtPrice(r0[0])}–{fmtPrice(r0[1])}</span>}{" "}
                <span className="whitespace-nowrap">
                  →{" "}
                  <Link href={`/positions/v4/${chain.key}/${after.tokenId}`} className="font-mono text-signal-ink hover:underline">#{after.tokenId}</Link>
                  {r1 && <span className="num"> · {fmtPrice(r1[0])}–{fmtPrice(r1[1])}</span>}
                </span>
                {/* the default re-range needs no swap: the new range sits just beside the price, all in one token */}
                {r1 && frame && trigger != null && (priceAt(frame, trigger) < r1[0] || priceAt(frame, trigger) > r1[1]) && (
                  <span className="block text-xs text-ink-3">Placed beside the price, so no swap was needed</span>
                )}
              </>
            ) : arrival ? (
              <>
                {arrival.arrivedAmount && moved ? <><span className="whitespace-nowrap">{units(arrival.arrivedAmount, moved.decimals)} <Unit symbol={moved.symbol} logo={moved.logo} size={12} /></span> through Across · </> : "Through Across · "}
                {arrival.opened && arrival.newTokenId ? (
                  <>
                    opened{"\u00a0"}
                    <Link href={`/positions/v4/${chain.key}/${arrival.newTokenId}`} className="font-mono text-signal-ink hover:underline">
                      #{arrival.newTokenId}
                    </Link>
                  </>
                ) : (
                  `not opened (${reasonText[arrival.arrivedReason ?? 0] ?? "the price moved"}): the tokens went to the wallet`
                )}
              </>
            ) : a.kind === "owner-run" ? (
              "Started by the owner in the app: no reactive leg"
            ) : (
              [
                before && (
                  <Link key="pos" href={`/positions/v4/${chain.key}/${before.tokenId}`} className="font-mono text-signal-ink hover:underline">
                    #{before.tokenId}
                  </Link>
                ),
                rule && <span key="rule">{describe(rule, frame)}</span>,
              ]
                .filter(Boolean)
                .map((x, i) => (i ? [<span key={`s${i}`}> · </span>, x] : x))
            )}
          </p>
        </div>
      </div>
      {!after && o !== "done" && rule && ruleHome && (
        <div className="-mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button variant="outline" size="sm" className="w-fit" asChild>
            <Link href={ruleHome}>
              {rule.tokenId && rule.tokenId !== "0" ? `Open #${rule.tokenId}` : "Open the order"} <ArrowRightIcon data-icon="inline-end" />
            </Link>
          </Button>
          {ruleNow && <span className="text-xs text-ink-3">{ruleNow}</span>}
        </div>
      )}
      {after && (
        <Button variant="outline" size="sm" className="-mt-3 w-fit" asChild>
          <Link href={`/positions/v4/${chain.key}/${after.tokenId}`}>
            Open #{after.tokenId} <ArrowRightIcon data-icon="inline-end" />
          </Link>
        </Button>
      )}

      {reactiveLoop ? (
        <Timeline value={step}>
          <Leg step={1} title={p?.originKind === "rule-saved" ? "Rule saved with the price already past it" : p?.originKind === "cron" ? "Scheduled check" : "Swap crossed the trigger"} chainId={p?.originChainId ?? null} hash={p?.originTx ?? null} at={p?.originTimeMs ? dateTime(Number(p.originTimeMs)) : null}>
            {frame && trigger != null && (
              <span className="text-xs text-ink-2 num">
                {frame.base.symbol} at {fmtPrice(priceAt(frame, trigger))} {frame.quote.symbol} · <span className="font-mono">tick {trigger.toLocaleString("en-US")}</span>
              </span>
            )}
          </Leg>
          <Leg step={2} title="Watcher reacted" chainId={testnet.reactive.id} hash={p?.reactiveTx ?? null} />
          <Leg
            step={3}
            title={o === "done" ? "Executor acted" : unfilled ? "Executor found no fill" : o === "failed" ? "Executor's action failed" : "Executor checked and skipped"}
            mark={mark}
            chainId={a.chainId}
            hash={a.callbackTx}
            at={
              a.callbackTimeMs && p?.originTimeMs
                ? `${later(Number(a.callbackTimeMs) - Number(p.originTimeMs), p.precision)} after the swap`
                : a.callbackTimeMs
                  ? dateTime(Number(a.callbackTimeMs))
                  : null
            }
          />
        </Timeline>
      ) : bot ? (
        <Timeline value={3}>
          <Leg step={1} title="Swap crossed the level" chainId={a.chainId} hash={bot.origin.tx} at={dateTime(bot.origin.timeMs)}>
            {frame && (
              <span className="text-xs text-ink-2 num">
                {frame.base.symbol} level {fmtPrice(priceAt(frame, bot.level))} {frame.quote.symbol} · <span className="font-mono">tick {bot.level.toLocaleString("en-US")}</span>
              </span>
            )}
          </Leg>
          <Leg step={2} title="Bot polled, then acted" chainId={a.chainId} hash={a.callbackTx} at={`${later(bot.bot.latencyMs, "ms")} after the swap`}>
            <Link href={proofHref(`${a.chainId}-${bot.reactive.tx}`)} className="text-xs text-signal-ink hover:underline">
              Same swap through Reactive: {latency(bot.reactive.latencyMs, "ms")} →
            </Link>
          </Leg>
        </Timeline>
      ) : arrival ? (
        <Timeline value={3}>
          <Leg step={1} title="Sent through Across" chainId={arrival.fromChainId} hash={arrival.sentTx} at={arrival.sentTimeMs ? dateTime(Number(arrival.sentTimeMs)) : null}>
            {arrival.sentTx && arrival.fromChainId && (
              <Link href={proofHref(`${arrival.fromChainId}-${arrival.sentTx}`)} className="text-xs text-signal-ink hover:underline">
                Its loop on {from?.name ?? "the origin chain"} →
              </Link>
            )}
          </Leg>
          <Leg
            step={2}
            title={arrival.opened ? "Filled here, position opened" : "Filled here, tokens to the wallet"}
            chainId={a.chainId}
            hash={a.callbackTx}
            at={moveMs(arrival) != null ? `${later(moveMs(arrival)!, "s")} after sending` : null}
          />
        </Timeline>
      ) : (
        <div className="rounded-md bg-sunken p-3">
          <div className="label-micro">Transaction</div>
          <div className="mt-1 flex items-center gap-2">
            <ChainLogo chain={chain} size={14} />
            <Hash chainId={a.chainId} hash={a.callbackTx} />
          </div>
        </div>
      )}

      <Separator />
      {/* a phone puts each label above its value: beside it, the label column squeezed values into three lines */}
      <dl className="grid grid-cols-1 gap-y-0.5 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-6 sm:gap-y-3 [&>dt:not(:first-child)]:mt-2.5 sm:[&>dt:not(:first-child)]:mt-0">
        {why && (
          <>
            <dt className="text-ink-3">Why</dt>
            <dd>
              {why && why[0]!.toUpperCase() + why.slice(1)}
              {!unfilled && !why?.includes("nothing moved") && " · nothing moved"}
              {a.reason === 5 && owner && (
                <>
                  {" · "}
                  <Link href={`/portfolio/${owner}`} className="text-signal-ink hover:underline">
                    Top up
                  </Link>
                </>
              )}
            </dd>
          </>
        )}
        {sent && (
          <>
            <dt className="text-ink-3">Across</dt>
            <dd className="num">
              {sent.arrivedTx && sent.toChainId ? (
                <>
                  arrived on {to?.name ?? "the other chain"}
                  {moveMs(sent) != null ? ` in ${latency(moveMs(sent)!, "s")}` : ""}
                  {sent.opened && sent.newTokenId ? ` · opened #${sent.newTokenId}` : " · tokens to the wallet"}
                  {" · "}
                  <Link href={proofHref(`${sent.toChainId}-${sent.arrivedTx}`)} className="text-signal-ink hover:underline">
                    Its arrival
                  </Link>
                </>
              ) : (
                <BridgingLine fromChainId={sent.fromChainId} depositId={sent.depositId} />
              )}
            </dd>
          </>
        )}
        {(a.returned0 || a.returned1) && tok0 && tok1 && (a.returned0 !== "0" || a.returned1 !== "0") && (
          <>
            <dt className="text-ink-3">Returned to wallet</dt>
            <dd className="num">
              {/* only the tokens that came back: an order's refund is one token, never "+ 0 WETH" */}
              {[
                [a.returned0, tok0],
                [a.returned1, tok1],
              ]
                .filter(([v]) => v && v !== "0")
                .map(([v, t], i) => (
                  <span key={i} className="whitespace-nowrap">
                    {i > 0 && " + "}
                    {units(v as string, (t as typeof tok0).decimals)} <Unit symbol={(t as typeof tok0).symbol} logo={(t as typeof tok0).logo} size={12} />
                  </span>
                ))}
              {owner && (
                <>
                  {" · "}
                  <Link href={walletTabHref(owner, "tokens")} className="text-signal-ink hover:underline">
                    See the wallet
                  </Link>
                </>
              )}
            </dd>
          </>
        )}
        {a.charged && a.charged !== "0" && (
          <>
            <dt className="text-ink-3">Charged</dt>
            <dd className="num">
              {units(a.charged, 18)} <Unit symbol="ETH" size={12} />
              {a.fromFloat && a.fromFloat !== "0" ? (
                <>
                  {" · "}the budget was empty, so the house float paid {units(a.fromFloat, 18)} <Unit symbol="ETH" size={12} />, now owed
                  {owner && (
                    <>
                      {" · "}
                      <Link href={`/portfolio/${owner}`} className="text-signal-ink hover:underline">
                        Settle
                      </Link>
                    </>
                  )}
                </>
              ) : (
                " from the gas budget"
              )}
            </dd>
          </>
        )}
        {a.gasUsed && (
          <>
            <dt className="text-ink-3">Gas used</dt>
            <dd className="num">{Number(a.gasUsed).toLocaleString("en-US")}</dd>
          </>
        )}
      </dl>
    </div>
  );
}

export function ProofSheet() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const id = params.get("action");
  // a copy of a followed wallet's move opens here too, as "copy:<id>"
  const copyId = id?.startsWith("copy:") ? id.slice(5) : null;
  const q = useAction(copyId ? null : id);
  const cq = useCopy(copyId);
  const wide = useMedia("(min-width: 640px)");
  const close = () => {
    const next = new URLSearchParams(params.toString());
    next.delete("action");
    router.replace(next.size ? `${pathname}?${next}` : pathname, { scroll: false });
  };
  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && close()}>
      <SheetContent
        side={wide ? "right" : "bottom"}
        // focus the sheet itself, not its first button: the copy-link control isn't where reading starts
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.target as HTMLElement).focus();
        }}
        className="overflow-y-auto outline-none data-[side=bottom]:max-h-[88dvh] data-[side=bottom]:rounded-t-xl data-[side=right]:w-full data-[side=right]:sm:max-w-[460px]"
      >
        <SheetHeader className="px-5">
          <SheetTitle className="flex items-center gap-2">
            Proof
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Copy a link to this proof"
              onClick={() => navigator.clipboard.writeText(window.location.href).then(() => toast.success("Link copied"))}
            >
              <LinkIcon />
            </Button>
          </SheetTitle>
          <SheetDescription className="sr-only">The swap, Reactive&apos;s reaction and the callback, from the chain itself.</SheetDescription>
        </SheetHeader>
        {copyId ? (
          cq.isLoading ? (
            <div className="flex flex-col gap-4 px-5">
              <Skeleton className="h-7 w-48" />
              <Skeleton className="h-40 w-full" />
            </div>
          ) : cq.data ? (
            <CopyBody data={cq.data} />
          ) : (
            <p className="px-5 text-sm text-ink-2">This copy isn&apos;t indexed yet. It shows here a few seconds after its transaction.</p>
          )
        ) : q.isLoading ? (
          <div className="flex flex-col gap-4 px-5">
            <Skeleton className="h-7 w-48" />
            <Skeleton className="h-4 w-64" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : q.isError ? (
          <p className="px-5 text-sm text-ink-2">This action isn&apos;t indexed yet. It shows here a few seconds after its transaction.</p>
        ) : q.data ? (
          <Body data={q.data} />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

/** A Move still bridging: Across's word on it, until our index sees it arrive. */
function BridgingLine({ fromChainId, depositId }: { fromChainId: number | null; depositId?: string | null }) {
  const across = useAcrossStatus(fromChainId, depositId);
  return <>bridging · {across.isError ? "it arrives, or comes back to your wallet on this chain" : acrossWords(across.data)}</>;
}
