import { redirect } from "next/navigation";

/** Explore opens on its pools until its tokens table lands. */
export default function Page() {
  redirect("/explore/pools");
}
