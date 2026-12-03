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
import { useState } from "react";
import { type Abi, type Address, type Hex, createPublicClient, formatEther, http, parseEther, parseEventLogs } from "viem";
import { reactiveTestnet } from "viem/chains";
import { reactiveMainnet } from "@tsuneni/shared";
import { watcherAbi } from "@tsuneni/shared/abis/watcher";
import { useAccount } from "wagmi";
import { simulateContract, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { NetworkLogo, TokenPair } from "@/components/marks/token-pair";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useBudgets, usePoolPrice, useWallet } from "@/features/data/hooks";
import { refreshWhenIndexed } from "@/features/data/when-indexed";
import { type Draft, type RuleInputArg, type TriggerAt, defaultDraft, emptyPermits, encode, parsePrice, seedPrice } from "@/features/position/add-rule/encode";
import { isTestWallet } from "@/features/try/way-in";
import { type Approval, sendApprovals } from "@/lib/batch";
import { type LivePosition, poolLoad, positionManagerAbi, readSlot0 } from "@/lib/chain";
import { amount as fmt, price as fmtPrice, shortHash } from "@/lib/format";
import type { RuleRow } from "@/lib/indexer";
import { type PriceFrame, directionOf, frameFor, priceAt, tickCondition } from "@/lib/price";
import { ACTION, TRIGGER, stateOf } from "@/lib/rules";
import { executorGas, onChain, wagmiConfig } from "@/lib/wagmi";
import { type ChainConfig, IS_TESTNET, chainById, chainList, explorerTx, poolOn, testnet } from "@/modes/testnet";
import { TRY_RULE_TTL_S } from "@/modes/try";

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

