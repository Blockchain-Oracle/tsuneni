"use client";
import { useState } from "react";

/** The value, or the last one that was defined (a dialog keeps its subject while the screen reloads it, e.g. the
 *  position a rule just re-ranged). `key` says when it's new: values derived during render are new objects every
 *  time, so identity can't (it would set state on every render). React's "adjust state while rendering" pattern. */
export function useLastDefined<T>(value: T | null | undefined, key: string | undefined): T | undefined {
  const [kept, setKept] = useState<{ key: string | undefined; value: T | undefined }>({ key, value: value ?? undefined });
  if (value != null && key !== kept.key) setKept({ key, value });
  return value ?? kept.value;
}
