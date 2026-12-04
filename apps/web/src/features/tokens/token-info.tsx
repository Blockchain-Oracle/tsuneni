"use client";
// The token page's sections under the chart, as the reference stacks them: Stats (a grid of six figures, each with
// its tooltip), About (what the token is, then pills for its address, explorer and website) and Activity
// (Transactions · Pools). The reference's Market cap and FDV have no source for these tokens on our chains (no
// supply feed, and a test token has no market), so Stats counts what this app knows instead: the pools the token
// trades in and the rules watching them. The 52-week high and low read our index, which says where it starts.

import { CheckIcon, CompassIcon, CopyIcon, GlobeIcon, InfoIcon } from "lucide-react";
import { useState } from "react";
import { getAddress } from "viem";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { PoolEntry } from "@/features/explore/explore-data";
import { stable } from "@/features/explore/money";
import { span } from "@/features/pools/pool-stats";
import { PoolsTable } from "@/features/explore/pools-table";
import { TransactionsTable } from "@/features/explore/transactions-table";
import { shortHash } from "@/lib/format";
import { cn } from "@/lib/utils";
import { IS_TESTNET } from "@/modes/testnet";
import type { ChainToken } from "./tokens";

function Stat({ label, tip, value, loading }: { label: string; tip: string; value: string; loading: boolean }) {
  return (
    <div className="flex w-1/3 flex-col gap-2 pr-3 max-[451px]:w-1/2">
      <span className="flex items-center gap-1 text-sm leading-[18px] text-neutral2">
        {label}
        <Tooltip>
          <TooltipTrigger aria-label={`About ${label}`} className="text-neutral3 hover:text-neutral2">
            <InfoIcon className="size-3.5" />
          </TooltipTrigger>
          <TooltipContent className="max-w-64">{tip}</TooltipContent>
        </Tooltip>
      </span>
      {loading ? <Skeleton className="h-7 w-24" /> : <span className="text-2xl leading-7 num max-[641px]:text-xl">{value}</span>}
    </div>
  );
}

export type TokenStatsData = {
  tvl: number | null;
  volume: number | null;
  high: number | null;
  low: number | null;
  /** where the high and low start (unix s), when our index holds less than a year */
  rangeSince: number | null;
  pools: number;
  rules: number;
  /** seconds of the last day our index holds for these pools (under a day while it's new) */
  volumeCovered: number;
};

