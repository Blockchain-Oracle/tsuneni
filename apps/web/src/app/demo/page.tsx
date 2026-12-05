import type { Metadata } from "next";
import { DemoScreen } from "@/features/demo/demo-screen";
import { FILM, youtubeId } from "@/features/demo/film";
import { filmPlayable } from "@/server/demo-film";

const DESCRIPTION = "Watch a Tsuneni rule act about a second after the Uniswap swap that crosses it, then open the real transactions behind it and try it yourself on Testnet.";

export const metadata: Metadata = {
  title: "Demo",
  description: DESCRIPTION,
  alternates: { canonical: "/demo" },
  openGraph: { title: "Tsuneni · the demo", description: DESCRIPTION, url: "/demo", type: "video.other" },
};

export default async function Page() {
  // the film plays only when YouTube says anyone can embed it; otherwise the walk-through does
  const id = youtubeId(FILM.youtube);
  const youtube = id && (await filmPlayable(id)) ? id : null;
  return <DemoScreen youtube={youtube} />;
}
