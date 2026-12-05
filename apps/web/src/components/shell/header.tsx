"use client";
// The header (B1): 72 px, sticky, a line under it once the page scrolls. Left: the logo's menu and the tabs. Centre,
// from 1560 px: the search field. Right: search (an icon under 1560 px), the preferences while disconnected, Live (the
// last action's seconds, its story on hover), the wrench while Testnet mode is on, and the wallet. The tabs fold into the logo's menu under 640 px (680 while
// disconnected, where the Connect button is wider).

import { EllipsisIcon, PlayCircleIcon, SearchIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Seal } from "@/components/brand/seal";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AskButton } from "@/features/agent/ask-panel";
import { usePalette } from "@/features/palette/command-palette";
import { TourHost } from "@/features/tour/tour";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { usePageMedia } from "@/hooks/use-media";
import { cn } from "@/lib/utils";
import { AccountDrawerProvider, useAccountDrawer, WalletButton } from "./account-drawer";
import { CompanyMenu } from "./company-menu";
import { LiveChip } from "./live-chip";
import { NavTabs } from "./nav-tabs";
import { SettingsList } from "./settings-panel";
import { TestnetModeConfirmHost, TestnetPill } from "./testnet-mode";

// the tabs fold, and the logo's chevron becomes a hamburger, at the same width (CSS, so the server's render is right
// too): at 840 px and under, where the tabs (they end about 500 px in) meet the right group (Ask, search, preferences or
// the wallet, the Testnet pill: about 310 px with the padding), measured 2026-12-05
const FOLD = { tabs: "below-841:hidden", menu: "from-841:hidden", chevron: "below-841:hidden" } as const;

function SearchTrigger() {
  const palette = usePalette();
  return (
    <>
      <button
        type="button"
        onClick={palette.open}
        className="col-start-2 hidden h-10 w-80 items-center gap-2 rounded-[20px] border border-surface3 bg-surface2 px-3 text-left text-base text-neutral2 outline-none hover:bg-surface1-hovered focus-visible:outline-1 focus-visible:outline-neutral2 from-1560:flex"
      >
        <SearchIcon className="size-5 shrink-0" aria-hidden />
        <span className="flex-1 truncate">Search Tsuneni</span>
        <kbd className="flex size-5 items-center justify-center rounded-[6px] bg-surface3 text-xs text-neutral2">/</kbd>
      </button>
    </>
  );
}

function SearchIconButton() {
  const palette = usePalette();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" onClick={palette.open} aria-label="Search" className="size-10 rounded-[20px] below-451:hidden from-1560:hidden">
          <SearchIcon className="size-5 text-neutral2" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        Search <kbd className="ml-1 text-neutral2">/</kbd>
      </TooltipContent>
    </Tooltip>
  );
}

/** The demo, from 1025 px (the icon; its word from 1281 px, where the bar has room). Under that it's in the logo's menu.
 *  Measured 2026-12-05: at 1025 px the tabs end at 501 px and Ask starts at 642 px, so the 40 px icon fits. */
function DemoButton() {
  const on = usePathname() === "/demo";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant={on ? "secondary" : "ghost"} asChild className="h-10 gap-1.5 rounded-[20px] px-2.5 text-base below-1025:hidden from-1281:px-3">
          <Link href="/demo" aria-label="Watch the demo" aria-current={on ? "page" : undefined}>
            <PlayCircleIcon className="size-5 text-neutral2" />
            <span className="hidden from-1281:inline">Demo</span>
          </Link>
        </Button>
      </TooltipTrigger>
      <TooltipContent>Watch the demo</TooltipContent>
    </Tooltip>
  );
}

/** "…" while disconnected: Theme and Testnet mode (the drawer's Settings hold them once a wallet is connected). */
function PreferencesMenu({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Preferences" className="size-10 rounded-[20px]">
          <EllipsisIcon className="size-5 text-neutral2" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={14} collisionPadding={12} className="w-[342px] max-w-[calc(100vw-24px)] gap-3 rounded-xl p-4" onFocusOutside={(e) => e.preventDefault()}>
        <SettingsList connected={false} onGo={() => onOpenChange(false)} onAsk={() => onOpenChange(false)} />
      </PopoverContent>
    </Popover>
  );
}

function Bar() {
  const { address } = useConnectedWallet();
  const drawer = useAccountDrawer();
  const [prefs, setPrefs] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const fold = FOLD;
  const tabsHidden = usePageMedia("(max-width: 840px)");
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 0);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <header className={cn("sticky top-0 z-40 border-b bg-surface1 transition-[border-color] duration-200", scrolled ? "border-surface3" : "border-transparent")}>
      <div className="grid h-[72px] grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 px-4 below-451:grid-cols-[auto_0px_minmax(0,1fr)] below-451:gap-x-1 below-451:px-3 sm:px-3">
        <div data-tour="nav" className="flex min-w-0 items-center gap-3">
          <CompanyMenu tabsHidden={tabsHidden} icons={fold} />
          <NavTabs className={fold.tabs} />
        </div>
        <SearchTrigger />
        {/* pinned to the third column: the search field above is display:none under 1560 px and leaves the grid */}
        <div className="col-start-3 flex items-center justify-end gap-3 below-640:gap-0.5">
          <DemoButton />
          <AskButton />
          <SearchIconButton />
          {!address && <PreferencesMenu open={prefs} onOpenChange={setPrefs} />}
          {/* a phone's bar is narrow: Search moves into the menu under 451 px, and under 380 px the chip steps aside (the
              menu's Status row keeps the live dot) */}
          <LiveChip className="below-451:gap-1 below-451:px-2 below-380:hidden" />
          <TestnetPill onOpen={() => (address ? drawer.show("settings") : setPrefs(true))} />
          <WalletButton />
        </div>
      </div>
    </header>
  );
}

/** The pitch reads as a deck: the mark and one way into the app. */
function PitchBar() {
  return (
    <header className="sticky top-0 z-40 bg-surface1">
      <div className="flex h-[72px] items-center gap-3 px-4 sm:px-3">
        <Link href="/" className="flex items-center gap-2" aria-label="Tsuneni home">
          <Seal size={32} />
          <span className="text-xl font-medium tracking-tight">Tsuneni</span>
        </Link>
        <Button asChild variant="signal" size="lg" className="ml-auto h-9 rounded-[20px] px-4 text-base">
          <Link href="/portfolio">Open the app</Link>
        </Button>
      </div>
    </header>
  );
}

export function Header() {
  const pathname = usePathname();
  if (pathname === "/pitch") return <PitchBar />;
  return (
    <AccountDrawerProvider>
      <Bar />
      <TestnetModeConfirmHost />
      <Suspense fallback={null}>
        <TourHost />
      </Suspense>
    </AccountDrawerProvider>
  );
}

/** The header's frame while the live one streams in: same height, the mark in place. */
export function HeaderFrame() {
  return (
    <header className="sticky top-0 z-40 bg-surface1">
      <div className="flex h-[72px] items-center gap-2 px-4 sm:px-3">
        <Seal size={32} />
      </div>
    </header>
  );
}
