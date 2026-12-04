"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { Tabs as TabsPrimitive } from "radix-ui"

function Tabs({
  className,
  orientation = "horizontal",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-orientation={orientation}
      className={cn(
        "group/tabs flex gap-2 data-horizontal:flex-col",
        className
      )}
      {...props}
    />
  )
}

const tabsListVariants = cva(
  "group/tabs-list inline-flex w-fit items-center justify-center-safe rounded-lg p-1 text-neutral2 group-data-horizontal/tabs:h-9 group-data-vertical/tabs:h-fit group-data-vertical/tabs:flex-col data-[variant=line]:rounded-none",
  {
    variants: {
      variant: {
        default: "bg-surface2",
        line: "h-auto! gap-6 bg-transparent p-0",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function TabsList({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> &
  VariantProps<typeof tabsListVariants>) {
  // a list that scrolls sideways (a phone) keeps its chosen tab in view, on arrival and on every change
  const ref = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    const list = ref.current
    if (!list) return
    // a list cut at an edge fades there, so a part-shown tab reads as "more this way", not as a broken one
    const fade = () => {
      const over = list.scrollWidth > list.clientWidth + 1
      const l = over && list.scrollLeft > 1
      const r = over && list.scrollLeft + list.clientWidth < list.scrollWidth - 1
      const mask = l || r ? `linear-gradient(to right, ${l ? "transparent, #000 28px" : "#000"}, ${r ? "#000 calc(100% - 28px), transparent" : "#000"})` : ""
      list.style.maskImage = mask
      list.style.webkitMaskImage = mask
    }
    const show = () => {
      fade()
      if (list.scrollWidth <= list.clientWidth) return
      const on = list.querySelector<HTMLElement>('[data-state="active"]')
      if (!on) return
      const a = on.getBoundingClientRect()
      const b = list.getBoundingClientRect()
      if (a.left < b.left) list.scrollLeft -= b.left - a.left + 8
      else if (a.right > b.right) list.scrollLeft += a.right - b.right + 8
    }
    show()
    // the chosen tab changes, or the labels grow (counts arriving) until the list overflows
    const watch = new MutationObserver(show)
    watch.observe(list, { subtree: true, attributes: true, attributeFilter: ["data-state"], childList: true, characterData: true })
    window.addEventListener("resize", show)
    list.addEventListener("scroll", fade, { passive: true })
    return () => {
      watch.disconnect()
      window.removeEventListener("resize", show)
      list.removeEventListener("scroll", fade)
    }
  }, [])
  return (
    <TabsPrimitive.List
      ref={ref}
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(tabsListVariants({ variant }), className)}
      {...props}
    />
  )
}

function TabsTrigger({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "relative inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-3 py-1 text-sm font-normal whitespace-nowrap text-neutral2 transition-[color,background-color,box-shadow] duration-200 ease-out group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start hover:text-neutral1 focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-neutral2 disabled:pointer-events-none disabled:opacity-50 has-data-[icon=inline-end]:pr-1 has-data-[icon=inline-start]:pl-1 group-data-[variant=default]/tabs-list:data-active:shadow-sm group-data-[variant=line]/tabs-list:data-active:shadow-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        "group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:data-active:border-transparent group-data-[variant=line]/tabs-list:data-active:bg-transparent dark:group-data-[variant=line]/tabs-list:data-active:border-transparent dark:group-data-[variant=line]/tabs-list:data-active:bg-transparent",
        "data-active:border-surface2 data-active:bg-surface1 data-active:text-neutral1 dark:data-active:border-transparent dark:data-active:bg-surface3",
        "group-data-[variant=line]/tabs-list:flex-none group-data-[variant=line]/tabs-list:px-0 group-data-[variant=line]/tabs-list:text-2xl group-data-[variant=line]/tabs-list:leading-[1.2] group-data-[variant=line]/tabs-list:font-normal max-[640px]:group-data-[variant=line]/tabs-list:text-xl max-[450px]:group-data-[variant=line]/tabs-list:text-lg max-[450px]:group-data-[variant=line]/tabs-list:leading-6 group-data-[variant=line]/tabs-list:hover:text-neutral1/80 group-data-[variant=line]/tabs-list:data-active:hover:text-neutral1",
        className
      )}
      {...props}
    />
  )
}

function TabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn("flex-1 text-sm outline-none", className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent, tabsListVariants }
