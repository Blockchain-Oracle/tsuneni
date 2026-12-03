import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { knownPools } from "@/features/pools/pool-stats";
import { PoolScreen } from "@/features/pools/pool-screen";
import { chainList } from "@/modes/testnet";

export const metadata: Metadata = { title: "Pool" };

export default function Page({ params }: PageProps<"/pool/[chain]/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-lg" />}>
      <PoolPage params={params} />
    </Suspense>
  );
}

/** Only pools Tsuneni watches have a home (`pool-not-listed` otherwise: the not-found page). */
async function PoolPage({ params }: { params: PageProps<"/pool/[chain]/[id]">["params"] }) {
  const { chain, id } = await params;
  const c = chainList.find((x) => x.key === chain);
  const pool = c && knownPools(c).find((p) => p.id.toLowerCase() === id.toLowerCase());
  if (!c || !pool) notFound();
  return <PoolScreen chain={c} pool={pool} />;
}
