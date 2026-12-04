"use client";
// The logo's menu (B2): the seal and the name lead to the landing; hovering (above 1024 px) or pressing the chevron
// opens a 400 px panel with the places beyond the tabs: Status with a live dot, the AI connector, Telegram alerts, the
// demo, then Learn and Project links and the legal pages. When the tabs don't fit, the chevron becomes a hamburger and
// the panel starts with the app's places. Under 450 px it's a sheet.

import { useQuery } from "@tanstack/react-query";
import { BookOpenIcon, BugIcon, ChevronDownIcon, CompassIcon, MenuIcon, PlayCircleIcon, PresentationIcon } from "lucide-react";
import Image from "next/image";
import { GithubMark, TelegramMark } from "@/components/marks/brand-marks";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Seal } from "@/components/brand/seal";
import { LiveDot, type Tone } from "@/components/marks/status-chip";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { REPO, reportUrl, TOUR_EVENT } from "@/features/tour/tour";
import { useMedia } from "@/hooks/use-media";
import { indexer } from "@/lib/indexer";
import { cn } from "@/lib/utils";
import { DOCS_URL, WATCHER_LOW } from "@/modes/testnet";
import { NAV_TABS, useActiveTab } from "./nav-tabs";

/** The index and the Watcher in one word and a dot (the old footer's job): live, catching up, fuel low, stopped. */
export function useHealth(): { tone: Tone; text: string } {
  const status = useQuery({ queryKey: ["indexer-status"], queryFn: indexer.status, refetchInterval: 30_000 });
  const watcher = useQuery({ queryKey: ["watcher"], queryFn: indexer.watcher, refetchInterval: 60_000 });
  const w = watcher.data;
  if (status.isError) return { tone: "down", text: "Index unreachable" };
  if (w?.state === "in-debt" || w?.state === "paused") return { tone: "down", text: `Watcher ${w.state === "paused" ? "paused" : "in debt"}` };
  const behind = status.data ? Object.values(status.data).some((c) => Date.now() / 1000 - c.block.timestamp > 120) : false;
  if (behind) return { tone: "wait", text: "Index catching up" };
  if (w?.balance && BigInt(w.balance) < WATCHER_LOW) return { tone: "wait", text: "Watcher fuel low" };
  if (!status.data || !w) return { tone: "muted", text: "Checking…" };
  return { tone: "up", text: "All systems live" };
}

function Card({ href, icon, title, line, onGo, external }: { href: string; icon: ReactNode; title: string; line: ReactNode; onGo: () => void; external?: boolean }) {
  const cls = "flex items-start gap-3 rounded-md bg-surface1 p-3 hover:bg-surface1-hovered";
  const body = (
    <>
      <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-accent2 text-accent1-ink [&_svg]:size-5">{icon}</span>
      <span className="min-w-0">
        <span className="block text-base font-medium">{title}</span>
        <span className="block text-sm text-neutral2">{line}</span>
      </span>
    </>
  );
  return external ? (
    <a href={href} className={cls} onClick={onGo}>
      {body}
    </a>
  ) : (
    <Link href={href} className={cls} onClick={onGo}>
      {body}
    </Link>
  );
}

function Column({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm text-neutral2">{title}</h3>
      {children}
    </div>
  );
}

const linkCls = "inline-flex items-center gap-2 text-base text-neutral1 hover:text-neutral2 [&_svg]:size-4 [&_svg]:text-neutral2";

