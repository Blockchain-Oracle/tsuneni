import type { Metadata } from "next";
import { PitchScreen } from "@/features/pitch/pitch-screen";

export const metadata: Metadata = { title: "Pitch", description: "Tsuneni: your own rules for your Uniswap positions, run on-chain in about a second." };

export default function Page() {
  return <PitchScreen />;
}
