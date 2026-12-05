"use client";
// The object pages' client halves. A page's server half checks only that the thing exists in either mode (the
// server renders one mode, the browser may be in the other); these resolve it in the mode on screen. A pool or token
// that lives only in the other world switches to that world, so a link always opens what it names.
import { useEffect } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { knownPools } from "@/features/pools/pool-stats";
import { PoolScreen } from "@/features/pools/pool-screen";
import { PositionScreen } from "@/features/position/position-screen";
import { TokenScreen } from "@/features/tokens/token-screen";
import { findToken } from "@/features/tokens/tokens";
import { useMode } from "@/modes/mode-root";
import { type ChainKey, type Mode, configFor } from "@/modes/testnet";

const other = (m: Mode): Mode => (m === "testnet" ? "mainnet" : "testnet");

/** Switch to the world that has the thing, staying on this page; a frame shows meanwhile. */
function SwitchTo({ mode }: { mode: Mode }) {
  const { switchTo, leaving } = useMode();
  // not while the person is leaving this page for the other mode's list
  useEffect(() => {
    if (!leaving()) switchTo(mode, { stay: true });
  }, [mode, switchTo, leaving]);
  return <Skeleton className="h-96 w-full rounded-lg" />;
}

export function PoolRoute({ chainKey, id }: { chainKey: ChainKey; id: string }) {
  const { mode } = useMode();
  const find = (m: Mode) => {
    const c = configFor(m).chains[chainKey];
    if (!c) return null;
    const pool = knownPools(c).find((p) => p.id.toLowerCase() === id.toLowerCase());
    return pool ? { c, pool } : null;
  };
  const here = find(mode);
  if (here) return <PoolScreen chain={here.c} pool={here.pool} />;
  return <SwitchTo mode={other(mode)} />;
}

export function TokenRoute({ chainKey, token }: { chainKey: ChainKey; token: string }) {
  const { mode } = useMode();
  const find = (m: Mode) => {
    const c = configFor(m).chains[chainKey];
    if (!c) return null;
    const t = findToken(c, token);
    return t ? { c, t } : null;
  };
  const here = find(mode);
  if (here) return <TokenScreen chain={here.c} t={here.t} />;
  return <SwitchTo mode={other(mode)} />;
}

/** A position's number exists on either world's chain: it opens in the mode on screen (links carry `?mode=`). */
export function PositionRoute({ chainKey, tokenId }: { chainKey: ChainKey; tokenId: string }) {
  const { mode } = useMode();
  // a chain only one world has (Arbitrum, Robinhood Chain: Mainnet) opens in that world
  const c = configFor(mode).chains[chainKey];
  if (!c) return <SwitchTo mode={other(mode)} />;
  return <PositionScreen key={mode} chainId={c.id} tokenId={tokenId} />;
}
