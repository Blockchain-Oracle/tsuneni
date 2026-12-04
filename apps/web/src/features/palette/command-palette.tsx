"use client";
// Search (B3), on "/" and ⌘K (Ctrl K), the header's field and its icon: tokens, pools, wallets and positions in the
// mode on screen, filtered by network, with your recent picks first. An address opens its portfolio and a number a
// position on each chain; typing a page's name ("status", "docs", "tour") offers that page too.

import { Command as CommandPrimitive } from "cmdk";
import { ActivityIcon, BookOpenIcon, ChevronDownIcon, CompassIcon, LayersIcon, PlayCircleIcon, SearchIcon, SettingsIcon, SparklesIcon, TrophyIcon, WalletIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { ChainLogo, PairLogo, TokenMark } from "@/components/marks/token-pair";
import { WalletPicture } from "@/components/marks/wallet-picture";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useAccountIndex, useLivePositions } from "@/features/data/hooks";
import { usePoolEntries } from "@/features/explore/explore-data";
import { Move } from "@/features/explore/explore-table";
import { pct } from "@/lib/format";
import { stable } from "@/features/explore/money";
import { useTokenRows } from "@/features/explore/tokens-table";
import { feeTier, knownPools } from "@/features/pools/pool-stats";
import { tokenHref, tokensOf } from "@/features/tokens/tokens";
import { TOUR_EVENT } from "@/features/tour/tour";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { useMedia } from "@/hooks/use-media";
import { asAddress } from "@/lib/address";
import { shortHash } from "@/lib/format";
import { frameFor } from "@/lib/price";
import { cn } from "@/lib/utils";
import { useMode } from "@/modes/mode-root";
import { type ChainConfig, chainById, chainList, DOCS_URL, poolOn, testnet } from "@/modes/testnet";

type Palette = { open: () => void };
const PaletteContext = createContext<Palette>({ open: () => {} });

export const usePalette = () => useContext(PaletteContext);

/** Typing somewhere already: "/" is a character there, not the shortcut. */
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

export function PaletteProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey && !typing(e.target)) {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const value = useMemo(() => ({ open: () => setOpen(true) }), []);
  return (
    <PaletteContext.Provider value={value}>
      {children}
      {open && <SearchModal onClose={() => setOpen(false)} />}
    </PaletteContext.Provider>
  );
}

type Tab = "all" | "tokens" | "pools" | "wallets" | "positions";
const TABS: { key: Tab; label: string }[] = [
  { key: "all", label: "All" },
  { key: "tokens", label: "Tokens" },
  { key: "pools", label: "Pools" },
  { key: "wallets", label: "Wallets" },
  { key: "positions", label: "Positions" },
];

type Hit = { id: string; kind: Exclude<Tab, "all"> | "page"; label: string; detail?: string; href: string; chainId?: number; poolId?: string; inRange?: boolean | null; words: string };
type Recent = Omit<Hit, "words">;

const RECENT_MAX = 30;
const recentKey = (mode: string) => `tsuneni.search.recent.${mode}`;
function readRecent(mode: string): Recent[] {
  try {
    return JSON.parse(localStorage.getItem(recentKey(mode)) ?? "[]") as Recent[];
  } catch {
    return [];
  }
}

const PAGES: { label: string; href: string; words: string; icon: typeof ActivityIcon }[] = [
  { label: "Explore pools", href: "/explore/pools", words: "explore pools liquidity tvl volume", icon: LayersIcon },
  { label: "Copy: top traders", href: "/copy?kind=traders", words: "copy leaders traders best follow board", icon: TrophyIcon },
  { label: "Copy: top liquidity providers", href: "/copy", words: "copy leaders lps liquidity providers board", icon: TrophyIcon },
  { label: "Your positions", href: "/positions", words: "positions pool my", icon: LayersIcon },
  { label: "Status", href: "/status", words: "status latency watcher contracts health", icon: ActivityIcon },
  { label: "Settings", href: "/settings", words: "settings permissions budgets telegram leave key", icon: SettingsIcon },
  { label: "Demo", href: "/demo", words: "demo video walkthrough", icon: PlayCircleIcon },
  { label: "AI connector", href: "/ai", words: "ai claude chatgpt mcp connector use it in your ai app", icon: SparklesIcon },
  { label: "Docs", href: DOCS_URL, words: "docs documentation guide help", icon: BookOpenIcon },
  { label: "Take the tour", href: "#tour", words: "tour help how it works guide", icon: CompassIcon },
];

