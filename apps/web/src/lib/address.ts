import { type Address, getAddress, isAddress } from "viem";

/** Any casing of a valid address, checksummed; null for anything else. A pasted address with a broken checksum
 * still names the same account, so it isn't refused. */
export const asAddress = (v: string): Address | null => {
  const s = v.trim();
  return isAddress(s, { strict: false }) ? getAddress(s.toLowerCase()) : null;
};

/** The id of a wallet page's tab row. It sits below the fold, so a link that answers with a tab (Ask Tsuneni's
 *  starters, the bell) lands on it rather than on a page that looks unchanged. */
export const WALLET_TABS = "wallet-tabs";

/** A position page's Activity (a desktop and a phone section, both marked): what a position's rules did. */
export const POSITION_ACTIVITY = "activity";

/** A wallet's page on one tab, scrolled to the tabs; with no address, Portfolio (the connected wallet, or the demo's). */
export const walletTabHref = (address: string | null | undefined, tab: "positions" | "tokens" | "rules" | "activity" | "copying" | "trades") =>
  `/portfolio${address ? `/${address}` : ""}?tab=${tab}#${WALLET_TABS}`;
