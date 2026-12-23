import type { Env } from "./service";

const UA = "dive-diary/1.0 (personal dive logbook; Cloudflare Worker)";

async function summary(title: string) {
  const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, "_"))}?redirect=true`;
  const res = await fetch(url, { headers: { "User-Agent": UA, "Api-User-Agent": UA, Accept: "application/json" } });
  // 404 means "no such article"; anything else (429, 5xx) is worth another try later
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`wikipedia ${res.status}`);
  const j: any = await res.json();
  if (j.type === "disambiguation" || !j.extract) return null;
  return j;
}

/**
 * Fill summary + thumbnail from Wikipedia. Best effort. Returns false when Wikipedia could not be
 * reached (rate limit, outage); the row then stays unchecked so a later call tries again.
 */
export async function enrichSpecies(env: Env, row: Record<string, any>): Promise<boolean> {
  const candidates = [row.wiki_title, row.scientific, row.common].filter(Boolean);
  let j: any = null;
  for (const t of Array.from(new Set(candidates))) {
    try { j = await summary(t); } catch (e: any) { console.warn(`species ${row.slug}: ${e?.message || e}`); return false; }
    if (j) break;
  }
  let thumb: string | null = null;
  let image: string | null = null;
  if (j?.thumbnail?.source) {
    thumb = j.thumbnail.source;
    const ow = j.originalimage?.width ?? 0;
    image = ow > 960 && /\/\d+px-/.test(thumb!) ? thumb!.replace(/\/\d+px-/, "/960px-") : j.originalimage?.source ?? thumb;
  }
  await env.DB.prepare(
    `UPDATE species SET wiki_summary=COALESCE(?, wiki_summary), wiki_url=COALESCE(?, wiki_url),
     thumb_url=COALESCE(?, thumb_url), image_url=COALESCE(?, image_url), wiki_checked_at=datetime('now') WHERE id=?`
  ).bind(j?.extract ?? null, j?.content_urls?.desktop?.page ?? null, thumb, image, row.id).run();
  return true;
}
