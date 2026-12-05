// Set up a rule from a chat: the draft in the app's own form fields (features/position/add-rule/encode.ts), checked the
// way Add rule checks it, read back in the app's words, and either opened in the app filled in or, for an owner's
// wallet, turned into the unsigned transactions that wallet signs. The server never signs and holds no key.
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { type Abi, type Address, BaseError, ContractFunctionRevertedError, encodeFunctionData, formatEther, getAddress, isAddress, parseEther } from "viem";
import { type Draft, type RuleInputArg, check, defaultDraft, encode, emptyPermits, parsePrice } from "@/features/position/add-rule/encode";
import { type Seed, seedQuery } from "@/features/position/add-rule/seed";
import { type LivePosition, clientFor, positionManagerAbi, readPosition } from "@/lib/chain";
import { withHeadroom } from "@/lib/executor-gas";
import { price as fmtPrice, shortHash } from "@/lib/format";
import { type RuleRow, indexer } from "@/lib/indexer";
import { type PriceFrame, priceAt, tickCondition } from "@/lib/price";
import { type GlyphKind, TRIGGER, describe, glyphOf, refusal, ruleName, stateOf, triggerTicks, watchesElsewhere } from "@/lib/rules";
import { jobName } from "@/lib/words";
import { valued } from "@/lib/valued";
import { MODE_NAME, chainById, chainList } from "@/modes/testnet";
import { NotFound, frameOf, notThere, positionV } from "./data";
import type { RuleData, RuleDraftV, RuleKind, Step } from "./views";

export type RuleAsk = {
  chainId: number;
  tokenId: string;
  kind: RuleKind;
  /** exit: sell if the price falls to / rises to (quote per base, e.g. USDC per WETH); either or both */
  fallsTo?: number;
  risesTo?: number;
  /** exit and trailing: what it pays out in */
  payout?: "both" | "quote" | "base";
  /** keep: how far past an edge (%) before it re-ranges; swap-free keeps the tokens as they are */
  bufferPct?: number;
  swapFree?: boolean;
  /** keep: also save a stop-loss at this price, in the same transaction */
  stopAt?: number;
  /** trailing: exit if the price turns this % from its best */
  trailPct?: number;
  /** fees: collect to the wallet or compound into the position, how often, and the least they must be worth */
  feeMode?: "collect" | "compound";
  everyHours?: number;
  minFees?: number;
  /** the wallet that will sign: with it, the answer carries the unsigned steps */
  owner?: string;
};

// the app's names (lib/rules ruleName), for a draft that can't be encoded yet
const KIND_NAME: Record<RuleKind, string> = { keep: "Follow the price", exit: "Close at a price", trailing: "Trailing close", fees: "Collect fees" };
const GLYPH: Record<RuleKind, GlyphKind> = { keep: "keep", exit: "exit-falls", trailing: "trailing", fees: "fees" };
/** A price as the link and the form carry it: plain digits, no separators (the form reads either). */
const plain = (x: number) => String(Number(x.toPrecision(8)));

/** The rule an encoded input will be, as a row describe() can read (the fields it uses). */
function asRow(input: ReturnType<typeof encode>, chainId: number, lower: number, upper: number, poolId: string): RuleRow {
  return {
    ...({} as RuleRow),
    id: "draft",
    chainId,
    executor: chainById(chainId)!.executor,
    ruleId: "0",
    status: 1,
    version: 1,
    trigger: input.trigger,
    action: input.action,
    payout: input.payout,
    options: input.options,
    interval: input.interval,
    below: input.below,
    above: input.above,
    trail: input.trail,
    buffer: input.buffer,
    lower,
    upper,
    tokenId: input.tokenId.toString(),
    triggerChainId: null,
    triggerPool: null,
    actionPool: poolId,
    tokenIn: null,
    destChainId: null,
    targetPool: null,
    targetBps: null,
    driftBps: null,
  };
}

function revertText(e: unknown): string {
  if (e instanceof BaseError) {
    const rev = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    if (rev?.data?.errorName === "NotPositionOwner") return "Only this position's owner can add rules to it.";
    if (rev?.data?.errorName === "TooMany") return "This position already has the most rules it can hold.";
    if (rev?.data?.errorName === "BadRule") return refusal(rev.data.args?.[0]);
    return e.shortMessage;
  }
  return "The check against the contract failed.";
}

