import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { PositionRoute } from "@/modes/object-routes";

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
  if ((chain !== "base" && chain !== "unichain") || !/^\d+$/.test(id)) notFound();
  return <PositionRoute chainKey={chain} tokenId={id} />;
}
