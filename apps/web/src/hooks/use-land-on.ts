"use client";

import { useEffect } from "react";

const SETTLE_MS = 3000;
/** The longest a scroll waits for a closing sheet to let the page go (its scroll lock lasts its close animation). */
const LOCK_WAIT_MS = 1000;
/** How long the ring on a place just landed on lasts (globals.css, `[data-landed]`). */
const RING_MS = 1600;
/** How long the page must keep still before an arrival rings its place (so a slow load doesn't fade it unseen). */
const QUIET_MS = 300;
const READER = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

/** The first shown of the places marked `data-land={name}`: a page may draw one for a desktop and one for a phone. */
export function landing(name: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>(`[data-land="${name}"]`)].find((e) => e.getClientRects().length > 0);
}

/** Show where a link went, even when the place was already on screen and nothing scrolled: focus moves there (a screen
 *  reader reads it; no second scroll) and a ring in the brand colour fades round it. Pressed again, the ring starts
 *  over. */
function mark(el: HTMLElement) {
  if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
  el.focus({ preventScroll: true });
  el.removeAttribute("data-landed");
  // reading a layout value between the two restarts the animation
  void el.offsetWidth;
  el.setAttribute("data-landed", "");
  window.setTimeout(() => el.removeAttribute("data-landed"), RING_MS);
}

/** Scroll to a place on this page now, once nothing holds the page still (a closing sheet locks its scroll until it is
 *  gone), and mark it. For a link to the page already open, whose hash alone changes and so re-renders nothing. False
 *  if the page has no such place. */
export function landNow(name: string): boolean {
  const el = landing(name);
  if (!el) return false;
  const started = performance.now();
  const go = () => {
    if (document.body.hasAttribute("data-scroll-locked") && performance.now() - started < LOCK_WAIT_MS) return requestAnimationFrame(go);
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    mark(el);
  };
  go();
  return true;
}

/** A link that names a place (`#name`, marked `data-land={name}`) lands on it once the page has settled. A route behind
 *  Suspense commits its fallback first, so the router's own hash scroll finds nothing, and what sits above the place
 *  (figures, a chart, alerts) grows as its data arrives. So it aims again each time the page's height changes, for a
 *  few seconds, and stops the moment the reader scrolls, taps or types. `key` re-runs it for a link to the same page
 *  with another query (another ?tab). The place is marked once it has landed. */
export function useLandOn(name: string, key: unknown) {
  useEffect(() => {
    if (window.location.hash !== `#${name}`) return;
    const el = landing(name);
    if (!el) return;
    // ring once the page has kept still a moment (or when the watch ends), never after the reader has moved on
    let ringed = false;
    let quiet: ReturnType<typeof setTimeout> | undefined;
    const ring = () => {
      if (ringed) return;
      ringed = true;
      mark(el);
    };
    const aim = () => {
      el.scrollIntoView({ block: "start" });
      clearTimeout(quiet);
      quiet = setTimeout(ring, QUIET_MS);
    };
    aim();
    const grows = new ResizeObserver(aim);
    grows.observe(document.body);
    const stop = () => {
      grows.disconnect();
      clearTimeout(timer);
      clearTimeout(quiet);
      for (const e of READER) window.removeEventListener(e, stop);
    };
    const timer = setTimeout(() => {
      stop();
      ring();
    }, SETTLE_MS);
    for (const e of READER) window.addEventListener(e, stop, { passive: true });
    return stop;
  }, [name, key]);
}
