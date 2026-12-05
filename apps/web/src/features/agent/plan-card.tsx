"use client";
// The plan card: what the agent's ask_to_approve shows. Everything on it comes from the server's check (draft_plan's
// output, or the card's own re-check), never from the model's text: the levels over 30 days of real ETH moves, each
// step led by its figures in large type, what's short with a one-tap way out, and every prompt the wallet will show
// with its fee. Approve re-checks first (a moved figure stops it), then signs each chain's save through the ticket's
// useSave; the result, from the receipts, answers ask_to_approve. "Not now" answers it too, and a card that ended
// (not now, failed) can be approved again. A spoken "yes" never approves.
import { ArrowDownIcon, ArrowUpRightIcon, CheckIcon, ExternalLinkIcon, Loader2Icon, PencilIcon, TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { type Abi, type Address, formatEther } from "viem";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import type { Lead, PlanView, StepView } from "@/agent/plan";
import type { PlanStep } from "@/agent/steps";
import type { ApproveOut, SavedOn } from "@/agent/tools";
import { DotParts } from "@/components/marks/dot-parts";
import { AmountText, ChainLogo, Unit } from "@/components/marks/token-pair";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useNetworkFee } from "@/features/data/use-network-fee";
import { emptyPermits } from "@/features/position/add-rule/encode";
import { busyPhase, type SavePhase } from "@/features/trade/save";
import { useShortfall } from "@/features/trade/shortfall";
import { tradePairs } from "@/features/trade/pair-list";
import { useWayIn } from "@/features/try/way-in";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { amount as fmtAmount, price as fmtPrice, keepUnits, shortHash } from "@/lib/format";
import { cn } from "@/lib/utils";
import { IS_TESTNET, chainList, testnet } from "@/modes/testnet";
import { ReplayChart } from "./replay-chart";
import { TestPrice } from "@/features/ticket/test-price";
import { waitWords } from "@/agent/limit-words";
import { parseInputs, useApprove } from "./use-approve";
import { walletTabHref } from "@/lib/address";

/** One meaning per colour: a buy is green, a sell or a close red, anything else grey (as the chart's lines and dots). */
const DOT = { up: "bg-success", down: "bg-critical", neutral: "bg-neutral3" } as const;
const TOKENS = new Set(["ETH", "WETH", "USDC"]);

/** The numbers a person can change on the card, per step: the levels and the amounts, nothing structural. */
function fieldsOf(s: PlanStep): { key: string; label: string }[] {
  if (s.kind === "order") {
    const f = s.trailPct != null ? [{ key: "trailPct", label: "Trail %" }] : s.type === "both" ? [{ key: "risesTo", label: "Take profit at" }, { key: "fallsTo", label: "Stop at" }] : [{ key: "at", label: "Price" }];
    if (!s.all) f.push({ key: "amount", label: s.side === "sell" ? "Sell" : "Spend" });
    if (s.thenTakeProfit != null) f.push({ key: "thenTakeProfit", label: "Then take profit" }, { key: "thenStop", label: "Then stop" });
    return f;
  }
  if (s.kind === "recurring") return [{ key: "each", label: "Each time" }, { key: "times", label: "Times" }];
  if (s.kind === "mix") return [{ key: "quotePct", label: "USDC share %" }, { key: "offByPct", label: "Act when off by %" }];
  if (s.kind === "protect") return s.rule === "exit" ? [{ key: "fallsTo", label: "Close below" }, { key: "risesTo", label: "Close above" }].filter((x) => (s as Record<string, unknown>)[x.key] != null) : s.rule === "trailing" ? [{ key: "trailPct", label: "Trail %" }] : s.rule === "keep" ? [{ key: "bufferPct", label: "Buffer %" }] : [{ key: "everyHours", label: "Every (hours)" }];
  return [{ key: "putIn", label: "Put in (USDC)" }];
}

