import { cn } from "cn"

// a neutral3 block under the loading sweep: the reference's skeleton, 12 px corners unless the caller sets its own
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("load-sweep rounded-md bg-neutral3", className)}
      {...props}
    />
  )
}

export { Skeleton }
