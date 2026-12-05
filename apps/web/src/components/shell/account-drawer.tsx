"use client";
// The wallet button and the account drawer (B5–B8): a 368 px panel under the header on the right, a bottom sheet titled
// "Wallet" on a phone. Main view: the mode's banner, the avatar with Settings and the power menu, the address, what the
// wallet holds today, Receive and Get test funds, what needs you, View portfolio and the latest activity. Settings
// slides in over it (Theme, Testnet mode, the Settings page's sections).

import { ArrowDownIcon, ArrowLeftIcon, ArrowUpIcon, CheckIcon, ChevronRightIcon, CopyIcon, DropletIcon, FlaskConicalIcon, Loader2Icon, PowerIcon, QrCodeIcon, RepeatIcon, SettingsIcon, WalletIcon } from "lucide-react";
import Link from "next/link";
import { createContext, type ReactNode, useCallback, useContext, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useAccount, useConnect, useDisconnect } from "wagmi";
import { WalletPicture } from "@/components/marks/wallet-picture";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ActivityRows, type Inbox, NeedsYou, useActionToasts, useInbox } from "@/features/notifications/inbox";
import { QrCode } from "@/features/try/faucet-help";
import { FundsChecklist } from "@/features/try/funds-checklist";
import { isTestWallet, useWayIn } from "@/features/try/way-in";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { useMedia } from "@/hooks/use-media";
import { useMounted } from "@/hooks/use-mounted";
import { useWalletValue } from "@/hooks/use-wallet-value";
import { pct, quoteValue, shortHash } from "@/lib/format";
import { testWallet, testWalletAddress } from "@/lib/test-wallet";
import { cn } from "@/lib/utils";
import { useMode } from "@/modes/mode-root";
import { SettingsList } from "./settings-panel";
import { TestnetBanner } from "./testnet-mode";
import { walletTabHref } from "@/lib/address";

type View = "main" | "settings";
type Drawer = { open: boolean; view: View; show: (v?: View) => void; close: () => void; setView: (v: View) => void };

const Ctx = createContext<Drawer>({ open: false, view: "main", show: () => {}, close: () => {}, setView: () => {} });

/** Open the drawer from anywhere (the wrench pill opens it on Settings). */
export const useAccountDrawer = () => useContext(Ctx);

