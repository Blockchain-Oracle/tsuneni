"use client";
// Protect everything: one price watched for your positions. Each chosen position on either chain gets an Exit whose
// trigger is the same pool's price (a price trigger, on either chain), so a swap there that crosses the level closes
// each of them on its own chain. One transaction per chain (createRules with every position's exit, the budget
// top-up riding along), after the one-time position permission where it's missing. At most four: the Watcher sends
// four callbacks per reaction (exits first), so four is what one crossing swap is sure to close. A position that
// already has a stop-loss watching is left as it is; a take-profit doesn't count as protection.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { CheckIcon, Loader2Icon, ShieldIcon } from "lucide-react";
import { useRef, useState } from "react";
import Link from "next/link";
import { type Abi, type Address, type Hex, createPublicClient, formatEther, http, parseEther, parseEventLogs } from "viem";
import { reactiveTestnet } from "viem/chains";
import { reactiveMainnet } from "@tsuneni/shared";
import { watcherAbi } from "@tsuneni/shared/abis/watcher";
import { useAccount } from "wagmi";
import { simulateContract, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { NetworkLogo, TokenPair, Unit } from "@/components/marks/token-pair";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useBudgets, usePoolPrice, useWallet } from "@/features/data/hooks";
import { refreshWhenIndexed } from "@/features/data/when-indexed";
import { type Draft, type RuleInputArg, type TriggerAt, defaultDraft, emptyPermits, encode, parsePrice, seedPrice } from "@/features/position/add-rule/encode";
import { isTestWallet } from "@/features/try/way-in";
import { type Approval, sendApprovals } from "@/lib/batch";
import { type LivePosition, poolLoad, positionManagerAbi, readSlot0 } from "@/lib/chain";
import { amount as fmt, price as fmtPrice, shortHash } from "@/lib/format";
import { type RuleRow, indexer } from "@/lib/indexer";
import { type PriceFrame, directionOf, frameFor, priceAt, tickCondition } from "@/lib/price";
import { ACTION, TRIGGER, stateOf } from "@/lib/rules";
import { executorGas, onChain, wagmiConfig } from "@/lib/wagmi";
import { type ChainConfig, IS_TESTNET, chainById, chainList, explorerTx, poolOn, testnet } from "@/modes/testnet";
import { PUBLIC_FAUCETS, TRY_RULE_TTL_S } from "@/modes/try";

// the same budget rule as an order or a Rebalance: a short budget is topped up with the save (repaying what's owed first)
const SHORT_BUDGET = parseEther("0.0001");
const TOP_UP = parseEther("0.0003");
// what the wallet keeps for its own network fees after the top-up
const GAS_RESERVE = parseEther("0.00005");
const nowS = () => Math.floor(Date.now() / 1000);

type Step = { chain: ChainConfig; state: "todo" | "active" | "done" | "failed"; hash?: Hex; saved?: number; ids?: bigint[]; listed?: number };

const keyOf = (l: LivePosition) => `${l.chain.id}-${l.tokenId}`;
/** The Watcher sends this many callbacks per reaction (MAX_SENDS_PER_REACTION, exits first). */
const PER_SWAP = 4;

/** An exit that already guards a position against a fall: trailing, either way, or a level the price falls to (read in
 *  its trigger pool's frame). A take-profit alone isn't protection. */
function isStopLoss(r: RuleRow, own: PriceFrame | undefined): boolean {
  if (r.action !== ACTION.EXIT) return false;
  if (r.trigger === TRIGGER.TRAILING || r.trigger === TRIGGER.EITHER) return true;
  if (r.trigger !== TRIGGER.BELOW && r.trigger !== TRIGGER.ABOVE) return false;
  const elsewhere = r.triggerPool && r.triggerPool.toLowerCase() !== (r.actionPool ?? "").toLowerCase();
  const tc = elsewhere ? chainById(r.triggerChainId ?? r.chainId) : undefined;
  const tp = tc && r.triggerPool ? poolOn(tc, r.triggerPool) : undefined;
  const frame = elsewhere ? (tc && tp ? frameFor(tc, tp.key.currency0, tp.key.currency1) : undefined) : own;
  return !!frame && directionOf(frame, r.trigger === TRIGGER.BELOW ? "BELOW" : "ABOVE") === "falls";
}

