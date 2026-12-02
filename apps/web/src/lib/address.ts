import { type Address, getAddress, isAddress } from "viem";

/** Any casing of a valid address, checksummed; null for anything else. A pasted address with a broken checksum
 * still names the same account, so it isn't refused. */
export const asAddress = (v: string): Address | null => {
  const s = v.trim();
  return isAddress(s, { strict: false }) ? getAddress(s.toLowerCase()) : null;
};
