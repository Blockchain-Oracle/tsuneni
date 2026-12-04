import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { PoolsScreen } from "@/features/pools/pools-screen";

export const metadata: Metadata = { title: "Pools" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-lg" />}>
      <PoolsScreen />
    </Suspense>
  );
}
