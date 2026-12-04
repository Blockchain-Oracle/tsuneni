import { walletPicture } from "@tsuneni/shared";
import { cn } from "@/lib/utils";

/** A wallet's picture, made from its own address (the same disc the Telegram pictures draw): so five hex rows on a
 *  board don't look alike, and a wallet looks the same on every page. Decorative: its name is always beside it. */
export function WalletPicture({ address, size = 28, className }: { address: string; size?: number; className?: string }) {
  const p = walletPicture(address);
  return (
    <span
      aria-hidden
      className={cn("inline-block shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/15", className)}
      style={{ width: size, height: size, backgroundImage: `linear-gradient(${p.angle}deg, ${p.from}, ${p.to})` }}
    />
  );
}
