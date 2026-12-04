"use client";
// ⌘K (Ctrl K): go anywhere from the keyboard (the first-run flow, the shell). Places, your open positions, and what
// you type: an address opens its Portfolio, a number opens that position on either chain. The top bar's field and
// the phone's Find tab open the same palette.

import { ActivityIcon, BookOpenIcon, CompassIcon, FlaskConicalIcon, HomeIcon, LayersIcon, PlayCircleIcon, PlusIcon, SettingsIcon, SparklesIcon, TrophyIcon, WalletIcon } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { otherModeHref } from "@/lib/mode-href";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { ChainLogo, TokenLogo, TokenPair } from "@/components/marks/token-pair";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { tokenHref, tokensOf } from "@/features/tokens/tokens";
import { knownPools } from "@/features/pools/pool-stats";
import { TOUR_EVENT } from "@/components/shell/help-menu";
import { frameFor } from "@/lib/price";
import { describe, glyphOf, ruleName, stateOf } from "@/lib/rules";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut } from "@/components/ui/command";
import { useAccountIndex } from "@/features/data/hooks";
import { useWayIn } from "@/features/try/way-in";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { asAddress } from "@/lib/address";
import { chainById, chainList, DOCS_URL, IS_TESTNET, poolOn, testnet } from "@/modes/testnet";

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
  const pathname = usePathname();

  const wayIn = useWayIn();
  const { address } = useConnectedWallet();
  const otherMode = otherModeHref(pathname, !!address, typeof window === "undefined" ? "" : window.location.search);
  const [q, setQ] = useState("");
  const idx = useAccountIndex(address ?? "");
  const typedAddress = asAddress(q.trim());
  const typedId = /^#?\d{1,9}$/.test(q.trim()) ? q.trim().replace("#", "") : null;
  const positions = (idx.data?.positions ?? []).filter((p) => p.state === "open").slice(0, 8);
  const searching = q.trim().length > 0;
  // your live rules, findable by what they do ("exit", "keep", a price), each opening its position or Portfolio
  const rules = (idx.data?.rules ?? []).filter((r) => !["deleted", "completed", "retired"].includes(stateOf(r))).slice(0, 12);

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
          <button type="button" onClick={onClose} className="shrink-0 text-sm text-signal-ink sm:hidden">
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
              <WalletIcon /> View{" "}
              <span className="font-mono">
                {typedAddress.slice(0, 6)}…{typedAddress.slice(-4)}
              </span>
              &apos;s portfolio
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
          <CommandItem value="leaders leaderboard top lps traders follow copy best wallets" onSelect={() => go("/leaders")}>
            <TrophyIcon /> Leaders
          </CommandItem>
          <CommandItem value="status latency watcher contracts" onSelect={() => go("/status")}>
            <ActivityIcon /> Status
          </CommandItem>
          <CommandItem value="settings permissions budgets leave" onSelect={() => go("/settings")}>
            <SettingsIcon /> Settings
          </CommandItem>
          <CommandItem value="demo video walkthrough" onSelect={() => go("/demo")}>
            <PlayCircleIcon /> Demo
          </CommandItem>
          <CommandItem value="ai assistant claude chatgpt mcp connector" onSelect={() => go("/ai")}>
            <SparklesIcon /> Use in your AI app
          </CommandItem>
          <CommandItem value="docs documentation guide" onSelect={() => go(DOCS_URL)}>
            <BookOpenIcon /> Docs
          </CommandItem>
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Actions">
          {address ? (
            <CommandItem value="open a position with rules new" onSelect={() => go(IS_TESTNET ? `/account/${address}?open=1` : "/pools")}>
              <PlusIcon /> {IS_TESTNET ? "Open a position with rules" : "Add liquidity with rules"}
            </CommandItem>
          ) : (
            <CommandItem
              value="try test wallet connect"
              onSelect={() => {
                onClose();
                wayIn.open();
              }}
            >
              <FlaskConicalIcon /> {IS_TESTNET ? "Try it now, or connect a wallet" : "Connect a wallet"}
            </CommandItem>
          )}
          {otherMode && (
            <CommandItem value={`switch mode ${IS_TESTNET ? "mainnet real" : "testnet test"}`} onSelect={() => go(otherMode)}>
              <FlaskConicalIcon /> {IS_TESTNET ? "Open this page on Mainnet" : "Open this page on Testnet"}
            </CommandItem>
          )}
          <CommandItem
            value="tour help how it works guide"
            onSelect={() => {
              onClose();
              window.dispatchEvent(new Event(TOUR_EVENT));
            }}
          >
            <CompassIcon /> Take the tour
          </CommandItem>
        </CommandGroup>
        {positions.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Your positions">
              {positions.map((p) => {
                const chain = chainById(p.chainId);
                const pool = chain && p.pool ? poolOn(chain, p.pool) : undefined;
                const frame = chain && pool ? frameFor(chain, pool.key.currency0, pool.key.currency1) : undefined;
                return (
                  <CommandItem
                    key={p.id}
                    value={`position ${p.tokenId} ${chain?.name ?? ""} ${pool?.label ?? ""}`}
                    onSelect={() => go(`/position/${chain?.key}/${p.tokenId}`)}
                  >
                    {frame && chain ? <TokenPair base={frame.base} quote={frame.quote} chain={chain} size={18} /> : <LayersIcon />}
                    <span className="font-mono">#{p.tokenId}</span>
                    <span className="text-ink-3">
                      {pool?.label ?? ""} · {chain?.name}
                    </span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </>
        )}
        {/* rules and pools join once you type: the first view stays short */}
        {searching && rules.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Your rules">
              {rules.map((r) => {
                const chain = chainById(r.chainId);
                const pool = chain && r.actionPool ? poolOn(chain, r.actionPool) : undefined;
                const frame = chain && pool ? frameFor(chain, pool.key.currency0, pool.key.currency1) : undefined;
                const onPosition = r.tokenId && r.tokenId !== "0";
                return (
                  <CommandItem
                    key={r.id}
                    value={`rule ${ruleName[glyphOf(r, frame)]} ${describe(r, frame)} ${r.tokenId ?? ""}`}
                    onSelect={() => go(onPosition ? `/position/${chain?.key}/${r.tokenId}` : `/account/${address}?tab=rules`)}
                  >
                    <RuleGlyph kind={glyphOf(r, frame)} />
                    <span className="truncate">{describe(r, frame)}</span>
                    <span className="ml-auto shrink-0 text-ink-3">{onPosition ? `#${r.tokenId}` : "order"}</span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </>
        )}
        {searching && <CommandSeparator />}
        {searching && (
          <CommandGroup heading="Pools">
            {chainList.flatMap((c) =>
              knownPools(c).map((p) => {
                const frame = frameFor(c, p.key.currency0, p.key.currency1);
                return (
                  <CommandItem key={`${c.id}-${p.id}`} value={`pool ${p.label} ${c.name}`} onSelect={() => go(`/pool/${c.key}/${p.id}`)}>
                    {frame ? <TokenPair base={frame.base} quote={frame.quote} chain={c} size={18} /> : <LayersIcon />}
                    {p.label}
                    <span className="text-ink-3">{c.name}</span>
                  </CommandItem>
                );
              }),
            )}
          </CommandGroup>
        )}
        {searching && (
          <CommandGroup heading="Tokens">
            {chainList.flatMap((c) =>
              tokensOf(c).map((t) => (
                <CommandItem key={`${c.id}-${t.key}`} value={`token ${t.token.symbol} ${t.token.name} ${c.name}`} onSelect={() => go(tokenHref(t))}>
                  <TokenLogo token={t.token} size={18} />
                  {t.token.symbol}
                  <span className="text-ink-3">{c.name}</span>
                </CommandItem>
              )),
            )}
          </CommandGroup>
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