/** What a sound draft saves, for a caller that builds its own transaction (the agent's plan check). */
export type Drafted = { inputs: RuleInputArg[]; live: LivePosition; frame: PriceFrame; price: number | null };

export async function ruleData(ask: RuleAsk, app: string, collect?: (d: Drafted) => void): Promise<RuleData> {
  const chain = chainById(ask.chainId);
  if (!chain) throw new NotFound(`Tsuneni on ${MODE_NAME} runs on ${chainList.map((c) => c.name).join(" and ")}.`);
  const [live, idx] = await Promise.all([readPosition(chain.id, BigInt(ask.tokenId)).catch(() => null), indexer.position(chain.id, ask.tokenId).catch(() => null)]);
  if (!live || live.missing) throw new NotFound(notThere(ask.tokenId, chain.id));
  const v = valued(live);
  if (!v.frame) throw new NotFound(`#${ask.tokenId} is in a pool Tsuneni doesn't price (its tokens aren't in the ${MODE_NAME} list).`);
  const frame = v.frame;
  const rules = idx?.rules ?? [];
  const position = positionV(live, rules, app, new Map());

  // the form, filled the way the app fills it, then the asked-for settings
  const d: Draft = defaultDraft(ask.kind, v.price);
  const seed: Seed = { kind: ask.kind };
  if (ask.kind === "keep") {
    if (ask.bufferPct != null) seed.bufferPct = String(ask.bufferPct);
    if (ask.swapFree) seed.centred = false;
    if (ask.stopAt != null) Object.assign(seed, { alsoExit: true, alsoExitAt: plain(ask.stopAt) });
  }
  if (ask.kind === "exit") {
    if (ask.fallsTo != null) seed.fallsTo = plain(ask.fallsTo);
    if (ask.risesTo != null) seed.risesTo = plain(ask.risesTo);
    seed.exitMode = ask.fallsTo != null && ask.risesTo != null ? "either" : ask.risesTo != null ? "rises" : "falls";
    if (ask.fallsTo == null && ask.risesTo == null) seed.fallsTo = d.fallsTo.replace(/,/g, "");
  }
  if ((ask.kind === "exit" || ask.kind === "trailing") && ask.payout) seed.payout = ask.payout;
  if (ask.kind === "trailing" && ask.trailPct != null) seed.trailPct = String(ask.trailPct);
  if (ask.kind === "fees") {
    if (ask.feeMode) seed.feeMode = ask.feeMode;
    if (ask.everyHours != null) seed.intervalS = Math.round(ask.everyHours * 3600);
    if (ask.minFees != null) seed.minFeesQuote = String(ask.minFees);
  }
  const draft: Draft = { ...d, ...seed };

  // the app's checks: the typed values, then the levels as the pool will see them (snapped to its spacing). Each problem
  // keeps the field it's about (the card shows it under that field, as Add rule does)
  const FIELD: Partial<Record<keyof Draft, string>> = { alsoExitAt: "stopAt", intervalS: "every", minFeesQuote: "minFees" };
  const problems: { field: string; text: string }[] = check(draft, v.price).map((p) => ({ field: FIELD[p.field] ?? p.field, text: p.text }));
  const spacing = live.poolKey.tickSpacing;
  const exitMode = draft.exitMode;
  const priced = draft.kind !== "exit" || ((exitMode === "rises" || parsePrice(draft.fallsTo) > 0) && (exitMode === "falls" || parsePrice(draft.risesTo) > 0));
  // encoded even when a check fails, so the read-back still says what was asked; it's only saved when sound
  const input = priced ? encode(draft, live, frame, null, 0, v.price) : null;
  const sideOf = (dir: "BELOW" | "ABOVE") => (dir === "BELOW" ? (frame.inverted ? "risesTo" : "fallsTo") : frame.inverted ? "fallsTo" : "risesTo");
  if (input && draft.kind === "exit" && !problems.length) {
    if (input.trigger === TRIGGER.EITHER && input.below >= input.above) problems.push({ field: "risesTo", text: "Too close together for this pool: they land on the same level" });
    if ((input.trigger === TRIGGER.BELOW || input.trigger === TRIGGER.EITHER) && live.tick <= input.below) problems.push({ field: sideOf("BELOW"), text: "Too close to the price: on this pool's levels it would act at once" });
    if ((input.trigger === TRIGGER.ABOVE || input.trigger === TRIGGER.EITHER) && live.tick >= input.above) problems.push({ field: sideOf("ABOVE"), text: "Too close to the price: on this pool's levels it would act at once" });
  }
  // each typed price as the pool will fire on it, and how far from the price now (Add rule's line under each field)
  const levels: RuleDraftV["levels"] = {};
  const level = (dir: "falls" | "rises", typed: string) => {
    const at = parsePrice(typed);
    if (!(at > 0) || v.price == null) return undefined;
    const fires = priceAt(frame, tickCondition(frame, dir, at, spacing).tick);
    return { fires, pct: ((fires - v.price) / v.price) * 100 };
  };
  if (draft.kind === "exit") {
    if (exitMode !== "rises") levels.fallsTo = level("falls", draft.fallsTo);
    if (exitMode !== "falls") levels.risesTo = level("rises", draft.risesTo);
  }
  const alsoExit = draft.kind === "keep" && draft.alsoExit;
  const stopDraft: Draft = { ...draft, kind: "exit", exitMode: "falls", fallsTo: draft.alsoExitAt, payout: "quote", waitS: 0, then: false };
  if (alsoExit) {
    levels.stopAt = level("falls", draft.alsoExitAt);
    if (!(parsePrice(draft.alsoExitAt) > 0)) problems.push({ field: "stopAt", text: "Enter the stop-loss price" });
    else if (v.price != null && levels.stopAt && levels.stopAt.fires >= v.price) problems.push({ field: "stopAt", text: `At or above the price now (${fmtPrice(v.price)}): it would close the position at once` });
  }
  // the same level twice on one position, and a second Follow the price, are what the app warns about too
  const live_rules = rules.filter((r) => r.tokenId === ask.tokenId && ["watching", "mirroring"].includes(stateOf(r)));
  if (draft.kind === "keep" && live_rules.some((r) => r.trigger === TRIGGER.OUT_OF_RANGE)) problems.push({ field: "kind", text: "This position already follows the price" });
  const row = input ? asRow(input, chain.id, live.tickLower, live.tickUpper, live.poolId) : null;
  if (row && !problems.length) {
    const same = live_rules.find((r) => !watchesElsewhere(r) && triggerTicks(r).some((t) => triggerTicks(row).includes(t)));
    if (same) {
      const t = triggerTicks(same).find((x) => triggerTicks(row).includes(x))!;
      problems.push({
        field: draft.kind === "exit" ? sideOf(input!.trigger === TRIGGER.ABOVE ? "ABOVE" : "BELOW") : "kind",
        text: `This position already has ${jobName(same, frame)} (watching) at ${fmtPrice(priceAt(frame, t))} ${frame.quote.symbol}: pick another price, or edit that rule in Tsuneni`,
      });
    }
  }
  const minimum = draft.kind === "fees" && parsePrice(draft.minFeesQuote) > 0 ? `, when they're worth at least ${draft.minFeesQuote} ${frame.quote.symbol}` : "";
  const words = row
    ? describe(row, frame) + minimum + (alsoExit && parsePrice(draft.alsoExitAt) > 0 ? `, and closes if ${frame.base.symbol} falls to ${fmtPrice(levels.stopAt?.fires ?? parsePrice(draft.alsoExitAt))} ${frame.quote.symbol}` : "")
    : `${KIND_NAME[ask.kind]}: enter a price`;
  const glyph: GlyphKind = row ? glyphOf(row, frame) : GLYPH[ask.kind];
  // Follow the price acts past the range's edges plus its buffer: the two prices, low first
  const keepAt: [number, number] | null =
    row && draft.kind === "keep" ? (triggerTicks(row).map((t) => priceAt(frame, t)).sort((a, b) => a - b) as [number, number]) : null;
  const settings = Object.fromEntries(Object.entries(seed).filter(([, x]) => x !== undefined)) as Record<string, string | number | boolean>;
  const base: RuleData = {
    view: "rule",
    frame: frameOf(app),
    position,
    draft: { kind: ask.kind, glyph, settings, name: row ? jobName(row, frame) : ruleName[glyph], words, problems, levels, keepAt },
    openUrl: `${position.url}?${seedQuery(seed)}`,
    owner: null,
    steps: null,
    topUpEth: null,
    blocked: null,
  };
  if (collect && input && !problems.length) {
    const inputs = [{ ...input, nextIndex: 0 }];
    if (alsoExit) inputs.push({ ...encode(stopDraft, live, frame, null, 0, v.price), nextIndex: 0 });
    collect({ inputs, live, frame, price: v.price });
  }
  if (!ask.owner) return base;

  // the owner's steps: allow Tsuneni on the position (once), then save the rule with its budget, both from the owner
  if (!isAddress(ask.owner)) return { ...base, blocked: "That isn't a wallet address." };
  const owner = getAddress(ask.owner) as Address;
  const out = { ...base, owner };
  if (/^0x0{40}$/i.test(chain.executor)) return { ...out, blocked: `Tsuneni isn't deployed on ${chain.name} yet.` };
  if (!live.owner || live.owner.toLowerCase() !== owner.toLowerCase()) return { ...out, blocked: `${shortHash(owner)} doesn't own #${ask.tokenId}: only its owner (${live.owner ? shortHash(live.owner) : "nobody"}) can add rules.` };
  if (problems.length || !input) return { ...out, blocked: "Fix the settings first." };
  const c = clientFor(chain.id);
  if (!live.executorApproved) {
    const data = encodeFunctionData({ abi: positionManagerAbi, functionName: "setApprovalForAll", args: [chain.executor, true] });
    const est = await c.estimateGas({ account: owner, to: chain.positionManager, data }).catch(() => 60_000n);
    const steps: Step[] = [
      {
        title: "Allow Tsuneni on your positions",
        why: `Once per wallet on ${chain.name}: lets the Executor act on your positions. They stay in your wallet, and you can revoke it in Settings.`,
        tx: { chainId: chain.id, from: owner, to: chain.positionManager, data, value: "0", gas: ((est * 12n) / 10n).toString() },
      },
    ];
    return { ...out, steps, blocked: null };
  }
  // the budget: top up when it covers fewer than three actions (the median charge here), as Add rule does
  const [budget, owed, account] = await Promise.all([
    c.readContract({ address: chain.executor, abi: executorAbi, functionName: "budget", args: [owner] }).catch(() => 0n) as Promise<bigint>,
    c.readContract({ address: chain.executor, abi: executorAbi, functionName: "owed", args: [owner] }).catch(() => 0n) as Promise<bigint>,
    indexer.account(owner).catch(() => null),
  ]);
  const charges = (account?.actions ?? []).filter((a) => a.chainId === chain.id && a.charged && a.charged !== "0").map((a) => BigInt(a.charged!)).sort((a, b) => (a < b ? -1 : 1));
  const perAction = charges.length ? charges[Math.floor(charges.length / 2)]! : null;
  const short = perAction ? budget < perAction * 3n : budget === 0n;
  const value = short ? (perAction ? perAction * 25n : parseEther("0.0005")) + owed : 0n;
  const inputs = [{ ...input, nextIndex: 0 }];
  if (alsoExit) inputs.push({ ...encode(stopDraft, live, frame, null, 0, v.price), nextIndex: 0 });
  const call = { address: chain.executor, abi: executorAbi as Abi, functionName: "createRules", args: [inputs, emptyPermits] as const, value, account: owner };
  try {
    await c.simulateContract(call);
  } catch (e) {
    return { ...out, blocked: revertText(e) };
  }
  const gas = withHeadroom(await c.estimateContractGas(call));
  const data = encodeFunctionData({ abi: executorAbi as Abi, functionName: "createRules", args: [inputs, emptyPermits] });
  return {
    ...out,
    topUpEth: value > 0n ? formatEther(value) : null,
    steps: [
      {
        title: alsoExit ? "Save the two rules" : "Save the rule",
        why: `${words}.${value > 0n ? ` Adds ${formatEther(value)} ETH to your gas budget on ${chain.name} (you pay each action from it; withdraw what's left any time).` : ""} The gas limit includes headroom for the Executor's own calls: keep it.`,
        tx: { chainId: chain.id, from: owner, to: chain.executor, data, value: value.toString(), gas: gas.toString() },
      },
    ],
  };
}

