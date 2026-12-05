![Tsuneni. Your Uniswap rules, run on-chain in about a second. A 1.2 s median loop over 111 loops on record, and the proof sheet of a re-range 0.8 s after the swap.](https://raw.githubusercontent.com/Blockchain-Oracle/tsuneni/main/.github/submission/banner.png)

# Tsuneni · 常に

**Your Uniswap rules, run on-chain in about a second.** <!-- after-deploy -->Re-range, exit or move when the price says.<!-- /after-deploy --> No bot, and it never leaves your wallet.

**[Open the app](https://app.tsuneni.84.46.247.92.sslip.io)** · **[Try it on Testnet, nothing to install](https://app.tsuneni.84.46.247.92.sslip.io)** · **[Demo](https://app.tsuneni.84.46.247.92.sslip.io/demo)** · **[Docs](https://docs.tsuneni.84.46.247.92.sslip.io)** · **[Live status and latency](https://app.tsuneni.84.46.247.92.sslip.io/status)** · **[Every Reactive action, live](https://app.tsuneni.84.46.247.92.sslip.io/explore/activity)** · **[GitHub](https://github.com/Blockchain-Oracle/tsuneni)** · **[Telegram @TsuneniBot](https://t.me/TsuneniBot)** · **[Mainnet beta](https://app.tsuneni.84.46.247.92.sslip.io/?mode=mainnet)**

**Track: Every Second Counts.** *Tsuneni* (常に) is Japanese for "always".

For Uniswap LPs and traders: set your own rules on a position (re-range, exit at a price, move it, collect or compound), and they run on-chain in about a second, with no bot, no backend and no operator holding your position. A Reactive Network contract, the Watcher, watches every swap on the pools your rules depend on and decides inside `react()`. When a rule's trigger holds, Reactive calls back our Executor on Base Sepolia or Unichain Sepolia, which checks everything again on-chain and acts on the position while it stays in your wallet. Every action leaves three transactions you can open (the swap, Reactive's reaction, the callback), a median 1.2 s from end to end on Base Sepolia. Around the rules there's a web app for desktop and phone that you can try with nothing installed, with a trade ticket, copy trading, every Reactive action as it lands and a live status page; an AI connector for Claude, ChatGPT and other MCP apps; and a Telegram bot that tells you when a rule acts.

**Reviewing with an AI assistant?** Give it the repository's README and **[llms-full.txt](https://docs.tsuneni.84.46.247.92.sslip.io/llms-full.txt)**, the whole documentation site as one text file. Every claim in the README links to the code that does it, and its reference sections cover every surface and engine.

## At a glance

| | |
|---|---|
| **What it is** | A rule engine for Uniswap v4 positions and tokens. One Reactive contract (the Watcher) decides, an Executor on each chain acts, and a web app sets the rules, watches them and shows the proof |
| **Who it's for** | Uniswap LPs who don't want to babysit a range, and traders who want an exit, an order at a price or a wallet to copy, without running a bot |
| **Speed** | Swap to callback: median **1.2 s**, p90 1.8 s over 68 loops on Base Sepolia; about 2 s on Unichain Sepolia (it stamps whole seconds); a price on one chain acting on the other in 1.4 to 1.6 s; a followed wallet's trade to your copy, median 1.4 s |
| **Proof** | **111 Reactive loops on Testnet**, each with its three transactions (origin, Reactive, callback): 74 acted, 23 token orders found no liquidity within their slippage (the tokens went back), 14 skipped by an on-chain check, none reverted; plus 9 copies |
| **Custody** | None. Positions stay in your wallet (approve-for-all). The Executor holds your gas budget and any payout your wallet couldn't take (yours to claim), and a cross-chain Move's tokens pass through it within the action |
| <!-- after-deploy -->**Where** | Testnet (judged): Reactive Lasna + Base Sepolia + Unichain Sepolia. Mainnet live beta since 4 Dec: Reactive mainnet + Base + Unichain, and Robinhood Chain since 5 Dec, in the same app (`?mode=mainnet`). Every contract verified on Sourcify<!-- /after-deploy --> |
| **Tests** | **100 Foundry tests**: 84 on a Base Sepolia fork, 48 of those through Reactive's metered test harness (swap, `react()`, callback, `pay()`), and 16 for the Mainnet hedge. CI runs all of them on every push |
| **Try it** | [app.tsuneni…](https://app.tsuneni.84.46.247.92.sslip.io) → **Try it on Testnet** → **Try with a test wallet**: a test wallet made and funded in your browser in about 5 seconds. Or press **Run it now** on the landing: no wallet, and the three transactions appear as they land |

## The problem

A Uniswap v3 or v4 position only earns while the price is inside its range, and the price doesn't wait. It drifts out overnight and the position stops earning. It runs through the level where you wanted out, and you're still in. Fees pile up uncollected.

So an LP does one of two things today:

1. **Watch it.** Set price alerts, open the Uniswap app when one fires, then remove the liquidity, swap to rebalance and mint a new range by hand: three or four transactions, minutes after the move, if they're awake.
2. **Hand it to an automation service.** A bot polls the price from a server. When it decides, an operator key the service controls sends the transaction, often with the router and calldata it chose. Many services also take the position NFT into their own contract.

That second path stops short in three places:

- **A bot is a server.** It polls, so it acts a poll late. It goes down with its host, and its keys are a target: in November 2026, attackers who breached one LP automation service's backend redirected its users' automated orders and drained about $310k (the service is paying them back).
- **You trust an operator** with your position, or with what it trades on your behalf.
- **The rules are theirs.** You pick from a menu per position. An exit on one pool's price that acts on another chain's position, or a step that starts when the last one is done, isn't on it.

## What Tsuneni does

You write the rule; the chain runs it. Every rule is saved on the Executor of the chain the position lives on, with a small gas budget in ETH, and runs from there.

**Rules, on-chain:**

- **Follow the price:** re-range when the price leaves your range (centred, or swap-free).
- **Close at a price:** below, above, whichever comes first, or trailing; paid out as one token or both; in one go or in steps.
- **Collect or compound fees** on a schedule, with a minimum worth acting on.
- **Orders:** take profit, stop loss, both, buy the dip or the pump, trailing, recurring buys and sells.
- **Keep a mix:** a wallet's two tokens held at a target share.
- **Move it:** to another pool, or to the other chain through Across, when a price says so or when the other pool earns more.
- **Price triggers on another pool, even on the other chain:** a Unichain price can close a Base position.
- **Chained steps:** a step that starts when the previous one is done (exit, then buy back lower).
- **Copy a wallet:** follow a wallet's positions and swaps on either chain, with your own size, daily and global caps.

**Around the rules, in the app:**

- **Try with nothing installed:** a test wallet made in your browser and funded on both test chains; **Open a position with rules** in one step; **Move the price** to watch a rule fire, with its three transactions.
- **Trade:** an exchange-style ticket for orders at a price, swaps, recurring buys and sells, and Keep a mix. Pools with TVL, volume, fees and fee APR from our indexer; a pool's order book of resting rules.
- **Every rule's controls:** edit (a new version), pause, resume, act now, retry, renew, duplicate, add a next step, delete, each with a read-back and its hash. A rule that stops says why.
- **Your money, visible:** gas budgets with about how many actions they pay for, every permission and Permit2 limit with its own Revoke, **Leave cleanly** in one flow, and **Keep it** (a test wallet's positions and budget moved to your own wallet).
- **Explore:** every Reactive action newest first with its three transactions, LP and trader leaderboards, and the header's **Live** chip.
- **Status:** what runs your rules, how fast against a polling bot, every route's latency, the latest reactions, the Watcher's fuel and every contract with its verified source.
- **Ask Tsuneni:** an assistant in the app that turns what you say (typed or spoken) into rules, checks them against 30 days of real prices and opens them for you to sign in your own wallet. It needs an OpenAI key on the server: on the live app today it says it's offline, and each starter question opens its ticket already filled in.
- **Away from the app:** the **AI connector** (`<app>/mcp`, 12 tools) shows positions, rules, leaders and their proof as cards in Claude, ChatGPT, Cursor and other MCP clients and drafts a rule from a sentence (signed in your own wallet); **[@TsuneniBot](https://t.me/TsuneniBot)** on Telegram keeps a panel of picture cards and alerts you when a rule acts, skips or needs you, with its three transactions.
- **A first-visit walkthrough** on the landing, Trade and a position: coach marks on the real controls, skippable at every step, replayable from the logo menu.

**On Mainnet:** the same contracts run as a live beta on Reactive mainnet with Base, Unichain and, since 5 Dec, Robinhood Chain (ETH/USDG, ETH/NVDA and SPY/USDG pools), in the same app (`?mode=mainnet`). <!-- after-deploy -->Built and tested, and switched on in the app as each deploys: Arbitrum, and a hedge on Hyperliquid (Mainnet only) that holds an ETH/USDC position's ETH short from your own HyperEVM account, adjusted by the same Watcher about a second after the price leaves its band.<!-- /after-deploy -->

![The proof sheet: a re-range 800 ms after the swap, with the swap, Reactive's reaction and the callback](https://docs.tsuneni.84.46.247.92.sslip.io/shots/wide/proof.webp)

## One journey that proves it

On the live app ([open it](https://app.tsuneni.84.46.247.92.sslip.io)):

1. **Try it on Testnet**, then **Try with a test wallet.** The app makes a test wallet in your browser and funds it on both test chains: ETH for gas, WETH, USDC and a gas budget (about 5 s).
2. **Open a position with rules.** One step: a WETH/USDC position centred on the price, with *Follow the price* and *Close if it falls*, minted to your test wallet.
3. **Move the price.** Our PriceMover swaps the pool past your range's edge from its own reserve.
4. **Watch it fire, then see the proof.** On 2 Dec 2026, position #34597 on Base Sepolia was re-ranged into #34598 **800 ms** after the swap that crossed its edge:

| Leg | Chain | Transaction |
|---|---|---|
| The swap crossed the trigger | Base Sepolia | [0xf380b368…ce5a](https://base-sepolia.blockscout.com/tx/0xf380b3682fc0e5923b1e664c5c087cd765f64550afcac438b3406e49e4b3ce5a) |
| The Watcher reacted | Reactive Lasna | [0x7f16151b…9dff](https://lasna.reactscan.net/tx/0x7f16151b067f35e621f3b8a8aeb32154ca7a8682015e478bfb28df7e7a219dff) |
| The Executor re-ranged it, +800 ms | Base Sepolia | [0xe31f799c…6dac](https://base-sepolia.blockscout.com/tx/0xe31f799c5d58a01588f3dac290750bbbf399fbd176e35e798345e5b02ccf6dac) |

Or press **Run it now** on the landing page: it moves a test pool's price, the Watcher reacts and the Executor re-ranges a position in the demo wallet, and the card shows the swap, the reaction and the callback as they land. The press is ours, from a server key, at most 12 a day; the rule it sets off runs on-chain.

## How it works

![System: you save rules on the Executor; the Watcher on Reactive Lasna mirrors them and watches every swap; it calls the Executor back, which acts on the position in your wallet](https://docs.tsuneni.84.46.247.92.sslip.io/diagrams/system-dark.png)

Three contracts and no server in the loop:

- **Executor (Base Sepolia, Unichain Sepolia).** It holds each user's rules and a small gas budget, and acts on the position while the position stays in the user's wallet (approve-for-all; every new position is minted to the user). It announces every rule as an event.
- **Watcher (one Reactive contract on Lasna).** It mirrors every rule from the Executors' events and subscribes to the `Swap` events of every pool a rule depends on. Each swap reaches `react()`, which compares the new tick with the nearest trigger it keeps for that pool. When one holds, it asks Reactive to call the Executor back, with a gas limit set per action. It keeps in-flight state, timeouts, backoff and auto-pause; cron subscriptions exist only while something waits (wait times, ack timeouts, schedules).
- **The callback.** The Executor checks everything again on-chain and never reverts on a rule check: owner, permission, rule version, drift against the price the Watcher saw, the trigger, expiry, gas price, the daily cap and the budget. It acts in one atomic self-call (burn and re-mint the range, close into your wallet, collect, swap, or deposit to Across), acknowledges every outcome, and is paid from the user's own budget: the running user is held in transient storage and the proxy's `pay()` charges them.

The **Copier** is a second Reactive contract that watches followed wallets and calls back each chain's **CopyExecutor**, which copies the trade into your wallet within your caps.

One rule firing, from the swap to the callback:

![Sequence: a swap crosses the rule's edge; the Watcher's react() requests a callback; the Executor re-checks and acts; it acknowledges and pay() charges the user's budget](https://docs.tsuneni.84.46.247.92.sslip.io/diagrams/loop-dark.png)

**Built on:** Reactive Network Omni (`reactive-lib-omni`, the callback proxy, `reactive-test-lib` omni), Uniswap v4 (PoolManager, PositionManager, StateView, subscriber hooks), Permit2, Across (cross-chain Move), Uniswap Universal Router (copy trading), Foundry, Next.js 16 + wagmi + viem, Ponder (indexer).<!-- after-deploy --> The Mainnet hedge, built and tested, adds Hyperliquid's HyperEVM and HyperCore once its contracts deploy.<!-- /after-deploy -->

## Why every second counts here

**Measured from the blocks, per action:** the callback's block time minus the origin swap's block time. Base Sepolia stamps milliseconds (200 ms blocks), Unichain Sepolia whole seconds. The indexer computes it for every action ([live](https://indexer-testnet.tsuneni.84.46.247.92.sslip.io/latency)).

| Loop | Loops | Median | p90 |
|---|---|---|---|
| Base Sepolia swap → Base Sepolia action | 68 | **1.2 s** | 1.8 s |
| Unichain Sepolia swap → Unichain Sepolia action | 19 | about 2 s | about 3 s |
| A rule saved past its trigger → action | 6 | 1.6 s Base · about 2 s Unichain | 2 s |
| Base Sepolia swap → Unichain Sepolia action | 3 | 1.6 s | 2.6 s |
| Unichain Sepolia swap → Base Sepolia action | 1 | 1.4 s | — |
| A followed wallet's trade → your copy (Base Sepolia) | 9 | 1.4 s | — |

**Against a bot polling every second.** The same five swaps each set off one Reactive order and one order on a bot's own Executor instance, run from the same machine and RPC with the same action code. Reactive: median 1.2 s, p90 1.8 s. The bot: median 1.0 s, p90 2.2 s. The full loop passes through another chain and back, and it matches the most aggressive practical bot, with a tighter tail and no server to run, pay for or breach.

**What the seconds are worth.** We replayed 30 days of real one-second ETH prices (Binance ETHUSDT, 3 Nov to 3 Dec 2026): every time ETH fell through a round $5 level it had held above for an hour, how much lower was it later? When ETH was already falling fast, one stop in ten sold **9.6 bp** lower or worse at 1 second, **31 bp** at 7 seconds (Reactive's earlier block time) and **52 bp** at 60 seconds. On $10,000, that's $10 against $31 against $52, on the stops that matter.

## Proof on Testnet

Every loop is three transactions: the swap that set it off, the Watcher's reaction on Reactive Lasna, and the Executor's callback on the action chain. One of each kind and chain pair (all 111 are in the repository's `PROOFS.md` and on [Explore → Activity](https://app.tsuneni.84.46.247.92.sslip.io/explore/activity)):

| Rule | Chains | Origin | Reactive (Lasna) | Callback | Latency |
|---|---|---|---|---|---|
| Follow the price (re-range) | Base → Base | [0xf380…ce5a](https://base-sepolia.blockscout.com/tx/0xf380b3682fc0e5923b1e664c5c087cd765f64550afcac438b3406e49e4b3ce5a) | [0x7f16…9dff](https://lasna.reactscan.net/tx/0x7f16151b067f35e621f3b8a8aeb32154ca7a8682015e478bfb28df7e7a219dff) | [0xe31f…6dac](https://base-sepolia.blockscout.com/tx/0xe31f799c5d58a01588f3dac290750bbbf399fbd176e35e798345e5b02ccf6dac) | 800 ms |
| Follow the price (generation 5) | Base → Base | [0x0b34…827e](https://base-sepolia.blockscout.com/tx/0x0b34b169892c1759900057bbcb374bd1c87c3a37a26e53c2342edd526079827e) | [0xc4ae…19b0](https://lasna.reactscan.net/tx/0xc4ae8248b5c74ec35c9cd027eb45ccc468218f178c4902b6ae4320d9c24019b0) | [0x3a4d…a846](https://base-sepolia.blockscout.com/tx/0x3a4d568353ae29eb95b4d6d398cf133f5851de60969c414608afd38b943aa846) | 1.6 s |
| Close at either level | Base → Base | [0x8e4d…64f0](https://base-sepolia.blockscout.com/tx/0x8e4dd4aea42163f4625bdad7119fd61d584a314940ef4c7f88d61906b7dc64f0) | [0x2bda…e759](https://lasna.reactscan.net/tx/0x2bda426148dd320fdf399734ea1749817597b43105a8ecfd040b1ebd4661e759) | [0xe52f…6712](https://base-sepolia.blockscout.com/tx/0xe52f33a3cec5b83592cc8751620aab512a5cc03c1d7cc6bd0727008cd69c6712) | 600 ms |
| Close at a price | Base → Base | [0xa70a…fe8b](https://base-sepolia.blockscout.com/tx/0xa70ad35d990edd78d1a4aa277cebf2a79b8739cc8330c6ff783c63903eb5fe8b) | [0xcbfc…c225](https://lasna.reactscan.net/tx/0xcbfc9ad3e35b4bdac7d8e7ae89b78cb7101ca3521d536467aa15e090fdd4c225) | [0x6b0e…d63e](https://base-sepolia.blockscout.com/tx/0x6b0e8a88976e37a9aa9b84e8f61596f477f464d07f06bb723fc52c6ab2aed63e) | 1.4 s |
| Trailing close | Base → Base | [0x60a8…b16e](https://base-sepolia.blockscout.com/tx/0x60a8b4f161f9b9785c1e397b37f08d8b2b6f8872fdb83a0a746879d9dba0b16e) | [0x8ae4…fe11](https://lasna.reactscan.net/tx/0x8ae4f3084ccbde3a6428b37dffc0187d210d600db1a035a022210483c419fe11) | [0xd2db…c3af](https://base-sepolia.blockscout.com/tx/0xd2dbeb61da6924d159265b5c77f963082fa42101b7524192f443a2403887c3af) | 1.6 s |
| Order (sell at a price) | Base → Base | [0xe46b…efc1](https://base-sepolia.blockscout.com/tx/0xe46b7424e0aacc220ffb3eb8d5bfc61258774e43be40beda5119a63d31aeefc1) | [0xb0f3…5bb1](https://lasna.reactscan.net/tx/0xb0f32c95674b337be5ea4e572d1e8cae08fa7332239f4497453c688712e95bb1) | [0x425d…0f00](https://base-sepolia.blockscout.com/tx/0x425d2409de0021b60b06fc5c873415fa8da6c91c9a60fede3c0366742db30f00) | 1.6 s |
| Collect fees | Base → Base | [0x061d…4f03](https://base-sepolia.blockscout.com/tx/0x061d62f917be043175060974ca953d2954c5687b2ad2f9b9c431ef4686094f03) | [0xbd9d…9291](https://lasna.reactscan.net/tx/0xbd9d424af75dd59f54c00832b6043d4498969266f1fbe04d627b9fc00ce29291) | [0xe502…f355](https://base-sepolia.blockscout.com/tx/0xe50279c1296a43916bcb3e5bbc25ad5f0a31da9b36b4a4c5bca506a3095af355) | 1.4 s |
| Keep a mix (rebalance) | Base → Base | [0x21f2…3900](https://base-sepolia.blockscout.com/tx/0x21f2fec37fd9308fcb7724c46b656c9256035f2b0b580b7000f5dc07a96d3900) | [0x45ad…3096](https://lasna.reactscan.net/tx/0x45adc8cec43bf8e07771f8c71950f5c56ca0eadf2bc728439b455cab709f3096) | [0xf441…b61a](https://base-sepolia.blockscout.com/tx/0xf441da79785d3ea00ddc3fe27c75a25ba387d24d81ac392b7b213ac7179eb61a) | 800 ms |
| Follow the price | Unichain → Unichain | [0x715a…cf11](https://unichain-sepolia.blockscout.com/tx/0x715affc1aaf82698e214e2fda6a79b330dad845a4d0bceaccb8540c3ddaacf11) | [0x77ef…d804](https://lasna.reactscan.net/tx/0x77ef37f2f0dabbd57111d858c9c2caeff99bf06881e8f03756927caa6ca7d804) | [0xbcb0…094c](https://unichain-sepolia.blockscout.com/tx/0xbcb0a56c7cec0acd2d86f2fa61b48ae4f9f09ff95ed39879d2d39cddc3d3094c) | about 2 s |
| Order (stop loss) | Unichain → Unichain | [0xc3bf…9ca6](https://unichain-sepolia.blockscout.com/tx/0xc3bf06a3b4202bd7aa0d28050f062806ece09f7a28ff537fd450c979c03d9ca6) | [0xaadb…b46b](https://lasna.reactscan.net/tx/0xaadbc5ca4c52ca5559b57dbbf6c831b0cf282881b703c5b9494436fbd056b46b) | [0xcccb…7eb1](https://unichain-sepolia.blockscout.com/tx/0xcccba741658fb064af02773c5c2200455045e852988933d71529fc11f8267eb1) | about 2 s |
| **Price on the other chain:** a Unichain price closes a Base position | Unichain → Base | [0x6294…7b7a](https://unichain-sepolia.blockscout.com/tx/0x6294386aa84333b9c6ffa8babbbc61b9d121e2953adb3cff90365f2b260b7b7a) | [0xc834…11cb](https://lasna.reactscan.net/tx/0xc8344d4a3bcfd68d3d0190d584e233cebaf46108aa819de096adccce381e11cb) | [0x0e7f…f63f](https://base-sepolia.blockscout.com/tx/0x0e7fb5705d54c4e971fd267105ad8ff23f2715a5f71f6ce37401b5e044a3f63f) | 1.4 s |
| **Price on the other chain:** a Base price closes a Unichain position | Base → Unichain | [0x1538…2a40](https://base-sepolia.blockscout.com/tx/0x15387d28d70cb16902b05a73fdebe9c33a340bc15196958118fc686826cf2a40) | [0xcb62…a390](https://lasna.reactscan.net/tx/0xcb627eb160dd9a0ee094ba0e478ac8850094741c8b62eb8b8d34ff406397a390) | [0x2552…ec77](https://unichain-sepolia.blockscout.com/tx/0x2552fea5bd82c455a01b1ea5b246d76cdfafb1f7c1f1da33e530fddfbc71ec77) | 1.6 s |
| **Move to the other chain** through Across | Base → Unichain | [0xf388…018c](https://base-sepolia.blockscout.com/tx/0xf38879a11925d52c3210f9ce10e8e0aebe04bf94c08ec4998030d5c4f89d018c) | [0xa7de…e555](https://lasna.reactscan.net/tx/0xa7deea21efc3fa9d0afdb0ede8e1e82505e59d0f086ca35e692cdf6c2d09e555) | [0xc06f…cef4](https://base-sepolia.blockscout.com/tx/0xc06f858abc415de364d1a7dd0c9b640fc250d8a063747a3e5a04333392bbcef4) → opened on Unichain [0x5829…97f1](https://unichain-sepolia.blockscout.com/tx/0x5829ca9f569fd185c93ff53a0fa347b56d6e54d35bad8a7e2c4c03ed4b9297f1) | 1.2 s to the deposit |
| Chained, step 2: buy back lower after the exit | Base → Base | [0x061d…4f03](https://base-sepolia.blockscout.com/tx/0x061d62f917be043175060974ca953d2954c5687b2ad2f9b9c431ef4686094f03) | [0xbd9d…9291](https://lasna.reactscan.net/tx/0xbd9d424af75dd59f54c00832b6043d4498969266f1fbe04d627b9fc00ce29291) | [0x89e8…e32e](https://base-sepolia.blockscout.com/tx/0x89e883c3cb072bced79a945b13680aea0c3956e0767e97cf21bea6e81707e32e) | 1.6 s |
| Copy a wallet: open a position | Base → Base | [0xe490…ec77](https://base-sepolia.blockscout.com/tx/0xe490bed59b3c65e4d1e0308d2bbcf53ebd0c58d2bea4257905e2f8fe60a5ec77) | [0x4654…4307](https://lasna.reactscan.net/tx/0x46542443a16b322a90ff13875dd023337454b9b0017ca54eb4140ddbfb704307) | [0xcebd…1761](https://base-sepolia.blockscout.com/tx/0xcebd77c2632dd941f790cee00c93ce2259f7194059ef5a9d633700ada7591761) | 1.0 s |
| Copy a wallet: a swap | Base → Base | [0xfd12…5027](https://base-sepolia.blockscout.com/tx/0xfd1276eb4196c6ca55a35cb7ede538f2595b65ccd94c555d1b10e817ab535027) | [0xdc64…0a09](https://lasna.reactscan.net/tx/0xdc64b136ee1c75f9cbeac93debf6c98f6e58fa007410a7aa1a9a1e0a8e1e0a09) | [0xc0ab…240c](https://base-sepolia.blockscout.com/tx/0xc0abfee6b7ba948eec921b9e10722d74c96ba26c85fce3413590b6369702240c) | 2.2 s |

The edge cases are on-chain too: a rule edited while its callback was in flight ([0x692f…450e](https://base-sepolia.blockscout.com/tx/0x692f244ae4d079e4f80a04a76e5c50d715ddd5ef0c8da6c0ae3cedc1c92e450e), skipped and charged) and a budget emptied in flight ([0xc8b2…0012](https://base-sepolia.blockscout.com/tx/0xc8b2fae8d2962efa5fe15fbdf5c6e2b3f7980091c4c68c7e74279dbf5e670012), skipped, the house float paid, proxy debt 0).

## Contracts

All verified on Sourcify. Contracts are redeployed as generations; the 111 loops on record were fired by generations 1 to 5 (the repository's `apps/indexer/src/deployments.ts` lists every one).

**Testnet (judged), generation 5, live now**

| Contract | Network | Address |
|---|---|---|
| **Watcher** (the reactive contract that runs rules) | Reactive Lasna (5318007) | [0x4B6f791d3CC1EAe892e590DE09A568562FF4966e](https://lasna.reactscan.net/address/0x4B6f791d3CC1EAe892e590DE09A568562FF4966e) |
| **Copier** (the reactive contract that copies wallets) | Reactive Lasna | [0x134d8E9d822A527b07427cb3fFE86951628bA5d3](https://lasna.reactscan.net/address/0x134d8E9d822A527b07427cb3fFE86951628bA5d3) |
| **Executor** | Base Sepolia (84532) | [0x44C58e6C289012a319fDF1679bc02fD2B1270791](https://base-sepolia.blockscout.com/address/0x44C58e6C289012a319fDF1679bc02fD2B1270791) |
| **Executor** | Unichain Sepolia (1301) | [0x81748de9FAecEb981DC37611a649924787dD3D62](https://unichain-sepolia.blockscout.com/address/0x81748de9FAecEb981DC37611a649924787dD3D62) |
| **CopyExecutor** | Base Sepolia | [0xD12782c17fdcBc1720EBCf5b8E745936814697F0](https://base-sepolia.blockscout.com/address/0xD12782c17fdcBc1720EBCf5b8E745936814697F0) |
| **CopyExecutor** | Unichain Sepolia | [0x2e7FbC0EbA3e47235eC4DA3BCf9884FCEB96838E](https://unichain-sepolia.blockscout.com/address/0x2e7FbC0EbA3e47235eC4DA3BCf9884FCEB96838E) |
| RuleBook · ActionBook · MoveBook · CopyBook (linked libraries, the same addresses on both chains) | Base · Unichain Sepolia | 0x56f2FD9DA342014776130EB5B976EeD4f1f7593d · 0xFBBaE9348374e00149eb8aE904CcF45Bf30C0dc7 · 0xaBcAf919d3BB1Ef2fe75f49084F76573f248d20f · 0xB3d02D877659169555CA0cfb028DAbCC5D7A21b5 |
| PriceMover ("Move the price") | Base · Unichain Sepolia | 0x9D69777eeFb0156E2Cc7FA989a3E22436A879777 · 0x7F6F3B0fB8A0F49bC33d2064f185036d1b89Fe36 |
| TestnetFunder (Try) | Base · Unichain Sepolia | 0x04c89888F628174fBA6eFa8cF8F95ABC4998719e · 0x61eC4263De7A7bFED39b48f795f80322D3E205fA |

**Earlier generations** (they fired the older proofs): generation 4, Watcher 0xfF2Cf14B3837F4F7639480115e71Ab746b1C343A, Executors 0x149F1d59DF38D4E90aBBfA7C3952233a0afb8258 (Base Sepolia) and 0xA683B48Fe94972467a5DB215A77f1d7b49a8eFF0 (Unichain Sepolia); generation 3, Watcher 0x562997F336dcB0DAD8e21d43a314fCA705C83ec4, Executors 0x87C4aA23E698dA905D30dd1Be768cdcF29390945 and 0x681165Ef2e04a969A4cB9640Ca65bf4F26764672; generation 2, Watcher 0x7350d6a5ebA2A6305Ca8b0Fafd37f87f54fC0cb3, Executors 0x221a99AABF1D342B47215b74f0Fa15f315564c91 and 0xa208543856F9C4b48324073CCB554cFefca069B8.

**Mainnet (live beta since 4 Dec 2026)**, the same code as generation 5. Its Watcher reacts only to an allowlist of <!-- after-deploy -->six pools<!-- /after-deploy -->; unaudited, small amounts.

| Contract | Network | Address |
|---|---|---|
| **Watcher** | Reactive mainnet (1597) | [0x4d42871Fa0b3b300E0712e9701249375E1FE95C8](https://reactscan.net/address/0x4d42871Fa0b3b300E0712e9701249375E1FE95C8) |
| **Copier** | Reactive mainnet | [0xE9D4E12Ce5031AAAb68Df67061DF7FB8Bc469a2b](https://reactscan.net/address/0xE9D4E12Ce5031AAAb68Df67061DF7FB8Bc469a2b) |
| **Executor** | Base (8453), Unichain (130) and Robinhood Chain (4663), the same address | [0x8c2816781B883aDdF46399fca45A9B2A2e3848d5](https://base.blockscout.com/address/0x8c2816781B883aDdF46399fca45A9B2A2e3848d5) |
| **CopyExecutor** | Base, Unichain and Robinhood Chain, the same address | [0xf139CcC14C23c9CD1eeCaAAeF797C3d80B6cB8D8](https://base.blockscout.com/address/0xf139CcC14C23c9CD1eeCaAAeF797C3d80B6cB8D8) |
| Libraries | Base, Unichain and Robinhood Chain | the same four addresses as on Testnet |

<!-- after-deploy: rows for Arbitrum, Robinhood Chain and HyperEVM go here --><!-- /after-deploy -->

All 33 Mainnet deploy and wiring transactions, with their fees ($0.28 in all), are in the repository's `MAINNET.md`.

## How Tsuneni meets the judging

| Criterion | How Tsuneni meets it | Check it |
|---|---|---|
| **Execution:** "We want to see the reactive transactions and the callbacks they trigger on-chain." | 111 Reactive actions on Testnet, every rule type, each with its origin, Reactive and callback transactions | The Proof table above · [Explore → Activity](https://app.tsuneni.84.46.247.92.sslip.io/explore/activity) |
| **Integration:** "Does the reactive contract do real work, or is it bolted on?" | The Watcher *is* the rule engine: it mirrors every rule, subscribes per pool, decides in `react()`, and keeps in-flight state, timeouts, backoff and auto-pause. Nothing off-chain decides | `contracts/src/Watcher.sol` |
| **Usefulness:** "Does it solve a problem real users have?" | An LP's out-of-range, exit and fee chores and a trader's orders, without a bot, a backend or custody; live on Mainnet as a beta | The problem, above · [Mainnet app](https://app.tsuneni.84.46.247.92.sslip.io/?mode=mainnet) |
| **Craft:** "Readable code, a working demo, and documentation someone else could follow." | A live app anyone can try with nothing installed, a docs site with captures of every screen, 100 focused contract tests run by CI, a README that links every claim to its code | [Docs](https://docs.tsuneni.84.46.247.92.sslip.io) · [llms-full.txt](https://docs.tsuneni.84.46.247.92.sslip.io/llms-full.txt) |
| **Every Second Counts:** "Latency numbers measured across the full loop, showing why the idea needs Reactive Omni" | Swap block to callback block for every action, beside a bot polling every second, plus a 30-day replay of 1-second ETH prices showing what the seconds cost a stop-loss | [Status](https://app.tsuneni.84.46.247.92.sslip.io/status) · Why every second counts, above |

The track's ideas, and where they are: **stop-loss and take-profit for DEX positions** (Close at a price, whichever first and trailing, on LP positions, plus orders); **vaults that rebalance as conditions shift** (Follow the price re-ranges a position; Keep a mix holds a wallet's two tokens at a target, and the position stays in your wallet instead of a vault); **liquidity that moves to wherever it's needed** (Move to another pool, or to the other chain through Across, on a price or when it earns more).

## Honest limits

- **Mainnet is a beta:** the same code, unaudited; the app asks for small amounts, and its Watcher reacts only to <!-- after-deploy -->six pools<!-- /after-deploy -->. Try, Move the price, the live loop and the demo trader are Testnet only, and copies can't run on Mainnet's native-ETH pools yet (a copy pulls both tokens through Permit2).
- **No Mainnet loop is on record yet.** Every proof here is on Testnet; `MAINNET.md` records the deploy and wiring transactions.
- **Ask Tsuneni needs an OpenAI key on the server,** and is offline on the live app today.
- **Test pools are thin, and their prices are their own.** A token order that finds no liquidity within its slippage gives the tokens back and says "Not filled"; 23 of the 111 loops ended that way. The app marks every Testnet price as a test price.
- **The bot comparison is five pairs**, from generation 3's contracts.
- **One swap triggers at most four callbacks;** rules past that act on the pool's next swap.
- **The Watcher's fuel is ours:** each reaction cost about 0.05 lREACT on Lasna; users pay only the callback's gas on the action chain.
- **The landing's live loop is pressed by our server** from its own key, with a daily cap; the rule it sets off runs on-chain like any other.

## Licence

MIT. Built on `reactive-lib-omni` and `reactive-test-lib` (omni) by Reactive Network, Uniswap v4-core and v4-periphery, Permit2 and Foundry's `forge-std`, each under its own licence.
