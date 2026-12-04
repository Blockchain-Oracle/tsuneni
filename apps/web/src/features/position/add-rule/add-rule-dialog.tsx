"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { ArrowRightIcon, ChevronDownIcon, Loader2Icon } from "lucide-react";
import { useMemo, useState } from "react";
import { type Abi, type Hex, BaseError, ContractFunctionRevertedError, decodeEventLog, erc20Abi, formatEther, formatUnits, maxUint256, parseEther } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { simulateContract, switchChain, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { ChainLogo, AmountText, Unit } from "@/components/marks/token-pair";
import { WatchLine } from "@/components/marks/watch-line";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Stepper, StepperIndicator, StepperItem, StepperSeparator, StepperTitle, StepperTrigger } from "@/components/ui/stepper";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { usePrices, valued } from "@/features/data/hooks";
import { PriceChart } from "@/features/position/price-chart";
import { type LivePosition, positionManagerAbi, readBudgets } from "@/lib/chain";
import { indexer, type RuleRow } from "@/lib/indexer";
import { amount as fmt, pct, price as fmtPrice } from "@/lib/format";
import type { PriceFrame } from "@/lib/price";
import { describe, glyphOf, type GlyphKind, groupLadders, ladderWords, refusal, stepShare, triggerTicks, TRIGGER, watchesElsewhere, watchedPoolName } from "@/lib/rules";
import { jobName } from "@/lib/words";
import { executorGas, wagmiConfig } from "@/lib/wagmi";
import { type ChainId, testnet } from "@/modes/testnet";
import { useWayIn } from "@/features/try/way-in";
import { useNow } from "@/hooks/use-now";
import { priceAt as displayPrice } from "@/lib/price";
import { type Draft, type Kind, type RuleInputArg, type TriggerAt, check, defaultDraft, draftFrom, emptyPermits, encode, encodeLadder, encodeThen, exitLevel, ladderSteps, minFeesQuote, parsePrice, pctToTicks, seedPrice, seedThen, thenSpend, thenTokens } from "./encode";
import type { Seed } from "./seed";
import { isTestWallet } from "@/features/try/way-in";
import { useNetworkFee } from "@/features/data/use-network-fee";
import { TRY_GRANT, TRY_RULE_TTL_S } from "@/modes/try";
import { type Approval, sendApprovals } from "@/lib/batch";
import { PERMIT2, needsPermit2Approval, signPermit2Batch } from "@/lib/permit2";
import { type Phase, SavedView, SignStep, signLabel } from "./sign-step";
import { frameFor, priceAt, tickCondition } from "@/lib/price";
import { cn } from "@/lib/utils";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { NetworkLogo } from "@/components/marks/token-pair";
import { usePoolPrice, usePoolPrices } from "@/features/data/hooks";
import { chainList } from "@/modes/testnet";

/** The rule types, in the landing's groups and words (one line each; the settings step says the rest). */
const KINDS: { kind: Kind; glyph: GlyphKind; name: string; line: string; group: "Protect" | "Earn" }[] = [
  { kind: "exit", glyph: "exit-falls", name: "Close at a price", line: "if it falls, rises, or whichever first", group: "Protect" },
  { kind: "trailing", glyph: "trailing", name: "Trailing close", line: "closes on a turn from its best", group: "Protect" },
  { kind: "keep", glyph: "keep", name: "Follow the price", line: "re-ranges when the price leaves", group: "Earn" },
  { kind: "fees", glyph: "fees", name: "Collect fees", line: "or compound them, on a schedule", group: "Earn" },
];

const STEPS = ["Type", "Settings", "Preview", "Sign"] as const;

const nowS = () => Math.floor(Date.now() / 1000);
/** How long a next step may pull what its exit paid out (Permit2 expiry): an exit can take weeks to come. */
const THEN_PERMIT_S = 90 * 86_400;


function explain(e: unknown): string {
  if (e instanceof BaseError) {
    const rev = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    if (rev?.data?.errorName === "BadRule") return refusal(rev.data.args?.[0]);
    if (rev?.data?.errorName === "NotPositionOwner") return "Only this position's owner can add rules.";
    if (rev?.data?.errorName === "TooMany") return "This position already has the most rules it can hold.";
    if (/reject|denied/i.test(e.shortMessage)) return "You declined in your wallet. Nothing was sent.";
    return e.shortMessage;
  }
  return "Something went wrong. Nothing was sent.";
}

/** A gap between two pools' prices, in a few characters: "0.04%", "1.2%", "102%". */
const fmtGap = (pct: number) => `${pct < 1 ? pct.toFixed(2) : pct < 100 ? pct.toFixed(1) : Math.round(pct).toLocaleString("en-US")}%`;