export function ProtectAllDialog({ owner, positions, rules, onClose }: { owner: Address; positions: LivePosition[]; rules: RuleRow[]; onClose: () => void }) {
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
  if (nowPrice && seededFor !== watch) {
    setSeededFor(watch);
    setFallsTo(seedPrice(nowPrice * 0.9));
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
    !!trigger && nowPrice != null && !!snapped && !levelError && chosen.length > 0 && chosen.length <= PER_SWAP && !!load.data && !full && budgetsKnown && !plan.some((p) => p.noGas);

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

  return (
    <Dialog open onOpenChange={(o) => !o && !running && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldIcon className="size-4 text-signal" aria-hidden /> {finished ? "Everything is protected" : "Protect everything"}
          </DialogTitle>
          <DialogDescription>
            {finished
              ? `When a swap on ${watched?.chain.name}'s ${watched?.pool.label} pool takes ${base} to ${snapped ? fmtPrice(snapped) : fallsTo}, the Watcher closes each of these on its own chain and pays out ${pays}.`
              : `One price watched for your positions on both chains. When a swap there crosses your level, the Watcher closes each one on its own chain. No bot, nothing to keep running.`}
          </DialogDescription>
        </DialogHeader>

        {finished ? (
          <div className="flex flex-col gap-2 rounded-md bg-up-soft p-4 text-sm">
            {savedOn.map((s) => (
              <p key={s.chain.id} className="flex flex-wrap items-center gap-x-2">
                <CheckIcon className="size-4 text-up" aria-hidden />
                <span className="font-medium">
                  {s.saved} exit{s.saved === 1 ? "" : "s"} on {s.chain.name}
                </span>
                <a href={explorerTx(s.chain.id, s.hash!)} target="_blank" rel="noreferrer" className="font-mono text-xs text-signal hover:underline">
                  {shortHash(s.hash!)}
                </a>
                <span className="text-xs text-ink-2">
                  {s.ids?.length && s.listed === s.ids.length ? "· the Watcher lists every one" : `· the Watcher lists ${s.listed ?? 0} of ${s.ids?.length || s.saved}…`}
                </span>
              </p>
            ))}
            <p className="text-ink-2">Each shows as Watching on its position and under Rules. If one stays unlisted, Status and the rule&apos;s Resend say why.</p>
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
                {nowPrice != null ? `${base} is ${fmtPrice(nowPrice)} ${wFrame?.quote.symbol} there now.` : slot.isError ? "Couldn't read this pool's price. Try another, or again in a moment." : "Reading its price…"}{" "}
                Positions on the other chain act on it too: that's a cross-chain trigger.
              </FieldDescription>
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={!!levelError}>
                <FieldLabel htmlFor="protect-level">Close everything if {base} falls to</FieldLabel>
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

            <div className="flex flex-col gap-1.5">
              <p className="text-sm font-medium">
                Positions <span className="text-ink-3 num">{chosen.length} of {rows.length}</span>
              </p>
              {eligible.length > PER_SWAP && (
                <p className="text-xs text-ink-3">
                  Up to {PER_SWAP} per price: the Watcher sends {PER_SWAP} callbacks per swap, so {PER_SWAP} is what the swap that crosses your level is sure to close. Protect the rest with a second price.
                </p>
              )}
              <ul className="flex flex-col divide-y rounded-md border">
                {rows.map(({ l, frame, guarded }) => {
                  const k = keyOf(l);
                  const isOn = on.has(k) && !!frame && !guarded;
                  return (
                    <li key={k} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                      <span className="flex min-w-0 items-center gap-2">
                        <TokenPair base={frame?.base} quote={frame?.quote} chain={l.chain} size={18} symbols={l.symbols} />
                        <span className="font-mono text-xs">#{l.tokenId.toString()}</span>
                        <span className="truncate text-xs text-ink-3">{l.chain.name}</span>
                      </span>
                      {guarded ? (
                        <span className="text-xs text-ink-3">Has a stop-loss already</span>
                      ) : !frame ? (
                        <span className="text-xs text-ink-3">Can&apos;t price this pair</span>
                      ) : (
                        <span className="flex items-center gap-2">
                          {isOn && <span className="text-xs text-ink-3">→ {payout === "both" ? "both" : payout === "quote" ? frame.quote.symbol : frame.base.symbol}</span>}
                          <Switch
                            checked={isOn}
                            disabled={running || (!isOn && atCap)}
                            aria-label={`Protect #${l.tokenId}`}
                            onCheckedChange={(v) =>
                              setOn((s) => {
                                const n = new Set(s);
                                if (v) n.add(k);
                                else n.delete(k);
                                return n;
                              })
                            }
                          />
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>

            {chosen.length > 0 && (
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-md bg-muted/50 p-3 text-sm">
                {plan
                  .filter((p) => p.mine.length)
                  .map((p) => (
                    <PlanLine key={p.chain.id} chain={p.chain} n={p.mine.length} allow={p.allow} topUp={p.topUp} />
                  ))}
                <dt className="text-ink-3">Each exit</dt>
                <dd>Closes the position, takes its fees with it, pays out {pays}; charged to that chain&apos;s gas budget only when it acts</dd>
                <dt className="text-ink-3">Lasts</dt>
                <dd>{testWallet ? "A week, renewed each time you visit" : "Until you delete it"}</dd>
              </dl>
            )}

            {full && (
              <Alert>
                <AlertDescription>
                  The Watcher can list {room} more rule{room === 1 ? "" : "s"} on that pool (its cap is {load.data?.cap}). Turn some positions off, or watch another pool.
                </AlertDescription>
              </Alert>
            )}
            {load.isError && (
              <Alert>
                <AlertDescription>Couldn&apos;t check how many rules that pool can still take. You can still save; if it&apos;s full, the Executor saves the exits and the Watcher lists none.</AlertDescription>
              </Alert>
            )}
            {plan
              .filter((p) => p.noGas)
              .map((p) => (
                <Alert key={p.chain.id} variant="destructive">
                  <AlertDescription>
                    Not enough ETH on {p.chain.name} for the gas budget ({fmt(Number(formatEther(p.topUp)), 4)} ETH) and the network fee.
                  </AlertDescription>
                </Alert>
              ))}
            {rows.length > 0 && rows.every((r) => r.guarded || !r.frame) && <p className="text-sm text-ink-2">Every position here already has an exit watching.</p>}

            {steps && (
              <ol className="flex flex-col gap-1.5 text-sm">
                {steps.map((s) => (
                  <li key={s.chain.id} className="flex items-center gap-2">
                    {s.state === "active" ? <Loader2Icon className="size-4 animate-spin text-signal" /> : s.state === "done" ? <CheckIcon className="size-4 text-up" /> : <span className="size-4 rounded-full border" />}
                    <span>
                      {s.chain.name}
                      {s.state === "active" ? (testWallet ? " · signing with your test wallet…" : " · confirm in your wallet") : s.state === "failed" ? " · didn't go through" : ""}
                    </span>
                    {s.hash && (
                      <a href={explorerTx(s.chain.id, s.hash)} target="_blank" rel="noreferrer" className="ml-auto font-mono text-xs text-signal hover:underline">
                        {shortHash(s.hash)}
                      </a>
                    )}
                  </li>
                ))}
              </ol>
            )}
            {error && (
              <Alert variant="destructive">
                <AlertDescription>
                  {error}
                  {savedOn.length > 0 && ` The exits on ${savedOn.map((s) => s.chain.name).join(" and ")} are saved.`}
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
              <Button onClick={run} disabled={!ready || running}>
                {running ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <ShieldIcon data-icon="inline-start" />}
                {error ? "Try again" : `Protect ${chosen.length} position${chosen.length === 1 ? "" : "s"}`}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PlanLine({ chain, n, allow, topUp }: { chain: ChainConfig; n: number; allow: boolean; topUp: bigint }) {
  const parts = [`${n} exit${n === 1 ? "" : "s"} in one transaction`];
  if (allow) parts.push("lets Tsuneni act on your positions there first");
  if (topUp > 0n) parts.push(`adds ${fmt(Number(formatEther(topUp)), 4)} ETH to your gas budget`);
  return (
    <>
      <dt className="flex items-center gap-1.5 text-ink-3">
        <NetworkLogo chain={chain} size={12} /> {chainById(chain.id)?.name.replace(" Sepolia", "")}
      </dt>
      <dd>{parts.join(" · ")}</dd>
    </>
  );
}
