"use client"

import * as React from "react"
import { cn } from "cn"
import { CheckIcon } from "lucide-react"
import { Switch as SwitchPrimitive } from "radix-ui"

/*
 * A 60 × 32 track (sm: 44 × 24) with a white thumb that stretches on hover or press; on, the track takes the brand
 * colour and the thumb carries a check in it. Off, the track is neutral3.
 */
function Switch({
  className,
  size = "default",
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root> & {
  size?: "sm" | "default"
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(
        "peer group/switch relative inline-flex shrink-0 cursor-pointer items-center rounded-full p-1 outline-none transition-colors duration-80 ease-in-out after:absolute after:-inset-x-2 after:-inset-y-1.5 focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-neutral2 data-[size=default]:h-8 data-[size=default]:w-15 data-[size=sm]:h-6 data-[size=sm]:w-11 data-[size=sm]:p-[3px] data-checked:bg-accent1 data-checked:hover:bg-accent1-hovered data-unchecked:bg-neutral3 data-unchecked:hover:bg-neutral3-hovered data-disabled:cursor-not-allowed data-disabled:bg-surface3",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none flex items-center justify-center rounded-full bg-white shadow-sm transition-[transform,width] duration-80 ease-in-out group-data-[size=default]/switch:h-6 group-data-[size=default]/switch:w-6 group-data-[size=default]/switch:group-hover/switch:w-7 group-data-[size=default]/switch:data-checked:translate-x-7 group-data-[size=default]/switch:group-hover/switch:data-checked:translate-x-6 group-data-[size=sm]/switch:h-[18px] group-data-[size=sm]/switch:w-[18px] group-data-[size=sm]/switch:data-checked:translate-x-5 group-data-disabled/switch:bg-neutral3"
      >
        <CheckIcon
          strokeWidth={3}
          className="size-3.5 text-accent1-ink opacity-0 transition-opacity duration-80 group-data-[size=sm]/switch:size-2.5 group-data-checked/switch:opacity-100"
        />
      </SwitchPrimitive.Thumb>
    </SwitchPrimitive.Root>
  )
}

export { Switch }
