import type { Metadata } from "next";
import { OwnPortfolio } from "@/features/home/own-portfolio";

export const metadata: Metadata = { title: "Positions" };

export default function Page() {
  return <OwnPortfolio tab="positions" />;
}
