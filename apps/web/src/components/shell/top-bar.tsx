"use client";

import { MoonIcon, SearchIcon, SunIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { HelpMenu } from "@/components/shell/help-menu";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { Seal } from "@/components/brand/seal";
import { AccountMenu } from "@/components/shell/account-menu";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { testnet, DOCS_URL } from "@/modes/testnet";
import { cn } from "@/lib/utils";
import { useMounted } from "@/hooks/use-mounted";
import { usePalette } from "@/features/palette/command-palette";
import { NotificationBell } from "@/features/notifications/bell";

/** The Testnet strip: always on top in Testnet, in its reserved colour (modes.md). */
export function TestnetStrip() {
  return (
    <div className="bg-testnet text-[#16140f] h-7 flex items-center justify-center gap-2 text-xs font-medium">
      <span className="uppercase tracking-wide">Testnet</span>
      <span aria-hidden>·</span>
      <span className="sm:hidden">test funds only</span>
      <span className="hidden sm:inline">test funds only, nothing here is real money</span>
    </div>
  );
}

/** The bar's search: opens the ⌘K palette (places, your positions, any address or position id). */
function PaletteTrigger() {
  const palette = usePalette();
  return (
    <button
      type="button"
      onClick={palette.open}
      className="hidden h-8 w-60 items-center gap-2 rounded-md border bg-transparent px-2.5 text-left text-xs text-ink-3 transition-colors hover:bg-muted md:flex"
      aria-label="Search or paste an address, or a position id (⌘K)"
    >
      <SearchIcon className="size-3.5" aria-hidden />
      <span className="flex-1 truncate">Search or paste an address</span>
      <kbd className="rounded border px-1 font-sans text-[10px]">⌘K</kbd>
    </button>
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
  const onHome = pathname === "/" || pathname.startsWith("/account");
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
        <nav className="ml-4 hidden items-center gap-1 sm:flex" aria-label="Places">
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
          <span className="hidden h-7 items-center gap-1.5 rounded-sm border border-testnet/60 bg-testnet/15 px-2 text-xs font-medium sm:inline-flex" title="Mode: Testnet">
            <span className="size-1.5 rounded-full bg-testnet" aria-hidden />
            Testnet
          </span>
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
