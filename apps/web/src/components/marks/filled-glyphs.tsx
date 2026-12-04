// Filled status glyphs for toasts and alerts: a disc with a check and a rounded triangle with "!". The mark inside is
// cut out (a mask), so it shows whatever the glyph sits on, in light and dark alike. Colour comes from `currentColor`.
import { useId } from "react";

type P = { className?: string };

export function CheckFilled({ className }: P) {
  const id = useId();
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <mask id={id}>
        <rect width="24" height="24" fill="white" />
        <path d="M7.5 12.4l3 3 6-6.4" fill="none" stroke="black" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </mask>
      <circle cx="12" cy="12" r="10" fill="currentColor" mask={`url(#${id})`} />
    </svg>
  );
}

export function TriangleFilled({ className }: P) {
  const id = useId();
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <mask id={id}>
        <rect width="24" height="24" fill="white" />
        <path d="M12 9v4.2" stroke="black" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="12" cy="16.6" r="1.25" fill="black" />
      </mask>
      <path
        d="M10.27 3.5a2 2 0 0 1 3.46 0l8.2 14.2a2 2 0 0 1-1.73 3H3.8a2 2 0 0 1-1.73-3z"
        fill="currentColor"
        mask={`url(#${id})`}
      />
    </svg>
  );
}
