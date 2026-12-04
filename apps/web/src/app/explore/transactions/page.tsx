import type { Metadata } from "next";
import { Suspense } from "react";
import { ExploreScreen } from "@/features/explore/explore-screen";

export const metadata: Metadata = { title: "Explore · Transactions" };

export default function Page() {
  return (
    <Suspense>
      <ExploreScreen tab="transactions" />
    </Suspense>
  );
}
