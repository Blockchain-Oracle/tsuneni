"use client"

import { useTheme } from "next-themes"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { InfoIcon, Loader2Icon } from "lucide-react"
import { CheckFilled, TriangleFilled } from "@/components/marks/filled-glyphs"

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      icons={{
        success: (
          <CheckFilled className="size-6 text-success" />
        ),
        info: (
          <InfoIcon className="size-6 text-neutral2" />
        ),
        warning: (
          <TriangleFilled className="size-6 text-warning" />
        ),
        error: (
          <TriangleFilled className="size-6 text-critical" />
        ),
        loading: (
          <Loader2Icon className="size-6 animate-spin text-neutral2" />
        ),
      }}
      // top right, 56 px down (the reference: Sonner's 24 plus a 32 margin, clear of the wallet button), 348 wide (full width on a phone), 10 s, the stack expanded; Sonner pauses the timer itself
      // while the tab is hidden (document.hidden), as the reference does
      position="top-right"
      offset={{ top: 56, right: 24 }}
      mobileOffset={{ top: 12, left: 12, right: 12 }}
      duration={10_000}
      expand
      gap={8}
      closeButton
      style={
        {
          "--width": "348px",
          "--normal-bg": "var(--surface1)",
          "--normal-text": "var(--neutral1)",
          "--normal-border": "var(--surface3)",
          "--border-radius": "12px",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "cn-toast shadow-medium! p-3! pr-10! gap-1.5! text-sm! items-start!",
          icon: "size-6! m-0!",
          title: "font-normal! leading-5!",
          description: "text-neutral2! leading-5!",
          // View: our small secondary button, centred on the toast like the close beside it
          actionButton:
            "self-center! h-8! rounded-[12px]! bg-surface3! px-3! text-sm! font-normal! text-neutral1! hover:bg-surface3-hovered! focus-visible:outline-1! focus-visible:outline-neutral2!",
          // the close: 16 px, centred on the toast's right, 8 px from the text
          closeButton: "transform-none! left-auto! right-3! top-[calc(50%-12px)]! size-6! border-0! bg-transparent! text-neutral2! hover:text-neutral1! hover:bg-surface2! [&_svg]:size-4!",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
