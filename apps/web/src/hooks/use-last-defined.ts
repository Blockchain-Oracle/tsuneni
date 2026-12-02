"use client";
import { useState } from "react";

/** The value, or the last one that was defined (a dialog keeps its subject while the screen reloads it, e.g. the
 *  position a rule just re-ranged). React's "adjust state while rendering" pattern: no effect, no extra pass. */
export function useLastDefined<T>(value: T | null | undefined): T | undefined {
  const [kept, setKept] = useState<T | undefined>(value ?? undefined);
  if (value != null && value !== kept) setKept(value);
  return value ?? kept;
}
