"use client";

import { ModeLink } from "@/modes/mode-link";
import { ArrowRightIcon, ChevronRightIcon, FlaskConicalIcon, WalletIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useMemo } from "react";
import { useAccount } from "wagmi";
import { RuleGlyph } from "@/components/marks/rule-glyph";
import { LiveDot } from "@/components/marks/status-chip";
import { Stopwatch } from "@/components/marks/stopwatch";
import { TokenPair } from "@/components/marks/token-pair";
import { WatchLine } from "@/components/marks/watch-line";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { actionTitle, backLine, swapLine } from "@/features/activity/activity-list";
import { useAccountIndex, useLivePosition, valued } from "@/features/data/hooks";
import { RuleChip, notchesFor } from "@/features/home/position-row";
import { useWayIn } from "@/features/try/way-in";
import { ago, price as fmtPrice } from "@/lib/format";
import { glyphOf, stateOf } from "@/lib/rules";
import { ChainRow } from "@/features/home/chain-row";
import { chainById, DOCS_URL, IS_TESTNET, LIVE_LOOP, MODE_NAME, testnet } from "@/modes/testnet";
import { LiveLoop } from "./live-loop";
import { WatchedPools } from "./watched-pools";

/** No wallet yet: what it is in one look, the ways in, and the product doing its job (the live loop you can press).
 *  A connected wallet arriving at / goes to its portfolio; the logo links `/?intro=true`, which always shows this page. */
/** The headline before its accent: each word rises in on its own (globals.css `.hero-word`). */
const HERO_WORDS = ["Your", "Uniswap", "rules,", "run", "on-chain", "in"];

export function WaysIn() {
  const { address } = useAccount();
  const router = useRouter();
  const wayIn = useWayIn();
  // Mainnet's demo wallet with nothing on it yet: its button would open an empty page, so Testnet's way in takes its place
  const demo = useAccountIndex(testnet.demoWallet);
  // (shown only once the index says it holds something: an index that's down never brings the empty page back)
  const demoEmpty = !IS_TESTNET && !(demo.data && (demo.data.positions.length || demo.data.rules.length));
  // read in the effect, not through useSearchParams, so the landing stays statically rendered
  useEffect(() => {
    if (address && new URLSearchParams(window.location.search).get("intro") !== "true") router.replace(`/portfolio/${address}`);
  }, [address, router]);

  return (
    <section aria-labelledby="hero" className="grid grid-cols-[minmax(0,1fr)] gap-10 pt-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-center lg:gap-16 lg:pt-12">
      <div>
        <p className="label-micro flex flex-wrap items-center gap-x-2 gap-y-1">
          <a href="https://docs.uniswap.org/contracts/v4/overview" target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 hover:text-foreground">
            <Image src="/logos/uniswap.svg" alt="" width={12} height={12} className="size-3" /> Uniswap v4
          </a>
          <span aria-hidden>·</span>
          <a href="https://reactive.network" target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 hover:text-foreground">
            <Image src="/logos/reactive-mark.svg" alt="" width={12} height={12} className="size-3" /> Reactive Network
          </a>
        </p>
        <h1 id="hero" className="display mt-6 text-[34px] md:text-[52px]">
          {HERO_WORDS.map((w, i) => (
            <Fragment key={w}>
              <span className="hero-word" style={{ animationDelay: `${i * 70}ms` }}>
                {w}
              </span>{" "}
            </Fragment>
          ))}
          <span className="hero-word hero-accent" style={{ animationDelay: `${HERO_WORDS.length * 70}ms` }}>
            about a second.
          </span>
        </h1>
        <p className="mt-6 max-w-[46ch] text-lg text-ink-2">Re-range, exit, move or hedge when the price says. No bot, and it never leaves your wallet.</p>
        <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          {IS_TESTNET ? (
            <Button variant="signal" size="xl" onClick={() => wayIn.open()} data-tour="start">
              <FlaskConicalIcon data-icon="inline-start" /> Try it on Testnet
            </Button>
          ) : (
            <Button variant="signal" size="xl" onClick={wayIn.connectOwn} data-tour="start">
              <WalletIcon data-icon="inline-start" /> Connect your wallet
            </Button>
          )}
          {demoEmpty ? (
            <Button variant="outline" size="xl" asChild>
              <ModeLink to="testnet" href="/">
                <FlaskConicalIcon data-icon="inline-start" /> Try it on Testnet
              </ModeLink>
            </Button>
          ) : (
            <Button variant="outline" size="xl" asChild>
              <Link href={`/portfolio/${testnet.demoWallet}`}>
                Watch the demo wallet <ArrowRightIcon data-icon="inline-end" />
              </Link>
            </Button>
          )}
        </div>
        <p className="mt-4 text-sm text-ink-3">
          {IS_TESTNET ? "No wallet needed" : "Unaudited beta · use small amounts"}
          {IS_TESTNET || !demoEmpty ? " · " : ""}
          {IS_TESTNET ? (
            <button type="button" onClick={wayIn.connectOwn} className="text-ink-2 underline-offset-4 hover:text-signal-ink hover:underline">
              Connect your own
            </button>
          ) : (
            !demoEmpty && (
              <ModeLink to="testnet" href="/" className="text-ink-2 underline-offset-4 hover:text-signal-ink hover:underline">
                Try it on Testnet
              </ModeLink>
            )
          )}
        </p>
        <ChainRow className="mt-8" />
      </div>
      <div data-tour="loop">{IS_TESTNET ? <LiveLoop /> : <DemoPosition />}</div>
    </section>
  );
}

