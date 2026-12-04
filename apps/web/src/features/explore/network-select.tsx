"use client";
// The network pill beside Explore's tabs: the chosen chain's logo (both, overlapped, for All networks) and a chevron,
// opening a menu of All networks and each chain with a check on the current one. The choice lives in `?chain=`.

import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { ChainLogo } from "@/components/marks/token-pair";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { chainList } from "@/modes/testnet";

export function NetworkSelect({ value, onChange, className }: { value: string; onChange: (key: string) => void; className?: string }) {
  const chosen = chainList.find((c) => c.key === value);
  const options = [{ key: "all", name: "All networks" }, ...chainList.map((c) => ({ key: c.key, name: c.name }))];
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        aria-label={`Network: ${chosen?.name ?? "All networks"}`}
        className={cn(
          "inline-flex h-10 items-center gap-2 rounded-xl border border-surface3 px-3 text-neutral1 outline-none hover:bg-surface1-hovered focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-neutral2 data-[state=open]:bg-surface1-hovered",
          className,
        )}
      >
        {chosen ? (
          <ChainLogo chain={chosen} size={20} />
        ) : (
          <span className="flex gap-0.5">
            {chainList.map((c) => (
              <ChainLogo key={c.key} chain={c} size={18} />
            ))}
          </span>
        )}
        <ChevronDownIcon className="size-4 text-neutral2 transition-transform in-data-[state=open]:rotate-180" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-60 p-2">
        {options.map((o) => {
          const chain = chainList.find((c) => c.key === o.key);
          return (
            <DropdownMenuItem key={o.key} onSelect={() => onChange(o.key)} className="gap-3">
              {chain ? (
                <ChainLogo chain={chain} size={24} />
              ) : (
                <span className="flex items-center gap-0.5">
                  {chainList.map((c) => (
                    <ChainLogo key={c.key} chain={c} size={14} />
                  ))}
                </span>
              )}
              <span className="flex-1">{o.name}</span>
              {(o.key === value || (o.key === "all" && !chosen)) && <CheckIcon className="size-5! text-accent1" aria-hidden />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
