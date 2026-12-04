"use client";

import { MoonIcon, SearchIcon, SunIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { HelpMenu } from "@/components/shell/help-menu";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { useTheme } from "next-themes";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { useOnLeaders } from "@/hooks/use-on-leaders";
import { Seal } from "@/components/brand/seal";
import { AccountMenu } from "@/components/shell/account-menu";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { DOCS_URL, IS_TESTNET, MODE_NAME, testnet } from "@/modes/testnet";
import { otherModeHref } from "@/lib/mode-href";
import { mainnetLive } from "@/modes/mainnet";
import { cn } from "@/lib/utils";
import { useMounted } from "@/hooks/use-mounted";
import { usePalette } from "@/features/palette/command-palette";
import { NotificationBell } from "@/features/notifications/bell";

/** The mode strip: always on top, in its reserved colour (modes.md). On a phone, where the bar has no room for the
 *  two-way switch, it carries the way to the other mode at its right end. */
export function TestnetStrip() {
  // the mode stays in view: Testnet's test funds, or Mainnet's real money on unaudited contracts
  return (
    <div className="flex h-7 items-center justify-center gap-2 border-b border-testnet/25 bg-testnet-soft px-3 text-xs text-testnet-ink max-lg:justify-between">
      <span className="flex min-w-0 items-center gap-2">
        <span className="size-1.5 shrink-0 rounded-full bg-testnet" aria-hidden />
        <span className="font-mono text-[11px] uppercase tracking-[0.08em] whitespace-nowrap">{MODE_NAME}</span>
        <span aria-hidden>·</span>
        {IS_TESTNET ? (
          <>
            <span className="truncate sm:hidden">test funds only</span>
            <span className="hidden sm:inline">test funds only, nothing here is real money</span>
          </>
        ) : !mainnetLive ? (
          // before the deploy: prices and positions read live, rules wait for the contracts
          <span className="truncate">not deployed yet: prices and positions are live, rules open with the contracts</span>
        ) : (
          <>
            <span className="truncate sm:hidden">real funds</span>
            <span className="hidden sm:inline">real funds on unaudited contracts: use small amounts</span>
          </>
        )}
      </span>
      {/* the strip renders in the root layout: the link reads the URL, so it streams in under Suspense */}
      <Suspense fallback={null}>
        <StripSwitch />
      </Suspense>
    </div>
  );
}

/** The phone's way to the other mode (the bar's two-segment switch is hidden under sm), on the same page. */
function StripSwitch() {
  const pathname = usePathname();
  const { address } = useConnectedWallet();
  const href = otherModeHref(pathname, !!address);
  const other = IS_TESTNET ? "Mainnet" : "Testnet";
  if (!href) return null;
  return (
    <a
      href={href}
      onClick={(e) => {
        e.currentTarget.href = otherModeHref(pathname, !!address, window.location.search) ?? href;
      }}
      className="shrink-0 font-medium whitespace-nowrap underline decoration-testnet/40 underline-offset-2 lg:hidden"
      title={`Open this page on ${other}`}
    >
      Switch to {other} ›
    </a>
  );
}

/** The bar's search: opens the ⌘K palette (places, your positions, any address or position id). */
function PaletteTrigger() {
  const palette = usePalette();
  const label = "Search or paste an address, or a position id (⌘K)";
  return (
    <>
      <button
        type="button"
        onClick={palette.open}
        className="hidden h-8 w-60 items-center gap-2 rounded-md border bg-transparent px-2.5 text-left text-xs text-ink-3 transition-colors hover:bg-muted xl:flex"
        aria-label={label}
      >
        <SearchIcon className="size-3.5" aria-hidden />
        <span className="flex-1 truncate">Search or paste an address</span>
        <kbd className="rounded border px-1 font-sans text-[10px]">⌘K</kbd>
      </button>
      {/* 1024–1279: the bar holds the nav, the switch and the wallet, so the search is its icon */}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon" onClick={palette.open} aria-label={label} className="hidden lg:inline-flex xl:hidden">
            <SearchIcon />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Search or paste an address · ⌘K</TooltipContent>
      </Tooltip>
    </>
  );
}

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useMounted();
  const dark = mounted && resolvedTheme === "dark";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={mounted ? (dark ? "Light theme" : "Dark theme") : "Theme"} onClick={() => setTheme(dark ? "light" : "dark")}>
          <SunIcon className="hidden dark:block" />
          <MoonIcon className="dark:hidden" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{dark ? "Light theme" : "Dark theme"}</TooltipContent>
    </Tooltip>
  );
}

