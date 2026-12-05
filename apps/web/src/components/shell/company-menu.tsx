"use client";
// The logo's menu (B2): the seal and the name lead to the landing; hovering (above 1024 px) or pressing the chevron
// opens a 400 px panel with the places beyond the tabs: Status with a live dot, the AI connector, Telegram alerts, the
// demo, then Learn and Project links and the legal pages. When the tabs don't fit, the chevron becomes a hamburger and
// the panel starts with the app's places. Under 450 px it's a sheet.

import { useQuery } from "@tanstack/react-query";
import { ChevronDownIcon, MenuIcon, PlayCircleIcon, SearchIcon } from "lucide-react";
import Image from "next/image";
import { GithubMark, TelegramMark } from "@/components/marks/brand-marks";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useRef, useState } from "react";
import { Seal } from "@/components/brand/seal";
import { LiveDot, type Tone } from "@/components/marks/status-chip";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { usePalette } from "@/features/palette/command-palette";
import { REPO, reportUrl, TOUR_EVENT } from "@/features/tour/tour";
import { usePageMedia } from "@/hooks/use-media";
import { useMounted } from "@/hooks/use-mounted";
import { useNow } from "@/hooks/use-now";
import { indexer } from "@/lib/indexer";
import { cn } from "@/lib/utils";
import { DOCS_URL, WATCHER_LOW } from "@/modes/testnet";
import { NAV_TABS, useActiveTab } from "./nav-tabs";

/** The index and the Watcher in one word and a dot (the old footer's job): live, catching up, fuel low, stopped. */
export function useHealth(): { tone: Tone; text: string } {
  const status = useQuery({ queryKey: ["indexer-status"], queryFn: indexer.status, refetchInterval: 30_000 });
  const watcher = useQuery({ queryKey: ["watcher"], queryFn: indexer.watcher, refetchInterval: 60_000 });
  const w = watcher.data;
  const now = useNow();
  // a boundary that hydrates after the header may find these answers already cached: its first render says what the
  // server said, or React throws the tree away
  const mounted = useMounted();
  if (!mounted) return { tone: "muted", text: "Checking…" };
  if (status.isError) return { tone: "down", text: "Index unreachable" };
  if (w?.state === "in-debt" || w?.state === "paused") return { tone: "down", text: `Watcher ${w.state === "paused" ? "paused" : "in debt"}` };
  const behind = status.data && now > 0 ? Object.values(status.data).some((c) => now / 1000 - c.block.timestamp > 120) : false;
  if (behind) return { tone: "wait", text: "Index catching up" };
  if (w?.balance && BigInt(w.balance) < WATCHER_LOW) return { tone: "wait", text: "Watcher fuel low" };
  if (!status.data || !w) return { tone: "muted", text: "Checking…" };
  return { tone: "up", text: "All systems live" };
}

/** A product, two to a row as the reference lays them: its icon on a tinted tile, the name, a line in small type. */
function Product({ href, icon, tile, title, line, onGo }: { href: string; icon: ReactNode; tile?: string; title: string; line: ReactNode; onGo: () => void }) {
  return (
    <Link href={href} onClick={onGo} className="flex min-w-[168px] flex-1 basis-[calc(50%-8px)] items-start gap-2 rounded-md outline-none hover:opacity-80 focus-visible:outline-1 focus-visible:outline-neutral2">
      <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-[8px] bg-accent2 text-accent1-ink [&_svg]:size-5", tile)}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-sm leading-5">{title}</span>
        <span className="block text-[10px] leading-[14px] text-neutral2">{line}</span>
      </span>
    </Link>
  );
}

function Column({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col gap-2">
      <h3 className="text-xs text-neutral2">{title}</h3>
      {children}
    </div>
  );
}

const linkCls = "text-left text-base text-neutral1 hover:text-neutral2";
const TELEGRAM_BOT = "https://t.me/TsuneniBot";
const TONE_TILE: Record<Tone, string> = { up: "bg-success-secondary", wait: "bg-warning-secondary", down: "bg-critical-secondary", muted: "bg-surface3", signal: "bg-accent2" };

