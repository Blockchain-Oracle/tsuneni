"use client";
// The help menu and the tour (flows/first-run.md "First visit" 2): a one-time, skippable tour in three steps
// (position → rule → proof), shown once on your first visit to your own Portfolio and replayable from here anytime.

import { ArrowLeftIcon, ArrowRightIcon, BookOpenIcon, CircleHelpIcon, CompassIcon, ExternalLinkIcon, PlayCircleIcon, PresentationIcon, StethoscopeIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { useMounted } from "@/hooks/use-mounted";
import { DOCS_URL } from "@/modes/testnet";

const SEEN = "tsuneni.tour.v1";
export const TOUR_EVENT = "tsuneni:tour";

const STEPS = [
  {
    img: "/tour/position.webp",
    alt: "A position's page: its price chart with the range, the rules watching it and its activity",
    title: "Your position, watched",
    line: "Your Uniswap v4 position stays in your wallet. Its page shows the price against its range, what it holds, and the rules watching it.",
  },
  {
    img: "/tour/add-rule-types.webp",
    alt: "Add rule: Keep in range, Exit, Trailing exit, Fees and Move",
    title: "Rules you set",
    line: "Keep it in range, exit at a price (or whichever comes first), trail the price, collect fees, move it, then trade back after. Reactive checks them on every swap.",
  },
  {
    img: "/tour/proof.webp",
    alt: "The proof sheet: the swap, Reactive's reaction and the callback, about a second apart",
    title: "Proof of every action",
    line: "When a rule acts you get three transactions: the swap that crossed it, Reactive's reaction, and the callback that acted. Each opens on its explorer.",
  },
];

export function HelpMenu() {
  const { address } = useConnectedWallet();
  const pathname = usePathname();
  const mounted = useMounted();
  const [touring, setTouring] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  // once, on your first visit to your own Portfolio (never over the landing a judge opens first)
  const seen = !mounted || localStorage.getItem(SEEN) === "1";
  const auto = !seen && !dismissed && !!address && pathname.toLowerCase() === `/account/${address.toLowerCase()}`;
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

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Help" className="hidden sm:inline-flex">
            <CircleHelpIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuGroup>
            <DropdownMenuItem onSelect={() => setTouring(true)}>
              <CompassIcon /> Take the tour
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/demo">
                <PlayCircleIcon /> Watch the demo
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/pitch">
                <PresentationIcon /> The pitch
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href={DOCS_URL}>
                <BookOpenIcon /> Docs <ExternalLinkIcon className="ml-auto" />
              </a>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/status">
                <StethoscopeIcon /> Status
              </Link>
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <p className="px-2 py-1.5 text-xs text-ink-3">Search anything with ⌘K</p>
        </DropdownMenuContent>
      </DropdownMenu>
      {open && <Tour onClose={close} />}
    </>
  );
}

function Tour({ onClose }: { onClose: () => void }) {
  const [i, setI] = useState(0);
  const s = STEPS[i]!;
  const last = i === STEPS.length - 1;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle>{s.title}</DialogTitle>
          <DialogDescription>{s.line}</DialogDescription>
        </DialogHeader>
        <div className="overflow-hidden rounded-lg border">
          <Image src={s.img} alt={s.alt} width={1600} height={900} className="h-auto w-full" priority />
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
            <Button onClick={() => (last ? onClose() : setI(i + 1))}>
              {last ? "Done" : "Next"} {!last && <ArrowRightIcon data-icon="inline-end" />}
            </Button>
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