/** Mainnet's hero card (no live loop there): the demo wallet's watched position and its latest loops, each with its proof. */
function DemoPosition() {
  const demo = useAccountIndex(testnet.demoWallet);
  // the index down with nothing cached: say so, never skeletons forever
  const demoDown = !demo.data && (demo.isError || demo.failureCount > 1);
  // the demo position to show: one with a rule on watch on the current contract, on Base first (its blocks stamp
  // milliseconds, so its loops read exactly), a Follow the price before an exit
  const watched = useMemo(
    () =>
      (demo.data?.rules ?? [])
        .filter(
          (r) =>
            stateOf(r) === "watching" &&
            r.tokenId &&
            r.tokenId !== "0" &&
            r.executor.toLowerCase() === chainById(r.chainId)?.executor.toLowerCase() &&
            // the live loop's position has its own card below (and sits just beside the price by design)
            r.actionPool?.toLowerCase() !== LIVE_LOOP?.poolId.toLowerCase(),
        )
        .sort((a, b) => Number(b.chainId === testnet.chains.base.id) - Number(a.chainId === testnet.chains.base.id) || a.trigger - b.trigger)[0],
    [demo.data],
  );
  const live = useLivePosition(watched?.chainId ?? testnet.chains.base.id, watched?.tokenId ?? "0", false);
  const v = live.data && watched ? valued(live.data) : null;
  const rules = (demo.data?.rules ?? []).filter((r) => r.tokenId === watched?.tokenId && r.chainId === watched?.chainId && stateOf(r) === "watching");
  const byKey = new Map((demo.data?.rules ?? []).map((r) => [r.id, r]));
  // the latest loop of each kind (a re-range, an exit, an order, a price trigger…), newest first: what rules do, not
  // three of the same
  const done = (demo.data?.actions ?? []).filter((a) => a.kind === "reactive" && a.status === 0 && a.proof?.latencyMs);
  const loops = done
    .filter((a, i) => {
      const kind = (x: typeof a) => {
        const r = x.ruleKey ? byKey.get(x.ruleKey) : undefined;
        return r ? glyphOf(r) : "other";
      };
      return done.findIndex((b) => kind(b) === kind(a)) === i;
    })
    .slice(0, 3);
  // Mainnet before its first demo position: the pools rules can watch, and no empty loop list under them
  const empty = !IS_TESTNET && !!demo.data && !watched && !demoDown;
  // Mainnet's card is about the pools (its demo wallet holds nothing yet), whether or not the index answers
  const poolsCard = !IS_TESTNET && !watched && (empty || demoDown);

  return (
      <section aria-label={`Live on ${MODE_NAME}`} className="flex flex-col gap-3">
        <div className="rounded-lg border bg-card p-5">
          <div className="flex items-center justify-between">
            <span className="label-micro flex items-center gap-2">
              {/* Mainnet's hero already says it's live: this card only names what it lists */}
              {poolsCard ? "Pools your rules can watch" : <><LiveDot tone={demoDown ? "wait" : "signal"} /> {demoDown ? MODE_NAME : `Live on ${MODE_NAME}`} · demo wallet</>}
            </span>
            {watched && (
              <Link href={`/positions/v4/${chainById(watched.chainId)?.key}/${watched.tokenId}`} className="inline-flex items-center gap-1 text-xs text-signal-ink hover:underline">
                #{watched.tokenId} <ChevronRightIcon className="size-3.5" />
              </Link>
            )}
          </div>
          {v?.frame && v.low != null && v.high != null ? (
            <>
              <div className="mt-4 flex items-center gap-3">
                <TokenPair base={v.frame.base} quote={v.frame.quote} chain={v.live.chain} size={30} />
                <div>
                  <div className="font-medium">
                    {v.frame.base.symbol}/{v.frame.quote.symbol}
                  </div>
                  <div className="text-xs text-ink-3 num">
                    {v.frame.base.symbol} {fmtPrice(v.price ?? 0)} {v.frame.quote.symbol} · {v.inRange ? <span className="text-up">in range</span> : <span className="text-wait">out of range</span>}
                  </div>
                </div>
              </div>
              <div className="mt-5 mb-4">
                <WatchLine low={v.low} high={v.high} price={v.price} notches={notchesFor(rules, v)} inRange={v.inRange} size="full" />
              </div>
              <ul className="mt-6 flex flex-wrap gap-2">
                {rules.map((r) => (
                  <li key={r.id}>
                    <RuleChip r={r} v={v} className="px-2 py-1 text-xs" />
                  </li>
                ))}
              </ul>
            </>
          ) : poolsCard ? (
            <>
              {demoDown && (
                <p className="mt-3 text-xs text-ink-3">
                  Our index isn&apos;t answering, so TVL waits; prices read from the chain.{" "}
                  <Link href="/status" className="text-signal-ink hover:underline">
                    See status
                  </Link>
                </p>
              )}
              <WatchedPools />
            </>
          ) : demoDown || live.isError ? (
            <p className="mt-4 rounded-md bg-muted px-4 py-6 text-sm text-ink-2">
              The live demo can&apos;t be read right now (our index or the chain didn&apos;t answer).{" "}
              <Link href="/status" className="text-signal-ink hover:underline">
                See status
              </Link>
              {/* the proofs on record are Testnet's loops */}
              {IS_TESTNET && (
                <>
                  {" "}
                  or{" "}
                  <a href={`${DOCS_URL}/docs/build/proof`} className="text-signal-ink hover:underline">
                    the recorded proofs
                  </a>
                </>
              )}
              .
            </p>
          ) : demo.data && !watched ? (
            <p className="mt-4 rounded-md bg-muted px-4 py-6 text-sm text-ink-2">
              No demo position is on watch this minute.{" "}
              <Link href={`/portfolio/${testnet.demoWallet}`} className="text-signal-ink hover:underline">
                See the demo wallet
              </Link>{" "}
              {IS_TESTNET ? "or press Try it now to watch your own." : "or connect your wallet to add rules to yours."}
            </p>
          ) : (
            <Skeleton className="mt-4 h-40 w-full" />
          )}
        </div>
        {/* nothing to list (Mainnet before its first loop), or the index down (the card above already says so): no box */}
        {!((empty || demoDown) && !loops.length) && (
          <>
            <p className="label-micro mt-2 px-1">Latest loops on the demo wallet</p>
            <ul className="divide-y rounded-lg border bg-card">
              {loops.length
                ? loops.map((a) => {
                    const p = a.proof!;
                    const rule = a.ruleKey ? byKey.get(a.ruleKey) : undefined;
                    return (
                      <li key={a.id}>
                        <Link href={`/portfolio/${testnet.demoWallet}?action=${a.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-muted/40">
                          <RuleGlyph kind={rule ? glyphOf(rule) : "keep"} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{actionTitle(a, rule)}</span>
                            <span className="text-xs text-ink-3 num">
                              {[chainById(a.chainId)?.name, swapLine(a, rule) ?? backLine(a, rule), a.callbackTimeMs ? ago(Number(a.callbackTimeMs)) : null].filter(Boolean).join(" · ")}
                            </span>
                          </span>
                          <Stopwatch ms={Number(p.latencyMs)} precision={p.precision} legs={[true, true, true]} className="items-end" />
                        </Link>
                      </li>
                    );
                  })
                : demoDown || demo.data
                  ? [
                      <li key="none" className="px-5 py-4 text-sm text-ink-2">
                        {demoDown ? "The latest loops can't be read right now." : "No loops yet on the demo wallet."}{" "}
                        <a href={`${DOCS_URL}/docs/build/proof`} className="text-signal-ink hover:underline">
                          Every recorded loop, with its three hashes
                        </a>
                      </li>,
                    ]
                  : [0, 1, 2].map((i) => (
                      <li key={i} className="px-5 py-3">
                        <Skeleton className="h-8 w-full" />
                      </li>
                    ))}
            </ul>
          </>
        )}
      </section>
  );
}
