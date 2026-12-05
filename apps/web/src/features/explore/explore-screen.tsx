"use client";
// Explore, stacked as the reference stacks it: the stats strip, the "Rules acting now" shelf, then the tabs (Tokens ·
// Pools · Transactions · Activity, each its own path) with their filters on the right, and the table. Opening a tab's path
// scrolls to the tabs; the network and search live in the URL (`?chain=`, `?q=`) and carry across tabs.

import { PlusIcon, SearchIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { chainList, IS_TESTNET } from "@/modes/testnet";
import { knownPools } from "@/features/pools/pool-stats";
import { ActivityTable } from "./activity-table";
import { usePoolEntries } from "./explore-data";
import { ActingNow, StatsStrip } from "./explore-hero";
import { NetworkSelect } from "./network-select";
import { PoolsTable } from "./pools-table";
import { TokensTable } from "./tokens-table";
import { TransactionsTable } from "./transactions-table";

export type ExploreTab = "tokens" | "pools" | "transactions" | "activity";
const TABS: { key: ExploreTab; label: string; path: string }[] = [
  { key: "tokens", label: "Tokens", path: "/explore/tokens" },
  { key: "pools", label: "Pools", path: "/explore/pools" },
  { key: "transactions", label: "Transactions", path: "/explore/transactions" },
  { key: "activity", label: "Activity", path: "/explore/activity" },
];

/** Where "New position" goes: the first pool's open flow (the standalone create page replaces it). */
function newPositionHref() {
  const c = chainList[0]!;
  const p = knownPools(c)[0];
  return p ? `/explore/pools/${c.key}/${p.id}?create=1` : "/explore/pools";
}

export function ExploreScreen({ tab }: { tab: ExploreTab }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const net = chainList.some((c) => c.key === params.get("chain")) ? params.get("chain")! : "all";
  const q = params.get("q") ?? "";
  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (!v || (k === "chain" && v === "all")) next.delete(k);
    else next.set(k, v);
    router.replace(next.size ? `${pathname}?${next}` : pathname, { scroll: false });
  };
  const carry = (() => {
    const next = new URLSearchParams();
    if (net !== "all") next.set("chain", net);
    return next.size ? `?${next}` : "";
  })();
  const all = usePoolEntries("all");
  const { stats, now } = all;
  const entries = all.entries.filter((e) => net === "all" || e.chain.key === net);

  // a tab's own path opens at the tabs (the stats and shelf stay above, a scroll away); Tokens opens at the top
  const tabsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (tab !== "tokens" && tabsRef.current) {
      window.scrollTo({ top: tabsRef.current.getBoundingClientRect().top + window.scrollY - 88, behavior: "smooth" });
    }
    // only when the page first mounts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col pt-2 md:pt-0">
      <StatsStrip entries={all.entries} now={all.now} loading={all.stats.isPending} />
      <div className="mt-10">
        <ActingNow />
      </div>
      <div ref={tabsRef} className={cn("mt-10 mb-1 flex flex-col items-start gap-4 lg:flex-row lg:items-center lg:justify-between", tab === "pools" && "lg:flex-col lg:items-start xl:flex-row xl:items-center")}>
        <nav aria-label="Explore" className="flex flex-wrap gap-x-6 gap-y-2 max-md:gap-x-4">
          {TABS.map((t) => (
            <Link
              key={t.key}
              href={`${t.path}${carry}`}
              scroll={false}
              aria-current={t.key === tab ? "page" : undefined}
              className={cn(
                "text-2xl leading-8 font-normal transition-opacity duration-100 outline-none focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-neutral2 below-640:text-xl below-450:text-lg below-450:leading-6",
                t.key === tab ? "text-neutral1" : "text-neutral2 hover:opacity-80",
              )}
            >
              {t.label}
            </Link>
          ))}
        </nav>
        <div className="flex w-full items-center gap-2 lg:w-auto">
          {tab === "pools" && (
            <Button asChild className="h-10 rounded-xl px-4 max-sm:px-3">
              <Link href={newPositionHref()}>
                <PlusIcon data-icon="inline-start" />
                <span className="max-sm:hidden">New position</span>
                <span className="sm:hidden">New</span>
              </Link>
            </Button>
          )}
          <NetworkSelect value={net} onChange={(v) => setParam("chain", v)} className="max-lg:ml-auto max-lg:first:ml-0" />
          {tab !== "transactions" && tab !== "activity" && <ExpandSearch value={q} onChange={(v) => setParam("q", v)} placeholder={tab === "pools" ? "Search pools" : "Search tokens"} />}
        </div>
      </div>
      <div className="mt-4">
        {tab === "tokens" && <TokensTable entries={entries} net={net} q={q} statsLoading={stats.isPending} onRetry={() => stats.refetch()} />}
        {tab === "pools" && <PoolsTable entries={entries} loading={stats.isPending || (stats.isError && !stats.data)} error={stats.isError} onRetry={() => stats.refetch()} q={q} />}
        {tab === "transactions" && <TransactionsTable chainId={net === "all" ? undefined : chainList.find((c) => c.key === net)?.id} pageSize={25} />}
        {tab === "activity" && <ActivityTable chainId={net === "all" ? undefined : chainList.find((c) => c.key === net)?.id} />}
      </div>
      {tab !== "transactions" && tab !== "activity" && <Counted now={now} />}
    </div>
  );
}

/** The search the reference keeps behind an icon: a 40 px button that opens into a field and folds back when empty. */
function ExpandSearch({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const [open, setOpen] = useState(!!value);
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(value);
  // the URL follows the field after a pause, as the reference debounces at 300 ms
  useEffect(() => {
    const t = setTimeout(() => draft !== value && onChange(draft), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  if (!open)
    return (
      <button
        type="button"
        aria-label={placeholder}
        onClick={() => setOpen(true)}
        className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-surface3 text-neutral1 outline-none hover:bg-surface1-hovered focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-neutral2"
      >
        <SearchIcon className="size-5" />
      </button>
    );
  return (
    <label className="flex h-10 w-full items-center gap-2 rounded-xl border border-surface3 px-3 focus-within:border-neutral3 sm:w-64">
      <SearchIcon className="size-5 shrink-0 text-neutral2" aria-hidden />
      <input
        ref={input}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => !draft && setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setDraft("");
            onChange("");
            setOpen(false);
          }
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-neutral3"
      />
      {draft && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            setDraft("");
            onChange("");
            input.current?.focus();
          }}
          className="text-neutral2 hover:text-neutral1"
        >
          <XIcon className="size-4" />
        </button>
      )}
    </label>
  );
}

/** One line on how the figures are counted, under the table. */
function Counted({ now }: { now: number }) {
  if (!now) return null;
  return (
    <p className="mt-6 text-xs text-neutral3">
      {IS_TESTNET ? "Figures in test USDC" : "Figures in dollars (USDC)"} at today&apos;s price · volume counts each swap&apos;s input once · rules are the ones live now
    </p>
  );
}
