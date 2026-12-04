"use client";
// The account menu (the first-run flow "Keep it" 1 and "Try"): the wallet in use, named as what it is (a test wallet
// made in this browser, or your own), and both ways to switch when this browser holds a test wallet next to yours.
// Disconnecting a test wallet keeps its key ("Use my test wallet" brings it back); only Start over makes a new one.

import { BookOpenIcon, ChevronDownIcon, CopyIcon, FlaskConicalIcon, HomeIcon, LogOutIcon, QrCodeIcon, SettingsIcon, WalletIcon } from "lucide-react";
import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { useConnect, useDisconnect } from "wagmi";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { QrCode } from "@/features/try/faucet-help";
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
import { DOCS_URL, IS_TESTNET } from "@/modes/testnet";

export function AccountMenu() {
  const mounted = useMounted();
  const { address, connector } = useConnectedWallet();
  const { connect, connectors } = useConnect();
  const { disconnect } = useDisconnect();
  const wayIn = useWayIn();
  const test = isTestWallet(connector);
  const [receiving, setReceiving] = useState(false);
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
    <>
    <AccountMenuView
      onReceive={() => setReceiving(true)}
      address={address}
      test={test}
      otherTest={otherTest}
      onCopy={() => navigator.clipboard.writeText(address).then(() => toast.success("Address copied"))}
      onUseOwn={() => wayIn.connectOwn()}
      onUseTest={switchToTest}
      onDisconnect={() => disconnect()}
    />
    <Dialog open={receiving} onOpenChange={setReceiving}>
      <DialogContent className="sm:max-w-[380px]">
        <DialogHeader>
          <DialogTitle>Receive</DialogTitle>
          <DialogDescription>
            {IS_TESTNET
              ? `The same address on Base Sepolia and Unichain Sepolia. ${test ? "Testnet only: never send real funds to a test wallet." : "Send only test funds here while you're on Testnet."}`
              : "The same address on Base and Unichain. Mainnet beta: these are real funds."}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col items-center gap-3">
          <QrCode value={address} size={176} label="QR code of this wallet's address" />
          <p className="break-all text-center font-mono text-sm">{address}</p>
          <Button variant="outline" size="sm" onClick={() => navigator.clipboard.writeText(address).then(() => toast.success("Address copied"))}>
            <CopyIcon data-icon="inline-start" /> Copy address
          </Button>
        </div>
      </DialogContent>
    </Dialog>
    </>
  );
}

type ViewProps = {
  address: string;
  test: boolean;
  /** the test wallet this browser holds, when your own wallet is the one in use */
  otherTest: string | null;
  onCopy: () => void;
  onUseOwn: () => void;
  onUseTest: () => void;
  onDisconnect: () => void;
  /** the address with its QR code, to receive test funds from another wallet or a faucet */
  onReceive?: () => void;
  /** the /dev gallery holds it open */
  open?: boolean;
};

/** The menu as a plain view of its state (the /dev gallery renders each state from it). */
export function AccountMenuView({ address, test, otherTest, onCopy, onUseOwn, onUseTest, onDisconnect, onReceive, open }: ViewProps) {
  return (
    <DropdownMenu open={open} modal={open === undefined}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="gap-2 font-mono text-xs" aria-label={`${shortHash(address)}, ${test ? "your test wallet" : "your wallet"} ${address}`}>
          {test ? <FlaskConicalIcon data-icon="inline-start" /> : <WalletIcon data-icon="inline-start" />}
          {shortHash(address)}
          <ChevronDownIcon data-icon="inline-end" className="text-ink-3" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          <span className="text-xs font-normal text-ink-3">{test ? "Test wallet · lives in this browser" : "Your wallet"}</span>
          <span className="font-mono text-sm">{shortHash(address)}</span>
        </DropdownMenuLabel>
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={onCopy}>
            <CopyIcon /> Copy address
          </DropdownMenuItem>
          {onReceive && (
            <DropdownMenuItem onSelect={onReceive}>
              <QrCodeIcon /> Receive
            </DropdownMenuItem>
          )}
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
          <DropdownMenuItem asChild>
            <a href={DOCS_URL}>
              <BookOpenIcon /> Docs
            </a>
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          {test ? (
            <DropdownMenuItem onSelect={onUseOwn}>
              <WalletIcon /> Use your own wallet
            </DropdownMenuItem>
          ) : (
            otherTest && (
              <DropdownMenuItem onSelect={onUseTest}>
                <FlaskConicalIcon /> Use my test wallet <span className="ml-auto font-mono text-xs text-ink-3">{shortHash(otherTest)}</span>
              </DropdownMenuItem>
            )
          )}
          <DropdownMenuItem onSelect={onDisconnect}>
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