export function AddRuleDialog({
  open,
  onOpenChange,
  live,
  frame,
  existing,
  onMove,
  editing = null,
  prefill = null,
  seed = null,
  replaces = null,
  onSaved,
}: {
  /** Move has its own flow (two chains, two steps): picking it hands over to that dialog */
  onMove?: () => void;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  live: LivePosition;
  frame: PriceFrame;
  existing: RuleRow[];
  /** Edit: the rule to change (its type, watched pool and next step stay as saved; updateRule) */
  editing?: RuleRow | null;
  /** Set up again: a new rule drafted from one this position had in a test wallet (Keep it), saved with createRules */
  prefill?: RuleRow | null;
  /** A link's pre-filled settings (`?add=exit&falls=2900`, add-rule/seed.ts): opens on step 2 with them */
  seed?: Seed | null;
  /** Add a next step: an exit with none, saved again with one (createRules, one transaction), then deleted (a next step
   *  can only be linked when its exit is saved) */
  replaces?: RuleRow | null;
  /** after a save lands (Set up again forgets the kept rule) */
  onSaved?: () => void;
}) {
  const { address, chainId, connector } = useAccount();
  const wayIn = useWayIn();
  const qc = useQueryClient();
  const v = valued(live);
  const [step, setStep] = useState(1);
  const [draft, setDraft] = useState<Draft>(() => defaultDraft("keep", v.price));
  const [advanced, setAdvanced] = useState(false);
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const [topUp, setTopUp] = useState(true);
  const [seededFor, setSeededFor] = useState("");
  const chain = live.chain;

  // a price trigger: an exit can watch any other pool we index, on either chain (the Watcher subscribes to it)
  const others = chainList.flatMap((c) =>
    [...c.pools, ...c.tryPools]
      .filter((p, i, all) => all.findIndex((q) => q.id === p.id) === i && !(c.id === chain.id && p.id.toLowerCase() === live.poolId.toLowerCase()))
      .map((p) => ({ value: `${c.id}:${p.id}`, chain: c, pool: p })),
  );
  // Edit opens on the rule as saved, at its settings (the type can't change: updateRule keeps the action)
  const [editingFor, setEditingFor] = useState<string | null>(null);
  const source = editing ?? prefill ?? replaces;
  if (open && source && editingFor !== source.id) {
    const w = others.find((o) => source.triggerPool && o.value.toLowerCase() === `${source.triggerChainId}:${source.triggerPool}`.toLowerCase());
    const d = draftFrom(source, frame, w ? frameFor(w.chain, w.pool.key.currency0, w.pool.key.currency1) : frame, w ? w.pool.key.tickSpacing : live.poolKey.tickSpacing);
    setEditingFor(source.id);
    if (d) {
      // a duplicate keeps the original's end date (as days from now); an edit keeps its own in updateRule
      const left = Number(source.expiresAt ?? 0) - nowS();
      if (!editing && left > 0) d.endsDays = Math.ceil(left / 86_400);
      // Add a next step: Then on, trading back one token (an exit paying both pays the quote token instead)
      if (replaces) {
        d.then = true;
        if (d.payout === "both") d.payout = "quote";
        Object.assign(d, seedThen(d));
      }
      setDraft(d);
      setSeededFor(d.watch);
      setStep(2);
      setAdvanced(true);
    }
  }
  if (open && !source && seed && editingFor !== "seed") {
    setEditingFor("seed");
    setDraft({ ...defaultDraft(seed.kind ?? "keep", v.price), ...seed });
    setStep(2);
  }
  if (!open && editingFor) setEditingFor(null);
  const watched = (draft.kind === "exit" || draft.kind === "trailing") && draft.watch ? others.find((o) => o.value === draft.watch) : undefined;
  const watchedSlot = usePoolPrice(watched?.chain.id ?? chain.id, open ? watched?.pool.id : undefined);
  const watchedFrame = watched ? frameFor(watched.chain, watched.pool.key.currency0, watched.pool.key.currency1) : undefined;
  const watchedPrice = watched && watchedFrame && watchedSlot.data ? priceAt(watchedFrame, watchedSlot.data.tick) : null;
  const trigger: TriggerAt = watched && watchedFrame ? { chainId: watched.chain.id, poolId: watched.pool.id, frame: watchedFrame, spacing: watched.pool.key.tickSpacing } : null;
  // the price the levels are read against: the watched pool's, or this position's
  const refPrice = watched ? watchedPrice : v.price;
  const tf = trigger?.frame ?? frame;
  const ts = trigger?.spacing ?? live.poolKey.tickSpacing;
  // once the watched pool's price is known, seed its levels ±5% from it (pools can sit far apart on Testnet)
  if (watched && watchedPrice && seededFor !== draft.watch) {
    setSeededFor(draft.watch);
    setDraft((d) => ({ ...d, fallsTo: seedPrice(watchedPrice * 0.95), risesTo: seedPrice(watchedPrice * 1.05) }));
  }

  const typedProblems = check(draft, refPrice);
  const set = <K extends keyof Draft>(k: K, val: Draft[K]) => setDraft((d) => ({ ...d, [k]: val }));
  // the levels as the contract will see them, snapped to the watched pool's spacing: one that lands on (or past) the
  // live tick fires at once, and "whichever first" needs two distinct ticks (check() reads only the typed prices)
  const encoded = typedProblems.length || (watched && !trigger) ? null : encode(draft, live, frame, trigger, 0, v.price);
  // Follow the price with a stop-loss saved beside it (a create only): the exit's level as the pool can trigger on it
  const alsoExitOn = !editing && !replaces && draft.kind === "keep" && draft.alsoExit;
  const alsoExitDraft: Draft = { ...draft, kind: "exit", exitMode: "falls", fallsTo: draft.alsoExitAt, payout: "quote", waitS: 0, then: false };
  const alsoExitFires = alsoExitOn && parsePrice(draft.alsoExitAt) > 0 ? priceAt(frame, tickCondition(frame, "falls", parsePrice(draft.alsoExitAt), live.poolKey.tickSpacing).tick) : null;
  const alsoExitError = !alsoExitOn
    ? null
    : !(parsePrice(draft.alsoExitAt) > 0)
      ? "Enter a price"
      : v.price != null && alsoExitFires != null && alsoExitFires >= v.price
        ? "That's at or above the price now: it would close the position at once"
        : null;
  // a second pool that must agree: another pool of this pair on this chain (read live by the Executor when it acts)
  const agreeOptions = chain.pools
    .concat(chain.tryPools)
    .filter((p, i, all) => all.findIndex((q) => q.id === p.id) === i && p.id.toLowerCase() !== live.poolId.toLowerCase())
    .filter((p) => p.key.currency0.toLowerCase() === live.poolKey.currency0.toLowerCase() && p.key.currency1.toLowerCase() === live.poolKey.currency1.toLowerCase());
  const agreeOffered = draft.kind !== "fees" && !watched && agreeOptions.length > 0;
  const agreePool = agreeOptions.find((p) => p.id.toLowerCase() === draft.agreeWith.toLowerCase());
  // the second pool's price now: the Executor skips while its tick is further than `agreeTicks` from this pool's
  // (Executor.sol, NO_AGREEMENT), so a pool far from this one's price would make the rule skip every time
  // every candidate's tick, so the list says how far each is from this pool before you pick one
  const agreeSlots = usePoolPrices(chain.id, agreeOptions.map((p) => p.id as `0x${string}`), open && agreeOffered);
  const gapOf = (i: number) => {
    const t = agreeSlots[i]?.data?.tick;
    return t != null && live.tick != null ? (1.0001 ** Math.abs(t - live.tick) - 1) * 100 : null;
  };
  const agreeTick = agreePool ? agreeSlots[agreeOptions.indexOf(agreePool)]?.data?.tick : undefined;
  const agreeGapTicks = agreeTick != null && live.tick != null ? Math.abs(agreeTick - live.tick) : null;
  const agreeGapPct = agreeGapTicks != null ? (1.0001 ** agreeGapTicks - 1) * 100 : null;
  const agreeNow = agreeTick != null ? priceAt(frame, agreeTick) : null;
  // an exit in steps (a create only): its levels, each further than the last, and each step's share of what's left
  const ladderOn = !editing && !replaces && draft.kind === "exit" && draft.exitMode !== "either" && draft.steps > 1 && !draft.then;
  const ladder = ladderOn && exitLevel(draft) > 0 ? ladderSteps(draft).map((st) => ({ ...st, fires: priceAt(tf, tickCondition(tf, draft.exitMode as "falls" | "rises", st.at, ts).tick) })) : [];
  const liveTick = watched ? watchedSlot.data?.tick : live.tick;
  const snapProblems: { field: keyof Draft; text: string }[] = [];
  if (encoded && liveTick != null && draft.kind === "exit") {
    if (encoded.trigger === TRIGGER.EITHER && encoded.below >= encoded.above) snapProblems.push({ field: "risesTo", text: "Too close together for this pool: they land on the same level" });
    if ((encoded.trigger === TRIGGER.BELOW || encoded.trigger === TRIGGER.EITHER) && liveTick <= encoded.below)
      snapProblems.push({ field: frame.inverted ? "risesTo" : "fallsTo", text: "Too close to the price: on this pool's levels it would act at once" });
    if ((encoded.trigger === TRIGGER.ABOVE || encoded.trigger === TRIGGER.EITHER) && liveTick >= encoded.above)
      snapProblems.push({ field: frame.inverted ? "fallsTo" : "risesTo", text: "Too close to the price: on this pool's levels it would act at once" });
  }
  // steps that land on the same level of this pool would act together: one step, not three
  const atLevels = ladder.filter((st) => !st.trail);
  if (atLevels.length > 1 && new Set(atLevels.map((st) => st.fires.toPrecision(10))).size < atLevels.length) snapProblems.push({ field: "stepGapPct", text: "Too close together for this pool: steps land on the same level" });
  // the second pool already further than the band: the rule would never act. Said once, full width, with its fixes
  const agreeTooFar = !!agreePool && agreeGapTicks != null && Number(draft.agreePct) > 0 && agreeGapTicks > pctToTicks(Number(draft.agreePct));
  // the smallest whole band that covers today's gap (the field allows up to 50%)
  const agreeFit = agreeGapPct != null ? Math.floor(agreeGapPct) + 1 : null;
  if (agreeTooFar) snapProblems.push({ field: "agreePct", text: `The ${agreePool!.label} pool is ${fmtGap(agreeGapPct!)} away now: this rule would never act.` });
  const problems = [...typedProblems, ...snapProblems];
  const err = (f: keyof Draft) => problems.find((p) => p.field === f)?.text;
  const input = snapProblems.length ? null : encoded;

  // a chained next step: trade what the exit pays out back at a price, on this pool
  const thenOn = !editing && draft.kind === "exit" && draft.then && draft.payout !== "both";
  const tt = thenOn ? thenTokens(draft, frame) : null;
  const spend = thenOn && v.base && v.quote ? thenSpend(draft, { base: v.base.amount + v.base.fees, quote: v.quote.amount + v.quote.fees }, frame) : 0n;
  const spendText = tt ? fmt(Number(formatUnits(spend, tt.sell.decimals))) : "";
  const thenFires = thenOn && parsePrice(draft.thenAt) > 0 ? priceAt(frame, tickCondition(frame, draft.thenWhen, parsePrice(draft.thenAt), live.poolKey.tickSpacing).tick) : null;
  const thenWords =
    tt && thenFires != null
      ? // the words the rule's card will use (describe() for an order), so the read-back and the card agree
        `${draft.payout === "base" ? `Sells ${frame.base.symbol} for ${frame.quote.symbol}` : `Buys ${frame.base.symbol} with ${frame.quote.symbol}`} if ${frame.base.symbol} ${draft.thenWhen === "falls" ? "falls to" : "rises to"} ${fmtPrice(thenFires)} ${frame.quote.symbol}`
      : null;
  const permit2Allowance = useReadContract({
    address: tt?.sell.address,
    abi: erc20Abi,
    functionName: "allowance",
    args: live.owner ? [live.owner, PERMIT2] : undefined,
    chainId: chain.id,
    query: { enabled: open && !!tt && !!live.owner },
  });
  const needsApprove = !!tt && (permit2Allowance.data == null || permit2Allowance.data < spend);
  const thenBlocked = thenOn && spend === 0n;
  // Add a next step saves the exit again with its step, then deletes the old one: never without the step
  const replaceBroken = !!replaces && (draft.kind !== "exit" || !thenOn);
  // ...and never for longer than the exit it replaces (nor past the step's 90-day token allowance)
  const replacedUntil = replaces ? Number(replaces.expiresAt ?? 0) : 0;
  const thenUntil = () => (replacedUntil > 0 ? Math.min(replacedUntil, nowS() + THEN_PERMIT_S) : nowS() + THEN_PERMIT_S);

  // what pays: the action chain's budget, measured cost per action
  // the owner's budget pays (whoever is looking), and the cost per action is what this chain's actions charged
  const owner = live.owner;
  const budget = useQuery({
    queryKey: ["budgets", chain.id, owner?.toLowerCase()],
    queryFn: () => readBudgets(chain, owner!),
    enabled: open && !!owner,
  });
  const charges = useQuery({ queryKey: ["account", owner?.toLowerCase()], queryFn: () => indexer.account(owner!), enabled: open && !!owner });
  const isOwner = !!address && !!owner && address.toLowerCase() === owner.toLowerCase();
  const prices = usePrices(chain.id, open ? live.poolId : undefined);
  const perAction = useMemo(() => {
    const xs = (charges.data?.actions ?? []).filter((a) => a.chainId === chain.id && a.charged && a.charged !== "0").map((a) => BigInt(a.charged!));
    if (!xs.length) return null;
    xs.sort((a, b) => (a < b ? -1 : 1));
    return xs[Math.floor(xs.length / 2)]!;
  }, [charges.data, chain.id]);
  const current = budget.data?.find((b) => b.current);
  const short = !!current && (perAction ? current.balance < perAction * 3n : current.balance === 0n);
  // a test wallet adds its own budget's worth (its ETH holds it until the first rule: the funding route sends it so)
  const topUpWei = isTestWallet(connector) ? TRY_GRANT.budget.grant : perAction ? perAction * 25n : parseEther("0.0005");
  // a top-up first repays what's owed (the Executor's _credit), so it carries that too
  const value = short && topUp ? topUpWei + (current?.owed ?? 0n) : 0n;
  // a new rule waits for the budget read: a pending one would read as "no top-up needed"
  const budgetUnknown = !editing && !!owner && !current;

  // the rule as a preview: what would happen now, where its lines sit
  // cheap to compute: no memo (the watched pool's frame is a fresh object each render)
  const preview = (() => {
    if (!input || v.price == null) return null;
    const lines: { price: number; tone: "signal"; title: string }[] = [];
    // the draft as the index will show it: numbers for chain ids, no trigger pool when it watches its own (the
    // encoder's 0n and zero pool id would read as "another pool")
    const ownPool = !trigger;
    const draftRule = {
      ...input,
      chainId: chain.id,
      triggerChainId: ownPool ? chain.id : Number(input.triggerChainId),
      triggerPool: ownPool ? null : input.triggerPool,
      actionPool: live.poolId,
      lower: live.tickLower,
      upper: live.tickUpper,
      tokenId: live.tokenId.toString(),
    } as unknown as RuleRow;
    let now = "Nothing yet. It watches every swap on this pool.";
    if (draft.kind === "keep") {
      const [lo, hi] = [v.low!, v.high!];
      const edge = v.price! - lo < hi - v.price! ? { at: lo, word: "low" } : { at: hi, word: "high" };
      now = v.inRange
        ? `Nothing now · ${fmtPrice(v.price!)} is in range, ${pct((Math.abs(v.price! - edge.at) / v.price!) * 100)} from the ${edge.word}.`
        : draft.waitS > 0
          ? `Acts after its ${draft.waitS} s wait: the price is already outside the range.`
          : "Acts at once: the price is already outside the range.";
      if (alsoExitOn && alsoExitFires != null && !alsoExitError) {
        now += ` With it, a stop-loss closes the position at ${fmtPrice(alsoExitFires)} and pays out ${frame.quote.symbol}.`;
        lines.push({ price: alsoExitFires, tone: "signal", title: "exit" });
      }
    } else if (draft.kind === "exit") {
      // the levels the pool can actually trigger on (snapped to its tick spacing), as the read-back says them
      const at = (dir: "falls" | "rises", p: string) => priceAt(tf, tickCondition(tf, dir, parsePrice(p), ts).tick);
      const levels: number[] = [];
      if (draft.exitMode !== "rises") levels.push(at("falls", draft.fallsTo));
      if (draft.exitMode !== "falls") levels.push(at("rises", draft.risesTo));
      const ref = refPrice ?? v.price!;
      const parts = levels.map((l) => `${fmtPrice(l)} (${pct(((l - ref) / ref) * 100, true)})`);
      const pays = draft.payout === "both" ? "both tokens" : draft.payout === "quote" ? `all in ${frame.quote.symbol}` : `all in ${frame.base.symbol}`;
      if (ladder.length > 1) {
        // a trailing last step has no level of its own to draw
        ladder.forEach((st) => !st.trail && lines.push({ price: st.fires, tone: "signal", title: st.shareBps ? `${+(st.shareBps / 100).toFixed(0)}%` : "rest" }));
        const ref2 = refPrice ?? v.price!;
        const said = ladder.map((st, i) =>
          st.trail
            ? `the rest if ${frame.base.symbol} turns ${draft.trailPct}% from its best`
            : `${i === ladder.length - 1 ? "the rest" : i === 0 ? `${+(st.shareBps / 100).toFixed(1)}%` : `${+(st.shareBps / 100).toFixed(1)}% of what's left`} at ${fmtPrice(st.fires)} (${pct(((st.fires - ref2) / ref2) * 100, true)})`,
        );
        // the title and the chart already say the steps: the line adds only what neither shows
        now = `${said.slice(0, -1).join(", ")} and ${said.at(-1)}. Each pays out ${pays}.`;
        if (ladder.at(-1)?.trail && Number(draft.trailPct) > 0) {
          // where the trail would act today: its best starts at today's price, and until step 1 it covers all of it
          const trailAt = ref2 * (1 - Number(draft.trailPct) / 100);
          lines.push({ price: trailAt, tone: "signal", title: "trail" });
          now = `Until step 1 the trail covers all of it: at ${fmtPrice(trailAt)} today. Each step pays out ${pays}.`;
        }
      } else if (watched) {
        // another pool's price: its levels don't belong on this position's chart
        now = `Nothing yet. It watches ${frame.base.symbol} on ${watched.chain.name}'s ${watched.pool.label} pool and closes this position when it reaches ${parts.join(" or ")}; pays out ${pays}.`;
      } else {
        levels.forEach((l) => lines.push({ price: l, tone: "signal", title: "exit" }));
        now = `Nothing yet. It closes the position at ${parts.join(" or ")} and pays out ${pays}.`;
      }
      if (thenWords && thenFires != null) {
        lines.push({ price: thenFires, tone: "signal", title: "then" });
        now += ` Then the next step waits: ${thenWords}, up to ${spendText} ${tt!.sell.symbol}.`;
      }
    } else if (draft.kind === "trailing") {
      const ref = refPrice ?? v.price;
      // on this pool's own price: where it would act today (its best starts here and only moves up)
      if (!watched && ref && Number(draft.trailPct) > 0) lines.push({ price: ref * (1 - Number(draft.trailPct) / 100), tone: "signal", title: "trail" });
      now = `It tracks ${frame.base.symbol}'s best price from now and closes the position if it turns ${draft.trailPct}% from there.`;
    } else {
      now = `First ${draft.feeMode === "compound" ? "compound" : "collect"} after ${draft.intervalS >= 3600 ? `${draft.intervalS / 3600} h` : `${draft.intervalS / 60} min`}, then on that schedule.`;
    }
    // a level you already have on this position: say so rather than draw two lines on top of each other
    const have = existing.filter((r) => !watchesElsewhere(r)).flatMap((r) => triggerTicks(r).map((t) => displayPrice(frame, t)));
    const repeat = lines.find((l) => have.some((h) => Math.abs(h - l.price) <= l.price * 0.0005));
    if (repeat) now += ` You already have a rule at ${fmtPrice(repeat.price)} on this position.`;
    if (agreePool && input?.agreeTicks) now += ` It acts only if the ${agreePool.label} pool's price is within ${draft.agreePct}% too.`;
    const words =
      ladder.length > 1
        ? ladder.at(-1)!.trail
          ? `Exits in ${ladder.length} steps from ${fmtPrice(ladder[0]!.fires)}\u00a0${frame.quote.symbol}, the rest on a ${draft.trailPct}% trail`
          : `Exits in ${ladder.length} steps from ${fmtPrice(ladder[0]!.fires)} to ${fmtPrice(ladder.at(-1)!.fires)}\u00a0${frame.quote.symbol}`
        : describe(draftRule, frame);
    return { lines, now, words, glyph: glyphOf(draftRule, frame) };
  })();

  const needsAllow = !live.executorApproved;
  // the save's own network fee, for the read-back (before the permission exists it would revert: shown at signing)
  const editExpiry = editing ? (isTestWallet(connector) ? nowS() + TRY_RULE_TTL_S : Number(editing.expiresAt ?? 0)) : 0;
  const saveFee = useNetworkFee(
    step === 4 && input && !needsAllow
      ? editing
        ? { address: chain.executor, abi: executorAbi as Abi, functionName: "updateRule", args: [BigInt(editing.ruleId), { ...input, expiresAt: editExpiry }], chainId: chain.id }
        : { address: chain.executor, abi: executorAbi as Abi, functionName: "createRules", args: [[input], emptyPermits], value, chainId: chain.id }
      : null,
    address,
  );

  async function sign() {
    if (!input || !address) return;
    try {
      if (chainId !== chain.id) {
        setPhase({ at: "switching" });
        await switchChain(wagmiConfig, { chainId: chain.id });
      }
      // the one-time approvals this save needs (the position permission; a next step's token to Permit2): one prompt
      // for a wallet that batches, else one each
      const thenApprove = thenOn && tt && (await needsPermit2Approval(chain.id, address, tt.sell.address, spend, chain.executor));
      const approvals: Approval[] = [
        ...(needsAllow ? [{ address: chain.positionManager, abi: positionManagerAbi as Abi, functionName: "setApprovalForAll", args: [chain.executor, true] }] : []),
        ...(thenApprove && tt ? [{ address: tt.sell.address, abi: erc20Abi as Abi, functionName: "approve", args: [PERMIT2, maxUint256] }] : []),
      ];
      if (approvals.length) {
        setPhase({ at: needsAllow ? "allowing" : "approving" });
        const hashes = await sendApprovals(chain.id, approvals);
        if (needsAllow && hashes[0]) setPhase({ at: "allowing", hash: hashes[0] });
      }
      if (editing) {
        // the same rule, a new version: a request in flight for the old one skips as "rule changed"; its expiry stays
        // (a test wallet's moves to a week from now, as every visit does)
        const call = { address: chain.executor, abi: executorAbi, functionName: "updateRule", args: [BigInt(editing.ruleId), { ...encode(draft, live, frame, trigger, editExpiry, v.price), nextIndex: 0 }], chainId: chain.id } as const;
        setPhase({ at: "saving" });
        const sim = await simulateContract(wagmiConfig, { ...call, account: address });
        const hash = await writeContract(wagmiConfig, { ...sim.request, gas: await executorGas(call) });
        setPhase({ at: "saving", hash });
        const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: chain.id });
        if (receipt.status !== "success") throw new Error("reverted");
        setPhase({ at: "saved", hash, ruleId: BigInt(editing.ruleId) });
        qc.invalidateQueries({ queryKey: ["position-index"] });
        qc.invalidateQueries({ queryKey: ["account"] });
        return;
      }
      // a test wallet's rules expire in 7 days (renewed on each visit), like every other way of saving one; an exit
      // with a next step ends with that step's token allowance (90 days), so it never starts an order that can't fill
      if (replaceBroken) return;
      const ttl = isTestWallet(connector) ? nowS() + TRY_RULE_TTL_S : thenOn ? thenUntil() : draft.endsDays ? nowS() + draft.endsDays * 86_400 : 0;
      if (alsoExitError) return;
      const inputs: RuleInputArg[] = ladderOn ? encodeLadder(draft, live, frame, ttl, v.price) : [{ ...encode(draft, live, frame, trigger, ttl, v.price), nextIndex: thenOn ? 2 : 0 }];
      if (alsoExitOn) inputs.push({ ...encode(alsoExitDraft, live, frame, null, ttl, v.price), nextIndex: 0 });
      let permits = emptyPermits;
      if (thenOn && tt) {
        setPhase({ at: "signing" });
        const { batch, batchSig } = await signPermit2Batch(chain.id, address, chain.executor, [{ token: tt.sell.address, amount: spend }], nowS() + THEN_PERMIT_S);
        permits = { ...emptyPermits, batch, batchSig };
        inputs.push(encodeThen(draft, live, frame, spend, ttl));
      }
      setPhase({ at: "saving" });
      const sim = await simulateContract(wagmiConfig, {
        address: chain.executor,
        abi: executorAbi,
        functionName: "createRules",
        args: [inputs, permits],
        value,
        account: address,
        chainId: chain.id,
      });
      // headroom so the position's subscription (a caught call) isn't starved by the estimate
      const gas = await executorGas({ address: chain.executor, abi: executorAbi, functionName: "createRules", args: [inputs, permits], value, chainId: chain.id });
      const hash = await writeContract(wagmiConfig, { ...sim.request, gas });
      setPhase({ at: "saving", hash });
      const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: chain.id });
      if (receipt.status !== "success") throw new Error("reverted");
      let ruleId: bigint | null = null;
      for (const log of receipt.logs) {
        try {
          const ev = decodeEventLog({ abi: executorAbi, data: log.data, topics: log.topics });
          // the first one saved is this rule; a next step comes after it
          if (ev.eventName === "RuleSaved" && ruleId == null) ruleId = (ev.args as { ruleId: bigint }).ruleId;
        } catch {}
      }
      // Add a next step: the old exit goes once the new one (with its step) has landed, never before, so the position
      // is never without its exit
      let note: string | undefined;
      if (replaces) {
        const del = { address: chain.executor, abi: executorAbi, functionName: "deleteRules", args: [[BigInt(replaces.ruleId)]], chainId: chain.id } as const;
        try {
          setPhase({ at: "saving", hash });
          const h2 = await writeContract(wagmiConfig, { ...del, gas: await executorGas(del) });
          const rc2 = await waitForTransactionReceipt(wagmiConfig, { hash: h2, chainId: chain.id });
          if (rc2.status !== "success") throw new Error("the delete reverted on-chain");
          note = "The old exit is deleted: this one, with its next step, replaces it.";
        } catch (e2) {
          note = `The old exit is still there (${explain(e2)}). Delete it from its menu; until then either exit can close the position.`;
        }
      }
      setPhase({ at: "saved", hash, ruleId, note });
      onSaved?.();
      qc.invalidateQueries({ queryKey: ["position-index"] });
      qc.invalidateQueries({ queryKey: ["position-live"] });
      qc.invalidateQueries({ queryKey: ["budgets"] });
    } catch (e) {
      setPhase({ at: "error", text: explain(e) });
    }
  }

  const [discarding, setDiscarding] = useState(false);
  const close = () => {
    // the next open starts fresh
    setStep(1);
    setPhase({ at: "idle" });
    setDraft(defaultDraft("keep", v.price));
    setDiscarding(false);
    onOpenChange(false);
  };

  const busy = phase.at === "switching" || phase.at === "allowing" || phase.at === "approving" || phase.at === "signing" || phase.at === "saving";
  const saved = phase.at === "saved";

  // a price trigger's pool picker: an exit or a trailing exit can watch any pool we index, on either chain
  const watchField = (
                <Field>
      <FieldLabel>Watch the price on</FieldLabel>
      <Select value={draft.watch || "this"} onValueChange={(x) => set("watch", x === "this" ? "" : x)} disabled={!!editing}>
        <SelectTrigger className="w-full" aria-label="Watch the price on">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectItem value="this">This position&apos;s pool</SelectItem>
          </SelectGroup>
          {chainList.map((c) => (
            <SelectGroup key={c.id}>
              <SelectLabel>{c.name}</SelectLabel>
              {others
                .filter((o) => o.chain.id === c.id)
                .map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    <NetworkLogo chain={o.chain} size={12} /> {o.pool.label}
                  </SelectItem>
                ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
      <FieldDescription className="num">
        {watched
          ? watchedPrice
            ? `A price trigger: ${frame.base.symbol} is ${fmtPrice(watchedPrice)} ${frame.quote.symbol} on ${watched.chain.name}'s ${watched.pool.label} pool now${watched.chain.id !== chain.id ? `; it acts here, on ${chain.name}` : ""}.`
            : "Reading that pool's price…"
          : `${frame.base.symbol} is ${fmtPrice(v.price ?? 0)} ${frame.quote.symbol} here now.`}
      </FieldDescription>
    </Field>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (busy) return;
        // a draft past step 1 asks first, in the dialog itself (never the browser's confirm)
        if (!o && step > 1 && !saved) return setDiscarding(true);
        if (!o) close();
        else onOpenChange(o);
      }}
    >
      <DialogContent
        className="max-h-[92vh] sm:top-[8vh] sm:max-h-[84vh] sm:translate-y-0 sm:max-w-[600px]"
        // start on the chosen rule type, where the choice is made, not on the stepper
        onOpenAutoFocus={(e) => {
          const chosen = (e.target as HTMLElement).querySelector<HTMLElement>('[role="radio"][aria-checked="true"]');
          if (!chosen) return;
          e.preventDefault();
          chosen.focus({ preventScroll: true });
        }}
      >
        <DialogHeader>
          <DialogTitle>{editing ? "Edit rule" : replaces ? "Add a next step" : "Add a rule"}</DialogTitle>
          <DialogDescription className="flex items-center gap-1.5">
            <ChainLogo chain={chain} size={12} /> {frame.base.symbol}/{frame.quote.symbol} <span className="font-mono">#{live.tokenId.toString()}</span> · runs on {chain.name}
          </DialogDescription>
        </DialogHeader>

        {/* the steps stay in view while a long step scrolls under them */}
        {!saved && (
          <Stepper value={step} onValueChange={(s) => !busy && s < step && setStep(s)} className="sticky -top-4 z-20 -mx-4 border-b bg-popover px-4 py-2 data-[orientation=horizontal]:w-[calc(100%+2rem)]">
            {STEPS.map((name, i) => (
              <StepperItem key={name} step={i + 1} completed={step > i + 1} disabled={busy || i + 1 > step || ((!!editing || !!replaces) && i === 0)} className="not-last:flex-1">
                <StepperTrigger className="gap-2">
                  <StepperIndicator />
                  {/* phones name only the step you are on */}
                  <StepperTitle className={cn("text-xs", i + 1 === step ? "block" : "hidden sm:block")}>{name}</StepperTitle>
                </StepperTrigger>
                {i < STEPS.length - 1 && <StepperSeparator />}
              </StepperItem>
            ))}
          </Stepper>
        )}

        {/* 1 · type: grouped as on the landing, one line each */}
        {step === 1 && (
          <div className="flex flex-col gap-4" role="radiogroup" aria-label="Rule type">
            {(["Protect", "Earn"] as const).map((g) => (
              <div key={g} className="flex flex-col gap-1">
                <p className="label-micro px-1 pb-1">{g}</p>
                {KINDS.filter((k) => k.group === g).map((k) => {
                  const on = draft.kind === k.kind;
                  return (
                    <button
                      key={k.kind}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setDraft(defaultDraft(k.kind, v.price))}
                      className={`flex items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring ${on ? "bg-signal-soft ring-1 ring-signal/40" : "hover:bg-muted"}`}
                    >
                      <RuleGlyph kind={k.glyph} className={on ? "shrink-0" : "shrink-0 text-ink-2"} />
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{k.name}</span>
                        <span className="text-ink-3"> · {k.line}</span>
                      </span>
                      <span className={`size-3.5 shrink-0 rounded-full border ${on ? "border-[4px] border-signal" : "border-line-strong"}`} aria-hidden />
                    </button>
                  );
                })}
              </div>
            ))}
            {onMove && (
              <div className="flex flex-col gap-1">
                <p className="label-micro px-1 pb-1">Move</p>
                <button type="button" onClick={onMove} className="flex items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm transition-colors outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
                  <RuleGlyph kind="move" className="shrink-0 text-ink-2" />
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">Move it</span>
                    <span className="text-ink-3"> · to another pool or chain</span>
                  </span>
                  <ArrowRightIcon className="size-3.5 shrink-0 text-ink-3" aria-hidden />
                </button>
              </div>
            )}
            {existing.length > 0 && (
              <p className="border-t pt-3 text-xs text-ink-3">
                Already on it:{" "}
                {groupLadders(existing)
                  .map((x) => (Array.isArray(x) ? ladderWords(x, frame) : describe(x, frame)))
                  .join(" · ")}
              </p>
            )}
          </div>
        )}

        {/* 2 · settings */}
        {step === 2 && (
          <FieldGroup>
            {draft.kind === "keep" && (
              <>
                <Field>
                  <FieldLabel>When the price leaves your range</FieldLabel>
                  <ToggleGroup type="single" variant="outline" value={draft.centred ? "centred" : "swapfree"} onValueChange={(x) => x && set("centred", x === "centred")} className="w-full">
                    <ToggleGroupItem value="centred" className="flex-1 text-xs">Centred on the price, with a swap</ToggleGroupItem>
                    <ToggleGroupItem value="swapfree" className="flex-1 text-xs">Beside the price, no swap</ToggleGroupItem>
                  </ToggleGroup>
                  <FieldDescription>
                    {draft.centred ? "Same width, earning again at once. Swaps about half the position, within your slippage." : "Same width, no swap or slippage. It waits in one token until the price is back."}
                  </FieldDescription>
                </Field>
                <Field data-invalid={!!err("bufferPct") || undefined}>
                  <FieldLabel htmlFor="buffer">Buffer past the edge (%)</FieldLabel>
                  <Input id="buffer" inputMode="decimal" value={draft.bufferPct} onChange={(e) => set("bufferPct", e.target.value)} className="num" aria-invalid={!!err("bufferPct") || undefined} />
                  {err("bufferPct") ? <FieldError>{err("bufferPct")}</FieldError> : <FieldDescription>0 acts at the edge; a little room skips brief pokes.</FieldDescription>}
                </Field>
                <label className="flex items-center justify-between gap-3 text-sm">
                  Send fees to my wallet instead of the new position
                  <Switch checked={draft.feesToWallet} onCheckedChange={(c) => set("feesToWallet", c)} />
                </label>
                {!editing && !replaces && (
                  <Field data-invalid={!!alsoExitError || undefined}>
                    <label className="flex items-center justify-between gap-3 text-sm">
                      And close it if {frame.base.symbol} falls to a price
                      <Switch checked={draft.alsoExit} onCheckedChange={(c) => set("alsoExit", c)} />
                    </label>
                    {draft.alsoExit && (
                      <>
                        <Input
                          aria-label={`Close it if ${frame.base.symbol} falls to`}
                          inputMode="decimal"
                          value={draft.alsoExitAt}
                          onChange={(e) => set("alsoExitAt", e.target.value)}
                          className="num"
                        />
                        {alsoExitError ? (
                          <FieldError>{alsoExitError}</FieldError>
                        ) : (
                          <FieldDescription className="num">
                            Closes at {fmtPrice(alsoExitFires!)} ({pct(((alsoExitFires! - v.price!) / v.price!) * 100, true)}), paid in {frame.quote.symbol}. Saved in the same transaction; on one swap it acts before the re-range.
                          </FieldDescription>
                        )}
                      </>
                    )}
                  </Field>
                )}
              </>
            )}
            {draft.kind === "exit" && (
              <>
                <Field>
                  <FieldLabel>Exit when {frame.base.symbol}</FieldLabel>
                  <ToggleGroup type="single" variant="outline" value={draft.exitMode} onValueChange={(x) => x && set("exitMode", x as Draft["exitMode"])} className="w-full">
                    <ToggleGroupItem value="falls" className="flex-1 text-xs">falls to</ToggleGroupItem>
                    <ToggleGroupItem value="rises" className="flex-1 text-xs">rises to</ToggleGroupItem>
                    <ToggleGroupItem value="either" className="flex-1 text-xs">whichever first</ToggleGroupItem>
                  </ToggleGroup>
                </Field>
                {watchField}
                <div className="grid gap-4 sm:grid-cols-2">
                  {draft.exitMode !== "rises" && (
                    <Field data-invalid={!!err("fallsTo") || undefined}>
                      <FieldLabel htmlFor="falls">Falls to ({frame.quote.symbol})</FieldLabel>
                      <Input id="falls" inputMode="decimal" value={draft.fallsTo} onChange={(e) => set("fallsTo", e.target.value)} className="num" aria-invalid={!!err("fallsTo") || undefined} />
                      {err("fallsTo") ? <FieldError>{err("fallsTo")}</FieldError> : <FieldDescription className="num" title="The nearest level the pool can trigger on">{refPrice && parsePrice(draft.fallsTo) > 0 ? `${pct(((parsePrice(draft.fallsTo) - refPrice) / refPrice) * 100, true)} from now · fires at ${fmtPrice(priceAt(tf, tickCondition(tf, "falls", parsePrice(draft.fallsTo), ts).tick))}` : ""}</FieldDescription>}
                    </Field>
                  )}
                  {draft.exitMode !== "falls" && (
                    <Field data-invalid={!!err("risesTo") || undefined}>
                      <FieldLabel htmlFor="rises">Rises to ({frame.quote.symbol})</FieldLabel>
                      <Input id="rises" inputMode="decimal" value={draft.risesTo} onChange={(e) => set("risesTo", e.target.value)} className="num" aria-invalid={!!err("risesTo") || undefined} />
                      {err("risesTo") ? <FieldError>{err("risesTo")}</FieldError> : <FieldDescription className="num" title="The nearest level the pool can trigger on">{refPrice && parsePrice(draft.risesTo) > 0 ? `${pct(((parsePrice(draft.risesTo) - refPrice) / refPrice) * 100, true)} from now · fires at ${fmtPrice(priceAt(tf, tickCondition(tf, "rises", parsePrice(draft.risesTo), ts).tick))}` : ""}</FieldDescription>}
                    </Field>
                  )}
                </div>
                <Field>
                  <FieldLabel>Pay out</FieldLabel>
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    value={draft.payout}
                    // an exit with a next step: that step trades this payout, so the token can't change under it
                    disabled={!!editing?.next && editing.next !== "0"}
                    onValueChange={(x) =>
                      x &&
                      setDraft((d) => {
                        const nd = { ...d, payout: x as Draft["payout"] };
                        // a next step trades one token back: none when it pays both, and re-seeded when the token flips
                        if (x === "both") return replaces ? d : { ...nd, then: false };
                        return d.then && x !== d.payout ? { ...nd, ...seedThen(nd) } : nd;
                      })
                    }
                    className="w-full"
                  >
                    <ToggleGroupItem value="both" disabled={!!replaces} className="flex-1 text-xs">Both tokens</ToggleGroupItem>
                    <ToggleGroupItem value="quote" className="flex-1 text-xs">All in {frame.quote.symbol}</ToggleGroupItem>
                    <ToggleGroupItem value="base" className="flex-1 text-xs">All in {frame.base.symbol}</ToggleGroupItem>
                  </ToggleGroup>
                  <FieldDescription>Fees come with it. If the swap can&apos;t be done, you get both tokens.</FieldDescription>
                </Field>
                {!editing && !replaces && draft.exitMode !== "either" && (
                  <div className="flex flex-col gap-3 rounded-lg border p-3">
                    <label className="flex items-center justify-between gap-3">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-sm font-medium">Take it out in steps</span>
                        <span className="text-xs text-ink-3">a ladder: an equal part at each level</span>
                      </span>
                      <Switch aria-label="Take it out in steps" checked={draft.steps > 1} onCheckedChange={(on) => setDraft((d) => ({ ...d, steps: on ? 3 : 1, then: on ? false : d.then }))} />
                    </label>
                    {draft.steps > 1 && (
                      <>
                        <div className="grid gap-4 sm:grid-cols-2">
                          <Field>
                            <FieldLabel>Steps</FieldLabel>
                            <ToggleGroup type="single" variant="outline" size="sm" value={String(draft.steps)} onValueChange={(x) => x && set("steps", Number(x))} className="w-full">
                              {[2, 3, 4].map((n) => (
                                <ToggleGroupItem key={n} value={String(n)} className="flex-1 text-xs">
                                  {n}
                                </ToggleGroupItem>
                              ))}
                            </ToggleGroup>
                          </Field>
                          <Field data-invalid={!!err("stepGapPct") || undefined}>
                            <FieldLabel htmlFor="step-gap">Each step further (%)</FieldLabel>
                            <Input id="step-gap" inputMode="decimal" value={draft.stepGapPct} onChange={(e) => set("stepGapPct", e.target.value)} className="num" aria-invalid={!!err("stepGapPct") || undefined} />
                            {err("stepGapPct") && <FieldError>{err("stepGapPct")}</FieldError>}
                          </Field>
                        </div>
                        {/* taking profit in steps: the last one can trail instead, a trailing stop on what's left */}
                        {draft.exitMode === "rises" && (
                          <div className="flex flex-col gap-2">
                            <label className="flex items-center justify-between gap-3">
                              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                <span className="text-sm">The last step trails</span>
                                <span className="text-xs text-ink-3">the rest exits on a turn from its best</span>
                              </span>
                              <Switch aria-label="The last step trails" checked={draft.trailRest} onCheckedChange={(on) => set("trailRest", on)} />
                            </label>
                            {draft.trailRest && (
                              <>
                                <div className="grid gap-4 sm:grid-cols-2">
                                  <Field data-invalid={!!err("trailPct") || undefined}>
                                    <FieldLabel htmlFor="rest-trail">Trail (%)</FieldLabel>
                                    <Input id="rest-trail" inputMode="decimal" value={draft.trailPct} onChange={(e) => set("trailPct", e.target.value)} className="num" aria-invalid={!!err("trailPct") || undefined} />
                                    {err("trailPct") && <FieldError>{err("trailPct")}</FieldError>}
                                  </Field>
                                </div>
                                {refPrice != null && Number(draft.trailPct) > 0 && !err("trailPct") && (
                                  <p className="text-xs text-ink-3 num">
                                    Until step 1, all of it exits at {fmtPrice(refPrice * (1 - Number(draft.trailPct) / 100))} (−{draft.trailPct}%), and that level rises with {frame.base.symbol}&apos;s best.
                                  </p>
                                )}
                              </>
                            )}
                          </div>
                        )}
                        {ladder.length > 1 && (
                          <ol className="flex flex-col gap-1 text-xs num">
                            {ladder.map((st, i) => (
                              <li key={i} className="flex items-center justify-between gap-3">
                                <span className="text-ink-2">
                                  {i + 1} · {i === ladder.length - 1 ? "the rest" : i === 0 ? `${+(st.shareBps / 100).toFixed(1)}%` : `${+(st.shareBps / 100).toFixed(1)}% of what's left`}
                                </span>
                                {st.trail ? (
                                  <span className="text-ink-2">on a {draft.trailPct}% turn from its best</span>
                                ) : (
                                  <span>
                                    {fmtPrice(st.fires)} <span className="text-ink-3">{refPrice ? pct(((st.fires - refPrice) / refPrice) * 100, true) : ""}</span>
                                  </span>
                                )}
                              </li>
                            ))}
                          </ol>
                        )}
                      </>
                    )}
                  </div>
                )}
                {editing && stepShare(editing) && <p className="text-xs text-ink-3">One step of a ladder: it takes {stepShare(editing)} of what&apos;s left when it acts. The position and its other rules stay.</p>}
                {!editing && !(draft.steps > 1 && draft.exitMode !== "either") && (
                <div className="flex flex-col gap-3 rounded-lg border p-3">
                  <label className="flex items-center justify-between gap-3">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-sm font-medium">Then, trade it back</span>
                      {/* the chain, drawn: this exit first, then the order it starts */}
                      <span className="inline-flex items-center gap-1 text-xs text-ink-3 num" aria-hidden>
                        <span className="rounded-sm bg-muted px-1.5 py-0.5">1 Exit</span>→<span className="rounded-sm bg-muted px-1.5 py-0.5">2 {draft.payout === "base" ? `Sell ${frame.base.symbol}` : `Buy ${frame.base.symbol} back`}</span>
                      </span>
                    </span>
                    <Switch
                      aria-label="Then, trade it back"
                      checked={draft.then}
                      // Add a next step is this switch, kept on
                      disabled={!!replaces}
                      onCheckedChange={(on) =>
                        setDraft((d) => {
                          // a next step trades one token: pay out in the quote token unless one is already picked
                          const nd = { ...d, then: on, steps: on ? 1 : d.steps, payout: on && d.payout === "both" ? ("quote" as const) : d.payout };
                          return on ? { ...nd, ...seedThen(nd) } : nd;
                        })
                      }
                    />
                  </label>
                  {/* a duplicate's next step isn't copied (it needs its own Permit2 limit): say so rather than drop it quietly */}
                  {prefill?.next && prefill.next !== "0" && !draft.then && <p className="text-xs text-wait">The original has a next step; this copy doesn&apos;t until you turn this on.</p>}
                  {replaces && <p className="text-xs text-ink-2">A next step can only be linked when its exit is saved: this saves the exit again with it, then deletes the old exit (two signatures).</p>}
                  {draft.then && tt && (
                    <>
                      <ToggleGroup type="single" variant="outline" value={draft.thenWhen} onValueChange={(x) => x && set("thenWhen", x as Draft["thenWhen"])} aria-label="When" className="w-full">
                        <ToggleGroupItem value="falls" className="flex-1 text-xs">falls to</ToggleGroupItem>
                        <ToggleGroupItem value="rises" className="flex-1 text-xs">rises to</ToggleGroupItem>
                      </ToggleGroup>
                      <Field data-invalid={!!err("thenAt") || undefined}>
                        <FieldLabel htmlFor="then-at">
                          When {frame.base.symbol} {draft.thenWhen === "falls" ? "falls" : "rises"} to ({frame.quote.symbol})
                        </FieldLabel>
                        <Input id="then-at" inputMode="decimal" value={draft.thenAt} onChange={(e) => set("thenAt", e.target.value)} className="num" aria-invalid={!!err("thenAt") || undefined} />
                        {err("thenAt") ? (
                          <FieldError>{err("thenAt")}</FieldError>
                        ) : (
                          <FieldDescription className="num">
                            {thenBlocked
                              ? "Nothing to trade back yet: this position holds nothing."
                              : `${thenFires != null && exitLevel(draft) > 0 ? `${pct(((thenFires - exitLevel(draft)) / exitLevel(draft)) * 100, true)} from the exit · ` : ""}≤ ${spendText} ${tt.sell.symbol}, never more than your wallet holds`}
                          </FieldDescription>
                        )}
                      </Field>
                    </>
                  )}
                </div>
                )}
                {editing?.next && editing.next !== "0" && <p className="text-xs text-ink-3">Its next step trades this payout, so the payout stays as saved. To change either, delete the exit and add it again.</p>}
              </>
            )}
            {draft.kind === "trailing" && (
              <>
                {watchField}
                <Field data-invalid={!!err("trailPct") || undefined}>
                  <FieldLabel htmlFor="trail">Exit on a fall from {frame.base.symbol}&apos;s best (%)</FieldLabel>
                  <Input id="trail" inputMode="decimal" value={draft.trailPct} onChange={(e) => set("trailPct", e.target.value)} className="num" aria-invalid={!!err("trailPct") || undefined} />
                  {err("trailPct") ? (
                    <FieldError>{err("trailPct")}</FieldError>
                  ) : (
                    <FieldDescription className="num">
                      Exits at {fmtPrice((refPrice ?? 0) * (1 - Number(draft.trailPct) / 100))} from {fmtPrice(refPrice ?? 0)} now{watched ? ` (${watched.chain.name}'s ${watched.pool.label} pool)` : ""}; the level rises with the price.
                    </FieldDescription>
                  )}
                </Field>
              </>
            )}
            {draft.kind === "fees" && (
              <>
                <Field>
                  <FieldLabel>What to do with the fees</FieldLabel>
                  <ToggleGroup type="single" variant="outline" value={draft.feeMode} onValueChange={(x) => x && set("feeMode", x as Draft["feeMode"])} className="w-full">
                    <ToggleGroupItem value="collect" className="flex-1 text-xs">Collect to my wallet</ToggleGroupItem>
                    <ToggleGroupItem value="compound" className="flex-1 text-xs">Compound into the position</ToggleGroupItem>
                  </ToggleGroup>
                </Field>
                <Field>
                  <FieldLabel>Every</FieldLabel>
                  <ToggleGroup type="single" variant="outline" value={String(draft.intervalS)} onValueChange={(x) => x && set("intervalS", Number(x))} className="w-full">
                    {[
                      [600, "10 min"],
                      [3600, "1 h"],
                      [21600, "6 h"],
                      [86400, "24 h"],
                    ].map(([s, l]) => (
                      <ToggleGroupItem key={s} value={String(s)} className="flex-1 text-xs">
                        {l}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                  <FieldDescription>Each run is paid from your gas budget.</FieldDescription>
                </Field>
                <Field>
                  <FieldLabel htmlFor="min-fees">Minimum worth ({frame.quote.symbol})</FieldLabel>
                  <Input
                    id="min-fees"
                    inputMode="decimal"
                    placeholder={draft.minFeesKeep > 0n ? `${fmt(minFeesQuote(draft.minFeesKeep, frame, v.price) ?? 0, 4)}, as saved` : "Any amount"}
                    value={draft.minFeesQuote}
                    onChange={(e) => set("minFeesQuote", e.target.value)}
                    className="num"
                    aria-invalid={(!!draft.minFeesQuote.trim() && !(parsePrice(draft.minFeesQuote) >= 0)) || undefined}
                  />
                  <FieldDescription>
                    {draft.minFeesQuote.trim() && parsePrice(draft.minFeesQuote) > 0
                      ? `${draft.feeMode === "compound" ? "Compounds" : "Collects"} only from ${fmt(parsePrice(draft.minFeesQuote), 4)} ${frame.quote.symbol}; a check below it is a skip, paid like a run.`
                      : "Empty acts on any amount."}
                  </FieldDescription>
                </Field>
              </>
            )}
            <button type="button" onClick={() => setAdvanced((a) => !a)} className="flex w-fit items-center gap-1 text-sm text-ink-2 hover:text-foreground" aria-expanded={advanced}>
              <ChevronDownIcon className={`size-4 transition-transform ${advanced ? "rotate-180" : ""}`} /> Limits and safety
            </button>
            {advanced && (
              <div className="grid gap-4 sm:grid-cols-3">
                {/* only a rule that acts more than once has a daily cap; an exit acts once */}
                {(draft.kind === "keep" || draft.kind === "fees") && (
                  <Field>
                    <FieldLabel htmlFor="cap">Actions a day</FieldLabel>
                    <Input id="cap" inputMode="numeric" value={draft.maxPerDay} onChange={(e) => set("maxPerDay", Math.max(1, Math.min(100, Number(e.target.value) || 1)))} className="num" />
                  </Field>
                )}
                <Field data-invalid={!!err("slippagePct") || undefined}>
                  <FieldLabel htmlFor="slip">Slippage (%)</FieldLabel>
                  <Input id="slip" inputMode="decimal" value={draft.slippagePct} onChange={(e) => set("slippagePct", e.target.value)} className="num" aria-invalid={!!err("slippagePct") || undefined} />
                  {err("slippagePct") && <FieldError>{err("slippagePct")}</FieldError>}
                </Field>
                <Field data-invalid={!!err("maxDriftPct") || undefined}>
                  <FieldLabel htmlFor="drift">Max price drift (%)</FieldLabel>
                  <Input id="drift" inputMode="decimal" value={draft.maxDriftPct} onChange={(e) => set("maxDriftPct", e.target.value)} className="num" aria-invalid={!!err("maxDriftPct") || undefined} />
                  {err("maxDriftPct") ? <FieldError>{err("maxDriftPct")}</FieldError> : <FieldDescription>Skips if the price moved more since the trigger.</FieldDescription>}
                </Field>
                {draft.kind !== "fees" && (
                  <Field data-invalid={!!err("waitS") || undefined}>
                    <FieldLabel htmlFor="wait">Wait before acting (s)</FieldLabel>
                    <Input id="wait" inputMode="numeric" value={draft.waitS} onChange={(e) => set("waitS", Math.max(0, Math.round(Number(e.target.value.replace(/,/g, "")) || 0)))} className="num" aria-invalid={!!err("waitS") || undefined} />
                    {err("waitS") ? <FieldError>{err("waitS")}</FieldError> : <FieldDescription>The price must hold past the trigger this long.</FieldDescription>}
                  </Field>
                )}
                {/* when it stops: a test wallet's rules renew weekly, a next step ends with its allowance, an edit keeps its own */}
                {!editing && !thenOn && !isTestWallet(connector) && (
                  <Field>
                    <FieldLabel>Ends</FieldLabel>
                    <ToggleGroup type="single" variant="outline" size="sm" value={String(draft.endsDays)} onValueChange={(x) => x && set("endsDays", Number(x))} className="w-full">
                      {[...new Set([0, 7, 30, 90, draft.endsDays])].sort((a, b) => a - b).map((d) => (
                        <ToggleGroupItem key={d} value={String(d)} className="flex-1 text-xs">
                          {d ? `${d} days` : "Never"}
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  </Field>
                )}
                <Field data-invalid={!!err("maxGasGwei") || undefined}>
                  <FieldLabel htmlFor="gas">Gas ceiling (gwei)</FieldLabel>
                  <Input id="gas" inputMode="decimal" placeholder="No ceiling" value={draft.maxGasGwei} onChange={(e) => set("maxGasGwei", e.target.value)} className="num" aria-invalid={!!err("maxGasGwei") || undefined} />
                  {err("maxGasGwei") ? <FieldError>{err("maxGasGwei")}</FieldError> : <FieldDescription>Skips while {chain.name}&apos;s gas is above it.</FieldDescription>}
                </Field>
                {agreeOffered && (
                  <div className="grid gap-4 sm:col-span-3 sm:grid-cols-[2fr_1fr]">
                    <Field>
                      <FieldLabel>Confirm on a second pool</FieldLabel>
                      <Select
                        value={draft.agreeWith || "off"}
                        onValueChange={(x) => {
                          const p = agreeOptions.find((o) => o.id === x);
                          setDraft((d) => ({ ...d, agreeWith: p ? p.id : "", agreeKey: p ? p.key : null }));
                        }}
                      >
                        <SelectTrigger className="w-full" aria-label="Confirm on a second pool">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="off">Off · this pool alone</SelectItem>
                          {agreeOptions.map((p, i) => (
                            <SelectItem key={p.id} value={p.id}>
                              <NetworkLogo chain={chain} size={12} /> {p.label}
                              {gapOf(i) != null && <span className="num text-ink-3">{` · ${fmtGap(gapOf(i)!)} apart now`}</span>}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FieldDescription>{agreePool ? `Acts only if the ${agreePool.label} pool agrees: one pool pushed alone (a thin pool, a flash move) can't set it off.` : "One pool pushed alone can set off a rule; a second pool guards against it."}</FieldDescription>
                    </Field>
                    {agreePool && (
                      <Field data-invalid={!!err("agreePct") || undefined}>
                        <FieldLabel htmlFor="agree">Within (%)</FieldLabel>
                        <Input id="agree" inputMode="decimal" value={draft.agreePct} onChange={(e) => set("agreePct", e.target.value)} className="num" aria-invalid={!!err("agreePct") || undefined} />
                        {err("agreePct") && !agreeTooFar ? (
                          <FieldError>{err("agreePct")}</FieldError>
                        ) : (
                          <FieldDescription>
                            Of this pool&apos;s price, read when it acts.
                            {agreeNow != null && agreeGapPct != null && (
                              <span className="num">{` ${frame.base.symbol} is ${fmtPrice(agreeNow)} ${frame.quote.symbol} there now, ${fmtGap(agreeGapPct)} from here.`}</span>
                            )}
                          </FieldDescription>
                        )}
                      </Field>
                    )}
                    {agreeTooFar && (
                      <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-down-soft px-3 py-2 text-sm text-down sm:col-span-2">
                        <span className="num min-w-0 flex-1">{err("agreePct")}</span>
                        {agreeFit != null && agreeFit <= 50 && (
                          <Button type="button" size="sm" variant="outline" onClick={() => set("agreePct", String(agreeFit))}>
                            Set to {agreeFit}%
                          </Button>
                        )}
                        <Button type="button" size="sm" variant="outline" onClick={() => setDraft((d) => ({ ...d, agreeWith: "", agreeKey: null }))}>
                          Off
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </FieldGroup>
        )}

        {/* 3 · preview */}
        {step === 3 && preview && (
          <div className="flex flex-col gap-4">
            <div className="rounded-lg border bg-sunken p-4">
              <div className="flex items-center gap-2 text-sm font-medium">
                <RuleGlyph kind={preview.glyph} />
                {preview.words}
              </div>
              <p className="mt-2 text-sm text-ink-2">{preview.now}</p>
              {v.low != null && v.high != null && (prices.data?.length ?? 0) >= 2 ? (
                <div className="-mx-2 mt-3">
                  <PriceChart
                    height={180}
                    points={prices.data!.map((p) => ({ time: Number(p.time), price: displayPrice(frame, p.tick) }))}
                    live={v.price}
                    lines={[
                      { price: v.low, tone: v.inRange ? "up" : "wait", title: "range", dashed: true },
                      { price: v.high, tone: v.inRange ? "up" : "wait", title: "range", dashed: true },
                      ...existing
                        .filter((r) => r.trigger !== TRIGGER.OUT_OF_RANGE)
                        .flatMap((r) => triggerTicks(r).map((t) => ({ price: displayPrice(frame, t), tone: "muted" as const, title: jobName(r, frame) }))),
                      ...preview.lines.map((l) => ({ price: l.price, tone: "signal" as const, title: l.title === "then" ? "Then" : l.title === "trail" ? "Trail" : KINDS.find((k) => k.kind === draft.kind)!.name })),
                    ]}
                  />
                </div>
              ) : (
                v.low != null &&
                v.high != null && (
                  <div className="mt-5 mb-3">
                    <WatchLine
                      low={v.low}
                      high={v.high}
                      price={v.price}
                      inRange={v.inRange}
                      notches={preview.lines.map((l) => ({ price: l.price, kind: l.title === "then" ? ("order" as const) : l.title === "trail" ? ("trailing" as const) : KINDS.find((k) => k.kind === draft.kind)!.glyph }))}
                      size="full"
                    />
                  </div>
                )
              )}
            </div>
            {/* what it costs: the budget it's paid from, per action, the most in a day for a rule that repeats */}
            <div className="flex flex-col gap-0.5 text-sm num">
              <span>
                <span className="text-ink-3">Paid from {isOwner ? "your" : "the owner\u2019s"} gas budget on {chain.name} · </span>
                {current ? <>{fmt(Number(formatEther(current.balance)), 4)} <Unit symbol="ETH" size={13} /></> : "…"}
              </span>
              <span className="text-xs text-ink-3">
                <AmountText size={11} text={[
                  perAction ? `≈\u00a0${fmt(Number(formatEther(perAction)), 3)}\u00a0ETH an action` : null,
                  perAction && (draft.kind === "keep" || draft.kind === "fees") ? `at most ≈\u00a0${fmt(Number(formatEther(perAction * BigInt(draft.maxPerDay))), 3)}\u00a0ETH a day (${draft.maxPerDay} actions)` : null,
                  "a skip is paid too: the callback runs either way",
                ]
                  .filter(Boolean)
                  .join(" · ")} />
              </span>
            </div>
            {short && (
              <label className="flex items-center justify-between gap-3 rounded-md border border-wait/40 bg-wait-soft p-3 text-sm">
                <span>
                  Your budget on {chain.name} is low. Add {fmt(Number(formatEther(topUpWei)), 4)} <Unit symbol="ETH" size={13} /> with this rule{perAction ? ` (≈ 25 actions)` : ""}?
                </span>
                <Switch checked={topUp} onCheckedChange={setTopUp} />
              </label>
            )}
          </div>
        )}

        {/* 4 · read-back and sign */}
        {step === 4 && !saved && preview && owner && (
          <SignStep
            words={preview.words}
            chainName={chain.name}
            chainId={chain.id}
            tokenId={live.tokenId.toString()}
            owner={owner}
            ownerIsDemo={owner.toLowerCase() === testnet.demoWallet.toLowerCase()}
            viewer={!address ? "none" : isOwner ? "owner" : "other"}
            homeHref={address && !isOwner ? `/portfolio/${address}` : undefined}
            value={value}
            needsAllow={needsAllow}
            phase={phase}
            then={thenOn && tt && thenWords ? { words: thenWords, symbol: tt.sell.symbol, spend: spendText, needsApprove } : undefined}
            fee={saveFee.data ?? null}
            active={
              isTestWallet(connector)
                ? "7 days, renewed each time you visit (a test wallet's rules)"
                : thenOn
                  ? replacedUntil > 0 && replacedUntil < nowS() + THEN_PERMIT_S
                    ? `until ${new Date(replacedUntil * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" })}, like the exit it replaces`
                    : "90 days, with its next step's token allowance"
                  : draft.endsDays
                    ? `${draft.endsDays} days`
                    : "until you pause or delete it"
            }
          />
        )}

        {saved && <Saved chainName={chain.name} chainId={chain.id} hash={phase.hash} ruleId={phase.ruleId} executor={chain.executor} tokenId={live.tokenId.toString()} then={thenOn ? (thenWords ?? undefined) : undefined} />}
        {saved && phase.note && <p className="text-sm text-ink-2">{phase.note}</p>}

        {discarding && (
          <div role="alertdialog" aria-label="Discard this rule?" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-wait/40 bg-wait-soft px-4 py-3 text-sm">
            <span className="font-medium">Discard this rule?</span>
            <span className="flex gap-2">
              <Button size="sm" variant="ghost" autoFocus onClick={() => setDiscarding(false)}>
                Keep editing
              </Button>
              <Button size="sm" variant="destructive" onClick={close}>
                Discard
              </Button>
            </span>
          </div>
        )}

        <DialogFooter className="gap-2">
          {saved ? (
            <Button onClick={close}>Done</Button>
          ) : (
            <>
              {step > (editing || replaces ? 2 : 1) && (
                <Button variant="ghost" onClick={() => setStep(step - 1)} disabled={busy}>
                  Back
                </Button>
              )}
              {step < 4 ? (
                <Button onClick={() => setStep(step + 1)} disabled={step >= 2 && (problems.length > 0 || thenBlocked || replaceBroken || !!alsoExitError)}>
                  Continue
                </Button>
              ) : !address ? (
                owner?.toLowerCase() === testnet.demoWallet.toLowerCase() ? (
                  <Button
                    onClick={() => {
                      close();
                      wayIn.open({ action: "add rules to a position of your own" });
                    }}
                  >
                    Try it, or connect
                  </Button>
                ) : (
                  <Button onClick={wayIn.connectOwn}>Connect your wallet to sign</Button>
                )
              ) : !isOwner ? (
                <Button disabled>Only the owner can sign</Button>
              ) : (
                <Button onClick={sign} disabled={busy || !input || replaceBroken || budgetUnknown || !!alsoExitError}>
                  {busy && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
                  {signLabel(phase, chainId !== chain.id, needsAllow, chain.name)}
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** After saving: the rule's mirror state from the index, shown by SavedView; Resend after 60 s. */
function Saved({ chainName, chainId, hash, ruleId, executor, tokenId, then }: { chainName: string; chainId: ChainId; hash: Hex; ruleId: bigint | null; executor: `0x${string}`; tokenId: string; then?: string }) {
  const now = useNow();
  const [since, setSince] = useState(0);
  if (!since && now) setSince(now);
  const q = useQuery({
    queryKey: ["position-index", chainId, tokenId, "saved", hash],
    queryFn: () => indexer.position(chainId, tokenId),
    refetchInterval: 2_000,
  });
  const r = q.data?.rules.find((x) => x.executor.toLowerCase() === executor.toLowerCase() && ruleId != null && x.ruleId === ruleId.toString());
  const watching = !!r && r.mirroredVersion != null && r.mirroredVersion >= r.version;
  const slow = !watching && ruleId != null && now - since > 60_000;
  const [resent, setResent] = useState<"idle" | "sending" | "sent" | "failed">("idle");
  return (
    <SavedView
      chainName={chainName}
      chainId={chainId}
      hash={hash}
      watching={watching}
      watchedPool={r && watchesElsewhere(r) ? watchedPoolName(r) : undefined}
      then={then}
      elapsedS={Math.round((now - since) / 1000)}
      slow={slow}
      resent={resent}
      onResend={async () => {
        setResent("sending");
        try {
          const h = await writeContract(wagmiConfig, { address: executor, abi: executorAbi, functionName: "reannounce", args: [[ruleId!]], chainId });
          await waitForTransactionReceipt(wagmiConfig, { hash: h, chainId });
          setResent("sent");
        } catch {
          setResent("failed");
        }
      }}
    />
  );
}
