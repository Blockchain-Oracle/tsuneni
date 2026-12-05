"use client";
// Trade's "Your orders" tab, under the chart: your orders in this pool. Open ones with their state, the next level and what they spend, each
// with Pause / Delete under ⋯; the last few that finished, read through outcome() (a done order with nothing filled
// says "Not filled"). When no open order uses a token any more but Tsuneni may still pull it, it offers to remove that
// permission (a cancelled order otherwise leaves its allowance until it expires).
import { useQueryClient } from "@tanstack/react-query";
import { ListChecksIcon, Loader2Icon } from "lucide-react";
import { useMemo, useState } from "react";
import type { Address } from "viem";
import { toast } from "sonner";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { StatusChip } from "@/components/marks/status-chip";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAccountIndex, useBudgets, usePoolPrice } from "@/features/data/hooks";
import { type RuleCall, RuleControls, RuleTxDialog, StoppedNote } from "@/features/position/rule-controls";
import { ActionHover, RuleHover } from "@/features/ticket/action-hover";
import { useNow } from "@/hooks/use-now";
import { ago, pct, price as fmtPrice, units } from "@/lib/format";
import type { RuleRow } from "@/lib/indexer";
import { ACTION, describe, glyphOf, nextTrigger, stateLabel, stateOf, stateTone } from "@/lib/rules";
import { txError } from "@/lib/tx-error";
import { priceAt } from "@/lib/price";
import { tokenOn } from "@/modes/testnet";
import type { Pair } from "./pairs";
import { revokePull } from "./save";

const LIVE = ["watching", "mirroring", "waiting", "paused", "unlisted", "failing"];

/** Your orders in this pool: every one, the open ones, and their last few actions. Trade's tab reads the count. */
export function useMyOrders(pair: Pair, owner: Address | undefined) {
  const { chain, pool } = pair;
  const idx = useAccountIndex(owner ?? "");
  const mine = useMemo(
    () =>
      (idx.data?.rules ?? []).filter(
        (r) =>
          r.chainId === chain.id &&
          r.executor.toLowerCase() === chain.executor.toLowerCase() &&
          (r.action === ACTION.SWAP || r.action === ACTION.REBALANCE) &&
          r.actionPool?.toLowerCase() === pool.id.toLowerCase(),
      ),
    [idx.data?.rules, chain, pool.id],
  );
  const open = mine.filter((r) => LIVE.includes(stateOf(r)));
  const keys = new Set(mine.map((r) => r.id));
  const fills = (idx.data?.actions ?? []).filter((a) => a.ruleKey && keys.has(a.ruleKey)).slice(0, 5);
  return { mine, open, fills, loading: !!owner && idx.isLoading };
}

