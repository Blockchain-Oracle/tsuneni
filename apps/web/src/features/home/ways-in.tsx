"use client";

import { ArrowRightIcon, ChevronRightIcon, FlaskConicalIcon, WalletIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo } from "react";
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
import { chainById, DOCS_URL, IS_TESTNET, LIVE_LOOP, MODE_NAME, OTHER_MODE_URL, testnet } from "@/modes/testnet";

/** No wallet yet: the demo wallet's rules running live, and the ways in. A connected wallet goes to its portfolio. */
export function WaysIn() {
  const { address } = useAccount();
  const router = useRouter();
  const wayIn = useWayIn();
  useEffect(() => {
    if (address) router.replace(`/account/${address}`);
  }, [address, router]);

  const demo = useAccountIndex(testnet.demoWallet);
  // the index down with nothing cached: say so, never skeletons forever
  const demoDown = !demo.data && (demo.isError || demo.failureCount > 1);
  // the demo position to show: one with a rule on watch on the current contract, on Base first (its blocks stamp
  // milliseconds, so its loops read exactly), a Keep in range before an exit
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

  return (
    <div className="grid gap-10 py-4 md:py-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start">
      <div className="lg:pt-6">
        <p className="label-micro flex items-center gap-2">
          <LiveDot /> Runs on Reactive ·{" "}
          <span className="inline-flex items-center gap-1">
            <Image src="/logos/uniswap.svg" alt="" width={12} height={12} /> Uniswap v4
          </span>
        </p>
        <h1 className="mt-4 text-4xl font-semibold tracking-tight md:text-5xl">Your own rules for your Uniswap positions, run <span className="whitespace-nowrap">on-chain</span> in about a second.</h1>
        <p className="mt-4 max-w-[48ch] text-lg text-ink-2">Re-range, exit or trade at a price, even on another chain&apos;s price. Reactive acts on the swap itself: no bot, no backend, and the position stays in your wallet.</p>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          {IS_TESTNET ? (
            <Button size="lg" onClick={() => wayIn.open()}>
              <FlaskConicalIcon data-icon="inline-start" /> Try it now
            </Button>
          ) : (
            <Button size="lg" onClick={wayIn.connectOwn}>
              <WalletIcon data-icon="inline-start" /> Connect your wallet
            </Button>
          )}
          <Button size="lg" variant="outline" asChild>
            <Link href={`/account/${testnet.demoWallet}`}>
              Watch it live <ArrowRightIcon data-icon="inline-end" />
            </Link>
          </Button>
        </div>
        <p className="mt-3 text-sm text-ink-3">
          {IS_TESTNET ? (
            <>
              No wallet needed: Try makes a test wallet in this browser and funds it.{" "}
              <button type="button" onClick={wayIn.connectOwn} className="text-signal underline-offset-2 hover:underline">
                Connect your own
              </button>
            </>
          ) : (
            <>
              Mainnet beta: your own wallet and real funds, on unaudited contracts, so use small amounts.
              {OTHER_MODE_URL && (
                <>
                  {" "}
                  <a href={OTHER_MODE_URL} className="text-signal underline-offset-2 hover:underline">
                    Try it on Testnet first
                  </a>
                </>
              )}
            </>
          )}
          {" · "}
          <Link href="/demo" className="text-signal underline-offset-2 hover:underline">
            Watch the demo
          </Link>
          {" · "}
          <a href={DOCS_URL} className="text-signal underline-offset-2 hover:underline">
            Read the docs
          </a>
        </p>
      </div>

      {/* the product, live: the demo wallet's watched position and its latest loops, each with its proof */}
      <section aria-label={`Live on ${MODE_NAME}`} className="flex flex-col gap-3">
        <div className="rounded-xl border bg-card p-5">
          <div className="flex items-center justify-between">
            <span className="label-micro flex items-center gap-2">
              <LiveDot /> Live on {MODE_NAME} · demo wallet
            </span>
            {watched && (
              <Link href={`/position/${chainById(watched.chainId)?.key}/${watched.tokenId}`} className="inline-flex items-center gap-1 text-xs text-signal hover:underline">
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
                    {v.frame.base.symbol} {fmtPrice(v.price ?? 0)} {v.frame.quote.symbol} · {v.inRange ? <span className="text-up">in range</span> : <span className="text-down">out of range</span>}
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
          ) : demoDown || live.isError ? (
            <p className="mt-4 rounded-md bg-muted px-4 py-6 text-sm text-ink-2">
              The live demo can&apos;t be read right now (our index or the chain didn&apos;t answer).{" "}
              <Link href="/status" className="text-signal hover:underline">
                See status
              </Link>{" "}
              or{" "}
              <a href={`${DOCS_URL}/docs/build/proof`} className="text-signal hover:underline">
                the recorded proofs
              </a>
              .
            </p>
          ) : demo.data && !watched ? (
            <p className="mt-4 rounded-md bg-muted px-4 py-6 text-sm text-ink-2">
              No demo position is on watch this minute.{" "}
              <Link href={`/account/${testnet.demoWallet}`} className="text-signal hover:underline">
                See the demo wallet
              </Link>{" "}
              {IS_TESTNET ? "or press Try it now to watch your own." : "or connect your wallet to add rules to yours."}
            </p>
          ) : (
            <Skeleton className="mt-4 h-40 w-full" />
          )}
        </div>
        <p className="label-micro mt-2 px-1">Latest loops on the demo wallet</p>
        <ul className="divide-y rounded-xl border bg-card">
          {loops.length
            ? loops.map((a) => {
                const p = a.proof!;
                const rule = a.ruleKey ? byKey.get(a.ruleKey) : undefined;
                return (
                  <li key={a.id}>
                    <Link href={`/account/${testnet.demoWallet}?action=${a.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-muted/40">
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
                    <a href={`${DOCS_URL}/docs/build/proof`} className="text-signal hover:underline">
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
      </section>
    </div>
  );
}
