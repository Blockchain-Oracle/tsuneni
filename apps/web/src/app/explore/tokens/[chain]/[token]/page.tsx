import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { findToken } from "@/features/tokens/tokens";
import { TokenRoute } from "@/modes/object-routes";
import { type ChainKey, configFor } from "@/modes/testnet";

export const metadata: Metadata = { title: "Token" };

export default function Page({ params }: PageProps<"/explore/tokens/[chain]/[token]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-lg" />}>
      <TokenPage params={params} />
    </Suspense>
  );
}

/** ETH, WETH and USDC on each chain of either mode have a home; anything else is the not-found page. */
async function TokenPage({ params }: { params: PageProps<"/explore/tokens/[chain]/[token]">["params"] }) {
  const { chain, token } = await params;
  const known = (["testnet", "mainnet"] as const).some((m) => {
    const c = configFor(m).chains[chain as ChainKey];
    return !!c && !!findToken(c, token);
  });
  if (!known) notFound();
  return <TokenRoute chainKey={chain as ChainKey} token={token} />;
}
