"use client";
// Move a Uniswap v3 position to v4 (the app spec Position: "Move to v4"): one Executor call (`moveFromV3`) takes
// the v3 position's liquidity and fees (bounded by a 1% minimum), burns the empty v3 NFT, swaps to the new range's
// ratio, mints the v4 position to your wallet and saves its rules, after the v3 NFT is approved for this one move.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRightIcon, CheckIcon, Loader2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Abi, Hex } from "viem";
import { useAccount } from "wagmi";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { ChainLogo, TokenPair, Unit } from "@/components/marks/token-pair";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useBudgets, usePoolPrice } from "@/features/data/hooks";
import { poolLoad } from "@/lib/chain";
import { useNetworkFee } from "@/features/data/use-network-fee";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { defaultDraft, emptyPermits, encode, pctToTicks, seedPrice } from "@/features/position/add-rule/encode";
import { type OpenStep, openWithRules } from "@/features/try/open-with-rules";
import { isTestWallet } from "@/features/try/way-in";
import { price as fmtPrice, shortHash, units } from "@/lib/format";
import { frameFor, priceAt, rangeAt, tickAt } from "@/lib/price";
import { chainList, explorerTx, tokenOn } from "@/modes/testnet";
import { TRY_GRANT, TRY_RULE_TTL_S } from "@/modes/try";
import { type V3Position, v3On } from "./v3";

const WIDTHS = [1, 5, 10, 20] as const;
const SLIPPAGE_BPS = 100;
const MIN_OUT_BPS = 100n; // the v3 removal's minimum: 1% under today's amounts
const nowS = () => Math.floor(Date.now() / 1000);

type Phase = { at: "idle" } | { at: "running"; step: OpenStep; hash?: Hex } | { at: "done"; hash: Hex; tokenId: bigint | null } | { at: "error"; text: string };

const stepText: Partial<Record<OpenStep, string>> = {
  "approve-token": "Approving the v3 position for this move",
  "allow-positions": "Allowing Tsuneni on your v4 positions (a signature)",
  open: "Moving it",
  confirming: "Confirming",
};

