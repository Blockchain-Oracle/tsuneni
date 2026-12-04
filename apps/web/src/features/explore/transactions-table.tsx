"use client";
// Explore · Transactions (and a pool's Transactions tab): every swap, deposit and withdrawal in the pools we watch,
// newest first, as the reference lists them (Time, Type, value, the two token amounts, Wallet), with one type of ours:
// a row a rule made carries a Rule mark that opens its proof. Pages load as the list nears its end.

import { useInfiniteQuery } from "@tanstack/react-query";
import { ChevronsUpDownIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { getAddress } from "viem";
import { TokenMark } from "@/components/marks/token-pair";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { knownPools } from "@/features/pools/pool-stats";
import { useNow } from "@/hooks/use-now";
import { shortHash, toNumber } from "@/lib/format";
import { indexer, type TxRow } from "@/lib/indexer";
import { flipFrame, frameFor, type PriceFrame, priceAt } from "@/lib/price";
import { cn } from "@/lib/utils";
import { type ChainConfig, chainById, explorerTx, IS_TESTNET, type Token } from "@/modes/testnet";
import { rowClass, TableFrame, TableRow, TableState } from "./explore-table";
import { money } from "./money";

const PAGE = 50;
const GRID = "grid-cols-[3.5rem_minmax(15rem,1.6fr)_6rem_minmax(8rem,1fr)_minmax(8rem,1fr)_7.5rem]";
/** A pool's own list (its page): Time, Type, value, the base and quote amounts in their own columns, Wallet. */
const POOL_GRID = "grid-cols-[3.5rem_minmax(8rem,1.2fr)_5.5rem_minmax(5.5rem,1fr)_minmax(5.5rem,1fr)_7rem]";
/** A pool priced in a stable token: its own column already says what each row was worth, so there's no Value. */
const POOL_GRID_STABLE = "grid-cols-[3.5rem_minmax(8rem,1.2fr)_minmax(5.5rem,1fr)_minmax(5.5rem,1fr)_7rem]";
/** A token's page, in the reference's order: Time, Type, the token's amount, what it went for, value, Wallet. */
const TOKEN_GRID = "grid-cols-[3.5rem_minmax(7rem,1.1fr)_minmax(5.5rem,1fr)_minmax(7rem,1fr)_5.5rem_7rem]";
type Filter = "all" | "swap" | "add" | "remove" | "rule";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "swap", label: "Swaps" },
  { key: "add", label: "Adds" },
  { key: "remove", label: "Removes" },
  { key: "rule", label: "By a rule" },
];

/** "8s", "4m", "2h", "3d": how long ago, as the reference writes it. */
function since(sec: number, now: number) {
  const d = Math.max(0, Math.floor(now / 1000) - sec);
  if (d < 60) return `${d}s`;
  if (d < 3600) return `${Math.floor(d / 60)}m`;
  if (d < 86_400) return `${Math.floor(d / 3600)}h`;
  return `${Math.floor(d / 86_400)}d`;
}

/** A token amount the way a list reads it: "<0.0001", "0.0042", "98.03", "7.3K". */
export function txAmount(x: number) {
  const a = Math.abs(x);
  if (a === 0) return "0";
  if (a < 0.0001) return "<0.0001";
  if (a < 1) return a.toPrecision(2);
  if (a < 1000) return a.toFixed(2);
  return a.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });
}

type Leg = { amount: number; token: PriceFrame["base"] };
type Line = { chain: ChainConfig; legs: [Leg, Leg]; joiner: "for" | "and"; verb: string; value: number | null };

/** A row in words and amounts: which token went in, which came out, and its worth in USDC at the pool's price then. */
function lineOf(r: TxRow): Line | null {
  const chain = chainById(r.chainId);
  const pool = chain && knownPools(chain).find((p) => p.id.toLowerCase() === r.poolId.toLowerCase());
  const frame = chain && pool ? frameFor(chain, pool.key.currency0, pool.key.currency1) : undefined;
  if (!chain || !frame) return null;
  const a0 = toNumber(r.amount0, frame.dec0);
  const a1 = toNumber(r.amount1, frame.dec1);
  const [b, q] = frame.inverted ? [a1, a0] : [a0, a1];
  const base: Leg = { amount: Math.abs(b), token: frame.base };
  const quote: Leg = { amount: Math.abs(q), token: frame.quote };
  const value = quote.amount + base.amount * priceAt(frame, r.tick);
  if (r.type === "swap") {
    // into the pool is positive: that side is what the swapper sold
    const legs: [Leg, Leg] = b > 0 ? [base, quote] : [quote, base];
    return { chain, legs, joiner: "for", verb: "Swap", value: quote.amount };
  }
  return { chain, legs: [base, quote], joiner: "and", verb: r.type === "add" ? "Add" : "Remove", value };
}

