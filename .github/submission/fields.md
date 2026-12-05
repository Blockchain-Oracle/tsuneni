# DoraHacks submission: Tsuneni · Reactive Omni Buildathon

Every field of the DoraHacks form, in its order, ready to paste. The form has two parts: **Create a new Build** (the public project page) and **Build Submission** (the track and the organiser questions, which only organisers see). DoraHacks publishes no length limits for these fields; the brief description stays under 200 characters. One Build enters one track (`is_multi_tracks_allowed: false`). Deadline: **2026-12-05 20:00 UTC (21:00 WAT)**.

## Part 1 · Create a new Build

| Field | Value |
|---|---|
| Logo | The seal (常 on vermilion), `.github/submission/logo.png` (512 × 512) |
| Name | Tsuneni |
| Brief description (156 characters) | Your Uniswap rules, run on-chain by Reactive Network in about a second. <!-- after-deploy -->Re-range, exit or move when the price says.<!-- /after-deploy --> No bot, and it never leaves your wallet. |
| Tags | Reactive Network · Uniswap v4 · DeFi · Automation · Base · Unichain · Cross-chain · Copy trading |
| Team info | **(Abu)** |
| Project website | https://app.tsuneni.84.46.247.92.sslip.io |
| GitHub repo (required) | https://github.com/Blockchain-Oracle/tsuneni (**private today: make it public before submitting**) |
| Video (required) | Until the narrated video is on YouTube: https://app.tsuneni.84.46.247.92.sslip.io/demo/walkthrough.mp4 (2:09, captioned, no sound, from real screens of the live app and Reactscan; https://app.tsuneni.84.46.247.92.sslip.io/demo plays it with chapters and the latest loops beside it). Replace with the YouTube link once it's up |
| Website | https://docs.tsuneni.84.46.247.92.sslip.io |
| X | **(Abu, if Tsuneni has an account)** |
| Other | https://t.me/TsuneniBot · https://app.tsuneni.84.46.247.92.sslip.io/?mode=mainnet (the Mainnet beta) · https://app.tsuneni.84.46.247.92.sslip.io/mcp (the AI connector) · https://docs.tsuneni.84.46.247.92.sslip.io/llms-full.txt (the docs as one file, for AI-assisted review) |
| Contact info (organisers only) | **(Abu)** |
| Description | The whole of `dorahacks.md` (banner and pictures uploaded through the editor) |

## Part 2 · Build Submission

**Build:** Tsuneni · **Track:** Every Second Counts

### Deployed contract addresses, and which network (Reactive mainnet or Lasna)? (required)

Judged on **Reactive Lasna** (testnet), with **Base Sepolia** and **Unichain Sepolia** as the action chains. All verified on Sourcify. Also live as a beta on **Reactive mainnet** with Base, Unichain and Robinhood Chain (same code).

