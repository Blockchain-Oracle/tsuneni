import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { LeadersScreen } from "@/features/leaders/leaders-screen";

export const metadata: Metadata = { title: "Leaders", description: "Top LPs and traders on Tsuneni's pools, from what the chain shows: open one, or follow it." };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-lg" />}>
      <LeadersScreen />
    </Suspense>
  );
}