export function TopBar() {
  const { address } = useConnectedWallet();
  const pathname = usePathname();
  const home = address ? `/account/${address}` : "/";
  // the landing is no page of the nav: nothing is marked current there
  const onLeaders = useOnLeaders();
  const onHome = pathname.startsWith("/account") && !onLeaders;
  // the pitch reads as a deck: the mark, what it's built on, one way into the app
  if (pathname === "/pitch")
    return (
      <header className="border-b bg-background">
        <div className="mx-auto flex h-14 max-w-[1240px] items-center gap-3 px-4 md:px-6">
          <Link href="/" className="flex items-center gap-2 rounded-md focus-visible:outline-2 focus-visible:outline-ring" aria-label="Tsuneni home">
            <Seal size={22} />
            <span className="text-[17px] font-semibold tracking-tight">Tsuneni</span>
          </Link>
          <span className="ml-3 hidden items-center gap-3 text-xs text-ink-3 md:inline-flex">
            <span className="inline-flex items-center gap-1.5">
              <Image src="/logos/reactive-mark.svg" alt="" width={14} height={14} /> Reactive Network
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Image src="/logos/uniswap.svg" alt="" width={14} height={14} /> Uniswap v4
            </span>
          </span>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            <Button asChild size="sm">
              <Link href={home}>Open the app</Link>
            </Button>
          </div>
        </div>
      </header>
    );
  return (
    <header className="border-b bg-background">
      <div className="mx-auto flex h-14 max-w-[1240px] items-center gap-3 px-4 md:px-6">
        <Link href={home} className="flex items-center gap-2 rounded-md focus-visible:outline-2 focus-visible:outline-ring" aria-label="Tsuneni home">
          <Seal size={22} />
          <span className="text-[17px] font-semibold tracking-tight">Tsuneni</span>
        </Link>
        <nav className="ml-4 hidden items-center gap-1 lg:flex" aria-label="Places">
          <Link
            href={home}
            className={cn("rounded-md px-2.5 py-1.5 text-sm font-medium", onHome ? "text-foreground" : "text-ink-2 hover:text-foreground")}
            aria-current={onHome ? "page" : undefined}
          >
            Portfolio
          </Link>
          <Link
            href="/pools"
            className={cn("rounded-md px-2.5 py-1.5 text-sm font-medium", pathname.startsWith("/pool") ? "text-foreground" : "text-ink-2 hover:text-foreground")}
            aria-current={pathname.startsWith("/pool") ? "page" : undefined}
          >
            Pools
          </Link>
          <Link
            href="/leaders"
            className={cn("rounded-md px-2.5 py-1.5 text-sm font-medium", onLeaders ? "text-foreground" : "text-ink-2 hover:text-foreground")}
            aria-current={onLeaders ? "page" : undefined}
          >
            Leaders
          </Link>
          <Link
            href="/status"
            className={cn("rounded-md px-2.5 py-1.5 text-sm font-medium", pathname === "/status" ? "text-foreground" : "text-ink-2 hover:text-foreground")}
            aria-current={pathname === "/status" ? "page" : undefined}
          >
            Status
          </Link>
          <a href={DOCS_URL} className="rounded-md px-2.5 py-1.5 text-sm font-medium text-ink-2 hover:text-foreground">
            Docs
          </a>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <PaletteTrigger />
          {/* the mode switch: both modes side by side, the other one opens this same page in the other app */}
          <ModeSwitch pathname={pathname} connected={!!address} />
          <ThemeToggle />
          <HelpMenu />
          {address && <NotificationBell address={address} />}
          {/* no chain picker: each action asks the wallet to switch when it needs to (the first-run flow "The mode switch") */}
          <AccountMenu />
        </div>
      </div>
    </header>
  );
}

export const demoHref = `/account/${testnet.demoWallet}`;

/** Mainnet and Testnet as one two-segment switch: the current mode is pressed, the other opens the same page there. */
function ModeSwitch({ pathname, connected }: { pathname: string; connected: boolean }) {
  const href = otherModeHref(pathname, connected);
  const seg = "inline-flex h-6 items-center gap-1.5 rounded-[5px] px-2 text-xs font-medium";
  const modes = [
    { name: "Mainnet", on: !IS_TESTNET },
    { name: "Testnet", on: IS_TESTNET },
  ];
  return (
    <div role="group" aria-label="Mode" className="hidden h-7 items-center gap-0.5 rounded-md border bg-muted p-0.5 lg:inline-flex">
      {modes.map((m) =>
        m.on ? (
          <span key={m.name} aria-current="true" className={cn(seg, "bg-background text-foreground shadow-sm")}>
            <span className={cn("size-1.5 rounded-full", m.name === "Testnet" ? "bg-testnet" : "bg-up")} aria-hidden />
            {m.name}
          </span>
        ) : href ? (
          <a
            key={m.name}
            href={href}
            // the query (a tab, a window, a sort) is read when pressed, so the bar never waits on search params
            onClick={(e) => {
              e.currentTarget.href = otherModeHref(pathname, connected, window.location.search) ?? href;
            }}
            className={cn(seg, "text-ink-2 hover:text-foreground")}
            title={`Open this page on ${m.name}`}
          >
            {m.name}
          </a>
        ) : (
          <span key={m.name} className={cn(seg, "text-ink-3")} title={`${m.name} isn't deployed`}>
            {m.name}
          </span>
        ),
      )}
    </div>
  );
}

/** The top bar's frame while the live one (route- and wallet-aware) streams in. */
export function TopBarFrame() {
  return (
    <header className="border-b bg-background">
      <div className="mx-auto flex h-14 max-w-[1240px] items-center gap-2 px-4 md:px-6">
        <Seal size={22} />
        <span className="text-[17px] font-semibold tracking-tight">Tsuneni</span>
      </div>
    </header>
  );
}
