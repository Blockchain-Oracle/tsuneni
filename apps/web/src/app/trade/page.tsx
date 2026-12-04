import type { Metadata } from "next";
import { Suspense } from "react";
import { TradeScreen } from "@/features/trade/trade-screen";

export const metadata: Metadata = { title: "Trade" };

export default function Page() {
  return (
    <Suspense>
      <TradeScreen />
    </Suspense>
  );
}
