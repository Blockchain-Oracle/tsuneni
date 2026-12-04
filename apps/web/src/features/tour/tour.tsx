"use client";
// The tour (the first-run flow "First visit" 2): a one-time, skippable tour in three steps (position → rule → proof),
// shown once on your first visit to your own Portfolio and replayable from the company menu and search anytime.

import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import Image from "next/image";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAccountIndex } from "@/features/data/hooks";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { useMounted } from "@/hooks/use-mounted";
import { MODE_NAME } from "@/modes/testnet";

export const REPO = "https://github.com/Blockchain-Oracle/tsuneni";
/** A new issue, prefilled with the page, the mode and the build (no wallet address: that's yours to add or not). */
export function reportUrl() {
  const page = typeof window === "undefined" ? "" : window.location.pathname;
  const build = process.env.NEXT_PUBLIC_BUILD ?? "";
  const body = `**What happened**\n\n\n**What you expected**\n\n\n---\nPage: ${page}\nMode: ${MODE_NAME}${build ? `\nBuild: ${build}` : ""}`;
  return `${REPO}/issues/new?title=${encodeURIComponent(`[${MODE_NAME}] `)}&body=${encodeURIComponent(body)}`;
}

const SEEN = "tsuneni.tour.v1";
export const TOUR_EVENT = "tsuneni:tour";

// each capture comes in the light and the dark theme (`<name>-light.webp`, `<name>-dark.webp`), shown with the theme
const STEPS = [
  {
    img: "/tour/step-position",
    w: 788,
    h: 392,
    alt: "A position's price chart with its range and each rule's level drawn on it",
    title: "Your position, watched",
    line: "Your Uniswap v4 position stays in your wallet. Its page shows the price against its range, with each rule's level drawn on it.",
  },
  {
    img: "/tour/step-rules",
    w: 600,
    h: 454,
    alt: "Add rule: Keep in range, Exit, Trailing exit, Fees and Move",
    title: "Rules you set",
    line: "Keep it in range, exit at a price (or whichever comes first), trail the price, collect fees, move it, then trade back after. Reactive checks them on every swap.",
  },
  {
    img: "/tour/step-proof",
    w: 440,
    h: 650,
    alt: "The proof sheet: the swap, Reactive's reaction and the callback, about a second apart",
    title: "Proof of every action",
    line: "When a rule acts you get three transactions: the swap that crossed it, Reactive's reaction, and the callback that acted. Each opens on its explorer.",
  },
];

export function TourHost() {
  const { address } = useConnectedWallet();
  const pathname = usePathname();
  const mounted = useMounted();
  const [touring, setTouring] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  // a visit that came for something (a proof link, Try's preset, Follow, a tab) isn't interrupted: the tour waits for
  // the next visit instead of opening behind that sheet or dialog, or right after it closes
  const asked = useSearchParams().size > 0;
  const [deferred, setDeferred] = useState(false);
  if (asked && !deferred) setDeferred(true);
  // once, on your first visit to your own Portfolio (never over the landing a judge opens first), on its Positions tab
  // (another tab writes ?tab=, so it counts as asked) and once the wallet has a position for step one to be about
  const seen = !mounted || localStorage.getItem(SEEN) === "1";
  const home = !!address && pathname.toLowerCase() === `/portfolio/${address.toLowerCase()}`;
  const idx = useAccountIndex(home && !seen ? address : "");
  const hasPosition = (idx.data?.positions.length ?? 0) > 0;
  const auto = !seen && !dismissed && !asked && !deferred && home && hasPosition;
  const open = touring || auto;
  // ⌘K → "Take the tour" (the menu itself is hidden on phones, where Find is the way to it)
  useEffect(() => {
    const on = () => setTouring(true);
    window.addEventListener(TOUR_EVENT, on);
    return () => window.removeEventListener(TOUR_EVENT, on);
  }, []);
  const close = () => {
    localStorage.setItem(SEEN, "1");
    setDismissed(true);
    setTouring(false);
  };

  return open ? <Tour onClose={close} /> : null;
}

function Tour({ onClose }: { onClose: () => void }) {
  const [i, setI] = useState(0);
  const s = STEPS[i]!;
  const last = i === STEPS.length - 1;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="sm:max-w-[640px]"
        // Next takes the focus, not Skip: Enter moves the tour on
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).querySelector<HTMLButtonElement>("[data-tour-next]")?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{s.title}</DialogTitle>
          <DialogDescription>{s.line}</DialogDescription>
        </DialogHeader>
        {/* the part of the screen the sentence names, cropped, at full size where it fits */}
        <div className="flex h-[300px] items-center justify-center overflow-hidden rounded-lg border bg-sunken">
          <Image src={`${s.img}-light.webp`} alt={s.alt} width={s.w} height={s.h} className="h-auto max-h-full w-auto max-w-full dark:hidden" priority />
          <Image src={`${s.img}-dark.webp`} alt={s.alt} width={s.w} height={s.h} className="hidden h-auto max-h-full w-auto max-w-full dark:block" priority />
        </div>
        {/* a plain row, not the sticky footer bar: that would sit over the capture's bottom edge */}
        <div className="flex items-center justify-between gap-2">
          <span className="flex gap-1.5" aria-label={`Step ${i + 1} of ${STEPS.length}`}>
            {STEPS.map((_, j) => (
              <span key={j} className={`size-1.5 rounded-full ${j === i ? "bg-signal" : "bg-muted-foreground/30"}`} />
            ))}
          </span>
          <span className="flex gap-2">
            {i === 0 ? (
              <Button variant="ghost" onClick={onClose}>
                Skip
              </Button>
            ) : (
              <Button variant="ghost" onClick={() => setI(i - 1)}>
                <ArrowLeftIcon data-icon="inline-start" /> Back
              </Button>
            )}
            <Button data-tour-next onClick={() => (last ? onClose() : setI(i + 1))}>
              {last ? "Done" : "Next"} {!last && <ArrowRightIcon data-icon="inline-end" />}
            </Button>
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
