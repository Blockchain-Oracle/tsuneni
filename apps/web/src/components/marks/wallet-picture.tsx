import { MARK_COLOURS, MARK_SHAPES, walletMark } from "@tsuneni/shared";
import { cn } from "@/lib/utils";

/** A wallet's avatar, made from its own address: a plain shape in its colour on a tint of that colour, so five hex
 *  rows on a board don't look alike and a wallet looks the same on every page. Decorative: its name is beside it. */
export function WalletPicture({ address, size = 28, className }: { address: string; size?: number; className?: string }) {
  const m = walletMark(address);
  const shape = MARK_SHAPES[m.shape]!;
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full text-[var(--mark-light)] dark:text-[var(--mark-dark)]",
        "bg-[color-mix(in_srgb,currentColor_12%,transparent)] dark:bg-[color-mix(in_srgb,currentColor_16%,transparent)]",
        className,
      )}
      style={{ width: size, height: size, "--mark-light": MARK_COLOURS.light[m.colour], "--mark-dark": MARK_COLOURS.dark[m.colour] } as React.CSSProperties}
    >
      <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor">
        <path d={shape} fillRule="evenodd" />
      </svg>
    </span>
  );
}
