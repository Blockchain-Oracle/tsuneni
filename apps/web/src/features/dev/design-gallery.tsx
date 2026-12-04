"use client";

// The look's building blocks in their states: type, colours, buttons, choices, overlays, loading, marks. A review
// tool for /dev only.
import { useEffect, useState } from "react";
import { ChevronDownIcon, InfoIcon, Loader2Icon, PlusIcon, Settings2Icon } from "lucide-react";
import { WalletPicture } from "@/components/marks/wallet-picture";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-4 border-t border-surface3 pt-6">
      <h2 className="text-sm text-neutral2">{title}</h2>
      {children}
    </section>
  );
}

const TYPE = [
  ["heading-1", "text-heading-1", "52 / 50"],
  ["heading-2", "text-heading-2", "36 / 40"],
  ["heading-3", "text-heading-3", "24 / 28"],
  ["subheading-1", "text-subheading-1", "18 / 24"],
  ["subheading-2", "text-subheading-2", "16 / 20"],
  ["body-1", "text-body-1", "18 / 24"],
  ["body-2", "text-body-2", "16 / 22"],
  ["body-3", "text-body-3", "14 / 18"],
  ["body-4", "text-body-4", "12 / 16"],
] as const;

const SWATCHES = [
  "neutral1", "neutral2", "neutral3", "surface1", "surface2", "surface3", "accent1", "accent1-hovered", "accent2",
  "success", "warning", "critical", "critical-secondary", "success-secondary",
] as const;

const VARIANTS = ["signal", "default", "secondary", "signal-soft", "outline", "ghost", "destructive", "link"] as const;
const SIZES = ["xs", "sm", "default", "lg", "xl", "2xl"] as const;

const WALLETS = [
  "0x6721bF0e4b3a5D3fE0bA1C9f55b1B2c7a8A6F0C6", "0x4173aB0e28F1aA9dB54C1c3c3B2b5c7bD0e1FcF1", "0x9b9BB25f1A81078C544C829c5EB7822d747Cf434",
  "0x8702463e73f74d0b6765aBceb314Ef07aCb92650", "0xDf38F24fE153761634Be942F9d859f3DBA857E95", "0xE1A6C5803e3c44368b171BD680c7D32dfc92CA47",
  "0xF885781cB68A0BE66AA2AC7eDa5Fe72Bde7dA907", "0xd6145b2D3F379919E8CdEda7B97e37c4b2Ca9c40", "0xD1b797D92d87B688193A2B976eFc8D577D204343",
  "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA", "0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275", "0xfd0Bf71F60660E2f608ed56e1659C450eB113120",
];

