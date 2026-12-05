/** The docs site's own constants: where things live, and the words used everywhere. */

export const SITE = {
  name: "Tsuneni",
  title: "Tsuneni docs",
  /** 常に: always. */
  meaning: "always",
  motto: "Always on. Nothing to run.",
  tagline: "Your own rules for your Uniswap positions, run on-chain in about a second.",
  description:
    "Re-range, exit or trade at a price, even on another chain's price. Reactive acts on the swap itself: no bot, no backend, and the position stays in your wallet.",
  url: "https://docs.tsuneni.84.46.247.92.sslip.io",
  app: "https://app.tsuneni.84.46.247.92.sslip.io",
  status: "https://app.tsuneni.84.46.247.92.sslip.io/status",
  /** the demo video, its chapters and the live proof behind it */
  demo: "https://app.tsuneni.84.46.247.92.sslip.io/demo",
  indexer: "https://indexer-testnet.tsuneni.84.46.247.92.sslip.io",
  repo: "https://github.com/Blockchain-Oracle/tsuneni",
  reactive: "https://reactive.network",
} as const

/** Where the docs start, and the first page of each section (the top tabs). */
export const DOCS = {
  base: "/docs",
  start: "/docs/guide",
  how: "/docs/how-it-works",
  reactive: "/docs/reactive",
  build: "/docs/build",
} as const

/** Link previews: one size for every page. */
export const OG = { width: 1200, height: 630 } as const

/** Explorers, for the proof tables. */
export const EXPLORER = {
  base: "https://base-sepolia.blockscout.com",
  unichain: "https://unichain-sepolia.blockscout.com",
  lasna: "https://lasna.reactscan.net",
} as const
