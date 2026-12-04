"use client";
// Client text: it reads the mode on screen, which the browser can switch in place.
import { IS_TESTNET } from "@/modes/testnet";


/** What Tsuneni keeps, said as the code does it (app/api/try/fund, server/try/funding.ts, the indexer). */
export function PrivacyText() {
  return (
    <article className="mx-auto flex max-w-[680px] flex-col gap-4 text-sm leading-relaxed text-ink-2 [&_h2]:mt-2 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-foreground">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Privacy</h1>
        <p className="mt-1 text-xs text-ink-3">Updated 4 December 2026</p>
      </div>
      <p>Tsuneni has no accounts, no sign-up and no analytics. What it keeps:</p>
      <h2>On-chain, public by nature</h2>
      <p>Your rules, actions and positions are transactions on {IS_TESTNET ? "public test networks" : "public chains (Base, Unichain and Reactive Network)"}. Our indexer reads them from the chains (as anyone can) to show your portfolio, the proof of each action and the latency figures.</p>
      <h2>In your browser</h2>
      <p>{IS_TESTNET ? "A test wallet's key, your theme" : "Your theme"}, and when you last looked at what your rules did. Nothing of it leaves your browser.</p>
      {IS_TESTNET && (
        <>
          <h2>When you try it</h2>
          <p>
            Funding a test wallet records its address and a one-way hash of your IP address, for the day&apos;s limits (three top-ups a day per wallet, 25 new wallets a day per address). The hash can&apos;t be turned back into your IP. If a bot check is on, Cloudflare Turnstile sees your
            request under its own policy.
          </p>
        </>
      )}
      <h2>Telegram alerts</h2>
      <p>
        If you link a wallet to {IS_TESTNET ? "@TsuneniBot (Settings → Telegram)" : "Tsuneni's alerts bot (Settings → Telegram, once Mainnet's bot is connected)"}, it keeps your Telegram chat id and the addresses you follow, to send you what your rules did. A link code records the address it was made for and a one-way hash of your IP address (ten links an hour per address, each one-time), and expires after ten minutes. Send the bot <code>/forget</code> to delete everything it keeps about you. Telegram sees the messages under its own policy.
      </p>
      <h2>In your AI app</h2>
      <p>
        The connector (<code>/mcp</code>) has no accounts and stores nothing about the questions it answers: each call reads public chain and index data and returns. The AI app you use (Claude, ChatGPT, others) sends those calls from its own servers and keeps your conversation under its own policy. {IS_TESTNET && "The card's Run it now presses the live loop from your browser, counted like a press on the landing page."}
      </p>
      <h2>Third parties</h2>
      <p>Your wallet talks to public RPC endpoints (PublicNode and the chains&apos; own) and, through the app, to block explorers&apos; public APIs. They see those requests under their own policies.</p>
    </article>
  );
}
