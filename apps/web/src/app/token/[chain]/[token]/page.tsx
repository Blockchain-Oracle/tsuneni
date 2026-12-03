import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { TokenScreen } from "@/features/tokens/token-screen";
import { findToken } from "@/features/tokens/tokens";
import { chainList } from "@/modes/testnet";

export const metadata: Metadata = { title: "Token" };

export default function Page({ params }: PageProps<"/token/[chain]/[token]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-lg" />}>
      <TokenPage params={params} />
    </Suspense>
  );
}

/** ETH, WETH and USDC on each Testnet chain have a home; anything else is the not-found page. */
async function TokenPage({ params }: { params: PageProps<"/token/[chain]/[token]">["params"] }) {
  const { chain, token } = await params;
  const c = chainList.find((x) => x.key === chain);
  const t = c && findToken(c, token);
  if (!c || !t) notFound();
  return <TokenScreen chain={c} t={t} />;
}
