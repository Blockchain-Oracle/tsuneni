"use client";
// The first-visit walkthrough: coach marks on the real controls, once per page per browser, skippable at every step
// (✕, Esc, or a click outside), replayable from the logo menu and search ("Take the tour"). Three pages have one:
// the landing (where to start, a rule acting for real, where it runs, the three jobs, Ask), Trade (the ticket, part by
// part, down to its button), and a position (its rules and, on Mainnet, the Hyperliquid hedge). A visit that came for
// something (a proof link, a plan, a copy) is never interrupted, and nothing starts over an open dialog.
// driver.js (MIT) draws the highlight and the card; globals.css (`.tsuneni-tour`) dresses it in the app's tokens.
import "driver.js/dist/driver.css";
import type { Driver, DriveStep } from "driver.js";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useMounted } from "@/hooks/use-mounted";
import { IS_TESTNET, MODE_NAME } from "@/modes/testnet";

export const REPO = "https://github.com/Blockchain-Oracle/tsuneni";
/** A new issue, prefilled with the page, the mode and the build (no wallet address: that's yours to add or not). */
export function reportUrl() {
  const page = typeof window === "undefined" ? "" : window.location.pathname;
  const build = process.env.NEXT_PUBLIC_BUILD ?? "";
  const body = `**What happened**\n\n\n**What you expected**\n\n\n---\nPage: ${page}\nMode: ${MODE_NAME}${build ? `\nBuild: ${build}` : ""}`;
  return `${REPO}/issues/new?title=${encodeURIComponent(`[${MODE_NAME}] `)}&body=${encodeURIComponent(body)}`;
}

/** "Take the tour", from the logo menu or search: this page's tour, or the landing's where the page has none. */
export const TOUR_EVENT = "tsuneni:tour";

type TourName = "home" | "trade" | "position";
type Step = { sel: string; title: string; line: string; side?: "top" | "right" | "bottom" | "left"; align?: "start" | "center" | "end" };

