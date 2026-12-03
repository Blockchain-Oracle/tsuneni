"use client";
// The network fee a write would cost now, for a review step's read-back: estimated gas × the chain's gas price, in
// wei. On Base and Unichain the L1 data fee comes on top (a fraction of this for these small calls), hence "≈".

import { useQuery } from "@tanstack/react-query";
import type { Abi, Address } from "viem";
import { getPublicClient } from "wagmi/actions";
import { wagmiConfig } from "@/lib/wagmi";

export type FeeCall = { address: Address; abi: Abi; functionName: string; args?: readonly unknown[]; value?: bigint; chainId: number };

const stable = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x));

/** Null while it can't be estimated (no wallet yet, or the call would revert, e.g. before its approval). */
export function useNetworkFee(call: FeeCall | null, account: Address | undefined) {
  return useQuery({
    queryKey: ["network-fee", call?.chainId, call?.address, call?.functionName, stable(call?.args), account],
    enabled: !!call && !!account,
    staleTime: 20_000,
    retry: false,
    queryFn: async () => {
      const c = call!;
      const client = getPublicClient(wagmiConfig, { chainId: c.chainId as (typeof wagmiConfig)["chains"][number]["id"] });
      const [gas, gasPrice] = await Promise.all([
        client.estimateContractGas({ ...c, account } as Parameters<typeof client.estimateContractGas>[0]),
        client.getGasPrice(),
      ]);
      return gas * gasPrice;
    },
  });
}
