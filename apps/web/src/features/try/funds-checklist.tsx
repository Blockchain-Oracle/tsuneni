"use client";
// The first-run checklist (the first-run flow, J10 and J2): ETH · WETH · USDC · gas budget on each Testnet chain,
// ticking itself as the grant lands. A test wallet is funded on its own; your own wallet asks with a button. Every
// line the route can't fill says why and links its fix.

import { CheckIcon, CircleDashedIcon, Loader2Icon, MinusIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Address } from "viem";
import { type ConditionId, condition } from "@/capabilities/conditions";
import { ChainLogo, TokenLogo } from "@/components/marks/token-pair";
import { Button } from "@/components/ui/button";
import { useMounted } from "@/hooks/use-mounted";
import { useNow } from "@/hooks/use-now";
import { units } from "@/lib/format";
import { cn } from "@/lib/utils";
import type React from "react";
import { FaucetHelp } from "./faucet-help";
import { useWayIn } from "./way-in";
import { type ChainFunds, type FundLine, registerCheckHost, useTestFunds } from "./use-test-funds";

function LineMark({ state }: { state: FundLine["state"] }) {
  if (state === "ok")
    return (
      <span className="inline-flex size-4 items-center justify-center rounded-full bg-up text-background" aria-label="Funded">
        <CheckIcon className="size-3" strokeWidth={3} />
      </span>
    );
  if (state === "pending") return <Loader2Icon className="size-4 animate-spin text-signal-ink" aria-label="Funding" />;
  if (state === "unknown") return <MinusIcon className="size-4 text-ink-3" aria-label="Couldn't read" />;
  return <CircleDashedIcon className="size-4 text-ink-3" aria-label="Not funded yet" />;
}

/** One condition with its fix, and the faucets and address when the graph says so. */
export function ConditionLine({
  id,
  vars,
  where,
  address,
  onRetry,
  tone = "muted",
}: {
  id: ConditionId;
  vars?: Record<string, string>;
  /** the chains it applies to, when its copy doesn't name them */
  where?: string;
  address: Address;
  onRetry?: () => void;
  tone?: "muted" | "down";
}) {
  const c = condition(id, vars);
  const { connectOwn } = useWayIn();
  return (
    <div className={cn("flex min-w-0 flex-col gap-3 rounded-md px-3 py-2.5 text-sm", tone === "down" ? "bg-down-soft" : "bg-muted/60")}>
      <div className="flex items-start justify-between gap-3">
        <span className={cn("min-w-0 flex-1 pt-0.5", tone === "down" && "text-down")}>
          {where && <span className="font-medium">{where} · </span>}
          {c.copy}
        </span>
        {c.fix?.kind === "retry" && onRetry && (
          <Button size="xs" variant="outline" className="shrink-0" onClick={onRetry}>
            {c.fix.copy}
          </Button>
        )}
        {c.fix?.kind === "connect" && (
          <Button size="xs" variant="outline" className="shrink-0" onClick={connectOwn}>
            {c.fix.copy}
          </Button>
        )}
        {c.fix?.kind === "place" && (
          <Button size="xs" variant="outline" className="shrink-0" asChild>
            <Link href={c.fix.href}>{c.fix.copy}</Link>
          </Button>
        )}
      </div>
      {(c.faucets || c.addressQr) && <FaucetHelp address={address} faucets={!!c.faucets} addressQr={!!c.addressQr} />}
    </div>
  );
}

function chainCondition(c: ChainFunds, testWallet: boolean): { id: ConditionId; tone: "muted" | "down" } | null {
  switch (c.grant?.status) {
    case "failed":
      return { id: "funding-chain-failed", tone: "down" };
    case "limit":
      return c.ready ? null : { id: testWallet ? "try-limit" : "test-funds-limit", tone: "muted" };
    case "empty":
      return c.ready ? null : { id: "try-reserve-empty", tone: "muted" };
    case "down":
      return { id: "funding-chain-unreadable", tone: "muted" };
    default:
      return null;
  }
}