const tourOf = (path: string): TourName | null => (path === "/" ? "home" : path === "/trade" ? "trade" : /^\/positions\/v[34]\//.test(path) ? "position" : null);
const seenKey = (t: TourName) => `tsuneni.tour.${t}.v2`;
/** Query keys that only set the page up (the ticket's fields, the landing's intro): they don't mean the visit came for something. */
const SETUP_PARAMS = new Set(["intro", "tour", "mode", "chain", "pool", "tab", "side", "type"]);

function stepsOf(t: TourName): Step[] {
  if (t === "home")
    return [
      IS_TESTNET
        ? { sel: '[data-tour="start"]', title: "Start here, no wallet needed", line: "Try it on Testnet gives you a funded test wallet in about 5 seconds.", side: "bottom", align: "start" }
        : { sel: '[data-tour="start"]', title: "Connect your wallet", line: "Your positions stay in your wallet. A beta: use small amounts.", side: "bottom", align: "start" },
      IS_TESTNET
        ? { sel: '[data-tour="loop"]', title: "A rule acting, for real", line: "The latest rule that fired, swap to action. Open its proof to check each transaction.", side: "left" }
        : { sel: '[data-tour="loop"]', title: "A watched position", line: "A real position with its rules. Open it to see every action's proof.", side: "left" },
      { sel: '[data-tour="chains"]', title: "Where it runs", line: IS_TESTNET ? "Tap the marks for every network, or the pill to open Mainnet." : "Tap the marks for every network, or the pill for live status.", side: "top", align: "start" },
      { sel: '[data-tour="nav"]', title: "Pick a job", line: "Trade at your price, copy a trader, or protect liquidity in Pool.", side: "bottom", align: "start" },
      { sel: 'button[aria-label="Ask Tsuneni"]', title: "Or just say it", line: "Type “sell my ETH if it drops 5%” and get a filled ticket to sign.", side: "bottom", align: "end" },
    ];
  if (t === "trade")
    return [
      { sel: '[data-tour="ticket-tabs"]', title: "Four ways to trade", line: "Order waits for your price, Swap trades now, and the other two keep running.", side: "bottom", align: "start" },
      { sel: '[data-tour="ticket-side"]', title: "Buy or sell", line: "Pick a side; the ticket follows.", side: "left" },
      { sel: '[data-tour="ticket-type"]', title: "When it acts", line: "Pick when it acts: take profit, stop loss, or both.", side: "left" },
      { sel: '[data-tour="ticket-price"]', title: "Your price", line: "Type the price, or tap a chip to set it a % from today's.", side: "left" },
      { sel: '[data-tour="ticket-amount"]', title: "How much", line: "Type the amount, or drag the slider. It stays in your wallet until then.", side: "left" },
      {
        sel: '[data-tour="ticket-place"]',
        title: "Place it",
        line: IS_TESTNET
          ? "Connect, or take a free test wallet here. One signature and it's watched."
          : "One signature, and Reactive acts about a second after the price gets there.",
        side: "top",
      },
    ];
  return [
    { sel: '[data-tour="position-rules"]', title: "This position's rules", line: "Each rule is checked on every swap, and every action keeps its proof.", side: "left" },
    { sel: 'section[aria-label="Hedge on Hyperliquid"]', title: "Hedge it on Hyperliquid", line: "Short this position's ETH from your own Hyperliquid account, in three steps.", side: "left" },
  ];
}

/** The step's element as it shows now (desktop and phone layouts draw some parts twice, one of them hidden). */
function shown(sel: string): Element | null {
  for (const el of document.querySelectorAll(sel)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

const toursOff = () => {
  try {
    return localStorage.getItem("tsuneni.tour.off") === "1" || navigator.webdriver;
  } catch {
    return true;
  }
};
const seen = (t: TourName) => {
  try {
    return localStorage.getItem(seenKey(t)) === "1";
  } catch {
    return true; // storage blocked: never nag on every visit
  }
};
const markSeen = (t: TourName) => {
  try {
    localStorage.setItem(seenKey(t), "1");
  } catch {}
};

/** Wait for the first step's element (the page may still be loading its data), then draw the tour from what shows. */
async function run(t: TourName, signal: AbortSignal): Promise<Driver | null> {
  const steps = stepsOf(t);
  for (let waited = 0; waited < 10_000 && !shown(steps[0]!.sel); waited += 250) {
    await new Promise((r) => setTimeout(r, 250));
    if (signal.aborted) return null;
  }
  // a dialog or sheet the visitor opened comes first: try again on the next visit
  if (signal.aborted || document.querySelector('[role="dialog"][data-state="open"]')) return null;
  const live = steps.filter((s) => shown(s.sel));
  if (!live.length) return null;
  const { driver } = await import("driver.js");
  if (signal.aborted) return null;
  const d = driver({
    popoverClass: "tsuneni-tour",
    showProgress: live.length > 1,
    progressText: "{{current}} of {{total}}",
    nextBtnText: "Next",
    prevBtnText: "Back",
    doneBtnText: "Got it",
    stagePadding: 6,
    stageRadius: 14,
    overlayOpacity: 0.55,
    smoothScroll: true,
    allowClose: true,
    steps: live.map(
      (s): DriveStep => ({
        element: () => shown(s.sel) ?? document.body,
        popover: { title: s.title, description: s.line, side: s.side, align: s.align ?? "center" },
      }),
    ),
    // the first step has nowhere to go back to
    onPopoverRender: (pop, { state }) => {
      if (!state.activeIndex) pop.previousButton.style.display = "none";
    },
    onDestroyed: () => markSeen(t),
  });
  d.drive();
  return d;
}

export function TourHost() {
  const pathname = usePathname();
  const router = useRouter();
  const mounted = useMounted();

  // the first visit to a page with a tour
  useEffect(() => {
    if (!mounted) return;
    const t = tourOf(pathname);
    const params = new URLSearchParams(window.location.search);
    const asked = [...params.keys()].some((k) => !SETUP_PARAMS.has(k));
    const replay = params.get("tour") === "1";
    if (!t || (!replay && (toursOff() || seen(t) || asked))) return;
    const ac = new AbortController();
    let d: Driver | null = null;
    // a beat for redirects (a connected wallet leaves the landing for its Portfolio) and the first paint to settle
    const timer = setTimeout(() => void run(t, ac.signal).then((x) => (d = x)), 1200);
    return () => {
      ac.abort();
      clearTimeout(timer);
      d?.destroy();
    };
  }, [pathname, mounted]);

  // "Take the tour": this page's, or the landing's
  useEffect(() => {
    const ac = new AbortController();
    const on = () => {
      const t = tourOf(window.location.pathname);
      if (t) void run(t, ac.signal);
      else router.push("/?intro=true&tour=1");
    };
    window.addEventListener(TOUR_EVENT, on);
    return () => {
      ac.abort();
      window.removeEventListener(TOUR_EVENT, on);
    };
  }, [router]);

  return null;
}