Testnet, generation 5 (live now):
- Watcher (the reactive contract that runs every rule), Lasna: 0x4B6f791d3CC1EAe892e590DE09A568562FF4966e
- Copier (the reactive contract for copy trading), Lasna: 0x134d8E9d822A527b07427cb3fFE86951628bA5d3
- Executor, Base Sepolia: 0x44C58e6C289012a319fDF1679bc02fD2B1270791
- Executor, Unichain Sepolia: 0x81748de9FAecEb981DC37611a649924787dD3D62
- CopyExecutor, Base Sepolia: 0xD12782c17fdcBc1720EBCf5b8E745936814697F0
- CopyExecutor, Unichain Sepolia: 0x2e7FbC0EbA3e47235eC4DA3BCf9884FCEB96838E
- Libraries (same addresses on both chains): RuleBook 0x56f2FD9DA342014776130EB5B976EeD4f1f7593d, ActionBook 0xFBBaE9348374e00149eb8aE904CcF45Bf30C0dc7, MoveBook 0xaBcAf919d3BB1Ef2fe75f49084F76573f248d20f, CopyBook 0xB3d02D877659169555CA0cfb028DAbCC5D7A21b5
- PriceMover (test helper that moves a pool's price): Base Sepolia 0x9D69777eeFb0156E2Cc7FA989a3E22436A879777, Unichain Sepolia 0x7F6F3B0fB8A0F49bC33d2064f185036d1b89Fe36
- TestnetFunder (funds Try wallets): Base Sepolia 0x04c89888F628174fBA6eFa8cF8F95ABC4998719e, Unichain Sepolia 0x61eC4263De7A7bFED39b48f795f80322D3E205fA

Earlier Testnet generations (they fired the older proofs):
- Generation 4: Watcher 0xfF2Cf14B3837F4F7639480115e71Ab746b1C343A; Executors 0x149F1d59DF38D4E90aBBfA7C3952233a0afb8258 (Base Sepolia), 0xA683B48Fe94972467a5DB215A77f1d7b49a8eFF0 (Unichain Sepolia)
- Generation 3: Watcher 0x562997F336dcB0DAD8e21d43a314fCA705C83ec4; Executors 0x87C4aA23E698dA905D30dd1Be768cdcF29390945, 0x681165Ef2e04a969A4cB9640Ca65bf4F26764672
- Generation 2: Watcher 0x7350d6a5ebA2A6305Ca8b0Fafd37f87f54fC0cb3; Executors 0x221a99AABF1D342B47215b74f0Fa15f315564c91, 0xa208543856F9C4b48324073CCB554cFefca069B8

Mainnet beta (deployed 4 Dec 2026; Robinhood Chain 5 Dec):
- Watcher, Reactive mainnet (1597): 0x4d42871Fa0b3b300E0712e9701249375E1FE95C8
- Copier, Reactive mainnet: 0xE9D4E12Ce5031AAAb68Df67061DF7FB8Bc469a2b
- Executor, Base (8453), Unichain (130) and Robinhood Chain (4663), same address: 0x8c2816781B883aDdF46399fca45A9B2A2e3848d5
- CopyExecutor, Base, Unichain and Robinhood Chain, same address: 0xf139CcC14C23c9CD1eeCaAAeF797C3d80B6cB8D8
- Libraries: the same four addresses as on Testnet
<!-- after-deploy: lines for Arbitrum, Robinhood Chain and HyperEVM go here --><!-- /after-deploy -->

### Transaction hashes showing the full loop, from origin event to callback. (required)

Origin (the swap) → Reactive (Lasna) → callback, all succeeded. 111 loops are on record, plus 10 copies; every one is listed with its three links in the repository's PROOFS.md and live at https://app.tsuneni.84.46.247.92.sslip.io/explore/activity

One of each kind:

1. Follow the price (re-range), Base Sepolia, 800 ms: origin 0xf380b3682fc0e5923b1e664c5c087cd765f64550afcac438b3406e49e4b3ce5a → Reactive 0x7f16151b067f35e621f3b8a8aeb32154ca7a8682015e478bfb28df7e7a219dff → callback 0xe31f799c5d58a01588f3dac290750bbbf399fbd176e35e798345e5b02ccf6dac
2. Follow the price, generation 5, Base Sepolia, 1.6 s: 0x0b34b169892c1759900057bbcb374bd1c87c3a37a26e53c2342edd526079827e → 0xc4ae8248b5c74ec35c9cd027eb45ccc468218f178c4902b6ae4320d9c24019b0 → 0x3a4d568353ae29eb95b4d6d398cf133f5851de60969c414608afd38b943aa846
3. Close at either level, Base Sepolia, 600 ms: 0x8e4dd4aea42163f4625bdad7119fd61d584a314940ef4c7f88d61906b7dc64f0 → 0x2bda426148dd320fdf399734ea1749817597b43105a8ecfd040b1ebd4661e759 → 0xe52f33a3cec5b83592cc8751620aab512a5cc03c1d7cc6bd0727008cd69c6712
4. Trailing close, Base Sepolia, 1.6 s: 0x60a8b4f161f9b9785c1e397b37f08d8b2b6f8872fdb83a0a746879d9dba0b16e → 0x8ae4f3084ccbde3a6428b37dffc0187d210d600db1a035a022210483c419fe11 → 0xd2dbeb61da6924d159265b5c77f963082fa42101b7524192f443a2403887c3af
5. Order (sell at a price), Base Sepolia, 1.6 s: 0xe46b7424e0aacc220ffb3eb8d5bfc61258774e43be40beda5119a63d31aeefc1 → 0xb0f32c95674b337be5ea4e572d1e8cae08fa7332239f4497453c688712e95bb1 → 0x425d2409de0021b60b06fc5c873415fa8da6c91c9a60fede3c0366742db30f00
6. Collect fees, Base Sepolia, 1.4 s: 0x061d62f917be043175060974ca953d2954c5687b2ad2f9b9c431ef4686094f03 → 0xbd9d424af75dd59f54c00832b6043d4498969266f1fbe04d627b9fc00ce29291 → 0xe50279c1296a43916bcb3e5bbc25ad5f0a31da9b36b4a4c5bca506a3095af355
7. Keep a mix (rebalance), Base Sepolia, 800 ms: 0x21f2fec37fd9308fcb7724c46b656c9256035f2b0b580b7000f5dc07a96d3900 → 0x45adc8cec43bf8e07771f8c71950f5c56ca0eadf2bc728439b455cab709f3096 → 0xf441da79785d3ea00ddc3fe27c75a25ba387d24d81ac392b7b213ac7179eb61a
8. Follow the price, Unichain Sepolia, about 2 s: 0x715affc1aaf82698e214e2fda6a79b330dad845a4d0bceaccb8540c3ddaacf11 → 0x77ef37f2f0dabbd57111d858c9c2caeff99bf06881e8f03756927caa6ca7d804 → 0xbcb0a56c7cec0acd2d86f2fa61b48ae4f9f09ff95ed39879d2d39cddc3d3094c
9. Stop-loss order, Unichain Sepolia, about 2 s: 0xc3bf06a3b4202bd7aa0d28050f062806ece09f7a28ff537fd450c979c03d9ca6 → 0xaadbc5ca4c52ca5559b57dbbf6c831b0cf282881b703c5b9494436fbd056b46b → 0xcccba741658fb064af02773c5c2200455045e852988933d71529fc11f8267eb1
10. Cross-chain price trigger (a Unichain price closes a Base position), 1.4 s: 0x6294386aa84333b9c6ffa8babbbc61b9d121e2953adb3cff90365f2b260b7b7a (Unichain) → 0xc8344d4a3bcfd68d3d0190d584e233cebaf46108aa819de096adccce381e11cb → 0x0e7fb5705d54c4e971fd267105ad8ff23f2715a5f71f6ce37401b5e044a3f63f (Base)
11. Cross-chain price trigger (a Base price closes a Unichain position), 1.6 s: 0x15387d28d70cb16902b05a73fdebe9c33a340bc15196958118fc686826cf2a40 (Base) → 0xcb627eb160dd9a0ee094ba0e478ac8850094741c8b62eb8b8d34ff406397a390 → 0x2552fea5bd82c455a01b1ea5b246d76cdfafb1f7c1f1da33e530fddfbc71ec77 (Unichain)
12. Move to the other chain through Across, 1.2 s to the deposit: 0xf38879a11925d52c3210f9ce10e8e0aebe04bf94c08ec4998030d5c4f89d018c → 0xa7deea21efc3fa9d0afdb0ede8e1e82505e59d0f086ca35e692cdf6c2d09e555 → 0xc06f858abc415de364d1a7dd0c9b640fc250d8a063747a3e5a04333392bbcef4 (Base); the position opened on Unichain with its rules in 0x5829ca9f569fd185c93ff53a0fa347b56d6e54d35bad8a7e2c4c03ed4b9297f1
13. Chained step (buy back lower after an exit), Base Sepolia, 1.6 s: 0x061d62f917be043175060974ca953d2954c5687b2ad2f9b9c431ef4686094f03 → 0xbd9d424af75dd59f54c00832b6043d4498969266f1fbe04d627b9fc00ce29291 → 0x89e883c3cb072bced79a945b13680aea0c3956e0767e97cf21bea6e81707e32e
14. Copy a wallet (open a position), Base Sepolia, 1.0 s: 0xe490bed59b3c65e4d1e0308d2bbcf53ebd0c58d2bea4257905e2f8fe60a5ec77 → 0x46542443a16b322a90ff13875dd023337454b9b0017ca54eb4140ddbfb704307 → 0xcebd77c2632dd941f790cee00c93ce2259f7194059ef5a9d633700ada7591761
15. Copy a wallet (a swap), Base Sepolia, 2.2 s: 0xfd1276eb4196c6ca55a35cb7ede538f2595b65ccd94c555d1b10e817ab535027 → 0xdc64b136ee1c75f9cbeac93debf6c98f6e58fa007410a7aa1a9a1e0a8e1e0a09 → 0xc0abfee6b7ba948eec921b9e10722d74c96ba26c85fce3413590b6369702240c

Explorers: Base Sepolia https://base-sepolia.blockscout.com/tx/<hash>, Unichain Sepolia https://unichain-sepolia.blockscout.com/tx/<hash>, Lasna https://lasna.reactscan.net/tx/<hash>.

### For Every Second Counts: what full-loop latency did you measure, and how?

**How:** latency = the callback's block time minus the origin swap's block time, per action, from real transactions. Base Sepolia stamps milliseconds (200 ms blocks); Unichain Sepolia stamps whole seconds, so its figures are whole seconds. Lasna's clock isn't used for the total. Our indexer computes it for every action from the chains (live at https://indexer-testnet.tsuneni.84.46.247.92.sslip.io/latency and on https://app.tsuneni.84.46.247.92.sslip.io/status ); `contracts/script/proof.py` does the same for one action from the command line (origin receipt → the Watcher's request on Lasna → the Executor's acknowledgement).

**Results (Testnet):**
- Base Sepolia swap → Base Sepolia action: **median 1.2 s, p90 1.8 s over 68 loops** (fastest 600 ms).
- Unichain Sepolia → Unichain Sepolia: about 2 s median, 3 s p90 (19 loops).
- A price on one chain acting on the other: 1.4 to 1.6 s median (4 loops).
- A followed wallet's trade → the copy: median 1.4 s (9 copies).
- A cross-chain Move through Across: 1.2 to 1.4 s from the swap to the Across deposit, then Across's own fill (in our first Move, the new position was open on the other chain with its rules about 3.8 s after the swap).

**Against a polling bot:** the same five swaps each set off one Reactive order and one order on a bot's own Executor instance, polling every second from the same machine and RPC with the same action code. Reactive: median 1.2 s, p90 1.8 s. Bot: median 1.0 s, p90 2.2 s. The loop passes through Reactive and back and still matches the most aggressive practical bot, with a tighter tail and no server to run, pay for or breach (`apps/baseline`, raw rows in `packages/shared/latency/testnet-baseline.json`).

**Why the seconds matter:** a 30-day replay of 1-second ETH prices (Binance ETHUSDT) at every fast fall through a round level: one stop in ten sold 9.6 bp lower or worse at 1 s, 31 bp at 7 s (Reactive's earlier block time) and 52 bp at 60 s (`apps/baseline/src/replay.ts`, `packages/shared/latency/price-replay.json`).

### Was this your first time building with Reactive? Your first smart contract?

**(Abu)**

### What was the hardest part of building with Reactive?

- **Making every callback pay for itself without ever putting the contract in debt.** The callback proxy charges the destination after the call through `pay()`; any debt stops delivery, and Omni's `AbstractPayer.pay` isn't virtual. So the Executor implements `IPayer` itself: it keeps the user whose rule is running in transient storage and charges that user's budget in `pay()`, under the proxy's 50k gas cap; it keeps a house float that never touches anyone's budget; and it skips cleanly when a budget is empty. On-chain proof: a budget emptied while its callback was in flight was skipped, the float paid, and the proxy's debt stayed 0.
- **Making sure an automated action can't set itself off again.** Our first live build re-ranged into the same range four times, because its own follow-up event triggered it again. The fix is a trigger buffer, a same-range skip and a daily cap, with a regression test through Reactive's metered harness.
- **Living with gas limits inside `react()`.** One swap can cross many rules; the Watcher keeps the nearest trigger per pool so a reaction stays under the cap, sends at most four callbacks per swap, and leaves the rest for the next swap.

### How did you hear about the buildathon?

**(Abu)**

## What Abu still does before pressing Submit

1. Make the repository public (it is private today): the README, PROOFS.md and every code link in the description point into it.
2. In the Description editor, upload `.github/submission/banner.png` as the first picture and swap it for the image link on the description's first line (that link is an earlier upload).
3. Fill Team info, Contact info and, if wanted, X, plus the two organiser questions marked (Abu).
4. Replace the Video link with the YouTube link if the narrated video is uploaded in time (and set it on the app's `/demo` through `FILM.youtube` or `NEXT_PUBLIC_DEMO_VIDEO`).
5. If you want judges to skip Try's human check and per-IP limit, give them the judge link (the app's address with `?judge=<code>`: 10 wallets, until 20 Dec) in an organisers-only field. The code lives in your secrets; never put it in a public file.
6. Paste fields without the `<!-- after-deploy -->` comments (they mark what changes once Arbitrum, Robinhood Chain and the hedge are live).
7. Press **Submit** in the Build Submission dialog before 20:00 UTC (21:00 WAT).
