import { HomeLayout } from "fumadocs-ui/layouts/home"
import { OffRange } from "@/components/off-range"
import { homeOptions } from "@/lib/layout.shared"

/** A missing page (exported as 404.html, which nginx serves for anything it can't find): the range loop, as in the app. */
export default function NotFound() {
  return (
    <HomeLayout {...homeOptions()}>
      <OffRange />
    </HomeLayout>
  )
}