const RULE_LABEL: Record<string, string> = { reactive: "Rule", "owner-run": "Act now", baseline: "Bot", arrival: "Move" };

/** On a pool's page the row reads from the swapper's side in the page's frame (which the page may flip): "Buy ETH"
 *  when ETH left the pool, "Sell ETH" when it went in; deposits and withdrawals are Add and Remove. */
function poolLine(r: TxRow, frame: PriceFrame) {
  const a0 = toNumber(r.amount0, frame.dec0);
  const a1 = toNumber(r.amount1, frame.dec1);
  // the frame's base is token1 when the price is inverted, token0 otherwise
  const b = frame.inverted ? a1 : a0;
  const q = frame.inverted ? a0 : a1;
  const buy = r.type === "swap" && b < 0;
  const type = r.type === "swap" ? `${buy ? "Buy" : "Sell"} ${frame.base.symbol}` : r.type === "add" ? "Add" : "Remove";
  const good = r.type === "add" || buy;
  // the value stays in the stable token whichever way the page reads the pair
  return { type, good, base: Math.abs(b), quote: Math.abs(q), value: lineOf(r)?.value ?? null };
}

export function TransactionsTable({ chainId, poolId, frame, token }: { chainId?: number; poolId?: string; frame?: PriceFrame; token?: Token }) {
  const [filter, setFilter] = useState<Filter>("all");
  const now = useNow();
  const params = useSearchParams();
  const path = usePathname();
  const q = useInfiniteQuery({
    queryKey: ["transactions", chainId ?? 0, poolId ?? ""],
    queryFn: ({ pageParam }) => indexer.transactions({ chainId, poolId, before: pageParam, limit: PAGE }),
    initialPageParam: undefined as string | undefined,
    // `before` is inclusive: a page boundary inside one second repeats its rows, dropped below by id
    getNextPageParam: (last, _all, prev) => (last.length < PAGE || last.at(-1)!.time === prev ? undefined : last.at(-1)!.time),
    refetchInterval: 15_000,
  });
  const seen = new Set<string>();
  const chain = chainId ? chainById(chainId) : undefined;
  // on a token's page each row reads from that token's side ("Buy WETH", its amount, then what it went for), in the
  // frame of the row's own pool; rows from pools that don't trade it are left out
  const tokenFrame = (r: TxRow): PriceFrame | null => {
    if (!token || !chain) return null;
    const pool = knownPools(chain).find((p) => p.id.toLowerCase() === r.poolId.toLowerCase());
    const f = pool && frameFor(chain, pool.key.currency0, pool.key.currency1);
    if (!f) return null;
    const t = token.address.toLowerCase();
    if (f.base.address.toLowerCase() === t) return f;
    return f.quote.address.toLowerCase() === t ? flipFrame(f) : null;
  };
  const rows = (q.data?.pages.flat() ?? []).filter((r) => {
    if (seen.has(r.id)) return false;
    seen.add(r.id);
    if (token && !tokenFrame(r)) return false;
    if (filter === "rule") return !!r.rule;
    return filter === "all" || r.type === filter;
  });

  // the next page loads as the list's end comes within 50 px of the screen
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = end.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && q.hasNextPage && !q.isFetchingNextPage && q.fetchNextPage(), { rootMargin: "50px" });
    io.observe(el);
    return () => io.disconnect();
  }, [q]);

  const proofHref = (id: string) => {
    const next = new URLSearchParams(params.toString());
    next.set("action", id);
    return `${path}?${next}`;
  };
  const stableQuote = !token && !!frame?.quote.stable;
  // Mainnet heads it "USD" as the reference does; Testnet's test USDC is no money, so it's "Value", its unit in the tip
  const valueHead = IS_TESTNET ? (
    <Tooltip>
      <TooltipTrigger className="justify-self-end text-right outline-none hover:text-neutral1 focus-visible:outline-1 focus-visible:outline-neutral2">Value</TooltipTrigger>
      <TooltipContent className="max-w-56">In test USDC, at the price of the moment it happened</TooltipContent>
    </Tooltip>
  ) : (
    <span className="text-right">USD</span>
  );
  const head = (
    <>
      <span className="text-left">Time</span>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger className="flex items-center gap-1 justify-self-start outline-none hover:text-neutral1 focus-visible:outline-1 focus-visible:outline-neutral2 data-[state=open]:text-neutral1">
          <ChevronsUpDownIcon className="size-3.5" aria-hidden />
          {filter === "all" ? "Type" : FILTERS.find((f) => f.key === filter)!.label}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-44 p-2">
          {FILTERS.map((f) => (
            <DropdownMenuItem key={f.key} onSelect={() => setFilter(f.key)} className={cn(f.key === filter && "bg-surface2")}>
              {f.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {!token && !stableQuote && valueHead}
      <span className="text-right">{token ? token.symbol : frame ? frame.base.symbol : "Token amount"}</span>
      <span className="text-right">{token ? "For" : frame ? frame.quote.symbol : "Token amount"}</span>
      {token && valueHead}
      <span className="text-right">Wallet</span>
    </>
  );
  const grid = token ? TOKEN_GRID : frame ? (stableQuote ? POOL_GRID_STABLE : POOL_GRID) : GRID;
  const cols = stableQuote ? 5 : 6;
  return (
    <TableFrame grid={grid} minWidth={frame || token ? (stableQuote ? 520 : 672) : 900} head={head}>
      {q.isPending ? (
        <TableState grid={grid} cols={cols} state="loading" />
      ) : q.isError && !q.data ? (
        <TableState grid={grid} cols={cols} state="error" onRetry={() => q.refetch()} />
      ) : rows.length === 0 ? (
        <TableState grid={grid} cols={cols} state="empty" empty={filter === "rule" ? "No rule has acted here yet" : filter !== "all" ? "None of this type yet" : "No transactions yet"} />
      ) : (
        <>
          {rows.map((r) => {
            const wallet = r.wallet ? getAddress(r.wallet) : null;
            const time = (
              <a href={explorerTx(r.chainId, r.tx)} target="_blank" rel="noreferrer" className="text-neutral1 num hover:text-neutral2" title={new Date(Number(r.time) * 1000).toLocaleString()}>
                {now ? since(Number(r.time), now) : ""}
              </a>
            );
            const who = (
              <span className="text-right num">
                {wallet ? (
                  <Link href={`/portfolio/${wallet}`} className="hover:text-neutral2">
                    {shortHash(wallet, 6, 4).replace("…", "...")}
                  </Link>
                ) : (
                  <span className="text-neutral3">—</span>
                )}
              </span>
            );
            const ruleChip = r.rule && (
              <Link href={proofHref(r.rule.actionId)} scroll={false} className="ml-1 rounded-md bg-accent2 px-1.5 text-xs leading-5 text-accent1-ink hover:bg-accent2-hovered">
                {RULE_LABEL[r.rule.kind ?? ""] ?? "Rule"}
              </Link>
            );
            const own = token ? tokenFrame(r) : frame;
            if (own && chain) {
              const p = poolLine(r, own);
              const value = <span className="text-right num">{money(p.value, { compact: false })}</span>;
              return (
                <TableRow key={r.id} className={cn(rowClass(grid), "h-[58px]")}>
                  {time}
                  <span className="flex min-w-0 items-center whitespace-nowrap">
                    <span className={p.good ? "text-success" : "text-critical"}>{p.type}</span>
                    {ruleChip}
                  </span>
                  {!token && !stableQuote && value}
                  <span className="text-right num">{txAmount(p.base)}</span>
                  <span className="text-right num">
                    {txAmount(p.quote)}
                    {token && <span className="text-neutral2"> {own.quote.symbol}</span>}
                  </span>
                  {token && value}
                  {who}
                </TableRow>
              );
            }
            const l = lineOf(r);
            if (!l) return null;
            return (
              <TableRow key={r.id} className={cn(rowClass(GRID), "h-[58px]")}>
                {time}
                <span className="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
                  <span className="text-neutral2">{l.verb}</span>
                  <Sym leg={l.legs[0]} chain={l.chain} />
                  <span className="text-neutral2">{l.joiner}</span>
                  <Sym leg={l.legs[1]} chain={l.chain} />
                  {ruleChip}
                </span>
                <span className="text-right num">{money(l.value, { compact: false })}</span>
                <Amount leg={l.legs[0]} chain={l.chain} />
                <Amount leg={l.legs[1]} chain={l.chain} />
                {who}
              </TableRow>
            );
          })}
          <div ref={end} />
          {q.isFetchingNextPage && (
            <div className={rowClass(grid)} aria-label="Loading more">
              {Array.from({ length: cols }, (_, i) => (
                <Skeleton key={i} className={cn("h-4", i === 1 ? "w-40" : "ml-auto w-14", i === 0 && "ml-0 w-6")} />
              ))}
            </div>
          )}
        </>
      )}
    </TableFrame>
  );
}

function Sym({ leg, chain }: { leg: Leg; chain: ChainConfig }) {
  return (
    <span className="inline-flex items-center gap-1">
      {leg.token.symbol}
      <TokenMark token={leg.token} chain={chain} size={20} />
    </span>
  );
}

function Amount({ leg, chain }: { leg: Leg; chain: ChainConfig }) {
  return (
    <span className="flex items-center justify-end gap-1.5 whitespace-nowrap num">
      {txAmount(leg.amount)} {leg.token.symbol}
      <TokenMark token={leg.token} chain={chain} size={20} />
    </span>
  );
}
