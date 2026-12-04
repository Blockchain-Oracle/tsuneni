"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { Toggle as TogglePrimitive } from "radix-ui"

const toggleVariants = cva(
  "group/toggle inline-flex items-center justify-center gap-1 rounded-md text-sm font-medium whitespace-nowrap outline-none focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-neutral2 disabled:pointer-events-none disabled:opacity-50 aria-invalid:ring-critical/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-transparent text-neutral2 hover:bg-surface1-hovered hover:text-neutral1 aria-pressed:bg-surface3 aria-pressed:text-neutral1 data-[state=on]:bg-surface3 data-[state=on]:text-neutral1",
        // the segmented control's option: round, neutral2 until chosen (the group draws the chosen pill)
        outline:
          "rounded-full bg-transparent text-neutral2 hover:text-neutral1 data-[state=on]:bg-surface3 data-[state=on]:text-neutral1",
      },
      size: {
        default: "h-9 min-w-9 px-3 has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5",
        sm: "h-[22px] min-w-[22px] px-2.5 text-xs has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-10 min-w-10 px-3.5 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Toggle({
  className,
  variant = "default",
  size = "default",
  ...props
}: React.ComponentProps<typeof TogglePrimitive.Root> &
  VariantProps<typeof toggleVariants>) {
  return (
    <TogglePrimitive.Root
      data-slot="toggle"
      className={cn(toggleVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Toggle, toggleVariants }
