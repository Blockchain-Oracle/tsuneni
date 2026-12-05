"use client";
// "One Watcher. Every chain.": the landing's picture of how Tsuneni reaches every network. Reactive's mark in the
// middle, each chain on a ring around it, and the loop drawn as it runs: a swap travels in from a chain (ink), the
// action travels back out (vermilion), one chain after another; Base's goes out to Unichain, as a cross-chain rule
// does. The pulses rest under the discs between runs, and stop for anyone who asks for less motion (globals.css).
import { ArrowRightIcon, FlaskConicalIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { ChainLogo } from "@/components/marks/token-pair";
import { DotParts } from "@/components/marks/dot-parts";
import { LiveDot } from "@/components/marks/status-chip";
import { ModeLink } from "@/modes/mode-link";
import { IS_TESTNET } from "@/modes/testnet";
import { MAINNET_SINCE, NETWORKS } from "./networks";

/** The ring's radius, in % of the picture. */
const R = 37;
/** One loop of the whole picture: each chain's swap starts a fifth of it after the last. */
const LOOP_S = 4.5;

const nodes = NETWORKS.map((n, i) => {
  const a = ((-90 + (i * 360) / NETWORKS.length) * Math.PI) / 180;
  return { ...n, x: 50 + R * Math.cos(a), y: 50 + R * Math.sin(a) };
});

export function NetworkOrbit() {
  return (
    <section id="networks" aria-labelledby="networks-title" className="grid scroll-mt-24 items-center gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <div className="max-w-[46ch]">
        <p className="label-micro">Where it runs</p>
        <h2 id="networks-title" className="display mt-3 text-[26px] md:text-[32px]">
          One Watcher. Every chain.
        </h2>
        <p className="mt-3 text-ink-2">
          Your rule acts on its own chain, or on another, about a second after the swap.
        </p>
        <div className="mt-8 flex flex-col divide-y rounded-lg border bg-card">
          <Mode
            mark={<LiveDot tone="up" className="mx-1" />}
            name="Mainnet"
            line={[`Live beta since ${MAINNET_SINCE}`, "real funds, small amounts"]}
            link={IS_TESTNET ? { to: "mainnet", text: "Open" } : { href: "/status", text: "Status" }}
          />
          <Mode
            mark={<FlaskConicalIcon className="size-4 text-ink-2" aria-hidden />}
            name="Testnet"
            line={["Base Sepolia", "Unichain Sepolia", "free test funds"]}
            link={IS_TESTNET ? { href: "/explore/activity", text: "Every loop" } : { to: "testnet", text: "Try it" }}
          />
        </div>
      </div>
      <Orbit />
    </section>
  );
}

function Mode({ mark, name, line, link }: { mark: React.ReactNode; name: string; line: string[]; link: { to: "mainnet" | "testnet"; text: string } | { href: string; text: string } }) {
  const cls = "inline-flex shrink-0 items-center gap-1 text-sm font-[535] text-signal-ink hover:underline";
  return (
    <div className="flex items-center gap-3 px-4 py-3.5">
      <span className="flex w-6 shrink-0 justify-center">{mark}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-[535]">{name}</span>
        <DotParts parts={line} className="text-sm text-ink-3" />
      </span>
      {"to" in link ? (
        <ModeLink to={link.to} href="/" className={cls}>
          {link.text}
          <ArrowRightIcon className="size-3.5" aria-hidden />
        </ModeLink>
      ) : (
        <Link href={link.href} className={cls}>
          {link.text}
          <ArrowRightIcon className="size-3.5" aria-hidden />
        </Link>
      )}
    </div>
  );
}

function Orbit() {
  const n = nodes.length;
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[460px]" role="img" aria-label={`Reactive in the middle, linked to ${NETWORKS.map((x) => x.name).join(", ")}`}>
      <svg viewBox="0 0 100 100" className="absolute inset-0 size-full overflow-visible" aria-hidden>
        <circle cx="50" cy="50" r={R + 9} fill="none" stroke="var(--line-strong)" strokeWidth="0.2" opacity="0.5" />
        <circle cx="50" cy="50" r={R} fill="none" stroke="var(--line-strong)" strokeWidth="0.25" strokeDasharray="0.5 1.5" />
        <circle cx="50" cy="50" r={R * 0.5} fill="none" stroke="var(--line-strong)" strokeWidth="0.2" opacity="0.6" />
        {nodes.map((p) => (
          <line key={p.key} x1="50" y1="50" x2={p.x} y2={p.y} stroke="var(--line-strong)" strokeWidth="0.25" />
        ))}
        {nodes.map((p, i) => {
          // Base's action goes out to Unichain (a price on one chain acting on another); every other chain's comes home
          const out = i === 0 ? nodes[1] : p;
          const begin = `${(i * LOOP_S) / n}s`;
          return (
            <g key={p.key} className="orbit-pulse">
              <circle r="1" fill="var(--ink-2)">
                <animateMotion dur={`${LOOP_S}s`} begin={begin} repeatCount="indefinite" calcMode="linear" keyPoints="0;1;1" keyTimes="0;0.22;1" path={`M${p.x},${p.y} L50,50`} />
              </circle>
              <circle r="1.3" fill="var(--signal)">
                <animateMotion dur={`${LOOP_S}s`} begin={begin} repeatCount="indefinite" calcMode="linear" keyPoints="0;0;1;1" keyTimes="0;0.24;0.46;1" path={`M50,50 L${out.x},${out.y}`} />
              </circle>
            </g>
          );
        })}
      </svg>

      {/* Reactive: the Watcher, breathing */}
      <div className="absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center">
        <span className="relative flex size-[72px] items-center justify-center rounded-full border bg-card shadow-medium">
          <span className="absolute -inset-3 animate-breathe rounded-full border border-signal/25" aria-hidden />
          <Image src="/logos/reactive-mark.svg" alt="" width={34} height={34} className="size-[34px]" />
        </span>
        <span className="absolute top-full mt-2 rounded-sm bg-background px-1.5 py-0.5 text-center text-xs leading-tight whitespace-nowrap">
          <span className="block font-[535]">Reactive</span>
          <span className="block text-ink-3">the Watcher</span>
        </span>
      </div>

      {nodes.map((p) => (
        <div key={p.key} title={p.title} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${p.x}%`, top: `${p.y}%` }}>
          <span className="flex size-12 items-center justify-center rounded-[14px] border bg-card shadow-short below-451:size-10">
            <ChainLogo chain={{ logo: p.logo, name: "" }} size={28} />
          </span>
          <span className="absolute top-full left-1/2 mt-1.5 -translate-x-1/2 rounded-sm bg-background px-1 text-xs font-[535] whitespace-nowrap">
            {p.name}
            {p.role && <span className="font-normal text-ink-3"> · {p.role}</span>}
          </span>
        </div>
      ))}
    </div>
  );
}
