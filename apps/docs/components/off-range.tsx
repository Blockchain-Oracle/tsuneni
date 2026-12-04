"use client"
/* The docs' 404 in the app's picture (apps/web/src/features/errors/off-range.tsx): a range on a loop. The price drifts
   out of the band, the three legs light, the band re-ranges around it. No figure is shown: the docs are static and
   don't read the index, so the pace is only illustrative. Reduced motion keeps the out-of-range frame. */
import { useSearchContext } from "fumadocs-ui/contexts/search"
import Link from "next/link"
import { useEffect, useState } from "react"
import { DOCS } from "@/lib/site"

type Frame = { phase: "out" | "react" | "in"; band: number; price: number; legs: number }
const WIDTH = 34
const PAST = 10
// the needle stays between these, so a band centred on it never meets the track's ends
const LOW = 21
const HIGH = 79
const FIRST: Frame = { phase: "out", band: 16, price: 16 + WIDTH + PAST + 4, legs: 0 }
// out of range holds the longest (it is what a dead link is, and what a still frame should catch); re-ranged is brief
const HOLD_OUT = 2600
const HOLD_IN = 900
// the band's glide (its CSS duration): green and "Re-ranged" only once it covers the price
const GLIDE = 600
const LEG = 500
// the needle's 900 ms move crosses the band's edge about this far in: the chip flips then
const CROSS = 400

function useLoop() {
  const [f, setF] = useState<Frame>(FIRST)
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const timers: ReturnType<typeof setTimeout>[] = []
    const at = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms))
    const cycle = (from: Frame) => {
      at(HOLD_OUT, () => setF((x) => ({ ...x, phase: "react", legs: 1 })))
      at(HOLD_OUT + LEG, () => setF((x) => ({ ...x, legs: 2 })))
      at(HOLD_OUT + 2 * LEG, () => setF((x) => ({ ...x, legs: 3 })))
      const band = Math.min(Math.max(from.price - WIDTH / 2, 4), 96 - WIDTH)
      const landed = HOLD_OUT + 2 * LEG + 120
      at(landed, () => setF((x) => ({ ...x, band })))
      at(landed + GLIDE, () => setF((x) => ({ ...x, phase: "in" })))
      const price = band + WIDTH + PAST <= HIGH ? band + WIDTH + PAST : Math.max(band - PAST, LOW)
      const drift = landed + GLIDE + HOLD_IN
      at(drift, () => setF((x) => ({ ...x, legs: 0, price })))
      at(drift + CROSS, () => {
        const next: Frame = { phase: "out", band, price, legs: 0 }
        setF(next)
        cycle(next)
      })
    }
    cycle(FIRST)
    return () => timers.forEach(clearTimeout)
  }, [])
  return f
}

export function OffRange() {
  const f = useLoop()
  const out = f.phase !== "in"
  // nginx serves 404.html for any missing path; the page was rendered at build, so read the path the visitor asked for
  const [pathname, setPathname] = useState("")
  useEffect(() => setPathname(window.location.pathname), [])
  const { setOpenSearch } = useSearchContext()
  const chip = f.phase === "out" ? ["Out of range", "bg-wait-soft text-wait"] : f.phase === "react" ? ["Re-ranging", "bg-signal-soft text-signal"] : ["Re-ranged", "bg-up-soft text-up"]
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-6 px-4 py-16 text-center md:py-24">
      <p className="font-mono text-[11px] tracking-[0.14em] text-ink-3 uppercase">
        404 · <span className="normal-case tracking-normal">{pathname}</span>
      </p>
      <p className="-my-2 font-mono text-[clamp(88px,22vw,168px)] leading-none font-medium tracking-[-0.05em] select-none" aria-hidden>
        4
        <span className={`inline-block ${out ? "translate-y-[0.06em] text-wait" : ""}`} style={{ transition: "color 300ms ease-in-out, transform 900ms ease-in-out" }}>0</span>
        4
      </p>
      <div className="w-full rounded-xl border border-fd-border bg-fd-card px-5 pt-4 pb-4 sm:px-7" aria-hidden>
        <div className="relative h-16">
          <div className="absolute inset-x-0 bottom-4 h-px bg-[var(--line-strong)]" />
          <div
            className={`absolute bottom-[11px] h-[11px] rounded-[3px] border transition-[left,background-color,border-color] duration-[600ms] ease-in-out ${out ? "border-wait/60 bg-wait-soft" : "border-up/50 bg-up-soft"}`}
            style={{ left: `${f.band}%`, width: `${WIDTH}%` }}
          />
          <div className="absolute top-0 bottom-0 -translate-x-1/2 transition-[left] duration-[900ms] ease-in-out" style={{ left: `${f.price}%` }}>
            <div className="absolute bottom-[7px] left-1/2 h-[30px] w-[2px] -translate-x-1/2 bg-fd-foreground" />
            <div className={`absolute bottom-[34px] left-1/2 size-[11px] -translate-x-1/2 rounded-full border-2 border-fd-card transition-colors duration-300 ${out ? "bg-wait" : "bg-fd-foreground"}`} />
          </div>
        </div>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <span className="flex items-center gap-x-3 text-[11px] text-ink-3">
            {["swap", "Reactive", "callback"].map((name, i) => (
              <span key={name} className="inline-flex items-center gap-1">
                <span className={`size-2 rounded-full transition-colors duration-200 ${f.legs > i ? "bg-signal" : "border border-ink-3"}`} />
                {name}
              </span>
            ))}
          </span>
          <span className={`rounded-sm px-1.5 py-0.5 text-[11px] font-medium transition-colors duration-300 ${chip[1]}`}>{chip[0]}</span>
        </div>
      </div>
      <div className="flex flex-col items-center gap-2">
        <h1 className="font-mono text-2xl font-medium tracking-[-0.02em] md:text-[28px]">This page is out of range</h1>
        <p className="max-w-[52ch] text-balance text-fd-muted-foreground">Tsuneni puts positions back in range on its own. Docs pages, not so much.</p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Link href={DOCS.start} className="inline-flex h-10 items-center gap-1.5 rounded-md bg-fd-primary px-4 text-[14px] font-semibold text-fd-primary-foreground">
          Re-range to the guide →
        </Link>
        <button type="button" onClick={() => setOpenSearch(true)} className="inline-flex h-10 items-center gap-1.5 rounded-md border border-fd-border px-4 text-[14px] font-medium hover:bg-fd-muted">
          Search the docs
          <kbd className="ml-1 hidden rounded border border-fd-border px-1 font-mono text-[10px] text-ink-3 sm:inline">⌘K</kbd>
        </button>
      </div>
    </main>
  )
}
