import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy" };

/** What Tsuneni keeps, said as the code does it (app/api/try/fund, server/try/funding.ts, the indexer). */
export default function Page() {
  return (
    <article className="mx-auto flex max-w-[680px] flex-col gap-4 text-sm leading-relaxed text-ink-2 [&_h2]:mt-2 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-foreground">
      <h1 className="text-2xl font-semibold tracking-tight text-foreground">Privacy</h1>
      <p>Tsuneni has no accounts, no sign-up and no analytics. What it keeps:</p>
      <h2>On-chain, public by nature</h2>
      <p>Your rules, actions and positions are transactions on public test networks. Our indexer reads them from the chains (as anyone can) to show your portfolio, the proof of each action and the latency figures.</p>
      <h2>In your browser</h2>
      <p>A test wallet&apos;s key, your theme, and when you last looked at what your rules did. Nothing of it leaves your browser.</p>
      <h2>When you try it</h2>
      <p>
        Funding a test wallet records its address and a one-way hash of your IP address, for the day&apos;s limits (three top-ups a day per wallet, 25 new wallets a day per address). The hash can&apos;t be turned back into your IP. If a bot check is on, Cloudflare Turnstile sees your
        request under its own policy.
      </p>
      <h2>Third parties</h2>
      <p>Your wallet talks to public RPC endpoints (PublicNode and the chains&apos; own) and, through the app, to block explorers&apos; public APIs. They see those requests under their own policies.</p>
    </article>
  );
}
