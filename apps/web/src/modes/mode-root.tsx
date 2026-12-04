"use client";
// Testnet and Mainnet in one app, switched in place (Settings → Testnet mode). The server always renders the build's
// own mode; the browser reads the wanted one (`?mode=` first, then the cookie) and, if it differs, switches before the
// page shows: the head script (MODE_SCRIPT) hides the page until this has run, so the other mode never flashes.
// A switch reassigns the mode's live bindings (setMode), then remounts everything under a cache of its own, so no
// screen, query or wallet read from one world is ever shown in the other.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { type ReactNode, createContext, useCallback, useContext, useLayoutEffect, useRef, useState } from "react";
import { BUILD_MODE, MODE, MODE_COOKIE, type Mode, setMode } from "@/modes/testnet";

const ModeContext = createContext<{ mode: Mode; switchTo: (m: Mode, o?: { stay?: boolean }) => void; leaving: () => boolean }>({
  mode: BUILD_MODE,
  switchTo: () => {},
  leaving: () => false,
});

/** The mode on screen and the switch, for the drawer's Settings and anything that offers the other mode. */
export const useMode = () => useContext(ModeContext);

const isMode = (v: unknown): v is Mode => v === "testnet" || v === "mainnet";

function wantedMode(): Mode {
  const q = new URLSearchParams(window.location.search).get("mode");
  if (isMode(q)) return q;
  const c = document.cookie.match(new RegExp(`(?:^|; )${MODE_COOKIE}=(testnet|mainnet)`))?.[1];
  return isMode(c) ? c : BUILD_MODE;
}

const remember = (m: Mode) => {
  document.cookie = `${MODE_COOKIE}=${m}; path=/; max-age=31536000; samesite=lax`;
};

/** An object page names a thing in one world: after a switch, land on that kind's list in the other. */
function landingAfterSwitch(pathname: string): string | null {
  if (pathname.startsWith("/positions/v4/")) return "/";
  if (pathname.startsWith("/explore/pools/") || pathname.startsWith("/explore/tokens/")) return "/explore/pools";
  return null;
}

function newClient() {
  return new QueryClient({ defaultOptions: { queries: { staleTime: 10_000, refetchOnWindowFocus: true, retry: 2 } } });
}

export function ModeRoot({ children, onLeaveTestnet }: { children: ReactNode; onLeaveTestnet?: () => void }) {
  const [mode, setModeState] = useState<Mode>(BUILD_MODE);
  const clients = useRef(new Map<Mode, QueryClient>());
  const router = useRouter();
  // a switch the person made from an object page: that page re-renders in the new mode for a moment before the list
  // loads, and must not switch back to show its object (a Testnet pool turned Testnet straight back on)
  const left = useRef<{ path: string; at: number } | null>(null);
  const leaving = useCallback(() => !!left.current && left.current.path === window.location.pathname && Date.now() - left.current.at < 5_000, []);

  // before the first paint: take the wanted mode, keep it, and drop `?mode=` from the address (the cookie holds it)
  useLayoutEffect(() => {
    const m = wantedMode();
    const url = new URL(window.location.href);
    if (url.searchParams.has("mode")) {
      remember(m);
      url.searchParams.delete("mode");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    }
    if (m !== MODE) setMode(m);
    setModeState(m);
    document.documentElement.dataset.mode = m;
    document.documentElement.removeAttribute("data-mode-pending");
  }, []);

  const switchTo = useCallback(
    (m: Mode, o?: { stay?: boolean }) => {
      if (m === MODE) return;
      if (m === "mainnet") onLeaveTestnet?.();
      setMode(m);
      remember(m);
      document.documentElement.dataset.mode = m;
      setModeState(m);
      // the address is read when pressed: the root never reads URL data, which would block prerendering
      const to = o?.stay ? null : landingAfterSwitch(window.location.pathname);
      if (to) {
        left.current = { path: window.location.pathname, at: Date.now() };
        router.push(to);
      }
    },
    [onLeaveTestnet, router],
  );

  let client = clients.current.get(mode);
  if (!client) {
    client = newClient();
    clients.current.set(mode, client);
  }

  return (
    <ModeContext.Provider value={{ mode, switchTo, leaving }}>
      <QueryClientProvider client={client} key={mode}>
        {children}
      </QueryClientProvider>
    </ModeContext.Provider>
  );
}
