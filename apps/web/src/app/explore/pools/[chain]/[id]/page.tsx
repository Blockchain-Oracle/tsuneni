import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { knownPools } from "@/features/pools/pool-stats";
import { PoolRoute } from "@/modes/object-routes";
import { type ChainKey, configFor } from "@/modes/testnet";

export const metadata: Metadata = { title: "Pool" };

export default function Page({ params }: PageProps<"/explore/pools/[chain]/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-lg" />}>
      <PoolPage params={params} />
    </Suspense>
  );
}

/** Only pools Tsuneni watches have a home, in either mode (`pool-not-listed` otherwise: the not-found page). */
async function PoolPage({ params }: { params: PageProps<"/explore/pools/[chain]/[id]">["params"] }) {
  const { chain, id } = await params;
  const known = (["testnet", "mainnet"] as const).some((m) => {
    const c = configFor(m).chains[chain as ChainKey];
    return !!c && knownPools(c).some((p) => p.id.toLowerCase() === id.toLowerCase());
  });
  if (!known) notFound();
  return <PoolRoute chainKey={chain as ChainKey} id={id} />;
}
