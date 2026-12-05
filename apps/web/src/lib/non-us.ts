// Robinhood Chain's stock tokens aren't offered to US persons (and are restricted in a few other places). Tsuneni
// blocks no one: the first write on a chain marked `notice: "non-us"` asks once, and the answer is kept in this
// browser. `onChain` (lib/wagmi.ts) awaits it, so every write path (ticket, new position, rule, copy) asks the same way.

const KEY = "tsuneni:non-us-confirmed";

type Ask = { chain: string; answer: (ok: boolean) => void };
let ask: Ask | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const nonUsStore = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  get: () => ask,
  answer(ok: boolean) {
    if (!ask) return;
    if (ok) localStorage.setItem(KEY, "1");
    const a = ask;
    ask = null;
    emit();
    a.answer(ok);
  },
};

/** Resolves true once the person has confirmed (now or before); false if they closed the question. */
export function confirmNonUs(chain: string): Promise<boolean> {
  if (typeof window === "undefined" || localStorage.getItem(KEY) === "1") return Promise.resolve(true);
  ask?.answer(false);
  return new Promise((resolve) => {
    ask = { chain, answer: resolve };
    emit();
  });
}