export function OpenOrders({ pair, owner }: { pair: Pair; owner: Address | undefined }) {
  const { chain, pool, frame } = pair;
  const qc = useQueryClient();
  const now = useNow();
  const { mine, open, fills, loading } = useMyOrders(pair, owner);
  const slot = usePoolPrice(chain.id, pool.id);
  const market = slot.data ? priceAt(frame, slot.data.tick) : null;
  const [ruleTx, setRuleTx] = useState<{ call: RuleCall; r: RuleRow } | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const budgets = useBudgets(owner ?? "");
  const line = budgets.flatMap((q) => q.data ?? []).find((b) => b.current && b.chain.id === chain.id);

  // tokens Tsuneni may still pull here with no open order using them
  const used = new Set(open.flatMap((r) => (r.action === ACTION.REBALANCE ? [frame.base.address, frame.quote.address] : r.tokenIn ? [r.tokenIn] : [])).map((a) => a.toLowerCase()));
  const idle = (line?.allowances ?? []).filter((a) => [frame.base.address, frame.quote.address].some((t) => t.toLowerCase() === a.token.toLowerCase()) && !used.has(a.token.toLowerCase()));

  if (!owner) return null;
  return (
    <section className="flex flex-col gap-3" aria-label="Your orders in this pool">
      {loading ? (
        <Skeleton className="h-16 w-full rounded-2xl" />
      ) : open.length === 0 ? (
        // nothing open: a quiet panel that says what lands here, as an exchange's empty order list does
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-surface3 px-6 py-8 text-center">
          <span className="flex size-10 items-center justify-center rounded-full bg-surface2 text-neutral2">
            <ListChecksIcon className="size-5" aria-hidden />
          </span>
          <p className="text-base">No open orders in this pool</p>
          <p className="max-w-80 text-sm text-neutral2">An order you place in the ticket waits here with its level and how far the price is from it.</p>
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {open.map((r) => {
            const st = stateOf(r);
            const next = st === "watching" ? nextTrigger(r, frame, market) : null;
            const tIn = r.tokenIn ? tokenOn(chain, r.tokenIn) : undefined;
            return (
              <li key={r.id} className="rounded-2xl border border-surface3 p-3">
                <div className="flex items-start gap-2.5">
                  <span className="flex w-5 shrink-0 items-center justify-center pt-0.5">
                    <RuleGlyph kind={glyphOf(r, frame)} />
                  </span>
                  <span className="min-w-0 flex-1 text-sm">
                    <RuleHover rule={r} /> <span className="text-neutral2">· {describe(r, frame)}</span>
                  </span>
                  <StatusChip tone={stateTone[st]} live={st === "watching"}>
                    {stateLabel[st]}
                  </StatusChip>
                  <RuleControls r={r} name="Order" canAct={false} onPick={(call) => setRuleTx({ call, r })} />
                </div>
                <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 pl-[30px] text-xs text-neutral2 num">
                  {next && (
                    <span className="text-accent1-ink">
                      acts at {fmtPrice(next.price)} · {pct(next.pct, true)} from now
                    </span>
                  )}
                  {tIn && r.limit && r.limit !== "0" && (
                    <span>
                      {BigInt(r.limit) >= 1n << 127n ? `all your ${tIn.symbol}` : `≤ ${units(r.limit, tIn.decimals, 5)} ${tIn.symbol}`}
                      {r.amount && r.amount !== "0" && r.action === ACTION.SWAP ? ` · ${units(r.amount, tIn.decimals, 5)} each time` : ""}
                    </span>
                  )}
                  {r.expiresAt && Number(r.expiresAt) > 0 && <span>until {new Date(Number(r.expiresAt) * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>}
                </div>
                <StoppedNote r={r} mine onRenew={() => setRuleTx({ call: "renew", r })} />
              </li>
            );
          })}
        </ul>
      )}
      {fills.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-sm text-neutral2">Recent</h3>
          <ul className="flex flex-col gap-1 text-sm">
            {fills.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3">
                <ActionHover action={a} rule={mine.find((r) => r.id === a.ruleKey)} />
                <span className="num text-xs text-neutral2">{a.callbackTimeMs ? ago(Number(a.callbackTimeMs), now || undefined) : ""}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {idle.map((a) => {
        const t = tokenOn(chain, a.token);
        if (!t) return null;
        return (
          <div key={a.token} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface2 p-3 text-sm">
            <span className="text-neutral2">
              No open order uses your {t.symbol}, but Tsuneni may still pull {a.amount >= 1n << 159n ? "any amount" : `${units(a.amount, t.decimals, 5)} ${t.symbol}`} until {new Date(a.expiration * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}.
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={revoking === a.token}
              onClick={async () => {
                setRevoking(a.token);
                try {
                  await revokePull(chain, a.token);
                  toast.success(`Removed Tsuneni's permission for ${t.symbol}`);
                  void qc.invalidateQueries({ queryKey: ["budgets"] });
                } catch (e) {
                  toast.error(txError(e, "Nothing changed."));
                } finally {
                  setRevoking(null);
                }
              }}
            >
              {revoking === a.token && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
              Remove permission
            </Button>
          </div>
        );
      })}
      {ruleTx && <RuleTxDialog key={`${ruleTx.r.id}-${ruleTx.call}`} call={ruleTx.call} r={ruleTx.r} tick={slot.data?.tick ?? 0} name="Order" onSwitch={(call) => setRuleTx({ ...ruleTx, call })} onClose={() => setRuleTx(null)} />}
    </section>
  );
}
