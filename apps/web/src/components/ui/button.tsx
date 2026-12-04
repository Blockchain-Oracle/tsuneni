import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { Slot } from "radix-ui"

/*
 * One button grammar: a colour (neutral, brand, critical) at an emphasis (filled, soft, outlined, text). The names
 * stay the ones the app already calls:
 *   default     neutral, filled      ink on the page's paper
 *   signal      brand, filled        the action Tsuneni exists for (white label on vermilion)
 *   signal-soft brand, soft          a brand action that isn't the page's main one
 *   secondary   neutral, soft        everything else that's a button
 *   outline     neutral, outlined    a quiet choice beside a filled one
 *   ghost       neutral, text        toolbars and icon buttons
 *   destructive critical, soft       remove, stop, revoke
 *   link        brand, text          an inline link that acts
 * Filled and soft buttons go flat when disabled (surface2, neutral2 label); a press scales to 0.98.
 */
const flat = "disabled:bg-surface2 disabled:text-neutral2 disabled:opacity-100"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-md border border-transparent bg-clip-padding font-medium whitespace-nowrap outline-none select-none transition-[transform,filter] duration-100 ease-fast active:not-aria-[haspopup]:not-disabled:scale-[0.98] focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-neutral2 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-critical aria-invalid:ring-3 aria-invalid:ring-critical/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: `bg-neutral1 text-surface1 hover:bg-neutral1-hovered aria-expanded:bg-neutral1-hovered ${flat}`,
        signal: `bg-accent1-fill text-white hover:bg-accent1-fill-hovered aria-expanded:bg-accent1-fill-hovered ${flat}`,
        "signal-soft": `bg-accent2 text-accent1-ink hover:bg-accent2-hovered hover:text-accent1-ink aria-expanded:bg-accent2-hovered ${flat}`,
        secondary: `bg-surface3 text-neutral1 hover:bg-surface3-hovered aria-expanded:bg-surface3-hovered ${flat}`,
        outline:
          "border-surface3 bg-transparent text-neutral1 hover:border-surface3-hovered hover:bg-surface1-hovered aria-expanded:border-surface3-hovered aria-expanded:bg-surface1-hovered",
        ghost: "text-neutral1 hover:bg-surface1-hovered aria-expanded:bg-surface1-hovered",
        destructive: `bg-critical-secondary text-critical hover:bg-[color-mix(in_srgb,var(--critical)_20%,transparent)] hover:text-critical-hovered focus-visible:ring-critical/30 ${flat}`,
        link: "h-auto! border-0 px-0! text-accent1-ink underline-offset-4 hover:text-accent1-ink hover:underline",
      },
      size: {
        // the reference's xsmall/small: 12 px corners
        default: "h-8 gap-1.5 px-3 text-sm has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5",
        xs: "h-6 gap-1 rounded-[8px] px-2 text-xs has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 px-2.5 text-xs has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-1.5 px-3 text-sm has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5",
        // medium: 16 px corners, 16 px label
        xl: "h-11 gap-2 rounded-lg px-4 text-base has-data-[icon=inline-end]:pr-3.5 has-data-[icon=inline-start]:pl-3.5 [&_svg:not([class*='size-'])]:size-5",
        // large: a form's main action (Swap, Create, Review), 20 px corners, 18 px label
        "2xl": "h-[52px] gap-3 rounded-xl px-5 text-lg [&_svg:not([class*='size-'])]:size-5",
        icon: "size-8",
        "icon-xs": "size-6 rounded-[8px] [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-7",
        "icon-lg": "size-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
