// Try on Testnet: what a test wallet is given, when it's topped up, and the limits that keep the reserve alive
// (context/product-fidelity/flows/first-run.md). Shared by the funding route and the checklist card.
import { parseEther, parseUnits } from "viem";

/** Per chain, per test wallet: the first grant, and the level below which a visit tops it up to the grant again. */
// Sized to what a first position needs: the preset puts in ≈ 0.001 WETH and the USDC to match (≈ 3.2), plus gas.
export const TRY_GRANT = {
  eth: { grant: parseEther("0.0003"), below: parseEther("0.0001") }, // its own gas (≈ 100 transactions with L1 fees)
  weth: { grant: parseEther("0.0012"), below: parseEther("0.0004") },
  usdc: { grant: parseUnits("4", 6), below: parseUnits("1", 6) },
  budget: { grant: parseEther("0.0002"), below: parseEther("0.00004") }, // ≈ 50 actions, topped up under ≈ 10
} as const;

export const TRY_LIMITS = {
  /** top-ups a day, per chain, per address (reset 00:00 UTC) */
  topUpsPerDay: 3,
  /** new test wallets a day per IP address (IPv6 counted per /64) */
  walletsPerIpPerDay: 25,
  /** new wallets the judge link may fund in all (it skips the human check, the per-IP limit and the reserve floor) */
  judgeWallets: 10,
  /** the judge link works until this moment (TRY_JUDGE_UNTIL on the server, ISO; the end of judging by default) */
  judgeUntil: Date.parse(process.env.TRY_JUDGE_UNTIL ?? "2026-12-20T00:00:00Z"),
  /** grants sent in one TestnetFunder transaction */
  batch: 10,
  /** wallets' worth of grants held back for the judge link: public Try stops at this floor (`try-reserve-empty`).
   *  Set by TRY_RESERVE_FLOOR on the server (10 once the judge link exists; 0 before it). */
  reserveFloorWallets: BigInt(process.env.TRY_RESERVE_FLOOR ?? "10"),
} as const;

/** The faucets a visitor can use themselves when ours can't send (`try-limit`, `try-reserve-empty`, `faucet-down`). */
export const PUBLIC_FAUCETS = [
  { label: "Base Sepolia ETH", href: "https://www.alchemy.com/faucets/base-sepolia" },
  { label: "Unichain Sepolia ETH", href: "https://faucet.quicknode.com/unichain/sepolia" },
  { label: "Circle USDC", href: "https://faucet.circle.com" },
] as const;

/** A test wallet's rules expire after a week without a visit (renewed on each visit, near expiry only). */
export const TRY_RULE_TTL_S = 7 * 86_400;
