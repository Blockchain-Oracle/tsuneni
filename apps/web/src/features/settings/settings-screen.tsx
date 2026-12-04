"use client";
import Link from "next/link";
// Settings: the test wallet, permissions and gas budgets (with Leave cleanly, J9), appearance and mode.

import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useMounted } from "@/hooks/use-mounted";
import { PermissionsSection } from "./permissions-section";
import { TelegramSection } from "./telegram-section";
import { TestWalletSection } from "./test-wallet-section";
import { IS_TESTNET, MODE_NAME, OTHER_MODE_URL } from "@/modes/testnet";

function Appearance() {
  const { theme, setTheme } = useTheme();
  const mounted = useMounted();
  return (
    <section aria-labelledby="appearance" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-5">
      <div>
        <h2 id="appearance" className="font-medium">
          Appearance
        </h2>
        <p className="mt-0.5 text-sm text-ink-2">Follows your device unless you pick one.</p>
      </div>
      <ToggleGroup type="single" variant="outline" size="sm" value={mounted ? (theme ?? "system") : "system"} onValueChange={(v) => v && setTheme(v)} aria-label="Theme">
        <ToggleGroupItem value="system" className="gap-1.5 px-3 text-xs">
          <MonitorIcon /> System
        </ToggleGroupItem>
        <ToggleGroupItem value="light" className="gap-1.5 px-3 text-xs">
          <SunIcon /> Light
        </ToggleGroupItem>
        <ToggleGroupItem value="dark" className="gap-1.5 px-3 text-xs">
          <MoonIcon /> Dark
        </ToggleGroupItem>
      </ToggleGroup>
    </section>
  );
}

function Mode() {
  return (
    <section aria-labelledby="mode" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-5">
      <div>
        <h2 id="mode" className="font-medium">
          Mode
        </h2>
        <p className="mt-0.5 text-sm text-ink-2">
          {IS_TESTNET
            ? "Testnet: Base Sepolia, Unichain Sepolia and Reactive Lasna, with test funds."
            : "Mainnet beta: Base, Unichain and Reactive Network, with real funds. The contracts are unaudited: use small amounts."}
          {OTHER_MODE_URL ? (
            <>
              {" "}
              <a href={OTHER_MODE_URL} className="text-signal-ink hover:underline">
                {IS_TESTNET ? "Open the Mainnet beta" : "Open Testnet"}
              </a>
            </>
          ) : IS_TESTNET ? (
            " Mainnet opens with its beta."
          ) : null}
        </p>
      </div>
      <span className="inline-flex h-7 items-center gap-1.5 rounded-sm border border-testnet/60 bg-testnet/15 px-2 text-xs font-medium">
        <span className="size-1.5 rounded-full bg-testnet" aria-hidden /> {MODE_NAME}
      </span>
    </section>
  );
}

/** What's kept where (the app spec Settings "About data"), and where every contract is listed. */
function AboutData() {
  return (
    <section aria-labelledby="data" className="flex flex-col gap-3 rounded-lg border bg-card p-5 text-sm">
      <div>
        <h2 id="data" className="font-medium">
          About your data
        </h2>
        <p className="mt-0.5 text-ink-2">Tsuneni has no accounts and no analytics. What there is, and where it lives:</p>
      </div>
      <ul className="flex flex-col gap-1.5 text-ink-2">
        <li>
          <span className="text-foreground">On-chain:</span> your positions, rules, budgets and every action, public on {IS_TESTNET ? "Base Sepolia, Unichain Sepolia and Reactive Lasna" : "Base, Unichain and Reactive Network"}. Our indexer only reads them.
        </li>
        <li>
          <span className="text-foreground">In this browser:</span>{" "}
          {IS_TESTNET ? "a test wallet's key, the theme, what the bell has shown you, and the rules of positions you moved with Keep it." : "the theme and what the bell has shown you."}
        </li>
        {IS_TESTNET && (
          <li>
            <span className="text-foreground">On our server, for Try only:</span> each test wallet&apos;s address, the grants sent to it, and a one-way hash of the IP that asked (for the daily limit).
          </li>
        )}
        <li>
          <span className="text-foreground">For Telegram alerts, if you turn them on{IS_TESTNET ? "" : " (once Mainnet's bot is connected)"}:</span> your address, the chat they go to, and a one-way hash of the IP that asked for the link.
        </li>
      </ul>
      <p className="flex flex-wrap gap-x-4 gap-y-1">
        <Link href="/status#contracts" className="text-signal-ink hover:underline">
          Every contract, with its verified source
        </Link>
        <Link href="/privacy" className="text-signal-ink hover:underline">
          Privacy
        </Link>
        <Link href="/terms" className="text-signal-ink hover:underline">
          Terms
        </Link>
      </p>
    </section>
  );
}

export function SettingsScreen() {
  return (
    <div className="flex w-full max-w-[900px] flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      {IS_TESTNET && <TestWalletSection />}
      <PermissionsSection />
      <TelegramSection />
      <Appearance />
      <Mode />
      <AboutData />
    </div>
  );
}
