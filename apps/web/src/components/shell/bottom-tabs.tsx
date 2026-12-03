"use client";

import { ActivityIcon, SearchIcon, WalletIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { chainList, testnet } from "@/modes/testnet";
import { asAddress } from "@/lib/address";

/** Phone navigation: the places that exist, at the thumb (Activity and Status join as they're built). */
export function BottomTabs() {
  const { address } = useConnectedWallet();
  const pathname = usePathname();
  const router = useRouter();
  const [finding, setFinding] = useState(false);
  const [q, setQ] = useState("");
  const home = address ? `/account/${address}` : `/account/${testnet.demoWallet}`;
  const onHome = pathname.startsWith("/account") || pathname === "/";
  const go = () => {
    const v = q.trim();
    const account = asAddress(v);
    if (account) router.push(`/account/${account}`);
    else if (/^\d+$/.test(v)) router.push(`/position/${chainList[0]!.key}/${v}`);
    else return;
    setFinding(false);
    setQ("");
  };
  return (
    <>
      <nav aria-label="Places" className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden">
        <div className="grid grid-cols-3">
          <Link href={home} aria-current={onHome ? "page" : undefined} className={cn("flex flex-col items-center gap-0.5 py-2 text-[11px]", onHome ? "text-foreground" : "text-ink-3")}>
            <WalletIcon className="size-5" /> Portfolio
          </Link>
          <Link href="/status" aria-current={pathname === "/status" ? "page" : undefined} className={cn("flex flex-col items-center gap-0.5 py-2 text-[11px]", pathname === "/status" ? "text-foreground" : "text-ink-3")}>
            <ActivityIcon className="size-5" /> Status
          </Link>
          <button onClick={() => setFinding(true)} className="flex flex-col items-center gap-0.5 py-2 text-[11px] text-ink-3">
            <SearchIcon className="size-5" /> Find
          </button>
        </div>
      </nav>
      <Dialog open={finding} onOpenChange={setFinding}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Find an address or a position</DialogTitle>
          </DialogHeader>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              go();
            }}
          >
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="0x… or a position id" className="font-mono text-sm" autoFocus />
            <Button type="submit" disabled={!asAddress(q) && !/^\d+$/.test(q.trim())}>
              Open
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