/** "All networks": the mode's chains side by side. */
function AllNetworks() {
  return (
    <span className="flex gap-0.5" aria-hidden>
      {chainList.map((c) => (
        <ChainLogo key={c.id} chain={c} size={16} />
      ))}
    </span>
  );
}

function NetworkFilter({ chain, onChange }: { chain: ChainConfig | null; onChange: (c: ChainConfig | null) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="inline-flex h-8 shrink-0 items-center gap-1 rounded-[16px] bg-surface2 pr-2 pl-1.5 text-sm text-neutral2 outline-none hover:bg-surface2-hovered" aria-label={chain ? chain.name : "All networks"}>
          {chain ? (
            <ChainLogo chain={chain} size={20} />
          ) : (
            <AllNetworks />
          )}
          <ChevronDownIcon className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem onSelect={() => onChange(null)}>
          <AllNetworks />
          All networks {!chain && <span className="ml-auto text-accent1-ink">✓</span>}
        </DropdownMenuItem>
        {chainList.map((c) => (
          <DropdownMenuItem key={c.id} onSelect={() => onChange(c)}>
            <ChainLogo chain={c} size={20} /> {c.name} {chain?.id === c.id && <span className="ml-auto text-accent1-ink">✓</span>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function HitIcon({ hit }: { hit: Recent }) {
  const chain = hit.chainId ? chainById(hit.chainId) : undefined;
  if (hit.kind === "tokens" && chain) {
    const t = tokensOf(chain).find((x) => tokenHref(x) === hit.href);
    if (t)
      return (
        <TokenMark token={t.token} chain={chain} size={36} />
      );
  }
  if (hit.kind === "pools" && chain) {
    const p = knownPools(chain).find((x) => hit.href.endsWith(x.id));
    const f = p ? frameFor(chain, p.key.currency0, p.key.currency1) : undefined;
    if (f) return <PairLogo base={f.base} quote={f.quote} chain={chain} size={36} />;
  }
  if (hit.kind === "positions" && chain && hit.poolId) {
    const p = poolOn(chain, hit.poolId);
    const f = p ? frameFor(chain, p.key.currency0, p.key.currency1) : undefined;
    if (f) return <PairLogo base={f.base} quote={f.quote} chain={chain} size={36} />;
  }
  if (hit.kind === "wallets") return <WalletPicture address={hit.href.split("/").pop() ?? ""} size={36} />;
  const Icon = hit.kind === "positions" ? LayersIcon : (PAGES.find((p) => p.href === hit.href)?.icon ?? SearchIcon);
  return (
    <span className="flex size-9 items-center justify-center rounded-full bg-surface2 text-neutral2">
      <Icon className="size-5" />
    </span>
  );
}

function SearchModal({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const { mode } = useMode();
  const { address } = useConnectedWallet();
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [chain, setChain] = useState<ChainConfig | null>(null);
  const [recent, setRecent] = useState<Recent[]>(() => readRecent(mode));
  const idx = useAccountIndex(address ?? "");
  const query = q.trim().toLowerCase();
  const typedAddress = asAddress(q.trim());
  const typedId = /^#?\d{1,9}$/.test(q.trim()) ? q.trim().replace("#", "") : null;
  const chains = chain ? [chain] : chainList;
  // a typed id is looked up on each chain (owner, pool, range) once typing pauses: an id that isn't there isn't offered
  const [lookId, setLookId] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setLookId(typedId), 300);
    return () => clearTimeout(t);
  }, [typedId]);
  const looked = useLivePositions(lookId ? chains.map((c) => ({ chainId: c.id, tokenId: lookId })) : []);
  const lookedKey = looked.map((r) => `${r.status}${r.data?.missing ? "m" : ""}${r.data?.tick ?? ""}`).join();

  const hits = useMemo(() => {
    const out: Hit[] = [];
    for (const c of chains) {
      for (const t of tokensOf(c)) out.push({ id: `t-${c.id}-${t.key}`, kind: "tokens", label: t.native ? "Ether" : t.token.name, detail: `${t.token.symbol} · ${c.name}`, href: tokenHref(t), chainId: c.id, words: `${t.token.symbol} ${t.token.name} ${t.token.address} ${c.name}`.toLowerCase() });
      for (const p of knownPools(c)) out.push({ id: `p-${c.id}-${p.id}`, kind: "pools", label: p.label.split(" ")[0]!, detail: `v4 · ${feeTier(p.key.fee)} · ${c.name}`, href: `/explore/pools/${c.key}/${p.id}`, chainId: c.id, words: `${p.label} ${p.id} ${c.name}`.toLowerCase() });
    }
    // wallets: the one typed, yours and the demo wallet
    const wallets = [typedAddress, address, testnet.demoWallet].filter((a, i, all): a is `0x${string}` => !!a && all.findIndex((b) => b?.toLowerCase() === a.toLowerCase()) === i);
    for (const w of wallets)
      out.push({ id: `w-${w}`, kind: "wallets", label: shortHash(w), detail: w.toLowerCase() === address?.toLowerCase() ? "Your wallet" : w.toLowerCase() === testnet.demoWallet.toLowerCase() ? "Demo wallet" : "Wallet", href: `/portfolio/${w}`, words: `${w} ${w === address ? "your wallet me" : "demo wallet"}`.toLowerCase() });
    // positions: the id typed on each chain, then your open ones
    if (typedId && lookId === typedId)
      chains.forEach((c, i) => {
        const r = looked[i];
        const live = r?.data;
        if (!r || r.isError || live?.missing) return;
        const pool = live ? poolOn(c, live.poolId) : undefined;
        const pair = pool ? pool.label.split(" ")[0]! : live ? `${live.symbols[0]}/${live.symbols[1]}` : null;
        const state = !live ? "Looking it up…" : live.liquidity === 0n ? "Closed" : live.tick >= live.tickLower && live.tick < live.tickUpper ? "In range" : "Out of range";
        out.push({
          id: `x-${c.id}-${typedId}`,
          kind: "positions",
          label: `Position #${typedId}${pair ? ` · ${pair}` : ""}`,
          detail: `${state} · ${c.name}`,
          href: `/positions/v4/${c.key}/${typedId}`,
          chainId: c.id,
          poolId: live?.poolId,
          inRange: live && live.liquidity > 0n ? live.tick >= live.tickLower && live.tick < live.tickUpper : null,
          words: typedId,
        });
      });
    for (const p of (idx.data?.positions ?? []).filter((x) => x.state === "open" && chains.some((c) => c.id === x.chainId))) {
      const c = chainById(p.chainId);
      const pool = c && p.pool ? poolOn(c, p.pool) : undefined;
      out.push({ id: `o-${p.id}`, kind: "positions", label: `#${p.tokenId} · ${pool?.label ?? "position"}`, detail: c?.name, href: `/positions/v4/${c?.key}/${p.tokenId}`, chainId: p.chainId, poolId: p.pool ?? undefined, words: `${p.tokenId} ${pool?.label ?? ""} ${c?.name ?? ""} your position`.toLowerCase() });
    }
    for (const p of PAGES) out.push({ id: `g-${p.href}`, kind: "page", label: p.label, href: p.href, words: p.words });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `looked` is a new array each render; lookedKey tracks what matters
  }, [chains, typedAddress, typedId, address, idx.data, lookId, lookedKey]);

  const match = (h: Hit) => {
    if (!query) return true;
    if (h.kind === "wallets" && typedAddress) return h.href.toLowerCase().endsWith(typedAddress.toLowerCase());
    if (h.kind === "positions" && typedId) return h.words.split(" ")[0] === typedId || h.words.startsWith(typedId);
    return query.split(/\s+/).every((w) => h.words.includes(w));
  };
  // each token's price and day, each pool's day's volume and APR: the figures the reference puts on its rows, labelled,
  // in USDC on Testnet (no "$" on a test token)
  const pools = usePoolEntries("all");
  const tokens = useTokenRows(pools.entries, "all");
  const figures = new Map<string, { top: string; bottom: ReactNode; rank: number }>();
  for (const e of pools.entries)
    figures.set(`/explore/pools/${e.chain.key}/${e.pool.id}`, {
      top: `${stable(e.day.volume)} vol`,
      // a pool too new for an APR shows its TVL instead
      bottom: <span className="text-neutral2">{e.day.apr != null ? `${pct(e.day.apr)} APR` : `${stable(e.day.tvl)} TVL`}</span>,
      rank: e.day.volume ?? -1,
    });
  for (const t of tokens.rows)
    figures.set(tokenHref(t), { top: t.price == null ? "—" : stable(t.price, { compact: false }), bottom: <Move value={t.d1} />, rank: t.volume ?? -1 });
  const of = (kind: Hit["kind"]) =>
    hits.filter((h) => h.kind === kind && match(h)).sort((a, b) => (kind === "pools" || kind === "tokens" ? (figures.get(b.href)?.rank ?? -1) - (figures.get(a.href)?.rank ?? -1) : 0));

  const go = (h: Recent) => {
    // newest first, once each, kept per mode
    // a position's range state is read live, never kept
    const next = [{ ...h, inRange: undefined }, ...readRecent(mode).filter((r) => r.id !== h.id)].slice(0, RECENT_MAX);
    localStorage.setItem(recentKey(mode), JSON.stringify(next));
    onClose();
    if (h.href === "#tour") window.dispatchEvent(new Event(TOUR_EVENT));
    else if (h.href.startsWith("http")) window.location.href = h.href;
    else router.push(h.href);
  };

  const shownRecent = recent.filter((r) => (tab === "all" || r.kind === tab) && (!chain || !r.chainId || r.chainId === chain.id)).slice(0, 5);
  const sections: { title: string; items: Recent[]; clear?: boolean }[] = [];
  if (!query) {
    if (shownRecent.length) sections.push({ title: "Recent", items: shownRecent, clear: true });
    if (tab === "all" || tab === "tokens") sections.push({ title: "Tokens by 24H volume", items: of("tokens") });
    if (tab === "all" || tab === "pools") sections.push({ title: "Pools by 24H volume", items: of("pools") });
    if (tab === "wallets") sections.push({ title: "Wallets", items: of("wallets") });
    if (tab === "positions") sections.push({ title: address ? "Your open positions" : "Positions", items: of("positions") });
  } else {
    if (tab === "all" || tab === "wallets") sections.push({ title: "Wallets", items: of("wallets") });
    if (tab === "all" || tab === "positions") sections.push({ title: "Positions", items: of("positions") });
    if (tab === "all" || tab === "tokens") sections.push({ title: "Tokens", items: of("tokens") });
    if (tab === "all" || tab === "pools") sections.push({ title: "Pools", items: of("pools") });
    if (tab === "all") sections.push({ title: "Pages", items: of("page") });
  }
  const visible = sections.filter((s) => s.items.length > 0);
  // a phone's field sits beside the network filter and Cancel: the long hint doesn't fit there
  const phone = useMedia("(max-width: 639px)");

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="top-3 bottom-auto flex max-h-[85dvh] flex-col gap-0 overflow-hidden rounded-lg border-b p-0 before:hidden sm:top-[88px] sm:max-h-[520px] sm:max-w-[540px] sm:translate-y-0 sm:rounded-xl sm:p-0 min-[1281px]:sm:max-w-[640px]"
      >
        <DialogTitle className="sr-only">Search</DialogTitle>
        <DialogDescription className="sr-only">Tokens, pools, wallets and positions</DialogDescription>
        <CommandPrimitive shouldFilter={false} loop className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 items-center gap-2 border-b border-surface3 px-4 py-3">
            <SearchIcon className="size-5 shrink-0 text-neutral2" aria-hidden />
            <CommandPrimitive.Input
              value={q}
              onValueChange={setQ}
              autoFocus
              placeholder={phone ? "Search" : "Search by name, symbol, address or position id"}
              className="h-8 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-neutral3"
            />
            <NetworkFilter chain={chain} onChange={setChain} />
            <button type="button" onClick={onClose} className="shrink-0 text-base text-accent1-ink sm:hidden">
              Cancel
            </button>
          </div>
          <div className="flex shrink-0 gap-4 overflow-x-auto px-4 pt-3 pb-1" role="tablist" aria-label="What to search">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={cn("h-8 shrink-0 text-base outline-none focus-visible:underline", tab === t.key ? "text-neutral1" : "text-neutral2 hover:text-neutral1")}
              >
                {t.label}
              </button>
            ))}
          </div>
          <CommandPrimitive.List className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            {visible.length === 0 && (
              <p className="px-2 py-8 text-center text-base text-neutral2">
                {query ? (
                  <>
                    No results found for <span className="text-neutral1">&ldquo;{q.trim()}&rdquo;</span>
                  </>
                ) : tab === "positions" ? (
                  "No open positions. Type a position id to open one."
                ) : (
                  "Type to search"
                )}
              </p>
            )}
            {visible.map((s) => (
              <CommandPrimitive.Group
                key={s.title}
                heading={
                  <span className="flex items-center justify-between">
                    {s.title}
                    {s.clear && (
                      <button
                        type="button"
                        onClick={() => {
                          localStorage.removeItem(recentKey(mode));
                          setRecent([]);
                        }}
                        className="text-sm text-neutral2 hover:text-neutral1"
                      >
                        Clear
                      </button>
                    )}
                  </span>
                }
                className="pt-2 **:[[cmdk-group-heading]]:px-2 **:[[cmdk-group-heading]]:py-1.5 **:[[cmdk-group-heading]]:text-sm **:[[cmdk-group-heading]]:text-neutral2"
              >
                {s.items.map((h) => {
                  const c = h.chainId ? chainById(h.chainId) : undefined;
                  return (
                    <CommandPrimitive.Item
                      key={`${s.title}-${h.id}`}
                      value={`${s.title}-${h.id}`}
                      onSelect={() => go(h)}
                      className="flex h-14 cursor-pointer items-center gap-3 rounded-md px-2 data-[selected=true]:bg-surface2"
                    >
                      <HitIcon hit={h} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-base">{h.label}</span>
                        {h.detail && <span className="block truncate text-sm text-neutral2">{h.detail}</span>}
                      </span>
                      {figures.has(h.href) && (
                        <span className="flex shrink-0 flex-col items-end text-right text-sm num">
                          <span className="text-base text-neutral1">{figures.get(h.href)!.top}</span>
                          {figures.get(h.href)!.bottom}
                        </span>
                      )}
                      {h.kind === "positions" && h.inRange != null && (
                        <span className={cn("size-2 shrink-0 rounded-full", h.inRange ? "bg-success" : "bg-warning")} aria-hidden />
                      )}
                      {c && h.kind !== "tokens" && h.kind !== "pools" && h.kind !== "positions" && <ChainLogo chain={c} size={16} />}
                      {h.kind === "wallets" && <WalletIcon className="size-4 text-neutral3" aria-hidden />}
                    </CommandPrimitive.Item>
                  );
                })}
              </CommandPrimitive.Group>
            ))}
          </CommandPrimitive.List>
        </CommandPrimitive>
        <div className="hidden items-center justify-between border-t border-surface3 px-4 py-2 text-xs text-neutral2 sm:flex">
          <span>↑↓ to move · ↵ to open · esc to close</span>
          <span>
            <kbd className="rounded-[6px] bg-surface3 px-1.5">/</kbd> or <kbd className="rounded-[6px] bg-surface3 px-1.5">⌘K</kbd>
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
