// A cross-chain Move's bridge leg, as Across reports it, while our own index hasn't seen it arrive. Across's testnet
// index can lag or mislabel a fill (a filled Testnet deposit has read "expired"), so the app's word on arrival is the
// destination Executor's own event, from our index; Across's status is shown only while a Move is still bridging, and
// named as Across's.
import { useQuery } from "@tanstack/react-query";
import { IS_TESTNET } from "@/modes/testnet";

const acrossApi = () => (IS_TESTNET ? "https://testnet.across.to/api" : "https://app.across.to/api");

export type AcrossStatus = {
  status: "filled" | "pending" | "expired" | "refunded" | "slowFillRequested" | string;
  fillTx: string | null;
  depositRefundTxHash: string | null;
  destinationChainId: number | null;
};

export function useAcrossStatus(originChainId: number | null | undefined, depositId: string | null | undefined, enabled = true) {
  return useQuery<AcrossStatus | null>({
    queryKey: ["across", originChainId, depositId],
    enabled: enabled && !!originChainId && !!depositId,
    refetchInterval: 15_000,
    retry: 1,
    queryFn: async () => {
      const r = await fetch(`${acrossApi()}/deposit/status?originChainId=${originChainId}&depositId=${depositId}`, { cache: "no-store" });
      if (r.status === 404) return null; // not indexed by Across yet
      if (!r.ok) throw new Error(`across ${r.status}`);
      return (await r.json()) as AcrossStatus;
    },
  });
}

/** Across's status in a person's words. */
export function acrossWords(s: AcrossStatus | null | undefined): string {
  if (!s) return "Across hasn't indexed the deposit yet";
  switch (s.status) {
    case "filled":
      return "Across filled it; the position opens as the fill lands";
    case "pending":
    case "slowFillRequested":
      return "Across is filling it";
    case "expired":
      return "Across's fill window passed: the tokens come back to your wallet on the first chain";
    case "refunded":
      return "Across refunded it to your wallet on the first chain";
    default:
      return `Across: ${s.status}`;
  }
}