function MenuBody({ showApp, onGo }: { showApp: boolean; onGo: () => void }) {
  const health = useHealth();
  const active = useActiveTab();
  return (
    <div className="flex flex-col gap-4">
      {showApp && (
        <section className="flex flex-col gap-1">
          <h3 className="px-1 text-sm text-neutral2">App</h3>
          <div className="grid grid-cols-2 gap-1">
            {NAV_TABS.map((t) => (
              <Link
                key={t.key}
                href={t.href}
                onClick={onGo}
                aria-current={active === t.key ? "page" : undefined}
                className={cn("flex h-12 items-center gap-2 rounded-md px-3 text-base hover:bg-surface1-hovered", active === t.key ? "bg-surface3 font-medium" : "text-neutral1")}
              >
                <t.icon className="size-5 text-neutral2" aria-hidden /> {t.label}
              </Link>
            ))}
          </div>
        </section>
      )}
      <section className="flex flex-col gap-1">
        <Card
          href="/status"
          onGo={onGo}
          icon={<LiveDot tone={health.tone} className="size-3" />}
          title="Status"
          line={
            <span className={cn(health.tone === "down" ? "text-critical" : health.tone === "wait" ? "text-warning" : "")}>
              {health.text} · latency and contracts
            </span>
          }
        />
        <Card href="/ai" onGo={onGo} icon={<span className="flex -space-x-1.5"><Image src="/logos/ai/claude.svg" alt="" width={18} height={18} className="rounded-full bg-surface1 ring-2 ring-accent2" /><Image src="/logos/ai/chatgpt.svg" alt="" width={18} height={18} className="rounded-full bg-white p-0.5 ring-2 ring-accent2" /></span>} title="Use it in your AI app" line="Claude and ChatGPT read your positions and draft rules" />
        <Card href="/settings#telegram" onGo={onGo} icon={<TelegramMark size={22} />} title="Telegram alerts" line="A message each time a rule acts" />
        <Card href="/demo" onGo={onGo} icon={<PlayCircleIcon />} title="Watch the demo" line="A rule acting on a real swap, start to finish" />
      </section>
      <div className="grid grid-cols-2 gap-4 px-1">
        <Column title="Learn">
          <a href={DOCS_URL} className={linkCls} onClick={onGo}>
            <BookOpenIcon /> Docs
          </a>
          <button
            type="button"
            className={cn(linkCls, "text-left")}
            onClick={() => {
              onGo();
              window.dispatchEvent(new Event(TOUR_EVENT));
            }}
          >
            <CompassIcon /> Take the tour
          </button>
          <Link href="/pitch" className={linkCls} onClick={onGo}>
            <PresentationIcon /> The pitch
          </Link>
        </Column>
        <Column title="Project">
          <a href={REPO} target="_blank" rel="noreferrer" className={linkCls} onClick={onGo}>
            <GithubMark /> Source code
          </a>
          {/* the beta's bug report: a GitHub issue that already says where, in which mode and on which build */}
          <a href={reportUrl()} target="_blank" rel="noreferrer" className={linkCls} onClick={onGo}>
            <BugIcon /> Report a problem
          </a>
        </Column>
      </div>
      <p className="flex gap-4 border-t border-surface3 px-1 pt-3 text-sm text-neutral2">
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

/** The logo and its menu. `tabsHidden` turns the chevron into a hamburger and adds the app's places to the panel. */
export function CompanyMenu({ tabsHidden, icons }: { tabsHidden: boolean; icons: { menu: string; chevron: string } }) {
  const [open, setOpen] = useState(false);
  const hover = useMedia("(min-width: 1025px)");
  const sheet = useMedia("(max-width: 449px)");
  const pathname = usePathname();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const later = (v: boolean, ms: number) => {
    if (!hover) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(v), ms);
  };
  useEffect(() => setOpen(false), [pathname]);
  const close = () => setOpen(false);

  const trigger = (
    <div className="flex items-center gap-1" onPointerEnter={(e) => e.pointerType === "mouse" && later(true, 75)} onPointerLeave={(e) => e.pointerType === "mouse" && later(false, 150)}>
      <Link href="/" aria-label="Tsuneni home" className="flex items-center gap-2 rounded-md outline-none focus-visible:outline-1 focus-visible:outline-neutral2">
        <Seal size={32} />
        <span className="hidden text-xl font-medium tracking-tight min-[1281px]:inline">Tsuneni</span>
      </Link>
      <button
        type="button"
        aria-label="Menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex size-8 items-center justify-center rounded-md text-neutral2 outline-none hover:text-neutral1 focus-visible:outline-1 focus-visible:outline-neutral2"
      >
        <MenuIcon className={cn("size-5", icons.menu)} />
        <ChevronDownIcon className={cn("size-4 transition-transform", icons.chevron, open && "rotate-180")} />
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
        className="max-h-[calc(100dvh-84px)] w-[400px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-xl bg-surface2 p-3"
      >
        <MenuBody showApp={tabsHidden} onGo={close} />
      </PopoverContent>
    </Popover>
  );
}
