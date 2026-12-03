import type { Metadata } from "next";
import { DemoScreen } from "@/features/demo/demo-screen";

export const metadata: Metadata = { title: "Demo" };

export default function Page() {
  return <DemoScreen />;
}
