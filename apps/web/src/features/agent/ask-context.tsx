"use client";
// Ask Tsuneni's open state, shared by the header's Ask, the inbox's Plan it and the panel. From a 1025 px window the open
// panel sits beside the page and narrows it, and the page lays itself out by its own width (html[data-ask] and the
// page container in globals.css); below that it's a full-height sheet over it.
// It stays open across page changes; the conversation lives in the panel's chat (./use-agent-chat.ts), and the page
// it's beside in usePageContext.
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { getAddress, isAddress } from "viem";
import type { PlanStep } from "@/agent/steps";
import { tradePairs } from "@/features/trade/pair-list";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { shortHash } from "@/lib/format";
import { chainList, testnet } from "@/modes/testnet";

/** Where the person is, as the agent hears it (data, not instructions), and the chip that names it. `mine`: the page's
 *  wallet is the one connected. */
export type PageContext = { path: string; chain?: string; poolId?: string; tokenId?: string; address?: string; mine?: boolean; label: string | null };

type Ask = {
  open: boolean;
  show: () => void;
  close: () => void;
  toggle: () => void;
  /** open with a first message (Plan it, a starter): the panel sends it once */
  ask: (text: string) => void;
  pending: string | null;
  clearPending: () => void;
  /** a plan a link handed over (src/agent/plan-link.ts): the panel shows it checked for this wallet, with Approve */
  linked: PlanStep[] | null;
  showPlan: (steps: PlanStep[]) => void;
  clearLinked: () => void;
};

const Ctx = createContext<Ask | null>(null);

export function useAsk(): Ask {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAsk outside AskProvider");
  return v;
}

const chainName = (key: string) => chainList.find((c) => c.key === key)?.name.replace(/ Sepolia$/, "") ?? key;

/** A wallet page's subject, named as the page names it: yours, the demo wallet, or an address. */
function walletPage(path: string, raw: string, me: string | undefined): PageContext {
  const address = isAddress(raw, { strict: false }) ? getAddress(raw) : raw;
  const mine = !!me && me.toLowerCase() === address.toLowerCase();
  const who = mine ? "Your wallet" : address.toLowerCase() === testnet.demoWallet.toLowerCase() ? "Demo wallet" : "Wallet";
  return { path, address, mine, label: `${who} ${shortHash(address)}` };
}

/** The page's subject from its path: a pool, a position, a wallet, a ticket's pair. Portfolio with no address shows
 *  the demo wallet until a wallet connects (then it moves to the wallet's own address). */
function pageOf(path: string, q: URLSearchParams, me: string | undefined): PageContext {
  const pool = /^\/explore\/pools\/([a-z]+)\/(0x[0-9a-fA-F]{64})/.exec(path);
  const position = /^\/positions\/v4\/([a-z]+)\/(\d+)/.exec(path);
  const wallet = /^\/portfolio\/(0x[0-9a-fA-F]{40})/.exec(path);
  const pairLabel = (chain: string, id: string) => {
    const p = tradePairs().find((x) => x.chain.key === chain && x.pool.id.toLowerCase() === id.toLowerCase());
    return p ? `${p.frame.base.symbol}/${p.frame.quote.symbol} ${p.pool.label.replace(/^\S+\s/, "")} · ${chainName(chain)}` : `A pool on ${chainName(chain)}`;
  };
  if (pool) return { path, chain: pool[1], poolId: pool[2], label: pairLabel(pool[1]!, pool[2]!) };
  if (position) return { path, chain: position[1], tokenId: position[2], label: `Position #${position[2]} · ${chainName(position[1]!)}` };
  if (wallet) return walletPage(path, wallet[1]!, me);
  if (!me && /^\/(portfolio|positions)\/?$/.test(path)) return walletPage(path, testnet.demoWallet, me);
  if (path === "/trade") {
    const chain = q.get("chain") ?? tradePairs()[0]?.chain.key ?? "base";
    const id = q.get("pool") ?? tradePairs().find((p) => p.chain.key === chain)?.pool.id;
    return id ? { path, chain, poolId: id, label: pairLabel(chain, id) } : { path, label: null };
  }
  return { path, label: null };
}

/** The page the panel is beside (useSearchParams: render it under a Suspense boundary, or every page renders on the client). */
export function usePageContext(): PageContext {
  const path = usePathname();
  const q = useSearchParams();
  const { address: me } = useConnectedWallet();
  return useMemo(() => pageOf(path, new URLSearchParams(q.toString()), me), [path, q, me]);
}

export function AskProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [linked, setLinked] = useState<PlanStep[] | null>(null);

  useEffect(() => {
    if (open) document.documentElement.dataset.ask = "open";
    else delete document.documentElement.dataset.ask;
  }, [open]);

  const show = useCallback(() => setOpen(true), []);
  const close = useCallback(() => setOpen(false), []);
  const toggle = useCallback(() => setOpen((o) => !o), []);
  const ask = useCallback((text: string) => {
    setPending(text);
    setOpen(true);
  }, []);
  const clearPending = useCallback(() => setPending(null), []);
  const showPlan = useCallback((steps: PlanStep[]) => {
    setLinked(steps);
    setOpen(true);
  }, []);
  const clearLinked = useCallback(() => setLinked(null), []);

  const value = useMemo(
    () => ({ open, show, close, toggle, ask, pending, clearPending, linked, showPlan, clearLinked }),
    [open, show, close, toggle, ask, pending, clearPending, linked, showPlan, clearLinked],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
