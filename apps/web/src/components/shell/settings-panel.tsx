"use client";
// Settings, shared by the account drawer (connected) and the header's "…" menu (disconnected): Theme, Testnet mode,
// and the way to what lives on the Settings page (Telegram alerts, permissions and gas budgets, the test wallet, data).

import { BellIcon, ChevronRightIcon, FlaskConicalIcon, type LucideIcon, MonitorIcon, MoonIcon, ShieldCheckIcon, SunIcon } from "lucide-react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useMounted } from "@/hooks/use-mounted";
import { useMode } from "@/modes/mode-root";
import { TestnetModeSwitch } from "./testnet-mode";

/** Auto · Light · Dark, as three icons in the sliding segmented control. */
export function ThemeControl() {
  const { theme, setTheme } = useTheme();
  const mounted = useMounted();
  return (
    <ToggleGroup type="single" variant="outline" size="sm" value={mounted ? (theme ?? "system") : "system"} onValueChange={(v) => v && setTheme(v)} aria-label="Theme">
      <ToggleGroupItem value="system" aria-label="Follow the device" className="px-3 text-xs">
        Auto
      </ToggleGroupItem>
      <ToggleGroupItem value="light" aria-label="Light">
        <SunIcon />
      </ToggleGroupItem>
      <ToggleGroupItem value="dark" aria-label="Dark">
        <MoonIcon />
      </ToggleGroupItem>
    </ToggleGroup>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-1">
      <h3 className="py-1 text-base text-neutral2">{title}</h3>
      {children}
    </section>
  );
}

function Row({ href, icon: Icon, label, detail, onGo }: { href: string; icon: LucideIcon; label: string; detail?: string; onGo?: () => void }) {
  return (
    <Link href={href} onClick={onGo} className="-mx-2 flex items-center gap-3 rounded-md px-2 py-2 hover:bg-surface1-hovered">
      <Icon className="size-6 shrink-0 text-neutral2" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-base">{label}</span>
        {detail && <span className="block text-sm text-neutral2">{detail}</span>}
      </span>
      <ChevronRightIcon className="size-5 shrink-0 text-neutral3" aria-hidden />
    </Link>
  );
}

export function SettingsList({ connected, testWallet, onGo, onAsk }: { connected: boolean; testWallet?: boolean; onGo?: () => void; onAsk?: () => void }) {
  const { mode } = useMode();
  return (
    <div className="flex flex-col gap-6">
      {/* one language for now: every string is English */}
      <Group title="Preferences">
        <div className="flex items-center justify-between gap-4 py-1.5">
          <span className="flex items-center gap-3 text-base">
            <MonitorIcon className="size-6 text-neutral2" aria-hidden /> Theme
          </span>
          <ThemeControl />
        </div>
      </Group>
      {connected && (
        <Group title="Your wallet">
          <Row href="/settings#telegram" icon={BellIcon} label="Telegram alerts" detail="A message each time a rule acts" onGo={onGo} />
          <Row href="/settings#permissions" icon={ShieldCheckIcon} label="Permissions and gas budgets" detail="What Tsuneni may do, per chain" onGo={onGo} />
          {mode === "testnet" && testWallet && <Row href="/settings#test-wallet" icon={FlaskConicalIcon} label="Test wallet" detail="Export its key or start over" onGo={onGo} />}
        </Group>
      )}
      <Group title="Advanced">
        <TestnetModeSwitch className="py-1.5" onAsk={onAsk} />
      </Group>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-neutral2">
        <Link href="/settings#data" onClick={onGo} className="hover:text-neutral1">
          About your data
        </Link>
        <Link href="/terms" onClick={onGo} className="hover:text-neutral1">
          Terms
        </Link>
        <Link href="/privacy" onClick={onGo} className="hover:text-neutral1">
          Privacy
        </Link>
      </p>
    </div>
  );
}
