import type { Metadata } from "next";
import { OwnPortfolio } from "@/features/home/own-portfolio";

export const metadata: Metadata = { title: "Portfolio" };

export default function Page() {
  return <OwnPortfolio />;
}
