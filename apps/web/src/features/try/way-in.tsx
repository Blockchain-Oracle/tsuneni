"use client";
// Connect a wallet (B4): our own list over wagmi's connectors (the recent one first, then the wallets this browser
// announces, then the rest), with each wallet's pending, error and retry states; on Testnet, Try with a test wallet
// sits on top and funds it on both chains. One provider, so any button can ask for a wallet and continue where it was.

import { ArrowLeftIcon, ArrowRightIcon, FlaskConicalIcon, Loader2Icon, TriangleAlertIcon, WalletIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { type Connector } from "wagmi";
import type { Address } from "viem";
import { useAccount, useConnect, useDisconnect } from "wagmi";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useMounted } from "@/hooks/use-mounted";
import { pushQuery } from "@/hooks/use-query-flag";
import { shortHash } from "@/lib/format";
import { testWallet, testWalletAddress } from "@/lib/test-wallet";
import { cn } from "@/lib/utils";
import { ChainLogo, TokenLogo } from "@/components/marks/token-pair";
import { chainList, testnet } from "@/modes/testnet";
import { useMode } from "@/modes/mode-root";
import { Skeleton } from "@/components/ui/skeleton";
import { QrCode } from "./faucet-help";
import { wagmiConfig } from "@/lib/wagmi";
import { FundsChecklist } from "./funds-checklist";

export type WayInRequest = {
  /** what the person was about to do, for the line under the title ("add a rule") */
  action?: string;
  /** where to go once a wallet is ready (default: its Home) */
  then?: (address: Address) => void;
};

type WayIn = {
  /** ask for a wallet: Try or Connect */
  open: (r?: WayInRequest) => void;
  /** straight to the wallet list (a connected test wallet steps aside; its key stays in this browser) */
  connectOwn: () => void;
};

const Ctx = createContext<WayIn | null>(null);

export function useWayIn(): WayIn {
  const c = useContext(Ctx);
  if (!c) throw new Error("useWayIn outside WayInProvider");
  return c;
}

export const isTestWallet = (connector?: { type?: string }) => connector?.type === testWallet.type;

/** What Try funds, as marks: test ETH, WETH and USDC on both Testnet chains. */
export function FundedWith() {
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      Funded for you
      <span className="inline-flex items-center">
        {[
          { symbol: "ETH", logo: "/logos/eth.png" },
          { symbol: "WETH", logo: "/logos/weth.png" },
          { symbol: "USDC", logo: "/logos/usdc.png" },
        ].map((t, i) => (
          <TokenLogo key={t.symbol} token={t} size={16} className={cn("ring-2 ring-card", i > 0 && "-ml-1")} />
        ))}
      </span>
      on
      {chainList.map((c) => (
        <ChainLogo key={c.key} chain={c} size={14} />
      ))}
    </span>
  );
}

export function Choice({ icon, title, tag, body, onClick, busy, primary, hint }: { icon: ReactNode; title: string; tag?: string; body: ReactNode; onClick: () => void; busy?: boolean; primary?: boolean; hint?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      title={hint}
      className={cn(
        "group flex w-full items-start gap-3 rounded-lg border p-4 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70",
        primary ? "border-signal/40 bg-signal-soft/40 hover:bg-signal-soft" : "bg-card hover:bg-muted/60",
      )}
    >
      <span className={cn("mt-0.5 inline-flex w-5 shrink-0 justify-center", primary ? "text-signal-ink" : "text-ink-2")}>
        {busy ? <Loader2Icon className="size-4 animate-spin" /> : icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2 font-medium">
          {title}
          {tag && <span className="font-mono text-xs font-normal text-ink-3">{tag}</span>}
        </span>
        <span className="mt-1 block text-sm text-ink-2">{body}</span>
      </span>
      <ArrowRightIcon className="mt-0.5 size-4 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5" aria-hidden />
    </button>
  );
}

type Step = { at: "list" } | { at: "pending"; c: Connector } | { at: "error"; c: Connector; text: string } | { at: "qr"; c: Connector; uri: string | null } | { at: "funding" };

const rejected = (e: unknown) => {
  const x = e as { code?: number; name?: string; cause?: { code?: number }; message?: string };
  return x?.code === 4001 || x?.cause?.code === 4001 || x?.name === "UserRejectedRequestError" || /reject|denied|cancel/i.test(x?.message ?? "");
};

type Rk = { name?: string; rdns?: string; iconUrl?: string | (() => Promise<string>); iconBackground?: string; installed?: boolean; downloadUrls?: { browserExtension?: string; chrome?: string; desktop?: string }; id?: string; isWalletConnectModalConnector?: boolean };
const rk = (c: Connector) => (c as Connector & { rkDetails?: Rk }).rkDetails;

/** The wallet's own icon: an EIP-6963 wallet announces one; the others carry theirs in the wallet list's details. */
function WalletIcon40({ c, size = 40 }: { c: Connector; size?: number }) {
  const [src, setSrc] = useState<string | null>(() => c.icon ?? (typeof rk(c)?.iconUrl === "string" ? (rk(c)!.iconUrl as string) : null));
  useEffect(() => {
    const u = rk(c)?.iconUrl;
    if (!src && typeof u === "function") u().then(setSrc).catch(() => {});
  }, [c, src]);
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- data URIs and package assets, sized here
    <img src={src} alt="" width={size} height={size} className="shrink-0 rounded-[10px]" style={{ background: rk(c)?.iconBackground }} />
  ) : (
    <span className="flex shrink-0 items-center justify-center rounded-[10px] bg-surface3 text-neutral2" style={{ width: size, height: size }}>
      <WalletIcon className="size-5" />
    </span>
  );
}

