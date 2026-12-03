"use client";
// The first-run checklist's data: what the wallet holds on each Testnet chain against Try's grant (ETH · WETH · USDC ·
// gas budget), the funding route's answer, and the grant on its way. A test wallet asks for funds by itself; your own
// wallet asks with a button. Balances are read from the chains; the ledger only says what was sent.
import { judgeCode } from "@/lib/judge";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { executorAbi } from "@tsuneni/shared/abis/executor";
import { useEffect, useRef } from "react";
import type { Address } from "viem";
import { useBudgets, useWallet } from "@/features/data/hooks";
import { clientFor } from "@/lib/chain";
import type { ChainConfig } from "@/modes/testnet";
import { chainList } from "@/modes/testnet";
import { TRY_GRANT } from "@/modes/try";
import type { ChainGrant, FundingResult } from "@/server/try/funding";
import { humanToken } from "./turnstile";

export type LineKey = "eth" | "weth" | "usdc" | "budget";
export type LineState = "ok" | "pending" | "short" | "unknown";
export type FundLine = { key: LineKey; label: string; symbol: string; decimals: number; logo: string; have: bigint | null; grant: bigint; state: LineState; note?: string };
export type ChainFunds = { chain: ChainConfig; lines: FundLine[]; grant: ChainGrant | null; ready: boolean; pending: boolean };

type Requested = { at: number; result: FundingResult } | { at: number; result: null; error: "network" | "check" };

// one host for the human check, whichever checklist is on screen (the dialog's over Home's)
const hosts: HTMLElement[] = [];
export function registerCheckHost(el: HTMLElement | null) {
  if (!el) return;
  hosts.push(el);
  return () => {
    const i = hosts.lastIndexOf(el);
    if (i >= 0) hosts.splice(i, 1);
  };
}

/** One automatic request per address per page load (a reload asks again; the route is idempotent). */
const autoAsked = new Set<string>();

async function ask(address: Address): Promise<Requested> {
  let token: string | undefined;
  const judge = judgeCode();
  try {
    token = await humanToken(hosts.at(-1) ?? null);
  } catch {
    // a judge link's request goes without the check (the server exempts it while its wallets last)
    if (!judge) return { at: Date.now(), result: null, error: "check" };
  }
  const res = await fetch("/api/try/fund", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address, token, judge }) }).catch(
    () => null,
  );
  const body = (await res?.json().catch(() => null)) as FundingResult | null;
  if (!body) return { at: Date.now(), result: null, error: "network" };
  return { at: Date.now(), result: body };
}

const pendingStatus = (s?: string) => s === "queued" || s === "sent";

