import { cacheLife } from "next/cache";
import { oembedUrl } from "@/features/demo/film";

/**
 * Whether the demo film can play in an embed right now, so /demo never shows YouTube's "Video unavailable" box: a
 * private, removed or embed-disabled video gets the walk-through instead. One answer is reused for five minutes. When
 * YouTube can't be asked (a timeout, a rate limit, no network), the answer says nothing about the video, so the player
 * stays. oEmbed: 401 private or embedding off, 403 forbidden, 404 removed, 400 an id that was never a video.
 */
export async function filmPlayable(id: string): Promise<boolean> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 300, expire: 3_600 });
  try {
    const res = await fetch(oembedUrl(id), { signal: AbortSignal.timeout(3_000) });
    return ![400, 401, 403, 404].includes(res.status);
  } catch {
    return true;
  }
}
