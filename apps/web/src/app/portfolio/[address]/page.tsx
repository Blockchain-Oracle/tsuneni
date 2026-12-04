import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { AccountScreen } from "@/features/home/account-screen";
import { asAddress } from "@/lib/address";

export const metadata: Metadata = { title: "Portfolio" };

export default function Page({ params, searchParams }: PageProps<"/portfolio/[address]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-lg" />}>
      <Account params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Account({ params, searchParams }: Pick<PageProps<"/portfolio/[address]">, "params" | "searchParams">) {
  const { address } = await params;
  const account = asAddress(decodeURIComponent(address));
  if (!account) notFound();
  if (account !== address) {
    // keep the query: a proof link (?action=…) or Try's ?open=1 often names the address in lower case
    const query = new URLSearchParams();
    for (const [k, v] of Object.entries(await searchParams)) for (const one of [v ?? []].flat()) query.append(k, one);
    redirect(`/portfolio/${account}${query.size ? `?${query}` : ""}`);
  }
  return <AccountScreen address={account} />;
}
