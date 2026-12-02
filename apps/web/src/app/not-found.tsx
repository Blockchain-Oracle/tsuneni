import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { testnet } from "@/modes/testnet";

export default function NotFound() {
  return (
    <Empty className="py-24">
      <EmptyHeader>
        <span className="label-micro num">404</span>
        <EmptyTitle className="text-xl">Nothing here</EmptyTitle>
        <EmptyDescription>The link may be mistyped. Paste an address in the search at the top, or open the demo wallet.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="flex-row justify-center gap-2">
        <Button asChild>
          <Link href={`/account/${testnet.demoWallet}`}>Open the demo wallet</Link>
        </Button>
        <Button variant="ghost" asChild>
          <Link href="/">Home</Link>
        </Button>
      </EmptyContent>
    </Empty>
  );
}
