// The judge link (PLAN S09 `judge-access`): a URL with `?judge=<code>` remembered in this browser, so Try's funding
// skips the per-IP limit and may draw on the reserve held back below the public floor. The code is checked on the
// server (TRY_JUDGE_CODE); here it's only carried.

const STORE = "tsuneni.judge";

/** Keeps a judge code from the address bar (it's dropped from the URL afterwards, so it isn't shared by accident). */
export function captureJudge() {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  const code = url.searchParams.get("judge");
  if (!code) return;
  localStorage.setItem(STORE, code.slice(0, 64));
  url.searchParams.delete("judge");
  window.history.replaceState(window.history.state, "", url.toString());
}

export function judgeCode(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(STORE);
}
