/* The product's marks: the 常 seal (context/brand/seal.svg) and Reactive's own mark, as in the app. */

export function Seal({ size = 24, className = "" }: { size?: number; className?: string }) {
  // biome-ignore lint/performance/noImgElement: a static export
  return <img src="/seal.svg" alt="" width={size} height={size} className={`rounded-[6px] ${className}`} />
}

export function ReactiveMark({ size = 14, className = "" }: { size?: number; className?: string }) {
  // biome-ignore lint/performance/noImgElement: a static export
  return <img src="/logos/reactive-mark.svg" alt="Reactive" width={size} height={size} className={className} />
}

/** A chain or token logo from public/logos, in its own colours. */
export function Mark({ name, size = 16, alt = "" }: { name: string; size?: number; alt?: string }) {
  const src = name.includes(".") ? `/logos/${name}` : `/logos/${name}.svg`
  // biome-ignore lint/performance/noImgElement: a static export
  return <img src={src} alt={alt} width={size} height={size} className="inline-block align-[-0.2em]" />
}
