"use client";
// Client text: it reads the mode on screen, which the browser can switch in place.
import { ModeLink } from "@/modes/mode-link";
import Link from "next/link";
import { DOCS_URL, IS_TESTNET, OTHER_MODE_URL } from "@/modes/testnet";

const link = "text-signal-ink hover:underline";

/** Plain terms for a hackathon build, per mode: what it is, what it isn't, and who holds what. */
export function TermsText() {
  return (
    <article className="mx-auto flex max-w-[680px] flex-col gap-4 text-sm leading-relaxed text-ink-2 [&_h2]:mt-2 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-foreground">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Terms</h1>
        <p className="mt-1 text-xs text-ink-3">Updated 4 December 2026</p>
      </div>
      <p>
        Tsuneni is an entry in the Reactive Omni Buildathon.{" "}
        {IS_TESTNET
          ? "This app runs on test networks (Reactive Lasna, Base Sepolia, Unichain Sepolia) with test tokens that have no value."
          : "This app is its Mainnet beta: it runs on Base, Unichain and Reactive Network with real funds."}{" "}
        It is unaudited software, offered as is, without warranty.
      </p>
      <h2>What Tsuneni does and doesn&apos;t do</h2>
      <p>
        You save rules on Tsuneni&apos;s Executor contract; a Reactive contract watches the pools and calls the Executor back when a rule&apos;s trigger holds. Your positions stay in your wallet: the Executor acts on them only through the permission you grant (revoke it any time in{" "}
        <Link href="/settings" className={link}>
          Settings
        </Link>
        ). It holds only the gas budget you deposit for your rules, which you can withdraw at any time, and any payout your wallet couldn&apos;t receive, which you can claim.
      </p>
      <h2>No advice</h2>
      <p>
        Nothing here is financial advice. Rules act on prices automatically, within the limits you set (slippage, drift, daily caps); markets move, {IS_TESTNET ? "test pools are thin" : "a pool can be thin"}, and an action can cost more than
        it saves.
      </p>
      {IS_TESTNET ? (
        <>
          <h2>Test wallets</h2>
          <p>A test wallet&apos;s key is made in your browser and kept there, unencrypted, for test funds only. Never send it real funds. If your browser&apos;s data is cleared, that wallet can&apos;t be reached again unless you exported its key.</p>
          <h2>Mainnet</h2>
          <p>
            The same contracts run on Base, Unichain and Reactive Network as a beta
            {IS_TESTNET ? (
              <>
                {" "}
                (
                <ModeLink to="mainnet" href="/" className={link}>
                  Mainnet mode
                </ModeLink>
                )
              </>
            ) : null}
            , with real funds and under these same terms. Every address is in the{" "}
            <a href={`${DOCS_URL}/docs/build/mainnet`} className={link}>
              docs
            </a>
            .
          </p>
        </>
      ) : (
        <>
          <h2>Real funds</h2>
          <p>
            Rules here act on real positions, and each action is paid from the gas budget you deposit. The contracts are verified on Sourcify but not audited: use amounts you can afford to lose. Every address and the transactions that set
            them up are in the{" "}
            <a href={`${DOCS_URL}/docs/build/mainnet`} className={link}>
              docs
            </a>
            .
          </p>
        </>
      )}
    </article>
  );
}