const nameOf = (c: Connector) => rk(c)?.name ?? c.name;
const hasInjected = () => typeof window !== "undefined" && !!(window as { ethereum?: unknown }).ethereum;

/** What the row says on its right: this browser has it, it needs installing, or nothing (it opens its own window). */
function tagOf(c: Connector, announced: boolean): "Detected" | "Install" | undefined {
  if (announced) return "Detected";
  const d = rk(c);
  if (d?.installed === false) return "Install";
  if (c.type === "injected" && hasInjected()) return "Detected";
  return undefined;
}

/** The browser's wallets once each: an EIP-6963 announcement wins over the same wallet from the list (it's the one
 *  installed); the generic browser wallet only when something injected didn't announce itself. Recent first, then
 *  detected, then the ones that open their own window, then the ones to install. */
function walletList(connectors: readonly Connector[], recent: string | null) {
  const own = connectors.filter((c) => c.type !== testWallet.type);
  const announced = own.filter((c) => c.type === "injected" && !!c.icon && !rk(c));
  const seen = new Set(announced.flatMap((c) => [c.name.toLowerCase(), c.id.toLowerCase()]));
  const listed = own.filter((c) => {
    if (announced.includes(c)) return false;
    const d = rk(c);
    if (d?.id === "injected" && (announced.length > 0 || !hasInjected())) return false;
    return !seen.has(nameOf(c).toLowerCase()) && !(d?.rdns && seen.has(d.rdns.toLowerCase()));
  });
  const rows = [...announced.map((c) => ({ c, tag: tagOf(c, true) })), ...listed.map((c) => ({ c, tag: tagOf(c, false) }))];
  const rank = (t: string | undefined) => (t === "Detected" ? 0 : t === undefined ? 1 : 2);
  rows.sort((a, b) => rank(a.tag) - rank(b.tag));
  const r = rows.find((x) => x.c.id === recent);
  return r ? [{ ...r, tag: "Recent" as const }, ...rows.filter((x) => x !== r)] : rows;
}

function WalletRow({ c, tag, busy, onClick }: { c: Connector; tag?: string; busy?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} disabled={busy} className="flex w-full items-center gap-3 rounded-md px-[18px] py-3 text-left outline-none hover:bg-surface2 focus-visible:bg-surface2 disabled:opacity-70">
      <WalletIcon40 c={c} />
      <span className="min-w-0 flex-1 truncate text-base font-medium">{nameOf(c)}</span>
      {busy ? <Loader2Icon className="size-4 animate-spin text-neutral2" /> : tag && <span className="text-sm text-neutral2">{tag}</span>}
    </button>
  );
}

