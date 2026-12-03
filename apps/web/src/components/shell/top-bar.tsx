"use client";

import { MoonIcon, SearchIcon, SunIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useState } from "react";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { Seal } from "@/components/brand/seal";
import { AccountMenu } from "@/components/shell/account-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { testnet, DOCS_URL } from "@/modes/testnet";
import { cn } from "@/lib/utils";
import { useMounted } from "@/hooks/use-mounted";
import { asAddress } from "@/lib/address";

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

function AddressLookup() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const account = asAddress(value);
  const valid = !!account;
  return (
    <form
      className="relative hidden md:block"
      onSubmit={(e) => {
        e.preventDefault();
        if (account) router.push(`/account/${account}`);
      }}
    >
      <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" aria-hidden />
      <Input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="View any address"
        aria-label="View any address"
        aria-invalid={value.length > 0 && !valid}
        className="h-8 w-60 pl-8 font-mono text-xs"
      />
    </form>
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
  return (
    <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur supports-[backdrop-filter]:bg-background/75">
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
          <AddressLookup />
          <span className="hidden h-7 items-center gap-1.5 rounded-sm border border-testnet/60 bg-testnet/15 px-2 text-xs font-medium sm:inline-flex" title="Mode: Testnet">
            <span className="size-1.5 rounded-full bg-testnet" aria-hidden />
            Testnet
          </span>
          <ThemeToggle />
          {/* no chain picker: each action asks the wallet to switch when it needs to (flows/first-run.md "The mode switch") */}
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
    <header className="sticky top-0 z-40 border-b bg-background">
      <div className="mx-auto flex h-14 max-w-[1240px] items-center gap-2 px-4 md:px-6">
        <Seal size={22} />
        <span className="text-[17px] font-semibold tracking-tight">Tsuneni</span>
      </div>
    </header>
  );
}
