import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TryPage } from "@/features/dev/try-gallery";

export const metadata: Metadata = { title: "Try states", robots: { index: false } };

/** /dev/try: only the Try section of the gallery, for reviewing its states at true size. */
export default function Page() {
  // a review tool, not part of the product: off in production builds unless DEV_GALLERY is set
  if (process.env.NODE_ENV === "production" && !process.env.DEV_GALLERY) notFound();
  return <TryPage />;
}
