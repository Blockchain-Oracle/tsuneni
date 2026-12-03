"use client";
// ⌘K (Ctrl K): go anywhere from the keyboard (flows/first-run.md, the shell). Places, your open positions, and what
// you type: an address opens its Portfolio, a number opens that position on either chain. The top bar's field and
// the phone's Find tab open the same palette.

import { ActivityIcon, BookOpenIcon, FlaskConicalIcon, HomeIcon, LayersIcon, PlusIcon, SettingsIcon, WalletIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { ChainLogo } from "@/components/marks/token-pair";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut } from "@/components/ui/command";
import { useAccountIndex } from "@/features/data/hooks";
import { useWayIn } from "@/features/try/way-in";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { asAddress } from "@/lib/address";
import { chainById, chainList, DOCS_URL, poolOn, testnet } from "@/modes/testnet";

type Palette = { open: () => void };
const PaletteContext = createContext<Palette>({ open: () => {} });

export const usePalette = () => useContext(PaletteContext);

export function PaletteProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const value = useMemo(() => ({ open: () => setOpen(true) }), []);
  return (
    <PaletteContext.Provider value={value}>
      {children}
      {open && <CommandPalette onClose={() => setOpen(false)} />}
    </PaletteContext.Provider>
  );
}

function CommandPalette({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const wayIn = useWayIn();
  const { address } = useConnectedWallet();
  const [q, setQ] = useState("");
  const idx = useAccountIndex(address ?? "");
  const typedAddress = asAddress(q.trim());
  const typedId = /^#?\d{1,9}$/.test(q.trim()) ? q.trim().replace("#", "") : null;
  const positions = (idx.data?.positions ?? []).filter((p) => p.state === "open").slice(0, 8);

  const go = (href: string) => {
    onClose();
    if (href.startsWith("http")) window.location.href = href;
    else router.push(href);
  };

  return (
    <CommandDialog open onOpenChange={(o) => !o && onClose()}>
      <CommandInput
        value={q}
        onValueChange={setQ}
        placeholder="Search, or paste an address or a position id"
        aside={
          <button type="button" onClick={onClose} className="shrink-0 text-sm text-signal sm:hidden">
            Cancel
          </button>
        }
      />
      <CommandList>
        {/* cmdk leaves forceMount items out of its filter: the typed groups mount themselves, and "nothing matches"
            only shows when the input isn't an address or an id */}
        {!typedAddress && !typedId && <CommandEmpty>Nothing matches. Paste an address (0x…) or a position id.</CommandEmpty>}
        {typedAddress && (
          <CommandGroup forceMount heading="Address">
            <CommandItem forceMount value={`address ${typedAddress}`} onSelect={() => go(`/account/${typedAddress}`)}>
              <WalletIcon /> View <span className="font-mono">{typedAddress.slice(0, 6)}…{typedAddress.slice(-4)}</span>&apos;s portfolio
            </CommandItem>
          </CommandGroup>
        )}
        {typedId && (
          <CommandGroup forceMount heading="Position">
            {chainList.map((c) => (
              <CommandItem key={c.id} forceMount value={`position ${typedId} ${c.name}`} onSelect={() => go(`/position/${c.key}/${typedId}`)}>
                <ChainLogo chain={c} size={14} /> Position #{typedId} on {c.name}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        <CommandGroup heading="Go to">
          <CommandItem value="portfolio home" onSelect={() => go(address ? `/account/${address}` : `/account/${testnet.demoWallet}`)}>
            <HomeIcon /> {address ? "Your portfolio" : "The demo wallet's portfolio"}
          </CommandItem>
          <CommandItem value="pools liquidity tvl volume open position" onSelect={() => go("/pools")}>
            <LayersIcon /> Pools
          </CommandItem>
          <CommandItem value="status latency watcher contracts" onSelect={() => go("/status")}>
            <ActivityIcon /> Status
          </CommandItem>
          <CommandItem value="settings permissions budgets leave" onSelect={() => go("/settings")}>
            <SettingsIcon /> Settings
          </CommandItem>
          <CommandItem value="docs documentation guide" onSelect={() => go(DOCS_URL)}>
            <BookOpenIcon /> Docs
          </CommandItem>
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Actions">
          {address ? (
            <CommandItem value="open a position with rules new" onSelect={() => go(`/account/${address}?open=1`)}>
              <PlusIcon /> Open a position with rules
            </CommandItem>
          ) : (
            <CommandItem
              value="try test wallet connect"
              onSelect={() => {
                onClose();
                wayIn.open();
              }}
            >
              <FlaskConicalIcon /> Try it now, or connect a wallet
            </CommandItem>
          )}
        </CommandGroup>
        {positions.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Your positions">
              {positions.map((p) => {
                const chain = chainById(p.chainId);
                const pool = chain && p.pool ? poolOn(chain, p.pool) : undefined;
                return (
                  <CommandItem key={p.id} value={`position ${p.tokenId} ${chain?.name ?? ""} ${pool?.label ?? ""}`} onSelect={() => go(`/position/${chain?.key}/${p.tokenId}`)}>
                    {chain ? <ChainLogo chain={chain} size={14} /> : <LayersIcon />} #{p.tokenId}
                    <span className="text-ink-3">{pool?.label ?? chain?.name}</span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </>
        )}
      </CommandList>
      {/* key hints only where there's a keyboard */}
      <div className="hidden items-center justify-between border-t px-3 py-2 text-xs text-ink-3 sm:flex">
        <span>↑↓ to move · ↵ to open</span>
        <CommandShortcut>⌘K</CommandShortcut>
      </div>
    </CommandDialog>
  );
}
