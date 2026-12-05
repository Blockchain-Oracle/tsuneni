import type { BaseLayoutProps, LinkItemType } from "fumadocs-ui/layouts/shared"
import { ReactiveMark, Seal } from "@/components/brand"
import { DOCS, SITE } from "./site"

/** The one filled action in the bar, signal blue like the app's primary buttons. */
const openApp: LinkItemType = {
  type: "custom",
  secondary: true,
  children: (
    <a
      href={SITE.app}
      className="inline-flex h-8 items-center rounded-md bg-fd-primary px-3.5 text-[13px] font-semibold whitespace-nowrap text-fd-primary-foreground transition-opacity hover:opacity-85"
    >
      Open Tsuneni
    </a>
  ),
}

/** The demo, beside the app in every bar. */
const demo: LinkItemType = { text: "Demo", url: SITE.demo, external: true, secondary: true }

/** The bar on every page: the seal and name, "on Reactive", GitHub, and the app. */
export function baseOptions(): BaseLayoutProps {
  return {
    githubUrl: SITE.repo,
    nav: {
      title: (
        <span className="flex items-center gap-2.5">
          <Seal size={24} />
          <span className="text-[17px] font-semibold tracking-[-0.01em]">{SITE.name}</span>
          <span aria-hidden className="h-4 w-px bg-fd-border" />
          <span className="flex items-center gap-1.5 text-[12px] font-medium text-fd-muted-foreground">
            on <ReactiveMark size={14} /> Reactive
          </span>
        </span>
      ),
      url: "/",
    },
    links: [demo, openApp],
  }
}

/** The home page's bar also names the docs' sections (inside the docs they're the tabs). */
export function homeOptions(): BaseLayoutProps {
  const base = baseOptions()
  return {
    ...base,
    links: [
      { text: "Guide", url: DOCS.start, active: "nested-url" },
      { text: "How it works", url: DOCS.how, active: "nested-url" },
      { text: "Reactive", url: DOCS.reactive, active: "nested-url" },
      { text: "Build", url: DOCS.build, active: "nested-url" },
      demo,
      openApp,
    ],
  }
}
