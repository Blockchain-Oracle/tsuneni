import { EXPLORER } from "@/lib/site"

/*
 * One rule firing (or one copy landing), the way the app's proof sheet shows it (apps/web/src/features/proof/proof-sheet.tsx): the swap
 * that crossed the trigger, the Watcher's reaction on Lasna, and the Executor's callback, each linked to its own
 * explorer, with the time from swap to callback. Every hash here is a real Testnet transaction.
 */

type Chain = "base" | "unichain" | "lasna"

const NAME: Record<Chain, string> = { base: "Base Sepolia", unichain: "Unichain Sepolia", lasna: "Reactive Lasna" }
const LOGO: Record<Chain, string> = { base: "/logos/base.svg", unichain: "/logos/unichain.svg", lasna: "/logos/reactive-mark.svg" }

const short = (h: string) => `${h.slice(0, 6)}…${h.slice(-4)}`

/** A transaction hash, shortened, linked to its explorer. */
export function Tx({ chain, hash }: { chain: Chain; hash: string }) {
  return (
    <a href={`${EXPLORER[chain]}/tx/${hash}`} target="_blank" rel="noreferrer" className="font-mono text-[0.9em] text-signal no-underline hover:underline">
      {short(hash)}
    </a>
  )
}

function Leg({ n, title, chain, hash, note }: { n: number; title: string; chain: Chain; hash: string; note?: string }) {
  return (
    <li className="relative flex gap-3 pb-5 last:pb-0">
      <span className="z-10 flex size-6 shrink-0 items-center justify-center rounded-full bg-signal text-[11px] font-semibold text-white dark:text-[#0c0b0a]">{n}</span>
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[14px] font-medium">{title}</span>
        <span className="flex items-center gap-1.5 text-[12.5px] text-fd-muted-foreground">
          {/* biome-ignore lint/performance/noImgElement: a static export */}
          <img src={LOGO[chain]} alt="" width={12} height={12} className="rounded-[3px]" /> {NAME[chain]}
        </span>
        <span className="flex flex-wrap items-center gap-2 text-[13px]">
          <Tx chain={chain} hash={hash} />
          {note ? <span className="text-fd-muted-foreground">{note}</span> : null}
        </span>
      </div>
    </li>
  )
}

export function Proof({
  title,
  latency,
  result,
  origin,
  reactive,
  callback,
  legs = ["Swap crossed the trigger", "Watcher reacted", "Executor acted"],
}: {
  title: string
  latency: string
  result?: string
  origin: { chain: Chain; hash: string }
  reactive: string
  callback: { chain: Chain; hash: string }
  /** the three legs' names: a copy's are the leader's transaction, the Copier's reaction and the copy */
  legs?: [string, string, string]
}) {
  return (
    <figure className="not-prose my-6 rounded-xl border border-fd-border bg-fd-card p-5">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <span className="text-[15px] font-semibold">{title}</span>
          {result ? <span className="text-[13px] text-fd-muted-foreground">{result}</span> : null}
        </div>
        <div className="flex flex-col items-end">
          <span className="text-[26px] leading-none font-semibold tracking-[-0.02em]">{latency}</span>
          <span aria-hidden className="mt-1.5 flex gap-1">
            <span className="size-1.5 rounded-full bg-signal" />
            <span className="size-1.5 rounded-full bg-signal" />
            <span className="size-1.5 rounded-full bg-signal" />
          </span>
        </div>
      </div>
      <ol className="relative m-0 list-none p-0 before:absolute before:top-3 before:bottom-3 before:left-[11px] before:w-px before:bg-fd-border">
        <Leg n={1} title={legs[0]} chain={origin.chain} hash={origin.hash} />
        <Leg n={2} title={legs[1]} chain="lasna" hash={reactive} />
        <Leg n={3} title={legs[2]} chain={callback.chain} hash={callback.hash} note={`+${latency} after ${legs[0].startsWith("Swap") ? "the swap" : "theirs"}`} />
      </ol>
    </figure>
  )
}