export function MoveFromV3Dialog({ p, onClose }: { p: V3Position; onClose: () => void }) {
  const qc = useQueryClient();
  const router = useRouter();
  const { address, connector } = useAccount();
  const chain = p.chain;
  // our v4 pools in the same two tokens (every Testnet pool is WETH/USDC)
  const pools = [...chain.pools, ...chain.tryPools].filter((x, i, all) => all.findIndex((y) => y.id === x.id) === i);
  const [poolId, setPoolId] = useState(pools[0]!.id as string);
  const pool = pools.find((x) => x.id === poolId) ?? pools[0]!;
  const frame = frameFor(chain, pool.key.currency0, pool.key.currency1)!;
  const slot = usePoolPrice(chain.id, pool.id);
  const tick = slot.data?.tick;
  const price = tick != null ? priceAt(frame, tick) : null;
  const [width, setWidth] = useState<(typeof WIDTHS)[number]>(5);
  const [keep, setKeep] = useState(true);
  const [exit, setExit] = useState(true);
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const busy = phase.at === "running";

  const sp = pool.key.tickSpacing;
  const range =
    price != null
      ? (() => {
          const a = tickAt(frame, price * (1 - width / 100));
          const b = tickAt(frame, price * (1 + width / 100));
          const lower = Math.floor(Math.min(a, b) / sp) * sp;
          const upper = Math.ceil(Math.max(a, b) / sp) * sp;
          const [low, high] = rangeAt(frame, lower, upper);
          return { lower, upper, low, high };
        })()
      : null;
  const t0 = tokenOn(chain, p.token0);
  const t1 = tokenOn(chain, p.token1);
  const v3Frame = frameFor(chain, p.token0, p.token1);
  const [v3Low, v3High] = v3Frame ? rangeAt(v3Frame, p.tickLower, p.tickUpper) : [0, 0];
  const exitAt = price != null ? price * 0.9 : null;
  // rules need a gas budget to run and room in the Watcher's pool (as Create Position checks): the top-up rides along
  // with the move, and a full pool takes the position without rules
  const rulesOn = (keep ? 1 : 0) + (exit ? 1 : 0);
  const load = useQuery({ queryKey: ["pool-load", chain.id, pool.id], queryFn: () => poolLoad(chain.id, pool.id), staleTime: 30_000 });
  const budgets = useBudgets(address ?? "");
  const budget = budgets[chainList.findIndex((c) => c.id === chain.id)]?.data?.find((b) => b.current)?.balance;
  const topUp = rulesOn > 0 && budget != null && budget < TRY_GRANT.budget.below ? TRY_GRANT.budget.grant - budget : 0n;
  const full = !!load.data && rulesOn > 0 && load.data.rules + rulesOn > load.data.cap;
  // rules wait for a read of the pool's room: an unread or failed one isn't "room"
  const roomUnknown = rulesOn > 0 && !load.data;
  const min0 = (p.amount0 * (10_000n - MIN_OUT_BPS)) / 10_000n;
  const min1 = (p.amount1 * (10_000n - MIN_OUT_BPS)) / 10_000n;
  // the move's own fee, once the v3 NFT is approved (before that the estimate would revert)
  const fee = useNetworkFee(
    phase.at === "idle" && p.approved && range && tick != null
      ? {
          address: chain.executor,
          abi: executorAbi as Abi,
          functionName: "moveFromV3",
          args: [p.tokenId, min0, min1, { key: pool.key, lower: range.lower, upper: range.upper, amount0: 0n, amount1: 0n, swap: true, slippageBps: SLIPPAGE_BPS, expectedTick: tick, maxDrift: pctToTicks(1) }, [], emptyPermits],
          value: topUp,
          chainId: chain.id,
        }
      : null,
    address,
  );

  const run = async () => {
    if (!address || !range || tick == null || price == null) return;
    setPhase({ at: "running", step: "approve-token" });
    const at = { tokenId: 0n, poolKey: pool.key };
    const expires = isTestWallet(connector) ? nowS() + TRY_RULE_TTL_S : 0;
    const rules = [
      ...(keep ? [encode({ ...defaultDraft("keep", price), slippagePct: "1" }, at, frame, null, expires)] : []),
      ...(exit && exitAt ? [encode({ ...defaultDraft("exit", price), exitMode: "falls" as const, fallsTo: seedPrice(exitAt), waitS: 0, slippagePct: "1" }, at, frame, null, expires)] : []),
    ];
    try {
      const r = await openWithRules({
        chain,
        owner: address,
        key: pool.key,
        lower: range.lower,
        upper: range.upper,
        amount0: 0n,
        amount1: 0n,
        rules,
        budget: topUp,
        slippageBps: SLIPPAGE_BPS,
        expectedTick: tick,
        maxDrift: pctToTicks(1),
        swap: true,
        fromV3: { tokenId: p.tokenId, min0, min1, npm: v3On(chain.id)!.npm, approved: p.approved },
        onStep: (step, hash) => setPhase({ at: "running", step, hash }),
      });
      setPhase({ at: "done", hash: r.hash, tokenId: r.tokenId });
      for (const k of [["v3", chain.id], ["owned", chain.id], ["wallet", chain.id], ["account"]]) void qc.invalidateQueries({ queryKey: k });
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setPhase({ at: "error", text: /reject|denied|declined/i.test(m) ? "You declined in your wallet. Nothing moved." : m.split("\n")[0]!.slice(0, 220) });
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="top-[4vh] max-h-[92vh] translate-y-0 overflow-y-auto sm:top-[8vh] sm:max-h-[84vh] sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{phase.at === "done" ? "Moved to Uniswap v4" : `Move v3 #${p.tokenId} to v4`}</DialogTitle>
          <DialogDescription className="flex items-center gap-1.5">
            <ChainLogo chain={chain} size={12} /> {chain.name} · one transaction: out of v3, into a v4 position in your wallet, with its rules
          </DialogDescription>
        </DialogHeader>

        {phase.at === "done" ? (
          <div className="flex flex-col gap-2 rounded-md bg-up-soft p-4 text-sm">
            <p className="font-medium text-up">
              v3 #{p.tokenId.toString()} is now v4 {phase.tokenId != null ? `#${phase.tokenId}` : "a new position"} in your wallet
              {keep || exit ? ", with its rules saved: the Watcher picks them up in a few seconds" : ""}.
            </p>
            <a href={explorerTx(chain.id, phase.hash)} target="_blank" rel="noreferrer" className="text-xs text-signal hover:underline">
              <span className="font-mono">{shortHash(phase.hash)}</span> on {chain.name}&apos;s explorer
            </a>
          </div>
        ) : (
          <>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-ink-3">From v3</dt>
              <dd className="num">
                {units(p.amount0, t0?.decimals ?? 18, 5)} {t0?.symbol} + {units(p.amount1, t1?.decimals ?? 18, 5)} {t1?.symbol}
                <span className="block text-xs text-ink-3">
                  range {fmtPrice(v3Low)}–{fmtPrice(v3High)} · {(p.fee / 10_000).toFixed(2)}% · at least 1% under these amounts, plus its fees
                </span>
              </dd>
            </dl>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-ink-3">Network fee</dt>
              <dd className="num">
                {!p.approved ? "two transactions (approve the v3 position, then the move), from your wallet" : fee.data != null ? <>≈ {units(fee.data, 18, 2)} <Unit symbol="ETH" size={13} />, from your wallet</> : fee.isError ? "estimated when you sign" : "…"}
              </dd>
              {topUp > 0n && (
                <>
                  <dt className="text-ink-3">Gas budget</dt>
                  <dd className="num">+ {units(topUp, 18, 4)} <Unit symbol="ETH" size={13} /> for its rules, yours to withdraw</dd>
                </>
              )}
            </dl>
            <Field>
              <FieldLabel>Into</FieldLabel>
              <Select value={poolId} onValueChange={setPoolId} disabled={busy}>
                <SelectTrigger className="w-full" aria-label="Into the v4 pool">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {pools.map((x) => (
                      <SelectItem key={x.id} value={x.id}>
                        Uniswap v4 {x.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel>Range around {price != null ? `${fmtPrice(price)} ${frame.quote.symbol}` : "the price"}</FieldLabel>
              <ToggleGroup type="single" variant="outline" size="sm" value={String(width)} onValueChange={(x) => x && setWidth(Number(x) as typeof width)} className="w-full" disabled={busy}>
                {WIDTHS.map((w) => (
                  <ToggleGroupItem key={w} value={String(w)} className="flex-1 text-xs">
                    ±{w}%
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              {range && (
                <p className="text-xs text-ink-3 num">
                  {fmtPrice(range.low)}–{fmtPrice(range.high)} {frame.quote.symbol} · the Executor swaps to this range&apos;s ratio first, within 1%
                </p>
              )}
            </Field>
            <div className="flex flex-col gap-2">
              <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
                <span className="flex items-center gap-2">
                  <RuleGlyph kind="keep" /> Keep in range
                </span>
                <Switch checked={keep} onCheckedChange={setKeep} disabled={busy} />
              </label>
              <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
                <span className="flex items-center gap-2">
                  <RuleGlyph kind="exit-falls" /> Exit if {frame.base.symbol} falls 10%{exitAt ? ` (to ${fmtPrice(exitAt)})` : ""}
                </span>
                <Switch checked={exit} onCheckedChange={setExit} disabled={busy} />
              </label>
            </div>
            {phase.at === "running" && (
              <p className="flex items-center gap-2 text-sm text-ink-2">
                <Loader2Icon className="size-4 animate-spin" /> {stepText[phase.step] ?? "Working"}…
                {phase.hash && (
                  <a href={explorerTx(chain.id, phase.hash)} target="_blank" rel="noreferrer" className="font-mono text-xs text-signal">
                    {shortHash(phase.hash)}
                  </a>
                )}
              </p>
            )}
          </>
        )}
        {roomUnknown && load.isError && phase.at !== "done" && (
          <Alert>
            <AlertDescription>Can&apos;t check whether the Watcher has room for these rules right now. Turn the rules off to move it without them, or try again in a moment.</AlertDescription>
          </Alert>
        )}
        {full && phase.at !== "done" && (
          <Alert>
            <AlertDescription>This pool has as many rules as the Watcher takes ({load.data!.cap}). Turn the rules off to move it without them, or pick another pool.</AlertDescription>
          </Alert>
        )}
        {phase.at === "error" && (
          <Alert variant="destructive">
            <AlertDescription>{phase.text}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          {phase.at === "done" ? (
            phase.tokenId != null ? (
              <Button
                onClick={() => {
                  // navigate first: closing unmounts this dialog (and a link inside it) before the click lands
                  router.push(`/position/${chain.key}/${phase.tokenId}`);
                  onClose();
                }}
              >
                Open #{phase.tokenId.toString()} <ArrowRightIcon data-icon="inline-end" />
              </Button>
            ) : (
              <Button onClick={onClose}>
                <CheckIcon data-icon="inline-start" /> Done
              </Button>
            )
          ) : (
            <Button onClick={run} disabled={busy || !range || !address || full || roomUnknown || (rulesOn > 0 && budget == null)}>
              {busy && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
              {busy ? (isTestWallet(connector) ? "Signing with your test wallet…" : "Confirm in your wallet") : phase.at === "error" ? "Try again" : "Move to v4"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The Portfolio's v3 list: each position the wallet holds on Uniswap v3, with Move to v4. */
export function V3List({ positions, mine }: { positions: V3Position[]; mine: boolean }) {
  const [moving, setMoving] = useState<V3Position | null>(null);
  if (!positions.length) return null;
  return (
    <section aria-labelledby="v3" className="flex flex-col gap-2">
      <h2 id="v3" className="text-sm font-medium text-ink-2">
        On Uniswap v3 · {positions.length} position{positions.length === 1 ? "" : "s"}
      </h2>
      <ul className="divide-y rounded-lg border bg-card">
        {positions.map((p) => {
          const t0 = tokenOn(p.chain, p.token0);
          const t1 = tokenOn(p.chain, p.token1);
          const f = frameFor(p.chain, p.token0, p.token1);
          return (
            <li key={`${p.chain.id}-${p.tokenId}`} className="flex flex-wrap items-center gap-3 px-4 py-3">
              {f && <TokenPair base={f.base} quote={f.quote} chain={p.chain} size={28} />}
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">
                  {f ? `${f.base.symbol}/${f.quote.symbol}` : "v3 position"} <span className="rounded-[4px] bg-muted px-1.5 py-0.5 text-[11px] text-ink-2">v3 · {(p.fee / 10_000).toFixed(2)}%</span>
                </span>
                <span className="block text-xs text-ink-3 num">
                  {p.chain.name} · #{p.tokenId.toString()} · {units(p.amount0, t0?.decimals ?? 18, 4)} {t0?.symbol} + {units(p.amount1, t1?.decimals ?? 18, 4)} {t1?.symbol}
                </span>
              </span>
              {mine && (
                <Button size="sm" variant="outline" onClick={() => setMoving(p)}>
                  Move to v4 <ArrowRightIcon data-icon="inline-end" />
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {moving && <MoveFromV3Dialog p={moving} onClose={() => setMoving(null)} />}
    </section>
  );
}

