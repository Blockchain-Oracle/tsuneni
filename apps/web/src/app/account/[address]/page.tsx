import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { AccountScreen } from "@/features/home/account-screen";
import { asAddress } from "@/lib/address";

export const metadata: Metadata = { title: "Portfolio" };

export default function Page({ params }: PageProps<"/account/[address]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-lg" />}>
      <Account params={params} />
    </Suspense>
  );
}

async function Account({ params }: { params: PageProps<"/account/[address]">["params"] }) {
  const { address } = await params;
  const account = asAddress(decodeURIComponent(address));
  if (!account) notFound();
  if (account !== address) redirect(`/account/${account}`);
  return <AccountScreen address={account} />;
}
