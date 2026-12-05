"use client";
// A copy's proof: what the followed wallet did (its own transaction is the first leg), the Copier's reaction on
// Reactive, and the copy landing in the follower's wallet, each with its hash, and the clock from the first to the last.

import { RuleGlyph } from "@/components/marks/rule-glyph";
import Link from "next/link";
import { StatusChip } from "@/components/marks/status-chip";
import { Stopwatch } from "@/components/marks/stopwatch";
import { AmountText, ChainLogo } from "@/components/marks/token-pair";
import { Timeline } from "@/components/ui/cubby-ui/timeline";
import { Leg } from "@/features/proof/proof-sheet";
import { dateTime, latency, shortHash, units } from "@/lib/format";
import type { CopyData } from "@/lib/indexer";
import { chainById, poolOn, testnet } from "@/modes/testnet";
import { copyChip, copyTitle, copyWhy, leaderTrade, leaderWords, swapWords } from "./copy-words";
import { capsLine } from "./follow";
import { walletTabHref } from "@/lib/address";

/** Where a skipped copy's fix lives, by its reason. */
function fixFor(reason: number | null, owner: string | null) {
  const following = owner ? walletTabHref(owner, "copying") : null;
  if (!following) return null;
  if (reason === 5) return { href: following, text: "Top up your copy budget" };
  if (reason === 38 || reason === 41 || reason === 42) return { href: following, text: "Raise its limits (Edit on Copying)" };
  if (reason === 37) return { href: following, text: "Add that pool to the follow" };
  return null;
}

export function CopyBody({ data }: { data: CopyData }) {
  const { copy: c, follow: f, armed } = data;
  const chain = chainById(c.chainId)!;
  const from = c.originChainId ? chainById(c.originChainId) : undefined;
  const pool = f?.pool ? poolOn(chain, f.pool) : undefined;
  const chip = copyChip(c);
  const why = copyWhy(c);
  const fix = c.state !== "done" ? fixFor(c.reason, c.owner) : null;
  const moved = swapWords(c);
  const lt = leaderTrade(c);
  const mark = c.state === "skipped" ? "skipped" : c.state === "failed" ? "failed" : undefined;
  const step = c.callbackTx ? 4 : c.reactiveTx ? 3 : 2;
  const caps = f ? capsLine(chain, pool, f.cap0, f.cap1, (raw, d) => units(raw, d, 4)) : null;
  return (
    <div className="flex flex-col gap-6 px-5 pb-8">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <RuleGlyph kind={c.action === 8 ? "copy-lp" : "copy-swap"} />
          <span className="text-lg font-semibold">{copyTitle(c)}</span>
          {c.state === "done" && <StatusChip tone="up">Done</StatusChip>}
          {chip && <StatusChip tone={chip.tone}>{chip.label}</StatusChip>}
          {c.queued && <StatusChip tone="muted">Queued behind other copiers</StatusChip>}
        </div>
        <Stopwatch
          ms={c.latencyMs ? Number(c.latencyMs) : null}
          precision={c.precision}
          legs={[!!c.originTx, !!c.reactiveTx, !!c.callbackTx]}
          names={["their tx", "reactive", "your copy"]}
          size="lg"
        />
        <p className="text-sm text-ink-2">
          <Link href={`/portfolio/${c.leader}`} className="font-mono text-signal-ink hover:underline">
            {c.leader ? shortHash(c.leader) : "The wallet"}
          </Link>{" "}
          <AmountText text={leaderWords(c)} size={13} />
          {from && from.id !== chain.id ? ` on ${from.name}` : ""}
          {c.state === "done" ? (
            c.action === 8 ? (
              c.tokenId && c.tokenId !== "0" ? (
                <>
                  {" "}
                  · your copy{c.closing ? " closed: " : ": "}
                  <Link href={`/positions/v4/${chain.key}/${c.tokenId}`} className="font-mono text-signal-ink hover:underline">
                    #{c.tokenId}
                  </Link>
                </>
              ) : null
            ) : moved ? (
              <>
                {" "}
                · you: <AmountText text={moved} size={13} />
              </>
            ) : null
          ) : null}
        </p>
        {why && (
          <p className="text-sm text-wait">
            Didn&apos;t copy: {why}
            {fix && (
              <>
                {" · "}
                <Link href={fix.href} className="text-signal-ink hover:underline">
                  {fix.text}
                </Link>
              </>
            )}
          </p>
        )}
      </div>

      <Timeline value={step}>
        <Leg step={1} title={c.action === 8 ? (c.closing ? "They closed a position" : "They opened a position") : lt ? `They ${lt.verb} ${lt.token.symbol}` : "They traded"} chainId={c.originChainId} hash={c.originTx} at={c.originTimeMs ? dateTime(Number(c.originTimeMs)) : null} />
        <Leg step={2} title="Copier reacted" chainId={testnet.reactive.id} hash={c.reactiveTx} />
        <Leg
          step={3}
          title={c.state === "done" ? "Copied into your wallet" : c.state === "sent" ? "On its way" : "Checked, not copied"}
          chainId={c.chainId}
          hash={c.callbackTx}
          mark={mark}
          at={c.callbackTimeMs && c.originTimeMs ? `+${latency(Number(c.callbackTimeMs) - Number(c.originTimeMs), c.precision)} after their transaction` : null}
        />
      </Timeline>

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-ink-3">Copying</dt>
        <dd className="flex items-center gap-1.5">
          <ChainLogo chain={chain} size={12} /> {f ? `${f.action === 8 ? "Positions" : "Swaps"} in ${pool?.label ?? "a pool"}` : "—"}
        </dd>
        {caps && (
          <>
            <dt className="text-ink-3">Cap a copy</dt>
            <dd className="num">
              <AmountText text={caps} size={13} />
            </dd>
          </>
        )}
        {armed.length > 0 && (
          <>
            <dt className="text-ink-3">Protection</dt>
            <dd>
              Armed as your rule{armed.length > 1 ? "s" : ""} {armed.map((l) => `#${l.ruleId}`).join(", ")}
            </dd>
          </>
        )}
        {c.charged && (
          <>
            <dt className="text-ink-3">Charged</dt>
            <dd className="num">
              {units(c.charged, 18, 3)} ETH from your copy budget{c.fromFloat && c.fromFloat !== "0" ? ` (${units(c.fromFloat, 18, 3)} from the house float)` : ""}
            </dd>
          </>
        )}
        {c.gasUsed && (
          <>
            <dt className="text-ink-3">Gas used</dt>
            <dd className="num">{Number(c.gasUsed).toLocaleString("en-US")}</dd>
          </>
        )}
      </dl>
    </div>
  );
}
