"use client";
// /portfolio and /positions with no address: your own, once a wallet is connected. Until then the demo wallet shows
// under a banner that connects yours, so the page is never empty.
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAccount } from "wagmi";
import { WalletPicture } from "@/components/marks/wallet-picture";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { AccountScreen } from "@/features/home/account-screen";
import { useWayIn } from "@/features/try/way-in";
import { useMounted } from "@/hooks/use-mounted";
import { IS_TESTNET, testnet } from "@/modes/testnet";

export function OwnPortfolio({ tab }: { tab?: string }) {
  const mounted = useMounted();
  const { address, status } = useAccount();
  const router = useRouter();
  const wayIn = useWayIn();
  const query = tab ? `?tab=${tab}` : "";

  useEffect(() => {
    if (address) router.replace(`/portfolio/${address}${query}`);
  }, [address, query, router]);

  // the wallet reconnects from its cookie on load: wait for it rather than flash the demo wallet
  if (!mounted || address || status === "reconnecting" || status === "connecting") return <Skeleton className="h-96 w-full rounded-lg" />;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col items-start gap-3 rounded-lg border border-surface3 bg-surface2 p-4 sm:flex-row sm:items-center">
        <WalletPicture address={testnet.demoWallet} size={40} />
        <div className="min-w-0 flex-1">
          <p className="text-base font-medium text-neutral1">Demo wallet</p>
          <p className="text-sm text-neutral2">{IS_TESTNET ? "Its positions and rules are live on Testnet. Connect, or try with a test wallet, to see your own." : "Connect your wallet to see your own positions and rules."}</p>
        </div>
        <Button variant="signal" size="lg" onClick={() => wayIn.open()}>
          {IS_TESTNET ? "Get started" : "Connect"}
        </Button>
      </div>
      <AccountScreen address={testnet.demoWallet} />
    </div>
  );
}
