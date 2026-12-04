// The head script that keeps the other mode from flashing (see mode-root.tsx). A plain module, not a client one: the
// root layout (a server component) inlines the string, and a "use client" export would reach it as a reference.
import { BUILD_MODE, MODE_COOKIE } from "./env";

/** Runs in <head> before the first paint: marks the page pending when the browser wants the other mode. A timer
 *  lifts the mark if the app never starts, so a broken script can't leave a blank page. */
export const MODE_SCRIPT = `(function(){try{var q=new URLSearchParams(location.search).get("mode");var c=(document.cookie.match(/(?:^|; )${MODE_COOKIE}=(testnet|mainnet)/)||[])[1];var m=q==="testnet"||q==="mainnet"?q:c;if(m&&m!=="${BUILD_MODE}"){var d=document.documentElement;d.setAttribute("data-mode-pending","");setTimeout(function(){d.removeAttribute("data-mode-pending")},4000)}}catch(e){}})()`;

