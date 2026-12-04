"use client";
// /demo (S09): the narrated demo once it's recorded (NEXT_PUBLIC_DEMO_VIDEO, a YouTube id or URL, embedded privacy-
// enhanced); until then a captioned walk-through built from real screens of this app, labelled as such, and the same
// loop to follow live, step by step, with the proof.

import { ArrowRightIcon, FlaskConicalIcon } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useWayIn } from "@/features/try/way-in";
import { DOCS_URL, IS_TESTNET, OTHER_MODE_URL, testnet } from "@/modes/testnet";

/** A YouTube watch/share URL or a bare id → the id. */
function youtubeId(v: string) {
  const m = v.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{11})/);
  return m?.[1] ?? (/^[\w-]{11}$/.test(v) ? v : null);
}

const STEPS = [
  ["Try it now", "A test wallet in this browser, funded on Base Sepolia and Unichain Sepolia in seconds. Nothing to install."],
  ["Open a position with rules", "A small WETH/USDC position centred on the price, with Keep in range and an Exit, minted to your wallet."],
  ["Move the price", "On Testnet you can push the pool past your range yourself, from our reserve: never your tokens."],
  ["See the proof", "About a second later the rule has acted. The proof shows the swap, Reactive's reaction and the callback, each on its explorer."],
] as const;

export function DemoScreen() {
  const wayIn = useWayIn();
  const id = youtubeId(process.env.NEXT_PUBLIC_DEMO_VIDEO ?? "");
  return (
    <div className="mx-auto flex max-w-[960px] flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Demo</h1>
        <p className="mt-1 text-sm text-ink-2">A swap crosses your rule&apos;s line; about a second later Reactive has called the Executor back and your rule has acted.</p>
      </div>
      {id ? (
        <div className="aspect-video overflow-hidden rounded-lg border bg-card">
          <iframe
            className="size-full"
            src={`https://www.youtube-nocookie.com/embed/${id}`}
            title="Tsuneni demo"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>
      ) : (
        <figure className="flex flex-col gap-2">
          <video className="aspect-video w-full rounded-lg border bg-card" controls playsInline preload="metadata" poster="/demo/walkthrough-poster.jpg">
            <source src="/demo/walkthrough.mp4" type="video/mp4" />
          </video>
          <figcaption className="text-sm text-ink-2">
            A captioned walk-through (2:09, no sound) from real screens of this app and Reactive&apos;s explorer. Its loop: a re-range on Base Sepolia, 800 ms from swap
            to callback. Run the same loop yourself {IS_TESTNET ? "below" : "on Testnet"}, in about two minutes.
          </figcaption>
        </figure>
      )}
      {/* the steps are Testnet's (Try, Move the price): Mainnet keeps only the way there */}
      {IS_TESTNET && (
        <ol className="grid gap-3 sm:grid-cols-2">
          {STEPS.map(([title, text], i) => (
            <li key={title} className="flex gap-3 rounded-lg border bg-card p-4">
              <span className="w-4 shrink-0 pt-px font-mono text-sm text-ink-3 num">{i + 1}</span>
              <span>
                <span className="block font-medium">{title}</span>
                <span className="block text-sm text-ink-2">{text}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      <div className="flex flex-wrap gap-3">
        {/* the walk-through and these steps are Testnet's: on Mainnet, try them there */}
        {IS_TESTNET ? (
          <Button onClick={() => wayIn.open()}>
            <FlaskConicalIcon data-icon="inline-start" /> Try it now
          </Button>
        ) : OTHER_MODE_URL ? (
          <Button asChild>
            <a href={`${OTHER_MODE_URL}/demo`}>
              <FlaskConicalIcon data-icon="inline-start" /> Try it on Testnet
            </a>
          </Button>
        ) : null}
        {/* the demo wallet and the proofs on record are Testnet's: Mainnet keeps only the way there */}
        {IS_TESTNET && (
          <>
            <Button variant="outline" asChild>
              <Link href={`/account/${testnet.demoWallet}`}>
                Watch the demo wallet <ArrowRightIcon data-icon="inline-end" />
              </Link>
            </Button>
            <Button variant="ghost" asChild>
              <a href={`${DOCS_URL}/docs/build/proof`}>Every proof on record</a>
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