export function DesignGallery() {
  const [on, setOn] = useState(true);
  const [range, setRange] = useState("1W");
  // ?open=menu|popover|tooltip shows that overlay open, for screenshots (a script's click can't open a menu)
  const [open, setOpen] = useState("");
  useEffect(() => setOpen(new URLSearchParams(window.location.search).get("open") ?? ""), []);
  return (
    <>
      <Block title="Type · Inter at 485 and 535, figures tabular">
        <div className="flex flex-col gap-3">
          {TYPE.map(([name, cls, metric]) => (
            <div key={name} className="flex min-w-0 items-baseline gap-4">
              <span className="w-24 shrink-0 text-xs text-neutral2 sm:w-28">{name}</span>
              <span className={`${cls} min-w-0 break-words`}>Rules that run in a second</span>
              <span className="ml-auto hidden shrink-0 text-xs text-neutral2 num sm:inline">{metric}</span>
            </div>
          ))}
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className="w-28 shrink-0 text-xs text-neutral2">figures</span>
            <span className="text-heading-2 num">$2,904,118.07</span>
            <span className="text-sm text-success num">+4.21%</span>
            <span className="text-sm text-critical num">−0.87%</span>
          </div>
        </div>
      </Block>

      <Block title="Colours · one accent in both modes">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {SWATCHES.map((c) => (
            <div key={c} className="flex flex-col gap-1.5">
              <span className="h-12 rounded-md border border-surface3" style={{ background: `var(--${c})` }} />
              <span className="text-xs text-neutral2">{c}</span>
            </div>
          ))}
        </div>
      </Block>

      <Block title="Buttons · every variant at every size, then disabled and pending">
        <div className="flex min-w-0 flex-col gap-3 pb-2">
          {VARIANTS.map((v) => (
            <div key={v} className="flex flex-wrap items-center gap-2">
              <span className="w-24 shrink-0 text-xs text-neutral2">{v}</span>
              {SIZES.map((s) => (
                <Button key={s} variant={v} size={s}>
                  {s === "2xl" ? "Review" : s}
                </Button>
              ))}
              <Button variant={v} disabled>
                Disabled
              </Button>
              <Button variant={v} disabled>
                <Loader2Icon className="animate-spin" data-icon="inline-start" /> Confirm in wallet
              </Button>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-24 shrink-0 text-xs text-neutral2">states</span>
            <Button variant="signal">Rest</Button>
            <Button variant="signal" className="bg-accent1-fill-hovered">Hover</Button>
            <Button variant="signal" className="outline-1 outline-offset-2 outline-neutral2">Focus</Button>
            <Button variant="signal" className="scale-[0.98]">Pressed</Button>
            <Button variant="secondary" className="bg-surface3-hovered">Hover</Button>
            <Button variant="outline" className="outline-1 outline-offset-2 outline-neutral2">Focus</Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-24 shrink-0 text-xs text-neutral2">icons</span>
            <Button size="icon-xs" variant="ghost" aria-label="Add"><PlusIcon /></Button>
            <Button size="icon-sm" variant="ghost" aria-label="Add"><PlusIcon /></Button>
            <Button size="icon" variant="secondary" aria-label="Settings"><Settings2Icon /></Button>
            <Button size="icon-lg" variant="outline" aria-label="Settings"><Settings2Icon /></Button>
          </div>
          <div className="flex max-w-[420px] gap-2">
            <Button size="2xl" variant="signal" className="flex-1">Create position</Button>
          </div>
        </div>
      </Block>

      <Block title="Choices · segmented control, switch, tabs, select">
        <div className="flex flex-wrap items-start gap-8">
          <ToggleGroup type="single" variant="outline" size="sm" value={range} onValueChange={(v) => v && setRange(v)}>
            {["1H", "1D", "1W", "1M", "1Y"].map((k) => (
              <ToggleGroupItem key={k} value={k}>{k}</ToggleGroupItem>
            ))}
          </ToggleGroup>
          <ToggleGroup type="single" variant="outline" defaultValue="custom">
            <ToggleGroupItem value="full">Full range</ToggleGroupItem>
            <ToggleGroupItem value="custom">Custom range</ToggleGroupItem>
          </ToggleGroup>
          <div className="flex items-center gap-3">
            <Switch checked={on} onCheckedChange={setOn} aria-label="Testnet mode" />
            <Switch checked={!on} onCheckedChange={(x) => setOn(!x)} aria-label="Off example" />
            <Switch checked disabled aria-label="Disabled on" />
            <Switch size="sm" checked={on} onCheckedChange={setOn} aria-label="Small" />
          </div>
          <Tabs defaultValue="overview">
            <TabsList>
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="tokens">Tokens</TabsTrigger>
              <TabsTrigger value="pools">Pools</TabsTrigger>
              <TabsTrigger value="rules">Rules</TabsTrigger>
            </TabsList>
          </Tabs>
          <Tabs defaultValue="tokens">
            <TabsList variant="line">
              <TabsTrigger value="tokens">Tokens</TabsTrigger>
              <TabsTrigger value="pools">Pools</TabsTrigger>
              <TabsTrigger value="transactions">Transactions</TabsTrigger>
            </TabsList>
          </Tabs>
          <Select key={`s-${open}`} defaultValue="0.30" defaultOpen={open === "select"}>
            <SelectTrigger className="w-48" aria-label="Fee tier">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="0.05">0.05% fee</SelectItem>
              <SelectItem value="0.30">0.30% fee</SelectItem>
              <SelectItem value="1.00">1.00% fee</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </Block>

      <Block title="Overlays · modal (a bottom sheet under 640 px), menu, popover, tooltip">
        <div className="flex flex-wrap items-center gap-3">
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="secondary">Open a modal</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Turn on Testnet mode?</DialogTitle>
                <DialogDescription>Positions, prices and balances switch to Base Sepolia and Unichain Sepolia. Nothing there is real money.</DialogDescription>
              </DialogHeader>
              <div className="rounded-md bg-surface2 p-3 text-sm text-neutral2">Your wallet stays connected; the page stays where it is.</div>
              <DialogFooter showCloseButton>
                <Button variant="signal">Turn on</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <DropdownMenu key={`m-${open}`} defaultOpen={open === "menu"} modal={open !== "menu"}>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">
                Pool <ChevronDownIcon data-icon="inline-end" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-56" align="start">
              <DropdownMenuLabel>Pool</DropdownMenuLabel>
              <DropdownMenuItem>View positions</DropdownMenuItem>
              <DropdownMenuItem>Create position</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive">Stop every rule</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Popover key={`p-${open}`} defaultOpen={open === "popover"}>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Settings"><Settings2Icon /></Button>
            </PopoverTrigger>
            <PopoverContent align="start">
              <div className="flex items-center justify-between">
                <span>Max slippage</span>
                <span className="num text-neutral2">2.5%</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Deadline</span>
                <span className="num text-neutral2">20 min</span>
              </div>
            </PopoverContent>
          </Popover>
          <Tooltip key={`t-${open}`} open={open === "tooltip" ? true : undefined}>
            <TooltipTrigger asChild>
              <button type="button" className="inline-flex items-center gap-1 text-sm text-neutral2">
                Fee tier <InfoIcon className="size-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent>The share of every swap that goes to the pool&apos;s liquidity providers.</TooltipContent>
          </Tooltip>
        </div>
      </Block>

      <Block title="Loading · the sweep over blocks, rows and a chart">
        <div className="grid gap-4 md:grid-cols-[1fr_320px]">
          <div className="flex flex-col gap-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton className="size-10 rounded-full" />
                <div className="flex flex-1 flex-col gap-2">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3 w-24" />
                </div>
                <Skeleton className="h-4 w-20" />
              </div>
            ))}
          </div>
          <Skeleton className="h-36 rounded-xl" />
        </div>
      </Block>

      <Block title="Marks · wallet avatars (twelve shapes, ten colours), chips">
        <div className="flex flex-wrap items-center gap-3">
          {WALLETS.map((w) => (
            <WalletPicture key={w} address={w} size={40} />
          ))}
          <WalletPicture address={WALLETS[0]!} size={24} />
          <WalletPicture address={WALLETS[0]!} size={16} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex gap-0.5">
            <Badge className="rounded-r-none">v4</Badge>
            <Badge className="rounded-l-none">0.30%</Badge>
          </span>
          <Badge variant="secondary">Hook</Badge>
          <Badge variant="outline">Testnet</Badge>
          <Badge>Closed</Badge>
        </div>
      </Block>
    </>
  );
}
