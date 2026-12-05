import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Parts joined by " · " that wrap only between parts, and never leave a dot at the end or start of a line: each part
 * carries its dot in a hanging indent, the row starts one dot's width to the left of its frame, and the frame clips that
 * strip, so the first dot of every line is hidden. A part longer than the whole line takes the line alone and wraps
 * inside itself, its later lines under its first word.
 */
export function DotParts({ parts, className, render = (p) => p }: { parts: string[]; className?: string; render?: (part: string) => ReactNode }) {
  return (
    <span className={cn("flex overflow-hidden", className)}>
      <span className="-ml-[1.1em] flex min-w-0 flex-1 flex-wrap">
        {parts.map((p, i) => (
          <span key={i} className="relative max-w-full pl-[1.1em] before:absolute before:top-0 before:left-0 before:w-[1.1em] before:text-center before:content-['·']">
            {render(p)}
          </span>
        ))}
      </span>
    </span>
  );
}
