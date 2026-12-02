import type { Metadata } from "next";
import { TryPage } from "@/features/dev/try-gallery";

export const metadata: Metadata = { title: "Try states", robots: { index: false } };

/** /dev/try: only the Try section of the gallery, for reviewing its states at true size. */
export default function Page() {
  return <TryPage />;
}
