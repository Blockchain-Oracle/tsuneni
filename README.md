<p align="center">
  <a href="https://app.tsuneni.84.46.247.92.sslip.io">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.png">
      <img src=".github/assets/banner-light.png" alt="Tsuneni. Always on. Nothing to run. Your own rules for your Uniswap positions, run on-chain in about a second." width="100%">
    </picture>
  </a>
</p>

<h1 align="center">Tsuneni · 常に</h1>

<p align="center"><b>Always on. Nothing to run.</b><br>Your own rules for your Uniswap positions, run on-chain in about a second.</p>

<p align="center">
  <b><a href="https://app.tsuneni.84.46.247.92.sslip.io">Open the app</a></b> ·
  <b><a href="#demo-video">Demo</a></b> ·
  <b><a href="https://docs.tsuneni.84.46.247.92.sslip.io">Docs</a></b> ·
  <b><a href="https://app.tsuneni.84.46.247.92.sslip.io/status">Live status and latency</a></b> ·
  <b><a href="#proof-on-testnet">Every proof hash</a></b> ·
  <b><a href="#contracts">Contracts</a></b>
</p>

**For Uniswap LPs and traders: set your own rules on a position (re-range, exit at a price, move it, collect or compound), and they run on-chain in about a second, with no bot, no backend and no operator holding your position.** A Reactive contract watches every swap on the pools your rules depend on and decides inside `react()`. When a rule's trigger holds, Reactive calls back our Executor on Base Sepolia or Unichain Sepolia, which re-checks everything on-chain and acts on the position while it stays in your wallet. You can try it with nothing installed: the app makes a test wallet in your browser, funds it, opens a position with rules, and lets you move the pool's price to watch a rule fire, with the three transaction hashes to prove it.

