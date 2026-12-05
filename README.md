<p align="center">
  <a href="https://tsuneni.xyz">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.png">
      <img src=".github/assets/banner-light.png" alt="Tsuneni. Your Uniswap rules, run on-chain in about a second. A 1.2 s median loop over 111 loops on record, and the proof sheet of a re-range 0.8 s after the swap: the swap, the Watcher's reaction on Reactive Lasna, the Executor's callback on Base Sepolia." width="100%">
    </picture>
  </a>
</p>

<h1 align="center">Tsuneni · 常に</h1>

<p align="center"><b>Your Uniswap rules, run on-chain in about a second.</b><br>Re-range, exit or move when the price says. No bot, and it never leaves your wallet.</p>

<p align="center">
  <b><a href="https://tsuneni.xyz">Open the app</a></b> ·
  <b><a href="#demo-video">Demo</a></b> ·
  <b><a href="https://docs.tsuneni.xyz">Docs</a></b> ·
  <b><a href="https://tsuneni.xyz/status">Live status and latency</a></b> ·
  <b><a href="https://tsuneni.xyz/explore/activity">Every Reactive action, live</a></b> ·
  <b><a href="#proof-on-testnet">Every proof hash</a></b> ·
  <b><a href="#contracts">Contracts</a></b>
</p>

**For Uniswap LPs and traders: set your own rules on a position (re-range, exit at a price, move it, collect or compound), and they run on-chain in about a second, with no bot, no backend and no operator holding your position.** A Reactive Network contract, the Watcher, watches every swap on the pools your rules depend on and decides inside `react()`. When a rule's trigger holds, Reactive calls back our Executor on Base Sepolia or Unichain Sepolia, which checks everything again on-chain and acts on the position while it stays in your wallet. Every action leaves three transactions you can open (the swap, Reactive's reaction, the callback), a median 1.2 s from end to end on Base Sepolia. Around the rules there's a web app for desktop and phone that you can try with nothing installed (it makes and funds a test wallet in your browser), with a trade ticket, copy trading, every Reactive action as it lands and a live status page; an AI connector for Claude, ChatGPT and other MCP apps; and a Telegram bot that tells you when a rule acts.

