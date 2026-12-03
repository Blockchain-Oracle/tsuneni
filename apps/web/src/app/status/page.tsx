import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusScreen } from "@/features/status/status-screen";

export const metadata: Metadata = { title: "Status" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-96 w-full max-w-[900px] rounded-xl" />}>
      <StatusScreen />
    </Suspense>
  );
}