export function AccountDrawerProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("main");
  const show = useCallback((v: View = "main") => {
    setView(v);
    setOpen(true);
  }, []);
  // back to the main view once it has closed, so the next open starts there
  const close = useCallback(() => {
    setOpen(false);
    setTimeout(() => setView("main"), 250);
  }, []);
  const value = useMemo(() => ({ open, view, show, close, setView }), [open, view, show, close]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const copy = (address: string) => navigator.clipboard.writeText(address).then(() => toast.success("Address copied"));

/** The header's wallet control: Connect while disconnected; the avatar and address (the address from 1024 px) once
 *  connected, with a count of what's new since the drawer was last opened. It anchors the drawer. */
export function WalletButton() {
  const mounted = useMounted();
  const { address } = useConnectedWallet();
  const { status } = useAccount();
  const wayIn = useWayIn();
  const drawer = useAccountDrawer();
  if (!mounted || !address)
    return (
      <Button variant="signal" size="lg" className="h-9 rounded-[20px] px-4 text-base below-451:px-3" onClick={() => wayIn.open()} disabled={!mounted || status === "reconnecting"}>
        {/* the server always sees "disconnected": the spinner waits for the browser, or hydration mismatches */}
        {mounted && (status === "connecting" || status === "reconnecting") ? <Loader2Icon className="animate-spin" /> : null}
        Connect
      </Button>
    );
  return <Connected address={address} drawer={drawer} />;
}

function Connected({ address, drawer }: { address: string; drawer: Drawer }) {
  const inbox = useInbox(address);
  useActionToasts(address, inbox);
  const phone = useMedia("(max-width: 639px)");
  // what was new when the drawer opened stays marked while it's open
  const [freshAfter, setFreshAfter] = useState<number | undefined>(undefined);
  const ref = useRef<HTMLButtonElement>(null);
  const openDrawer = () => {
    setFreshAfter(inbox.seen);
    inbox.markRead();
    drawer.show("main");
  };
  const button = (
    <button
      ref={ref}
      type="button"
      onClick={() => (drawer.open ? drawer.close() : openDrawer())}
      aria-expanded={drawer.open}
      aria-label={`Your wallet ${address}${inbox.unread ? `, ${inbox.unread} new` : ""}`}
      className="relative inline-flex h-10 items-center gap-2 rounded-[20px] pr-1 pl-1 text-base font-medium outline-none hover:bg-surface1-hovered focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-neutral2 lg:pr-3"
    >
      <WalletPicture address={address} size={32} />
      <span className="hidden num lg:inline">{shortHash(address)}</span>
      {inbox.unread > 0 && (
        <span className="absolute -top-0.5 left-6 flex min-w-[18px] items-center justify-center rounded-full border-2 border-surface1 bg-accent1-fill px-1 text-[10px] leading-[14px] font-semibold text-white num">
          {inbox.unread > 9 ? "9+" : inbox.unread}
        </span>
      )}
    </button>
  );
  const body = <DrawerBody address={address} inbox={inbox} freshAfter={freshAfter} drawer={drawer} />;
  if (phone)
    return (
      <>
        {button}
        <Dialog open={drawer.open} onOpenChange={(o) => !o && drawer.close()}>
          <DialogContent className="gap-3 px-4" showCloseButton={false}>
            <DialogTitle className="text-center text-base">Wallet</DialogTitle>
            {body}
          </DialogContent>
        </Dialog>
      </>
    );
  return (
    <Popover open={drawer.open} onOpenChange={(o) => (o ? openDrawer() : drawer.close())}>
      <PopoverAnchor asChild>{button}</PopoverAnchor>
      <PopoverContent
        align="end"
        sideOffset={14}
        collisionPadding={12}
        className="max-h-[calc(100dvh-84px)] w-[368px] gap-0 overflow-y-auto rounded-xl p-4"
        onOpenAutoFocus={(e) => e.preventDefault()}
        // the button toggles it itself; a dialog opened from inside (Receive, Testnet mode) keeps it open behind
        onInteractOutside={(e) => ref.current?.contains(e.target as Node) && e.preventDefault()}
        onFocusOutside={(e) => e.preventDefault()}
      >
        {body}
      </PopoverContent>
    </Popover>
  );
}

function DrawerBody({ address, inbox, freshAfter, drawer }: { address: string; inbox: Inbox; freshAfter?: number; drawer: Drawer }) {
  const { connector } = useAccount();
  const test = isTestWallet(connector);
  if (drawer.view === "settings")
    return (
      <div className="flex flex-col gap-3 duration-150 animate-in fade-in-0 slide-in-from-right-4">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" onClick={() => drawer.setView("main")} aria-label="Back">
            <ArrowLeftIcon className="size-5" />
          </Button>
          <h2 className="text-lg font-medium">Settings</h2>
        </div>
        <SettingsList connected testWallet={test} onGo={drawer.close} />
      </div>
    );
  return <MainView address={address} test={test} inbox={inbox} freshAfter={freshAfter} drawer={drawer} />;
}

function MainView({ address, test, inbox, freshAfter, drawer }: { address: string; test: boolean; inbox: Inbox; freshAfter?: number; drawer: Drawer }) {
  const { mode } = useMode();
  const value = useWalletValue(address);
  const [receiving, setReceiving] = useState(false);
  const [funding, setFunding] = useState(false);
  const [copied, setCopied] = useState(false);
  const up = (value.change ?? 0) >= 0;
  return (
    <div className="flex flex-col gap-4 duration-150 animate-in fade-in-0">
      {/* a strip across the drawer's top: flush with the panel's edges (the phone sheet keeps its title above) */}
      {mode === "testnet" ? (
        <TestnetBanner onOpen={() => drawer.setView("settings")} className="-mx-4 -mt-4 rounded-t-xl in-data-[slot=dialog-content]:mt-0 in-data-[slot=dialog-content]:rounded-none" />
      ) : (
        <p className="-mx-4 -mt-4 flex min-h-11 items-center justify-center rounded-t-xl border-b border-dashed border-surface3 bg-warning-secondary px-3 py-2 text-center text-sm text-warning-hovered dark:text-warning in-data-[slot=dialog-content]:mt-0 in-data-[slot=dialog-content]:rounded-none">
          Mainnet beta: real funds on unaudited contracts. Use small amounts.
        </p>
      )}
      {/* what's waiting on you first, under the banner */}
      <NeedsYou needs={inbox.needs} onGo={drawer.close} />
      <div className="flex items-start justify-between">
        <WalletPicture address={address} size={48} />
        <span className="flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-lg" onClick={() => drawer.setView("settings")} aria-label="Settings">
                <SettingsIcon className="size-5 text-neutral2" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Settings</TooltipContent>
          </Tooltip>
          <PowerMenu test={test} onDone={drawer.close} />
        </span>
      </div>
      <div className="flex flex-col gap-1">
        <button
          type="button"
          onClick={() => copy(address).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))}
          className="group inline-flex w-fit items-center gap-1.5 text-lg font-medium num outline-none focus-visible:outline-1 focus-visible:outline-neutral2"
          aria-label={`Copy ${address}`}
        >
          {shortHash(address)}
          {copied ? <CheckIcon className="size-4 text-success" /> : <CopyIcon className="size-4 text-neutral2 group-hover:text-neutral1" />}
        </button>
        {test && (
          <span className="inline-flex items-center gap-1.5 text-sm text-neutral2">
            <FlaskConicalIcon className="size-3.5" /> Test wallet · lives in this browser
          </span>
        )}
      </div>
      <div className="flex flex-col gap-1">
        {value.total == null ? (
          value.isError ? (
            <p className="text-sm text-neutral2">Can&apos;t read the balance right now · retrying</p>
          ) : (
            <>
              <Skeleton className="h-9 w-40" />
              <Skeleton className="h-4 w-28" />
            </>
          )
        ) : (
          <>
            <p className="text-[36px] leading-10 font-medium num">${quoteValue(value.total)}</p>
            {value.change != null && (
              <p className={cn("flex items-center gap-1 text-sm num", Math.abs(value.change) < 0.005 ? "text-neutral2" : up ? "text-success" : "text-critical")}>
                {Math.abs(value.change) >= 0.005 && (up ? <ArrowUpIcon className="size-3.5" /> : <ArrowDownIcon className="size-3.5" />)}${quoteValue(Math.abs(value.change))}
                {value.changePct != null && ` (${pct(Math.abs(value.changePct * 100))})`} <span className="text-neutral2">today</span>
              </p>
            )}
          </>
        )}
      </div>
      {/* Send joins Receive here with Portfolio's send flow; Mainnet doesn't repeat the address's own copy button */}
      <div className="grid grid-cols-2 gap-2">
        <Tile icon={<QrCodeIcon />} label="Receive" onClick={() => setReceiving(true)} className={mode === "testnet" ? undefined : "col-span-2"} />
        {mode === "testnet" && <Tile icon={<DropletIcon />} label="Get test funds" onClick={() => setFunding(true)} />}
      </div>
      <Link href={`/portfolio/${address}`} onClick={drawer.close} className="-mx-2 flex items-center justify-between rounded-md px-2 py-2 text-base font-medium hover:bg-surface1-hovered">
        View portfolio <ChevronRightIcon className="size-5 text-neutral3" />
      </Link>
      <section className="flex flex-col gap-1">
        <h3 className="text-sm text-neutral2">Recent activity</h3>
        <ActivityRows address={address} inbox={inbox} limit={3} freshAfter={freshAfter} onGo={drawer.close} />
        {inbox.actions.length > 0 && (
          <Link href={walletTabHref(address, "activity")} onClick={drawer.close} className="pt-1 text-sm font-medium text-accent1-ink hover:underline">
            View all activity
          </Link>
        )}
      </section>
      <ReceiveDialog address={address} test={test} open={receiving} onOpenChange={setReceiving} />
      <Dialog open={funding} onOpenChange={setFunding}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Get test funds</DialogTitle>
            <DialogDescription>Test ETH, WETH and USDC on Base Sepolia and Unichain Sepolia. Nothing here is real money.</DialogDescription>
          </DialogHeader>
          <FundsChecklist address={address as `0x${string}`} testWallet={test} />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Tile({ icon, label, onClick, className }: { icon: ReactNode; label: string; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn("flex flex-col items-start gap-3 rounded-lg bg-accent2 p-3 text-base font-medium text-accent1-ink outline-none transition-transform hover:bg-accent2-hovered focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-neutral2 active:scale-[0.98] [&_svg]:size-6", className)}
    >
      {icon}
      {label}
    </button>
  );
}