Built for the **Reactive Omni Buildathon** · track **Every Second Counts** ([how it meets the hackathon](#how-tsuneni-meets-the-hackathon)). *Tsuneni* (常に) is Japanese for "always".

## At a glance

| | |
|---|---|
| **What it is** | A rule engine for Uniswap v4 positions and tokens: one Reactive contract (the [Watcher](contracts/src/Watcher.sol)) decides, an [Executor](contracts/src/Executor.sol) on each chain acts, and a web app sets the rules, watches them and shows the proof |
| **Who it's for** | Uniswap LPs who don't want to babysit a range, and traders who want an exit, an order at a price or a wallet to copy, without running a bot |
| **Rules on-chain** | Follow the price (re-range) · close below, above, whichever comes first, trailing, or in steps · collect or compound fees · orders (take profit, stop loss, buy the dip or the pump, recurring) · keep a mix of two tokens · a trigger on another pool's price, even on the other chain, and a second pool that must agree · chained steps · Move to another pool, or to the other chain through Across, on a price or when the other pool earns more fees ([`Types.sol`](contracts/src/Types.sol#L13-L35)) · copy a wallet's positions and swaps ([`Copier.sol`](contracts/src/Copier.sol)) |
| **In the app** | Try with nothing installed · open a position with rules in one step · **Move the price** and watch a rule fire · Add rule, Move it and every rule's controls · Trade (order, swap, recurring, keep a mix) · Copy (LP and trader leaderboards, **Copy**) · Pools and Explore (every Reactive action, newest first) · Portfolio (positions, orders, copies, PnL) · Status · a proof sheet for every action ([`features/`](apps/web/src/features)) |
| **Away from the app** | An AI connector at `<app>/mcp` with 12 tools for Claude, ChatGPT, VS Code, Cursor and other MCP apps, answering with Tsuneni's own cards ([`src/mcp`](apps/web/src/mcp)) · [@TsuneniBot](https://t.me/TsuneniBot) on Telegram: picture cards, and an alert when a rule acts, skips or needs you ([`apps/bot`](apps/bot)) |
| **Where it runs** | Testnet (the judged loop): Reactive Lasna + Base Sepolia + Unichain Sepolia. Mainnet (live beta since 4 Dec 2026): Reactive mainnet + Base + Unichain, Robinhood Chain and Arbitrum since 5 Dec, and the hedge on Hyperliquid (HyperEVM), with every deploy transaction in [MAINNET.md](MAINNET.md). Every contract is verified on Sourcify ([addresses](#contracts)) |
| **Custody** | None. Positions stay in your wallet (approve-for-all on the PositionManager). The Executor holds your gas budget and any payout your wallet couldn't take (yours to claim), and a cross-chain Move's tokens pass through it within the action |
| **Safety** | The callback re-checks the rule's version, status and position, expiry, the gas price, the budget, the owner and their permission, price drift, the trigger (and a second pool's agreement) and the daily cap, and never reverts on a rule check ([`Executor.sol`](contracts/src/Executor.sol#L404-L533)) |
| **Speed** | Swap to callback: median **1.2 s**, p90 1.8 s over 79 loops on Base Sepolia; ≈ 2 s on Unichain Sepolia (it stamps whole seconds); a price on one chain acting on the other in 1.4–1.6 s; a followed wallet's trade to your copy, median 1.4 s ([measured](#latency)) |
| **Proof** | **131 Reactive loops on Testnet**, each with its origin, Reactive and callback transactions: 90 acted, 23 token orders found no liquidity within their slippage (the tokens went back), 17 skipped by an on-chain check, 1 action failed and was caught, no callback reverted; plus 20 copies. 20 of them [below](#proof-on-testnet), all in [PROOFS.md](PROOFS.md) |
| **Tests** | **100 Foundry tests** ([`contracts/test`](contracts/test)): 84 on a Base Sepolia fork, 48 of those through Reactive's metered test harness (swap, `react()`, callback, `pay()`). CI runs all of them on every push ([`ci.yml`](.github/workflows/ci.yml)) |
| **Size** | ≈ 6,900 lines of Solidity (+ 3,200 of tests), ≈ 51,000 of TypeScript in the web app (2,800 of them the UI kit), 4,200 in the indexer, 3,500 in the Telegram bot; first commit 1 Dec 2026 |
| **Try it** | [Open the app](https://tsuneni.xyz) → **Try it on Testnet** → **Try with a test wallet**, then **Open a position with rules**. Or press **Run it now** on the landing: no wallet, and the three transactions appear as they land |

**Reviewing with an AI assistant?** Give it this README and [`llms-full.txt`](https://docs.tsuneni.xyz/llms-full.txt), the whole documentation site as one text file ([`llms.txt`](https://docs.tsuneni.xyz/llms.txt) is the index). Every claim below links to the code that does it; [Everything Tsuneni does](#everything-tsuneni-does) and [Under the hood](#under-the-hood) are the full reference, and the [code map](#code-map) says where each piece lives.

## The problem

A Uniswap v3 or v4 position only earns while the price is inside its range, and the price doesn't wait. It drifts out overnight and the position stops earning. It runs through the level where you wanted out, and you're still in. Fees pile up uncollected.

So an LP does one of two things today:

1. **Watch it.** Set price alerts, open the Uniswap app when one fires, then remove the liquidity, swap to rebalance, and mint a new range by hand: three or four transactions, minutes after the move, if they're awake.
2. **Hand it to an automation service.** A bot polls the price from a server. When it decides, an operator key the service controls sends the transaction, often with the router and calldata it chose. Many services also take the position NFT into their own contract.

That second path stops short in three places:

- **A bot is a server.** It polls, so it acts a poll late. It goes down with its host, and its keys are a target: in November 2026, attackers who breached one LP automation service's backend redirected its users' automated orders and drained about $310k (the service is paying them back).
- **You trust an operator** with your position or with what it trades on your behalf.
- **The rules are theirs.** You pick from a menu per position; an exit on one pool's price that acts on another chain's position, or a step that starts when the last one is done, isn't on it.

## The idea

You write the rule; the chain runs it. A rule is saved on the Executor of the chain the position lives on, with a small gas budget in ETH. The Executor announces it, and one Reactive contract, the Watcher on Lasna, mirrors every rule and subscribes to the `Swap` events of every pool a rule depends on. Each swap reaches the Watcher's `react()`, which compares the new price with the nearest trigger it keeps for that pool. When one holds, it asks Reactive to call the Executor back. The Executor checks the rule again against the live pool and acts in one atomic self-call: it burns and re-mints the range, closes the position into your wallet, collects, swaps, or moves it. Then it acknowledges the outcome and pays Reactive from your budget.

Your job becomes setting the rule once. There's no bot to keep running, no backend to breach, and no one holding your position.

**The journey that proves it, on the live app ([open it](https://tsuneni.xyz)):**

1. **Try it on Testnet**, then **Try with a test wallet.** The app makes a test wallet in your browser and funds it on both test chains: ETH for gas, WETH, USDC and a gas budget.
2. **Open a position with rules.** One step: a WETH/USDC position around the price, with *Follow the price* and *Close at* a price below it, minted to your test wallet.
3. **Move the price.** Our PriceMover swaps the pool past your range's edge from its own reserve.
4. **Watch it fire, then see the proof.** On 2 Dec 2026, position #34597 on Base Sepolia was re-ranged into #34598 **800 ms** after the swap that crossed its edge:

| Leg | Chain | Transaction |
|---|---|---|
| The swap crossed the trigger | Base Sepolia | [`0xf380b368…ce5a`](https://base-sepolia.blockscout.com/tx/0xf380b3682fc0e5923b1e664c5c087cd765f64550afcac438b3406e49e4b3ce5a) |
| The Watcher reacted | Reactive Lasna | [`0x7f16151b…9dff`](https://lasna.reactscan.net/tx/0x7f16151b067f35e621f3b8a8aeb32154ca7a8682015e478bfb28df7e7a219dff) |
| The Executor re-ranged it, +800 ms | Base Sepolia | [`0xe31f799c…6dac`](https://base-sepolia.blockscout.com/tx/0xe31f799c5d58a01588f3dac290750bbbf399fbd176e35e798345e5b02ccf6dac) |

The new range is 2,115.4–2,349.6 USDC around a price of 2,233.9 (a test pool's own price). The rules moved to #34598, 0.0003 USDC + 0.0017 WETH that didn't fit went back to the wallet, and 0.0000064 ETH was charged to the rule's gas budget. The same proof opens in the app: [the proof sheet for this action](https://tsuneni.xyz/positions/v4/base/34598?action=84532-0xe31f799c5d58a01588f3dac290750bbbf399fbd176e35e798345e5b02ccf6dac).

## Demo video

<p align="center">
  <a href="https://tsuneni.xyz/demo">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset=".github/assets/demo-cover-dark.png">
      <img src=".github/assets/demo-cover-light.png" alt="Watch a rule fire, swap to callback: Tsuneni's proof sheet showing a re-range 800 ms after the swap" width="100%">
    </picture>
  </a>
</p>

**[Watch it on YouTube](https://youtu.be/_YBe7mXH_OA)** (2:40, narrated, with captions): an order placed live on Base Mainnet, then a rule acting about a second after its swap on Testnet, with its three transactions on their explorers.

The cover opens [`/demo`](https://tsuneni.xyz/demo), which plays the same film with chapters you can link to (`/demo?t=<seconds>`); under it, the live figures and the latest rules that acted, each with its three transactions ([`demo-screen.tsx`](apps/web/src/features/demo/demo-screen.tsx)). If YouTube can't play the film inside another site, the page plays a captioned walk-through instead (2:09, no sound, real screens of the live app and Reactive's explorer). To follow the proof yourself:

1. Open the app and press **Try it on Testnet**, then **Try with a test wallet**. Your test wallet is funded on both chains.
2. Press **Open a position with rules**, pick Base Sepolia or Unichain Sepolia, and open it.
3. On the position, press **Move the price** and send it past an edge.
4. When the rule acts, its activity row shows the latency; **See the proof** shows the three transactions.

## Screenshots

From the live app, on Testnet unless marked. Every screen and state is in the [docs](https://docs.tsuneni.xyz/docs/guide), with its captures.

<table>
<tr>
<td width="50%" valign="top"><a href="https://tsuneni.xyz"><img src="apps/docs/public/shots/wide/landing.webp" alt="Landing: the latest rule that fired, swap to action, with its three transactions" width="100%"></a><br><sub><b>Landing</b>: the latest rule that fired, swap to action, with its three transactions</sub></td>
<td width="50%" valign="top"><a href="https://tsuneni.xyz/trade"><img src="apps/docs/public/shots/wide/trade.webp" alt="Trade: an exchange-style ticket; a stop loss waits on-chain for your price, drawn on the chart" width="100%"></a><br><sub><b>Trade</b>: an exchange-style ticket; a stop loss waits on-chain for your price, drawn on the chart</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="https://tsuneni.xyz/portfolio"><img src="apps/docs/public/shots/wide/position.webp" alt="A position: three rules on watch, every level they act at drawn on the chart" width="100%"></a><br><sub><b>A position</b>: three rules on watch, every level they act at drawn on the chart</sub></td>
<td width="50%" valign="top"><a href="https://tsuneni.xyz/explore/activity"><img src="apps/docs/public/shots/wide/proof.webp" alt="The proof: the swap, the Watcher's reaction on Lasna and the callback on Base, 1.0 s apart" width="100%"></a><br><sub><b>The proof</b>: the swap, the Watcher's reaction on Lasna and the callback on Base, 1.0 s apart</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="https://tsuneni.xyz/positions/create"><img src="apps/docs/public/shots/wide/create-position.webp" alt="Pool: add liquidity one step at a time, with its rules" width="100%"></a><br><sub><b>Pool</b>: add liquidity one step at a time, with its rules</sub></td>
<td width="50%" valign="top"><a href="https://tsuneni.xyz/copy"><img src="apps/docs/public/shots/wide/leaders-traders.webp" alt="Copy: traders ranked over a window; copy one from its row" width="100%"></a><br><sub><b>Copy</b>: traders ranked over a window; copy one from its row</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="https://tsuneni.xyz/portfolio"><img src="apps/docs/public/shots/wide/portfolio.webp" alt="Portfolio: the demo wallet's positions, rules and value, open to anyone" width="100%"></a><br><sub><b>Portfolio</b>: the demo wallet's positions, rules and value, open to anyone</sub></td>
<td width="50%" valign="top"><a href="https://tsuneni.xyz/status"><img src="apps/docs/public/shots/wide/status.webp" alt="Status: the Watcher's fuel, every loop's latency beside a polling bot, every contract" width="100%"></a><br><sub><b>Status</b>: the Watcher's fuel, every loop's latency beside a polling bot, every contract</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="https://tsuneni.xyz"><img src="apps/docs/public/shots/wide/ask-plan.webp" alt="Ask Tsuneni: say it in words, get a plan to sign beside the page it's about" width="100%"></a><br><sub><b>Ask Tsuneni</b>: say it in words, get a plan to sign beside the page it's about</sub></td>
<td width="50%" valign="top"><a href="https://docs.tsuneni.xyz/docs/guide/ai"><img src="apps/docs/public/shots/wide/ai-positions.webp" alt="In Claude or ChatGPT: the MCP connector answers with Tsuneni's own cards" width="100%"></a><br><sub><b>In Claude or ChatGPT</b>: the MCP connector answers with Tsuneni's own cards</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="https://mainnet.tsuneni.xyz"><img src="apps/docs/public/shots/wide/landing-mainnet.webp" alt="Mainnet beta: the pools rules can watch on Base, Unichain, Robinhood Chain and Arbitrum" width="100%"></a><br><sub><b>Mainnet beta</b>: the pools rules can watch on Base, Unichain and Robinhood Chain</sub></td>
<td width="50%" valign="top"><a href="https://tsuneni.xyz"><img src="apps/docs/public/shots/wide/tour.webp" alt="First visit: a short tour on the real controls, skippable at every step" width="100%"></a><br><sub><b>First visit</b>: a short tour on the real controls, skippable at every step</sub></td>
</tr>
</table>

**On a phone** (designed for it, not squeezed):

<table>
<tr>
<td width="25%" valign="top"><img src="apps/docs/public/shots/phone/landing.webp" alt="On a phone: Landing" width="100%"><br><sub>Landing</sub></td>
<td width="25%" valign="top"><img src="apps/docs/public/shots/phone/trade.webp" alt="On a phone: Trade: the ticket first, its button at the bottom" width="100%"><br><sub>Trade: the ticket first, its button at the bottom</sub></td>
<td width="25%" valign="top"><img src="apps/docs/public/shots/phone/proof.webp" alt="On a phone: A proof" width="100%"><br><sub>A proof</sub></td>
<td width="25%" valign="top"><img src="apps/docs/public/shots/phone/rules.webp" alt="On a phone: Rules, each with its state" width="100%"><br><sub>Rules, each with its state</sub></td>
</tr>
</table>

## How it works

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/system-dark.png">
    <img src=".github/assets/system-light.png" alt="System: you save rules on the Executor; the Watcher on Reactive Lasna mirrors them and watches every swap; it calls the Executor back, which acts on the position in your wallet" width="100%">
  </picture>
</p>
<p align="center"><a href="https://docs.tsuneni.xyz/docs/how-it-works">Open the detailed map</a> · <a href=".github/diagrams/readme-system.mmd">Edit the Mermaid source</a></p>

One rule firing, from the swap to the callback:

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/loop-dark.png">
    <img src=".github/assets/loop-light.png" alt="Sequence: a swap crosses the rule's edge; the Watcher's react() requests a callback; the Executor re-checks and acts; it acknowledges and pay() charges the user's budget" width="100%">
  </picture>
</p>
<p align="center"><a href="https://docs.tsuneni.xyz/docs/how-it-works/watcher">Open the detailed map</a> · <a href=".github/diagrams/readme-loop.mmd">Edit the Mermaid source</a></p>

Copy trading has its own pair: a second Reactive contract, the **Copier**, watches the wallets people follow and calls back each chain's **CopyExecutor**, which copies the trade into the follower's wallet within their caps. It is separate from the Watcher on purpose: what a stranger can make a followed wallet emit can spend the Copier's fuel, never the fuel that runs stop-losses ([`Copier.sol`](contracts/src/Copier.sol#L1-L20)).

### Built on

| Piece | What it does here | Where |
|---|---|---|
| **Reactive Network (Omni)** · Lasna | The Watcher is a reactive contract: it subscribes to each Executor's events and each pool's `Swap`, keeps a mirror of every rule, decides in `react()`, and sends callbacks with a gas limit per action. Cron subscriptions only while something waits (wait times, ack timeouts, schedules). The Copier does the same for followed wallets | [`Watcher.sol`](contracts/src/Watcher.sol#L198-L366) · [`Copier.sol`](contracts/src/Copier.sol) |
| **`reactive-lib-omni`** | The system contract at `0x8888…8888`, `requestCallbackV_1_0`, subscriptions, `onlySystem` | [`contracts/lib`](contracts/lib) |
| **Reactive callback proxy** | Delivers the callback on Base and Unichain Sepolia, then calls the Executor's `pay()` | [`Executor.sol` `execute`](contracts/src/Executor.sol#L404-L429) · [`pay`](contracts/src/Executor.sol#L567-L591) |
| **`reactive-test-lib` (omni)** | The metered test harness: 48 tests run the whole loop through Reactive's real fee path | [`EngineBase.sol`](contracts/test/EngineBase.sol) |
| **Uniswap v4** · PoolManager, PositionManager, StateView | Pools, position NFTs (`modifyLiquidities`), the subscriber hooks that stop a position's rules when it's closed or sold, swaps through the Executor's own unlock | [`PositionLib.sol`](contracts/src/libraries/PositionLib.sol) · [`ActionBook.sol`](contracts/src/libraries/ActionBook.sol) |
| **Permit2** | One signature lets `openWithRules` pull both tokens; orders and copies pull through it | [`open-with-rules.ts`](apps/web/src/features/try/open-with-rules.ts) |
| **Universal Router** | The Copier reads a followed wallet's swap from its token legs to and from the PoolManager and the Universal Router | [`Copier.sol`](contracts/src/Copier.sol#L300-L310) |
| **Across** | Cross-chain Move: the Executor deposits for you (you're the depositor, so a refund comes back to you); the other chain's Executor receives the message and opens the position | [`MoveBook.sol`](contracts/src/libraries/MoveBook.sol#L169-L353) |
| **Base Sepolia · Unichain Sepolia** | The action chains, one Executor and one CopyExecutor each | [addresses](#contracts) |
| **Hyperliquid** · HyperEVM, HyperCore | Mainnet only, live since 5 Dec: a hedge that holds an ETH/USDC position's ETH short from your own HyperEVM account; the Watcher calls the HedgeExecutor on HyperEVM back like any action chain | [`contracts/src/hyper`](contracts/src/hyper) |

## Everything Tsuneni does

<details>
<summary><b>Rules</b>: every trigger and action the Executor and Watcher run</summary>

A rule is one trigger and one action on a position (or a token pair), with limits. Defined in [`Types.sol`](contracts/src/Types.sol#L13-L35); checked on save in [`RuleBook.sol`](contracts/src/libraries/RuleBook.sol#L104-L329).

| Trigger | Fires when |
|---|---|
| Out of range | The price leaves the position's range by the rule's buffer |
| Below · Above · Whichever first | The price crosses a level (an exit's stop-loss, take-profit, or both: one cancels the other) |
| Trailing | The price turns back a set distance from the best it reached since the rule started |
| Schedule | An interval passes (at least 60 s); for fees, recurring orders and Keep a mix |
| Fees | Checked on an interval: another pool of the same pair earned more fees for its wait (a Move's trigger) |

| Action | Does | In the app |
|---|---|---|
| Re-range (Follow the price) | Burns and re-mints the same width centred on the price with one swap, or beside the price with no swap; carries every rule to the new position | Add rule |
| Close at a price | Closes the position into your wallet as both tokens or one (a failed swap still pays out both); in one go, or in steps where each step takes its share and the last closes it | Add rule (and Trailing close, a next step, another pool's price on either chain); **Protect every position** puts one on up to four positions across both chains, all watching one price ([`protect-all.tsx`](apps/web/src/features/position/protect-all.tsx)) |
| Collect · Compound | Fees to your wallet, or back into the position, above a minimum worth acting on | Add rule → Collect fees; by hand too: **Manage → Compound fees** |
| Order (Swap) | Sells a token for the pool's other token at a price, up to a limit, pulled through Permit2 | Trade → Order, a token page's Order rail, or an exit's next step |
| Move it | To another pool on the same chain, or to the other chain through Across, where it opens just beside the price from the one token that arrived (no swap); on a price, or when the other pool earns more fees | Add rule → Move it ([`move-rule-dialog.tsx`](apps/web/src/features/position/move-rule-dialog.tsx)) |
| Keep a mix (Rebalance) | Keeps the wallet's two tokens at a target share of value, within a drift band, up to a cap per token | Trade → Keep a mix |
| Copy (a position or a swap) | Opens the followed wallet's range in your pool and closes it when they do, or trades a share of their swap | Copy → **Copy** (see the next section) |

**On every rule:** a trigger pool that can differ from the action's pool, on the same or the other chain (a price trigger); a second pool of the same pair that must agree within a set distance, so one thin pool pushed alone doesn't act ([`Executor.sol`](contracts/src/Executor.sol#L526-L531)); a *next* step that starts when this one is done (chained rules); a wait time the trigger must hold (60 s for Follow the price added with Add rule, at most a day); a gas-price ceiling; a daily cap for rules that act more than once (default 6); an expiry; slippage; the most the price may drift between the Watcher seeing it and the Executor acting.

**Outcomes** are acknowledged with one of 43 reasons, from "rule changed" to "the second pool didn't agree" ([`Types.sol`](contracts/src/Types.sol#L109-L158)), and every outcome reaches the app's activity list and proof sheet. A token order that finds no liquidity within its slippage gives the tokens back, and every surface calls it **Not filled** ([`rules.ts`](apps/web/src/lib/rules.ts)).

</details>

<details>
<summary><b>Copy a wallet</b>: follow an LP's positions or a trader's swaps, inside your own caps</summary>

The Copier on Lasna mirrors every follow from the CopyExecutors and, while a wallet has a live follow, watches its position mints and closes and its token legs. Each becomes one callback per follow to the follower's CopyExecutor, which checks everything again on-chain ([`Copier.sol`](contracts/src/Copier.sol) · [`CopyExecutor.sol`](contracts/src/CopyExecutor.sol) · [`CopyBook.sol`](contracts/src/libraries/CopyBook.sol)).

| Piece | What it does | Where |
|---|---|---|
| Leaders (`/copy`) | **LPs** ranked by PnL to date, **Traders** by a window's markout (24h, 7d, 30d, all), each with **Copy** | [`leaders-screen.tsx`](apps/web/src/features/leaders/leaders-screen.tsx) · indexer [`/leaders`](apps/indexer/src/api/leaders.ts) |
| Follow | Five steps (What · Where · Size · Protect · Sign): their positions, their swaps or both; a cap per token; 7, 30 or 90 days; protection on each copy (Follow the price, or Close at a price; stop and target for swaps) | [`follow-dialog.tsx`](apps/web/src/features/follow/follow-dialog.tsx) |
| Copying (Portfolio tab) | Each follow with its copies and its budget per chain; Pause, Edit, Stop | [`following-tab.tsx`](apps/web/src/features/follow/following-tab.tsx) |
| Make it trade (Testnet) | On the demo trader's page, one press makes it trade, so your copy lands within seconds | [`demo-trade.tsx`](apps/web/src/features/follow/demo-trade.tsx) · [`server/demo-trade.ts`](apps/web/src/server/demo-trade.ts) |
| Bounds | At most 4 callbacks and 16 followers visited per reaction (the rest waits in a queue), 64 followers per leader, chain and kind; 60 reactions a day per leader and 1,000 in all; below 0.5 lREACT of fuel it stops copying and rules keep running | [`Copier.sol`](contracts/src/Copier.sol#L33-L65) |
| Limits on the follower's side | 32 live follows per wallet; a swap can be copied from the other chain, a position only on its own chain | [`CopyExecutor.sol`](contracts/src/CopyExecutor.sol#L66) · [`#L206-L210`](contracts/src/CopyExecutor.sol#L206-L210) |

</details>

<details>
<summary><b>Try</b>: a funded test wallet in your browser, nothing to install</summary>

| Step | What happens | Where |
|---|---|---|
| Make | A private key generated in your browser and kept there (`localStorage`); signing is local, so there are no pop-ups | [`test-wallet.ts`](apps/web/src/lib/test-wallet.ts) |
| Fund | Per chain: 0.0003 ETH for gas, 0.0012 WETH, 4 USDC and a 0.0002 ETH gas budget, topped up when a line runs low | [`modes/try.ts`](apps/web/src/modes/try.ts#L7-L12) |
| Queue | One funding wallet per chain sends batches of 10 through our TestnetFunder contract, from a Postgres queue, so visitors arriving together never collide | [`server/try/funding.ts`](apps/web/src/server/try/funding.ts) · [`TestnetFunder.sol`](contracts/src/testnet/TestnetFunder.sol) |
| Limits | A human check before funding; 3 top-ups a day per chain per wallet; 25 new wallets a day per IP; a reserve kept back for a judge link (10 wallets, until 20 Dec) | [`modes/try.ts`](apps/web/src/modes/try.ts#L14-L28) · [`api/try/fund`](apps/web/src/app/api/try/fund/route.ts) |
| Open | One transaction after approvals: mint in your wallet, save the rules, top up the budget (`openWithRules`) | [`open-preset.tsx`](apps/web/src/features/try/open-preset.tsx) |
| Move the price | PriceMover swaps the test pool to a target from its own reserve; the dialog dry-runs every target first and marks the ones its reserve can't reach | [`move-price.tsx`](apps/web/src/features/position/move-price.tsx) · [`PriceMover.sol`](contracts/src/testnet/PriceMover.sol) |
| Keep the key | Export it, use one from another browser, or Start over (stops your rules, returns your budgets, forgets the key); **Keep it** moves a test wallet's positions and budget to your own wallet | [`test-wallet-section.tsx`](apps/web/src/features/settings/test-wallet-section.tsx) · [`keep-it.tsx`](apps/web/src/features/try/keep-it.tsx) |

The funding route is an onboarding helper on Testnet only; it never takes part in a rule's loop.

</details>

<details>
<summary><b>The web app</b>: every place and what you can do there</summary>

Next.js 16, wagmi 2 + RainbowKit, TanStack Query, viem. Light and dark, phone and desktop. One app serves both modes: Testnet, and Mainnet at [`?mode=mainnet`](https://tsuneni.xyz/?mode=mainnet).

| Place | What you do | Where |
|---|---|---|
| `/` | **Try it on Testnet** · **Watch the demo wallet** · **Connect your own** · the live loop: **Run it now** moves a test pool's price, and the card shows the swap, Reactive's reaction and the rule acting as they land · the chains it runs on | [`ways-in.tsx`](apps/web/src/features/home/ways-in.tsx) · [`live-loop.tsx`](apps/web/src/features/home/live-loop.tsx) · [`chain-row.tsx`](apps/web/src/features/home/chain-row.tsx) |
| First visit | A short walkthrough on the landing, Trade and a position, shown once per page and skippable at every step (✕, Esc or a click outside): coach marks on the real controls, from where to start with no wallet to the ticket's price, its amount and its button. A visit that came for something (a proof link, a plan) is never interrupted. **Take the tour** in the logo menu or search plays it again | [`tour.tsx`](apps/web/src/features/tour/tour.tsx#L1-L6) |
| `/trade` | One ticket for acting on a price (`/swap` and `/limit` open its tabs): **Order** (Buy or Sell; take profit, stop loss, both, buy the dip or the pump; at a fixed price or trailing; a buy that protects what it bought; another pool's price as the trigger, on either chain; ends in 7, 30 or 90 days), **Swap** (a quote every 4 s, one Permit2 signature), **Recurring** buys and sells, **Keep a mix**; the pair's chart with every live rule drawn and the level you're typing, your orders and the pool's trades under it | [`trade-screen.tsx`](apps/web/src/features/trade/trade-screen.tsx) · [`order-form.tsx`](apps/web/src/features/trade/order-form.tsx) |
| `/copy` | Leaders and **Copy** (see Copy a wallet) | [`leaders-screen.tsx`](apps/web/src/features/leaders/leaders-screen.tsx) |
| `/portfolio/[address]` | Tabs: Positions (how many are out of range), Orders, Copying, Tokens, Activity (All, Rules acted, Didn't act, Yours), Trades; the wallet's PnL chart and its place on the board; **New** (Position with rules, Order at a price, Keep a mix, Protect every position); your Uniswap v3 positions with **Move to v4**; **Collect all**; **Keep it**. Any address opens read-only | [`account-screen.tsx`](apps/web/src/features/home/account-screen.tsx) · [`wallet-pnl.tsx`](apps/web/src/features/leaders/wallet-pnl.tsx) · [`move-from-v3.tsx`](apps/web/src/features/v3/move-from-v3.tsx) |
| `/positions/v4/[chain]/[id]` | Price chart with the range and every rule's trigger, value, fees, PnL across re-ranges, share of the pool, rules with their state (and any next step), activity including your own liquidity changes; **Add rule**, **Manage** (add liquidity, remove part, collect, re-centre, close as both tokens or one), **Move the price**; a re-ranged position points to its successor | [`position-screen.tsx`](apps/web/src/features/position/position-screen.tsx) · [`add-rule-dialog.tsx`](apps/web/src/features/position/add-rule/add-rule-dialog.tsx) |
| Rule card menu | Pause · Resume · Act now · Retry now · Edit · Duplicate · Renew (a rule that stopped acting, expired or isn't watched; its card says why) · Add a next step · Resend to the Watcher · Delete | [`rule-controls.tsx`](apps/web/src/features/position/rule-controls.tsx) |
| Proof sheet (`?action=`) | The swap, the Watcher's reaction and the callback with their hashes and times, what came back to the wallet, what was charged, gas used | [`proof-sheet.tsx`](apps/web/src/features/proof/proof-sheet.tsx) |
| `/explore` | Tabs: Tokens, Pools, Transactions and **Activity** (every Reactive action newest first, each with its proof and three explorer links), under the rules acting now. A pool's page: price, TVL, volume, fees and fee APR, liquidity by price, an order book and a trades panel, open positions and the rules watching it, and **Add liquidity** (range presets, both tokens or one, Follow the price and a close, one `openWithRules`) | [`explore-screen.tsx`](apps/web/src/features/explore/explore-screen.tsx) · [`activity-table.tsx`](apps/web/src/features/explore/activity-table.tsx) · [`pool-screen.tsx`](apps/web/src/features/pools/pool-screen.tsx) · [`create-position.tsx`](apps/web/src/features/pools/create-position.tsx) |
| `/explore/tokens/[chain]/[token]` | A token's balance and worth, its price with your orders' levels, the orders that trade it, its Permit2 status, Wrap / Unwrap, and the Order ticket in its rail | [`token-screen.tsx`](apps/web/src/features/tokens/token-screen.tsx) |
| Shell | The header's **Live** chip (the latest action and its latency, today's count, the median, what's watching; it opens Activity and Status) · ⌘K (places, your positions, rules and pools, any address or position id) · the wallet drawer (what your rules did, each opening its proof, and a toast as each lands) | [`live-chip.tsx`](apps/web/src/components/shell/live-chip.tsx) · [`command-palette.tsx`](apps/web/src/features/palette/command-palette.tsx) · [`account-drawer.tsx`](apps/web/src/components/shell/account-drawer.tsx) |
| `/status` | What runs your rules (the index, the Watcher's fuel in reactions left, the Executors, the median of every loop) · how fast against a polling bot, by route · the latest reactions · what it watches · every contract with its verified source · on Testnet, the Try and price-mover reserves | [`status-screen.tsx`](apps/web/src/features/status/status-screen.tsx) |
| `/ai` | Add the connector to Claude, ChatGPT, VS Code, Cursor, Goose, Claude Code, Codex or Gemini CLI | [`ai-screen.tsx`](apps/web/src/features/ai/ai-screen.tsx) |
| `/settings` | The test wallet (address with QR, today's top-ups, **Send**, export, import, start over, **Keep it**); every Executor's permission (revoke), Permit2 allowances (revoke each, or all), one-position approvals, gas budget (≈ actions left, top up, withdraw) and payout held for you (claim), current and earlier; **Leave cleanly** (stop every rule, take every budget back, revoke every permission); Telegram; theme; mode | [`settings-screen.tsx`](apps/web/src/features/settings/settings-screen.tsx) · [`permissions-section.tsx`](apps/web/src/features/settings/permissions-section.tsx) |
| `/demo` · `/pitch` | The narrated film from YouTube with its chapters (a captioned walk-through whenever YouTube can't play it in an embed), the live figures, the latest rules that acted with their three transactions, and every way in; the case in ten sections, with live numbers | [`demo-screen.tsx`](apps/web/src/features/demo/demo-screen.tsx) · [`pitch-screen.tsx`](apps/web/src/features/pitch/pitch-screen.tsx) |

Every "can't" in the app comes from one table of conditions with its own wording and the fix it links to ([`conditions.ts`](apps/web/src/capabilities/conditions.ts)).

</details>

<details>
<summary><b>Ask Tsuneni</b>: say what you want; it drafts the rules for you to sign</summary>

An assistant in the app's header (**Ask**) that turns what you type or say into a plan: an order, a recurring buy or sell, Keep a mix, protection for a position (keep in range, exit, trailing, fees) or a copy, on Base or Unichain. Each plan is replayed over the last 30 days of ETH prices and checked against the deployed Executor before it opens for you to sign in your own wallet ([`src/agent`](apps/web/src/agent) · [`features/agent`](apps/web/src/features/agent) · [`steps.ts`](apps/web/src/agent/steps.ts)). Voice runs over WebRTC, with a face that shows when it's listening, thinking or speaking ([`voice-orb.tsx`](apps/web/src/features/agent/voice-orb.tsx)).

It needs an OpenAI key on the server. Without one, as on the live app today, the panel says it's offline and each starter question opens its ticket already filled in. Limits: 40 questions an hour per IP, a daily spending cap, and 10 voice minutes a day ([`limits.ts`](apps/web/src/server/agent/limits.ts)). Every plan kind can be checked with no model and no wallet: `scripts/check-plan.ts` simulates each save on the deployed Executors and sends nothing ([`check-plan.ts`](apps/web/scripts/check-plan.ts)).

</details>

<details>
<summary><b>In your AI app and on Telegram</b>: the same rules and proof, away from the app</summary>

**The AI connector** is an MCP server inside the web app: `https://tsuneni.xyz/mcp` (streamable HTTP, stateless, no sign-in). The app's [`/ai`](https://tsuneni.xyz/ai) page adds it to your client ([`server.ts`](apps/web/src/mcp/server.ts)).

| Tool | Answers with |
|---|---|
| `tsuneni_positions` · `tsuneni_position` | A wallet's open positions on both chains with each rule in the app's words, or one position's rules and latest actions, each with the swap, Reactive's reaction, the callback and the latency (the demo wallet, labelled, when no address is given) |
| `tsuneni_set_rule` | Follow the price (optionally with a stop-loss), Close at a price, Trailing close or Collect fees, checked like Add rule, read back in words, with a link that opens Add rule filled in; with `owner`, the unsigned transactions (simulated from the owner) |
| `tsuneni_plan` | A plan like Ask Tsuneni's (orders, recurring, Keep a mix, protection, copies) as a link that opens it in the app to sign |
| `tsuneni_rules` · `tsuneni_activity` | A wallet's rules and orders; what they did, each with its proof |
| `tsuneni_leaders` · `tsuneni_leader` · `tsuneni_copying` | The LP and trader boards; one leader's record; a wallet's follows (`tsuneni_following` still answers, as the old name) |
| `tsuneni_live_loop` | Testnet: the live loop's state; the card's **Run it now** presses it from the person's own browser |
| `tsuneni_why_omni` | Measured latency, the polling bot beside it, and the 30-day price replay |

Answers come as one MCP Apps card in Tsuneni's own theme, with a **Testnet / Mainnet** switch that asks the other mode's connector ([`card.tsx`](apps/web/src/mcp/card/card.tsx) · [`forward.ts`](apps/web/src/mcp/forward.ts)). Where the host lets a browser wallet reach the card (a desktop wallet extension on some hosts), a drafted rule can be signed right in the card; otherwise it opens in Tsuneni ([`card.tsx`](apps/web/src/mcp/card/card.tsx#L649-L652)). Text-only clients get the same facts as plain lines ([`text.ts`](apps/web/src/mcp/text.ts)). Nothing on the server signs or holds a key.

**Telegram** is [@TsuneniBot](https://t.me/TsuneniBot), its own small service ([`apps/bot`](apps/bot), grammY and satori): **Settings → Telegram** makes a one-time link, or send it any address, or watch the demo wallet. It keeps one pinned panel, edited in place as you tap, each screen a picture card with the same numbers in its caption: Home, Positions, a position (its 7-day price against its range with every trigger drawn), Rules (each with its next trigger and its gas budget in actions left), Activity, Leaders, Wallets, Settings and Status. Alerts come when a rule acts (with the swap, Reactive's reaction and the callback), skips, needs you, or a gas budget runs low, when a copy lands, when a position leaves its range or nears an edge or trigger, and as a daily summary; quiet hours, mute, and a PnL card to share ([`panels.ts`](apps/bot/src/panels.ts) · [`alerts.ts`](apps/bot/src/alerts.ts) · [`cards.ts`](apps/bot/src/render/cards.ts)). It reads only public data and can't sign: rules run without it.

</details>

<details>
<summary><b>Mainnet</b>: the live beta, and what switches on next</summary>

Deployed on 4 Dec 2026: the Watcher and the Copier on Reactive mainnet, and an Executor and a CopyExecutor at the same addresses on Base and Unichain, the same code as Testnet's generation 5 ([MAINNET.md](MAINNET.md), [`mainnet.json`](packages/shared/addresses/mainnet.json)). Robinhood Chain and Arbitrum joined on 5 Dec with the same contracts at the same addresses and three pools each: ETH/USDG, ETH/NVDA and SPY/USDG on Robinhood Chain (two of them stock tokens), ETH/USDC 0.05% and 0.30% and WBTC/USDC on Arbitrum. The Watcher reacts only to an allowlist of those nine pools, so a stranger can't make it pay for reactions on a pool nobody here uses ([`Watcher.sol` `allowPool`](contracts/src/Watcher.sol#L796-L807)). The app runs it at [`?mode=mainnet`](https://tsuneni.xyz/?mode=mainnet), with its own indexer. Copies can't run there yet: every Mainnet pool is native ETH, and a copy pulls both tokens through Permit2, so the CopyExecutor refuses it and the Copy dialog says so ([`CopyExecutor.sol`](contracts/src/CopyExecutor.sol#L232)).

A chain joins every picker, the landing's networks and the Mainnet indexer once its Executor's address is in the book ([`modes/mainnet.ts`](apps/web/src/modes/mainnet.ts), [`deployments.ts`](apps/indexer/src/deployments.ts)); that is how Robinhood Chain and Arbitrum switched on. Robinhood Chain's stock tokens aren't offered to US persons, so the app asks once before the first signature there ([`non-us.ts`](apps/web/src/lib/non-us.ts)). Cross-chain Move stays between Base and Unichain.

**A hedge on Hyperliquid (Mainnet only).** An ETH/USDC position holds more ETH the further ETH falls. The hedge holds that ETH short on Hyperliquid's ETH perp, from your own account, and the same Watcher adjusts it about a second after a swap moves the pool's price out of its band ([`contracts/src/hyper`](contracts/src/hyper), [how it works](https://docs.tsuneni.xyz/docs/guide/hedge)):

| Piece | What it does | Where |
|---|---|---|
| Your account | A contract only you control holds your Hyperliquid balance and short. Tsuneni's operator can place one kind of order: immediate-or-cancel, on a perp you allowed, within 3% of the mark, and growing the short only under your cap and at least 10 s after the last growing order. Only you can withdraw, close, change the cap or switch it off | [`HyperAccount.sol`](contracts/src/hyper/HyperAccount.sol#L61-L81) |
| The hedge Executor | Works out the ETH the position holds at the new price, reads the short as Hyperliquid has it, orders the difference, then re-centres the band. It rides the Watcher as an ordinary rule (whichever-first band, re-announced after each run); no hedge starts before HyperCore knows the account | [`HedgeExecutor.sol`](contracts/src/hyper/HedgeExecutor.sol#L140-L196) · [`#L384-L398`](contracts/src/hyper/HedgeExecutor.sol#L384-L398) |
| The ticket | On your own position's page, under its rules: Account · Margin · Short, the size in dollars or ETH, margin with leverage and the liquidation price; it adjusts at most once a minute, 96 times a day | [`features/hedge`](apps/web/src/features/hedge) |

Status: live on Mainnet since 5 Dec, with 16 tests in [`Hedge.t.sol`](contracts/test/Hedge.t.sol). The HedgeExecutor is [`0x969A396693942fDE1aed9581EFedeb3f7518a7E9`](https://hyperevmscan.io/address/0x969A396693942fDE1aed9581EFedeb3f7518a7E9) on HyperEVM, verified, and the Watcher added HyperEVM as a chain it calls back ([MAINNET.md](MAINNET.md), rows 50–54). It shows on a Mainnet position's page ([`hedge.ts`](apps/web/src/features/hedge/hedge.ts)), never on Testnet.

</details>

<details>
<summary><b>The indexer</b>: history and latency, read-only, never in the loop</summary>

Ponder 0.18.9 indexes our contracts (the Executors, Watcher, CopyExecutors, Copier, PriceMovers and funders), our pools' swaps and liquidity, and the PositionManager's transfers, into Postgres ([`ponder.schema.ts`](apps/indexer/ponder.schema.ts): 24 tables). One deployment per mode: [indexer.tsuneni.xyz](https://indexer.tsuneni.xyz/latency) and [indexer-mainnet.tsuneni.xyz](https://indexer-mainnet.tsuneni.xyz/status). 25 routes ([`src/api/index.ts`](apps/indexer/src/api/index.ts), [the reference](https://docs.tsuneni.xyz/docs/build/indexer-api)); the ones the README leans on:

| Route | Returns |
|---|---|
| `/latency` | Median, p90, min, max and the spread per half second per route, from completed proofs, plus the bot comparison |
| `/proofs` · `/proof/:chainId/:requestId` | Every loop's three legs; one action's legs with explorer links |
| `/activity` | Every Reactive action newest first (100 a page), each with its proof and rule; its first page adds the live figures (wallets with a rule, rules watching, actions today and in all, median and p90) |
| `/copy-proofs` | Every copy's three legs |
| `/leaders` · `/wallet/:address/pnl` · `/wallet/:address/trades` | The LP and trader boards; one wallet's PnL over time; its trades |
| `/pools` · `/pool/:chainId/:poolId` | Every pool we watch with TVL, volume, fees and the rules watching it; one pool in depth |
| `/account/:address` · `/position/:chainId/:tokenId` · `/action/:id` | What the app's pages read |
| `/watcher` | The Watcher's lREACT balance, debt and paused state, read from Lasna |

Latency per action is the callback's block time minus the origin's block time ([`index.ts`](apps/indexer/src/index.ts#L40-L49)): milliseconds on Base Sepolia (`timestampMs`), whole seconds on Unichain Sepolia. A watchdog restarts the indexer when a chain's head stops moving ([`watchdog.ts`](apps/indexer/src/api/watchdog.ts)).

</details>

## Under the hood

<details>
<summary><b>A callback can't be tricked into acting</b>: the Executor's checks</summary>

`execute` accepts only the callback proxy, and only for the Watcher's ID; any other ID is rejected without an ack ([`Executor.sol`](contracts/src/Executor.sol#L404-L419)). Then, in order, each check ends in an acknowledged skip, never a revert, so Reactive is paid and the Watcher hears why: a repeat request · the Executor paused · the rule's version changed since the Watcher saw it · its status · the position it's bound to · expiry (by timestamp) · the gas price above the rule's ceiling · a budget below the worst-case fee · the position's owner and its approval · price drift since the Watcher's tick · the trigger still holding (and the interval, and a second pool's agreement) · the daily cap ([`Executor.sol`](contracts/src/Executor.sol#L420-L533)). The action then runs as one self-call inside `try`, with gas held back for the ack.

A position that was sold or closed elsewhere stops its rules at once: the Executor subscribes to each position on the PositionManager and hears `notifyUnsubscribe` and `notifyBurn` ([`Executor.sol`](contracts/src/Executor.sol#L628-L643)).

</details>

<details>
<summary><b>Each callback pays for itself, and the Executor never falls into debt</b></summary>

Reactive's proxy charges the destination after the call, through `pay()`, and any debt stops delivery. The Executor implements `IPayer` itself: the user whose rule is running is held in transient storage, and `pay()` charges that user's budget, under the proxy's gas cap ([`Executor.sol`](contracts/src/Executor.sol#L567-L591)). A shortfall comes from a house float and is recorded as owed by that user, never taken from anyone else's budget ([test](contracts/test/Engine.t.sol)). A skip once the rule is known is charged to its owner like a run; a repeat request or a paused Executor's skip is paid from the float. Anyone can call `coverDebt` ([`Executor.sol`](contracts/src/Executor.sol#L594-L601)).

</details>

<details>
<summary><b>The Watcher stays inside a reaction's gas</b>: how it decides on every swap</summary>

| Kept | How | Where |
|---|---|---|
| Most swaps cost almost nothing | Each pool keeps a quiet band between its nearest lower and upper trigger; a swap inside it returns early | [`Watcher.sol`](contracts/src/Watcher.sol#L288-L303) |
| Exits go first | Two passes per reaction, exits first; an exit locks its position so nothing jumps ahead | [`Watcher.sol`](contracts/src/Watcher.sol#L307-L366) |
| Bounded work | At most 4 callbacks per reaction, 24 rules per pool (a full pool crossed at once measured under Reactive's 900k reaction cap) | [`Watcher.sol`](contracts/src/Watcher.sol#L36-L37) |
| One request at a time | One in flight per rule and per position, cleared by the Executor's ack; a timeout on Cron100 | [`Watcher.sol`](contracts/src/Watcher.sol#L526-L549) · [ack](contracts/src/Watcher.sol#L385-L428) · [timeout](contracts/src/Watcher.sol#L450-L467) |
| Failures back off | Exponential backoff, and a rule stops after 3 failed attempts until it's edited or renewed (a stop-loss keeps retrying while it holds); the app reads it as **Stopped acting**, with Renew | [`Watcher.sol`](contracts/src/Watcher.sol#L526-L538) · [`#L177-L179`](contracts/src/Watcher.sol#L177-L179) |
| Gas per action | Re-range 1.3M, exit 0.9M, collect 0.7M, compound 0.9M, order 0.7M, move 1.3M, rebalance 0.7M | [`Watcher.sol`](contracts/src/Watcher.sol#L183-L189) |
| Already past the trigger | A rule saved when the price is already past its trigger acts at once, without waiting for a swap | [`Watcher.sol`](contracts/src/Watcher.sol#L212-L286) |
| Cron only while needed | Cron10 for wait times, Cron100 for ack timeouts, Cron1000 for schedules, each subscribed only while it has work | [`Watcher.sol`](contracts/src/Watcher.sol#L721-L746) |

</details>

<details>
<summary><b>Positions stay yours, through every re-range</b></summary>

New positions are minted to the owner, never to the Executor; the Executor only holds approve-for-all. A re-range mints a new token ID, so the same callback moves every rule to the new ID and emits `Lineage(old, new)`, which the app uses to show one PnL across re-ranges and to send an old link to its successor ([`RuleBook.sol`](contracts/src/libraries/RuleBook.sol#L492-L531)). Swaps are bounded by a price limit (slippage) and the rule's drift; nothing uses a caller-chosen router or calldata.

</details>

<details>
<summary><b>Cross-chain Move through Across</b></summary>

On the origin chain the Executor checks the route's limit, burns the position, swaps everything into the bridge token and deposits on Across with **you as the depositor**, so an unfilled deposit is refunded to you. The message names the move, the owner and the price seen. On the other chain, the Executor accepts the message only from the SpokePool, checks the owner, token, minimum and expiry, and opens the position just beside the price from the token that arrived (one-sided, no swap); the rules you registered there become active on it. Any mismatch, or a failed open, sends the tokens to your wallet ([`MoveBook.sol`](contracts/src/libraries/MoveBook.sol#L169-L353)).

</details>

<details>
<summary><b>App writes give the Executor's caught calls room</b></summary>

The Executor catches some calls (subscribing to a new position, a payout's swap, Act now's action). A wallet's gas estimate is the least gas at which the outer call doesn't revert, so a caught call can quietly run out. Every app write to the Executor uses the estimate plus headroom, with a floor of the Watcher's own gas for Act now ([`wagmi.ts`](apps/web/src/lib/wagmi.ts)).

</details>

## How Tsuneni meets the hackathon

The track, verbatim: *"Low-latency DeFi on Unichain Sepolia or Base Sepolia. Build reactive contracts for liquidity where reaction time matters. … Every loop runs from an event, through Reactive, to a callback, and every second in it counts."*

| Requirement or criterion (verbatim) | How Tsuneni meets it | Check it |
|---|---|---|
| "**Execution:** Does it run? We want to see the reactive transactions and the callbacks they trigger on-chain." | 131 loops on Testnet, every rule type, each with its origin, Reactive and callback transactions, on-chain and in the app; plus 20 copies | [Proof on Testnet](#proof-on-testnet) · [Explore → Activity](https://tsuneni.xyz/explore/activity) |
| "**Integration:** Does the reactive contract do real work, or is it bolted on?" | The Watcher *is* the rule engine: it mirrors every rule, subscribes per pool, decides in `react()`, and keeps in-flight state, timeouts, backoff and auto-pause. Nothing off-chain decides | [`Watcher.sol`](contracts/src/Watcher.sol#L198-L366) |
| "**Usefulness:** Does it solve a problem real users have?" | An LP's out-of-range, exit and fee chores and a trader's orders, without a bot, a backend or custody; live on Mainnet as a beta | [The problem](#the-problem) · [Mainnet](#contracts) |
| "**Craft:** Readable code, a working demo, and documentation someone else could follow." | A live app anyone can try with nothing installed, a docs site with captures of every screen, 100 focused contract tests, and this README with every claim linked to its code | [Open the app](https://tsuneni.xyz) · [Docs](https://docs.tsuneni.xyz) · [code map](#code-map) |
| "A working prototype or clear technical demo on Unichain Sepolia, Base Sepolia, or both" | Both, plus triggers and Moves across them | [Contracts](#contracts) |
| "Latency numbers measured across the full loop, showing why the idea needs Reactive Omni" | Swap block time to callback block time, per action, from real transactions; beside a bot polling every second; a 30-day replay of 1-second ETH prices showing what the seconds are worth to a stop-loss; one press on the landing fires a live loop | [Latency](#latency) · [Why it needs Omni](#why-it-needs-omni) · [Status](https://tsuneni.xyz/status) |
| "Repositories need to be public and open-source" | MIT | [LICENSE](LICENSE) |
| "Base Sepolia now produces blocks every 200ms, so use timestamps rather than block counts for any timers, cooldowns, or deadlines there." | The Executors use `block.timestamp` for expiry, wait times, intervals and daily caps; no block-count timer runs on Base or Unichain | [`Executor.sol`](contracts/src/Executor.sol#L452-L457) · [`#L473`](contracts/src/Executor.sol#L473) · [`#L513`](contracts/src/Executor.sol#L513) |
| "Deployed contract addresses on Reactive mainnet or Lasna" · "Transaction hashes showing the full loop, from origin event to callback" · "For Every Second Counts: your measured full-loop latency and how you measured it" (the organisers' final checklist, 2 Dec) | Every address verified on Sourcify; every loop's three hashes; the latency method and its numbers | [Contracts](#contracts) · [PROOFS.md](PROOFS.md) · [Latency](#latency) |

**The track's ideas, and where they are:**

| Idea (verbatim) | In Tsuneni |
|---|---|
| "Stop-loss and take-profit orders for DEX positions" | Close below, above, whichever first and trailing, on LP positions, in one go or in steps; orders at a price (stop loss, take profit, buy the dip or the pump) |
| "Vaults that rebalance as conditions shift" | Follow the price re-ranges a position; Keep a mix keeps a wallet's two tokens at a target share; positions stay in your wallet instead of a vault |
| "Liquidity that moves to wherever it's needed" | Move to another pool, or to the other chain through Across, on a price or when the other pool earns more fees |

## Proof on Testnet

Every loop is three transactions: the swap (or the save) that set it off, the Watcher's reaction on Reactive Lasna, and the Executor's callback on the action chain. Latency is the callback's block time minus the origin's. The table is generated from the chains through the indexer's [`/proofs`](https://indexer.tsuneni.xyz/proofs); regenerate it, and [PROOFS.md](PROOFS.md), with `cd apps/baseline && node src/proofs.ts`. Contracts are redeployed as generations, all verified on Sourcify ([addresses](#contracts)); the 131 loops were fired by generations 1 to 5.

<!-- proofs:start (generated by apps/baseline/src/proofs.ts; don't edit by hand) -->
**131 loops on record**, 90 done; 23 token orders not filled (no liquidity within their slippage, so the tokens went back); 17 skipped by a check (10 price moved past the drift bound, 3 order funds short, 2 under the minimum, 1 rule changed mid-flight, 1 gas budget empty); 1 failed and caught (1 action reverted), and none reverted. A swap on Base Sepolia to its callback there: median **1,200 ms**, p90 1,800 ms over 79 loops. Below, 20 of them: the newest of every kind and chain pair, then the next newest of each. **All 131, with the same three links each: [PROOFS.md](PROOFS.md).**

| # | When (UTC) | Rule | Chains | Origin | Reactive (Lasna) | Callback | Latency |
|---|---|---|---|---|---|---|---|
| 131 | 2026-12-05 18:03 | Close at a price | Unichain → Unichain | [`0x0d5f…891e`](https://unichain-sepolia.blockscout.com/tx/0x0d5f30b379713b46b00b91aa7d4106f9abe83599e35395e7b1b904e9a3e2891e) | [`0x51c2…eeb6`](https://lasna.reactscan.net/tx/0x51c215cb7f39de700daacc95f788486341804aceebabf5571a4aa88a052feeb6) | [`0x982a…111c`](https://unichain-sepolia.blockscout.com/tx/0x982a383f4d0b0ed9a3f9e740800c0d451fe5691b7288897b77a4d931a590111c) | ≈ 3.0 s |
| 130 | 2026-12-05 18:03 | Follow the price | Unichain → Unichain | [`0x6168…f984`](https://unichain-sepolia.blockscout.com/tx/0x6168fd4a3471bb9efc59bd241d5098f5005bfdccd798f4ff5400b66af283f984) | [`0x4eee…cddf`](https://lasna.reactscan.net/tx/0x4eeea15e69d2793aac1130391bee4aed173e0d0484c9bae0d8e1189dd2b5cddf) | [`0xe118…66bf`](https://unichain-sepolia.blockscout.com/tx/0xe118f86931ef76f06f694534cd2d3c0d3cea0a87065c65b53e3c8ded92e766bf) | ≈ 2.0 s |
| 129 | 2026-12-05 18:03 | Follow the price | Unichain → Unichain | [`0x7862…0618`](https://unichain-sepolia.blockscout.com/tx/0x7862f150638059e0eb77a404e74d9056adf7b4d84ac4986d4426d05dec840618) | [`0x120b…6134`](https://lasna.reactscan.net/tx/0x120bedfe01b9359f4b09cf3fa8f8a95523d6f2d0d4e8db9a106bb56e83316134) | [`0x9456…9fc7`](https://unichain-sepolia.blockscout.com/tx/0x9456fc63c45ffdbe8a4085ced5856a68e9fab402dd7250cf2a88e6ed2ea09fc7) | ≈ 3.0 s |
| 128 | 2026-12-05 18:03 | Close at a price | Unichain → Unichain | [`0x7862…0618`](https://unichain-sepolia.blockscout.com/tx/0x7862f150638059e0eb77a404e74d9056adf7b4d84ac4986d4426d05dec840618) | [`0x120b…6134`](https://lasna.reactscan.net/tx/0x120bedfe01b9359f4b09cf3fa8f8a95523d6f2d0d4e8db9a106bb56e83316134) | [`0xa743…ce65`](https://unichain-sepolia.blockscout.com/tx/0xa743882b2dcf08f4b46ad8ddfa44a8c859fd4d7e2843a6f4e70a2c82a613ce65) | ≈ 2.0 s |
| 126 | 2026-12-05 18:02 | Close at a price | Base → Base | [`0xd7b2…479b`](https://base-sepolia.blockscout.com/tx/0xd7b281804666cdccc373535235c43110d89c85020a16819c9e01e415a01a479b) | [`0x3ad7…74ee`](https://lasna.reactscan.net/tx/0x3ad70d1667870acc0999d3b297b5e8158e83a28584d27d8f338d1303a03d74ee) | [`0x2d01…3b01`](https://base-sepolia.blockscout.com/tx/0x2d013f011a0721000b56b2f711e904dce32b9a32c5a982fb72eaeccf78113b01) | 1,600 ms |
| 125 | 2026-12-05 18:02 | Close at a price | Base → Base | [`0x3abe…f6ea`](https://base-sepolia.blockscout.com/tx/0x3abe42542463d5f467097573a9f2587ce8345638baabb1b76bf791214601f6ea) | [`0x4240…ff56`](https://lasna.reactscan.net/tx/0x4240a6a91a862295413e346e8939d8550814da53e7b974a7760d9b03a319ff56) | [`0xf1a2…2373`](https://base-sepolia.blockscout.com/tx/0xf1a27286e83bf23c49abe086830abea62163003aedbeec35ad4de15fb19e2373) | 1,200 ms |
| 111 | 2026-12-04 10:15 | Follow the price | Base → Base | [`0x0b34…827e`](https://base-sepolia.blockscout.com/tx/0x0b34b169892c1759900057bbcb374bd1c87c3a37a26e53c2342edd526079827e) | [`0xc4ae…19b0`](https://lasna.reactscan.net/tx/0xc4ae8248b5c74ec35c9cd027eb45ccc468218f178c4902b6ae4320d9c24019b0) | [`0x3a4d…a846`](https://base-sepolia.blockscout.com/tx/0x3a4d568353ae29eb95b4d6d398cf133f5851de60969c414608afd38b943aa846) | 1,600 ms |
| 110 | 2026-12-04 01:59 | Follow the price | Base → Base | [`0xd4dd…b976`](https://base-sepolia.blockscout.com/tx/0xd4dd3f4803a3ab2749bea5b9e5b3655967a3a5ecfd7215432afafaa81af8b976) | [`0xee65…fc13`](https://lasna.reactscan.net/tx/0xee6560cb7754b8bcb1b41ad531d4a0c08c658e327293737da7a83274a783fc13) | [`0xc983…cbce`](https://base-sepolia.blockscout.com/tx/0xc983e8b5c146a00da4cb511d83948af143d10be79c58131a5aad32d6380dcbce) | 1,800 ms |
| 108 | 2026-12-03 15:21 | Move it | Base → Base | [`0xf388…018c`](https://base-sepolia.blockscout.com/tx/0xf38879a11925d52c3210f9ce10e8e0aebe04bf94c08ec4998030d5c4f89d018c) | [`0xa7de…e555`](https://lasna.reactscan.net/tx/0xa7deea21efc3fa9d0afdb0ede8e1e82505e59d0f086ca35e692cdf6c2d09e555) | [`0xc06f…cef4`](https://base-sepolia.blockscout.com/tx/0xc06f858abc415de364d1a7dd0c9b640fc250d8a063747a3e5a04333392bbcef4) | 1,200 ms |
| 73 | 2026-12-03 14:57 | Order | Base → Base | [`0xe46b…efc1`](https://base-sepolia.blockscout.com/tx/0xe46b7424e0aacc220ffb3eb8d5bfc61258774e43be40beda5119a63d31aeefc1) | [`0xb0f3…5bb1`](https://lasna.reactscan.net/tx/0xb0f32c95674b337be5ea4e572d1e8cae08fa7332239f4497453c688712e95bb1) | [`0x425d…0f00`](https://base-sepolia.blockscout.com/tx/0x425d2409de0021b60b06fc5c873415fa8da6c91c9a60fede3c0366742db30f00) | 1,600 ms |
| 71 | 2026-12-03 14:57 | Order | Base → Base | [`0x82fb…667a`](https://base-sepolia.blockscout.com/tx/0x82fbdca9562aa905145cfb1f9b36f108ab40fe8c6e675b744681e2d7f5d2667a) | [`0xc7cb…a078`](https://lasna.reactscan.net/tx/0xc7cb5e36c01b15d078d2a6e0670d283cf0220f52b4798ebc7a572635744aa078) | [`0x416e…bfc8`](https://base-sepolia.blockscout.com/tx/0x416e9fec11454045c8d79eb3b34db632057d7f1aa3307c2600d5edec7b4bbfc8) | 1,600 ms |
| 50 | 2026-12-03 14:53 | Trailing close | Base → Base | [`0x60a8…b16e`](https://base-sepolia.blockscout.com/tx/0x60a8b4f161f9b9785c1e397b37f08d8b2b6f8872fdb83a0a746879d9dba0b16e) | [`0x8ae4…fe11`](https://lasna.reactscan.net/tx/0x8ae4f3084ccbde3a6428b37dffc0187d210d600db1a035a022210483c419fe11) | [`0xd2db…c3af`](https://base-sepolia.blockscout.com/tx/0xd2dbeb61da6924d159265b5c77f963082fa42101b7524192f443a2403887c3af) | 1,600 ms |
| 49 | 2026-12-03 14:53 | Trailing close | Base → Base | [`0xdbe6…72b5`](https://base-sepolia.blockscout.com/tx/0xdbe6ce96fe9c226779229915a1e0e0b1953893af23af20fed732a9f1ed8372b5) | [`0x0e23…072f`](https://lasna.reactscan.net/tx/0x0e236351cfdf102d6dd60f31b9e5ce76ea5e0c1568765e50450937c03063072f) | [`0x645a…774f`](https://base-sepolia.blockscout.com/tx/0x645a163b3694dd716b289d1dbab8afd8e3a9d8540cc1e06d0bc9fa85c2cf774f) | 3,000 ms |
| 48 | 2026-12-03 14:52 | Close at a price · price on the other chain | Base → Unichain | [`0x9ef7…8719`](https://base-sepolia.blockscout.com/tx/0x9ef73a12c0ec218b5bc8695f90649aa2fd1c4f42db03b7d22cdf038344e28719) | [`0xa61d…6781`](https://lasna.reactscan.net/tx/0xa61d139df8583283e388c468a40db4fc89302e00349318b394b06d3866c36781) | [`0x6a33…99c4`](https://unichain-sepolia.blockscout.com/tx/0x6a33ef9063bee2615be84a7647482bf68ff8e50cdea19b48364bafb7fd5a99c4) | ≈ 2.6 s |
| 36 | 2026-12-03 02:46 | Order | Unichain → Unichain | [`0xc3bf…9ca6`](https://unichain-sepolia.blockscout.com/tx/0xc3bf06a3b4202bd7aa0d28050f062806ece09f7a28ff537fd450c979c03d9ca6) | [`0xaadb…b46b`](https://lasna.reactscan.net/tx/0xaadbc5ca4c52ca5559b57dbbf6c831b0cf282881b703c5b9494436fbd056b46b) | [`0xcccb…7eb1`](https://unichain-sepolia.blockscout.com/tx/0xcccba741658fb064af02773c5c2200455045e852988933d71529fc11f8267eb1) | ≈ 2.0 s |
| 35 | 2026-12-03 02:37 | Close at a price · price on the other chain | Unichain → Base | [`0x6294…7b7a`](https://unichain-sepolia.blockscout.com/tx/0x6294386aa84333b9c6ffa8babbbc61b9d121e2953adb3cff90365f2b260b7b7a) | [`0xc834…11cb`](https://lasna.reactscan.net/tx/0xc8344d4a3bcfd68d3d0190d584e233cebaf46108aa819de096adccce381e11cb) | [`0x0e7f…f63f`](https://base-sepolia.blockscout.com/tx/0x0e7fb5705d54c4e971fd267105ad8ff23f2715a5f71f6ce37401b5e044a3f63f) | ≈ 1.4 s |
| 26 | 2026-12-02 08:45 | Keep a mix | Base → Base | [`0x21f2…3900`](https://base-sepolia.blockscout.com/tx/0x21f2fec37fd9308fcb7724c46b656c9256035f2b0b580b7000f5dc07a96d3900) | [`0x45ad…3096`](https://lasna.reactscan.net/tx/0x45adc8cec43bf8e07771f8c71950f5c56ca0eadf2bc728439b455cab709f3096) | [`0xf441…b61a`](https://base-sepolia.blockscout.com/tx/0xf441da79785d3ea00ddc3fe27c75a25ba387d24d81ac392b7b213ac7179eb61a) | 800 ms |
| 25 | 2026-12-02 08:42 | Move it | Base → Base | [`0x9848…6090`](https://base-sepolia.blockscout.com/tx/0x9848b9fc3cb59ea8038448b1cf50fadabae2dae232a4c4e1897f149143d36090) | [`0x4161…82c4`](https://lasna.reactscan.net/tx/0x4161184bed2f34d193482b0aabff39854655a32d12a02ca9e1e322ef79c782c4) | [`0xb0a4…8108`](https://base-sepolia.blockscout.com/tx/0xb0a4052a7dda1b6b06574ff9addecaa15fee8f817a047e1033d58d1f62b88108) | 1,400 ms |
| 16 | 2026-12-02 01:46 | Collect fees | Base → Base | [`0x061d…4f03`](https://base-sepolia.blockscout.com/tx/0x061d62f917be043175060974ca953d2954c5687b2ad2f9b9c431ef4686094f03) | [`0xbd9d…9291`](https://lasna.reactscan.net/tx/0xbd9d424af75dd59f54c00832b6043d4498969266f1fbe04d627b9fc00ce29291) | [`0xe502…f355`](https://base-sepolia.blockscout.com/tx/0xe50279c1296a43916bcb3e5bbc25ad5f0a31da9b36b4a4c5bca506a3095af355) | 1,400 ms |
| 9 | 2026-12-02 01:36 | Close at either level | Base → Base | [`0x8e4d…64f0`](https://base-sepolia.blockscout.com/tx/0x8e4dd4aea42163f4625bdad7119fd61d584a314940ef4c7f88d61906b7dc64f0) | [`0x2bda…e759`](https://lasna.reactscan.net/tx/0x2bda426148dd320fdf399734ea1749817597b43105a8ecfd040b1ebd4661e759) | [`0xe52f…6712`](https://base-sepolia.blockscout.com/tx/0xe52f33a3cec5b83592cc8751620aab512a5cc03c1d7cc6bd0727008cd69c6712) | 600 ms |

**Copy trading:** 12 copies landed, median 1,400 ms from the followed wallet's transaction to the copy on Base Sepolia. The newest of each kind (all of them under [Every copy](PROOFS.md#every-copy)):

| # | When (UTC) | Copy | Chains | Theirs | Reactive (Lasna) | Copy | Latency |
|---|---|---|---|---|---|---|---|
| C20 | 2026-12-05 18:04 | Copy · swap | Base → Base | [`0x6d37…6e5b`](https://base-sepolia.blockscout.com/tx/0x6d37096ae99431ea48992874995c767b68c4d09bb30bf30cf4c764b8e54a6e5b) | [`0x8af0…9b69`](https://lasna.reactscan.net/tx/0x8af0367a60e2e9d07f9133e40418f3c7e2092a4df2dd6a6beb1ae30b28869b69) | [`0xeb02…a794`](https://base-sepolia.blockscout.com/tx/0xeb027c6b53b4b634e70a5c35ea08af4ca68ad77b2a85958ed4d2c201af32a794) | 1,200 ms |
| C3 | 2026-12-04 00:51 | Copy · close a position | Base → Base | [`0x95fd…1577`](https://base-sepolia.blockscout.com/tx/0x95fd5790406ac5c04c112ff00f9835140d01aed15f2a1f32b1dd3498622c1577) | [`0xd276…3b64`](https://lasna.reactscan.net/tx/0xd276a9db15e034ca9b3816465e3dd458f8a77c654e6183ece609c18e21753b64) | [`0xfffe…4a1d`](https://base-sepolia.blockscout.com/tx/0xfffe0cb628853e875299bbaadfa0d6e4e925d133cad122353bd7fadaec124a1d) | 1,400 ms |
| C2 | 2026-12-04 00:51 | Copy · open a position | Base → Base | [`0xe490…ec77`](https://base-sepolia.blockscout.com/tx/0xe490bed59b3c65e4d1e0308d2bbcf53ebd0c58d2bea4257905e2f8fe60a5ec77) | [`0x4654…4307`](https://lasna.reactscan.net/tx/0x46542443a16b322a90ff13875dd023337454b9b0017ca54eb4140ddbfb704307) | [`0xcebd…1761`](https://base-sepolia.blockscout.com/tx/0xcebd77c2632dd941f790cee00c93ce2259f7194059ef5a9d633700ada7591761) | 1,000 ms |
<!-- proofs:end -->

### What the rules did

The rows above say when and how fast; these say what each one did. Fired by generation 4's contracts, on 2 and 3 Dec 2026:

| Rule | Origin | Reactive (Lasna) | Callback | Latency | Result |
|---|---|---|---|---|---|
| Follow the price · Base | [`0xf380…ce5a`](https://base-sepolia.blockscout.com/tx/0xf380b3682fc0e5923b1e664c5c087cd765f64550afcac438b3406e49e4b3ce5a) | [`0x7f16…9dff`](https://lasna.reactscan.net/tx/0x7f16151b067f35e621f3b8a8aeb32154ca7a8682015e478bfb28df7e7a219dff) | [`0xe31f…6dac`](https://base-sepolia.blockscout.com/tx/0xe31f799c5d58a01588f3dac290750bbbf399fbd176e35e798345e5b02ccf6dac) | **800 ms** | #34597 → #34598, rules carried |
| Follow the price · Unichain | [`0x715a…cf11`](https://unichain-sepolia.blockscout.com/tx/0x715affc1aaf82698e214e2fda6a79b330dad845a4d0bceaccb8540c3ddaacf11) | [`0x77ef…d804`](https://lasna.reactscan.net/tx/0x77ef37f2f0dabbd57111d858c9c2caeff99bf06881e8f03756927caa6ca7d804) | [`0xbcb0…094c`](https://unichain-sepolia.blockscout.com/tx/0xbcb0a56c7cec0acd2d86f2fa61b48ae4f9f09ff95ed39879d2d39cddc3d3094c) | ≈ 2 s | #8154 → #8155 |
| **Price trigger, cross-chain**, saved in the app: an exit on a Base position watching a Unichain pool | [`0x6294…7b7a`](https://unichain-sepolia.blockscout.com/tx/0x6294386aa84333b9c6ffa8babbbc61b9d121e2953adb3cff90365f2b260b7b7a) (Unichain) | [`0xc834…11cb`](https://lasna.reactscan.net/tx/0xc8344d4a3bcfd68d3d0190d584e233cebaf46108aa819de096adccce381e11cb) | [`0x0e7f…f63f`](https://base-sepolia.blockscout.com/tx/0x0e7fb5705d54c4e971fd267105ad8ff23f2715a5f71f6ce37401b5e044a3f63f) (Base) | **1.4 s** | #34604 closed on Base when WETH fell on Unichain |
| **Stop loss**, saved in the app: sell WETH when it falls 1% | [`0xc3bf…9ca6`](https://unichain-sepolia.blockscout.com/tx/0xc3bf06a3b4202bd7aa0d28050f062806ece09f7a28ff537fd450c979c03d9ca6) | [`0xaadb…b46b`](https://lasna.reactscan.net/tx/0xaadbc5ca4c52ca5559b57dbbf6c831b0cf282881b703c5b9494436fbd056b46b) | [`0xcccb…7eb1`](https://unichain-sepolia.blockscout.com/tx/0xcccba741658fb064af02773c5c2200455045e852988933d71529fc11f8267eb1) | ≈ 2 s | pulled through Permit2, sold within its 1% limit; the rest stayed in the wallet |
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

Measured from the blocks, per action: the callback's block time minus the origin swap's block time. Base Sepolia stamps milliseconds (200 ms blocks), Unichain Sepolia whole seconds. The indexer computes it for every action ([live](https://indexer.tsuneni.xyz/latency)); [`proof.py`](contracts/script/proof.py) does the same for one action from the command line.

| Loop | Loops | Median | p90 |
|---|---|---|---|
| Base Sepolia swap → Base Sepolia action | 68 | **1.2 s** | 1.8 s |
| Unichain Sepolia swap → Unichain Sepolia action | 19 | ≈ 2 s | ≈ 3 s |
| A rule saved past its trigger → action | 6 (3 per chain) | 1.6 s Base · ≈ 2 s Unichain | 2 s |
| Base Sepolia swap → Unichain Sepolia action | 3 | 1.6 s | 2.6 s |
| Unichain Sepolia swap → Base Sepolia action | 1 | 1.4 s | — |
| A followed wallet's trade → the copy (Base Sepolia) | 9 | 1.4 s | — |

<details>
<summary><b>Every rule type, measured on a bench pool</b></summary>

Each loop opens a fresh position on a bench pool with one rule, moves the price past its trigger, and times the swap to the Executor's callback ([`loops.ts`](apps/baseline/src/loops.ts), [all rows](packages/shared/latency/testnet-loops.json)). Unichain Sepolia stamps whole seconds, so its figures are whole seconds.

| Rule | Swap on → action on | Loops | Each, swap to callback | One of them |
|---|---|---|---|---|
| Stop-loss | Base Sepolia → Base Sepolia | 2 | 1.4 s, 1.6 s | [swap](https://base-sepolia.blockscout.com/tx/0x1860dc2d0ae79d32d077374871a28fe071ca1971dc0fab8543f841ba9433e63a) · [reaction](https://lasna.reactscan.net/tx/0xb8b88a8901592614283870cda9cc5b8daa651fba9ee7d3cdedb4815792351e7f) · [callback](https://base-sepolia.blockscout.com/tx/0xf2236d533923e81fc4e38d0ba37799db88172ade57a662f7e2fc19c68ea27267) |
| Stop-loss | Unichain Sepolia → Unichain Sepolia | 3 | 2.0 s, 2.0 s, 2.0 s | [swap](https://unichain-sepolia.blockscout.com/tx/0xf0a129fc488b912df03ec62bca7c03a406500afa7c3374991b1af24e39e96797) · [reaction](https://lasna.reactscan.net/tx/0xb26c65271ce367e8724b8d3a7938c5773db756ad396f88002f02591b03fe5f27) · [callback](https://unichain-sepolia.blockscout.com/tx/0x04b955316189108606193c1e41c6a65f42b54bccfeb341eacfa537e68d0c6ba8) |
| Take-profit | Base Sepolia → Base Sepolia | 3 | 1.2 s, 1.2 s, 1.4 s | [swap](https://base-sepolia.blockscout.com/tx/0xedfb9035ab6714525ceecda2e31084e8b4916eaf29520cd1aba178c906a7fed6) · [reaction](https://lasna.reactscan.net/tx/0x69d20cf13c5f541ef6951c15366bb5319ea4891f65f1846f142af0c11ab2b2a7) · [callback](https://base-sepolia.blockscout.com/tx/0x8d1e8f1828a5d0f25b9b677307101b46f98c7e986f21d3770f0833a7de562c36) |
| Trailing close | Base Sepolia → Base Sepolia | 2 | 1.6 s, 3.0 s | [swap](https://base-sepolia.blockscout.com/tx/0x60a8b4f161f9b9785c1e397b37f08d8b2b6f8872fdb83a0a746879d9dba0b16e) · [reaction](https://lasna.reactscan.net/tx/0x8ae4f3084ccbde3a6428b37dffc0187d210d600db1a035a022210483c419fe11) · [callback](https://base-sepolia.blockscout.com/tx/0xd2dbeb61da6924d159265b5c77f963082fa42101b7524192f443a2403887c3af) |
| Stop loss (an order, sell at a price) | Base Sepolia → Base Sepolia | 2 | 1.0 s, 1.2 s | [swap](https://base-sepolia.blockscout.com/tx/0xd6f57f9834877dcc915cf408053450041512d8b9c9abc6fe770d10af53356796) · [reaction](https://lasna.reactscan.net/tx/0x0ffd30f95ee551e46b31725c3ee7b8467ed2d3863bea45c53e42f4858c14fc77) · [callback](https://base-sepolia.blockscout.com/tx/0xee3b43ce9301d28262afd201b8ba52f45dc171fcfe219454c4db84d3db259988) |
| Follow the price | Unichain Sepolia → Unichain Sepolia | 3 | 2.0 s, 3.0 s, 3.0 s | [swap](https://unichain-sepolia.blockscout.com/tx/0x3cd3251df372f97ff4cbf01c9909894f62be3b06e33709542554f6e58fb00955) · [reaction](https://lasna.reactscan.net/tx/0xee89e00abe6d135c6e290f6492e7ce9b8313739551b8457328f2dacf7901e25e) · [callback](https://unichain-sepolia.blockscout.com/tx/0x22b23ed02b2e6dea85be92d672ab211522abe48210ea9103fee643e223934bdf) |
| Stop-loss watching the other chain | Base Sepolia → Unichain Sepolia | 2 | 1.6 s, 2.6 s | [swap](https://base-sepolia.blockscout.com/tx/0x15387d28d70cb16902b05a73fdebe9c33a340bc15196958118fc686826cf2a40) · [reaction](https://lasna.reactscan.net/tx/0xcb627eb160dd9a0ee094ba0e478ac8850094741c8b62eb8b8d34ff406397a390) · [callback](https://unichain-sepolia.blockscout.com/tx/0x2552fea5bd82c455a01b1ea5b246d76cdfafb1f7c1f1da33e530fddfbc71ec77) |

</details>

**Against a bot polling every second.** The same five swaps each set off one Reactive order and one order on a bot's own Executor instance, run from the same machine and RPC with the same action code ([`apps/baseline`](apps/baseline/src)). Reactive: median 1.2 s, p90 1.8 s. The bot: median 1.0 s, p90 2.2 s ([raw rows](packages/shared/latency/testnet-baseline.json)). The full loop passes through another chain and back, and it matches the most aggressive practical bot, with a tighter tail and no server to run, pay for or breach.

**Fire one yourself.** The landing's **Run it now** moves a test pool's price on Base Sepolia; the Watcher reacts to that swap and calls back the Executor, which re-ranges a position in the demo wallet, and the card shows the three transactions as they land. The first press took 800 ms ([swap](https://base-sepolia.blockscout.com/tx/0x4f01312e35e2c1c1af7554778e597781c1fd0b5b3a60110e10a26a3e16239b7c) · [reaction](https://lasna.reactscan.net/tx/0x6cb2f14cf625ec67567a9fd5ee2658fa4f2fa4c75605f07ebe52a618e702f1c4) · [callback](https://base-sepolia.blockscout.com/tx/0xd4e0224dee00495b378098bb38828b99cd9aa1cf941fa644058b246733218051)). The press is ours, from a server key, at most 12 a day; the rule it sets off runs on-chain ([`server/loop.ts`](apps/web/src/server/loop.ts), [`SeedLoop.s.sol`](contracts/script/SeedLoop.s.sol)).

### Why it needs Omni

A stop-loss acts when its action lands, not when the price crossed, and the market keeps moving in between. We replayed 30 days of real one-second ETH prices (Binance ETHUSDT, 3 Nov to 3 Dec 2026): for every time ETH fell through a round $5 level it had held above for an hour, how much lower was it 1, 7, 12 and 60 seconds later?

| Acting after | 1 s | 7 s | 12 s | 60 s |
|---|---|---|---|---|
| ETH already falling fast (165 crossings): 1 in 10 sold this much lower or worse | 9.6 bp | 31.1 bp | 31.8 bp | 51.8 bp |
| Same, 1 in 100 | 60 bp | 138 bp | 207 bp | 216 bp |
| A re-range bound to 0.5% drift refuses (1,386 crossings) | 0.3% | 1.2% | 2.2% | 6.5% |

On $10,000, one fast-drop stop in ten sold $31 lower at seven seconds against $10 at one second. The mean is close to zero at every delay (the price comes back as often as it keeps falling): the cost of a slow loop is the tail, which is what a stop-loss is for. Reactive's earlier network made a block about every seven seconds; Omni's loop lands in about one, with no bot holding a key to your position. It's a spot-price proxy, not a modelled pool exit ([script](apps/baseline/src/replay.ts), [results](packages/shared/latency/price-replay.json), [the page](https://docs.tsuneni.xyz/docs/reactive/why-omni)).

### Tests

`forge test` runs **100 tests** in four files. CI builds and lints the app and runs every contract test on each push ([`ci.yml`](.github/workflows/ci.yml)).

| File | Tests | Through Reactive's metered harness | What they cover |
|---|---|---|---|
| [`Engine.t.sol`](contracts/test/Engine.t.sol) | 46 | 20 | Every rule type from swap to `react()` to callback to `pay()`; skips charged without debt; a rule edited mid-flight, a revoked permission, a position closed elsewhere; a short float that never spends another user's budget; wait times on cron, the gas ceiling, renew and expiry; a same-chain and a cross-chain Move; a v3 → v4 move; a full pool under Reactive's 900k reaction cap; token orders with no liquidity staying armed |
| [`Copy.t.sol`](contracts/test/Copy.t.sol) | 27 | 23 | Following a wallet: positions and swaps, a swap copied from the other chain, every skip, the daily and global caps, bounded fan-out, budgets, gifts and closes, cron gas |
| [`Gen5.t.sol`](contracts/test/Gen5.t.sol) | 11 | 5 | Ladders, fees Moves, a second pool's agreement (and a Move's, which becomes the pool it left), replacing rules in one transaction, a position's notifications let go with its last rule, renewing a Rebalance, a spent Rebalance cap, bad rules refused, the gas tables |
| [`Hedge.t.sol`](contracts/test/Hedge.t.sol) | 16 | — | The Mainnet hedge: opening the short at once, shorting more as the price falls, buying it all back above the range, the owner's cap and off switch, closing, paying, one live hedge per wallet, an older request never undoing a newer one, a resync that orders what's missing, growing orders waiting for the last, no hedge before HyperCore knows the account, a gas budget up front, the range math and the price rounding |

The first three fork Base Sepolia over a public RPC (set `BASE_SEPOLIA_RPC` to use another); shared setup is in [`EngineBase.sol`](contracts/test/EngineBase.sol). `Hedge.t.sol` runs on a local chain with Hyperliquid's precompiles mocked.

## Contracts

### Mainnet (live beta)

Deployed 4 Dec 2026 on Base and Unichain, and 5 Dec on Robinhood Chain, Arbitrum and HyperEVM (the hedge), verified on Sourcify. The same contracts as Testnet's generation 5; the Watcher watches only an allowlist of nine pools. All 70 deploy and wiring transactions, with their fees (about $1.90 in all), are in [MAINNET.md](MAINNET.md).

| Contract | Chain | Address |
|---|---|---|
| **Watcher** | Reactive mainnet (1597) | [`0x4d42871Fa0b3b300E0712e9701249375E1FE95C8`](https://reactscan.net/address/0x4d42871Fa0b3b300E0712e9701249375E1FE95C8) |
| **Copier** | Reactive mainnet (1597) | [`0xE9D4E12Ce5031AAAb68Df67061DF7FB8Bc469a2b`](https://reactscan.net/address/0xE9D4E12Ce5031AAAb68Df67061DF7FB8Bc469a2b) |
| **Executor** | Base (8453) · Unichain (130) · Robinhood Chain (4663) · Arbitrum (42161) | [`0x8c2816781B883aDdF46399fca45A9B2A2e3848d5`](https://base.blockscout.com/address/0x8c2816781B883aDdF46399fca45A9B2A2e3848d5) (the same address on [Unichain](https://unichain.blockscout.com/address/0x8c2816781B883aDdF46399fca45A9B2A2e3848d5) [Robinhood Chain](https://robinhoodchain.blockscout.com/address/0x8c2816781B883aDdF46399fca45A9B2A2e3848d5) and [Arbitrum](https://arbiscan.io/address/0x8c2816781B883aDdF46399fca45A9B2A2e3848d5)) |
| **CopyExecutor** | Base · Unichain · Robinhood Chain · Arbitrum | [`0xf139CcC14C23c9CD1eeCaAAeF797C3d80B6cB8D8`](https://base.blockscout.com/address/0xf139CcC14C23c9CD1eeCaAAeF797C3d80B6cB8D8) (the same on [Unichain](https://unichain.blockscout.com/address/0xf139CcC14C23c9CD1eeCaAAeF797C3d80B6cB8D8) [Robinhood Chain](https://robinhoodchain.blockscout.com/address/0xf139CcC14C23c9CD1eeCaAAeF797C3d80B6cB8D8) and [Arbitrum](https://arbiscan.io/address/0xf139CcC14C23c9CD1eeCaAAeF797C3d80B6cB8D8)) |
| RuleBook · ActionBook · MoveBook · CopyBook (linked libraries) | Base · Unichain · Robinhood Chain · Arbitrum | the same four addresses as on Testnet |
| **HedgeExecutor** (the hedge) | HyperEVM (999) | [`0x969A396693942fDE1aed9581EFedeb3f7518a7E9`](https://hyperevmscan.io/address/0x969A396693942fDE1aed9581EFedeb3f7518a7E9) |
| **HyperAccountFactory** (one account per owner, holding its margin and short) | HyperEVM | [`0xE9D4E12Ce5031AAAb68Df67061DF7FB8Bc469a2b`](https://hyperevmscan.io/address/0xE9D4E12Ce5031AAAb68Df67061DF7FB8Bc469a2b) |
| HedgeMath (linked library) | HyperEVM | [`0x328eAb161630c48461410e3493b58E019b5007E8`](https://hyperevmscan.io/address/0x328eAb161630c48461410e3493b58E019b5007E8) |

The full book is [`mainnet.json`](packages/shared/addresses/mainnet.json).

### Testnet (judged)

Generation 5, live now. All verified on Sourcify. One Watcher serves both action chains.

| Contract | Chain | Address |
|---|---|---|
| **Watcher** (the reactive contract that runs rules) | Reactive Lasna (5318007) | [`0x4B6f791d3CC1EAe892e590DE09A568562FF4966e`](https://lasna.reactscan.net/address/0x4B6f791d3CC1EAe892e590DE09A568562FF4966e) |
| **Copier** (the reactive contract that copies wallets) | Reactive Lasna | [`0x134d8E9d822A527b07427cb3fFE86951628bA5d3`](https://lasna.reactscan.net/address/0x134d8E9d822A527b07427cb3fFE86951628bA5d3) |
| **Executor** | Base Sepolia (84532) | [`0x44C58e6C289012a319fDF1679bc02fD2B1270791`](https://base-sepolia.blockscout.com/address/0x44C58e6C289012a319fDF1679bc02fD2B1270791) |
| **Executor** | Unichain Sepolia (1301) | [`0x81748de9FAecEb981DC37611a649924787dD3D62`](https://unichain-sepolia.blockscout.com/address/0x81748de9FAecEb981DC37611a649924787dD3D62) |
| **CopyExecutor** | Base Sepolia · Unichain Sepolia | [`0xD12782c17fdcBc1720EBCf5b8E745936814697F0`](https://base-sepolia.blockscout.com/address/0xD12782c17fdcBc1720EBCf5b8E745936814697F0) · [`0x2e7FbC0EbA3e47235eC4DA3BCf9884FCEB96838E`](https://unichain-sepolia.blockscout.com/address/0x2e7FbC0EbA3e47235eC4DA3BCf9884FCEB96838E) |
| RuleBook · ActionBook · MoveBook · CopyBook (linked libraries, the same on both chains) | Base · Unichain Sepolia | `0x56f2FD9DA342014776130EB5B976EeD4f1f7593d` · `0xFBBaE9348374e00149eb8aE904CcF45Bf30C0dc7` · `0xaBcAf919d3BB1Ef2fe75f49084F76573f248d20f` · `0xB3d02D877659169555CA0cfb028DAbCC5D7A21b5` |
| PriceMover ("Move the price") | Base · Unichain Sepolia | [`0x9D69…9777`](https://base-sepolia.blockscout.com/address/0x9D69777eeFb0156E2Cc7FA989a3E22436A879777) · [`0x7F6F…Fe36`](https://unichain-sepolia.blockscout.com/address/0x7F6F3B0fB8A0F49bC33d2064f185036d1b89Fe36) |
| TestnetFunder (Try) | Base · Unichain Sepolia | [`0x04c8…719e`](https://base-sepolia.blockscout.com/address/0x04c89888F628174fBA6eFa8cF8F95ABC4998719e) · [`0x61eC…05fA`](https://unichain-sepolia.blockscout.com/address/0x61eC4263De7A7bFED39b48f795f80322D3E205fA) |
| DemoMover (a reactive contract that can move the demo pool on a cron; off) | Reactive Lasna | [`0x4173…FcF1`](https://lasna.reactscan.net/address/0x41733F33f00527Ffcb45F8C79185aDECF8d3FcF1) |

Earlier generations fired the older loops: generation 4, Watcher `0xfF2Cf14B3837F4F7639480115e71Ab746b1C343A` with Executors `0x149F1d59DF38D4E90aBBfA7C3952233a0afb8258` (Base Sepolia) and `0xA683B48Fe94972467a5DB215A77f1d7b49a8eFF0` (Unichain Sepolia); generation 3, Watcher `0x562997F336dcB0DAD8e21d43a314fCA705C83ec4` with Executors `0x87C4aA23E698dA905D30dd1Be768cdcF29390945` and `0x681165Ef2e04a969A4cB9640Ca65bf4F26764672`; generation 2, Watcher `0x7350d6a5ebA2A6305Ca8b0Fafd37f87f54fC0cb3` with Executors `0x221a99AABF1D342B47215b74f0Fa15f315564c91` and `0xa208543856F9C4b48324073CCB554cFefca069B8`; generation 1's are with the rest in [`deployments.ts`](apps/indexer/src/deployments.ts). Today's book is [`testnet.json`](packages/shared/addresses/testnet.json).

## Code map

```
contracts/                 Foundry · solc 0.8.30 · via-IR
  src/Watcher.sol          the reactive contract that runs rules: mirror, subscriptions, react(), in-flight, cron
  src/Executor.sol         one per action chain: rules, budgets, the callback, pay(), owner actions
  src/Copier.sol           the reactive contract that copies wallets
  src/CopyExecutor.sol     one per action chain: follows, caps, the copy callback
  src/Types.sol            triggers, actions, statuses, reasons, the rule's shape (CopyTypes.sol: a follow's)
  src/libraries/           RuleBook (save, edit, carry), ActionBook (act, swap, close), MoveBook (Move, Across, Rebalance, v3 → v4),
                           PositionLib (v4 liquidity), CopyBook (open, close and trade a copy)
  src/hyper/               the Mainnet hedge: HedgeExecutor, HyperAccount, HyperAccountFactory, HedgeMath, HyperCore
  src/testnet/             PriceMover, TestnetFunder, DemoMover, AcrossProbe (the Across spike)
  test/                    Engine, Copy, Gen5 (fork tests, shared setup in EngineBase) and Hedge: 100 tests
  script/                  deploys (action chain, Watcher, Copier, hedge), SeedTry, SeedLoop, SeedBench, migrations, Scenario, proof.py
  broadcast/               Foundry's deploy receipts
apps/web/                  Next.js 16 app, both modes
  src/app/                 routes and API (/api/agent, /api/try, /api/loop, /api/demo-trade, /api/telegram)
  src/features/            one folder per place or shared piece: home, trade, ticket, position, pools, explore, activity, leaders,
                           follow, hedge, agent, ai, proof, status, settings, notifications, try, tour, demo, v3 (Move to v4) and more
  src/components/ · lib/   the UI kit, the shell, chain reads, the wallet, formatting
  src/agent/ · src/server/ Ask Tsuneni's planner; server-side limits, Try funding, the live loop
  src/mcp/                 the AI connector: /mcp endpoint, tools, card (MCP Apps), the mode switch
  src/modes/               Testnet and Mainnet (chains, pools, what's switched on)
apps/bot/                  @TsuneniBot: one panel, picture cards, alerts and their settings (grammY, satori, Postgres)
apps/indexer/              Ponder 0.18.9: schema, handlers, the HTTP API, the stall watchdog
apps/baseline/             the polling bot, the paired latency measurement, the loop bench, the price replay, the proofs generator
apps/docs/                 the documentation site (Fumadocs, static export): docs.tsuneni.xyz
packages/shared/           address books, ABIs, chain list, v4 math, latency data, the board's shared rules
.github/                   CI, the banner, diagrams and their Mermaid sources
PROOFS.md · MAINNET.md     every Testnet loop; every Mainnet deploy transaction
```

**Read first:** [`Watcher.sol` `react`](contracts/src/Watcher.sol#L198) · [`Executor.sol` `execute`](contracts/src/Executor.sol#L404) · [`ActionBook.sol`](contracts/src/libraries/ActionBook.sol) · [`Copier.sol`](contracts/src/Copier.sol) · [`Engine.t.sol`](contracts/test/Engine.t.sol) · [`position-screen.tsx`](apps/web/src/features/position/position-screen.tsx) · [`proof-sheet.tsx`](apps/web/src/features/proof/proof-sheet.tsx) · [`apps/indexer/src/index.ts`](apps/indexer/src/index.ts)

### Run it locally

With no account at all (Foundry, Node 22, pnpm 11):

```bash
git clone --recurse-submodules https://github.com/Blockchain-Oracle/tsuneni && cd tsuneni
cd contracts && forge build && forge test     # 100 tests; 84 fork Base Sepolia over a public RPC
```

The web app against the live Testnet indexer:

```bash
pnpm install
pnpm --filter @tsuneni/web dev                # http://localhost:3000
```

Without the settings below, Try says its faucet is down and offers public faucets, Ask Tsuneni says it's offline, and connecting your own wallet works. The indexer runs locally with `pnpm --filter @tsuneni/indexer dev` (an embedded database, public RPCs). Deploying contracts and firing live loops need a funded testnet key: see the scripts' headers.

| Variable | Turns on |
|---|---|
| `NEXT_PUBLIC_MODE` · `NEXT_PUBLIC_OTHER_MODE_URL` | The mode a build serves first (default Testnet; one build serves both and switches in place) and the other mode's app; a `mainnet` build sends page views there in Mainnet mode |
| `NEXT_PUBLIC_INDEXER_URL` | Point the app at another indexer (default: the live one) |
| `NEXT_PUBLIC_WC_PROJECT_ID` | WalletConnect wallets (phone wallets, the QR) |
| `TRY_DATABASE_URL` · `TRY_OPERATOR_KEY` | Try's funding queue and the funder's operator |
| `TRY_RESERVE_FLOOR` · `TRY_JUDGE_CODE` · `TRY_JUDGE_UNTIL` | The reserve held back for the judge link, its code and its end |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` · `TURNSTILE_SECRET` | The human check before funding |
| `OPENAI_API_KEY` · `AGENT_SECRET` · `AGENT_DAILY_USD` · `AGENT_VOICE` | Ask Tsuneni: the model, signed plans, its daily spending cap, voice off |
| `LOOP_KEY` | The landing's live loop |
| `DEMO_LEADER_KEY` | Make it trade (the demo trader) |
| `TELEGRAM_BOT_USERNAME` | The Telegram link in Settings |
| `NEXT_PUBLIC_DEMO_VIDEO` | Another YouTube video on `/demo` instead of the film set in [`film.ts`](apps/web/src/features/demo/film.ts) |
| `PONDER_MODE` · `PONDER_RPC_URL_<chainId>` · `PONDER_MAX_RPS_<chainId>` · `STALL_RESTART_MINUTES` | The indexer's mode, its RPCs and their rate, and the stall watchdog |
| `BASE_SEPOLIA_RPC` | The fork tests' RPC |

## Honest limits

- **Mainnet is a beta.** The judged loop is Reactive Lasna with Base Sepolia and Unichain Sepolia. The Mainnet contracts are the same code, unaudited; the app says so and asks for small amounts, and its Watcher reacts only to nine pools. Try, Move the price, the live loop and the demo trader are Testnet only, and copies can't run on Mainnet's native-ETH pools yet.
- **No Mainnet loop is on record yet.** Every proof in this README is on Testnet; [MAINNET.md](MAINNET.md) records the deploy and wiring transactions.
- **Ask Tsuneni needs an OpenAI key on the server.** On the live app today it says it's offline, and each starter opens its ticket filled in instead.
- **Rebalance runs on a schedule:** while one exists it keeps the Watcher's slow cron (about every 3 hours, plus every swap in its pool) alive, and each due check is a callback paid from the owner's gas budget, traded or not.
- **A next step is linked when its exit is saved:** the contract chains a step only to the exit saved in the same call, so **Add a next step** on an existing exit saves it again with the step, then deletes the old one (two signatures; the old exit goes only once the new one has landed, so the position is never without one).
- **A registered cross-chain arrival can't be cancelled:** if the Move's save on the first chain never happens, its registration on the other chain lapses when it expires (30 days).
- **Test pools are thin, and their prices are their own.** Your own position can be most of a test pool's liquidity, so a re-centre's or a one-token payout's price-limited swap can fill only part (the rest comes back to your wallet), and a token order can find nothing to fill: 23 of the 131 loops ended that way. A test pool's price isn't ETH's market price; the app marks every Testnet price as a test price.
- **The bot comparison is five pairs,** from generation 3's contracts; re-running it needs a bot Executor of the current generation.
- **The Watcher's own fuel is ours.** Each reaction cost about 0.05 lREACT on Lasna in our testing, paid from the Watcher's balance, which Status shows; users pay only the callback's gas on the action chain.
- **The app has its own helpers:** the Try funding route and the indexer. Neither takes part in a rule's loop: if both are down, rules still fire.
- **A test wallet's key lives unencrypted in the browser** that made it. It's for Testnet funds only, and the app says so.
- **The Watcher counts its ack timeout and backoff in Lasna blocks;** every timer on Base and Unichain uses timestamps.
- **One swap triggers at most four callbacks.** If a single swap crosses more rules than that, the rest act on the pool's next swap; they aren't queued. That's why **Protect every position** covers up to four positions per price.
- **Add and Remove use both tokens.** Adding or taking out a part as one token would need a swap through Uniswap's router, which the app doesn't route; **Close** can pay out as one token.
- **The AI connector drafts four rule types itself** (Follow the price, Close at a price, Trailing close and Collect fees); orders, recurring buys, Keep a mix and copies come as a plan link that opens in the app. A rule is signed with your own wallet: in Tsuneni, in the card where the host lets a browser wallet reach it, or by an agent from the unsigned steps.
- **The landing's live loop is pressed by our server**, from its own key, with a daily cap; the rule it sets off runs on-chain like any other.
- **The house float must stay funded.** A callback no user can pay for is paid from the Executor's float; if both the user's budget and the float were empty, the Executor would fall into debt at Reactive's proxy and its callbacks would stop until `coverDebt`. We fund the float and watch it.
- **A top-up doesn't re-check rules already past their trigger:** a rule skipped for an empty budget acts on the pool's next swap after you top up.
- **PnL is reconstructed from indexed liquidity changes,** each valued at its block's price: a re-centre inside one transaction, and fees collected outside a rule, make it approximate.

## Licence

MIT ([LICENSE](LICENSE)). The contracts build on [`reactive-lib-omni`](https://github.com/Reactive-Network/reactive-lib-omni) and `reactive-test-lib` (omni), used with the Reactive team's permission, Uniswap [v4-periphery](https://github.com/Uniswap/v4-periphery) and Foundry's `forge-std`; each keeps its own licence (submodules in [`contracts/lib`](contracts/lib)). The Telegram bot's Inter fonts carry their licence beside them ([`LICENSE.txt`](apps/bot/assets/fonts/LICENSE.txt)).