Built for the **Reactive Omni Buildathon** · track **Every Second Counts** ([how it meets the hackathon](#how-tsuneni-meets-the-hackathon)). *Tsuneni* (常に) is Japanese for "always".

## At a glance

| | |
|---|---|
| **What it is** | A rule engine for Uniswap v4 positions and tokens: a Reactive contract (the Watcher) decides, an Executor on each chain acts, and a web app to set rules, watch them and check the proof |
| **Who it's for** | Uniswap LPs who don't want to babysit a range, and traders who want an exit or an order at a price without a bot |
| **Rules on-chain** | Follow the price (re-range) · close below, above, whichever first, or trailing · collect or compound fees · orders (stop loss, take profit, buy the dip, recurring) · keep a mix of a wallet's two tokens · price triggers on another pool, even on the other chain · chained steps · Move to another pool or chain (through Across) ([`Types.sol`](contracts/src/Types.sol#L14-L29)) |
| **In the app today** | Try with nothing installed · open a position with rules in one step · Add rule (Follow the price, Close at a price, Trailing close, Collect fees, a close that watches another pool's price on either chain, and an exit's next step that trades the payout back) · Move it (to another pool or the other chain) · Trade (an order to sell or buy at a price: take profit, stop loss, both, buy the dip or the pump, trailing, or buy then protect what you bought; a swap; recurring buys and sells; Keep a mix) · Pools (TVL, volume, fees and fee APR from our indexer) and Open a position with rules in any of them · the wallet drawer (what your rules did, and what needs you) and ⌘K · Move the price · Manage (add, remove part, collect, re-centre, close) and Collect all · every rule's Edit, Renew, Retry now, Duplicate, Add a next step, pause, resume, act now, delete · Move a Uniswap v3 position to v4 · token homes with Wrap / Unwrap · Keep it (a test wallet into your own) · permissions, Permit2 allowances, gas budgets and Leave cleanly · the proof sheet · **Ask Tsuneni**, an assistant in the app that turns what you say into rules, checks them against 30 days of real prices and opens them for you to sign (voice too) · Explore's **Activity**, every Reactive action newest first with its three transactions, and the header's **Live** chip · **Status**: what runs your rules, how fast against a polling bot, every route's latency, the latest reactions and the contracts · a tour, `/pitch` and `/demo` |
| **Away from the app** | **In your AI app:** add `<app>/mcp` to Claude, ChatGPT, VS Code, Cursor or Goose (text in Claude Code, Codex, Gemini CLI) to see positions, rules and their proof as Tsuneni cards, draft a rule in a sentence (signed in your own wallet, in Tsuneni) and press the live loop ([`src/mcp`](apps/web/src/mcp)) · **Telegram:** [@TsuneniBot](https://t.me/TsuneniBot) keeps one panel of picture cards (positions, a position's week against its range, rules with their gas left, activity) and alerts when a rule acts, skips or needs you, with its three transactions ([`apps/bot`](apps/bot)) |
| **Where it runs** | Testnet (the judged loop): Reactive Lasna + Base Sepolia + Unichain Sepolia. **Mainnet (live beta, 4 Dec):** Reactive mainnet + Base + Unichain, [its own app](https://mainnet.tsuneni.84.46.247.92.sslip.io) and indexer, every deploy and wiring transaction in [MAINNET.md](MAINNET.md). All contracts verified on Sourcify ([addresses](#contracts)) |
| **Next on Mainnet** | Built and tested, and switched on in the app as each one deploys: **Arbitrum** and **Robinhood Chain** (the same contracts; Robinhood's stock tokens ask once that you're not a US person, [`non-us.ts`](apps/web/src/lib/non-us.ts)), and a **hedge on Hyperliquid**: the ETH an ETH/USDC position holds, held short from your own HyperEVM account and adjusted by the same Watcher about a second after the price moves ([`contracts/src/hyper`](contracts/src/hyper), 16 tests in [`Hedge.t.sol`](contracts/test/Hedge.t.sol), [how it works](https://docs.tsuneni.84.46.247.92.sslip.io/docs/guide/hedge)) |
| **Custody** | None. Positions stay in your wallet (approve-for-all on the PositionManager); the Executor holds your gas budget and any payout your wallet couldn't take (yours to claim), and a cross-chain Move's tokens pass through it within the action |
| **Safety** | The callback re-checks owner, permission, rule version, price drift, the trigger, expiry, gas price, daily cap and budget, and never reverts on a rule check ([`Executor.sol`](contracts/src/Executor.sol#L383-L506)) |
| **Speed** | Swap to callback: median **1.2 s**, p90 1.8 s over 68 loops on Base Sepolia; ≈ 2 s on Unichain Sepolia (whole-second blocks); a trigger on one chain acting on the other in 1.2–1.4 s ([measured](#latency)) |
| **Proof** | **111 loops on record** (74 acted, 23 token orders found no fill, 14 skipped by a check, none reverted), each with its origin → Reactive → callback transactions: 20 of them [below](#proof-on-testnet), one or two of every kind and chain pair, and all of them in [PROOFS.md](PROOFS.md); 44 contract tests on a Base Sepolia fork, 19 of them through Reactive's metered test harness |
| **Size** | ≈ 4,000 lines of Solidity, ≈ 17,900 of TypeScript in the app (≈ 15,300 without the UI kit), 1,300 in the indexer; first commit 1 Dec 2026 |
| **Try it** | [app.tsuneni…/](https://app.tsuneni.84.46.247.92.sslip.io) → **Try it now** · [the docs](https://docs.tsuneni.84.46.247.92.sslip.io) |

**Reviewing with an AI assistant?** Give it this README and [`llms-full.txt`](https://docs.tsuneni.84.46.247.92.sslip.io/llms-full.txt), the whole documentation site as one text file ([`llms.txt`](https://docs.tsuneni.84.46.247.92.sslip.io/llms.txt) is the index). Every claim below links to the code that does it; [Everything Tsuneni does](#everything-tsuneni-does) and [Under the hood](#under-the-hood) are the full reference, and the [code map](#code-map) says where each piece lives.

## The problem

A Uniswap v3 or v4 position only earns while the price is inside its range, and the price doesn't wait. It drifts out overnight and the position stops earning. It runs through the level where you wanted out, and you're still in. Fees pile up uncollected.

So an LP does one of two things today:

1. **Watch it.** Set price alerts, open the Uniswap app when one fires, then remove the liquidity, swap to rebalance, and mint a new range by hand: three or four transactions, minutes after the move, if they're awake.
2. **Hand it to an automation service.** A bot polls the price from a server. When it decides, an operator key the service controls sends the transaction, often with the router and calldata it chose. Many services also take the position NFT into their own contract.

That second path stops short in three places:

- **A bot is a server.** It polls, so it acts a poll late. It goes down with its host, and its keys are a target: in November 2026, one LP automation service lost about $310k when its off-chain backend was breached.
- **You trust an operator** with your position or with what it trades on your behalf.
- **The rules are theirs.** You pick from a menu per position; an exit on one pool's price that acts on another chain's position, or a step that starts when the last one is done, isn't on it.

## The idea

You write the rule; the chain runs it. A rule is saved on the Executor of the chain the position lives on, with a small gas budget in ETH. The Executor announces it, and one Reactive contract, the Watcher on Lasna, mirrors every rule and subscribes to the `Swap` events of every pool a rule depends on. Each swap reaches the Watcher's `react()`, which compares the new tick with the nearest trigger it keeps for that pool. When one holds, it asks Reactive to call the Executor back. The Executor checks the rule again against the live pool and acts in one atomic self-call: it burns and re-mints the range, closes the position into your wallet, collects, or swaps. Then it acknowledges the outcome and pays Reactive from your budget.

Your job becomes setting the rule once. There's no bot to keep running, no backend to breach, and no one holding your position.

**The journey that proves it, on the live app ([Try it now](https://app.tsuneni.84.46.247.92.sslip.io)):**

1. **Try it now**, then **Try with a test wallet.** The app makes a test wallet in your browser and funds it on both test chains: ETH for gas, WETH, USDC and a gas budget (≈ 5 s).
2. **Open a position with rules.** One step: a WETH/USDC position centred on the price, with *Follow the price* and *Close if it falls*, minted to your test wallet.
3. **Move the price.** Our PriceMover swaps the pool past your range's edge from its own reserve.
4. **Watch it fire, then see the proof.** On 2 Dec 2026, position #34597 on Base Sepolia was re-ranged into #34598 **800 ms** after the swap that crossed its edge:

| Leg | Chain | Transaction |
|---|---|---|
| The swap crossed the trigger | Base Sepolia | [`0xf380b368…ce5a`](https://base-sepolia.blockscout.com/tx/0xf380b3682fc0e5923b1e664c5c087cd765f64550afcac438b3406e49e4b3ce5a) |
| The Watcher reacted | Reactive Lasna | [`0x7f16151b…9dff`](https://lasna.reactscan.net/tx/0x7f16151b067f35e621f3b8a8aeb32154ca7a8682015e478bfb28df7e7a219dff) |
| The Executor re-ranged it, +800 ms | Base Sepolia | [`0xe31f799c…6dac`](https://base-sepolia.blockscout.com/tx/0xe31f799c5d58a01588f3dac290750bbbf399fbd176e35e798345e5b02ccf6dac) |

The new range is 2,115.4–2,349.6 USDC around a price of 2,233.9. The rules moved to #34598, 0.0003 USDC + 0.0017 WETH that didn't fit went back to the wallet, and 0.0000064 ETH was charged to the rule's gas budget. The same proof opens in the app: [the proof sheet for this action](https://app.tsuneni.84.46.247.92.sslip.io/position/base/34598?action=84532-0xe31f799c5d58a01588f3dac290750bbbf399fbd176e35e798345e5b02ccf6dac).

## Demo video

<p align="center">
  <a href="https://app.tsuneni.84.46.247.92.sslip.io/demo">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset=".github/assets/demo-cover-dark.png">
      <img src=".github/assets/demo-cover-light.png" alt="Watch a rule fire, swap to callback: Tsuneni's proof sheet showing a re-range 800 ms after the swap" width="100%">
    </picture>
  </a>
</p>

The cover opens [`/demo`](https://app.tsuneni.84.46.247.92.sslip.io/demo), which plays a captioned walk-through (2:09, no sound) built from real screens of the live app and Reactive's explorer; the narrated demo is being recorded. To follow the proof yourself:

1. Open the app and press **Try it now**, then **Try with a test wallet**. Your test wallet is funded on both chains.
2. Press **Open a position with rules**, pick Base Sepolia or Unichain Sepolia, and open it.
3. On the position, press **Move the price** and send it past an edge.
4. When the rule acts, its activity row shows the latency; **See the proof** shows the three hashes.

## How it works

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/system-dark.png">
    <img src=".github/assets/system-light.png" alt="System: you save rules on the Executor; the Watcher on Reactive Lasna mirrors them and watches every swap; it calls the Executor back, which acts on the position in your wallet" width="100%">
  </picture>
</p>
<p align="center"><a href=".github/diagrams/readme-system.mmd">Edit the Mermaid source</a></p>

One rule firing, from the swap to the callback:

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/loop-dark.png">
    <img src=".github/assets/loop-light.png" alt="Sequence: a swap crosses the rule's edge; the Watcher's react() requests a callback; the Executor re-checks and acts; it acknowledges and pay() charges the user's budget" width="100%">
  </picture>
</p>
<p align="center"><a href=".github/diagrams/readme-loop.mmd">Edit the Mermaid source</a></p>

### Built on

| Piece | What it does here | Where |
|---|---|---|
| **Reactive Network (Omni)** · Lasna | The Watcher is a reactive contract: it subscribes to each Executor's events and each pool's `Swap`, keeps a mirror of every rule, decides in `react()`, and sends callbacks with a gas limit per action. Cron subscriptions only while something waits (wait times, ack timeouts, schedules) | [`Watcher.sol`](contracts/src/Watcher.sol#L198-L366) |
| **`reactive-lib-omni`** | The system contract at `0x8888…8888`, `requestCallbackV_1_0`, subscriptions, `onlySystem` | [`contracts/lib/reactive-lib-omni`](contracts/lib) |
| **Reactive callback proxy** | Delivers the callback on Base and Unichain Sepolia, then calls the Executor's `pay()` | [`Executor.sol` `execute`](contracts/src/Executor.sol#L383) · [`pay`](contracts/src/Executor.sol#L544) |
| **`reactive-test-lib` (omni)** | The metered test harness: 19 tests run the whole loop through Reactive's real fee path, every rule type except Compound and Rebalance | [`Engine.t.sol`](contracts/test/Engine.t.sol) |
| **Uniswap v4** · PoolManager, PositionManager, StateView | Pools, position NFTs (`modifyLiquidities`), the subscriber hooks that stop a position's rules when it's closed or sold, swaps through the Executor's own unlock | [`PositionLib.sol`](contracts/src/libraries/PositionLib.sol) · [`ActionBook.sol`](contracts/src/libraries/ActionBook.sol) |
| **Permit2** | One signature lets `openWithRules` pull both tokens; token orders pull through it | [`open-with-rules.ts`](apps/web/src/features/try/open-with-rules.ts) |
| **Across** | Cross-chain Move: the Executor deposits for you (you're the depositor, so a refund comes back to you); the other chain's Executor receives the message and opens the position | [`MoveBook.sol`](contracts/src/libraries/MoveBook.sol#L169-L306) |
| **Base Sepolia · Unichain Sepolia** | The action chains, one Executor each | [addresses](#contracts) |

## Everything Tsuneni does

<details>
<summary><b>Rules</b>: every trigger and action the Executor and Watcher run</summary>

A rule is one trigger and one action on a position (or a token pair), with limits. Defined in [`Types.sol`](contracts/src/Types.sol#L14-L29); checked on save in [`RuleBook.sol`](contracts/src/libraries/RuleBook.sol#L113-L269).

| Trigger | Fires when |
|---|---|
| Out of range | The price leaves the position's range by the rule's buffer |
| Below · Above · Whichever first | The price crosses a level (an exit's stop-loss, take-profit, or both: an OCO) |
| Trailing | The price falls back a set distance from the best it reached since the rule started |
| Schedule | An interval passes (at least 60 s); for fees |

| Action | Does | In the app's Add rule today |
|---|---|---|
| Re-range (Follow the price) | Burns and re-mints the same width centred on the price with one swap, or beside the price with no swap; carries every rule to the new position | ✓ |
| Close at a price | Closes the position into your wallet as both tokens or one (a failed swap still pays out both) | ✓ (and trailing, and on another pool's price, either chain; **Protect all** puts one on up to four positions across both chains, all watching one price) |
| Collect · Compound | Fees to your wallet, or back into the position, above a minimum worth acting on | ✓ (the minimum in USDC; by hand too: **Manage → Compound fees**) |
| Order (Swap) | Sells a token for the pool's other token at a price, up to a limit, pulled through Permit2 | ✓ (Trade → Order, or a token page's Order rail, or as an exit's next step) |
| Move it | To another pool on the same chain, or to the other chain through Across, where it opens just beside the price from the one token that arrived (no swap) | ✓ (Add rule → Move it; checked against the contracts by simulation, the live proof is scripted) |
| Keep a mix (Rebalance) | Keeps the wallet's two tokens at a target share of value, within a drift band, up to a cap per token | ✓ (Trade → Keep a mix) |

**On every rule:** a trigger pool that can differ from the action's pool, on the same or the other chain (a price trigger); a *next* step that starts when this one is done (chained rules); a wait time the trigger must hold (60 s for Follow the price added with Add rule, at most a day); a gas-price ceiling; a daily cap for rules that act more than once (default 6); an expiry; slippage; the most the price may drift between the Watcher seeing it and the Executor acting.

**Outcomes** are acknowledged with one of 31 reasons, from "rule changed" to "the network's gas price was above the rule's ceiling" ([`Types.sol`](contracts/src/Types.sol#L100-L133)), and every outcome reaches the app's activity list and proof sheet.

</details>

<details>
<summary><b>Try</b>: a funded test wallet in your browser, nothing to install</summary>

| Step | What happens | Where |
|---|---|---|
| Make | A private key generated in your browser and kept there (`localStorage`); signing is local, so there are no pop-ups | [`test-wallet.ts`](apps/web/src/lib/test-wallet.ts) |
| Fund | Per chain: 0.0003 ETH for gas, 0.0012 WETH, 4 USDC and a 0.0002 ETH gas budget, topped up when a line runs low | [`modes/try.ts`](apps/web/src/modes/try.ts#L7-L24) |
| Queue | One funding wallet per chain sends batches through our TestnetFunder contract, from a Postgres queue, so visitors arriving together never collide | [`server/try/funding.ts`](apps/web/src/server/try/funding.ts) · [`TestnetFunder.sol`](contracts/src/testnet/TestnetFunder.sol) |
| Limits | 3 top-ups a day per chain per wallet; 25 new wallets a day per IP; a reserve floor kept back | [`modes/try.ts`](apps/web/src/modes/try.ts#L14-L24) |
| Open | One transaction after approvals: mint in your wallet, save the rules, top up the budget (`openWithRules`) | [`open-preset.tsx`](apps/web/src/features/try/open-preset.tsx) |
| Move the price | PriceMover swaps the test pool to a target tick from its own reserve; the dialog dry-runs every target first and marks the ones its reserve can't reach | [`move-price.tsx`](apps/web/src/features/position/move-price.tsx) · [`PriceMover.sol`](contracts/src/testnet/PriceMover.sol) |
| Keep the key | Export it, use one from another browser, or Start over (stops your rules, returns your budgets, forgets the key) | [`test-wallet-section.tsx`](apps/web/src/features/settings/test-wallet-section.tsx) |

The funding route is an onboarding helper on Testnet only; it never takes part in a rule's loop.

</details>

<details>
<summary><b>The web app</b>: every place and what you can do there</summary>

Next.js 16, wagmi 2 + RainbowKit, TanStack Query, viem. Light and dark, phone and desktop.

| Place | What you do | Where |
|---|---|---|
| `/` | Try it now · Watch it live (the demo wallet's rules) · Connect your own · **Fire a live loop**: one press, no wallet, the three transactions as they land ([`live-loop.tsx`](apps/web/src/features/home/live-loop.tsx)) | [`ways-in.tsx`](apps/web/src/features/home/ways-in.tsx) |
| `/trade` | One ticket for acting on a price (`/swap` and `/limit` open its tabs): **Order** (Buy or Sell; take profit, stop loss, both, buy the dip or the pump, trailing; buy, then protect what you bought with a whichever-first sell; another pool's price as the trigger), **Swap** (a quote every 4 s, an exact Permit2 signature), **Recurring** buys and sells, **Keep a mix**; the pair's chart with every live rule drawn and the level you're typing, your orders and the pool's trades under it | [`trade-screen.tsx`](apps/web/src/features/trade/trade-screen.tsx) · [`order-form.tsx`](apps/web/src/features/trade/order-form.tsx) |
| `/portfolio/[address]` | Portfolio: positions with their range and value (filter by chain or out of range), your Uniswap v3 positions with **Move to v4** ([`move-from-v3.tsx`](apps/web/src/features/v3/move-from-v3.tsx)), tokens, rules, activity (rule changes and budget moves too, filters, older pages), the gas budget (top up, withdraw), what's owed, **Collect all**, **Keep it**, **Protect all** (one price, an exit on each chosen position on both chains, [`protect-all.tsx`](apps/web/src/features/position/protect-all.tsx)); any address read-only | [`account-screen.tsx`](apps/web/src/features/home/account-screen.tsx) |
| `/positions/v4/[chain]/[id]` | Price chart with the range and every rule's trigger, value, fees, PnL across re-ranges, share of the pool, rules with their state (and any next step), activity including your own liquidity changes; **Add rule**, **Manage** (add liquidity, remove part, collect, re-centre, close as both tokens or one), **Move the price**; a re-ranged position points to its successor | [`position-screen.tsx`](apps/web/src/features/position/position-screen.tsx) |
| Rule card menu | Pause · Resume · Act now · Retry now · Edit · Duplicate · Renew (a rule that stopped acting, expired or isn't watched; its card says why) · Resend to the Watcher · Delete | [`rule-controls.tsx`](apps/web/src/features/position/rule-controls.tsx) |
| Proof sheet (`?action=`) | The swap, the Watcher's reaction and the callback with their hashes and times, what came back to the wallet, what was charged, gas used | [`proof-sheet.tsx`](apps/web/src/features/proof/proof-sheet.tsx) |
| `/explore` · `/explore/pools/[chain]/[id]` | Tokens, Pools and Transactions on both chains, with the rules acting now. Every pool we watch: price (live), TVL from each range's net liquidity, volume, fees and fee APR by window, the rules watching it; a pool's price, liquidity by price, open positions and recent swaps; **Open a position** (range presets on the liquidity, both tokens or one, Follow the price and Close if it falls, one `openWithRules`) | [`explore-screen.tsx`](apps/web/src/features/explore/explore-screen.tsx) · [`pool-screen.tsx`](apps/web/src/features/pools/pool-screen.tsx) · [`create-position.tsx`](apps/web/src/features/pools/create-position.tsx) |
| Shell | ⌘K (places, your positions, rules and pools, any address or position id) · the wallet drawer (what your rules did, each opening its proof, and a toast as each lands) | [`command-palette.tsx`](apps/web/src/features/palette/command-palette.tsx) · [`account-drawer.tsx`](apps/web/src/components/shell/account-drawer.tsx) |
| `/status` | The Watcher's fuel (reactions left) and debt, each Executor's guardian pause and house float, chain heads, latency against a polling bot, every loop on record with its spread, the latest reactions anyone's rules got, the Try reserve with its days left and its sending gas, the price mover's reserve, every contract with its verified source | [`status-screen.tsx`](apps/web/src/features/status/status-screen.tsx) |
| `/explore/tokens/[chain]/[token]` | A token's balance and worth, WETH's price with your orders' levels, the orders that trade it, its Permit2 status, Wrap / Unwrap, and the Order ticket in its rail | [`token-screen.tsx`](apps/web/src/features/tokens/token-screen.tsx) |
| `/pitch` | The case in ten sections, with live numbers | [`pitch-screen.tsx`](apps/web/src/features/pitch/pitch-screen.tsx) |
| `/settings` | The test wallet (address with QR, today's top-ups, **Send**, export, import, start over, **Keep it**); every Executor's permission (revoke), Permit2 allowances (revoke each, or all), one-position approvals (revoke), gas budget (≈ actions left, top up, withdraw) and payout held for you (claim), current and earlier; **Leave cleanly** (stop every rule, take every budget back, revoke every permission); theme | [`permissions-section.tsx`](apps/web/src/features/settings/permissions-section.tsx) · [`settings-screen.tsx`](apps/web/src/features/settings/settings-screen.tsx) |

Every "can't" in the app comes from one table of conditions with its own wording and the fix it links to ([`conditions.ts`](apps/web/src/capabilities/conditions.ts)).

</details>

<details>
<summary><b>In your AI app and on Telegram</b>: the same rules and proof, away from the app</summary>

**The AI connector** is an MCP server inside the web app: `https://app.tsuneni.84.46.247.92.sslip.io/mcp` (streamable HTTP, stateless, no sign-in). The app's [`/ai`](https://app.tsuneni.84.46.247.92.sslip.io/ai) page adds it to Claude, ChatGPT, VS Code, Cursor, Goose, Claude Code, Codex or Gemini CLI.

| Tool | Answers with | Where |
|---|---|---|
| `tsuneni_positions` | A wallet's open positions on both chains, in or out of range, value, and each rule in the app's words with its state and next trigger (the demo wallet, labelled, when no address is given) | [`data.ts`](apps/web/src/mcp/data.ts) |
| `tsuneni_position` | One position's rules and latest actions, each with the swap, Reactive's reaction, the callback and the latency; a re-ranged id follows its lineage | [`data.ts`](apps/web/src/mcp/data.ts) |
| `tsuneni_set_rule` | Follow the price (optionally with a stop-loss), Close at a price, Trailing close or Collect fees, checked like Add rule, read back in words, with a link that opens Add rule filled in; with `owner`, the unsigned `setApprovalForAll` and `createRules` (simulated from the owner, gas = estimate + 250,000) | [`rule.ts`](apps/web/src/mcp/rule.ts) · [`seed.ts`](apps/web/src/features/position/add-rule/seed.ts) |
| `tsuneni_live_loop` | The live loop's state and latest press; the card's **Run it now** presses it from the person's own browser | [`data.ts`](apps/web/src/mcp/data.ts) |
| `tsuneni_why_omni` | Measured latency, the polling bot beside it, and the 30-day price replay | [`data.ts`](apps/web/src/mcp/data.ts) |

Answers come as one MCP Apps card in Tsuneni's own theme (positions, a position with its proof, a rule to edit and sign, the live loop), with a **Testnet / Mainnet** switch that asks the other mode's connector ([`card.tsx`](apps/web/src/mcp/card/card.tsx) · [`forward.ts`](apps/web/src/mcp/forward.ts)). Text-only clients get the same facts as plain lines ([`text.ts`](apps/web/src/mcp/text.ts)). Nothing on the server signs or holds a key.

**Telegram** is [@TsuneniBot](https://t.me/TsuneniBot), its own small service ([`apps/bot`](apps/bot), grammY): **Settings → Telegram** makes a one-time link, or send it any address, or watch the demo wallet. It keeps one pinned panel, edited in place as you tap, each screen a picture card with the same numbers in its caption: Home (value, PnL, what needs you first), Positions (every one, four to a page), a position (its 7-day price against its range with every trigger drawn, PnL, fees, rules, the last proof), Rules (each with its next trigger, when it last acted and its gas budget in actions left), Activity, Wallets, Settings and Status. Alerts come when a rule acts (with the swap, Reactive's reaction and the callback, edited in place once Reactive's leg is indexed), skips, needs you, or a gas budget runs low, plus out of range, near an edge or trigger, a cross-chain arrival and a daily summary, each with sound, silent or off; quiet hours on your clock, mute, a PnL card with a QR to share, and the live loop ([`panels.ts`](apps/bot/src/panels.ts) · [`alerts.ts`](apps/bot/src/alerts.ts) · [`cards.ts`](apps/bot/src/render/cards.ts)). It reads only public data and can't sign: rules run without it.

</details>

<details>
<summary><b>The indexer</b>: history and latency, read-only, never in the loop</summary>

Ponder 0.18.9 indexes only our contracts (both Executors, the Watcher, the PriceMovers, the funders) and our test pools, into Postgres ([`ponder.schema.ts`](apps/indexer/ponder.schema.ts): 15 tables). Live at [indexer-testnet.tsuneni…](https://indexer-testnet.tsuneni.84.46.247.92.sslip.io/latency).

| Route | Returns |
|---|---|
| `/latency` | Median, p90, min, max and the spread per half second per chain pair, from completed proofs, plus the bot comparison |
| `/proof/:chainId/:requestId` | One action's three legs with explorer links |
| `/account/:address` · `/position/:chainId/:tokenId` · `/action/:id` | What the app's pages read (with each rule's failed attempts and stop reason, per-chain action totals, and the owner's rule changes and budget moves) |
| `/account/:address/actions?before=` | Older actions, 40 at a time (Activity's Show older) |
| `/recent` | The latest reactions anyone's rules got, with proof and rule (Status) |
| `/watcher` | The Watcher's lREACT balance, debt and paused state, read from Lasna |
| `/summary` | Counts of actions by outcome, positions and rules, and the cross-chain moves themselves |

Latency per action is the callback's block time minus the origin swap's block time ([`index.ts`](apps/indexer/src/index.ts#L36-L43)): milliseconds on Base Sepolia (`timestampMs`), whole seconds on Unichain Sepolia.

</details>

## Under the hood

<details>
<summary><b>A callback can't be tricked into acting</b>: the Executor's checks</summary>

`execute` accepts only the callback proxy, and only for the Watcher's ID; anything else is rejected without an ack ([`Executor.sol`](contracts/src/Executor.sol#L393-L398)). Then, in order, each check ends in an acknowledged skip, never a revert, so Reactive is paid and the Watcher hears why: a repeat request · the Executor paused · the rule's version changed since the Watcher saw it · its status · the position it's bound to · expiry (by timestamp) · the gas price above the rule's ceiling · a budget below the worst-case fee · the position's owner and its approval · price drift since the Watcher's tick · the trigger still holding · the daily cap ([`Executor.sol`](contracts/src/Executor.sol#L399-L506)). The action then runs as one self-call inside `try`, with gas held back for the ack.

A position that was sold or closed elsewhere stops its rules at once: the Executor subscribes to each position on the PositionManager and hears `notifyUnsubscribe` and `notifyBurn` ([`Executor.sol`](contracts/src/Executor.sol#L604-L616)).

</details>

<details>
<summary><b>Each callback pays for itself, and the Executor never falls into debt</b></summary>

Reactive's proxy charges the destination after the call, through `pay()`, and any debt stops delivery. The Executor implements `IPayer` itself: the user whose rule is running is held in transient storage, and `pay()` charges that user's budget, under the proxy's gas cap ([`Executor.sol`](contracts/src/Executor.sol#L544-L564)). A shortfall comes from a house float and is recorded as owed by that user, never taken from anyone else's budget ([test](contracts/test/Engine.t.sol)). Skips are charged too. Anyone can call `coverDebt` ([`Executor.sol`](contracts/src/Executor.sol#L567)).

</details>

<details>
<summary><b>The Watcher stays inside a reaction's gas</b>: how it decides on every swap</summary>

| Kept | How | Where |
|---|---|---|
| Most swaps cost almost nothing | Each pool keeps a quiet band between its nearest lower and upper trigger; a swap inside it returns early | [`Watcher.sol`](contracts/src/Watcher.sol#L288-L303) |
| Exits go first | Two passes per reaction, exits first; an exit locks its position so nothing jumps ahead | [`Watcher.sol`](contracts/src/Watcher.sol#L307-L366) |
| Bounded work | At most 4 callbacks per reaction, 24 rules per pool | [`Watcher.sol`](contracts/src/Watcher.sol#L36-L37) |
| One request at a time | One in flight per rule and per position, cleared by the Executor's ack; a timeout on Cron100 | [`Watcher.sol`](contracts/src/Watcher.sol#L445-L462) |
| Failures back off | Exponential backoff, and a rule stops after 3 failed attempts until it's edited or renewed; the app reads it as **Stopped acting**, with Renew | [`Watcher.sol`](contracts/src/Watcher.sol#L522-L533) |
| Gas per action | Re-range 1.3M, exit 0.9M, collect 0.7M, compound 0.9M, order 0.7M, move 1.3M, rebalance 0.7M | [`Watcher.sol`](contracts/src/Watcher.sol#L183-L189) |
| Already past the trigger | A rule saved when the price is already past its trigger acts at once, without waiting for a swap | [`Watcher.sol`](contracts/src/Watcher.sol#L212-L286) |

</details>

<details>
<summary><b>Positions stay yours, through every re-range</b></summary>

New positions are minted to the owner, never to the Executor; the Executor only holds approve-for-all. A re-range mints a new token ID, so the same callback moves every rule to the new ID and emits `Lineage(old, new)`, which the app uses to show one PnL across re-ranges and to send an old link to its successor ([`RuleBook.sol`](contracts/src/libraries/RuleBook.sol#L440-L470)). Swaps are bounded by a price limit (slippage) and the rule's drift; nothing uses a caller-chosen router or calldata.

</details>

<details>
<summary><b>Cross-chain Move through Across</b></summary>

On the origin chain the Executor checks the route's limit, burns the position, swaps everything into the bridge token and deposits on Across with **you as the depositor**, so an unfilled deposit is refunded to you. The message names the move, the owner and the price seen. On the other chain, the Executor accepts the message only from the SpokePool, checks the owner, token, minimum and expiry, and opens the position just beside the price from the token that arrived (one-sided, no swap); the rules you registered there become active on it. Any mismatch, or a failed open, sends the tokens to your wallet ([`MoveBook.sol`](contracts/src/libraries/MoveBook.sol#L169-L340)).

</details>

<details>
<summary><b>App writes give the Executor's caught calls room</b></summary>

The Executor catches some calls (subscribing to a new position, a payout's swap, Act now's action). A wallet's gas estimate is the least gas at which the outer call doesn't revert, so a caught call can quietly run out. Every app write to the Executor uses the estimate plus headroom, with a floor of the Watcher's own gas for Act now ([`wagmi.ts`](apps/web/src/lib/wagmi.ts)).

</details>

## How Tsuneni meets the hackathon

The track, verbatim: *"Low-latency DeFi on Unichain Sepolia or Base Sepolia. Build reactive contracts for liquidity where reaction time matters. … Every loop runs from an event, through Reactive, to a callback, and every second in it counts."*

| Requirement or criterion (verbatim) | How Tsuneni meets it | Check it |
|---|---|---|
| "**Execution:** Does it run? We want to see the reactive transactions and the callbacks they trigger on-chain." | Every rule type has fired on Testnet; each action's three legs are on-chain and in the app | [Proof on Testnet](#proof-on-testnet) · the app's proof sheet |
| "**Integration:** Does the reactive contract do real work, or is it bolted on?" | The Watcher *is* the rule engine: it mirrors every rule, subscribes per pool, decides in `react()`, and keeps in-flight, timeouts, backoff and auto-pause. Nothing off-chain decides | [`Watcher.sol`](contracts/src/Watcher.sol#L198-L366) |
| "**Usefulness:** Does it solve a problem real users have?" | LPs' out-of-range, exit and fee chores, without a bot, a backend or custody | [The problem](#the-problem) |
| "**Craft:** Readable code, a working demo, and documentation someone else could follow." | A live app with Try, this README, focused tests on the core | [Open the app](https://app.tsuneni.84.46.247.92.sslip.io) · [code map](#code-map) |
| "A working prototype or clear technical demo on Unichain Sepolia, Base Sepolia, or both" | Both, plus triggers and Moves across them | [Contracts](#contracts) |
| "Latency numbers measured across the full loop, showing why the idea needs Reactive Omni" | Swap block time to callback block time, per action, from real transactions; beside a bot polling every second; a 30-day replay of 1-second ETH prices showing what the seconds are worth to a stop-loss; one press on the landing fires a live loop | [Latency](#latency) · [Why it needs Omni](#why-it-needs-omni) · [Status](https://app.tsuneni.84.46.247.92.sslip.io/status) |
| "Repositories need to be public and open-source" | MIT | [LICENSE](LICENSE) |
| "Base Sepolia now produces blocks every 200ms, so use timestamps rather than block counts for any timers, cooldowns, or deadlines there." | The Executors use `block.timestamp` for expiry, wait times, intervals and daily caps; no block-count timer runs on Base or Unichain | [`Executor.sol`](contracts/src/Executor.sol#L432-L452) |

**The track's ideas, and where they are:**

| Idea (verbatim) | In Tsuneni |
|---|---|
| "Stop-loss and take-profit orders for DEX positions" | Close below, above, whichever first (OCO) and trailing, on LP positions; orders at a price (stop loss, take profit, buy the dip) |
| "Vaults that rebalance as conditions shift" | Follow the price re-ranges a position; Keep a mix keeps a wallet's two tokens at a target share; positions stay in your wallet instead of a vault |
| "Liquidity that moves to wherever it's needed" | Move to another pool, or to the other chain through Across, triggered by a price |

## Proof on Testnet

Every loop is three transactions: the swap (or the save) that set it off, the Watcher's reaction on Reactive Lasna, and the Executor's callback on the action chain. Latency is the callback's block time minus the origin's. The table is generated from the chains through the indexer's [`/proofs`](https://indexer-testnet.tsuneni.84.46.247.92.sslip.io/proofs); regenerate it, and [PROOFS.md](PROOFS.md), with `cd apps/baseline && node src/proofs.ts`. Contracts are redeployed as generations, all verified on Sourcify ([addresses](#contracts)).

<!-- proofs:start (generated by apps/baseline/src/proofs.ts; don't edit by hand) -->
**111 loops on record**, 74 done; 23 token orders not filled (no liquidity within their slippage, so the tokens went back); 14 skipped by a check (10 price moved past the drift bound, 2 under the minimum, 1 rule changed mid-flight, 1 gas budget empty), and none reverted. A swap on Base Sepolia to its callback there: median **1,200 ms**, p90 1,800 ms over 68 loops. Below, 20 of them: the newest of every kind and chain pair, then the next newest of each. **All 111, with the same three links each: [PROOFS.md](PROOFS.md).**

| # | When (UTC) | Rule | Chains | Origin | Reactive (Lasna) | Callback | Latency |
|---|---|---|---|---|---|---|---|
| 111 | 2026-12-04 10:15 | Follow the price | Base → Base | [`0x0b34…827e`](https://base-sepolia.blockscout.com/tx/0x0b34b169892c1759900057bbcb374bd1c87c3a37a26e53c2342edd526079827e) | [`0xc4ae…19b0`](https://lasna.reactscan.net/tx/0xc4ae8248b5c74ec35c9cd027eb45ccc468218f178c4902b6ae4320d9c24019b0) | [`0x3a4d…a846`](https://base-sepolia.blockscout.com/tx/0x3a4d568353ae29eb95b4d6d398cf133f5851de60969c414608afd38b943aa846) | 1,600 ms |
| 110 | 2026-12-04 01:59 | Follow the price | Base → Base | [`0xd4dd…b976`](https://base-sepolia.blockscout.com/tx/0xd4dd3f4803a3ab2749bea5b9e5b3655967a3a5ecfd7215432afafaa81af8b976) | [`0xee65…fc13`](https://lasna.reactscan.net/tx/0xee6560cb7754b8bcb1b41ad531d4a0c08c658e327293737da7a83274a783fc13) | [`0xc983…cbce`](https://base-sepolia.blockscout.com/tx/0xc983e8b5c146a00da4cb511d83948af143d10be79c58131a5aad32d6380dcbce) | 1,800 ms |
| 108 | 2026-12-03 15:21 | Move it | Base → Base | [`0xf388…018c`](https://base-sepolia.blockscout.com/tx/0xf38879a11925d52c3210f9ce10e8e0aebe04bf94c08ec4998030d5c4f89d018c) | [`0xa7de…e555`](https://lasna.reactscan.net/tx/0xa7deea21efc3fa9d0afdb0ede8e1e82505e59d0f086ca35e692cdf6c2d09e555) | [`0xc06f…cef4`](https://base-sepolia.blockscout.com/tx/0xc06f858abc415de364d1a7dd0c9b640fc250d8a063747a3e5a04333392bbcef4) | 1,200 ms |
| 73 | 2026-12-03 14:57 | Order | Base → Base | [`0xe46b…efc1`](https://base-sepolia.blockscout.com/tx/0xe46b7424e0aacc220ffb3eb8d5bfc61258774e43be40beda5119a63d31aeefc1) | [`0xb0f3…5bb1`](https://lasna.reactscan.net/tx/0xb0f32c95674b337be5ea4e572d1e8cae08fa7332239f4497453c688712e95bb1) | [`0x425d…0f00`](https://base-sepolia.blockscout.com/tx/0x425d2409de0021b60b06fc5c873415fa8da6c91c9a60fede3c0366742db30f00) | 1,600 ms |
| 71 | 2026-12-03 14:57 | Order | Base → Base | [`0x82fb…667a`](https://base-sepolia.blockscout.com/tx/0x82fbdca9562aa905145cfb1f9b36f108ab40fe8c6e675b744681e2d7f5d2667a) | [`0xc7cb…a078`](https://lasna.reactscan.net/tx/0xc7cb5e36c01b15d078d2a6e0670d283cf0220f52b4798ebc7a572635744aa078) | [`0x416e…bfc8`](https://base-sepolia.blockscout.com/tx/0x416e9fec11454045c8d79eb3b34db632057d7f1aa3307c2600d5edec7b4bbfc8) | 1,600 ms |
| 63 | 2026-12-03 14:56 | Follow the price | Unichain → Unichain | [`0xe0f6…0be1`](https://unichain-sepolia.blockscout.com/tx/0xe0f6199ed6306dabd7948eab575e366134f31b3e8c36b361a50c240669690be1) | [`0xc5e9…8739`](https://lasna.reactscan.net/tx/0xc5e96ef64ce27cfae21dd0319f1460ab3cc2c299d9d6a286338ffb40b49b8739) | [`0x01a9…c955`](https://unichain-sepolia.blockscout.com/tx/0x01a99fd47b55a16469e819d7e3361e1cad70744f5f90bb0dae0b2105b5ffc955) | ≈ 3.0 s |
| 62 | 2026-12-03 14:56 | Follow the price | Unichain → Unichain | [`0xe0f6…0be1`](https://unichain-sepolia.blockscout.com/tx/0xe0f6199ed6306dabd7948eab575e366134f31b3e8c36b361a50c240669690be1) | [`0xc5e9…8739`](https://lasna.reactscan.net/tx/0xc5e96ef64ce27cfae21dd0319f1460ab3cc2c299d9d6a286338ffb40b49b8739) | [`0x00c7…2c6e`](https://unichain-sepolia.blockscout.com/tx/0x00c788e440c3357feb2d76c6fdbfde1bb8eb3560d81563a1ae6168190ae12c6e) | ≈ 2.0 s |
| 57 | 2026-12-03 14:55 | Close at a price | Unichain → Unichain | [`0x3773…4c90`](https://unichain-sepolia.blockscout.com/tx/0x3773c40f6cc730193e8a74263eba85a9e2c22680c0edf018adafd4c4fa934c90) | [`0x2893…d39c`](https://lasna.reactscan.net/tx/0x28930ca3cc68fb8d4731eddd49823cd18bbacf27d82b03100413e5080145d39c) | [`0x7c0f…d79d`](https://unichain-sepolia.blockscout.com/tx/0x7c0fce0bfb2d45a4d892365d19c9a16437f2425e60256b898bebc97d3a97d79d) | ≈ 2.0 s |
| 55 | 2026-12-03 14:55 | Close at a price | Unichain → Unichain | [`0x9985…4f10`](https://unichain-sepolia.blockscout.com/tx/0x9985f9fbf74467e68166ae716d73cd0e3961534d91290b16749955dedca34f10) | [`0x5411…6775`](https://lasna.reactscan.net/tx/0x54111b4e4a8242e5c2c67558e5a397c462e2758a432018a87fde670624286775) | [`0x099c…cb35`](https://unichain-sepolia.blockscout.com/tx/0x099cf232555ea35174404e9ed2304f8af6558240e56a9b828117b384b2c3cb35) | ≈ 2.0 s |
| 50 | 2026-12-03 14:53 | Trailing close | Base → Base | [`0x60a8…b16e`](https://base-sepolia.blockscout.com/tx/0x60a8b4f161f9b9785c1e397b37f08d8b2b6f8872fdb83a0a746879d9dba0b16e) | [`0x8ae4…fe11`](https://lasna.reactscan.net/tx/0x8ae4f3084ccbde3a6428b37dffc0187d210d600db1a035a022210483c419fe11) | [`0xd2db…c3af`](https://base-sepolia.blockscout.com/tx/0xd2dbeb61da6924d159265b5c77f963082fa42101b7524192f443a2403887c3af) | 1,600 ms |
| 49 | 2026-12-03 14:53 | Trailing close | Base → Base | [`0xdbe6…72b5`](https://base-sepolia.blockscout.com/tx/0xdbe6ce96fe9c226779229915a1e0e0b1953893af23af20fed732a9f1ed8372b5) | [`0x0e23…072f`](https://lasna.reactscan.net/tx/0x0e236351cfdf102d6dd60f31b9e5ce76ea5e0c1568765e50450937c03063072f) | [`0x645a…774f`](https://base-sepolia.blockscout.com/tx/0x645a163b3694dd716b289d1dbab8afd8e3a9d8540cc1e06d0bc9fa85c2cf774f) | 3,000 ms |
| 48 | 2026-12-03 14:52 | Close at a price · price on the other chain | Base → Unichain | [`0x9ef7…8719`](https://base-sepolia.blockscout.com/tx/0x9ef73a12c0ec218b5bc8695f90649aa2fd1c4f42db03b7d22cdf038344e28719) | [`0xa61d…6781`](https://lasna.reactscan.net/tx/0xa61d139df8583283e388c468a40db4fc89302e00349318b394b06d3866c36781) | [`0x6a33…99c4`](https://unichain-sepolia.blockscout.com/tx/0x6a33ef9063bee2615be84a7647482bf68ff8e50cdea19b48364bafb7fd5a99c4) | ≈ 2.6 s |
| 47 | 2026-12-03 14:52 | Close at a price · price on the other chain | Base → Unichain | [`0x1538…2a40`](https://base-sepolia.blockscout.com/tx/0x15387d28d70cb16902b05a73fdebe9c33a340bc15196958118fc686826cf2a40) | [`0xcb62…a390`](https://lasna.reactscan.net/tx/0xcb627eb160dd9a0ee094ba0e478ac8850094741c8b62eb8b8d34ff406397a390) | [`0x2552…ec77`](https://unichain-sepolia.blockscout.com/tx/0x2552fea5bd82c455a01b1ea5b246d76cdfafb1f7c1f1da33e530fddfbc71ec77) | ≈ 1.6 s |
| 43 | 2026-12-03 14:51 | Close at a price | Base → Base | [`0xa70a…fe8b`](https://base-sepolia.blockscout.com/tx/0xa70ad35d990edd78d1a4aa277cebf2a79b8739cc8330c6ff783c63903eb5fe8b) | [`0xcbfc…c225`](https://lasna.reactscan.net/tx/0xcbfc9ad3e35b4bdac7d8e7ae89b78cb7101ca3521d536467aa15e090fdd4c225) | [`0x6b0e…d63e`](https://base-sepolia.blockscout.com/tx/0x6b0e8a88976e37a9aa9b84e8f61596f477f464d07f06bb723fc52c6ab2aed63e) | 1,400 ms |
| 36 | 2026-12-03 02:46 | Order | Unichain → Unichain | [`0xc3bf…9ca6`](https://unichain-sepolia.blockscout.com/tx/0xc3bf06a3b4202bd7aa0d28050f062806ece09f7a28ff537fd450c979c03d9ca6) | [`0xaadb…b46b`](https://lasna.reactscan.net/tx/0xaadbc5ca4c52ca5559b57dbbf6c831b0cf282881b703c5b9494436fbd056b46b) | [`0xcccb…7eb1`](https://unichain-sepolia.blockscout.com/tx/0xcccba741658fb064af02773c5c2200455045e852988933d71529fc11f8267eb1) | ≈ 2.0 s |
| 35 | 2026-12-03 02:37 | Close at a price · price on the other chain | Unichain → Base | [`0x6294…7b7a`](https://unichain-sepolia.blockscout.com/tx/0x6294386aa84333b9c6ffa8babbbc61b9d121e2953adb3cff90365f2b260b7b7a) | [`0xc834…11cb`](https://lasna.reactscan.net/tx/0xc8344d4a3bcfd68d3d0190d584e233cebaf46108aa819de096adccce381e11cb) | [`0x0e7f…f63f`](https://base-sepolia.blockscout.com/tx/0x0e7fb5705d54c4e971fd267105ad8ff23f2715a5f71f6ce37401b5e044a3f63f) | ≈ 1.4 s |
| 26 | 2026-12-02 08:45 | Keep a mix | Base → Base | [`0x21f2…3900`](https://base-sepolia.blockscout.com/tx/0x21f2fec37fd9308fcb7724c46b656c9256035f2b0b580b7000f5dc07a96d3900) | [`0x45ad…3096`](https://lasna.reactscan.net/tx/0x45adc8cec43bf8e07771f8c71950f5c56ca0eadf2bc728439b455cab709f3096) | [`0xf441…b61a`](https://base-sepolia.blockscout.com/tx/0xf441da79785d3ea00ddc3fe27c75a25ba387d24d81ac392b7b213ac7179eb61a) | 800 ms |
| 25 | 2026-12-02 08:42 | Move it | Base → Base | [`0x9848…6090`](https://base-sepolia.blockscout.com/tx/0x9848b9fc3cb59ea8038448b1cf50fadabae2dae232a4c4e1897f149143d36090) | [`0x4161…82c4`](https://lasna.reactscan.net/tx/0x4161184bed2f34d193482b0aabff39854655a32d12a02ca9e1e322ef79c782c4) | [`0xb0a4…8108`](https://base-sepolia.blockscout.com/tx/0xb0a4052a7dda1b6b06574ff9addecaa15fee8f817a047e1033d58d1f62b88108) | 1,400 ms |
| 16 | 2026-12-02 01:46 | Collect fees | Base → Base | [`0x061d…4f03`](https://base-sepolia.blockscout.com/tx/0x061d62f917be043175060974ca953d2954c5687b2ad2f9b9c431ef4686094f03) | [`0xbd9d…9291`](https://lasna.reactscan.net/tx/0xbd9d424af75dd59f54c00832b6043d4498969266f1fbe04d627b9fc00ce29291) | [`0xe502…f355`](https://base-sepolia.blockscout.com/tx/0xe50279c1296a43916bcb3e5bbc25ad5f0a31da9b36b4a4c5bca506a3095af355) | 1,400 ms |
| 9 | 2026-12-02 01:36 | Close at either level | Base → Base | [`0x8e4d…64f0`](https://base-sepolia.blockscout.com/tx/0x8e4dd4aea42163f4625bdad7119fd61d584a314940ef4c7f88d61906b7dc64f0) | [`0x2bda…e759`](https://lasna.reactscan.net/tx/0x2bda426148dd320fdf399734ea1749817597b43105a8ecfd040b1ebd4661e759) | [`0xe52f…6712`](https://base-sepolia.blockscout.com/tx/0xe52f33a3cec5b83592cc8751620aab512a5cc03c1d7cc6bd0727008cd69c6712) | 600 ms |

**Copy trading:** 9 copies landed, median 1,400 ms from the followed wallet's transaction to the copy on Base Sepolia. The newest of each kind (all of them under [Every copy](PROOFS.md#every-copy)):

| # | When (UTC) | Copy | Chains | Theirs | Reactive (Lasna) | Copy | Latency |
|---|---|---|---|---|---|---|---|
| C10 | 2026-12-04 02:01 | Copy · swap | Base → Base | [`0xfd12…5027`](https://base-sepolia.blockscout.com/tx/0xfd1276eb4196c6ca55a35cb7ede538f2595b65ccd94c555d1b10e817ab535027) | [`0xdc64…0a09`](https://lasna.reactscan.net/tx/0xdc64b136ee1c75f9cbeac93debf6c98f6e58fa007410a7aa1a9a1e0a8e1e0a09) | [`0xc0ab…240c`](https://base-sepolia.blockscout.com/tx/0xc0abfee6b7ba948eec921b9e10722d74c96ba26c85fce3413590b6369702240c) | 2,200 ms |
| C3 | 2026-12-04 00:51 | Copy · close a position | Base → Base | [`0x95fd…1577`](https://base-sepolia.blockscout.com/tx/0x95fd5790406ac5c04c112ff00f9835140d01aed15f2a1f32b1dd3498622c1577) | [`0xd276…3b64`](https://lasna.reactscan.net/tx/0xd276a9db15e034ca9b3816465e3dd458f8a77c654e6183ece609c18e21753b64) | [`0xfffe…4a1d`](https://base-sepolia.blockscout.com/tx/0xfffe0cb628853e875299bbaadfa0d6e4e925d133cad122353bd7fadaec124a1d) | 1,400 ms |
| C2 | 2026-12-04 00:51 | Copy · open a position | Base → Base | [`0xe490…ec77`](https://base-sepolia.blockscout.com/tx/0xe490bed59b3c65e4d1e0308d2bbcf53ebd0c58d2bea4257905e2f8fe60a5ec77) | [`0x4654…4307`](https://lasna.reactscan.net/tx/0x46542443a16b322a90ff13875dd023337454b9b0017ca54eb4140ddbfb704307) | [`0xcebd…1761`](https://base-sepolia.blockscout.com/tx/0xcebd77c2632dd941f790cee00c93ce2259f7194059ef5a9d633700ada7591761) | 1,000 ms |
<!-- proofs:end -->

### What the rules did

The rows above say when and how fast; these say what each one did. Generation 4, the current contracts:

| Rule | Origin | Reactive (Lasna) | Callback | Latency | Result |
|---|---|---|---|---|---|
| Follow the price · Base | [`0xf380…ce5a`](https://base-sepolia.blockscout.com/tx/0xf380b3682fc0e5923b1e664c5c087cd765f64550afcac438b3406e49e4b3ce5a) | [`0x7f16…9dff`](https://lasna.reactscan.net/tx/0x7f16151b067f35e621f3b8a8aeb32154ca7a8682015e478bfb28df7e7a219dff) | [`0xe31f…6dac`](https://base-sepolia.blockscout.com/tx/0xe31f799c5d58a01588f3dac290750bbbf399fbd176e35e798345e5b02ccf6dac) | **800 ms** | #34597 → #34598, rules carried |
| Follow the price · Unichain | [`0x715a…cf11`](https://unichain-sepolia.blockscout.com/tx/0x715affc1aaf82698e214e2fda6a79b330dad845a4d0bceaccb8540c3ddaacf11) | [`0x77ef…d804`](https://lasna.reactscan.net/tx/0x77ef37f2f0dabbd57111d858c9c2caeff99bf06881e8f03756927caa6ca7d804) | [`0xbcb0…094c`](https://unichain-sepolia.blockscout.com/tx/0xbcb0a56c7cec0acd2d86f2fa61b48ae4f9f09ff95ed39879d2d39cddc3d3094c) | ≈ 2 s | #8154 → #8155 |
| **Price trigger, cross-chain**, saved in the app: an exit on a Base position watching a Unichain pool | [`0x6294…7b7a`](https://unichain-sepolia.blockscout.com/tx/0x6294386aa84333b9c6ffa8babbbc61b9d121e2953adb3cff90365f2b260b7b7a) (Unichain) | [`0xc834…11cb`](https://lasna.reactscan.net/tx/0xc8344d4a3bcfd68d3d0190d584e233cebaf46108aa819de096adccce381e11cb) | [`0x0e7f…f63f`](https://base-sepolia.blockscout.com/tx/0x0e7fb5705d54c4e971fd267105ad8ff23f2715a5f71f6ce37401b5e044a3f63f) (Base) | **1.4 s** | #34604 closed on Base when WETH fell on Unichain |
| **Stop loss**, saved in the app: sell WETH when it falls 1% | [`0xc3bf…9ca6`](https://unichain-sepolia.blockscout.com/tx/0xc3bf06a3b4202bd7aa0d28050f062806ece09f7a28ff537fd450c979c03d9ca6) | [`0xaadb…b46b`](https://lasna.reactscan.net/tx/0xaadbc5ca4c52ca5559b57dbbf6c831b0cf282881b703c5b9494436fbd056b46b) | [`0xcccb…6eb1`](https://unichain-sepolia.blockscout.com/tx/0xcccba741658fb064af02773c5c2200455045e852988933d71529fc11f8267eb1) | ≈ 2 s | pulled through Permit2, sold within its 1% limit; the rest stayed in the wallet |
| **Move, cross-chain**, saved and set off in the app by a test wallet: Base → Unichain through Across | [`0xf388…018c`](https://base-sepolia.blockscout.com/tx/0xf38879a11925d52c3210f9ce10e8e0aebe04bf94c08ec4998030d5c4f89d018c) | [`0xa7de…e555`](https://lasna.reactscan.net/tx/0xa7deea21efc3fa9d0afdb0ede8e1e82505e59d0f086ca35e692cdf6c2d09e555) | [`0xc06f…cef4`](https://base-sepolia.blockscout.com/tx/0xc06f858abc415de364d1a7dd0c9b640fc250d8a063747a3e5a04333392bbcef4) (Base, deposit 1004175) | **1.2 s** | Across filled 6.2 s later and the Executor opened #8222 on Unichain with its two rules ([arrival](https://unichain-sepolia.blockscout.com/tx/0x5829ca9f569fd185c93ff53a0fa347b56d6e54d35bad8a7e2c4c03ed4b9297f1)) |
| **Live loop pressed from the AI connector's card** (Follow the price) | [`0xc952…6c2f`](https://base-sepolia.blockscout.com/tx/0xc95265d60fe6871c42e2b53a97b26c7b08ac2de57248d444ac19db5c7d9b6c2f) | [`0x915a…ac94`](https://lasna.reactscan.net/tx/0x915a0cc078e32475eea95239f2020d288fb5ad4ff66d91c2c80a9139e057ac94) | [`0x4a27…69de`](https://base-sepolia.blockscout.com/tx/0x4a27101d595635534f6f492ffdf5972877b011f7dbe2347b079399bfd26069de) | **1.4 s** | #34618 → #34623 |
| Close at a price · Unichain | [`0x2a47…5cfe`](https://unichain-sepolia.blockscout.com/tx/0x2a47676b830c118dc5d9078e35dda68098a623553bebf1bf3ca3d4eba1285cfe) | [`0xba26…8ac1`](https://lasna.reactscan.net/tx/0xba26d51f2d653cb3c54e238535effc8cd0847d5a12562d6576257550c6698ac1) | [`0x3314…ebff`](https://unichain-sepolia.blockscout.com/tx/0x3314a1031c4e890e368ef34310e92f17b58a5c255206f09803b1a633e875ebff) | ≈ 3 s | #8155 closed into the wallet |

<details>
<summary><b>Chained rules, the first cross-chain Move, and the edge cases</b> (generations 2 and 3, Base Sepolia unless noted)</summary>

| Rule | Origin | Reactive (Lasna) | Callback | Latency | Result |
|---|---|---|---|---|---|
| Chained, step 1: exit above | [`0xdf34…ee4d`](https://base-sepolia.blockscout.com/tx/0xdf34b5915aa1df4d8c0f3600bef32afbb1f605794fa906cde7ad7405e738ee4d) | [`0xbd72…8a65`](https://lasna.reactscan.net/tx/0xbd7277a076842f34955b7a04ad7c2d4450c0c2fb17c676785ad391dfa8d98a65) | [`0x7c80…7b7f`](https://base-sepolia.blockscout.com/tx/0x7c80fc1746fe0e4a9216ae2c2edf97218cb4057af1b18e4b9f4e69c63aef7b7f) | 1,800 ms | step 2 became active |
| Chained, step 2: buy WETH back below | [`0x061d…4f03`](https://base-sepolia.blockscout.com/tx/0x061d62f917be043175060974ca953d2954c5687b2ad2f9b9c431ef4686094f03) | [`0xbd9d…9291`](https://lasna.reactscan.net/tx/0xbd9d424af75dd59f54c00832b6043d4498969266f1fbe04d627b9fc00ce29291) | [`0x89e8…e32e`](https://base-sepolia.blockscout.com/tx/0x89e883c3cb072bced79a945b13680aea0c3956e0767e97cf21bea6e81707e32e) | 1,600 ms | bought |
| **Move, cross-chain** through Across | [`0x9848…6090`](https://base-sepolia.blockscout.com/tx/0x9848b9fc3cb59ea8038448b1cf50fadabae2dae232a4c4e1897f149143d36090) | [`0x4161…82c4`](https://lasna.reactscan.net/tx/0x4161184bed2f34d193482b0aabff39854655a32d12a02ca9e1e322ef79c782c4) | [`0xb0a4…8108`](https://base-sepolia.blockscout.com/tx/0xb0a4052a7dda1b6b06574ff9addecaa15fee8f817a047e1033d58d1f62b88108) → fill and open on Unichain [`0xdd5a…bd38`](https://unichain-sepolia.blockscout.com/tx/0xdd5ae37e31264d18ca830f403d0fb555c49b1400893968e286f18cbf8b78bd38) | 1,400 ms to the deposit · ≈ 3.8 s to the open position | #8146 opened on Unichain with its rule active |
| Rule edited while its request was in flight | [`0x3f22…03b1`](https://base-sepolia.blockscout.com/tx/0x3f22142cb6af64bc1f6be141d81f9d91aeb39c0693ca8523d04abda8b72b03b1) | [`0x6f12…f742`](https://lasna.reactscan.net/tx/0x6f127dfabb1825ebb121ca7f4de62384834cd79986e0a9a58f9355c6ea05f742) | [`0x692f…450e`](https://base-sepolia.blockscout.com/tx/0x692f244ae4d079e4f80a04a76e5c50d715ddd5ef0c8da6c0ae3cedc1c92e450e) | 1,400 ms | skipped: rule changed, charged |
| Budget emptied while in flight | [`0x1ced…cddc`](https://base-sepolia.blockscout.com/tx/0x1cede6252bd4be91f0254167ab3034ff146de7578c4abd2803efde13d3f1cddc) | [`0x9f13…5872`](https://lasna.reactscan.net/tx/0x9f1304158bb53513606b790c37e657888e5b13333570b7c86055158be66f5872) | [`0xc8b2…0012`](https://base-sepolia.blockscout.com/tx/0xc8b2fae8d2962efa5fe15fbdf5c6e2b3f7980091c4c68c7e74279dbf5e670012) | 1,400 ms | skipped: budget empty; the float paid, proxy debt 0 |
| v3 → v4, owner-run | — | — | [`0xa878…2d75`](https://base-sepolia.blockscout.com/tx/0xa878252f847c8b18fdf8cc89ea1d5a9717a2b2eafdbe8d4390d81306a64d2d75) | — | Uniswap v3 #86142 → v4 #34584 with a rule, in one transaction |

</details>

### Latency

Measured from the blocks, per action: the callback's block time minus the origin swap's block time. Base Sepolia stamps milliseconds (200 ms blocks), Unichain Sepolia whole seconds. The indexer computes it for every action ([live](https://indexer-testnet.tsuneni.84.46.247.92.sslip.io/latency)); [`proof.py`](contracts/script/proof.py) does the same for one action from the command line.

| Loop | Loops | Median | p90 |
|---|---|---|---|
| Base Sepolia swap → Base Sepolia action | 65 | **1.2 s** | 1.8 s |
| Unichain Sepolia swap → Unichain Sepolia action | 19 | ≈ 2 s | ≈ 3 s |
| A rule saved past its trigger → action | 6 (3 per chain) | 1.6 s Base · ≈ 2 s Unichain | 2 s |
| Base Sepolia swap → Unichain Sepolia action | 3 | 1.6 s | 2.6 s |
| Unichain Sepolia swap → Base Sepolia action | 1 | 1.4 s | — |

**Every rule type, measured.** Each loop opens a fresh position on a bench pool with one rule, moves the price past its trigger, and times the swap to the Executor's callback ([`loops.ts`](apps/baseline/src/loops.ts), [all rows](packages/shared/latency/testnet-loops.json)). Unichain Sepolia stamps whole seconds, so its figures are whole seconds.

| Rule | Swap on → action on | Loops | Each, swap to callback | One of them |
|---|---|---|---|---|
| Stop-loss | Base Sepolia → Base Sepolia | 2 | 1.4 s, 1.6 s | [swap](https://base-sepolia.blockscout.com/tx/0x1860dc2d0ae79d32d077374871a28fe071ca1971dc0fab8543f841ba9433e63a) · [reaction](https://lasna.reactscan.net/tx/0xb8b88a8901592614283870cda9cc5b8daa651fba9ee7d3cdedb4815792351e7f) · [callback](https://base-sepolia.blockscout.com/tx/0xf2236d533923e81fc4e38d0ba37799db88172ade57a662f7e2fc19c68ea27267) |
| Stop-loss | Unichain Sepolia → Unichain Sepolia | 3 | 2.0 s, 2.0 s, 2.0 s | [swap](https://unichain-sepolia.blockscout.com/tx/0xf0a129fc488b912df03ec62bca7c03a406500afa7c3374991b1af24e39e96797) · [reaction](https://lasna.reactscan.net/tx/0xb26c65271ce367e8724b8d3a7938c5773db756ad396f88002f02591b03fe5f27) · [callback](https://unichain-sepolia.blockscout.com/tx/0x04b955316189108606193c1e41c6a65f42b54bccfeb341eacfa537e68d0c6ba8) |
| Take-profit | Base Sepolia → Base Sepolia | 3 | 1.2 s, 1.2 s, 1.4 s | [swap](https://base-sepolia.blockscout.com/tx/0xedfb9035ab6714525ceecda2e31084e8b4916eaf29520cd1aba178c906a7fed6) · [reaction](https://lasna.reactscan.net/tx/0x69d20cf13c5f541ef6951c15366bb5319ea4891f65f1846f142af0c11ab2b2a7) · [callback](https://base-sepolia.blockscout.com/tx/0x8d1e8f1828a5d0f25b9b677307101b46f98c7e986f21d3770f0833a7de562c36) |
| Trailing close | Base Sepolia → Base Sepolia | 2 | 1.6 s, 3.0 s | [swap](https://base-sepolia.blockscout.com/tx/0x60a8b4f161f9b9785c1e397b37f08d8b2b6f8872fdb83a0a746879d9dba0b16e) · [reaction](https://lasna.reactscan.net/tx/0x8ae4f3084ccbde3a6428b37dffc0187d210d600db1a035a022210483c419fe11) · [callback](https://base-sepolia.blockscout.com/tx/0xd2dbeb61da6924d159265b5c77f963082fa42101b7524192f443a2403887c3af) |
| Stop loss (an order, sell at a price) | Base Sepolia → Base Sepolia | 2 | 1.0 s, 1.2 s | [swap](https://base-sepolia.blockscout.com/tx/0xd6f57f9834877dcc915cf408053450041512d8b9c9abc6fe770d10af53356796) · [reaction](https://lasna.reactscan.net/tx/0x0ffd30f95ee551e46b31725c3ee7b8467ed2d3863bea45c53e42f4858c14fc77) · [callback](https://base-sepolia.blockscout.com/tx/0xee3b43ce9301d28262afd201b8ba52f45dc171fcfe219454c4db84d3db259988) |
| Follow the price | Unichain Sepolia → Unichain Sepolia | 3 | 2.0 s, 3.0 s, 3.0 s | [swap](https://unichain-sepolia.blockscout.com/tx/0x3cd3251df372f97ff4cbf01c9909894f62be3b06e33709542554f6e58fb00955) · [reaction](https://lasna.reactscan.net/tx/0xee89e00abe6d135c6e290f6492e7ce9b8313739551b8457328f2dacf7901e25e) · [callback](https://unichain-sepolia.blockscout.com/tx/0x22b23ed02b2e6dea85be92d672ab211522abe48210ea9103fee643e223934bdf) |
| Stop-loss watching the other chain | Base Sepolia → Unichain Sepolia | 2 | 1.6 s, 2.6 s | [swap](https://base-sepolia.blockscout.com/tx/0x15387d28d70cb16902b05a73fdebe9c33a340bc15196958118fc686826cf2a40) · [reaction](https://lasna.reactscan.net/tx/0xcb627eb160dd9a0ee094ba0e478ac8850094741c8b62eb8b8d34ff406397a390) · [callback](https://unichain-sepolia.blockscout.com/tx/0x2552fea5bd82c455a01b1ea5b246d76cdfafb1f7c1f1da33e530fddfbc71ec77) |

**Against a bot polling every second.** The same five swaps each set off one Reactive order and one order on a bot's own Executor instance, run from the same machine and RPC with the same action code ([`apps/baseline`](apps/baseline/src)). Reactive: median 1.2 s, p90 1.8 s. The bot: median 1.0 s, p90 2.2 s ([raw rows](packages/shared/latency/testnet-baseline.json)). The full loop passes through another chain and back, and it matches the most aggressive practical bot, with a tighter tail and no server to run, pay for or breach.

**Fire one yourself.** The landing's **Fire a live loop** moves a test pool's price on Base Sepolia; the Watcher reacts to that swap and calls back the Executor, which re-ranges a position in the demo wallet, and the card shows the three transactions as they land. The first press took 800 ms ([swap](https://base-sepolia.blockscout.com/tx/0x4f01312e35e2c1c1af7554778e597781c1fd0b5b3a60110e10a26a3e16239b7c) · [reaction](https://lasna.reactscan.net/tx/0x6cb2f14cf625ec67567a9fd5ee2658fa4f2fa4c75605f07ebe52a618e702f1c4) · [callback](https://base-sepolia.blockscout.com/tx/0xd4e0224dee00495b378098bb38828b99cd9aa1cf941fa644058b246733218051)). The press is ours, from a server key; the rule it sets off runs on-chain ([`server/loop.ts`](apps/web/src/server/loop.ts), [`SeedLoop.s.sol`](contracts/script/SeedLoop.s.sol)).

### Why it needs Omni

A stop-loss acts when its action lands, not when the price crossed, and the market keeps moving in between. We replayed 30 days of real one-second ETH prices (Binance ETHUSDT, 3 Nov to 3 Dec 2026): for every time ETH fell through a round $5 level it had held above for an hour, how much lower was it 1, 7, 12 and 60 seconds later?

| Acting after | 1 s | 7 s | 12 s | 60 s |
|---|---|---|---|---|
| ETH already falling fast (165 crossings): 1 in 10 sold this much lower or worse | 9.6 bp | 31.1 bp | 31.8 bp | 51.8 bp |
| Same, 1 in 100 | 60 bp | 138 bp | 207 bp | 216 bp |
| A re-range bound to 0.5 % drift refuses (1,386 crossings) | 0.3 % | 1.2 % | 2.2 % | 6.5 % |

On $10,000, one fast-drop stop in ten sold $31 lower at seven seconds against $10 at one second. The mean is close to zero at every delay (the price comes back as often as it keeps falling): the cost of a slow loop is the tail, which is what a stop-loss is for. Reactive's earlier network made a block about every seven seconds; Omni's loop lands in about one, with no bot holding a key to your position. It's a spot-price proxy, not a modelled pool exit ([script](apps/baseline/src/replay.ts), [results](packages/shared/latency/price-replay.json), [the page](https://docs.tsuneni.84.46.247.92.sslip.io/docs/reactive/why-omni)).

### Tests

`forge test` runs **44 tests, all passing** (25 s), on a Base Sepolia fork ([`Engine.t.sol`](contracts/test/Engine.t.sol)). 19 run the whole loop through Reactive's metered harness (swap, `react()`, callback, `pay()`): every rule type except Compound and Rebalance, skips charged without debt, wait times on cron and a chained pair. The rest call the Executor or Watcher directly: Compound and Rebalance through the callback proxy, a rule edited mid-flight, a revoked permission, a short float that never spends another user's budget, a v3 → v4 move, the funder, and a full pool under the reaction's gas. CI builds and lints the app and runs the contract tests on every push ([`ci.yml`](.github/workflows/ci.yml)).

## Contracts

### Mainnet (live beta)

Deployed 4 Dec 2026, verified on Sourcify (exact match). The same contracts as Testnet's generation 5; the Watcher watches only an allowlist of three ETH/USDC pools. All 33 deploy and wiring transactions, with their fees ($0.28 in all), are in [MAINNET.md](MAINNET.md).

| Contract | Chain | Address |
|---|---|---|
| **Watcher** | Reactive mainnet (1597) | [`0x4d42871Fa0b3b300E0712e9701249375E1FE95C8`](https://reactscan.net/address/0x4d42871Fa0b3b300E0712e9701249375E1FE95C8) |
| **Copier** | Reactive mainnet (1597) | [`0xE9D4E12Ce5031AAAb68Df67061DF7FB8Bc469a2b`](https://reactscan.net/address/0xE9D4E12Ce5031AAAb68Df67061DF7FB8Bc469a2b) |
| **Executor** | Base (8453) · Unichain (130) | [`0x8c2816781B883aDdF46399fca45A9B2A2e3848d5`](https://base.blockscout.com/address/0x8c2816781B883aDdF46399fca45A9B2A2e3848d5) (the same address on [Unichain](https://unichain.blockscout.com/address/0x8c2816781B883aDdF46399fca45A9B2A2e3848d5)) |
| **CopyExecutor** | Base · Unichain | [`0xf139CcC14C23c9CD1eeCaAAeF797C3d80B6cB8D8`](https://base.blockscout.com/address/0xf139CcC14C23c9CD1eeCaAAeF797C3d80B6cB8D8) (the same on [Unichain](https://unichain.blockscout.com/address/0xf139CcC14C23c9CD1eeCaAAeF797C3d80B6cB8D8)) |

The full book is [`mainnet.json`](packages/shared/addresses/mainnet.json).

### Testnet

All verified on Sourcify. One Watcher serves both action chains.

| Contract | Chain | Address |
|---|---|---|
| **Watcher** (the reactive contract) | Reactive Lasna (5318007) | [`0xfF2Cf14B3837F4F7639480115e71Ab746b1C343A`](https://lasna.reactscan.net/address/0xfF2Cf14B3837F4F7639480115e71Ab746b1C343A) |
| **Executor** | Base Sepolia (84532) | [`0x149F1d59DF38D4E90aBBfA7C3952233a0afb8258`](https://base-sepolia.blockscout.com/address/0x149F1d59DF38D4E90aBBfA7C3952233a0afb8258) |
| **Executor** | Unichain Sepolia (1301) | [`0xA683B48Fe94972467a5DB215A77f1d7b49a8eFF0`](https://unichain-sepolia.blockscout.com/address/0xA683B48Fe94972467a5DB215A77f1d7b49a8eFF0) |
| RuleBook · ActionBook · MoveBook (linked libraries, same on both chains) | Base · Unichain Sepolia | `0xb0994ede…d33e` · `0x8eb9ab22…369f` · `0x193b9493…5585` |
| PriceMover ("Move the price") | Base · Unichain Sepolia | [`0x9D69…9777`](https://base-sepolia.blockscout.com/address/0x9D69777eeFb0156E2Cc7FA989a3E22436A879777) · [`0x7F6F…Fe36`](https://unichain-sepolia.blockscout.com/address/0x7F6F3B0fB8A0F49bC33d2064f185036d1b89Fe36) |
| TestnetFunder (Try) | Base · Unichain Sepolia | [`0x04c8…719e`](https://base-sepolia.blockscout.com/address/0x04c89888F628174fBA6eFa8cF8F95ABC4998719e) · [`0x61eC…05fA`](https://unichain-sepolia.blockscout.com/address/0x61eC4263De7A7bFED39b48f795f80322D3E205fA) |
| DemoMover (a reactive contract that can move the demo pool on a cron; off) | Reactive Lasna | [`0x4173…FcF1`](https://lasna.reactscan.net/address/0x41733F33f00527Ffcb45F8C79185aDECF8d3FcF1) |

Earlier generations, which fired the rows above marked generation 2 and 3: Executors `0x221a99AA…4c91` (Base) and `0xa2085438…69B8` (Unichain) with Watcher `0x7350d6a5…0cb3`; Executors `0x87C4aA23…0945` (Base) and `0x681165Ef…4672` (Unichain) with Watcher `0x562997F3…3ec4`. The full book is [`testnet.json`](packages/shared/addresses/testnet.json).

## Code map

```
contracts/                 Foundry · solc 0.8.30 · via-IR
  src/Executor.sol         one per action chain: rules, budgets, the callback, pay(), owner actions
  src/Watcher.sol          the reactive contract on Lasna: mirror, subscriptions, react(), in-flight, cron
  src/Types.sol            triggers, actions, statuses, reasons, the rule's shape
  src/libraries/           RuleBook (save, edit, carry), ActionBook (act, swap, close), MoveBook (Move, Across, Rebalance), PositionLib (v4 liquidity)
  src/testnet/             PriceMover, TestnetFunder, DemoMover, AcrossProbe (the Across spike)
  test/Engine.t.sol        44 fork tests; 19 through Reactive's metered harness
  script/                  Deploy (action chain, Watcher), SeedTry, MigrateDemo, Scenario (live loops), proof.py
apps/web/                  Next.js 16 app: features/ per place (home, position, proof, status, settings, try), capabilities/ (conditions), lib/ (chain reads, wallet, indexer)
  src/mcp/                 the AI connector: /mcp endpoint, tools, card (MCP Apps), the mode switch
apps/bot/                  @TsuneniBot: one panel, picture cards, alerts and their settings (grammY, satori, Postgres)
apps/indexer/              Ponder 0.18.9: schema, handlers, the HTTP API
apps/baseline/             the polling bot and the paired latency measurement
apps/docs/                 the documentation site (Fumadocs, static export): docs.tsuneni…
packages/shared/           address book, ABIs, chain list, v4 math, latency data
```

**Read first:** [`Watcher.sol` `react`](contracts/src/Watcher.sol#L198) · [`Executor.sol` `execute`](contracts/src/Executor.sol#L383) · [`ActionBook.sol`](contracts/src/libraries/ActionBook.sol) · [`Engine.t.sol`](contracts/test/Engine.t.sol) · [`position-screen.tsx`](apps/web/src/features/position/position-screen.tsx) · [`proof-sheet.tsx`](apps/web/src/features/proof/proof-sheet.tsx) · [`apps/indexer/src/index.ts`](apps/indexer/src/index.ts)

### Run it locally

With no account at all:

```bash
git clone --recurse-submodules https://github.com/Blockchain-Oracle/tsuneni && cd tsuneni
cd contracts && forge build && forge test     # 44 tests on a Base Sepolia fork (public RPC)
```

The web app against the live Testnet indexer (Node 22, pnpm 11):

```bash
pnpm install
pnpm --filter @tsuneni/web dev                # http://localhost:3000
```

Without the Try settings below, Try says its faucet is down and offers public faucets; connecting your own wallet works. The indexer runs locally with `pnpm --filter @tsuneni/indexer dev` (an embedded database, public RPCs). Deploying contracts and firing live loops need a funded testnet key: see the scripts' headers.

| Variable | Turns on |
|---|---|
| `NEXT_PUBLIC_INDEXER_URL` | Point the app at another indexer (default: the live Testnet one) |
| `NEXT_PUBLIC_WC_PROJECT_ID` | WalletConnect wallets (phone wallets, the QR) |
| `TRY_DATABASE_URL` · `TRY_OPERATOR_KEY` | Try's funding queue and the funder's operator |
| `TRY_RESERVE_FLOOR` | Wallets' worth of reserve kept back from public Try |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` · `TURNSTILE_SECRET` | A bot check before funding (both or neither) |
| `PONDER_RPC_URL_84532` · `PONDER_RPC_URL_1301` · `PONDER_RPC_URL_5318007` | The indexer's RPCs |

## Honest limits

- **Mainnet is a beta.** The judged loop is Reactive Lasna with Base Sepolia and Unichain Sepolia. The Mainnet contracts are the same code, unaudited; the app says so on every page and asks for small amounts, and its Watcher reacts only to three ETH/USDC pools. Try, Move the price and the demo trader are Testnet only.
- **Rebalance runs on a schedule:** while one exists it keeps the Watcher's slow cron (about every 3 hours, plus every swap in its pool) alive, and each due check is a callback paid from the owner's gas budget, traded or not.
- **A next step is linked when its exit is saved:** the contract chains a step only to the exit saved in the same call, so **Add a next step** on an existing exit saves it again with the step, then deletes the old one (two signatures).
- **A registered cross-chain arrival can't be cancelled:** if the Move's save on the first chain never happens, its registration on the other chain lapses when it expires (30 days).
- **Test pools are thin.** In our test pools, your own position can be most of the liquidity, so a re-centre's or a one-token payout's price-limited swap can fill only part; the rest comes back to your wallet and the app says so.
- **The bot comparison is five pairs,** from generation 3's contracts; re-running it needs a bot Executor of the current generation.
- **The Watcher's own fuel is ours.** Each reaction cost about 0.05 lREACT on Lasna in our testing, paid from the Watcher's balance, which Status shows; users pay only the callback's gas on the action chain.
- **The app has its own helpers:** the Try funding route and the indexer. Neither takes part in a rule's loop: if both are down, rules still fire.
- **A test wallet's key lives unencrypted in the browser** that made it. It's for Testnet funds only, and the app says so.
- **The Watcher counts its ack timeout and backoff in Lasna blocks;** every timer on Base and Unichain uses timestamps.
- **One swap triggers at most four callbacks.** If a single swap crosses more rules than that, the rest act on the pool's next swap; they aren't queued. That's why **Protect all** covers up to four positions per price.
- **Add and Remove use both tokens.** Adding or taking out a part as one token would need a swap through Uniswap's router, which the app doesn't route; **Close** can pay out as one token.
- **The AI connector drafts four rule types.** Follow the price, Close at a price, Trailing close and Collect fees; orders, Move it and Keep a mix are set up in the app. A rule is signed in Tsuneni with your own wallet (or by an agent from the unsigned steps); signing inside the chat card needs a WalletConnect project, not set up yet.
- **The landing's live loop is pressed by our server**, from its own key, with a daily cap; the rule it sets off runs on-chain like any other.
- **The house float must stay funded.** A callback no user can pay for is paid from the Executor's float; if both the user's budget and the float were empty, the Executor would fall into debt at Reactive's proxy and its callbacks would stop until `coverDebt`. We fund the float and watch it.
- **A top-up doesn't re-check rules already past their trigger:** a rule skipped for an empty budget acts on the pool's next swap after you top up.
- **PnL is reconstructed from indexed liquidity changes,** each valued at its block's price: a re-centre inside one transaction, and fees collected outside a rule, make it approximate.

## Credits and licence

MIT ([LICENSE](LICENSE)). Built on [`reactive-lib-omni`](https://github.com/Reactive-Network/reactive-lib-omni) and `reactive-test-lib` (omni) by Reactive Network, used with the Reactive team's permission; Uniswap [v4-periphery](https://github.com/Uniswap/v4-periphery) and v4-core interfaces and libraries; Foundry's `forge-std`. The app uses Next.js, React, wagmi, RainbowKit, viem, TanStack Query, Radix UI, lightweight-charts and sonner; the indexer uses Ponder and Hono. Each under its own licence.
