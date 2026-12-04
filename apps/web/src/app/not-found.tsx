"use client";
// 404: the link is "out of range", drawn as the loop that puts a position back (features/errors/off-range.tsx).

import { ArrowRightIcon, SearchIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import { OffRange } from "@/features/errors/off-range";
import { usePalette } from "@/features/palette/command-palette";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { testnet } from "@/modes/testnet";

export default function NotFound() {
  const pathname = usePathname();
  const palette = usePalette();
  const { address } = useConnectedWallet();
  const home = `/portfolio/${address ?? testnet.demoWallet}`;
  return (
    <OffRange
      code="404"
      label={
        <>
          404 · <span className="normal-case tracking-normal">{pathname}</span>
        </>
      }
      title="This link is out of range"
      line="Tsuneni puts positions back in range on its own. Links, not so much."
      actions={
        <>
          <Button asChild>
            <Link href={home}>
              Re-range to Portfolio
              <ArrowRightIcon />
            </Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/explore/pools">Pools</Link>
          </Button>
          <Button variant="ghost" onClick={palette.open}>
            <SearchIcon />
            Paste an address
            <kbd className="ml-1 hidden rounded border px-1 font-mono text-[10px] text-ink-3 sm:inline">⌘K</kbd>
          </Button>
        </>
      }
    />
  );
}
