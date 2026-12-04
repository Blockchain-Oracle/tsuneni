"use client";
// Connect or Try (the first-run flow "First visit" 3): offered at the first commitment (Add rule, Open position, "Try
// it now"), never before. Try makes a test wallet in this browser and funds it on both Testnet chains; Connect opens
// the wallet list. One provider, so any button can ask for a wallet and continue where it was.

import { useConnectModal } from "@rainbow-me/rainbowkit";
import { ArrowRightIcon, FlaskConicalIcon, Loader2Icon, WalletIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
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
import { chainList, IS_TESTNET, testnet } from "@/modes/testnet";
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

function WayInDialog({ request, onClose, onConnectOwn }: { request: WayInRequest; onClose: () => void; onConnectOwn: () => void }) {
  const router = useRouter();
  const mounted = useMounted();
  const { address, connector } = useAccount();
  const { connectAsync, connectors } = useConnect();
  // mounted fresh each time it opens: a connected test wallet goes straight to its funds
  const [step, setStep] = useState<"choose" | "funding">(() => (address && isTestWallet(connector) ? "funding" : "choose"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const existing = mounted ? testWalletAddress() : null;

  const tryIt = async () => {
    const c = connectors.find((x) => x.type === testWallet.type);
    if (!c) return;
    setBusy(true);
    setError(null);
    try {
      await connectAsync({ connector: c, chainId: testnet.chains.base.id });
      setStep("funding");
    } catch {
      setError("This browser won't keep a test wallet (its storage is blocked). Connect your wallet instead.");
    } finally {
      setBusy(false);
    }
  };

  const proceed = () => {
    const to = address;
    onClose();
    if (!to) return;
    if (request.then) request.then(to);
    // already on this wallet's Home (Try redirects there): open the preset in place; otherwise go there with it open
    else if (window.location.pathname.toLowerCase() === `/account/${to}`.toLowerCase()) pushQuery(window.location.pathname, "open=1");
    else router.push(`/account/${to}?open=1`);
  };

  const funding = step === "funding" && address && isTestWallet(connector);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-[520px]">
        {funding ? (
          <>
            <DialogHeader>
              <DialogTitle>Your test wallet</DialogTitle>
              <DialogDescription>
                <span className="font-mono text-foreground">{shortHash(address)}</span> lives in this browser only. The faucet sends it test funds and never touches your rules.
              </DialogDescription>
            </DialogHeader>
            <FundsChecklist address={address} testWallet />
            <DialogFooter>
              <Button onClick={proceed}>
                {request.then ? "Continue" : "Open a position with rules"} <ArrowRightIcon data-icon="inline-end" />
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{IS_TESTNET ? "Try it, or use your wallet" : "Connect your wallet"}</DialogTitle>
              <DialogDescription>
                {IS_TESTNET
                  ? request.action
                    ? `To ${request.action}, use a wallet on Testnet.`
                    : "Test funds on Testnet. Nothing to install."
                  : `${request.action ? `To ${request.action}, connect your wallet. ` : ""}Mainnet beta: real funds, unaudited contracts, so use small amounts.`}
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-2.5">
              {/* test wallets are Testnet only (try-mainnet): Mainnet is your own wallet */}
              {IS_TESTNET && (
              <Choice
                primary
                icon={<FlaskConicalIcon className="size-4" />}
                title={existing ? "Use my test wallet" : "Try with a test wallet"}
                tag={existing ? shortHash(existing) : undefined}
                hint="Its key stays in this browser. Export it from Settings to use it in another one."
                body={existing ? "With its positions and rules." : <FundedWith />}
                onClick={tryIt}
                busy={busy}
              />
              )}
              <Choice primary={!IS_TESTNET} icon={<WalletIcon className="size-4" />} title="Connect your wallet" body="MetaMask, Rabby or any browser wallet." onClick={onConnectOwn} />
            </div>
            {error && <p className="text-sm text-down">{error}</p>}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function WayInProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<WayInRequest | null>(null);
  const { openConnectModal } = useConnectModal();
  const { connector, isConnected } = useAccount();
  const { disconnectAsync } = useDisconnect();
  const wantList = useRef(false);

  // RainbowKit offers its list only while nothing is connected: open it once the test wallet has stepped aside
  useEffect(() => {
    if (wantList.current && openConnectModal) {
      wantList.current = false;
      openConnectModal();
    }
  }, [openConnectModal]);

  const connectOwn = useCallback(async () => {
    setRequest(null);
    if (isConnected && isTestWallet(connector)) {
      wantList.current = true;
      await disconnectAsync().catch(() => {});
    } else openConnectModal?.();
  }, [isConnected, connector, disconnectAsync, openConnectModal]);

  const open = useCallback((r?: WayInRequest) => setRequest(r ?? {}), []);

  return (
    <Ctx.Provider value={{ open, connectOwn: () => void connectOwn() }}>
      {children}
      {request && <WayInDialog request={request} onClose={() => setRequest(null)} onConnectOwn={() => void connectOwn()} />}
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