export function useTestFunds(address: Address, opts: { auto: boolean }) {
  const qc = useQueryClient();
  const who = address.toLowerCase();
  const wallets = useWallet(address);
  const budgets = useBudgets(address);
  // how many rules the wallet has on each chain's Executor (a chain with none holds its budget as wallet ETH)
  const ruleCounts = useQueries({
    queries: chainList.map((c) => ({
      queryKey: ["rules-of", c.id, who],
      queryFn: async () => ((await clientFor(c.id).readContract({ address: c.executor, abi: executorAbi, functionName: "rulesOf", args: [address as Address] })) as readonly bigint[]).length,
      staleTime: 10_000,
    })),
  });

  // the last request's answer, shared by every checklist on screen
  const request = useQuery<Requested | null>({ queryKey: ["try-fund", who], queryFn: () => null, enabled: false, staleTime: Infinity, initialData: null });

  const status = useQuery({
    queryKey: ["try-status", who],
    queryFn: async () => {
      const res = await fetch(`/api/try/status?address=${address}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`status ${res.status}`);
      return ((await res.json()) as { grants: ChainGrant[] }).grants;
    },
    refetchInterval: (q) => (q.state.data?.some((g) => pendingStatus(g.status)) || requestPending(request.data) ? 2500 : false),
    retry: 1,
  });

  // per chain: the route's answer this visit, or (after a reload mid-funding) the ledger's latest grant
  const grantFor = (chainId: number): ChainGrant | null => {
    const fromRequest = request.data?.result?.ok ? request.data.result.chains.find((g) => g.chainId === chainId) : undefined;
    const fromLedger = status.data?.find((g) => g.chainId === chainId);
    if (fromRequest && pendingStatus(fromRequest.status)) return fromLedger && !pendingStatus(fromLedger.status) ? fromLedger : fromRequest;
    if (fromRequest) return fromRequest;
    return fromLedger && pendingStatus(fromLedger.status) ? fromLedger : null;
  };

  const chains: ChainFunds[] = chainList.map((chain, i) => {
    const w = wallets[i];
    const b = budgets[i]?.data?.find((x) => x.current);
    const grant = grantFor(chain.id);
    const pending = pendingStatus(grant?.status);
    const token = (sym: string) => chain.tokens.find((t) => t.symbol === sym)!;
    const bal = (sym: string) => w?.data?.tokens.find((t) => t.address === token(sym).address)?.balance ?? null;
    const line = (key: LineKey, label: string, symbol: string, decimals: number, logo: string, have: bigint | null): FundLine => {
      const g = TRY_GRANT[key];
      const state: LineState = have != null && have >= g.below ? "ok" : pending ? "pending" : have == null ? "unknown" : "short";
      return { key, label, symbol, decimals, logo, have, grant: g.grant, state };
    };
    const eth = w?.data?.eth ?? null;
    const budget = b ? b.balance : budgets[i]?.data ? 0n : null;
    const lines = [
      line("eth", "ETH for gas", "ETH", 18, "/logos/eth.png", eth),
      line("weth", "WETH", "WETH", 18, token("WETH").logo, bal("WETH")),
      line("usdc", "USDC", "USDC", 6, token("USDC").logo, bal("USDC")),
      line("budget", "Gas budget", "ETH", 18, "/logos/eth.png", budget),
    ];
    // on a chain with no rules yet, the budget's ETH waits in the wallet until the first rule there adds it, in the
    // same transaction (the funding route sends it that way, so a chain the visitor never uses costs the Watcher
    // nothing); a chain with rules needs the budget itself, or they stop acting
    const budgetLine = lines[3]!;
    const noRules = ruleCounts[i]?.data === 0;
    if (budgetLine.state !== "ok" && noRules && budget != null && eth != null && eth >= TRY_GRANT.eth.below + TRY_GRANT.budget.grant - budget) {
      lines[3] = { ...budgetLine, state: "ok", note: "Added with your first rule" };
    }
    return { chain, lines, grant, pending, ready: lines.every((l) => l.state === "ok") };
  });

  // a grant landed: read the balances again at once
  const landed = chains.map((c) => (c.grant?.status === "done" ? c.chain.id : 0)).join(",");
  useEffect(() => {
    chainList.forEach((c) => {
      if (!landed.split(",").includes(String(c.id))) return;
      qc.invalidateQueries({ queryKey: ["wallet", c.id, who] });
      qc.invalidateQueries({ queryKey: ["budgets", c.id, who] });
    });
  }, [landed, who, qc]);

  const asking = useRef(false);
  const requestFunds = async () => {
    if (asking.current) return;
    asking.current = true;
    qc.setQueryData(["try-fund", who], { at: Date.now(), result: { ok: true, chains: chainList.map((c) => ({ chainId: c.id, status: "queued" })) } } satisfies Requested);
    const r = await ask(address);
    asking.current = false;
    qc.setQueryData(["try-fund", who], r);
    qc.invalidateQueries({ queryKey: ["try-status", who] });
  };

  const loaded = wallets.every((q) => q.data || q.isError) && budgets.every((q) => q.data || q.isError);
  const anyShort = chains.some((c) => c.lines.some((l) => l.state === "short"));
  const anyPending = chains.some((c) => c.pending);
  useEffect(() => {
    if (!opts.auto || !loaded || !anyShort || anyPending || autoAsked.has(who)) return;
    autoAsked.add(who);
    void requestFunds();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opts.auto, address, loaded, anyShort, anyPending, who]);

  return {
    chains,
    loaded,
    done: chains.every((c) => c.ready),
    anyReady: chains.some((c) => c.ready),
    pending: anyPending,
    requestedAt: request.data?.at ?? null,
    failure: request.data?.result === null ? request.data.error : request.data?.result && !request.data.result.ok ? request.data.result.condition : null,
    requestFunds,
  };
}

function requestPending(r: Requested | null | undefined) {
  return !!r?.result?.ok && r.result.chains.some((g) => pendingStatus(g.status));
}
