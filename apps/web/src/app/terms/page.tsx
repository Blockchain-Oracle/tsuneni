import type { Metadata } from "next";
import { TermsText } from "@/features/legal/terms";

export const metadata: Metadata = { title: "Terms" };

export default function Page() {
  return <TermsText />;
}