function WayInDialog({ request, onClose, startOnList }: { request: WayInRequest; onClose: () => void; startOnList?: boolean }) {
  const router = useRouter();
  const mounted = useMounted();
  const { address, connector } = useAccount();
  const { connectAsync, connectors } = useConnect();
  const { mode } = useMode();
  // mounted fresh each time it opens: a connected test wallet goes straight to its funds
  const [step, setStep] = useState<Step>(() => (address && isTestWallet(connector) && !startOnList ? { at: "funding" } : { at: "list" }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<string | null>(null);
  const existing = mounted ? testWalletAddress() : null;
  useEffect(() => {
    Promise.resolve(wagmiConfig.storage?.getItem("recentConnectorId"))
      .then((v) => setRecent(typeof v === "string" ? v : null))
      .catch(() => {});
  }, []);
  const wallets = walletList(connectors, recent);

  const tryIt = async () => {
    const c = connectors.find((x) => x.type === testWallet.type);
    if (!c) return;
    setBusy(true);
    setError(null);
    try {
      await connectAsync({ connector: c, chainId: testnet.chains.base.id });
      setStep({ at: "funding" });
    } catch {
      setError("This browser won't keep a test wallet (its storage is blocked). Connect your wallet instead.");
    } finally {
      setBusy(false);
    }
  };

  const done = (to: Address) => {
    onClose();
    request.then?.(to);
  };

  const connectWith = async (c: Connector) => {
    const d = rk(c);
    // not in this browser: its install page (a wallet that pairs by QR says so through WalletConnect instead)
    if (d?.installed === false && !d.isWalletConnectModalConnector && c.type !== "walletConnect") {
      const url = d.downloadUrls?.browserExtension ?? d.downloadUrls?.chrome ?? d.downloadUrls?.desktop;
      if (url) window.open(url, "_blank", "noopener");
      return;
    }
    const pairs = c.type === "walletConnect" || d?.isWalletConnectModalConnector;
    setStep(pairs ? { at: "qr", c, uri: null } : { at: "pending", c });
    let off: (() => void) | undefined;
    if (pairs) {
      const on = (m: { type: string; data?: unknown }) => m.type === "display_uri" && setStep({ at: "qr", c, uri: String(m.data) });
      c.emitter.on("message", on);
      off = () => c.emitter.off("message", on);
    }
    try {
      const r = await connectAsync({ connector: c });
      done(r.accounts[0]!);
    } catch (e) {
      // your own "no" isn't an error: back to the list
      if (rejected(e)) setStep({ at: "list" });
      else setStep({ at: "error", c, text: (e as Error)?.message?.split("\n")[0] ?? "The wallet didn't connect." });
    } finally {
      off?.();
    }
  };

  const proceed = () => {
    const to = address;
    onClose();
    if (!to) return;
    if (request.then) request.then(to);
    // already on this wallet's Home (Try redirects there): open the preset in place; otherwise go there with it open
    else if (window.location.pathname.toLowerCase() === `/portfolio/${to}`.toLowerCase()) pushQuery(window.location.pathname, "open=1");
    else router.push(`/portfolio/${to}?open=1`);
  };

  const funding = step.at === "funding" && address && isTestWallet(connector);
  const back = (
    <Button variant="ghost" size="icon" onClick={() => setStep({ at: "list" })} aria-label="Back" className="absolute top-3 left-3 sm:left-5">
      <ArrowLeftIcon className="size-5" />
    </Button>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-[440px]">
        {funding ? (
          <>
            <DialogHeader>
              <DialogTitle>Your test wallet</DialogTitle>
              <DialogDescription>
                <span className="text-neutral1 num">{shortHash(address)}</span> lives in this browser only. The faucet sends it test funds and never touches your rules.
              </DialogDescription>
            </DialogHeader>
            <FundsChecklist address={address} testWallet />
            <DialogFooter>
              <Button variant="signal" size="xl" onClick={proceed}>
                {request.then ? "Continue" : "Open a position with rules"} <ArrowRightIcon data-icon="inline-end" />
              </Button>
            </DialogFooter>
          </>
        ) : step.at === "pending" || step.at === "qr" ? (
          <>
            {back}
            <DialogHeader className="items-center pt-8 text-center">
              {step.at === "qr" ? (
                step.uri ? (
                  <span className="rounded-lg bg-white p-3">
                    <QrCode value={step.uri} size={220} label={`QR code to connect ${nameOf(step.c)}`} />
                  </span>
                ) : (
                  <Skeleton className="size-[244px] rounded-lg" />
                )
              ) : (
                <span className="relative flex size-20 items-center justify-center">
                  <span className="absolute inset-0 animate-ping rounded-[20px] bg-accent2" aria-hidden />
                  <WalletIcon40 c={step.c} size={64} />
                </span>
              )}
              <DialogTitle className="pt-4">{step.at === "qr" ? `Scan with ${nameOf(step.c) === "WalletConnect" ? "your phone's wallet" : nameOf(step.c)}` : `Connect to ${nameOf(step.c)}`}</DialogTitle>
              <DialogDescription>{step.at === "qr" ? "Open your wallet app and scan the code." : "Complete the connection in your wallet."}</DialogDescription>
            </DialogHeader>
          </>
        ) : step.at === "error" ? (
          <>
            {back}
            <DialogHeader className="items-center pt-8 text-center">
              <span className="flex size-12 items-center justify-center rounded-md bg-critical-secondary text-critical">
                <TriangleAlertIcon className="size-6" />
              </span>
              <DialogTitle className="pt-2">Connection error</DialogTitle>
              <DialogDescription>{step.text}</DialogDescription>
            </DialogHeader>
            <Button variant="signal" size="xl" onClick={() => connectWith(step.c)}>
              Try again
            </Button>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Connect a wallet</DialogTitle>
              {request.action && <DialogDescription>To {request.action}, connect a wallet{mode === "testnet" ? " or try it with a test wallet" : ""}.</DialogDescription>}
            </DialogHeader>
            <div className="-mx-2 flex flex-col">
              {/* test wallets are Testnet only: Mainnet is your own wallet */}
              {mode === "testnet" && (
                <>
                  <button
                    type="button"
                    onClick={tryIt}
                    disabled={busy}
                    title="Its key stays in this browser. Export it from Settings to use it in another one."
                    className="flex w-full items-center gap-3 rounded-md bg-accent2 px-[18px] py-3 text-left outline-none hover:bg-accent2-hovered focus-visible:outline-1 focus-visible:outline-neutral2 disabled:opacity-70"
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-accent1 text-white">
                      {busy ? <Loader2Icon className="size-5 animate-spin" /> : <FlaskConicalIcon className="size-5" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-base font-medium text-accent1-ink">{existing ? "Use my test wallet" : "Try with a test wallet"}</span>
                      <span className="block text-sm text-neutral2">{existing ? <span className="num">{shortHash(existing)} · with its positions and rules</span> : <FundedWith />}</span>
                    </span>
                  </button>
                  <div className="flex items-center gap-3 px-[18px] py-2 text-sm text-neutral3" aria-hidden>
                    <span className="h-px flex-1 bg-surface3" /> or <span className="h-px flex-1 bg-surface3" />
                  </div>
                </>
              )}
              {wallets.map(({ c, tag }) => (
                <WalletRow key={c.uid} c={c} onClick={() => connectWith(c)} tag={tag} />
              ))}
              {wallets.length === 0 && <p className="px-[18px] py-3 text-sm text-neutral2">No wallet in this browser. Install MetaMask or Rabby, then come back.</p>}
            </div>
            {error && <p className="text-sm text-critical">{error}</p>}
            <p className="text-center text-xs text-neutral2">
              By connecting, you agree to Tsuneni&apos;s{" "}
              <Link href="/terms" onClick={onClose} className="text-neutral1 hover:underline">
                Terms
              </Link>{" "}
              and{" "}
              <Link href="/privacy" onClick={onClose} className="text-neutral1 hover:underline">
                Privacy
              </Link>
              .
            </p>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function WayInProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<(WayInRequest & { list?: boolean }) | null>(null);
  const { connector, isConnected } = useAccount();
  const { disconnectAsync } = useDisconnect();

  // straight to the list: a connected test wallet steps aside first (its key stays in this browser)
  const connectOwn = useCallback(async () => {
    if (isConnected && isTestWallet(connector)) await disconnectAsync().catch(() => {});
    setRequest({ list: true });
  }, [isConnected, connector, disconnectAsync]);

  const open = useCallback((r?: WayInRequest) => setRequest(r ?? {}), []);

  return (
    <Ctx.Provider value={{ open, connectOwn: () => void connectOwn() }}>
      {children}
      {request && <WayInDialog request={request} startOnList={request.list} onClose={() => setRequest(null)} />}
    </Ctx.Provider>
  );
}

/** Arriving from the other mode's switch (`?via=switch`): the two modes are separate sites, so a wallet approves each
 *  once. If it hasn't reconnected here on its own within a moment, the wallet list opens, once; the marker leaves the URL. */
export function SwitchArrival() {
  const wayIn = useWayIn();
  const { status } = useAccount();
  const [arrived] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("via") === "switch");
  const fired = useRef(false);
  useEffect(() => {
    if (!arrived) return;
    const u = new URL(window.location.href);
    u.searchParams.delete("via");
    window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash);
  }, [arrived]);
  useEffect(() => {
    if (!arrived || fired.current || status !== "disconnected") return;
    const t = setTimeout(() => {
      fired.current = true;
      wayIn.connectOwn();
    }, 1200);
    return () => clearTimeout(t);
  }, [arrived, status, wayIn]);
  return null;
}
