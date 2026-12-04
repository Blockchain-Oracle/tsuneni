"use client"

import * as React from "react"
import { type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui"

import { toggleVariants } from "@/components/ui/toggle"

const ToggleGroupContext = React.createContext<
  VariantProps<typeof toggleVariants> & {
    spacing?: number
    orientation?: "horizontal" | "vertical"
  }
>({
  size: "default",
  variant: "default",
  spacing: 2,
  orientation: "horizontal",
})

/*
 * variant="outline" is the segmented control: a bordered pill holding round options, the chosen one on a surface3
 * pill that slides between them. sm is the chart-range size (30 px, 12 px labels); default is the form size (44 px,
 * 14 px labels). Before hydration the chosen option paints its own pill, so nothing jumps.
 */
function useSlidingPill(root: React.RefObject<HTMLDivElement | null>, on: boolean) {
  const [pill, setPill] = React.useState<{ x: number; y: number; w: number; h: number } | null>(null)
  React.useLayoutEffect(() => {
    const el = root.current
    if (!on || !el) return
    const place = () => {
      const chosen = el.querySelectorAll<HTMLElement>('[data-slot="toggle-group-item"][data-state="on"]')
      if (chosen.length !== 1) return setPill(null)
      const item = chosen[0]!
      setPill({ x: item.offsetLeft, y: item.offsetTop, w: item.offsetWidth, h: item.offsetHeight })
    }
    place()
    const watch = new MutationObserver(place)
    watch.observe(el, { subtree: true, attributes: true, attributeFilter: ["data-state"], childList: true, characterData: true })
    const size = new ResizeObserver(place)
    size.observe(el)
    return () => {
      watch.disconnect()
      size.disconnect()
    }
  }, [root, on])
  return pill
}

function ToggleGroup({
  className,
  variant,
  size,
  spacing = 2,
  orientation = "horizontal",
  children,
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Root> &
  VariantProps<typeof toggleVariants> & {
    spacing?: number
    orientation?: "horizontal" | "vertical"
  }) {
  const segmented = variant === "outline"
  const root = React.useRef<HTMLDivElement>(null)
  const pill = useSlidingPill(root, segmented)
  return (
    <ToggleGroupPrimitive.Root
      ref={root}
      data-slot="toggle-group"
      data-variant={variant}
      data-size={size}
      data-spacing={spacing}
      data-orientation={orientation}
      data-pill={pill ? "ready" : undefined}
      style={{ "--gap": spacing } as React.CSSProperties}
      className={cn(
        "group/toggle-group flex w-fit flex-row items-center gap-[--spacing(var(--gap))] rounded-lg data-[size=sm]:rounded-md data-vertical:flex-col data-vertical:items-stretch",
        segmented &&
          "relative isolate gap-0.5 rounded-2xl border border-surface3 p-1 data-[size=sm]:gap-0 data-[size=sm]:rounded-xl data-vertical:rounded-2xl",
        className
      )}
      {...props}
    >
      {segmented && pill && (
        <span
          aria-hidden
          className="pointer-events-none absolute top-0 left-0 -z-10 rounded-full bg-surface3 transition-[transform,width,height] duration-200 ease-fast"
          style={{ width: pill.w, height: pill.h, transform: `translate(${pill.x}px, ${pill.y}px)` }}
        />
      )}
      <ToggleGroupContext.Provider
        value={{ variant, size, spacing, orientation }}
      >
        {children}
      </ToggleGroupContext.Provider>
    </ToggleGroupPrimitive.Root>
  )
}

function ToggleGroupItem({
  className,
  children,
  variant = "default",
  size = "default",
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Item> &
  VariantProps<typeof toggleVariants>) {
  const context = React.useContext(ToggleGroupContext)
  const segmented = (context.variant || variant) === "outline"

  return (
    <ToggleGroupPrimitive.Item
      data-slot="toggle-group-item"
      data-variant={context.variant || variant}
      data-size={context.size || size}
      data-spacing={context.spacing}
      className={cn(
        "shrink-0 focus:z-10 focus-visible:z-10",
        !segmented &&
          "group-data-[spacing=0]/toggle-group:rounded-none group-data-[spacing=0]/toggle-group:px-2 group-data-horizontal/toggle-group:data-[spacing=0]:first:rounded-l-lg group-data-horizontal/toggle-group:data-[spacing=0]:last:rounded-r-lg group-data-vertical/toggle-group:data-[spacing=0]:first:rounded-t-lg group-data-vertical/toggle-group:data-[spacing=0]:last:rounded-b-lg",
        toggleVariants({
          variant: context.variant || variant,
          size: context.size || size,
        }),
        segmented && "group-data-[pill=ready]/toggle-group:data-[state=on]:bg-transparent!",
        className
      )}
      {...props}
    >
      {children}
    </ToggleGroupPrimitive.Item>
  )
}

export { ToggleGroup, ToggleGroupItem }
