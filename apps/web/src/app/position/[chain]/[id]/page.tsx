import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { PositionScreen } from "@/features/position/position-screen";
import { chainList } from "@/modes/testnet";

export const metadata: Metadata = { title: "Position" };

export default function Page({ params }: PageProps<"/position/[chain]/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-lg" />}>
      <Position params={params} />
    </Suspense>
  );
}

async function Position({ params }: { params: PageProps<"/position/[chain]/[id]">["params"] }) {
  const { chain, id } = await params;
  const c = chainList.find((x) => x.key === chain);
  if (!c || !/^\d+$/.test(id)) notFound();
  return <PositionScreen chainId={c.id} tokenId={id} />;
}
