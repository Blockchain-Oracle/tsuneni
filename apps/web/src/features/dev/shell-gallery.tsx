"use client";
// The shell's panels in place for review: the account drawer (main and Settings) on the demo wallet's real data, and
// the wallet button's connected look.
import { WalletPicture } from "@/components/marks/wallet-picture";
import { DrawerPreview } from "@/components/shell/account-drawer";
import { shortHash } from "@/lib/format";
import { testnet } from "@/modes/testnet";

export function ShellGallery() {
  const a = testnet.demoWallet;
  return (
    <section className="flex flex-col gap-4 border-t border-surface3 pt-6">
      <h2 className="text-sm text-neutral2">Account drawer · the demo wallet</h2>
      <div className="flex items-center gap-4">
        <span className="relative inline-flex h-10 items-center gap-2 rounded-[20px] bg-surface1-hovered pr-3 pl-1 text-base font-medium">
          <WalletPicture address={a} size={32} />
          <span className="num">{shortHash(a)}</span>
          <span className="absolute -top-0.5 left-6 flex min-w-[18px] items-center justify-center rounded-full border-2 border-surface1 bg-accent1 px-1 text-[10px] leading-[14px] font-semibold text-white num">3</span>
        </span>
        <span className="text-sm text-neutral2">the wallet button, with what&apos;s new</span>
      </div>
      <div className="flex flex-wrap items-start gap-6">
        <DrawerPreview address={a} />
        <DrawerPreview address={a} view="settings" />
      </div>
    </section>
  );
}