function ChainColumn({ c }: { c: ChainFunds }) {
  return (
    <section aria-label={`Test funds on ${c.chain.name}`} className="flex min-w-0 flex-col gap-2">
      <h3 className="flex items-center gap-2 text-sm font-medium">
        <ChainLogo chain={c.chain} size={16} /> {c.chain.name}
        {c.ready && <span className="ml-auto text-xs font-normal text-up">Ready</span>}
      </h3>
      <ul className="flex flex-col gap-1.5">
        {c.lines.map((l) => (
          <li key={l.key} className="flex items-center gap-2.5 text-sm">
            <LineMark state={l.state} />
            <TokenLogo token={{ symbol: l.symbol, logo: l.logo }} size={16} />
            <span className={cn("flex-1 whitespace-nowrap", l.state === "ok" ? "text-foreground" : "text-ink-2")}>{l.label}</span>
            <span className="num text-right text-xs text-ink-2">
              {l.note ? <span className="text-ink-3">{l.note}</span> : l.have == null ? "—" : units(l.have, l.decimals, 4)}
              {l.state === "pending" && <span className="text-ink-3"> → {units(l.grant, l.decimals, 4)}</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One line per condition, naming the chains it applies to (the address is the same on every chain). */
function grouped(chains: ChainFunds[], testWallet: boolean) {
  const out: { id: ConditionId; tone: "muted" | "down"; names: string; all: boolean; namesInCopy: boolean }[] = [];
  const by = new Map<ConditionId, { tone: "muted" | "down"; names: string[] }>();
  for (const c of chains) {
    const cond = chainCondition(c, testWallet);
    if (!cond) continue;
    const g = by.get(cond.id) ?? { tone: cond.tone, names: [] };
    g.names.push(c.chain.name);
    by.set(cond.id, g);
  }
  by.forEach((g, id) => out.push({ id, tone: g.tone, names: g.names.join(" and "), all: g.names.length === chains.length, namesInCopy: condition(id).copy.includes("{chain}") }));
  return out;
}

export type ChecklistFailure = ConditionId | null;

/** The route's answer as a condition (a network error reads as the route being down). */
export function failureOf(f: string | null): ChecklistFailure {
  if (!f) return null;
  if (f === "try-ip-limit") return "try-ip-limit";
  if (f === "funding-check-failed" || f === "check") return "funding-check-failed";
  return "faucet-down";
}

type ViewProps = {
  address: Address;
  testWallet: boolean;
  chains: ChainFunds[];
  loaded: boolean;
  done: boolean;
  pending: boolean;
  /** seconds since the request, while funding */
  secs: number | null;
  failure: ChecklistFailure;
  onRequest: () => void;
  checkHost?: React.Ref<HTMLDivElement>;
  /** fold the per-chain list behind a disclosure (Portfolio's card while funding is stuck) */
  fold?: boolean;
};

/** The checklist as a plain view of its state (the /dev gallery renders each state from it). */
export function ChecklistView({ address, testWallet, chains, loaded, done, pending, secs, failure, onRequest, checkHost, fold }: ViewProps) {
  // a short line the faucet can still fill today (not at the day's limit, not while the reserve refills)
  const anyShort = chains.some((c) => c.lines.some((l) => l.state === "short") && !["limit", "empty"].includes(c.grant?.status ?? ""));
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {(done || pending || !loaded || (!testWallet && anyShort)) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-sm text-ink-2" aria-live="polite">
            {pending && <Loader2Icon className="size-3.5 animate-spin text-signal-ink" />}
            {done ? "Funded on both chains." : pending ? `Funding${secs != null ? `… ${secs} s` : "…"}` : !loaded ? "Reading balances…" : "From our faucet, within today's limits."}
          </p>
          {!testWallet && !done && !pending && loaded && anyShort && (
            <Button size="sm" onClick={onRequest}>
              Send me test funds
            </Button>
          )}
        </div>
      )}
      {failure && <ConditionLine id={failure} address={address} onRetry={onRequest} tone={failure === "funding-check-failed" ? "down" : "muted"} />}
      {grouped(chains, testWallet).map((g) => (
        <ConditionLine
          key={g.id}
          id={g.id}
          vars={{ chain: g.names }}
          where={g.namesInCopy || g.all ? undefined : g.names}
          address={address}
          onRetry={onRequest}
          tone={g.tone}
        />
      ))}
      {fold ? (
        // stuck (the faucet is out, or today's limit): the per-chain list would be all zeros, so it folds away
        <details className="group text-sm">
          <summary className="w-fit cursor-pointer list-none text-neutral2 hover:text-neutral1 [&::-webkit-details-marker]:hidden">
            <span className="underline decoration-dotted underline-offset-4">What this wallet holds on each chain</span>
          </summary>
          <div className="mt-3 grid gap-5 sm:grid-cols-2">
            {chains.map((c) => (
              <ChainColumn key={c.chain.id} c={c} />
            ))}
          </div>
        </details>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2">
          {chains.map((c) => (
            <ChainColumn key={c.chain.id} c={c} />
          ))}
        </div>
      )}
      <div ref={checkHost} />
    </div>
  );
}

/** The checklist; `testWallet` asks for funds by itself, your own wallet with a button. */
export function FundsChecklist({ address, testWallet, fold }: { address: Address; testWallet: boolean; fold?: boolean }) {
  const f = useTestFunds(address, { auto: testWallet });
  const now = useNow();
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => registerCheckHost(host.current), []);
  const secs = f.pending && f.requestedAt && now ? Math.max(0, Math.round((now - f.requestedAt) / 1000)) : null;
  return (
    <ChecklistView
      address={address}
      testWallet={testWallet}
      chains={f.chains}
      loaded={f.loaded}
      done={f.done}
      pending={f.pending}
      secs={secs}
      failure={failureOf(f.failure)}
      onRequest={() => void f.requestFunds()}
      checkHost={host}
      fold={fold}
    />
  );
}

const DONE_KEY = (a: string) => `tsuneni.testFunds.done.${a.toLowerCase()}`;

/** Home's first-run card: shown until both chains are funded once (later top-ups happen quietly, or say why not). */
export function FundsCard({ address, testWallet }: { address: Address; testWallet: boolean }) {
  const f = useTestFunds(address, { auto: false });
  const mounted = useMounted();
  // read once on the client (the card renders nothing before mount, so server and client agree)
  const [fundedBefore] = useState(() => typeof window !== "undefined" && !!localStorage.getItem(DONE_KEY(address)));
  const seen = !mounted ? "unknown" : fundedBefore ? "before" : "now";
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    if (f.done) localStorage.setItem(DONE_KEY(address), "1");
  }, [f.done, address]);
  // a limit or a failure still shows after the first funding: a top-up that can't happen says so
  const stuck = f.failure || f.chains.some((c) => !c.ready && ["limit", "empty", "failed"].includes(c.grant?.status ?? ""));
  if (seen === "unknown" || closed || !f.loaded) return null;
  if (seen === "before" && !stuck && !f.pending) return null;
  if (seen === "now" && f.done && !f.requestedAt) return null; // funded before we ever asked: nothing to show
  return (
    <section aria-label="Test funds" className="rounded-lg border bg-card px-5 py-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-medium">
          <span className="size-1.5 rounded-full bg-testnet" aria-hidden /> Test funds
        </h2>
        {f.done && (
          <Button size="xs" variant="ghost" onClick={() => setClosed(true)}>
            Hide
          </Button>
        )}
      </div>
      <FundsChecklist address={address} testWallet={testWallet} fold={stuck && !f.pending} />
    </section>
  );
}
