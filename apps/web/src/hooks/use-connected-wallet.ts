"use client";
// The connected wallet, as the server rendered it until this component has hydrated. wagmi restores the wallet from
// its cookie as soon as the app mounts, but each Suspense boundary hydrates on its own schedule: a boundary that
// hydrates later would read the wallet while its server HTML was rendered without one (a hydration mismatch). This
// hook reports "not connected" for that first render, then the real wallet.
import { useAccount } from "wagmi";
import { useMounted } from "@/hooks/use-mounted";

export function useConnectedWallet() {
  const account = useAccount();
  const mounted = useMounted();
  return mounted ? { address: account.address, connector: account.connector } : { address: undefined, connector: undefined };
}
