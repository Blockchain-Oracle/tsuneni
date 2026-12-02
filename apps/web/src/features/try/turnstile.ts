// Cloudflare Turnstile before the funding route, when its site key is set (fidelity asks a human check before public
// Try). Explicit rendering: a fresh widget per request (tokens are single-use, valid 300 s), shown only if Cloudflare
// needs an interaction. https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/
const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
export const humanCheckOn = SITE_KEY.length > 0;

type Turnstile = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  remove: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

let script: Promise<Turnstile> | null = null;

function load(): Promise<Turnstile> {
  script ??= new Promise<Turnstile>((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile missing")));
    s.onerror = () => {
      script = null;
      reject(new Error("turnstile blocked"));
    };
    document.head.appendChild(s);
  });
  return script;
}

/** A fresh single-use token, or undefined when the check isn't configured. Rejects when the check fails. */
export async function humanToken(host: HTMLElement | null): Promise<string | undefined> {
  if (!humanCheckOn) return undefined;
  if (!host) throw new Error("no host for the check");
  const t = await load();
  return new Promise<string>((resolve, reject) => {
    const el = document.createElement("div");
    host.appendChild(el);
    let id = "";
    const done = () => {
      try {
        t.remove(id);
      } catch {}
      el.remove();
    };
    id = t.render(el, {
      sitekey: SITE_KEY,
      appearance: "interaction-only",
      size: "flexible",
      callback: (token: string) => {
        done();
        resolve(token);
      },
      "error-callback": () => {
        done();
        reject(new Error("check failed"));
      },
      "expired-callback": () => {
        done();
        reject(new Error("check expired"));
      },
    });
  });
}
