import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Gallery } from "@/features/dev/gallery";

export const metadata: Metadata = { title: "Components", robots: { index: false } };

export default function Page() {
  // a review tool, not part of the product: off in production builds unless DEV_GALLERY is set
  if (process.env.NODE_ENV === "production" && !process.env.DEV_GALLERY) notFound();
  return <Gallery />;
}
