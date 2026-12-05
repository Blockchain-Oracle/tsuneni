# Tsuneni on Mainnet (live beta)

Deployed on **4 December 2026** between 07:41 and 07:53 UTC: the same contracts as Testnet's generation 5, on **Base** (8453) and **Unichain** (130) with the Watcher and the Copier on **Reactive mainnet** (1597). **Robinhood Chain** (4663) joined on **5 December 2026** at 17:31 UTC and **Arbitrum** (42161) at 18:05 UTC, with the same contracts at the same addresses; the **Hyperliquid hedge** (HyperEVM, 999) went live at 18:03 UTC. Every contract is verified on Sourcify (a match of its runtime bytecode against this source). The judged loop stays on Testnet (Reactive forbids mixing mainnet and testnet chains); Mainnet is a live beta: unaudited, small amounts.

- **App:** [mainnet.tsuneni.xyz](https://mainnet.tsuneni.xyz) (its own build, `NEXT_PUBLIC_MODE=mainnet`; the top bar's switch goes to Testnet)
- **Indexer:** [indexer-mainnet.tsuneni.xyz](https://indexer-mainnet.tsuneni.xyz/status) (its own database; `PONDER_MODE=mainnet`)
- **Address book:** [`packages/shared/addresses/mainnet.json`](packages/shared/addresses/mainnet.json) · deploy receipts in [`contracts/broadcast`](contracts/broadcast)

## Contracts

| Contract | Chain | Address |
|---|---|---|
| **Watcher** (the reactive contract that runs rules) | Reactive mainnet | [`0x4d42871Fa0b3b300E0712e9701249375E1FE95C8`](https://reactscan.net/address/0x4d42871Fa0b3b300E0712e9701249375E1FE95C8) · [Sourcify](https://repo.sourcify.dev/1597/0x4d42871Fa0b3b300E0712e9701249375E1FE95C8) |
| **Copier** (the reactive contract that copies followed wallets) | Reactive mainnet | [`0xE9D4E12Ce5031AAAb68Df67061DF7FB8Bc469a2b`](https://reactscan.net/address/0xE9D4E12Ce5031AAAb68Df67061DF7FB8Bc469a2b) · [Sourcify](https://repo.sourcify.dev/1597/0xE9D4E12Ce5031AAAb68Df67061DF7FB8Bc469a2b) |
| **Executor** | Base | [`0x8c2816781B883aDdF46399fca45A9B2A2e3848d5`](https://base.blockscout.com/address/0x8c2816781B883aDdF46399fca45A9B2A2e3848d5) · [Sourcify](https://repo.sourcify.dev/8453/0x8c2816781B883aDdF46399fca45A9B2A2e3848d5) |
| **Executor** | Unichain | [`0x8c2816781B883aDdF46399fca45A9B2A2e3848d5`](https://unichain.blockscout.com/address/0x8c2816781B883aDdF46399fca45A9B2A2e3848d5) · [Sourcify](https://repo.sourcify.dev/130/0x8c2816781B883aDdF46399fca45A9B2A2e3848d5) |
| **Executor** | Robinhood Chain | [`0x8c2816781B883aDdF46399fca45A9B2A2e3848d5`](https://robinhoodchain.blockscout.com/address/0x8c2816781B883aDdF46399fca45A9B2A2e3848d5) · [Sourcify](https://repo.sourcify.dev/4663/0x8c2816781B883aDdF46399fca45A9B2A2e3848d5) |
| **Executor** | Arbitrum | [`0x8c2816781B883aDdF46399fca45A9B2A2e3848d5`](https://arbiscan.io/address/0x8c2816781B883aDdF46399fca45A9B2A2e3848d5) · [Sourcify](https://repo.sourcify.dev/42161/0x8c2816781B883aDdF46399fca45A9B2A2e3848d5) |
| **CopyExecutor** | Base · Unichain · Robinhood Chain · Arbitrum | [`0xf139CcC14C23c9CD1eeCaAAeF797C3d80B6cB8D8`](https://base.blockscout.com/address/0xf139CcC14C23c9CD1eeCaAAeF797C3d80B6cB8D8) · [Unichain](https://unichain.blockscout.com/address/0xf139CcC14C23c9CD1eeCaAAeF797C3d80B6cB8D8) · [Robinhood Chain](https://robinhoodchain.blockscout.com/address/0xf139CcC14C23c9CD1eeCaAAeF797C3d80B6cB8D8) · [Arbitrum](https://arbiscan.io/address/0xf139CcC14C23c9CD1eeCaAAeF797C3d80B6cB8D8) |
| RuleBook · ActionBook · MoveBook · CopyBook (linked libraries, the same addresses on every chain) | Base · Unichain · Robinhood Chain · Arbitrum | `0x56f2FD9D…593d` · `0xFBBaE934…0Dc7` · `0xaBcAf919…d20f` · `0xB3d02D87…21b5` |
| **HedgeExecutor** (opens, grows and closes the hedge on Hyperliquid when the Watcher calls back) | HyperEVM | [`0x969A396693942fDE1aed9581EFedeb3f7518a7E9`](https://hyperevmscan.io/address/0x969A396693942fDE1aed9581EFedeb3f7518a7E9) · [Sourcify](https://repo.sourcify.dev/999/0x969A396693942fDE1aed9581EFedeb3f7518a7E9) |
| **HyperAccountFactory** (one HyperAccount per owner, which holds that owner's margin and short) | HyperEVM | [`0xE9D4E12Ce5031AAAb68Df67061DF7FB8Bc469a2b`](https://hyperevmscan.io/address/0xE9D4E12Ce5031AAAb68Df67061DF7FB8Bc469a2b) · [Sourcify](https://repo.sourcify.dev/999/0xE9D4E12Ce5031AAAb68Df67061DF7FB8Bc469a2b) |
| HedgeMath (linked library) | HyperEVM | [`0x328eAb161630c48461410e3493b58E019b5007E8`](https://repo.sourcify.dev/999/0x328eAb161630c48461410e3493b58E019b5007E8) |

One deployer, [`0x6721…F0C6`](https://base.blockscout.com/address/0x6721d2Df496dCeB495C9Ea3361B776b67359F0C6), deployed every chain in the same order, so each contract has the same address on Base, Unichain, Robinhood Chain and Arbitrum. The Executors call Uniswap v4's PositionManager and Permit2 on each chain, Reactive's callback proxy, Across's SpokePool for cross-chain Moves, and Uniswap v3's position manager for v3 → v4 moves (constructor arguments in the receipts).

## How it is wired

| Setting | Value | Read it back |
|---|---|---|
| Each Executor's Watcher | the Watcher above | `cast call 0x8c28…48d5 "watcher()(address)"` |
| Each CopyExecutor's Copier | the Copier above | `cast call 0xf139…B8D8 "copier()(address)"` |
| Peers (cross-chain Move) | Base ↔ Unichain, each other's Executor (Robinhood Chain and Arbitrum move within themselves) | `peer(uint256)` |
| Across routes | WETH → WETH 0.0005–0.5, USDC → USDC 1–1,000, both ways | `route(uint256,address)` |
| The Watcher's pools (rules can watch only these) | Base ETH/USDC 0.05% [`0x96d4…0c0a`](https://mainnet.tsuneni.xyz/explore/pools/base/0x96d4b53a38337a5733179751781178a2613306063c511b78cd02684739288c0a), Base ETH/USDC 0.30% [`0xe070…7eb9`](https://mainnet.tsuneni.xyz/explore/pools/base/0xe070797535b13431808f8fc81fdbe7b41362960ed0b55bc2b6117c49c51b7eb9), Unichain ETH/USDC 0.30% [`0x2593…b37c`](https://mainnet.tsuneni.xyz/explore/pools/unichain/0x25939956ef14a098d95051d86c75890cfd623a9eeba055e46d8dd9135980b37c), Robinhood Chain ETH/USDG 0.05% `0x387b…5982`, ETH/NVDA 0.05% `0x71f9…9a5c`, SPY/USDG 0.01% `0xe1ae…3288`, Arbitrum ETH/USDC 0.05% [`0x864a…03a8`](https://mainnet.tsuneni.xyz/explore/pools/arbitrum/0x864abca0a6202dba5b8868772308da953ff125b0f95015adbf89aaf579e903a8), ETH/USDC 0.30% [`0x03df…bde8`](https://mainnet.tsuneni.xyz/explore/pools/arbitrum/0x03df2300e83353309c1069ae3ea89c31b361a009f9c36a1de5c8f0afcc45bde8), WBTC/USDC 0.05% [`0x80c7…f500`](https://mainnet.tsuneni.xyz/explore/pools/arbitrum/0x80c735c5a0222241f211b3edb8df2ccefad94553ec18f1c29143f0399c78f500) | `allowPool` transactions below |
| A rule's smallest gas budget | 0.000015 ETH per chain (Watcher) · 0.00002 ETH (Copier) | `minBudget(uint256)` |

The pool list is the one thing Testnet doesn't have: on Mainnet the Watcher subscribes only to pools on its allowlist, so a stranger can't make it pay for reactions on a pool nobody here uses.

## Every transaction

49 transactions, all successful (times UTC; 1–33 on 4 December 2026, 34–49 on 5 December). Fees are read from each receipt, with Base's and Unichain's L1 data fee included.

| # | Time | Chain | What | Transaction | Block | Fee |
|---|---|---|---|---|---|---|
| 1 | 07:41:08 | Base | CopyBook library | [`0x512e…4957`](https://base.blockscout.com/tx/0x512ea44393e0077e33c4d7cc8d2978a6cd00dea75f0f6bc80f6c5f29a9254957) | 65,898,465 | 0.00002227 ETH |
| 2 | 07:41:10 | Base | RuleBook library | [`0x563e…4b45`](https://base.blockscout.com/tx/0x563ed76ea2b75e5e64d06cf17aea5a5d6b9ef3615e665fd624052c2e5e264b45) | 65,898,474 | 0.00002739 ETH |
| 3 | 07:41:11 | Base | ActionBook library | [`0x4c80…eaef`](https://base.blockscout.com/tx/0x4c80265d33a9739408352bee93f95cbba8218fcab94989bbf89fcac0888feaef) | 65,898,480 | 0.00002663 ETH |
| 4 | 07:41:13 | Base | MoveBook library | [`0x8788…b11b`](https://base.blockscout.com/tx/0x8788117cbf109955a2902c5782ce06f8b31af97cf7b6e4508568ab038c99b11b) | 65,898,487 | 0.00002994 ETH |
| 5 | 07:41:14 | Base | Executor | [`0xcd66…6d6e`](https://base.blockscout.com/tx/0xcd66955f33773fbb56427881a59cb1af888692236b278b33b949591ad6a16d6e) | 65,898,493 | 0.00003019 ETH |
| 6 | 07:41:15 | Base | CopyExecutor | [`0x2e5d…41f5`](https://base.blockscout.com/tx/0x2e5d95b764e46fd34787c0b7ea6e4f31b5f3c1c17ed1fab72c03674792a341f5) | 65,898,500 | 0.00002537 ETH |
| 7 | 07:41:17 | Base | Executor.setCopyExecutor | [`0x3b62…f705`](https://base.blockscout.com/tx/0x3b62cfc7b72e37f66f2a382e077e38d62f107d6e73026bd188cd480070b7f705) | 65,898,507 | 0.00000029 ETH |
| 8 | 07:47:49 | Unichain | CopyBook library | [`0xea8f…c30b`](https://unichain.blockscout.com/tx/0xea8f02da4ab63da05fd62ce9f15df3cd72cb7d36c721d072495db9e94e12c30b) | 65,622,110 | 0.00000219 ETH |
| 9 | 07:47:51 | Unichain | RuleBook library | [`0x60cf…2dfd`](https://unichain.blockscout.com/tx/0x60cf24ba7ee43f64095c8907fb29cd5f1fbe41ddbcfd5bad29b0e608a1ea2dfd) | 65,622,112 | 0.00000268 ETH |
| 10 | 07:47:53 | Unichain | ActionBook library | [`0xdb38…287e`](https://unichain.blockscout.com/tx/0xdb387f72d539b331f438e9cb3ffda52e0dc3f61fc093bf0da6e5989fb3da287e) | 65,622,114 | 0.00000262 ETH |
| 11 | 07:47:56 | Unichain | MoveBook library | [`0x63ae…1afa`](https://unichain.blockscout.com/tx/0x63aeaa31f4a25d817bbfe7ba7d29cf86a840877f7167c518ae61d08a79b11afa) | 65,622,117 | 0.00000296 ETH |
| 12 | 07:47:59 | Unichain | Executor | [`0x92a7…fcf0`](https://unichain.blockscout.com/tx/0x92a700ca5b459dbeaeeca2ad948100127e30f8ca83167146485dd30aaac1fcf0) | 65,622,120 | 0.00000292 ETH |
| 13 | 07:48:02 | Unichain | CopyExecutor | [`0xe604…361f`](https://unichain.blockscout.com/tx/0xe604db56d6b8a49c89b6a672cbeee03a080ff2420d57f6dce12fa0087fc5361f) | 65,622,123 | 0.00000247 ETH |
| 14 | 07:48:04 | Unichain | Executor.setCopyExecutor | [`0x556b…28ca`](https://unichain.blockscout.com/tx/0x556b4e698129f51b06a701c41bef7f763ae469999ec23c8c228a1dc79ae928ca) | 65,622,125 | 0.00000003 ETH |
| 15 | 07:48:35 | Reactive | Watcher (the reactive contract for rules) | [`0x096f…05ae`](https://reactscan.net/tx/0x096f211d01f6c6e9786727ca7329ef1a1c3522887bf32ba503053513616305ae) | 11,352,283 | 0.5130 REACT |
| 16 | 07:49:19 | Reactive | Copier (the reactive contract for follows) | [`0x1971…af2e`](https://reactscan.net/tx/0x19714342b8fa2ab3110aa2cdc60442a30f0cfe60708a136500dc24bdfdcbaf2e) | 11,352,339 | 0.4008 REACT |
| 17 | 07:50:29 | Reactive | Watcher.allowPool (Base ETH/USDC 0.05%) | [`0x3778…40cb`](https://reactscan.net/tx/0x37783f2468587b03846a499b0dfc923cf5ac6ab9e4872044d72a0f33ec5b40cb) | 11,352,426 | 0.0048 REACT |
| 18 | 07:50:32 | Reactive | Watcher.allowPool (Base ETH/USDC 0.30%) | [`0x2905…8dcd`](https://reactscan.net/tx/0x2905e8d5a2328e5be85ebfe008766b2d9da69569ccc37cc7c3ba0657b1a78dcd) | 11,352,429 | 0.0048 REACT |
| 19 | 07:50:34 | Reactive | Watcher.allowPool (Unichain ETH/USDC 0.30%) | [`0xab8a…7a3e`](https://reactscan.net/tx/0xab8a11763749394a658fc55d0b43e9c424cf2ab6c7ed4335eaa3b91288927a3e) | 11,352,432 | 0.0048 REACT |
| 20 | 07:50:38 | Reactive | Watcher.setMinBudget (Base) | [`0x2f37…82ac`](https://reactscan.net/tx/0x2f37a7fb2801eebf8a29e59d41b4c0732f7858749e321cf0e182b545db8e82ac) | 11,352,436 | 0.0046 REACT |
| 21 | 07:50:41 | Reactive | Watcher.setMinBudget (Unichain) | [`0xa935…a449`](https://reactscan.net/tx/0xa935803129c0d584d60dbe3f325a257ddbcbbb864ba907e11a83c13a28f4a449) | 11,352,440 | 0.0046 REACT |
| 22 | 07:50:43 | Reactive | Copier.setMinBudget (Base) | [`0x8bb5…c91d`](https://reactscan.net/tx/0x8bb5ee0aa0fb010db17e7022a00c25760ca620e43017c3d98d922b42c1d0c91d) | 11,352,443 | 0.0046 REACT |
| 23 | 07:50:46 | Reactive | Copier.setMinBudget (Unichain) | [`0x73c3…7212`](https://reactscan.net/tx/0x73c39275bd9e3bf55a6949800e481fc37ded55bcc1da75ef20089375bf4a7212) | 11,352,446 | 0.0046 REACT |
| 24 | 07:50:51 | Base | Executor.setWatcher (the Watcher on Reactive) | [`0x1b94…10b3`](https://base.blockscout.com/tx/0x1b9490bf6621a4ff9ff7f7330cada4494ad1a9f238e0f1d98e4deee4d49110b3) | 65,901,377 | 0.00000031 ETH |
| 25 | 07:50:54 | Base | Executor.setPeer (Unichain's Executor) | [`0x9b34…63ae`](https://base.blockscout.com/tx/0x9b348b06860a32e39f1ef2f14811e7d73ced05d8c565a97fbf7f174d50db63ae) | 65,901,393 | 0.00000035 ETH |
| 26 | 07:50:59 | Base | Executor.setRoute (WETH to Unichain, Across) | [`0xf55b…c1a8`](https://base.blockscout.com/tx/0xf55b33ae4e1fc9b91cb921b5f33802c2951bbeec438ea9670cf2f89293ddc1a8) | 65,901,420 | 0.00000051 ETH |
| 27 | 07:50:59 | Unichain | Executor.setWatcher (the Watcher on Reactive) | [`0x958a…fb47`](https://unichain.blockscout.com/tx/0x958a5f1c52e7df368eccc966a715aad8d7d7eb3a856bc7ea768655cf9596fb47) | 65,622,300 | 0.00000004 ETH |
| 28 | 07:51:04 | Unichain | Executor.setPeer (Base's Executor) | [`0x2ff9…4585`](https://unichain.blockscout.com/tx/0x2ff928af5e329d3dab3cbd08a9744863b25d929bd8798f8c7088ed03f3d84585) | 65,622,305 | 0.00000004 ETH |
| 29 | 07:51:08 | Unichain | Executor.setRoute (USDC to Base, Across) | [`0x13ff…ba1e`](https://unichain.blockscout.com/tx/0x13ff0ea71c20caa925b900449061276ead973ef0268d1aba8d3b230c14e5ba1e) | 65,622,309 | 0.00000004 ETH |
| 30 | 07:52:00 | Base | CopyExecutor.setCopier (the Copier on Reactive) | [`0x7aea…2b3c`](https://base.blockscout.com/tx/0x7aeaebfc1e78a9e70854ed4acd8f2f1cc57589cb711ef03c806d6f8d964d2b3c) | 65,901,724 | 0.00000044 ETH |
| 31 | 07:52:04 | Base | Executor.setRoute (USDC to Unichain, Across) | [`0xce40…259d`](https://base.blockscout.com/tx/0xce40379d0d53a5e3cf70dc836c8b5ea52a791c72a5b46bf6facf29898b25259d) | 65,901,743 | 0.00000063 ETH |
| 32 | 07:52:07 | Unichain | CopyExecutor.setCopier (the Copier on Reactive) | [`0x9f3a…6673`](https://unichain.blockscout.com/tx/0x9f3a43af2b83e7fadd06bc14fef8e9d4892f031974ad8a4ac453d83b27366673) | 65,622,368 | 0.00000003 ETH |
| 33 | 07:52:35 | Unichain | Executor.setRoute (WETH to Base, Across) | [`0xf23b…352a`](https://unichain.blockscout.com/tx/0xf23b02319fd2f979693a8e29696b731371b37a8b48d89736fde3c19fe6b9352a) | 65,622,396 | 0.00000004 ETH |
| 34 | 17:31:00 | Robinhood Chain | CopyBook library | [`0x03b5…af8b`](https://robinhoodchain.blockscout.com/tx/0x03b514adf17dc239d421fc647cf5d74962dedc52d0f4f7ade321f7ab6192af8b) | 130,827,457 | 0.00007456 ETH |
| 35 | 17:31:04 | Robinhood Chain | RuleBook library | [`0xf00d…3e22`](https://robinhoodchain.blockscout.com/tx/0xf00d85bb69bc9e086d30b4e2e6a0fe8ffd4fbf8ed776bf437536119508833e22) | 130,827,490 | 0.00009039 ETH |
| 36 | 17:31:07 | Robinhood Chain | ActionBook library | [`0x0f7f…f56e`](https://robinhoodchain.blockscout.com/tx/0x0f7f1b579a0d8fa10d6867a5a1739f1e5a0734c99afe887d9e70e4f8092bf56e) | 130,827,520 | 0.00008793 ETH |
| 37 | 17:31:10 | Robinhood Chain | MoveBook library | [`0x57b1…3c4c`](https://robinhoodchain.blockscout.com/tx/0x57b19de84683f97e404bf7b3a7b87605589abb9656a04120367651accbc53c4c) | 130,827,552 | 0.00009976 ETH |
| 38 | 17:31:14 | Robinhood Chain | Executor | [`0x38ec…a668`](https://robinhoodchain.blockscout.com/tx/0x38ec26c80743f94a175b7988a5cd22055a7ed46b84598bf5732c6a596a52a668) | 130,827,586 | 0.00010022 ETH |
| 39 | 17:31:17 | Robinhood Chain | CopyExecutor | [`0x33c7…28e6`](https://robinhoodchain.blockscout.com/tx/0x33c76b0577c8b39eaede9ebc3b100a06801462adf2c5de3278c825f1063b28e6) | 130,827,618 | 0.0000841 ETH |
| 40 | 17:31:20 | Robinhood Chain | Executor.setCopyExecutor | [`0xe63c…6cff`](https://robinhoodchain.blockscout.com/tx/0xe63c28d3dbc5f8e952bd918e26baba954463dba1481124c6d6d6d74924146cff) | 130,827,651 | 0.00000096 ETH |
| 41 | 17:32:10 | Robinhood Chain | Executor.setWatcher (the Watcher on Reactive) | [`0xa5fa…36b8`](https://robinhoodchain.blockscout.com/tx/0xa5fafdd6e1279df56a5aa5fe6272d398d78a4bfff13619c9663257bb800936b8) | 130,828,127 | 0.00000095 ETH |
| 42 | 17:32:17 | Robinhood Chain | CopyExecutor.setCopier (the Copier on Reactive) | [`0x617c…a0fc`](https://robinhoodchain.blockscout.com/tx/0x617c65a0047830e382511e10e52c33ed65166399d631c18f068e6cf537d5a0fc) | 130,828,190 | 0.00000095 ETH |
| 43 | 17:32:56 | Reactive | Watcher.addChain (Robinhood Chain) | [`0x63a4…e576`](https://reactscan.net/tx/0x63a4f1068cad7f699ecc99712b052b692007c8f20df911e9d7f123c2445ce576) | 11,505,134 | 0.0129 REACT |
| 44 | 17:32:59 | Reactive | Watcher.allowPool (Robinhood ETH/USDG 0.05%) | [`0x8ff6…387d`](https://reactscan.net/tx/0x8ff6f063d6228671decdaa8c3d05fe656214e51b6715fcb13daf4bfbb691387d) | 11,505,138 | 0.0048 REACT |
| 45 | 17:33:02 | Reactive | Watcher.allowPool (Robinhood ETH/NVDA 0.05%) | [`0x3d75…306c`](https://reactscan.net/tx/0x3d75506637b215123ca16c0c12ee631beddf11f6a21d10a14d11e44c13fb306c) | 11,505,142 | 0.0048 REACT |
| 46 | 17:33:06 | Reactive | Watcher.allowPool (Robinhood SPY/USDG 0.01%) | [`0x408a…ba9d`](https://reactscan.net/tx/0x408a64254fea3435e62e6e1c5ceca599f8ebe79b733177aa63797c394855ba9d) | 11,505,146 | 0.0048 REACT |
| 47 | 17:33:09 | Reactive | Watcher.setMinBudget (Robinhood Chain) | [`0x789c…7d5c`](https://reactscan.net/tx/0x789ce0b45e8e9d2e66462fd32cdd961ee59e670dcc5cf7e8551673db2d817d5c) | 11,505,150 | 0.0046 REACT |
| 48 | 17:33:12 | Reactive | Copier.addChain (Robinhood Chain) | [`0x5e81…1c6b`](https://reactscan.net/tx/0x5e81dc1e01393ecc70418306de828ae5278464e527a91b2fefed436897d01c6b) | 11,505,154 | 0.0219 REACT |
| 49 | 17:33:15 | Reactive | Copier.setMinBudget (Robinhood Chain) | [`0xc9fa…b7e2`](https://reactscan.net/tx/0xc9fa0a284338bdadb7070d928de2ba1634afd1682c790faa3735ca7c96a0b7e2) | 11,505,158 | 0.0046 REACT |
| 50 | 18:03:30 | HyperEVM | HedgeMath library | [`0x50ee…0130`](https://hyperevmscan.io/tx/0x50ee488e4acbeb455a8d8397bd5cf5b84a2632ec3997ae593f88afbf6b0d0130) | 53,107,298 | 0.0003092 HYPE |
| 51 | 18:03:33 | HyperEVM | HyperAccountFactory | [`0x815a…feb4`](https://hyperevmscan.io/tx/0x815a82ce7b4c4f6e81efc3984d65cd2019125f03cc998add77d12573c262feb4) | 53,107,301 | 0.00064039 HYPE |
| 52 | 18:04:32 | HyperEVM | HedgeExecutor (the Watcher and Reactive's callback proxy set in its constructor) | [`0x0d22…c6f4`](https://hyperevmscan.io/tx/0x0d225e1085263a4c502cafaf468d8d4c4f566982105ddc653df8b707f40bc6f4) | 53,107,361 | 0.0022 HYPE |
| 53 | 18:05:11 | Reactive | Watcher.addChain (HyperEVM, the HedgeExecutor) | [`0xb0bb…8496`](https://reactscan.net/tx/0xb0bb24b13f6295b84b3986ed72555250c8d94f5e84e94b68ac17c763f9e78496) | 11,507,580 | 0.0129 REACT |
| 54 | 18:05:14 | Reactive | Watcher.setMinBudget (HyperEVM) | [`0x6c28…c0b2`](https://reactscan.net/tx/0x6c281eb8ec6483ff1077c7662c94d4b7573cdb41b0e2521739c68bf22141c0b2) | 11,507,583 | 0.0046 REACT |
| 55 | 18:05:38 | Arbitrum | CopyBook library | [`0x62f6…db25`](https://arbiscan.io/tx/0x62f62ac68354a25c8748ca51224671aa821e53d28288d42c6662874e50c9db25) | 530,524,390 | 0.00007314 ETH |
| 56 | 18:05:41 | Arbitrum | RuleBook library | [`0x5421…2c81`](https://arbiscan.io/tx/0x5421ee67a81cced9ccf44711a78c0608db6d6fc0846db700895cd7680d8e2c81) | 530,524,404 | 0.00009087 ETH |
| 57 | 18:05:43 | Arbitrum | ActionBook library | [`0xbd9d…7a51`](https://arbiscan.io/tx/0xbd9d9f584e66d23fc250349c5457ac6e3a97d3ed112e09e84d2a391d11067a51) | 530,524,410 | 0.00008745 ETH |
| 58 | 18:05:46 | Arbitrum | MoveBook library | [`0x6062…d8d6`](https://arbiscan.io/tx/0x6062004f30d309800981674c45af3706dfe1b70d432074ffbed1a0086025d8d6) | 530,524,423 | 0.00009838 ETH |
| 59 | 18:05:50 | Arbitrum | Executor | [`0x5cfe…2005`](https://arbiscan.io/tx/0x5cfe62e94cf759c7b7bc881477fc6349d8c1986b8c99040222a13d5a04da2005) | 530,524,437 | 0.00009995 ETH |
| 60 | 18:05:53 | Arbitrum | CopyExecutor | [`0xd19c…9b8c`](https://arbiscan.io/tx/0xd19c554d8997f46e99161e1ea4b00abd7bb45ac6e97502236440a9e8d8eb9b8c) | 530,524,450 | 0.00008338 ETH |
| 61 | 18:05:56 | Arbitrum | Executor.setCopyExecutor | [`0xae5a…cd6c`](https://arbiscan.io/tx/0xae5a58adfbdafdccf97908632aeef8e9a297aecf8048f45792ad4fbbf5f2cd6c) | 530,524,463 | 0.00000095 ETH |
| 62 | 18:08:29 | Arbitrum | Executor.setWatcher (the Watcher on Reactive) | [`0x268a…e533`](https://arbiscan.io/tx/0x268acd818fd5140a4de900522cbadaffbe127dcb2fcbfe85e5720b3661c4e533) | 530,525,073 | 0.00000095 ETH |
| 63 | 18:08:32 | Arbitrum | CopyExecutor.setCopier (the Copier on Reactive) | [`0x750e…7d04`](https://arbiscan.io/tx/0x750e656bddf7b362e9eb6e1f7e372e344472fd38709764fb0e6c78174a277d04) | 530,525,085 | 0.00000095 ETH |
| 64 | 18:08:47 | Reactive | Watcher.addChain (Arbitrum) | [`0xc142…a48c`](https://reactscan.net/tx/0xc142721831155db515fe656bc05a88fd84e422ff92ec090775027686ac97a48c) | 11,507,854 | 0.0129 REACT |
| 65 | 18:08:50 | Reactive | Watcher.allowPool (Arbitrum ETH/USDC 0.05%) | [`0x0464…4e24`](https://reactscan.net/tx/0x04643913e183927f70c4852f38a8d5159d1a54b2d62b16c7353b6dd8c1144e24) | 11,507,858 | 0.0048 REACT |
| 66 | 18:08:53 | Reactive | Watcher.allowPool (Arbitrum ETH/USDC 0.30%) | [`0x1570…66c2`](https://reactscan.net/tx/0x1570eec6170330ea89fe3539173b8191cb79ea70286d6ede7e26a3737d6f66c2) | 11,507,861 | 0.0048 REACT |
| 67 | 18:08:56 | Reactive | Watcher.allowPool (Arbitrum WBTC/USDC 0.05%) | [`0x3311…d5b5`](https://reactscan.net/tx/0x3311ca12f6016073444cd138634f577a8817bdb9d74211ca19469e1fdbedd5b5) | 11,507,865 | 0.0048 REACT |
| 68 | 18:08:59 | Reactive | Watcher.setMinBudget (Arbitrum) | [`0xf611…2caa`](https://reactscan.net/tx/0xf6118f5774a7f9b0dca698ba7fb284b7cf7db16c4c5d4e3fdfe0a2ed63d42caa) | 11,507,869 | 0.0046 REACT |
| 69 | 18:09:02 | Reactive | Copier.addChain (Arbitrum) | [`0xb340…ca1f`](https://reactscan.net/tx/0xb340c938fab7d7c1901c9fe60d4692c83efb5ce58a6b297996eb154a54c4ca1f) | 11,507,873 | 0.0219 REACT |
| 70 | 18:09:05 | Reactive | Copier.setMinBudget (Arbitrum) | [`0x7c82…2ac5`](https://reactscan.net/tx/0x7c8274d97877d20330f91f7fb8fca301730c6acff89435345424dcf15d902ac5) | 11,507,877 | 0.0046 REACT |

**Cost:** 0.000164 ETH on Base, 0.000016 ETH on Unichain and 0.947 REACT on Reactive: about **$0.28** in all at the day's prices (ETH $1,548, REACT $0.0017). Robinhood Chain (34–49): 0.00054 ETH there and 0.058 REACT on Reactive, about **$0.70** at 5 December's ETH ($1,305). The hedge (50–54): 0.00315 HYPE on HyperEVM and 0.0175 REACT, about **$0.19** (HYPE $60.15). Arbitrum (55–70): 0.000536 ETH there and 0.058 REACT, about **$0.73** (ETH $1,354). **70 transactions, about $1.90 in all.**

## Fuel

A Reactive contract pays for its own reactions in REACT and stops if it falls into debt; an Executor keeps a small ETH float for callbacks no budget covers. Users pay their own callbacks' gas from their rule's budget on Base or Unichain.

| Holder | Funded with | Status |
|---|---|---|
| Watcher | REACT | 25 REACT (4 Dec 2026), no debt |
| Copier | REACT | 5 REACT (4 Dec 2026), no debt |
| Executor float (Base · Unichain) | ETH | Base 0.0005 ETH · Unichain 0.0005 ETH (4 Dec 2026) |
| CopyExecutor float (Base · Unichain) | ETH | Base 0.0002 ETH · Unichain 0.0002 ETH (4 Dec 2026) |

## Live loops

The first real loop on Mainnet (a swap, the Watcher's reaction on Reactive, the Executor's callback) is recorded here with its three transactions once the fuel is in.
