"use client";
// The shell's panels in place for review: the account drawer (main and Settings) on the demo wallet's real data, the
// wallet button's connected look, the connect panel at each step, and the toast a rule's action raises.
import { useRouter } from "next/navigation";
import { WalletPicture } from "@/components/marks/wallet-picture";
import { DrawerPreview } from "@/components/shell/account-drawer";
import { Button } from "@/components/ui/button";
import { toastAction, useInbox } from "@/features/notifications/inbox";
import { WayInPanelPreview } from "@/features/try/way-in";
import { shortHash } from "@/lib/format";
import { testnet } from "@/modes/testnet";

export function ShellGallery() {
  const a = testnet.demoWallet;
  const inbox = useInbox(a);
  const router = useRouter();
  const latest = inbox.actions[0];
  return (
    <section className="flex flex-col gap-4 border-t border-surface3 pt-6">
      <h2 className="text-sm text-neutral2">Account drawer · the demo wallet</h2>
      <div className="flex flex-wrap items-start gap-6">
        {/* as the header places it: the wallet button, and the drawer 14 px under it with their right edges aligned */}
        <div className="flex flex-col items-end gap-3.5">
          <span className="relative inline-flex h-10 items-center gap-2 rounded-[20px] bg-surface1-hovered pr-3 pl-1 text-base font-medium">
            <WalletPicture address={a} size={32} />
            <span className="num">{shortHash(a)}</span>
            {inbox.unread > 0 && (
              <span className="absolute -top-0.5 left-6 flex min-w-[18px] items-center justify-center rounded-full border-2 border-surface1 bg-accent1-fill px-1 text-[10px] leading-[14px] font-semibold text-white num">{inbox.unread}</span>
            )}
          </span>
          <DrawerPreview address={a} />
        </div>
        <div className="flex flex-col gap-3.5">
          <span className="flex h-10 items-center text-sm text-neutral2">Settings</span>
          <DrawerPreview address={a} view="settings" />
        </div>
      </div>
      <div className="flex items-center gap-4">
        <Button variant="outline" disabled={!latest} onClick={() => latest && toastAction(latest, a, inbox, router.push)}>
          Raise the latest action&apos;s toast
        </Button>
        <span className="text-sm text-neutral2">what a rule acting while you&apos;re on the page raises</span>
      </div>
      <h2 className="text-sm text-neutral2">Connect a wallet · each step, on this browser&apos;s wallets</h2>
      <div className="flex flex-wrap items-start gap-6" data-shot="connect">
        <WayInPanelPreview preview={{ step: "list", tags: true }} action="copy this trader" />
        <WayInPanelPreview preview={{ step: "pending" }} />
        <WayInPanelPreview preview={{ step: "error" }} />
      </div>
    </section>
  );
}