/** Switch wallet, use the other wallet this browser holds, or disconnect (a test wallet's key stays here). */
function PowerMenu({ test, onDone }: { test: boolean; onDone: () => void }) {
  const { mode } = useMode();
  const wayIn = useWayIn();
  const mounted = useMounted();
  const { connect, connectors } = useConnect();
  const { disconnect } = useDisconnect();
  const otherTest = mounted && !test && mode === "testnet" ? testWalletAddress() : null;
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-lg" aria-label="Disconnect or switch">
              <PowerIcon className="size-5 text-neutral2" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Disconnect or switch</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuItem
          onSelect={() => {
            onDone();
            wayIn.connectOwn();
          }}
        >
          {test ? <WalletIcon /> : <RepeatIcon />} {test ? "Use your own wallet" : "Switch wallet"}
        </DropdownMenuItem>
        {otherTest && (
          <DropdownMenuItem
            onSelect={() => {
              const c = connectors.find((x) => x.type === testWallet.type);
              if (c) connect({ connector: c });
            }}
          >
            <FlaskConicalIcon /> Use my test wallet <span className="ml-auto text-xs text-neutral2 num">{shortHash(otherTest)}</span>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onSelect={() => {
            onDone();
            disconnect();
          }}
        >
          <PowerIcon /> {test ? "Disconnect · the key stays here" : "Disconnect"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The address with its QR code, to receive funds from another wallet or a faucet. */
export function ReceiveDialog({ address, test, open, onOpenChange }: { address: string; test: boolean; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { mode } = useMode();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle>Receive</DialogTitle>
          <DialogDescription>
            {mode === "testnet"
              ? `The same address on Base Sepolia and Unichain Sepolia. ${test ? "Testnet only: never send real funds to a test wallet." : "Send only test funds here while you're in Testnet mode."}`
              : "The same address on Base and Unichain. Mainnet beta: these are real funds."}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col items-center gap-3">
          <QrCode value={address} size={200} label="QR code of this wallet's address" />
          <p className="break-all text-center text-sm num">{address}</p>
          <Button variant="secondary" size="xl" className="w-full" onClick={() => copy(address)}>
            <CopyIcon data-icon="inline-start" /> Copy address
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The drawer's panel in place, for /dev: any wallet's main view or Settings with its real data, without connecting. */
export function DrawerPreview({ address, view = "main" }: { address: string; view?: View }) {
  const inbox = useInbox(address);
  const [v, setV] = useState<View>(view);
  const drawer: Drawer = { open: true, view: v, show: () => {}, close: () => {}, setView: setV };
  return (
    <div className="w-[368px] max-w-full rounded-xl border border-surface3 bg-surface1 p-4 shadow-medium">
      <DrawerBody address={address} inbox={inbox} drawer={drawer} />
    </div>
  );
}
