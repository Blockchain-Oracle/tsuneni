import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { Slot } from "radix-ui"

const badgeVariants = cva(
  "group/badge inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-xs border border-transparent px-1.5 py-0.5 text-xs font-normal whitespace-nowrap transition-all focus-visible:border-ring focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-neutral2 has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&>svg]:pointer-events-none [&>svg]:size-3!",
  {
    variants: {
      variant: {
        default: "bg-surface3 text-neutral2 [a]:hover:bg-surface3-hovered",
        secondary:
          "bg-surface2 text-neutral2 [a]:hover:bg-surface3",
        destructive:
          "bg-critical-secondary text-critical",
        outline:
          "border-surface3 text-neutral2 [a]:hover:bg-surface1-hovered",
        ghost:
          "text-neutral2 hover:bg-surface1-hovered",
        link: "text-accent1-ink hover:text-accent1-ink",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "span"

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants }
