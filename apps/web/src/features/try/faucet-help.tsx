"use client";
// When our test funds can't be sent: the public faucets, and the wallet's address with copy and a QR code, so a
// visitor can fund it themselves (the same address exists on every chain). Testnet only.

import { CheckIcon, CopyIcon, ExternalLinkIcon } from "lucide-react";
import encodeQR from "qr";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { PUBLIC_FAUCETS } from "@/modes/try";

/** A QR code as crisp SVG modules, black on white whatever the theme (inverted codes scan badly). */
export function QrCode({ value, size = 120, label }: { value: string; size?: number; label: string }) {
  const cells = useMemo(() => encodeQR(value, "raw", { ecc: "medium", border: 2 }), [value]);
  const n = cells.length;
  const path = useMemo(() => {
    let d = "";
    cells.forEach((row, y) => row.forEach((on, x) => on && (d += `M${x} ${y}h1v1h-1z`)));
    return d;
  }, [cells]);
  return (
    <svg viewBox={`0 0 ${n} ${n}`} width={size} height={size} role="img" aria-label={label} shapeRendering="crispEdges" className="rounded-sm bg-white">
      <path d={path} fill="#000" />
    </svg>
  );
}

export function CopyAddress({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      className="h-auto w-full min-w-0 justify-between gap-2 py-1.5 font-mono text-xs whitespace-normal"
      onClick={() =>
        navigator.clipboard.writeText(address).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        })
      }
      aria-label={copied ? "Address copied" : "Copy address"}
    >
      <span className="min-w-0 break-all text-left">{address}</span>
      {copied ? <CheckIcon data-icon="inline-end" /> : <CopyIcon data-icon="inline-end" />}
    </Button>
  );
}

export function FaucetHelp({ address, faucets = true, addressQr = true }: { address?: string; faucets?: boolean; addressQr?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start">
      {addressQr && address && (
        <div className="flex shrink-0 flex-col items-center gap-1">
          <QrCode value={address} label="QR code of this wallet's address" size={112} />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {addressQr && address && (
          <>
            <CopyAddress address={address} />
            <p className="flex items-center gap-1.5 text-xs font-medium text-ink-2">
              <span className="size-1.5 shrink-0 rounded-full bg-testnet" aria-hidden /> Testnet only · never send real funds here
            </p>
          </>
        )}
        {faucets && (
          <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
            {PUBLIC_FAUCETS.map((f) => (
              <li key={f.href}>
                <a href={f.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-signal-ink underline-offset-2 hover:underline">
                  {f.label} <ExternalLinkIcon className="size-3" />
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
