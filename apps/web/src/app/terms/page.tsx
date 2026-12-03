import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Terms" };

/** Plain terms for a Testnet hackathon build: what it is, what it isn't, and who holds what. */
export default function Page() {
  return (
    <article className="mx-auto flex max-w-[680px] flex-col gap-4 text-sm leading-relaxed text-ink-2 [&_h2]:mt-2 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-foreground">
      <h1 className="text-2xl font-semibold tracking-tight text-foreground">Terms</h1>
      <p>Tsuneni is an entry in the Reactive Omni Buildathon. It runs on test networks (Reactive Lasna, Base Sepolia, Unichain Sepolia) with test tokens that have no value. It is unaudited software, offered as is, without warranty.</p>
      <h2>What Tsuneni does and doesn&apos;t do</h2>
      <p>
        You save rules on Tsuneni&apos;s Executor contract; a Reactive contract watches the pools and calls the Executor back when a rule&apos;s trigger holds. Your positions stay in your wallet: the Executor acts on them only through the permission you grant (revoke it any time in{" "}
        <Link href="/settings" className="text-signal hover:underline">
          Settings
        </Link>
        ). It holds only the gas budget you deposit for your rules, which you can withdraw at any time, and any payout your wallet couldn&apos;t receive, which you can claim.
      </p>
      <h2>No advice</h2>
      <p>Nothing here is financial advice. Rules act on prices automatically, within the limits you set (slippage, drift, daily caps); markets move, test pools are thin, and an action can cost more than it saves.</p>
      <h2>Test wallets</h2>
      <p>A test wallet&apos;s key is made in your browser and kept there, unencrypted, for test funds only. Never send it real funds. If your browser&apos;s data is cleared, that wallet can&apos;t be reached again unless you exported its key.</p>
      <h2>Mainnet</h2>
      <p>Mainnet contracts are not deployed. If they are, they will carry their own notice.</p>
    </article>
  );
}