function MenuBody({ showApp, onGo }: { showApp: boolean; onGo: () => void }) {
  const health = useHealth();
  const active = useActiveTab();
  const palette = usePalette();
  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-3">
        <h3 className="text-xs text-neutral2">Products</h3>
        <div className="flex flex-wrap gap-4">
          <Product
            href="/status"
            onGo={onGo}
            tile={TONE_TILE[health.tone]}
            icon={<LiveDot tone={health.tone} className="size-2.5" />}
            title="Status"
            line={<span className={cn(health.tone === "down" ? "text-critical" : health.tone === "wait" ? "text-warning" : "")}>{health.text}</span>}
          />
          <Product
            href="/ai"
            onGo={onGo}
            icon={
              <span className="flex -space-x-1">
                <Image src="/logos/ai/claude.svg" alt="" width={14} height={14} className="rounded-full bg-surface1" />
                <Image src="/logos/ai/chatgpt.svg" alt="" width={14} height={14} className="rounded-full bg-white p-px" />
              </span>
            }
            title="AI connector"
            line="Claude and ChatGPT read your rules"
          />
          <Product href="/settings#telegram" onGo={onGo} icon={<TelegramMark size={18} />} title="Telegram alerts" line="A message each time a rule acts" />
          <Product href="/demo" onGo={onGo} icon={<PlayCircleIcon />} title="The demo" line="A rule acting on a real swap" />
        </div>
      </section>
      {showApp && (
        <section className="flex flex-col gap-2">
          <h3 className="text-xs text-neutral2">App</h3>
          {/* a phone's bar has no room for Search (under 451 px), so it starts the app's places */}
          <button type="button" onClick={() => (onGo(), palette.open())} className={cn(linkCls, "flex items-center gap-2")}>
            <SearchIcon className="size-4 text-neutral2" aria-hidden />
            Search
          </button>
          {NAV_TABS.map((t) => (
            <Link key={t.key} href={t.href} onClick={onGo} aria-current={active === t.key ? "page" : undefined} className={cn(linkCls, active === t.key && "text-accent1-ink")}>
              {t.label}
            </Link>
          ))}
        </section>
      )}
      <hr className="border-surface3" />
      <div className="flex">
        <Column title="Learn">
          <a href={DOCS_URL} className={linkCls} onClick={onGo}>
            Docs
          </a>
          <button
            type="button"
            className={linkCls}
            onClick={() => {
              onGo();
              window.dispatchEvent(new Event(TOUR_EVENT));
            }}
          >
            Take the tour
          </button>
          <Link href="/pitch" className={linkCls} onClick={onGo}>
            The pitch
          </Link>
        </Column>
        <Column title="Project">
          <a href={REPO} target="_blank" rel="noreferrer" className={linkCls} onClick={onGo}>
            Source code
          </a>
          {/* the beta's bug report: a GitHub issue that already says where, in which mode and on which build */}
          <a href={reportUrl()} target="_blank" rel="noreferrer" className={linkCls} onClick={onGo}>
            Report a problem
          </a>
        </Column>
      </div>
      <div className="flex items-center justify-between gap-4">
        <p className="flex gap-4 text-sm text-neutral2">
          <Link href="/terms" onClick={onGo} className="hover:text-neutral1">
            Terms
          </Link>
          <Link href="/privacy" onClick={onGo} className="hover:text-neutral1">
            Privacy
          </Link>
        </p>
        <span className="flex items-center gap-3 text-neutral2">
          <a href={REPO} target="_blank" rel="noreferrer" aria-label="Tsuneni on GitHub" className="hover:text-neutral1">
            <GithubMark size={18} />
          </a>
          <a href={TELEGRAM_BOT} target="_blank" rel="noreferrer" aria-label="Tsuneni's Telegram bot" className="hover:text-neutral1">
            <TelegramMark size={18} mono />
          </a>
        </span>
      </div>
    </div>
  );
}

/** The logo and its menu. `tabsHidden` turns the chevron into a hamburger and adds the app's places to the panel. */
export function CompanyMenu({ tabsHidden, icons }: { tabsHidden: boolean; icons: { menu: string; chevron: string } }) {
  const [open, setOpen] = useState(false);
  const hover = usePageMedia("(min-width: 1025px)");
  const sheet = usePageMedia("(max-width: 449px)");
  const pathname = usePathname();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const later = (v: boolean, ms: number) => {
    if (!hover) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(v), ms);
  };
  // a route change closes it (set while rendering, not in an effect)
  const [openedOn, setOpenedOn] = useState(pathname);
  if (pathname !== openedOn) {
    setOpenedOn(pathname);
    setOpen(false);
  }
  const close = () => setOpen(false);

  const trigger = (
    <div className="flex items-center gap-1 p-2 below-640:py-3" onPointerEnter={(e) => e.pointerType === "mouse" && later(true, 75)} onPointerLeave={(e) => e.pointerType === "mouse" && later(false, 150)}>
      {/* the landing, connected or not (as the reference's logo: `/?intro=true` skips the jump to your portfolio) */}
      <Link href="/?intro=true" aria-label="Tsuneni home" className="flex items-center gap-1 rounded-md outline-none focus-visible:outline-1 focus-visible:outline-neutral2">
        <Seal size={32} />
        <span className="hidden text-lg font-normal text-accent1-ink from-1281:inline">Tsuneni</span>
      </Link>
      <button
        type="button"
        aria-label="Menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex h-8 min-w-5 items-center justify-center rounded-md text-neutral2 outline-none hover:text-neutral1 focus-visible:outline-1 focus-visible:outline-neutral2"
      >
        {/* the reference: a 12 px caret beside the logo; on phones a 24 px hamburger 16 px after it */}
        <MenuIcon className={cn("ml-3 size-6", icons.menu)} />
        <ChevronDownIcon className={cn("size-3 transition-transform", icons.chevron, open && "rotate-180")} strokeWidth={2.5} />
      </button>
    </div>
  );

  if (sheet)
    return (
      <>
        {trigger}
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="gap-3">
            <DialogTitle className="sr-only">Menu</DialogTitle>
            <MenuBody showApp={tabsHidden} onGo={close} />
          </DialogContent>
        </Dialog>
      </>
    );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>{trigger}</PopoverAnchor>
      <PopoverContent
        align="start"
        sideOffset={8}
        collisionPadding={12}
        onOpenAutoFocus={(e) => e.preventDefault()}
        onPointerEnter={() => later(true, 0)}
        onPointerLeave={() => later(false, 150)}
        onInteractOutside={(e) => (e.target as HTMLElement).closest?.('[aria-label="Menu"]') && e.preventDefault()}
        className="max-h-[calc(100dvh-84px)] w-[400px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-xl border-surface3 bg-surface2 p-4"
      >
        <MenuBody showApp={tabsHidden} onGo={close} />
      </PopoverContent>
    </Popover>
  );
}