export function TokenStats({ t, s, loading }: { t: ChainToken; s: TokenStatsData; loading: boolean }) {
  const since = s.rangeSince ? new Date(s.rangeSince * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : null;
  const sinceShort = s.rangeSince ? new Date(s.rangeSince * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : null;
  // a window our index doesn't hold whole is named by what it does hold, as the pool page does
  const partDay = s.volumeCovered > 0 && s.volumeCovered < 86_400;
  const sym = t.token.symbol;
  return (
    <section className="flex flex-col gap-5" aria-label="Stats">
      <h2 className="text-2xl leading-7">Stats</h2>
      <div className="flex flex-wrap gap-y-6">
        <Stat label="TVL" tip={`What the pools ${sym} trades in hold of it, at today's price`} value={stable(s.tvl)} loading={loading} />
        <Stat
          label={partDay ? `Volume, last ${span(s.volumeCovered)}` : "1 day volume"}
          tip={`Every swap in ${sym}'s pools over the last ${partDay ? `${span(s.volumeCovered)} (our index began then)` : "24 hours"}, one side each, valued in USDC`}
          value={stable(s.volume)}
          loading={loading}
        />
        <Stat label="Pools" tip={`The pools on this chain that trade ${sym}, listed under Activity`} value={String(s.pools)} loading={loading} />
        <Stat label={sinceShort ? `High since ${sinceShort}` : "52W high"} tip={since ? `The highest price since our index began, ${since}` : "The highest price over the last 52 weeks"} value={stable(s.high, { compact: false })} loading={loading} />
        <Stat label={sinceShort ? `Low since ${sinceShort}` : "52W low"} tip={since ? `The lowest price since our index began, ${since}` : "The lowest price over the last 52 weeks"} value={stable(s.low, { compact: false })} loading={loading} />
        <Stat label="Rules watching" tip={`Rules on positions and orders in ${sym}'s pools, each acting in about a second when its price comes`} value={String(s.rules)} loading={loading} />
      </div>
    </section>
  );
}

/** What each token is, in a line or two; Testnet says its tokens carry no value. */
function aboutText(t: ChainToken): string {
  const chain = t.chain.name;
  if (t.native)
    return IS_TESTNET
      ? `Test ether on ${chain}: it pays for gas and has no market value. Tsuneni's Testnet pools trade WETH, which ETH wraps into one for one.`
      : `Ether is the native currency of Ethereum and of ${chain}, where it pays for gas. Tsuneni's pools here trade it against USDC.`;
  if (t.token.symbol === "WETH")
    return IS_TESTNET
      ? `Wrapped Ether is ETH as an ERC-20 token: the WETH contract swaps the two one for one. Tsuneni's Testnet pools trade it against USDC.`
      : `Wrapped Ether is ETH as an ERC-20 token: the WETH contract swaps the two one for one. Tsuneni's Mainnet pools trade ETH itself, so WETH unwraps first.`;
  if (t.token.symbol === "USDC")
    return IS_TESTNET
      ? `Circle's test USDC on ${chain}. It has no value: every figure on Testnet is written in it.`
      : `USD Coin is a dollar stablecoin issued by Circle, redeemable one for one for US dollars. Every figure in Tsuneni is written in it.`;
  return `${t.token.name} on ${chain}.`;
}

const WEBSITE: Record<string, string> = { ETH: "https://ethereum.org/what-is-ether/", WETH: "https://ethereum.org/wrapped-eth/", USDC: "https://www.circle.com/usdc" };
const pill = "flex h-9 items-center gap-2 rounded-xl border border-surface3 bg-surface1 px-3 text-sm font-[535] outline-none hover:bg-surface1-hovered focus-visible:outline-1 focus-visible:outline-neutral2";

export function TokenAbout({ t }: { t: ChainToken }) {
  const [copied, setCopied] = useState(false);
  const address = t.native ? null : getAddress(t.token.address);
  const site = WEBSITE[t.token.symbol];
  const copy = () =>
    address &&
    navigator.clipboard.writeText(address).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  return (
    <section className="flex flex-col gap-5 max-[641px]:gap-4" aria-label="About">
      <h2 className="text-2xl leading-7">About</h2>
      <p className="text-lg leading-6">{aboutText(t)}</p>
      <div className="flex flex-wrap gap-3">
        {address && (
          <button type="button" onClick={copy} className={pill} aria-label={`Copy ${t.token.symbol}'s address`}>
            {copied ? <CheckIcon className="size-4 text-success" /> : <CopyIcon className="size-4 text-neutral2" />}
            <span className="num">{shortHash(address, 6, 4).replace("…", "...")}</span>
          </button>
        )}
        <a href={address ? `${t.chain.explorer}/token/${address}` : t.chain.explorer} target="_blank" rel="noreferrer" className={pill}>
          <CompassIcon className="size-4 text-neutral2" /> Explorer
        </a>
        {site && (
          <a href={site} target="_blank" rel="noreferrer" className={pill}>
            <GlobeIcon className="size-4 text-neutral2" /> Website
          </a>
        )}
      </div>
    </section>
  );
}

type Tab = "transactions" | "pools";

export function TokenActivity({ t, entries, loading, error, onRetry }: { t: ChainToken; entries: PoolEntry[]; loading: boolean; error: boolean; onRetry: () => void }) {
  const [tab, setTab] = useState<Tab>("transactions");
  const tabs: { key: Tab; label: string }[] = [
    { key: "transactions", label: "Transactions" },
    { key: "pools", label: "Pools" },
  ];
  return (
    <section className="flex flex-col gap-3" aria-label="Activity">
      <div role="tablist" className="flex gap-6">
        {tabs.map((x) => (
          <button
            key={x.key}
            type="button"
            role="tab"
            aria-selected={x.key === tab}
            onClick={() => setTab(x.key)}
            className={cn("text-2xl leading-7 outline-none focus-visible:underline max-[451px]:text-xl", x.key === tab ? "text-neutral1" : "text-neutral2 hover:text-neutral1")}
          >
            {x.label}
          </button>
        ))}
      </div>
      {tab === "transactions" ? (
        t.native && !entries.length ? (
          <p className="rounded-[20px] border border-surface3 px-4 py-10 text-center text-sm text-neutral2">Native ETH trades in none of our pools here: its swaps happen as WETH.</p>
        ) : (
          <TransactionsTable chainId={t.chain.id} token={t.token} />
        )
      ) : (
        <PoolsTable entries={entries} loading={loading} error={error} onRetry={onRetry} q="" compact />
      )}
    </section>
  );
}
