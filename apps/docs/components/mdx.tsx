import { Accordion, Accordions } from "fumadocs-ui/components/accordion"
import { File, Files, Folder } from "fumadocs-ui/components/files"
import { ImageZoom } from "fumadocs-ui/components/image-zoom"
import { Step, Steps } from "fumadocs-ui/components/steps"
import { Tab, Tabs } from "fumadocs-ui/components/tabs"
import { TypeTable } from "fumadocs-ui/components/type-table"
import defaultMdxComponents from "fumadocs-ui/mdx"
import { icons } from "lucide-react"
import type { MDXComponents } from "mdx/types"
import type { ComponentProps } from "react"
import { BRANDS } from "@/lib/brands"
import { Mark, ReactiveMark, Seal } from "./brand"
import { Diagram } from "./diagram"
import { Flow, Layers, Stats } from "./flow"
import { Logo, LogoCloud } from "./logo-cloud"
import { Phone, Phones, Shot } from "./phone"
import { Proof, Tx } from "./proof"

/** Everything Tsuneni runs on, as the endless row. */
function Brands() {
  return <LogoCloud brands={BRANDS} />
}

/** A lucide icon by name, so .mdx files can write `icon={<Icon name="Zap" />}` without imports. */
function Icon({ name, ...props }: { name: keyof typeof icons } & ComponentProps<"svg">) {
  const Glyph = icons[name]
  return Glyph ? <Glyph {...props} /> : null
}

export function getMDXComponents(components?: MDXComponents) {
  return {
    ...defaultMdxComponents,
    img: (props: ComponentProps<"img">) => <ImageZoom {...(props as ComponentProps<typeof ImageZoom>)} />,
    Accordion,
    Accordions,
    Files,
    Folder,
    File,
    Step,
    Steps,
    Tab,
    Tabs,
    TypeTable,
    Diagram,
    Flow,
    Layers,
    Stats,
    Brands,
    Logo,
    LogoCloud,
    Mark,
    Seal,
    ReactiveMark,
    Phone,
    Phones,
    Shot,
    Proof,
    Tx,
    Icon,
    ...components,
  } satisfies MDXComponents
}

export const useMDXComponents = getMDXComponents

declare global {
  type MDXProvidedComponents = ReturnType<typeof getMDXComponents>
}
