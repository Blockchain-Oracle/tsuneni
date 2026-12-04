"use client";
// The ticket's pair: its logo, name, chain and fee in a pill; a click lists every pool you can trade in, chain by chain,
// with its live price (a Try pool says so). The list is the kit's menu: arrow keys move through it, typing a symbol
// jumps to it, Enter picks, Escape closes and focus goes back to the pill.
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { PairLogo } from "@/components/marks/token-pair";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { usePoolPrice } from "@/features/data/hooks";
import { price as fmtPrice } from "@/lib/format";
import { priceAt } from "@/lib/price";
import { type Pair, tradePairs } from "./pairs";

const feeText = (fee: number) => `${(fee / 10_000).toFixed(2)} %`;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** a pool kept for test wallets' first steps (and not one of the chain's own pools) */
const isTry = (p: Pair) => p.chain.tryPools.some((t) => same(t.id, p.pool.id)) && !p.chain.pools.some((t) => same(t.id, p.pool.id));

function Price({ p }: { p: Pair }) {
  const slot = usePoolPrice(p.chain.id, p.pool.id);
  return <span className="num text-sm text-neutral2">{slot.data ? fmtPrice(priceAt(p.frame, slot.data.tick)) : "…"}</span>;
}

export function PairPicker({ pair, onPick }: { pair: Pair; onPick: (p: Pair) => void }) {
  const pairs = tradePairs();
  const chains = [...new Set(pairs.map((p) => p.chain.key))];
  const name = `${pair.frame.base.symbol}/${pair.frame.quote.symbol}`;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Change pair (${name} on ${pair.chain.name} · ${feeText(pair.pool.key.fee)})`}
        className="flex h-12 items-center gap-2.5 rounded-full border border-surface3 py-1 pr-3 pl-1.5 outline-none hover:bg-surface1-hovered focus-visible:outline-1 focus-visible:outline-neutral2 data-[state=open]:bg-surface1-hovered"
      >
        <PairLogo base={pair.frame.base} quote={pair.frame.quote} chain={pair.chain} size={36} />
        <span className="flex flex-col items-start leading-tight">
          <span className="text-base font-[535] text-neutral1">{name}</span>
          <span className="text-xs text-neutral2">
            {pair.chain.name} · {feeText(pair.pool.key.fee)}
          </span>
        </span>
        <ChevronDownIcon className="size-4 text-neutral2" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-80 max-w-[calc(100vw-32px)] rounded-2xl">
        {chains.map((key, i) => {
          const list = pairs.filter((p) => p.chain.key === key);
          return (
            <DropdownMenuGroup key={key}>
              {i > 0 && <DropdownMenuSeparator />}
              <DropdownMenuLabel>{list[0]!.chain.name}</DropdownMenuLabel>
              {list.map((p) => {
                const on = p.pool.id === pair.pool.id && p.chain.id === pair.chain.id;
                return (
                  <DropdownMenuItem
                    key={p.pool.id}
                    // typeahead matches the symbol pair, not the price or the Try line
                    textValue={`${p.frame.base.symbol}/${p.frame.quote.symbol}`}
                    onSelect={() => onPick(p)}
                    className="gap-2.5 rounded-xl py-2"
                  >
                    <PairLogo base={p.frame.base} quote={p.frame.quote} chain={p.chain} size={28} />
                    <span className="flex min-w-0 flex-1 flex-col leading-tight">
                      <span className="text-sm text-neutral1">
                        {p.frame.base.symbol}/{p.frame.quote.symbol} <span className="text-neutral2">{feeText(p.pool.key.fee)}</span>
                      </span>
                      {isTry(p) && <span className="text-xs font-normal text-neutral2">Test wallets start here</span>}
                    </span>
                    <Price p={p} />
                    {on ? <CheckIcon className="size-4 text-accent1-ink" aria-label="Chosen" /> : <span className="size-4 shrink-0" aria-hidden />}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuGroup>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
