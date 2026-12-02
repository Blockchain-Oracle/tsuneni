// Try on Testnet: what a test wallet is given, when it's topped up, and the limits that keep the reserve alive
// (context/product-fidelity/flows/first-run.md). Shared by the funding route and the checklist card.
import { parseEther, parseUnits } from "viem";

/** Per chain, per test wallet: the first grant, and the level below which a visit tops it up to the grant again. */
export const TRY_GRANT = {
  eth: { grant: parseEther("0.0005"), below: parseEther("0.0001") }, // its own gas (≈ 150 transactions)
  weth: { grant: parseEther("0.002"), below: parseEther("0.0005") },
  usdc: { grant: parseUnits("5", 6), below: parseUnits("1", 6) },
  budget: { grant: parseEther("0.0002"), below: parseEther("0.00004") }, // ≈ 50 actions, topped up under ≈ 10
} as const;

export const TRY_LIMITS = {
  /** top-ups a day, per chain, per address (reset 00:00 UTC) */
  topUpsPerDay: 3,
  /** new test wallets a day per IP address (IPv6 counted per /64) */
  walletsPerIpPerDay: 25,
  /** grants sent in one TestnetFunder transaction */
  batch: 10,
  /** wallets' worth of grants held back for the judge link: public Try stops at this floor (`try-reserve-empty`) */
  reserveFloorWallets: 10n,
} as const;

/** The faucets a visitor can use themselves when ours can't send (`try-limit`, `try-reserve-empty`, `faucet-down`). */
export const PUBLIC_FAUCETS = [
  { label: "Base Sepolia ETH", href: "https://www.alchemy.com/faucets/base-sepolia" },
  { label: "Unichain Sepolia ETH", href: "https://faucet.quicknode.com/unichain/sepolia" },
  { label: "Circle USDC", href: "https://faucet.circle.com" },
] as const;

/** A test wallet's rules expire after a week without a visit (renewed on each visit, near expiry only). */
export const TRY_RULE_TTL_S = 7 * 86_400;
