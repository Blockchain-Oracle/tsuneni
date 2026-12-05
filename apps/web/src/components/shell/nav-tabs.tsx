"use client";
// The header's places: Trade · Explore · Copy · Pool · Portfolio, each a link with a menu of its parts that opens on
// hover (75 ms in, 150 ms out) and closes on a route change. Each tab names the paths it
// lights on; a wallet opened from the Copy boards lights Copy, someone else's portfolio lights nothing.

import { ActivityIcon, ArrowLeftRightIcon, CoinsIcon, CompassIcon, CopyIcon, CrosshairIcon, LayersIcon, PlusIcon, RepeatIcon, ScaleIcon, ScrollTextIcon, TrendingUpIcon, UsersIcon, WalletIcon, ZapIcon, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { useOnLeaders } from "@/hooks/use-on-leaders";
import { cn } from "@/lib/utils";
import { walletTabHref } from "@/lib/address";
import { chainList } from "@/modes/testnet";

export type NavItem = { label: string; href: string; icon: LucideIcon };
export type NavTab = { key: string; label: string; href: string; icon: LucideIcon; items: NavItem[] };

/** Add liquidity from the header: the first chain's busiest test pool (its main pool on Mainnet), its dialog open. */
const firstChain = chainList[0]!;
const ADD_LIQUIDITY = `/explore/pools/${firstChain.key}/${firstChain.pools[0]?.id ?? ""}?create=1`;

export const NAV_TABS: NavTab[] = [
  {
    key: "trade",
    label: "Trade",
    href: "/trade",
    icon: ArrowLeftRightIcon,
    items: [
      { label: "Order at a price", href: "/trade?tab=order", icon: CrosshairIcon },
      { label: "Swap", href: "/trade?tab=swap", icon: ArrowLeftRightIcon },
      { label: "Recurring", href: "/trade?tab=recurring", icon: RepeatIcon },
      { label: "Keep a mix", href: "/trade?tab=mix", icon: ScaleIcon },
    ],
  },
  {
    key: "explore",
    label: "Explore",
    href: "/explore",
    icon: CompassIcon,
    items: [
      { label: "Tokens", href: "/explore/tokens", icon: CoinsIcon },
      { label: "Pools", href: "/explore/pools", icon: LayersIcon },
      { label: "Transactions", href: "/explore/transactions", icon: ActivityIcon },
      { label: "Rules acting", href: "/explore/activity", icon: ZapIcon },
    ],
  },
  {
    key: "copy",
    label: "Copy",
    href: "/copy",
    icon: CopyIcon,
    items: [
      { label: "Top traders", href: "/copy?kind=traders", icon: TrendingUpIcon },
      { label: "Top liquidity providers", href: "/copy", icon: UsersIcon },
      { label: "Copying", href: walletTabHref(null, "copying"), icon: CopyIcon },
    ],
  },
  {
    // Pool is the pools: every pool we watch, each with Add liquidity; your own positions live in Portfolio
    key: "pool",
    label: "Pool",
    href: "/explore/pools",
    icon: LayersIcon,
    items: [
      { label: "Pools", href: "/explore/pools", icon: LayersIcon },
      { label: "Add liquidity", href: ADD_LIQUIDITY, icon: PlusIcon },
    ],
  },
  {
    key: "portfolio",
    label: "Portfolio",
    href: "/portfolio",
    icon: WalletIcon,
    items: [
      { label: "Positions", href: walletTabHref(null, "positions"), icon: LayersIcon },
      { label: "Tokens", href: walletTabHref(null, "tokens"), icon: CoinsIcon },
      { label: "Rules", href: walletTabHref(null, "rules"), icon: ScrollTextIcon },
      { label: "Activity", href: walletTabHref(null, "activity"), icon: ActivityIcon },
    ],
  },
];

/** Which tab the page belongs to, or null (the landing, someone else's portfolio, Status…). */
export function useActiveTab(): string | null {
  const pathname = usePathname();
  const onLeaders = useOnLeaders();
  const { address } = useConnectedWallet();
  if (onLeaders) return "copy";
  if (pathname.startsWith("/trade")) return "trade";
  if (pathname.startsWith("/explore/pools")) return "pool";
  if (pathname.startsWith("/explore")) return "explore";
  if (pathname === "/portfolio" || (address && pathname.toLowerCase().startsWith(`/portfolio/${address.toLowerCase()}`))) return "portfolio";
  return null;
}

export function NavTabs({ className }: { className?: string }) {
  const active = useActiveTab();
  return (
    <nav aria-label="Places" className={cn("flex items-center gap-1", className)}>
      {NAV_TABS.map((t) => (
        <Tab key={t.key} tab={t} active={active === t.key} />
      ))}
    </nav>
  );
}

function Tab({ tab, active }: { tab: NavTab; active: boolean }) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pathname = usePathname();
  const later = (v: boolean, ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(v), ms);
  };
  // a route change closes it (set while rendering, as React's docs adjust state to a prop, not in an effect)
  const [openedOn, setOpenedOn] = useState(pathname);
  if (pathname !== openedOn) {
    setOpenedOn(pathname);
    setOpen(false);
  }
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <Link
          href={tab.href}
          aria-current={active ? "page" : undefined}
          onPointerEnter={(e) => e.pointerType === "mouse" && later(true, 75)}
          onPointerLeave={(e) => e.pointerType === "mouse" && later(false, 150)}
          onFocus={() => later(false, 0)}
          className={cn(
            "rounded-md px-3 py-2 text-lg leading-6 outline-none transition-colors focus-visible:outline-1 focus-visible:outline-neutral2",
            active || open ? "text-neutral1" : "text-neutral2 hover:text-neutral1",
          )}
        >
          {tab.label}
        </Link>
      </PopoverAnchor>
      <PopoverContent
        align="center"
        sideOffset={4}
        onOpenAutoFocus={(e) => e.preventDefault()}
        onPointerEnter={() => later(true, 0)}
        onPointerLeave={() => later(false, 150)}
        className="w-auto min-w-[180px] gap-1 rounded-2xl border-surface2 p-2"
      >
        {tab.items.map((i) => (
          <Link
            key={i.href}
            href={i.href}
            onClick={() => setOpen(false)}
            className="flex h-12 items-center rounded-md bg-surface2 px-3 text-base font-medium whitespace-nowrap text-neutral2 hover:bg-surface2-hovered hover:text-neutral1"
          >
            {i.label}
          </Link>
        ))}
      </PopoverContent>
    </Popover>
  );
}
