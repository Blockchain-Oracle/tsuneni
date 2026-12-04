import type { Metadata } from "next";
import { PrivacyText } from "@/features/legal/privacy";

export const metadata: Metadata = { title: "Privacy" };

export default function Page() {
  return <PrivacyText />;
}
