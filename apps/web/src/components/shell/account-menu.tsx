"use client";
// The account menu (flows/first-run.md "Keep it" 1 and "Try"): the wallet in use, named as what it is (a test wallet
// made in this browser, or your own), and both ways to switch when this browser holds a test wallet next to yours.
// Disconnecting a test wallet keeps its key ("Use my test wallet" brings it back); only Start over makes a new one.

import { ChevronDownIcon, CopyIcon, FlaskConicalIcon, HomeIcon, LogOutIcon, SettingsIcon, WalletIcon } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { useConnect, useDisconnect } from "wagmi";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { isTestWallet, useWayIn } from "@/features/try/way-in";
import { useConnectedWallet } from "@/hooks/use-connected-wallet";
import { useMounted } from "@/hooks/use-mounted";
import { shortHash } from "@/lib/format";
import { testWallet, testWalletAddress } from "@/lib/test-wallet";

export function AccountMenu() {
  const mounted = useMounted();
  const { address, connector } = useConnectedWallet();
  const { connect, connectors } = useConnect();
  const { disconnect } = useDisconnect();
  const wayIn = useWayIn();
  const test = isTestWallet(connector);
  // a test wallet this browser holds, when your own wallet is the one in use
  const otherTest = mounted && !test ? testWalletAddress() : null;

  if (!address)
    return (
      <Button onClick={() => wayIn.open()} disabled={!mounted}>
        Connect
      </Button>
    );

  const switchToTest = () => {
    const c = connectors.find((x) => x.type === testWallet.type);
    if (c) connect({ connector: c });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="gap-2 font-mono text-xs" aria-label={`${test ? "Test wallet" : "Your wallet"} ${address}`}>
          {test ? <FlaskConicalIcon data-icon="inline-start" /> : <WalletIcon data-icon="inline-start" />}
          {shortHash(address)}
          <ChevronDownIcon data-icon="inline-end" className="text-ink-3" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          <span className="text-xs font-normal text-ink-3">{test ? "Test wallet · lives in this browser" : "Your wallet"}</span>
          <span className="font-mono text-sm">{shortHash(address, 8, 6)}</span>
        </DropdownMenuLabel>
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={() => navigator.clipboard.writeText(address).then(() => toast.success("Address copied"))}>
            <CopyIcon /> Copy address
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={`/account/${address}`}>
              <HomeIcon /> Portfolio
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href="/settings">
              <SettingsIcon /> Settings
            </Link>
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          {test ? (
            <DropdownMenuItem onSelect={() => wayIn.connectOwn()}>
              <WalletIcon /> Use your own wallet
            </DropdownMenuItem>
          ) : (
            otherTest && (
              <DropdownMenuItem onSelect={switchToTest}>
                <FlaskConicalIcon /> Use my test wallet <span className="ml-auto font-mono text-xs text-ink-3">{shortHash(otherTest, 4, 4)}</span>
              </DropdownMenuItem>
            )
          )}
          <DropdownMenuItem onSelect={() => disconnect()}>
            <LogOutIcon /> {test ? "Disconnect · the key stays here" : "Disconnect"}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        {test && (
          <>
            <DropdownMenuSeparator />
            <p className="flex items-center gap-1.5 px-2 py-1.5 text-[11px] text-ink-2">
              <span className="size-1.5 shrink-0 rounded-full bg-testnet" aria-hidden /> Testnet only · never send real funds here
            </p>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
