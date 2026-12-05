import Link from "next/link"
import { Seal } from "@/components/brand"
import { Diagram } from "@/components/diagram"
import { Stats } from "@/components/flow"
import { LogoCloud } from "@/components/logo-cloud"
import { Shot } from "@/components/phone"
import { Proof } from "@/components/proof"
import { BRANDS } from "@/lib/brands"
import { DOCS, SITE } from "@/lib/site"

/** Every feature, with a real capture from the live Testnet app, and where it's documented. */
const FEATURES = [
  { title: "Try it, nothing installed", text: "A test wallet in your browser, funded on both chains in seconds.", shot: "try", href: "/docs/guide/try" },
  { title: "Rules on a position", text: "Follow the price, close at a price or trailing, collect or compound fees.", shot: "add-rule-types", href: "/docs/guide/rules" },
  { title: "Then, trade it back", text: "Chain a next step onto a close: take profit, then buy back lower.", shot: "add-rule-then", href: "/docs/guide/rules" },
  { title: "Price triggers", text: "A close that watches another pool, even on the other chain.", shot: "add-rule-price-trigger", href: "/docs/guide/price-triggers" },
  { title: "Orders", text: "Sell or buy a token at a price; it stays in your wallet until it fills.", shot: "new-order", href: "/docs/guide/orders" },
  { title: "Move", text: "To another pool here, or across chains through Across.", shot: "move-rule", href: "/docs/guide/move" },
  { title: "Manage", text: "Add, remove part, collect, re-centre or close; edit, renew or retry any rule.", shot: "rule-menu", href: "/docs/guide/manage" },
  { title: "Tokens", text: "Each token's balance, price, orders and allowances, with Wrap and Unwrap.", shot: "token", href: "/docs/guide/tokens" },
  { title: "Move the price", text: "On Testnet, push a pool past your rule and watch it fire.", shot: "move-the-price", href: "/docs/guide" },
  { title: "Portfolio", text: "Every position with its PnL and rules, and where your money is.", shot: "portfolio", href: "/docs/guide/portfolio" },
  { title: "The proof", text: "Every action's swap, reaction and callback, each on its explorer.", shot: "proof", href: "/docs/guide/proof" },
  { title: "Status", text: "The Watcher's fuel, the speed against a bot, the latest reactions, every contract.", shot: "status-recent", href: "/docs/guide/status" },
  { title: "Settings", text: "Permissions, allowances, gas budgets, Keep it, and leaving cleanly in one flow.", shot: "settings", href: "/docs/guide/settings" },
] as const

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col gap-24 px-5 pt-16 pb-24 md:pt-24">
      {/* the hero: the agreed lines and the real product */}
      <section className="flex flex-col items-center gap-6 text-center">
        <span className="flex items-center gap-2 text-[13px] text-fd-muted-foreground">
          <Seal size={20} /> {SITE.name} · 常に · {SITE.motto}
        </span>
        <h1 className="max-w-[20ch] font-mono text-[clamp(2.2rem,4.8vw,3.8rem)] leading-[1.05] font-medium tracking-[-0.04em]">{SITE.tagline}</h1>
        <p className="max-w-[58ch] text-[17px] leading-relaxed text-fd-muted-foreground">{SITE.description}</p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <a href={SITE.app} className="inline-flex h-11 items-center rounded-md bg-fd-primary px-5 text-[15px] font-semibold text-fd-primary-foreground hover:opacity-90">
            Try it now
          </a>
          <a href={SITE.demo} className="inline-flex h-11 items-center rounded-md border border-fd-border px-5 text-[15px] font-medium hover:bg-fd-muted">
            Watch the demo
          </a>
          <Link href={DOCS.start} className="inline-flex h-11 items-center rounded-md border border-fd-border px-5 text-[15px] font-medium hover:bg-fd-muted">
            Read the guide
          </Link>
          <Link href="/docs/build/proof" className="inline-flex h-11 items-center rounded-md px-3 text-[15px] font-medium text-signal hover:underline">
            Every proof →
          </Link>
        </div>
        <div className="w-full max-w-[1100px] text-left">
          <Shot src="/shots/wide/position.webp" alt="A WETH/USDC position on Base Sepolia with Keep in range and two Exits watching; each rule's level on the chart" caption="A real position on Base Sepolia, its rules on watch." />
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <p className="text-center text-[13px] text-fd-muted-foreground">What it runs on</p>
        <LogoCloud brands={BRANDS} seconds={45} />
      </section>

      {/* the judged story: one rule firing, with its proof */}
      <section className="grid items-center gap-10 lg:grid-cols-[1fr_1.1fr]">
        <div className="flex flex-col gap-4">
          <p className="text-[13px] font-medium text-signal">Every second counts</p>
          <h2 className="text-[2rem] leading-tight font-semibold tracking-[-0.025em]">A swap crosses your line. About a second later, your rule has acted.</h2>
          <p className="text-fd-muted-foreground">
            The Watcher, a Reactive contract, sees every swap on the pools your rules watch and decides in <code className="font-mono text-[0.9em]">react()</code>. When a trigger holds, Reactive calls back the Executor, which re-checks everything on-chain and acts on the position in your wallet. No bot polls, no server decides, no one holds your position.
          </p>
          <Link href={DOCS.how} className="text-[15px] font-medium text-signal hover:underline">
            How the loop works →
          </Link>
        </div>
        <Proof
          title="Follow the price · Base Sepolia"
          result="#34597 → #34598, centred on 2,233.9 USDC; its rules carried"
          latency="800 ms"
          origin={{ chain: "base", hash: "0xf380b3682fc0e5923b1e664c5c087cd765f64550afcac438b3406e49e4b3ce5a" }}
          reactive="0x7f16151b067f35e621f3b8a8aeb32154ca7a8682015e478bfb28df7e7a219dff"
          callback={{ chain: "base", hash: "0xe31f799c5d58a01588f3dac290750bbbf399fbd176e35e798345e5b02ccf6dac" }}
        />
      </section>

      <Stats
        items={[
          { value: "1.2 s", label: "median, swap to action on Base Sepolia (79 loops)" },
          { value: "0", label: "servers between your rule and your position" },
          { value: "2", label: "chains, one Watcher; triggers across them" },
          { value: "44", label: "contract tests on a Base Sepolia fork, 19 through Reactive's metered harness" },
        ]}
      />

      {/* every feature, each with its real screen */}
      <section className="flex flex-col gap-8">
        <div className="flex flex-col gap-2">
          <h2 className="text-[2rem] font-semibold tracking-[-0.025em]">Everything it does</h2>
          <p className="text-fd-muted-foreground">Each screen below is the live Testnet app.</p>
        </div>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <Link key={f.title} href={f.href} className="group flex flex-col overflow-hidden rounded-xl border border-fd-border bg-fd-card transition-colors hover:border-signal">
              {/* biome-ignore lint/performance/noImgElement: a static export */}
              <img src={`/shots/wide/${f.shot}.webp`} alt="" loading="lazy" className="aspect-[16/9] w-full border-b border-fd-border object-cover object-center" />
              <div className="flex flex-col gap-1 p-4">
                <span className="font-semibold">{f.title}</span>
                <span className="text-[14px] text-fd-muted-foreground">{f.text}</span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* the sponsor's part, plainly */}
      <section className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <p className="text-[13px] font-medium text-signal">Built on Reactive Network</p>
          <h2 className="text-[2rem] font-semibold tracking-[-0.025em]">One reactive contract is the whole decision layer.</h2>
          <p className="max-w-[70ch] text-fd-muted-foreground">
            It mirrors every rule from the Executors on Base Sepolia and Unichain Sepolia, subscribes to each watched pool's swaps, keeps one request in flight per rule, backs off on failure, and calls back whichever chain holds the position. A rule on Base can watch a pool on Unichain.
          </p>
          <Link href={DOCS.reactive} className="text-[15px] font-medium text-signal hover:underline">
            Reactive in Tsuneni →
          </Link>
        </div>
        <Diagram name="system" alt="System: you, the Executor on each chain, the Uniswap v4 pools, the Watcher on Reactive Lasna, Across, and the read-only indexer and app" caption="The system. The indexer and the app only read; if both were down, rules would still fire." />
      </section>

      <section className="flex flex-col items-center gap-4 rounded-2xl border border-fd-border bg-fd-card px-6 py-12 text-center">
        <Seal size={40} />
        <h2 className="text-[1.8rem] font-semibold tracking-[-0.025em]">{SITE.motto}</h2>
        <p className="max-w-[52ch] text-fd-muted-foreground">Try it on Testnet with nothing installed: open a position with rules, move the price, and see the proof.</p>
        <div className="flex flex-wrap justify-center gap-3">
          <a href={SITE.app} className="inline-flex h-11 items-center rounded-md bg-fd-primary px-5 text-[15px] font-semibold text-fd-primary-foreground hover:opacity-90">
            Open Tsuneni
          </a>
          <a href="/llms-full.txt" className="inline-flex h-11 items-center rounded-md border border-fd-border px-5 text-[15px] font-medium hover:bg-fd-muted">
            llms-full.txt
          </a>
        </div>
      </section>
    </main>
  )
}