/** The card's title from its steps: "Stop loss", "Trailing stop and recurring buy", or "4 steps". */
function titleOf(ts: string[]) {
  if (ts.length > 3) return `${ts.length} steps`;
  const t = ts.map((x, i) => (i ? x.charAt(0).toLowerCase() + x.slice(1) : x));
  return t.length < 2 ? (t[0] ?? "Plan") : `${t.slice(0, -1).join(", ")} and ${t[t.length - 1]}`;
}

/** For /dev only: the card drawn at one moment of its life (checking, editing, a wallet prompt, a test wallet). */
export type CardPreview = { checking?: boolean; editing?: number; phase?: SavePhase; running?: number; saved?: number[]; testWallet?: boolean; address?: Address };

export type PlanCardProps = {
  draft: { plan: PlanView; steps: PlanStep[] } | null;
  /** the tool call's own answer, once given (the card then shows how it ended) */
  output: ApproveOut | undefined;
  onResolve: (out: ApproveOut) => void;
  preview?: CardPreview;
};

export function PlanCard({ draft, output, onResolve, preview }: PlanCardProps) {
  const connected = useConnectedWallet().address;
  const address = preview?.address ?? connected;
  const wayIn = useWayIn();
  const a = useApprove();
  const phase = preview?.phase ?? a.phase;
  const checking = preview?.checking ?? a.checking;
  const running = preview?.running ?? a.running;
  // a partly saved plan approved again signs only the chains that didn't go through
  const [kept, setKept] = useState<SavedOn[]>([]);
  const savedOn = preview?.saved ?? [...new Set([...kept, ...a.saved].map((x) => x.chainId))];
  const testWallet = preview?.testWallet ?? a.testWallet;
  const [plan, setPlan] = useState<PlanView | null>(draft?.plan ?? null);
  const [steps, setSteps] = useState<PlanStep[]>(draft?.steps ?? []);
  const [editing, setEditing] = useState<number | null>(preview?.editing ?? null);
  const [edited, setEdited] = useState(false);
  const [note, setNote] = useState<{ tone: "warn" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // a card that ended (not now, failed) can be approved again: the tool call keeps its first answer, the card shows the last
  const [again, setAgain] = useState<{ open: boolean; out: ApproveOut | null }>({ open: false, out: null });
  const [end, setEnd] = useState<HTMLDivElement | null>(null);
  const more = useBelow(end);

  if (!plan || !draft) return <div className="rounded-xl border border-surface3 p-3 text-sm text-neutral2">This plan isn&apos;t in the conversation any more. Ask again to draw it.</div>;
  const shown = again.out ?? (again.open ? undefined : output);
  const resolved = shown != null;
  const mine = !!address && plan.owner?.toLowerCase() === address.toLowerCase();
  const signsHere = plan.saves.length > 0;
  const links = plan.steps.filter((s) => s.link);
  const finish = (out: ApproveOut) => (output != null ? setAgain({ open: false, out }) : onResolve(out));

  const recheck = async (next: PlanStep[], owner: string | null, token?: string) => {
    const r = await a.check(next, owner, token);
    if ("error" in r) {
      // a limit's wait isn't the plan's fault: said in the card's quiet voice, as the panel says it
      setNote({ tone: r.error === "busy" ? "warn" : "error", text: `${r.message}${waitWords(r.retryIn)}` });
      return null;
    }
    setPlan(r.plan);
    return r;
  };

  const approve = async () => {
    if (!address) return wayIn.open({ action: "approve this plan" });
    setBusy(true);
    setNote(null);
    try {
      // drawn for another wallet (or none): check it for this one, show the figures, then a second Approve signs
      if (!mine) {
        const r = await recheck(steps, address);
        if (r) setNote({ tone: "warn", text: r.plan.ok ? "Checked for your wallet. Look over the figures, then Approve." : "Checked for your wallet: see what needs fixing." });
        return;
      }
      const r = await recheck(steps, address, plan.token);
      if (!r) return;
      if (r.status === "changed") return setNote({ tone: "warn", text: "Something moved since the plan was drawn (a price, a balance). Check the new figures, then Approve again." });
      if (!r.plan.ok) return setNote({ tone: "error", text: "This plan can't be saved as it stands: see each step." });
      const out = await a.sign(r.plan, address as Address, kept);
      finish(out.outcome === "saved" && edited ? { ...out, edited: r.plan.steps.map((s) => s.words).join("; ") } : out);
    } finally {
      setBusy(false);
    }
  };

  /** A one-tap fix (use what the wallet holds, the level on the right side), checked again at once. */
  const patch = async (i: number, change: Record<string, number>) => {
    const next = steps.map((x, j) => (j === i ? ({ ...x, ...change } as PlanStep) : x));
    setSteps(next);
    setEdited(true);
    setNote(null);
    await recheck(next, address ?? plan.owner);
  };
  const saveEdit = async () => {
    setEditing(null);
    setEdited(true);
    setNote(null);
    await recheck(steps, address ?? plan.owner);
  };
  const reopen = () => {
    a.reset();
    setNote(null);
    setKept(shown?.outcome === "partly saved" ? shown.saves : []);
    setAgain({ open: true, out: null });
  };

  const working = busy || checking || busyPhase(phase);
  const chainIds = [...new Set(plan.steps.map((s) => s.chainId).filter((x): x is number => x != null))];
  const multi = chainIds.length > 1;
  const pathChain = chainList.find((c) => c.id === plan.pathChainId);
  return (
    // overflow-clip, not hidden: the corners clip, and the footer can still stick to the panel's scroll area
    <section aria-label="Plan" className="flex flex-col overflow-clip rounded-xl border border-surface3 bg-surface1">
      <header className="flex items-center gap-2 px-3 pt-3">
        <h3 className="text-sm font-medium">{titleOf(plan.steps.map((x) => x.title))}</h3>
        <span className="flex items-center gap-1">
          {chainIds.map((id) => {
            const c = chainList.find((x) => x.id === id);
            return c ? <ChainLogo key={id} chain={c} size={14} /> : null;
          })}
        </span>
        {/* whose balances the figures are: none yet, or a wallet that isn't the one connected (the demo wallet, say) */}
        {!(shown?.outcome === "saved" || shown?.outcome === "partly saved") && (
          <span className="ml-auto shrink-0 rounded-[6px] bg-surface2 px-1.5 py-0.5 text-[11px] text-neutral2">
            {!plan.owner ? "Balances checked once you connect" : mine ? "Checked for your wallet" : plan.owner.toLowerCase() === testnet.demoWallet.toLowerCase() ? "Checked for the demo wallet" : `Checked for ${shortHash(plan.owner)}`}
          </span>
        )}
      </header>

      {plan.path && (
        <div className="px-3 pt-1">
          <ReplayChart plan={plan} />
          {/* one chart, one pool's price: with two chains its logo says whose; the other chain's step reads its own */}
          <p className="text-[11px] leading-4 text-neutral2">
            {multi && pathChain && (
              <span className="mr-1 inline-flex items-center gap-1 align-top">
                <ChainLogo chain={pathChain} size={12} />
                {short(pathChain.name)} ·
              </span>
            )}
            <CaptionText note={plan.pathNote} />
          </p>
        </div>
      )}

      <ol className={cn("flex flex-col divide-y divide-surface3 transition-opacity", checking && "opacity-60")} aria-busy={checking}>
        {plan.steps.map((s, i) => (
          <li key={i} className="flex flex-col gap-2 px-3 py-3">
            <div className="flex items-baseline justify-between gap-2">
              <p className="min-w-0 text-sm">
                <AmountText text={s.head || s.words || s.title} size={14} />
              </p>
              <PoolTag step={s} multi={multi} />
            </div>
            <Leads lead={s.lead} />
            {s.check?.lines.map((l, j) => (
              <p key={j} className="text-xs text-neutral2">
                {l}
              </p>
            ))}
            {s.problems.map((p, j) => (
              <p key={j} className="flex gap-1.5 text-xs text-critical">
                <TriangleAlertIcon className="mt-px size-3.5 shrink-0" />
                {p}
              </p>
            ))}
            {!resolved && (s.short || s.suggest) && (
              <div className="flex flex-wrap gap-2">
                {s.suggest && (
                  <Button variant="signal-soft" size="sm" disabled={working} onClick={() => void patch(i, s.suggest!.patch)}>
                    {s.suggest.label}
                  </Button>
                )}
                {s.short && <ShortFix step={s} owner={mine ? (address as Address) : undefined} testWallet={testWallet} disabled={working} onUse={(n) => void patch(i, { [s.short!.field]: n })} />}
              </div>
            )}
            {editing === i ? (
              <StepEditor step={steps[i]!} view={s} onChange={(n) => setSteps((all) => all.map((x, j) => (j === i ? n : x)))} onDone={saveEdit} onCancel={() => setEditing(null)} />
            ) : (
              <div className="flex items-center gap-2 text-[11px] text-neutral2">
                {s.ends}
                {!resolved && !working && editing === null && (
                  <button type="button" onClick={() => setEditing(i)} className="ml-auto flex items-center gap-1 text-xs text-neutral2 hover:text-neutral1">
                    <PencilIcon className="size-3" /> Change
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ol>

      {signsHere && !resolved && (
        <div className="flex flex-col gap-2.5 border-t border-surface3 px-3 py-3">
          {plan.saves.map((sv, i) => (
            <SaveAsks key={sv.chainId} save={sv} label={`Your wallet will ask${plan.saves.length > 1 ? ` on ${short(sv.chain)}` : ""}`} owner={plan.owner} states={promptStates(sv.prompts, i, running, savedOn.includes(sv.chainId), phase)} />
          ))}
          {testWallet && <p className="text-[11px] leading-4 text-neutral2">Your test wallet signs here, with no pop-up. Its rules run 7 days and renew while you visit.</p>}
        </div>
      )}

      {links.length > 0 && !resolved && (
        <div className="flex flex-col gap-1.5 border-t border-surface3 px-3 py-2.5">
          {links.map((s, i) => (
            <Button key={i} asChild variant="secondary" size="lg" className="w-full rounded-[12px]">
              <Link href={s.link!.href} onClick={() => !signsHere && finish({ outcome: "opened", where: s.link!.label })}>
                {s.link!.label}
              </Link>
            </Button>
          ))}
        </div>
      )}

      {note && (
        <p className={cn("flex gap-1.5 border-t border-surface3 px-3 py-2 text-xs", note.tone === "error" ? "text-critical" : "text-warning")}>
          <TriangleAlertIcon className="mt-px size-3.5 shrink-0" />
          {note.text}
        </p>
      )}
      {phase.at === "error" && !resolved && <p className="border-t border-surface3 px-3 py-2 text-xs text-critical">{phase.text}</p>}

      {/* while it waits for an answer, the button row stays at the foot of the panel as a tall card scrolls under it; with
          more of the card below, a shadow says so and one line gives the cost, which leads down to the wallet's asks */}
      <footer className={cn("border-t border-surface3 p-3", !resolved && "sticky bottom-0 z-[1] bg-surface1", !resolved && more && "shadow-[0_-10px_16px_-12px_rgb(0_0_0/0.35)]")}>
        {/* the card fades into the row as it goes under (a shadow alone doesn't show in dark), above the row's hairline */}
        {!resolved && more && <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-[calc(100%+1px)] h-8 bg-linear-to-t from-surface1 to-transparent" />}
        {!resolved && more && signsHere && (
          <button type="button" onClick={() => end?.scrollIntoView({ behavior: "smooth", block: "end" })} className="-mt-0.5 mb-2.5 flex w-full items-center gap-1.5 text-left text-xs text-neutral2 hover:text-neutral1">
            <span className="min-w-0 flex-1 text-balance">
              {keepUnits(costLine(plan.saves))}
              <span className="sr-only">. See what your wallet will ask.</span>
            </span>
            <ArrowDownIcon className="size-3.5 shrink-0" aria-hidden />
          </button>
        )}
        {resolved ? (
          <Outcome out={shown} onAgain={signsHere ? reopen : undefined} />
        ) : !signsHere ? (
          !links.length && <p className="text-xs text-neutral2">Nothing to sign yet: fix what&apos;s marked above.</p>
        ) : !address && IS_TESTNET ? (
          // no wallet on Testnet: a test wallet first (it signs here, with test funds), or the person's own
          <div className="flex flex-col gap-2">
            <Button variant="signal" size="xl" className="w-full" onClick={() => wayIn.tryTest({ action: "approve this plan" })}>
              Try with a test wallet
            </Button>
            <div className="flex gap-2">
              <Button variant="secondary" size="lg" className="flex-1" onClick={() => finish({ outcome: "not now" })}>
                Not now
              </Button>
              <Button variant="secondary" size="lg" className="flex-1" onClick={() => wayIn.open({ action: "approve this plan" })}>
                Connect a wallet
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex gap-2">
            <Button variant="secondary" size="xl" className="flex-1" disabled={working} onClick={() => finish({ outcome: "not now" })}>
              Not now
            </Button>
            {/* a figure being changed isn't checked yet: Approve waits for its Check again, so it never signs the old one */}
            <Button variant="signal" size="xl" className="flex-[2]" disabled={working || editing !== null || (!plan.ok && mine)} onClick={approve}>
              {working && <Loader2Icon className="animate-spin" />}
              {editing !== null ? "Check the change first" : !address ? "Connect to approve" : working ? phaseWords(phase, checking) : mine ? "Approve" : "Check for my wallet"}
            </Button>
          </div>
        )}
      </footer>
      {/* the card's very end: out of sight below the panel, the footer is pinned over the rest */}
      <div ref={setEnd} aria-hidden className="-mt-px h-px" />
    </section>
  );
}

/** The plan's cost in one line, for the pinned footer: what goes into the gas budget, and the network fee. */
function costLine(saves: PlanView["saves"]): string {
  const topUp = saves.reduce((n, s) => n + BigInt(s.topUp), 0n);
  return topUp > 0n ? `Adds ${eth(topUp)} ETH to your gas budget, plus network fee` : "Only the network fee";
}

/** Whether an element sits below what its scroll area shows (a card's end, its footer then pinned over the rest). It
 *  watches against the nearest scrolling ancestor (the panel's list), or the window. */
function useBelow(el: HTMLElement | null): boolean {
  const [below, setBelow] = useState(false);
  useEffect(() => {
    if (!el) return;
    let root = el.parentElement;
    while (root && !/(auto|scroll)/.test(getComputedStyle(root).overflowY)) root = root.parentElement;
    const io = new IntersectionObserver(([e]) => setBelow(!e!.isIntersecting && e!.boundingClientRect.top >= (e!.rootBounds?.bottom ?? window.innerHeight) - 1), { root });
    io.observe(el);
    return () => io.disconnect();
  }, [el]);
  return below;
}

/** A chain's name as the card says it: "Base", "Unichain" (the logo beside it says which network). */
const short = (name: string) => name.replace(/ Sepolia$/, "");

/** The chart's caption; on Testnet "the test price" opens the same card as the Test price chip. */
function CaptionText({ note }: { note: string }) {
  const at = note.indexOf("the test price");
  if (at < 0) return <span>{note}</span>;
  // the punctuation right after the term stays on its line ("the test price." never leaves "." to the next one)
  const rest = note.slice(at + "the test price".length);
  const stop = /^[.,;:]/.test(rest) ? rest[0] : "";
  return (
    <span>
      {note.slice(0, at)}
      <span className="whitespace-nowrap">
        <TestPrice trigger="the test price" plain />
        {stop}
      </span>
      {rest.slice(stop.length)}
    </span>
  );
}

/** The step's figures in large type: one level across the card, two side by side, a buy and its two exits as one
 *  then two. Each has its colour's dot (the chart's line), its unit's logo and what it brings under it. */
function Leads({ lead }: { lead: Lead[] }) {
  if (!lead.length) return null;
  const n = lead.length;
  // a buy and its two exits: the exits side by side only where the card is wide enough for their "sells ≤ …" lines;
  // in the panel (about 340 px) they stack under the buy
  return (
    <div className="@container">
    <div className={cn("grid gap-x-3 gap-y-2.5", n === 2 && "grid-cols-2", n === 3 && "@min-[420px]:grid-cols-2")}>
      {lead.map((l, i) => {
        const wide = n === 1 || (n === 3 && i === 0);
        return (
          <div key={i} className={cn("flex min-w-0 flex-col", n === 3 && i === 0 && "@min-[420px]:col-span-2")}>
            <span className="flex items-center gap-1.5 text-xs text-neutral2">
              <span className={cn("size-1.5 shrink-0 rounded-full", DOT[l.tone])} aria-hidden />
              {l.label}
            </span>
            <span className="flex flex-wrap items-baseline gap-x-1.5">
              <span className={cn("num font-[485] text-neutral1", wide ? "text-[28px] leading-9" : "text-[22px] leading-7")}>{l.value}</span>
              {l.unit && (TOKENS.has(l.unit) ? <Unit symbol={l.unit} size={14} className="text-sm text-neutral2" /> : <span className="text-sm text-neutral2">{l.unit}</span>)}
            </span>
            {l.sub && (
              // a narrow column breaks between "·" parts, never inside one, and no line ends on a dot
              <DotParts parts={l.sub.split(" · ")} className="text-xs text-neutral2" render={(part) => <AmountText text={part} />} />
            )}
          </div>
        );
      })}
    </div>
    </div>
  );
}

/** The step's pool by its fee ("Pool 0.30 %"), a link to its page; a position step shows its own label. With two
 *  chains, the chain's logo says which. */
function PoolTag({ step: s, multi }: { step: StepView; multi: boolean }) {
  if (!s.chain) return null;
  const c = chainList.find((x) => x.id === s.chainId);
  const fee = s.pool?.replace(/^\S+\s/, "");
  const logo = multi && c ? <ChainLogo chain={c} size={12} /> : null;
  if (!s.poolId || !c || !fee)
    return (
      <span className="flex shrink-0 items-center gap-1 text-xs text-neutral2">
        {logo}
        {s.pool ?? s.chain}
      </span>
    );
  return (
    <Link href={`/explore/pools/${c.key}/${s.poolId}`} className="flex shrink-0 items-center gap-1 text-xs text-neutral2 underline decoration-neutral3 underline-offset-2 hover:text-neutral1 hover:decoration-neutral1">
      {logo}
      Pool {fee}
      <ArrowUpRightIcon className="size-3" />
    </Link>
  );
}

function StepEditor({ step, view, onChange, onDone, onCancel }: { step: PlanStep; view: StepView; onChange: (s: PlanStep) => void; onDone: () => void; onCancel: () => void }) {
  const fields = fieldsOf(step);
  const rec = step as Record<string, unknown>;
  // a price opens as the card reads it (4,255.6, the pool's price step), not as drafted (4255)
  const prices = view.levels.map((l) => l.price);
  const shown = (key: string): string => {
    const p = !prices.length ? null : key === "at" ? prices[0]! : key === "risesTo" ? Math.max(...prices) : key === "fallsTo" ? Math.min(...prices) : null;
    if (p != null) return fmtPrice(p);
    return rec[key] != null ? String(rec[key]) : "";
  };
  return (
    <form
      className="flex flex-col gap-2 rounded-[12px] bg-surface2 p-2"
      onSubmit={(e) => {
        e.preventDefault();
        onDone();
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        {fields.map((f) => (
          <label key={f.key} className="flex flex-col gap-1 text-[11px] text-neutral2">
            {f.label}
            <Input
              inputMode="decimal"
              defaultValue={shown(f.key)}
              className="h-8 bg-surface1 text-sm num"
              onChange={(e) => {
                const n = Number(e.target.value.replace(/,/g, ""));
                if (Number.isFinite(n) && n > 0) onChange({ ...step, [f.key]: n } as PlanStep);
              }}
            />
          </label>
        ))}
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="secondary" size="sm">
          Check again
        </Button>
      </div>
    </form>
  );
}

/** A step short of a token: use what the wallet holds (any wallet the plan was checked for), and for the connected
 *  wallet's own plan the ticket's way out too (Wrap ETH, Swap for it, Get test funds). */
function ShortFix({ step, owner, testWallet, disabled, onUse }: { step: StepView; owner: Address | undefined; testWallet: boolean; disabled: boolean; onUse: (n: number) => void }) {
  const s = step.short!;
  const pair = tradePairs().find((p) => p.chain.id === s.chainId && p.pool.id.toLowerCase() === s.poolId.toLowerCase()) ?? tradePairs()[0]!;
  const token = [pair.frame.base, pair.frame.quote].find((t) => t.address.toLowerCase() === s.token.toLowerCase()) ?? pair.frame.quote;
  const { fix, dialogs } = useShortfall({ pair, token, need: BigInt(s.need), balance: BigInt(s.have), owner, testWallet });
  return (
    <>
      {s.fits > 0 && (
        <Button variant="signal-soft" size="sm" disabled={disabled} onClick={() => onUse(s.fits)}>
          Use {fmtAmount(s.fits)} {token.symbol}
        </Button>
      )}
      {fix &&
        (fix.href ? (
          <Button asChild variant="secondary" size="sm">
            <Link href={fix.href}>{fix.label}</Link>
          </Button>
        ) : (
          <Button variant="secondary" size="sm" onClick={fix.onClick}>
            {fix.label}
          </Button>
        ))}
      {dialogs}
    </>
  );
}

const eth = (wei: bigint) => Number(formatEther(wei)).toLocaleString("en-US", { maximumSignificantDigits: 2 });
// one rule for every network fee: two significant figures, kept ("0.0000020", not "0.000002" beside "0.0000019")
const feeEth = (wei: bigint) => Number(formatEther(wei)).toLocaleString("en-US", { minimumSignificantDigits: 2, maximumSignificantDigits: 2 });

/** What a chain's save will ask, in order, each prompt's state while it signs; the last one (createRules) carries its
 *  network fee, estimated as the ticket's Details does (for a plan with no wallet yet, from the demo wallet: the same
 *  call costs the same), and what it adds to the gas budget that pays each action. */
function SaveAsks({ save, label, owner, states }: { save: PlanView["saves"][number]; label: string; owner: Address | null; states: PromptState[] }) {
  const chain = chainList.find((c) => c.id === save.chainId);
  const topUp = BigInt(save.topUp);
  const call = chain ? { address: chain.executor, abi: executorAbi as Abi, functionName: "createRules", args: [parseInputs(save.inputs), emptyPermits], value: topUp, chainId: chain.id } : null;
  const fee = useNetworkFee(call, owner ?? testnet.demoWallet);
  const last = save.prompts.length - 1;
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs text-neutral2">{label}</p>
      <ol className="flex flex-col gap-1">
        {save.prompts.map((t, j) => (
          <PromptRow
            key={j}
            n={j + 1}
            state={states[j]!}
            text={j === last ? `${t.replace(/(, adding to your gas budget)? \(network fee\)$/, "")}${topUp > 0n ? `, adding ${eth(topUp)} ETH to your gas budget` : ""}` : t}
            fee={j === last ? (fee.data != null ? `fee ≈ ${feeEth(fee.data)} ETH` : "fee in your wallet") : undefined}
          />
        ))}
      </ol>
    </div>
  );
}

type PromptState = "todo" | "now" | "done";
const stageOf = (t: string) => (t.startsWith("Allow Tsuneni") ? 0 : t.startsWith("Allow ") ? 1 : t.startsWith("Sign") ? 2 : 3);
/** Where each wallet prompt of a save stands, from useSave's phase (its prompts run in the order they're listed). */
function promptStates(prompts: string[], save: number, running: number | null, savedHere: boolean, phase: SavePhase): PromptState[] {
  if (savedHere) return prompts.map(() => "done");
  if (running !== save) return prompts.map(() => "todo");
  const nowStage = phase.at === "allowing" ? 0 : phase.at === "approving" ? 1 : phase.at === "signing" ? 2 : phase.at === "saving" || phase.at === "confirming" ? 3 : -1;
  const nowAt = prompts.findIndex((t) => stageOf(t) === nowStage && (phase.at !== "approving" || t.includes(` ${phase.symbol} `)));
  return prompts.map((_, j) => (nowAt < 0 ? "todo" : j < nowAt ? "done" : j === nowAt ? "now" : "todo"));
}

function PromptRow({ n, text, state, fee }: { n: number; text: string; state: PromptState; fee?: string }) {
  return (
    <li className="flex items-start gap-2 text-xs">
      <span className={cn("mt-px flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] num", state === "done" ? "bg-accent1-fill text-white" : state === "now" ? "border border-accent1 text-accent1" : "bg-surface2 text-neutral2")}>
        {state === "done" ? <CheckIcon className="size-2.5" /> : state === "now" ? <Loader2Icon className="size-2.5 animate-spin" /> : n}
      </span>
      <span className={cn("min-w-0 flex-1", state === "todo" ? "text-neutral2" : "text-neutral1")}>{keepUnits(text)}</span>
      {fee && <span className="shrink-0 text-neutral2 num">{fee}</span>}
    </li>
  );
}

function phaseWords(p: SavePhase, checking: boolean) {
  if (checking) return "Checking";
  if (p.at === "allowing") return "Allow positions in wallet";
  if (p.at === "approving") return `Allow ${p.symbol} in wallet`;
  if (p.at === "signing") return "Sign in wallet";
  if (p.at === "saving") return "Confirm in wallet";
  if (p.at === "confirming") return "Saving";
  return "Working";
}

function Outcome({ out, onAgain }: { out: ApproveOut; onAgain?: () => void }) {
  if (out.outcome === "saved" || out.outcome === "partly saved")
    return (
      <div className="flex flex-col gap-1.5">
        {out.saves.map((s) => {
          const chain = chainList.find((c) => c.id === s.chainId);
          return (
            <p key={s.hash} className="flex items-center gap-1.5 text-sm">
              <CheckIcon className="size-4 shrink-0 text-success" />
              {chain && <ChainLogo chain={chain} size={14} />}
              <span className="min-w-0 flex-1">
                {s.rules} rule{s.rules === 1 ? "" : "s"} watching on {short(s.chain)}
              </span>
              {chain && (
                <a href={`${chain.explorer}/tx/${s.hash}`} target="_blank" rel="noreferrer" className="flex shrink-0 items-center gap-1 text-xs whitespace-nowrap text-neutral2 hover:text-neutral1">
                  {shortHash(s.hash)} <ExternalLinkIcon className="size-3" />
                </a>
              )}
            </p>
          );
        })}
        {out.outcome === "partly saved" &&
          out.failed.map((f) => (
            <p key={f.chain} className="flex items-start gap-1.5 text-sm text-critical">
              <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
              <span>
                Not on {short(f.chain)} yet. {f.reason}
              </span>
            </p>
          ))}
        <div className="flex items-center gap-2">
          <Link href={walletTabHref(null, "rules")} className="flex-1 text-xs text-accent1-ink hover:underline">
            See your rules
          </Link>
          {out.outcome === "partly saved" && onAgain && (
            <Button variant="secondary" size="sm" className="shrink-0" onClick={onAgain}>
              Approve the rest
            </Button>
          )}
        </div>
      </div>
    );
  const again = (label: string) =>
    onAgain && (
      <Button variant="secondary" size="sm" className="shrink-0" onClick={onAgain}>
        {label}
      </Button>
    );
  if (out.outcome === "failed")
    return (
      <div className="flex items-center gap-2">
        <p className="flex-1 text-sm text-critical">Not saved. {out.reason}</p>
        {again("Approve again")}
      </div>
    );
  if (out.outcome === "opened") return <p className="text-sm text-neutral2">Opened {out.where}.</p>;
  if (out.outcome === "changed")
    return (
      <div className="flex items-center gap-2">
        <p className="flex-1 text-sm text-neutral2">{out.note}</p>
        {again("Approve")}
      </div>
    );
  return (
    <div className="flex items-center gap-2">
      <p className="flex-1 text-sm text-neutral2">Not now. Nothing was saved.</p>
      {again("Approve after all")}
    </div>
  );
}