// the Watcher's chain in this mode (Lasna on Testnet, Reactive mainnet on Mainnet)
const reactiveChain = IS_TESTNET ? reactiveTestnet : reactiveMainnet;
const lasna = createPublicClient({ chain: reactiveChain, transport: http(reactiveChain.rpcUrls.default.http[0]) });
/** Whether the Watcher lists a rule on its trigger pool (it watches every swap there). */
async function listed(chainId: number, ruleId: bigint): Promise<boolean> {
  const m = (await lasna.readContract({ address: testnet.reactive.watcher, abi: watcherAbi, functionName: "rule", args: [BigInt(chainId), ruleId] })) as { listed: boolean };
  return m.listed;
}

export function ProtectAllDialog({
  owner,
  positions,
  rules,
  rulesKnown,
  onClose,
}: {
  owner: Address;
  positions: LivePosition[];
  rules: RuleRow[];
  /** the index answered, so the stop-losses already there are known (else no save: it could add a duplicate) */
  rulesKnown: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { connector } = useAccount();
  const testWallet = isTestWallet(connector);

  // the price it watches: any pool we index, on either chain (the deepest, Base's 0.30%, first)
  const pools = chainList.flatMap((c) =>
    [...c.pools, ...c.tryPools].filter((p, i, all) => all.findIndex((q) => q.id === p.id) === i).map((p) => ({ value: `${c.id}:${p.id}`, chain: c, pool: p })),
  );
  const [watch, setWatch] = useState(pools[0]?.value ?? "");
  const watched = pools.find((p) => p.value === watch) ?? pools[0];
  const wFrame = watched ? frameFor(watched.chain, watched.pool.key.currency0, watched.pool.key.currency1) : undefined;
  const slot = usePoolPrice(watched?.chain.id ?? 0, watched?.pool.id);
  const nowPrice = wFrame && slot.data ? priceAt(wFrame, slot.data.tick) : null;
  const [fallsTo, setFallsTo] = useState("");
  const [seededFor, setSeededFor] = useState("");
  if (nowPrice && wFrame && watched && seededFor !== watch) {
    setSeededFor(watch);
    setFallsTo(seedPrice(priceAt(wFrame, tickCondition(wFrame, "falls", nowPrice * 0.9, watched.pool.key.tickSpacing).tick)));
  }
  const [payout, setPayout] = useState<Draft["payout"]>("quote");

  // which positions it covers: every open one we can price, except those whose exit already watches
  const rows = positions.map((l) => {
    const frame = frameFor(l.chain, l.poolKey.currency0, l.poolKey.currency1);
    const guarded = rules.some(
      (r) => r.chainId === l.chain.id && r.tokenId === l.tokenId.toString() && ["watching", "mirroring", "waiting"].includes(stateOf(r)) && isStopLoss(r, frame),
    );
    return { l, frame, guarded };
  });
  const eligible = rows.filter((r) => r.frame && !r.guarded);
  // the first four eligible positions start on (the rest can be swapped in); never more than four on
  const [on, setOn] = useState<Set<string>>(() => new Set(eligible.slice(0, PER_SWAP).map((r) => keyOf(r.l))));
  const chosen = eligible.filter((r) => on.has(keyOf(r.l)));
  const atCap = chosen.length >= PER_SWAP;

  // the level, as the watched pool can trigger on it (snapped to its spacing), and what it means now
  const level = parsePrice(fallsTo);
  const snapped = wFrame && watched && level > 0 ? priceAt(wFrame, tickCondition(wFrame, "falls", level, watched.pool.key.tickSpacing).tick) : null;
  const levelError = !fallsTo.trim()
    ? null
    : !(level > 0)
      ? "Not a price"
      : nowPrice != null && snapped != null && snapped >= nowPrice
        ? `That's at or above ${wFrame?.base.symbol}'s price now (${fmtPrice(nowPrice)}): every position would close at once`
        : null;

  // room on the watched pool: every exit lists on it (the Watcher's per-pool cap)
  const load = useQuery({
    queryKey: ["pool-load", watched?.chain.id, watched?.pool.id],
    queryFn: () => poolLoad(watched!.chain.id, watched!.pool.id),
    enabled: !!watched,
    staleTime: 30_000,
  });
  const room = load.data ? load.data.cap - load.data.rules : null;
  const full = room != null && chosen.length > room;

  // per chain: its budget, the top-up it needs and the wallet's ETH for it
  const budgets = useBudgets(owner);
  const wallets = useWallet(owner);
  const plan = chainList.map((c, i) => {
    const mine = chosen.filter((r) => r.l.chain.id === c.id);
    const current = budgets[i]?.data?.find((b) => b.current);
    const topUp = mine.length && current && current.balance < SHORT_BUDGET * BigInt(Math.max(1, Math.ceil(mine.length / 3))) ? TOP_UP + current.owed : 0n;
    const eth = wallets[i]?.data?.eth;
    const allow = mine.some((r) => !r.l.executorApproved);
    return { chain: c, mine, current, topUp, eth, allow, noGas: !!mine.length && eth != null && eth < topUp + GAS_RESERVE };
  });
  const budgetsKnown = plan.every((p) => !p.mine.length || !!p.current);
  const charges = useQuery({ queryKey: ["account", owner.toLowerCase()], queryFn: () => indexer.account(owner), staleTime: 30_000 });
  const perAction = (chainId: number) => {
    const xs = (charges.data?.actions ?? []).filter((a) => a.chainId === chainId && a.charged && a.charged !== "0").map((a) => BigInt(a.charged!));
    if (!xs.length) return null;
    xs.sort((a, b) => (a < b ? -1 : 1));
    return xs[Math.floor(xs.length / 2)]!;
  };

  const [steps, setSteps] = useState<Step[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const running = steps?.some((s) => s.state === "active") ?? false;
  const finished = !!steps && steps.every((s) => s.state === "done");

  const trigger: TriggerAt = watched && wFrame ? { chainId: watched.chain.id, poolId: watched.pool.id, frame: wFrame, spacing: watched.pool.key.tickSpacing } : null;
  const inputsFor = (mine: typeof chosen): RuleInputArg[] => {
    const ttl = testWallet ? nowS() + TRY_RULE_TTL_S : 0;
    const draft: Draft = { ...defaultDraft("exit", null), exitMode: "falls", fallsTo, payout, waitS: 0 };
    return mine.map(({ l, frame }) => {
      // its own pool: watched as itself (no trigger elsewhere); any other pool: a price trigger
      const own = watched && l.chain.id === watched.chain.id && l.poolId.toLowerCase() === watched.pool.id.toLowerCase();
      return encode(draft, l, frame!, own ? null : trigger, ttl);
    });
  };

  // a fresh price and the pool's room, both read: saving on a failed read could save an exit that fires at once, or one
  // the Watcher can't list
  const ready =
    rulesKnown && !!trigger && nowPrice != null && !!snapped && !levelError && chosen.length > 0 && chosen.length <= PER_SWAP && !!load.data && !full && budgetsKnown && !plan.some((p) => p.noGas);

  const run = async () => {
    if (!ready || !watched || !wFrame || snapped == null) return;
    setError(null);
    // the price again, right before saving: a level it already crossed would close everything at once
    try {
      const fresh = priceAt(wFrame, (await readSlot0(watched.chain.id, watched.pool.id)).tick);
      if (snapped >= fresh) {
        setError(`${wFrame.base.symbol} is ${fmtPrice(fresh)} now, at or below your level: every position would close at once. Nothing was saved.`);
        return;
      }
    } catch {
      setError("Couldn't read the price just now. Nothing was saved; try again in a moment.");
      return;
    }
    const todo = plan.filter((p) => p.mine.length);
    const list: Step[] = steps ?? todo.map((p) => ({ chain: p.chain, state: "todo" }));
    setSteps(list);
    for (const p of todo) {
      if (list.find((s) => s.chain.id === p.chain.id)?.state === "done") continue;
      const mark = (state: Step["state"], extra: Partial<Step> = {}) => setSteps((all) => (all ?? []).map((s) => (s.chain.id === p.chain.id ? { ...s, state, ...extra } : s)));
      mark("active");
      try {
        await onChain(p.chain.id);
        if (p.allow) {
          const approvals: Approval[] = [{ address: p.chain.positionManager, abi: positionManagerAbi as Abi, functionName: "setApprovalForAll", args: [p.chain.executor, true] }];
          await sendApprovals(p.chain.id, approvals);
        }
        const inputs = inputsFor(p.mine);
        const call = { address: p.chain.executor, abi: executorAbi, functionName: "createRules", args: [inputs, emptyPermits], value: p.topUp, chainId: p.chain.id } as const;
        const sim = await simulateContract(wagmiConfig, { ...call, account: owner });
        const hash = await writeContract(wagmiConfig, { ...sim.request, gas: await executorGas(call) });
        mark("active", { hash });
        const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: p.chain.id });
        if (receipt.status !== "success") throw new Error("The transaction reverted on-chain. Nothing was saved on that chain.");
        const ids = parseEventLogs({ abi: executorAbi as Abi, logs: receipt.logs, eventName: "RuleSaved" })
          .filter((l) => l.address.toLowerCase() === p.chain.executor.toLowerCase())
          .map((l) => (l as unknown as { args: { ruleId: bigint } }).args.ruleId);
        mark("done", { hash, saved: inputs.length, ids, listed: 0 });
        void refreshWhenIndexed(qc, p.chain.id, receipt.blockNumber, [["account"], ["budgets", p.chain.id], ["position-index"], ["position-live"], ["pool-load"]]);
        // the Watcher lists each one a few seconds later (it reacts to the save): count them as they land
        void (async () => {
          for (let i = 0; i < 15; i++) {
            await new Promise((r) => setTimeout(r, 2_000));
            const n = (await Promise.all(ids.map((id) => listed(p.chain.id, id).catch(() => false)))).filter(Boolean).length;
            mark("done", { listed: n });
            if (n === ids.length) return;
          }
        })();
      } catch (e) {
        mark("failed");
        const m = e instanceof Error ? e.message : String(e);
        setError(
          /reject|denied|declined/i.test(m)
            ? `You declined in your wallet. Nothing changed on ${p.chain.name}.`
            : `${p.chain.name}: ${m.split("\n")[0]!.slice(0, 200)}`,
        );
        return; // stop here: what's done on the other chain stands, and Try again picks up from this chain
      }
    }
  };

  const savedOn = (steps ?? []).filter((s) => s.state === "done");
  const pays = payout === "both" ? "both tokens" : payout === "quote" ? (wFrame?.quote.symbol ?? "USDC") : (wFrame?.base.symbol ?? "WETH");
  const base = wFrame?.base.symbol ?? "ETH";
  const heldOn = chainList.filter((c) => positions.some((l) => l.chain.id === c.id)).map((c) => c.name);
  const stepsRef = useRef<HTMLOListElement>(null);
  const savedCount = savedOn.reduce((n, s) => n + (s.saved ?? 0), 0);
  const leftOut = eligible.length - chosen.length;
  // the read-back, in one sentence: which positions, where, at what, paid how
  const ids = (c: ChainConfig) => chosen.filter((r) => r.l.chain.id === c.id).map((r) => `#${r.l.tokenId}`).join(", ");
  const short = (c: ChainConfig) => c.name.replace(" Sepolia", "");
  const sentence =
    watched && snapped
      ? `Closes ${plan
          .filter((p) => p.mine.length)
          .map((p) => `${ids(p.chain)} (${short(p.chain)})`)
          .join(" and ")} if ${base} falls to ${fmtPrice(snapped)} ${wFrame?.quote.symbol} on ${short(watched.chain)}'s ${watched.pool.label} pool · pays ${pays}`
      : null;
  const stepFor = (c: ChainConfig) => steps?.find((x) => x.chain.id === c.id);
  const fundsFix = (c: ChainConfig) =>
    testWallet ? (
      <Link href={`/account/${owner}`} className="underline underline-offset-2" onClick={onClose}>
        Your test funds top it up
      </Link>
    ) : IS_TESTNET ? (
      PUBLIC_FAUCETS.filter((f) => f.label.includes(c.name.split(" ")[0]!)).map((f) => (
        <a key={f.href} href={f.href} target="_blank" rel="noreferrer" className="underline underline-offset-2">
          {f.label} faucet
        </a>
      ))
    ) : (
      <span>Add ETH on {c.name} to your wallet</span>
    );

  return (
    <Dialog open onOpenChange={(o) => !o && !running && onClose()}>
      {/* no field takes focus on open: a phone would raise its keyboard over the read-back */}
      <DialogContent className="top-[4vh] max-h-[92vh] translate-y-0 overflow-y-auto sm:top-[8vh] sm:max-h-[84vh] sm:max-w-[520px]" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldIcon className="size-4 text-signal" aria-hidden /> {finished ? `${savedCount} position${savedCount === 1 ? "" : "s"} protected` : "Protect all"}
          </DialogTitle>
          <DialogDescription>
            {finished
              ? `When a swap on ${watched?.chain.name}'s ${watched?.pool.label} pool takes ${base} to ${snapped ? fmtPrice(snapped) : fallsTo}, the Watcher closes each one on its own chain and pays out ${pays}.`
              : `One price watched for your positions on ${heldOn.join(" and ") || "this wallet"}; each closes on its own chain when a swap there crosses your level.`}
          </DialogDescription>
        </DialogHeader>

        {finished ? (
          <div className="flex flex-col gap-3 rounded-md bg-up-soft p-4 text-sm">
            {savedOn.map((s) => (
              <div key={s.chain.id} className="flex flex-col gap-1">
                <p className="flex flex-wrap items-center gap-x-2">
                  <CheckIcon className="size-4 text-up" aria-hidden />
                  <NetworkLogo chain={s.chain} size={14} />
                  <span className="font-medium">{s.chain.name}</span>
                  <span className="text-xs text-ink-2 num">
                    {s.ids?.length && s.listed === s.ids.length ? `Watching ${s.ids.length} of ${s.ids.length}` : `Watching ${s.listed ?? 0} of ${s.ids?.length || s.saved}…`}
                  </span>
                  <a href={explorerTx(s.chain.id, s.hash!)} target="_blank" rel="noreferrer" className="ml-auto font-mono text-xs text-signal hover:underline">
                    {shortHash(s.hash!)}
                  </a>
                </p>
                <p className="flex flex-wrap gap-x-2 pl-6 text-xs">
                  {chosen
                    .filter((r) => r.l.chain.id === s.chain.id)
                    .map((r) => (
                      <Link key={keyOf(r.l)} href={`/position/${r.l.chain.key}/${r.l.tokenId}`} className="font-mono text-signal hover:underline" onClick={onClose}>
                        #{r.l.tokenId.toString()}
                      </Link>
                    ))}
                </p>
              </div>
            ))}
            {leftOut > 0 && (
              <p className="text-ink-2">
                {leftOut} more {leftOut === 1 ? "position isn't" : "positions aren't"} covered: four per price. Protect {leftOut === 1 ? "it" : "them"} with a second price.
              </p>
            )}
            <p className="text-ink-2">
              They show under{" "}
              <Link href={`/account/${owner}?tab=rules`} className="text-signal hover:underline" onClick={onClose}>
                Rules
              </Link>
              ; if one isn&apos;t watching after a minute, its Resend there lists it again.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <Field>
              <FieldLabel>The price it watches</FieldLabel>
              <Select value={watch} onValueChange={setWatch} disabled={running}>
                <SelectTrigger className="w-full" aria-label="The pool whose price it watches">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {pools.map((p) => (
                      <SelectItem key={p.value} value={p.value}>
                        <NetworkLogo chain={p.chain} size={12} /> {p.chain.name} · {p.pool.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <FieldDescription>
                {nowPrice != null ? `${base} is ${fmtPrice(nowPrice)} ${wFrame?.quote.symbol} there now.` : slot.isError ? "Couldn't read this pool's price. Try another, or again in a moment." : "Reading its price…"}
              </FieldDescription>
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={!!levelError}>
                <FieldLabel htmlFor="protect-level">Close all if {base} falls to</FieldLabel>
                <Input id="protect-level" inputMode="decimal" value={fallsTo} onChange={(e) => setFallsTo(e.target.value)} disabled={running} className="num" />
                {levelError ? (
                  <FieldError>{levelError}</FieldError>
                ) : snapped && nowPrice ? (
                  <FieldDescription className="num">
                    Fires at {fmtPrice(snapped)} ({(((snapped - nowPrice) / nowPrice) * 100).toFixed(1)}%)
                  </FieldDescription>
                ) : null}
              </Field>
              <Field>
                <FieldLabel>Pay out in</FieldLabel>
                <ToggleGroup type="single" variant="outline" size="sm" value={payout} onValueChange={(v) => v && setPayout(v as Draft["payout"])} disabled={running} className="w-full">
                  <ToggleGroupItem value="quote" className="flex-1 text-xs">
                    {wFrame?.quote.symbol ?? "USDC"}
                  </ToggleGroupItem>
                  <ToggleGroupItem value="both" className="flex-1 text-xs">
                    Both
                  </ToggleGroupItem>
                  <ToggleGroupItem value="base" className="flex-1 text-xs">
                    {wFrame?.base.symbol ?? "WETH"}
                  </ToggleGroupItem>
                </ToggleGroup>
              </Field>
            </div>

            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1.5 text-sm font-medium">
                Positions <span className="text-ink-3 num">{chosen.length} of {rows.length}</span>
              </legend>
              {eligible.length > PER_SWAP && <p className="text-xs text-ink-3">Four per price. Protect the rest with a second price.</p>}
              <ul className="flex flex-col divide-y rounded-md border">
                {rows.map(({ l, frame, guarded }) => {
                  const k = keyOf(l);
                  const isOn = on.has(k) && !!frame && !guarded;
                  const cross = !!watched && l.chain.id !== watched.chain.id;
                  const id = `protect-${k}`;
                  return (
                    <li key={k} className="flex items-center gap-3 px-3 py-2 text-sm">
                      {frame && !guarded ? (
                        <input
                          id={id}
                          type="checkbox"
                          checked={isOn}
                          disabled={running || (!isOn && atCap)}
                          onChange={(e) =>
                            setOn((cur) => {
                              const n = new Set(cur);
                              if (e.target.checked) n.add(k);
                              else n.delete(k);
                              return n;
                            })
                          }
                          className="size-4 shrink-0 rounded-[3px] accent-[var(--color-signal)]"
                        />
                      ) : (
                        <span className="size-4 shrink-0" />
                      )}
                      <label htmlFor={id} className="flex min-w-0 flex-1 items-center gap-2">
                        <TokenPair base={frame?.base} quote={frame?.quote} chain={l.chain} size={18} symbols={l.symbols} />
                        <span className="font-mono text-xs">#{l.tokenId.toString()}</span>
                        <span className="truncate text-xs text-ink-3">{l.chain.name}</span>
                        {cross && frame && !guarded && <span className="shrink-0 rounded-[3px] border px-1 text-[10px] text-ink-3">cross-chain</span>}
                      </label>
                      {guarded ? (
                        <Link href={`/position/${l.chain.key}/${l.tokenId}`} className="shrink-0 text-xs text-signal hover:underline" onClick={onClose}>
                          Has a stop-loss
                        </Link>
                      ) : !frame ? (
                        <span className="shrink-0 text-xs text-ink-3">Only WETH/USDC pools are priced</span>
                      ) : (
                        isOn && <span className="shrink-0 text-xs text-ink-3">→ {payout === "both" ? "both" : payout === "quote" ? frame.quote.symbol : frame.base.symbol}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </fieldset>

            {!rulesKnown && (
              <Alert>
                <AlertDescription>Can&apos;t check which positions already have a stop-loss (the index isn&apos;t answering). Saving waits, so nothing gets a second one; try again in a moment.</AlertDescription>
              </Alert>
            )}
            {rulesKnown && rows.length > 0 && eligible.length === 0 && <p className="text-sm text-ink-2">Every position here already has a stop-loss watching.</p>}

            {chosen.length > 0 && (
              <div className="flex flex-col gap-3 rounded-lg border p-4">
                <div>
                  <p className="label-micro">{testWallet ? "Your test wallet signs" : "You sign"}</p>
                  {sentence && <p className="mt-1 text-sm font-medium">{sentence}</p>}
                </div>
                <ol ref={stepsRef} className="flex flex-col gap-2 text-sm">
                  {plan
                    .filter((p) => p.mine.length)
                    .flatMap((p) => [
                      ...(p.allow ? [{ p, kind: "allow" as const }] : []),
                      { p, kind: "save" as const },
                    ])
                    .map(({ p, kind }, i) => {
                      const st = stepFor(p.chain);
                      // a chain's approval is done once its save is under way (the save waits for it)
                      const state = !st ? "todo" : kind === "allow" ? (st.state === "active" && !st.hash ? "active" : st.state === "todo" ? "todo" : st.state === "failed" && !st.hash ? "failed" : "done") : st.state === "active" && !st.hash && p.allow ? "todo" : st.state;
                      return (
                        <li key={`${p.chain.id}-${kind}`} className="flex items-start gap-2">
                          <span className="flex size-5 shrink-0 items-center justify-center rounded-[4px] border text-[10px] font-semibold num">
                            {state === "active" ? <Loader2Icon className="size-3 animate-spin text-signal" /> : state === "done" ? <CheckIcon className="size-3 text-up" /> : i + 1}
                          </span>
                          <span className="flex-1">
                            {kind === "allow" ? (
                              <>Allow Tsuneni to act on your positions on {p.chain.name} (one time)</>
                            ) : (
                              <>
                                Save {p.mine.length} stop-loss{p.mine.length === 1 ? "" : "es"} on {p.chain.name}
                                {p.topUp > 0n && <span className="text-ink-2"> · adds {fmt(Number(formatEther(p.topUp)), 4)} <Unit symbol="ETH" size={13} /> to its gas budget</span>}
                                {perAction(p.chain.id) != null && (
                                  <span className="text-ink-2"> · each ≈ {fmt(Number(formatEther(perAction(p.chain.id)!)), 2)} <Unit symbol="ETH" size={13} /> when it fires</span>
                                )}
                              </>
                            )}
                            {state === "active" && <span className="text-ink-2"> · {testWallet ? "signing…" : "confirm in your wallet"}</span>}
                            {state === "failed" && <span className="text-down"> · didn&apos;t go through</span>}
                          </span>
                          {kind === "save" && st?.hash && (
                            <a href={explorerTx(p.chain.id, st.hash)} target="_blank" rel="noreferrer" className="font-mono text-xs text-signal hover:underline">
                              {shortHash(st.hash)}
                            </a>
                          )}
                        </li>
                      );
                    })}
                </ol>
                <p className="text-xs text-ink-3">
                  Each stop-loss takes its fees with it and is charged to its chain&apos;s gas budget only when it fires. {testWallet ? "A test wallet's rules last a week, renewed each visit." : "They last until you delete them."}
                </p>
              </div>
            )}

            {full && (
              <Alert>
                <AlertDescription>
                  That pool can watch {room} more rule{room === 1 ? "" : "s"} (the Watcher&apos;s limit is {load.data?.cap} a pool). Pick fewer positions, or watch another pool.
                </AlertDescription>
              </Alert>
            )}
            {load.isError && (
              <Alert>
                <AlertDescription>Couldn&apos;t check how many rules that pool can still take. Try again in a moment.</AlertDescription>
              </Alert>
            )}
            {plan
              .filter((p) => p.noGas)
              .map((p) => (
                <Alert key={p.chain.id} variant="destructive">
                  <AlertDescription>
                    Not enough ETH on {p.chain.name} for its gas budget ({fmt(Number(formatEther(p.topUp)), 4)} <Unit symbol="ETH" size={13} />) and the network fee. {fundsFix(p.chain)}
                  </AlertDescription>
                </Alert>
              ))}
            {error && (
              <Alert variant="destructive">
                <AlertDescription>
                  {error}
                  {savedOn.length > 0 && ` The stop-losses on ${savedOn.map((s) => s.chain.name).join(" and ")} are saved.`}
                </AlertDescription>
              </Alert>
            )}
          </div>
        )}

        <DialogFooter>
          {finished ? (
            <Button onClick={onClose}>Done</Button>
          ) : (
            <>
              <Button variant="ghost" onClick={onClose} disabled={running}>
                Cancel
              </Button>
              <Button
                onClick={() => {
                  stepsRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
                  void run();
                }}
                disabled={!ready || running}
              >
                {running ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <ShieldIcon data-icon="inline-start" />}
                {error ? "Try again" : leftOut > 0 ? `Protect ${chosen.length} of ${eligible.length}` : `Protect ${chosen.length} position${chosen.length === 1 ? "" : "s"}`}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
