"use client"

import { useTheme } from "next-themes"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      icons={{
        success: (
          <CircleCheckIcon className="size-6 text-success" />
        ),
        info: (
          <InfoIcon className="size-6 text-neutral2" />
        ),
        warning: (
          <TriangleAlertIcon className="size-6 text-warning" />
        ),
        error: (
          <OctagonXIcon className="size-6 text-critical" />
        ),
        loading: (
          <Loader2Icon className="size-6 animate-spin text-neutral2" />
        ),
      }}
      // top right, 32 px down, 348 wide (full width on a phone), 10 s, the stack expanded
      position="top-right"
      offset={{ top: 32, right: 24 }}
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
          toast: "cn-toast shadow-medium! p-3! pr-9! gap-3! text-sm! items-start!",
          icon: "size-6! m-0!",
          title: "font-medium! leading-5!",
          description: "text-neutral2! leading-5!",
          // the close sits inside the toast's top right, not on its corner
          closeButton: "left-auto! right-2! top-3! translate-0! size-6! border-0! bg-transparent! text-neutral2! hover:text-neutral1! hover:bg-surface2!",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
