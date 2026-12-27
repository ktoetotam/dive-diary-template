import { buildMatcher, findMentions, normalizeName, slugify } from "../public/js/match.js";
import { SEED_SPECIES } from "./seed-species";
import { SAMPLE_DIVES, SAMPLE_SITES } from "./samples";
import { enrichSpecies } from "./wiki";

export interface Env {
  DB: D1Database;
  MEDIA: R2Bucket;
  ASSETS: Fetcher;
  DIARY_API_KEY?: string;
  GOOGLE_CLIENT_ID?: string;
  OWNER_EMAILS?: string;
  VIEWER_EMAILS?: string;
  PUBLIC_READ?: string;
  SEED_SAMPLES?: string;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

type Row = Record<string, any>;

const DIVE_COLUMNS = [
  "date", "time_in", "title", "duration_min", "max_depth_m", "avg_depth_m", "water_temp_c", "air_temp_c",
  "visibility_m", "current", "conditions", "entry", "gas", "o2_pct", "start_bar", "end_bar", "tank",
  "weight_kg", "suit", "buddy", "guide", "operator", "boat", "computer", "rating", "notes",
] as const;
const NUMERIC = new Set(["duration_min", "max_depth_m", "avg_depth_m", "water_temp_c", "air_temp_c", "visibility_m", "o2_pct", "start_bar", "end_bar", "weight_kg", "rating"]);

// Friendly synonyms an agent (or a person) might use.
const SYNONYMS: Record<string, string> = {
  depth: "max_depth_m", max_depth: "max_depth_m", maxdepth: "max_depth_m",
  avg_depth: "avg_depth_m", average_depth: "avg_depth_m",
  duration: "duration_min", bottom_time: "duration_min", dive_time: "duration_min", time: "duration_min", minutes: "duration_min",
  temp: "water_temp_c", temperature: "water_temp_c", water_temp: "water_temp_c", water_temperature: "water_temp_c",
  air_temp: "air_temp_c", visibility: "visibility_m", vis: "visibility_m",
  start_pressure: "start_bar", end_pressure: "end_bar", weights: "weight_kg", weight: "weight_kg",
  wetsuit: "suit", exposure_suit: "suit", dive_buddy: "buddy", buddies: "buddy", divemaster: "guide", dive_guide: "guide",
  dive_center: "operator", dive_centre: "operator", shop: "operator", vessel: "boat", entry_type: "entry",
  nitrox: "o2_pct", time_in_water: "time_in", start_time: "time_in", description: "notes", story: "notes", log: "notes",
};

const json = (v: any, fallback: any) => {
  if (v == null || v === "") return fallback;
  try { return typeof v === "string" ? JSON.parse(v) : v; } catch { return fallback; }
};

function num(v: any): number | null {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const m = String(v).replace(",", ".").match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}

function listText(v: any): string | null {
  if (v == null || v === "") return null;
  if (Array.isArray(v)) return v.map(String).join(", ");
  return String(v);
}

// ---------------------------------------------------------------- seeding

let seededChecked = false;
export async function ensureSeeded(env: Env) {
  if (seededChecked) return;
  const done = await env.DB.prepare("SELECT value FROM meta WHERE key='seeded'").first<Row>();
  if (!done) {
    const stmts: D1PreparedStatement[] = [];
    for (const [common, scientific, grp, family, aliases] of SEED_SPECIES) {
      stmts.push(env.DB.prepare(
        "INSERT OR IGNORE INTO species (slug, common, scientific, grp, family, aliases, wiki_title) VALUES (?,?,?,?,?,?,?)"
      ).bind(slugify(common), common, scientific, grp, family, JSON.stringify(aliases), scientific));
    }
    const includeSamples = env.SEED_SAMPLES === "1";
    if (includeSamples) {
      for (const s of SAMPLE_SITES) {
        stmts.push(env.DB.prepare(
          "INSERT OR IGNORE INTO sites (slug, name, lat, lng, country, region, description, coords_approx, demo) VALUES (?,?,?,?,?,?,?,1,1)"
        ).bind(slugify(s.name), s.name, s.lat, s.lng, s.country, s.region, s.description));
      }
    }
    stmts.push(env.DB.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('seeded', datetime('now'))"));
    await env.DB.batch(stmts);
    if (includeSamples) {
      const real = await env.DB.prepare("SELECT COUNT(*) n FROM dives").first<Row>();
      if (!real?.n) {
        let i = 1;
        for (const d of SAMPLE_DIVES) {
          await saveDive(env, { ...d }, { demo: true, ref: `sample-${i++}` });
        }
      }
    }
  }
  seededChecked = true;
}

// ---------------------------------------------------------------- visibility

async function showDemo(env: Env): Promise<boolean> {
  const r = await env.DB.prepare("SELECT COUNT(*) n FROM dives WHERE demo=0").first<Row>();
  return !r?.n;
}
const demoClause = (show: boolean, alias = "d") => (show ? "1=1" : `${alias}.demo=0`);
const DIVE_KEY = "(d.date, COALESCE(d.number, -1), COALESCE(d.time_in, ''), d.id)";
const DIVE_ORDER_ASC = "d.date ASC, COALESCE(d.number, -1) ASC, COALESCE(d.time_in, '') ASC, d.id ASC";
const DIVE_ORDER_DESC = "d.date DESC, COALESCE(d.number, -1) DESC, COALESCE(d.time_in, '') DESC, d.id DESC";

// ---------------------------------------------------------------- species

export async function allSpecies(env: Env): Promise<Row[]> {
  const { results } = await env.DB.prepare("SELECT * FROM species ORDER BY common").all<Row>();
  return results.map((s) => ({ ...s, aliases: json(s.aliases, []) }));
}

export async function resolveSpecies(env: Env, input: any, opts: { create: boolean }): Promise<Row | null> {
  const spec = typeof input === "string" ? { name: input } : input || {};
  const name = spec.name || spec.common || spec.scientific;
  if (!name && !spec.slug) return null;
  const all = await allSpecies(env);
  const wanted = [spec.slug, spec.common, spec.scientific, spec.name].filter(Boolean).map(normalizeName);
  for (const s of all) {
    const keys = [s.slug, s.common, s.scientific, ...s.aliases].filter(Boolean).map(normalizeName);
    if (wanted.some((w) => keys.includes(w) || keys.includes(w.replace(/e?s$/, "")))) return s;
  }
  if (!opts.create) return null;
  return upsertSpecies(env, { common: spec.common || spec.name, scientific: spec.scientific, needs_review: !spec.scientific, ...spec });
}

export async function upsertSpecies(env: Env, input: any): Promise<Row> {
  const common = input.common || input.name;
  if (!common && !input.slug) throw new HttpError(400, "species needs a common name");
  const slug = input.slug || slugify(common);
  const existing = await env.DB.prepare("SELECT * FROM species WHERE slug=?").bind(slug).first<Row>();
  const aliases = Array.from(new Set([...(existing ? json(existing.aliases, []) : []), ...(input.aliases || [])]));
  const val = (k: string) => (input[k] !== undefined ? input[k] : existing?.[k] ?? null);
  const grp = input.group ?? input.grp;
  if (existing) {
    await env.DB.prepare(
      `UPDATE species SET common=?, scientific=?, aliases=?, family=?, grp=?, description=?, wiki_title=?,
       needs_review=?, wiki_checked_at=CASE WHEN ? THEN NULL ELSE wiki_checked_at END, updated_at=datetime('now') WHERE id=?`
    ).bind(
      common || existing.common, val("scientific"), JSON.stringify(aliases), val("family"), grp ?? existing.grp,
      val("description"), input.wiki_title ?? existing.wiki_title ?? input.scientific ?? existing.scientific,
      input.needs_review != null ? (input.needs_review ? 1 : 0) : existing.needs_review,
      input.wiki_title || input.scientific ? 1 : 0, existing.id
    ).run();
  } else {
    await env.DB.prepare(
      "INSERT INTO species (slug, common, scientific, aliases, family, grp, description, wiki_title, needs_review) VALUES (?,?,?,?,?,?,?,?,?)"
    ).bind(slug, common, input.scientific ?? null, JSON.stringify(aliases), input.family ?? null, grp ?? "Other",
      input.description ?? null, input.wiki_title ?? input.scientific ?? common, input.needs_review ? 1 : 0).run();
  }
  const row = await env.DB.prepare("SELECT * FROM species WHERE slug=?").bind(slug).first<Row>();
  return { ...row!, aliases: json(row!.aliases, []) };
}

export async function listSpecies(env: Env) {
  const show = await showDemo(env);
  const { results } = await env.DB.prepare(
    `SELECT sp.*, COUNT(d.id) AS seen_count, MIN(d.date) AS first_seen, MAX(d.date) AS last_seen
     FROM species sp
     LEFT JOIN sightings si ON si.species_id = sp.id
     LEFT JOIN dives d ON d.id = si.dive_id AND ${demoClause(show)}
     GROUP BY sp.id ORDER BY seen_count DESC, sp.common`
  ).all<Row>();
  return results.map(publicSpecies);
}

function publicSpecies(s: Row) {
  return {
    slug: s.slug, common: s.common, scientific: s.scientific, aliases: json(s.aliases, []), family: s.family,
    group: s.grp, description: s.description, summary: s.wiki_summary, wiki_url: s.wiki_url,
    thumb: s.thumb_url, image: s.image_url, needs_review: !!s.needs_review,
    seen_count: s.seen_count ?? undefined, first_seen: s.first_seen ?? undefined, last_seen: s.last_seen ?? undefined,
  };
}

export async function getSpecies(env: Env, slug: string, ctx?: ExecutionContext) {
  let row = await env.DB.prepare("SELECT * FROM species WHERE slug=?").bind(slug).first<Row>();
  if (!row) throw new HttpError(404, "no such species");
  if (!row.wiki_checked_at) {
    await enrichSpecies(env, row);
    row = await env.DB.prepare("SELECT * FROM species WHERE slug=?").bind(slug).first<Row>();
  }
  const show = await showDemo(env);
  const { results: dives } = await env.DB.prepare(
    `SELECT d.ref, d.number, d.demo, d.activity, d.date, d.title, d.max_depth_m, s.name AS site_name, s.slug AS site_slug, s.country,
            si.note, si.count, si.source
     FROM sightings si JOIN dives d ON d.id = si.dive_id LEFT JOIN sites s ON s.id = d.site_id
     WHERE si.species_id=? AND ${demoClause(show)} ORDER BY ${DIVE_ORDER_DESC}`
  ).bind(row!.id).all<Row>();
  const { results: media } = await env.DB.prepare(
    `SELECT m.*, d.ref AS dive_ref FROM media m JOIN dives d ON d.id=m.dive_id
     WHERE m.species_id=? AND ${demoClause(show)} ORDER BY ${DIVE_ORDER_DESC} LIMIT 24`
  ).bind(row!.id).all<Row>();
  return { ...publicSpecies(row!), dives, media: media.map(publicMedia) };
}

// ---------------------------------------------------------------- sites

export async function resolveSite(env: Env, input: any, opts: { demo: boolean }): Promise<Row | null> {
  if (input == null || input === "") return null;
  const spec = typeof input === "string" ? { name: input } : input;
  const name = spec.name || spec.slug;
  if (!name) return null;
  const key = normalizeName(name);
  const { results } = await env.DB.prepare("SELECT * FROM sites").all<Row>();
  let found = results.find((s) => s.slug === (spec.slug || slugify(name)) || normalizeName(s.name) === key ||
    json(s.aliases, []).some((a: string) => normalizeName(a) === key));
  if (found) {
    const hasUpdates = ["lat", "lng", "country", "region", "description"].some((k) => spec[k] != null && found![k] == null);
    if (hasUpdates || (found.demo && !opts.demo)) {
      return upsertSite(env, { ...spec, slug: found.slug, name: found.name, demo: opts.demo && found.demo });
    }
    return found;
  }
  return upsertSite(env, { ...spec, name, demo: opts.demo });
}

export async function upsertSite(env: Env, input: any): Promise<Row> {
  if (!input.name && !input.slug) throw new HttpError(400, "site needs a name");
  const slug = input.slug || slugify(input.name);
  const existing = await env.DB.prepare("SELECT * FROM sites WHERE slug=?").bind(slug).first<Row>();
  const pick = (k: string) => (input[k] !== undefined ? input[k] : existing?.[k] ?? null);
  const lat = num(input.lat ?? input.latitude ?? existing?.lat);
  const lng = num(input.lng ?? input.lon ?? input.longitude ?? existing?.lng);
  const aliases = Array.from(new Set([...(existing ? json(existing.aliases, []) : []), ...(input.aliases || [])]));
  const extra = { ...(existing ? json(existing.extra, {}) : {}), ...(input.extra || {}) };
  const approx = input.coords_approx != null ? (input.coords_approx ? 1 : 0) : existing?.coords_approx ?? 0;
  const demo = input.demo != null ? (input.demo ? 1 : 0) : existing?.demo ?? 0;
  if (existing) {
    await env.DB.prepare(
      `UPDATE sites SET name=?, aliases=?, lat=?, lng=?, coords_approx=?, country=?, region=?, description=?, extra=?, demo=?, updated_at=datetime('now') WHERE id=?`
    ).bind(pick("name"), JSON.stringify(aliases), lat, lng, approx, pick("country"), pick("region"), pick("description"),
      JSON.stringify(extra), demo, existing.id).run();
  } else {
    await env.DB.prepare(
      "INSERT INTO sites (slug, name, aliases, lat, lng, coords_approx, country, region, description, extra, demo) VALUES (?,?,?,?,?,?,?,?,?,?,?)"
    ).bind(slug, input.name, JSON.stringify(aliases), lat, lng, approx, input.country ?? null, input.region ?? null,
      input.description ?? null, JSON.stringify(extra), demo).run();
  }
  return (await env.DB.prepare("SELECT * FROM sites WHERE slug=?").bind(slug).first<Row>())!;
}

export async function listSites(env: Env) {
  const show = await showDemo(env);
  const { results } = await env.DB.prepare(
    `SELECT s.*, COUNT(CASE WHEN d.activity='dive' THEN 1 END) AS dive_count, COUNT(CASE WHEN d.activity='snorkel' THEN 1 END) AS snorkel_count,
       MAX(CASE WHEN d.activity='dive' THEN d.max_depth_m END) AS deepest, MAX(d.date) AS last_dived, MIN(d.date) AS first_dived
     FROM sites s LEFT JOIN dives d ON d.site_id = s.id AND ${demoClause(show)}
     WHERE ${show ? "1=1" : "s.demo=0"}
     GROUP BY s.id ORDER BY last_dived DESC`
  ).all<Row>();
  return results.map(publicSite);
}

function publicSite(s: Row) {
  return {
    slug: s.slug, name: s.name, lat: s.lat, lng: s.lng, coords_approx: !!s.coords_approx, country: s.country,
    region: s.region, description: s.description, aliases: json(s.aliases, []), extra: json(s.extra, {}),
    dive_count: s.dive_count ?? undefined, snorkel_count: s.snorkel_count ?? undefined, deepest: s.deepest ?? undefined, last_dived: s.last_dived ?? undefined,
    first_dived: s.first_dived ?? undefined, demo: !!s.demo,
  };
}

export async function getSite(env: Env, slug: string) {
  const site = await env.DB.prepare("SELECT * FROM sites WHERE slug=?").bind(slug).first<Row>();
  if (!site) throw new HttpError(404, "no such site");
  const dives = await listDives(env, { site: slug });
  const show = await showDemo(env);
  const { results: species } = await env.DB.prepare(
    `SELECT sp.slug, sp.common, sp.scientific, sp.thumb_url AS thumb, sp.grp AS "group", COUNT(*) AS seen_count
     FROM sightings si JOIN dives d ON d.id=si.dive_id JOIN species sp ON sp.id=si.species_id
     WHERE d.site_id=? AND ${demoClause(show)} GROUP BY sp.id ORDER BY seen_count DESC, sp.common`
  ).bind(site.id).all<Row>();
  return { ...publicSite(site), dives, species };
}

// ---------------------------------------------------------------- dives

function normalizeDiveInput(raw: any) {
  const out: Row = {};
  const extra: Row = { ...(raw.extra || {}) };
  for (const [k0, v] of Object.entries(raw || {})) {
    const k = SYNONYMS[k0] || k0;
    if (["extra", "site", "species", "species_seen", "sightings", "profile", "number", "ref", "media", "demo", "activity"].includes(k0)) continue;
    if ((DIVE_COLUMNS as readonly string[]).includes(k)) {
      if (k === "o2_pct" && typeof v === "boolean") continue;
      out[k] = NUMERIC.has(k) ? num(v) : k === "buddy" || k === "guide" ? listText(v) : v == null ? null : String(v);
    } else if (k0 === "max_depth_ft" || k0 === "depth_ft") {
      out.max_depth_m = Math.round((num(v) ?? 0) * 0.3048 * 10) / 10;
    } else if (k0 === "water_temp_f" || k0 === "temp_f") {
      out.water_temp_c = Math.round((((num(v) ?? 32) - 32) * 5) / 9 * 10) / 10;
    } else {
      extra[k0] = v;
    }
  }
  if (typeof raw.gas === "string" && out.o2_pct == null) {
    const m = raw.gas.match(/(?:nitrox|ean|eanx)\s*(\d{2})/i);
    if (m) out.o2_pct = Number(m[1]);
  }
  if (out.date) out.date = String(out.date).slice(0, 10);
  return { cols: out, extra };
}

export async function saveDive(env: Env, input: any, opts: { ref?: string; demo?: boolean; update?: boolean } = {}) {
  const { cols, extra } = normalizeDiveInput(input);
  let existing: Row | null = null;
  const lookupRef = opts.ref ?? (input.ref != null ? String(input.ref) : input.number != null ? String(input.number) : undefined);
  if (lookupRef) existing = await env.DB.prepare("SELECT * FROM dives WHERE ref=?").bind(lookupRef).first<Row>();
  if (opts.update && !existing) throw new HttpError(404, `no dive ${lookupRef}`);
  const snorkel = /snorkel/i.test(String(input.activity ?? existing?.activity ?? ""));
  if (existing && snorkel !== (existing.activity === "snorkel")) throw new HttpError(400, "a dive cannot be turned into a snorkelling trip (or back); delete it and log it again");
  if (!existing && !cols.date) throw new HttpError(400, "a new dive needs at least a date (YYYY-MM-DD)");

  let siteId: number | null | undefined = undefined;
  if (input.site !== undefined) {
    const site = await resolveSite(env, input.site, { demo: !!opts.demo });
    siteId = site ? site.id : null;
  }
  const profile = input.profile !== undefined ? (input.profile == null ? null : JSON.stringify(input.profile)) : undefined;

  let id: number;
  if (existing) {
    const mergedExtra = { ...json(existing.extra, {}), ...extra };
    for (const [k, v] of Object.entries(mergedExtra)) if (v === null) delete mergedExtra[k];
    const sets: string[] = [];
    const vals: any[] = [];
    for (const [k, v] of Object.entries(cols)) { sets.push(`${k}=?`); vals.push(v); }
    if (siteId !== undefined) { sets.push("site_id=?"); vals.push(siteId); }
    if (profile !== undefined) { sets.push("profile=?"); vals.push(profile); }
    sets.push("extra=?"); vals.push(JSON.stringify(mergedExtra));
    // renumber
    if (opts.update && !snorkel && input.number != null && Number(input.number) !== existing.number && !existing.demo) {
      const n = Number(input.number);
      const clash = await env.DB.prepare("SELECT id FROM dives WHERE ref=?").bind(String(n)).first();
      if (clash) throw new HttpError(409, `dive number ${n} already exists`);
      sets.push("number=?", "ref=?"); vals.push(n, String(n));
    }
    sets.push("updated_at=datetime('now')");
    await env.DB.prepare(`UPDATE dives SET ${sets.join(", ")} WHERE id=?`).bind(...vals, existing.id).run();
    id = existing.id;
  } else {
    let number: number | null = null;
    let ref = opts.ref;
    if (snorkel) {
      // no log number: snorkelling must not use up or shift the dive numbers
      const r = await env.DB.prepare("SELECT MAX(CAST(substr(ref, 9) AS INTEGER)) m FROM dives WHERE activity='snorkel'").first<Row>();
      ref = `snorkel-${(r?.m ?? 0) + 1}`;
    } else if (!opts.demo) {
      if (input.number != null) number = Number(input.number);
      else {
        const r = await env.DB.prepare("SELECT MAX(number) m FROM dives WHERE demo=0").first<Row>();
        number = (r?.m ?? 0) + 1;
      }
      ref = String(number);
      const clash = await env.DB.prepare("SELECT id FROM dives WHERE ref=?").bind(ref).first();
      if (clash) throw new HttpError(409, `dive ${ref} already exists; use update_dive`);
    }
    const keys = Object.keys(cols);
    const res = await env.DB.prepare(
      `INSERT INTO dives (ref, number, demo, activity, site_id, profile, extra${keys.map((k) => ", " + k).join("")})
       VALUES (?,?,?,?,?,?,?${keys.map(() => ",?").join("")})`
    ).bind(ref!, number, opts.demo ? 1 : 0, snorkel ? "snorkel" : "dive", siteId ?? null, profile ?? null, JSON.stringify(extra), ...keys.map((k) => cols[k])).run();
    id = res.meta.last_row_id as number;
  }

  const unmatched = await syncSightings(env, id, input);
  const row = await env.DB.prepare("SELECT ref FROM dives WHERE id=?").bind(id).first<Row>();
  const dive = await getDive(env, row!.ref);
  return { dive, unmatched_species: unmatched };
}

/** Explicit species lists are merged with mentions found in the notes. */
async function syncSightings(env: Env, diveId: number, input: any): Promise<string[]> {
  const dive = await env.DB.prepare("SELECT notes FROM dives WHERE id=?").bind(diveId).first<Row>();
  const explicitInput = input.species_seen ?? input.species ?? input.sightings;
  const created: string[] = [];
  const explicit = new Map<number, { count?: any; note?: any }>();
  if (Array.isArray(explicitInput)) {
    for (const e of explicitInput) {
      const sp = await resolveSpecies(env, e, { create: true });
      if (!sp) continue;
      if (sp.needs_review) created.push(sp.common);
      explicit.set(sp.id, typeof e === "object" ? { count: e.count ?? null, note: e.note ?? null } : {});
    }
  }
  const all = await allSpecies(env);
  const matcher = buildMatcher(all);
  const bySlug = new Map(all.map((s) => [s.slug, s]));
  const fromNotes = new Set<number>();
  for (const m of findMentions(dive?.notes || "", matcher)) {
    const sp = bySlug.get(m.slug);
    if (sp) fromNotes.add(sp.id);
  }
  const stmts: D1PreparedStatement[] = [];
  // notes-derived rows are always recomputed; explicit rows are replaced only when a list was given
  stmts.push(env.DB.prepare("DELETE FROM sightings WHERE dive_id=? AND source='notes'").bind(diveId));
  if (Array.isArray(explicitInput)) stmts.push(env.DB.prepare("DELETE FROM sightings WHERE dive_id=? AND source='explicit'").bind(diveId));
  for (const [sid, e] of explicit) {
    stmts.push(env.DB.prepare("INSERT OR REPLACE INTO sightings (dive_id, species_id, source, count, note) VALUES (?,?, 'explicit', ?, ?)")
      .bind(diveId, sid, e.count != null ? String(e.count) : null, e.note ?? null));
  }
  for (const sid of fromNotes) {
    if (explicit.has(sid)) continue;
    stmts.push(env.DB.prepare("INSERT OR IGNORE INTO sightings (dive_id, species_id, source) VALUES (?,?, 'notes')").bind(diveId, sid));
  }
  await env.DB.batch(stmts);
  return created;
}

export async function getDive(env: Env, ref: string) {
  const d = await env.DB.prepare(
    `SELECT d.*, s.slug AS site_slug, s.name AS site_name, s.country, s.region, s.lat, s.lng, s.coords_approx
     FROM dives d LEFT JOIN sites s ON s.id=d.site_id WHERE d.ref=?`
  ).bind(String(ref)).first<Row>();
  if (!d) throw new HttpError(404, `no dive ${ref}`);
  const { results: sightings } = await env.DB.prepare(
    `SELECT sp.slug, sp.common, sp.scientific, sp.grp AS "group", sp.thumb_url AS thumb, si.source, si.count, si.note
     FROM sightings si JOIN species sp ON sp.id=si.species_id WHERE si.dive_id=? ORDER BY sp.common`
  ).bind(d.id).all<Row>();
  const { results: media } = await env.DB.prepare(
    `SELECT m.*, sp.slug AS species_slug, sp.common AS species_common FROM media m
     LEFT JOIN species sp ON sp.id=m.species_id WHERE m.dive_id=? ORDER BY m.sort, m.id`
  ).bind(d.id).all<Row>();
  const show = await showDemo(env);
  const nav = await env.DB.prepare(
    `SELECT
      (SELECT ref FROM dives d WHERE ${demoClause(show)} AND ${DIVE_KEY} < (?1, ?2, ?3, ?4) ORDER BY ${DIVE_ORDER_DESC} LIMIT 1) AS prev,
      (SELECT ref FROM dives d WHERE ${demoClause(show)} AND ${DIVE_KEY} > (?1, ?2, ?3, ?4) ORDER BY ${DIVE_ORDER_ASC} LIMIT 1) AS next`
  ).bind(d.date, d.number ?? -1, d.time_in ?? "", d.id).first<Row>();
  return publicDive(d, { sightings, media: media.map(publicMedia), prev: nav?.prev ?? null, next: nav?.next ?? null });
}

function publicDive(d: Row, more: Row = {}) {
  const out: Row = {
    ref: d.ref, number: d.number, demo: !!d.demo, activity: d.activity, date: d.date, time_in: d.time_in, title: d.title,
    site: d.site_slug ? { slug: d.site_slug, name: d.site_name, country: d.country, region: d.region, lat: d.lat, lng: d.lng, coords_approx: !!d.coords_approx } : null,
    profile: json(d.profile, null), extra: json(d.extra, {}), updated_at: d.updated_at,
  };
  for (const k of DIVE_COLUMNS) if (k !== "date" && k !== "time_in" && k !== "title") out[k] = d[k];
  return { ...out, ...more };
}

export function publicMedia(m: Row) {
  const url = m.r2_key ? `/media/${m.display_key || m.r2_key}` : m.url;
  return {
    id: m.id, kind: m.kind, role: m.role, url, thumb: m.thumb_key ? `/media/${m.thumb_key}` : url,
    caption: m.caption, width: m.width, height: m.height, taken_at: m.taken_at, content_type: m.content_type,
    species: m.species_slug ? { slug: m.species_slug, common: m.species_common } : undefined,
    dive_ref: m.dive_ref, sort: m.sort, size: m.size,
    download: m.r2_key ? `/media/${m.r2_key}?download=1` : null,
    ...{ source_url: null, source_start: null, source_end: null, ...sourceOf(json(m.extra, {})) },
  };
}

/** Where a clip was cut from: the full video's link, and the clip's start and end in it (seconds). */
function sourceOf(v: Row): Row {
  const out: Row = {};
  if (v.source_url !== undefined) {
    if (v.source_url && !/^https:\/\/[^\s]+$/i.test(String(v.source_url))) throw new HttpError(400, "source_url must be an https link");
    out.source_url = v.source_url || null;
  }
  for (const k of ["source_start", "source_end"]) if (v[k] !== undefined) out[k] = num(v[k]);
  return out;
}

export async function listDives(env: Env, f: { site?: string; species?: string; year?: string; q?: string; limit?: number } = {}) {
  const show = await showDemo(env);
  const where = [demoClause(show)];
  const binds: any[] = [];
  if (f.site) { where.push("s.slug=?"); binds.push(f.site); }
  if (f.year) { where.push("substr(d.date,1,4)=?"); binds.push(String(f.year)); }
  if (f.species) {
    where.push("d.id IN (SELECT si.dive_id FROM sightings si JOIN species sp ON sp.id=si.species_id WHERE sp.slug=?)");
    binds.push(f.species);
  }
  if (f.q) {
    where.push("(d.notes LIKE ? OR d.title LIKE ? OR s.name LIKE ? OR d.buddy LIKE ? OR s.country LIKE ?)");
    const q = `%${f.q}%`;
    binds.push(q, q, q, q, q);
  }
  const { results } = await env.DB.prepare(
    `SELECT d.*, s.slug AS site_slug, s.name AS site_name, s.country, s.region, s.lat, s.lng, s.coords_approx,
       (SELECT COUNT(*) FROM sightings si WHERE si.dive_id=d.id) AS species_count,
       (SELECT COUNT(*) FROM media m WHERE m.dive_id=d.id) AS media_count,
       (SELECT COALESCE(m.thumb_key, m.r2_key) FROM media m WHERE m.dive_id=d.id AND m.kind='image' AND m.role='photo' ORDER BY m.sort, m.id LIMIT 1) AS cover_key,
       (SELECT m.url FROM media m WHERE m.dive_id=d.id AND m.kind='image' AND m.role='photo' AND m.r2_key IS NULL ORDER BY m.sort, m.id LIMIT 1) AS cover_url
     FROM dives d LEFT JOIN sites s ON s.id=d.site_id WHERE ${where.join(" AND ")}
     ORDER BY ${DIVE_ORDER_DESC} LIMIT ?`
  ).bind(...binds, f.limit ?? 1000).all<Row>();
  return results.map((d) => {
    const p = publicDive(d, {
      species_count: d.species_count, media_count: d.media_count,
      cover: d.cover_key ? `/media/${d.cover_key}` : d.cover_url ?? null,
    });
    delete p.extra;
    return p;
  });
}

export async function deleteDive(env: Env, ref: string) {
  const d = await env.DB.prepare("SELECT id FROM dives WHERE ref=?").bind(ref).first<Row>();
  if (!d) throw new HttpError(404, `no dive ${ref}`);
  const { results } = await env.DB.prepare("SELECT r2_key, thumb_key, display_key FROM media WHERE dive_id=?").bind(d.id).all<Row>();
  const keys = results.flatMap((m) => [m.r2_key, m.thumb_key, m.display_key]).filter(Boolean);
  if (keys.length) await env.MEDIA.delete(keys);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM shares WHERE dive_id=?").bind(d.id),
    env.DB.prepare("DELETE FROM media WHERE dive_id=?").bind(d.id),
    env.DB.prepare("DELETE FROM sightings WHERE dive_id=?").bind(d.id),
    env.DB.prepare("DELETE FROM dives WHERE id=?").bind(d.id),
  ]);
  return { deleted: ref };
}

export async function clearSamples(env: Env) {
  const { results } = await env.DB.prepare("SELECT ref FROM dives WHERE demo=1").all<Row>();
  for (const r of results) await deleteDive(env, r.ref);
  await env.DB.prepare("DELETE FROM sites WHERE demo=1 AND id NOT IN (SELECT site_id FROM dives WHERE site_id IS NOT NULL)").run();
  return { removed_sample_dives: results.length };
}

// ---------------------------------------------------------------- stats

export async function getStats(env: Env) {
  const show = await showDemo(env);
  const s = await env.DB.prepare(
    `SELECT COUNT(*) AS dives, COALESCE(SUM(duration_min),0) AS minutes, MAX(max_depth_m) AS deepest,
       MIN(water_temp_c) AS coldest, MAX(water_temp_c) AS warmest, MAX(duration_min) AS longest,
       MIN(date) AS first_date, MAX(date) AS last_date
     FROM dives d WHERE d.activity='dive' AND ${demoClause(show)}`
  ).first<Row>();
  const c = await env.DB.prepare(
    `SELECT COUNT(DISTINCT d.site_id) AS sites, COUNT(DISTINCT s.country) AS countries
     FROM dives d LEFT JOIN sites s ON s.id=d.site_id WHERE d.activity='dive' AND ${demoClause(show)}`
  ).first<Row>();
  const sp = await env.DB.prepare(
    `SELECT COUNT(DISTINCT si.species_id) AS species FROM sightings si JOIN dives d ON d.id=si.dive_id WHERE ${demoClause(show)}`
  ).first<Row>();
  const deepest = await env.DB.prepare(`SELECT ref FROM dives d WHERE d.activity='dive' AND ${demoClause(show)} ORDER BY max_depth_m DESC LIMIT 1`).first<Row>();
  const longest = await env.DB.prepare(`SELECT ref FROM dives d WHERE d.activity='dive' AND ${demoClause(show)} ORDER BY duration_min DESC LIMIT 1`).first<Row>();
  const snorkels = await env.DB.prepare(`SELECT COUNT(*) AS snorkels FROM dives d WHERE d.activity='snorkel' AND ${demoClause(show)}`).first<Row>();
  return { ...s, ...c, ...sp, ...snorkels, deepest_ref: deepest?.ref ?? null, longest_ref: longest?.ref ?? null, showing_samples: show && (s?.dives ?? 0) > 0 };
}

export async function overview(env: Env) {
  const [stats, sites, dives, species] = await Promise.all([getStats(env), listSites(env), listDives(env, { limit: 24 }), listSpecies(env)]);
  return { stats, sites, dives, species: species.filter((s) => (s.seen_count ?? 0) > 0) };
}

// ---------------------------------------------------------------- media

/** R2 holds photos and short clips only; full-length videos stay where they are and are linked with source_url. */
export const MAX_VIDEO_BYTES = 25_000_000;

async function rejectLargeVideo(env: Env, key: string, contentType: string, size = 0) {
  if (!contentType.startsWith("video/") || size <= MAX_VIDEO_BYTES) return;
  await env.MEDIA.delete(key);
  throw new HttpError(413, "video larger than 25 MB; upload a short clip and link the full video with source_url");
}

export async function storeMedia(env: Env, diveRef: string, body: ReadableStream | ArrayBuffer, meta: Row) {
  const dive = await env.DB.prepare("SELECT id, ref FROM dives WHERE ref=?").bind(String(diveRef)).first<Row>();
  if (!dive) throw new HttpError(404, `no dive ${diveRef}`);
  const filename = slugify(String(meta.filename || "file").replace(/\.[^.]+$/, "")) + (String(meta.filename || "").match(/\.[a-z0-9]+$/i)?.[0]?.toLowerCase() || "");
  const key = `dives/${dive.ref}/${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 6)}-${filename}`;
  const contentType = meta.content_type || "application/octet-stream";
  const source = sourceOf(meta);
  const obj = await env.MEDIA.put(key, body, { httpMetadata: { contentType, cacheControl: "public, max-age=31536000, immutable" } });
  await rejectLargeVideo(env, key, meta.kind === "video" || /\.(mp4|mov|m4v|avi|mkv|mts|insv|webm)$/i.test(filename) ? "video/" : contentType, obj?.size);
  const kind = meta.kind || (contentType.startsWith("video/") ? "video" : contentType.startsWith("image/") ? "image" : "file");
  let speciesId: number | null = null;
  if (meta.species) speciesId = (await resolveSpecies(env, meta.species, { create: true }))?.id ?? null;
  const sortRow = await env.DB.prepare("SELECT COALESCE(MAX(sort),0)+1 AS s FROM media WHERE dive_id=?").bind(dive.id).first<Row>();
  const res = await env.DB.prepare(
    `INSERT INTO media (dive_id, species_id, kind, role, r2_key, content_type, size, width, height, caption, taken_at, sort, filename, extra)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  ).bind(dive.id, speciesId, kind, meta.role || "photo", key, contentType, obj?.size ?? null, num(meta.width), num(meta.height),
    meta.caption ?? null, meta.taken_at ?? null, sortRow?.s ?? 1, meta.filename ? String(meta.filename) : null, JSON.stringify(source)).run();
  if (speciesId) await env.DB.prepare("INSERT OR IGNORE INTO sightings (dive_id, species_id, source) VALUES (?,?, 'explicit')").bind(dive.id, speciesId).run();
  return getMedia(env, res.meta.last_row_id as number);
}

export async function getMedia(env: Env, id: number) {
  const m = await env.DB.prepare(
    `SELECT m.*, d.ref AS dive_ref, sp.slug AS species_slug, sp.common AS species_common FROM media m
     LEFT JOIN dives d ON d.id=m.dive_id LEFT JOIN species sp ON sp.id=m.species_id WHERE m.id=?`
  ).bind(id).first<Row>();
  if (!m) throw new HttpError(404, "no such media");
  return publicMedia(m);
}

/** A lighter copy beside the untouched original: "thumb" for tiles, "display" for the page and lightbox. */
export async function setVariant(env: Env, id: number, which: "thumb" | "display", body: ReadableStream | ArrayBuffer, contentType: string) {
  const m = await env.DB.prepare("SELECT * FROM media WHERE id=?").bind(id).first<Row>();
  if (!m) throw new HttpError(404, "no such media");
  const col = which === "thumb" ? "thumb_key" : "display_key";
  const ext = ({ "image/webp": "webp", "image/png": "png", "video/mp4": "mp4" } as Record<string, string>)[contentType] || "jpg";
  const key = `${(m.r2_key || `external/${id}`).replace(/(\.[a-z0-9]+)?$/i, "")}-${which}.${ext}`;
  const obj = await env.MEDIA.put(key, body, { httpMetadata: { contentType: contentType || "image/jpeg" } });
  await rejectLargeVideo(env, key, contentType, obj?.size);
  if (m[col] && m[col] !== key) await env.MEDIA.delete(m[col]);
  await env.DB.prepare(`UPDATE media SET ${col}=? WHERE id=?`).bind(key, id).run();
  return getMedia(env, id);
}

export async function attachMediaUrl(env: Env, diveRef: string, url: string, meta: Row) {
  const res = await fetch(url, { headers: { "User-Agent": "dive-diary/1.0" } });
  if (!res.ok) throw new HttpError(502, `could not fetch ${url}: ${res.status}`);
  const len = Number(res.headers.get("content-length") || 0);
  if (len > 95_000_000) throw new HttpError(413, "file larger than 95 MB; upload it from the machine instead");
  const buf = await res.arrayBuffer();
  const name = meta.filename || new URL(url).pathname.split("/").pop() || "file";
  return storeMedia(env, diveRef, buf, { ...meta, filename: name, content_type: meta.content_type || res.headers.get("content-type") || undefined });
}

export async function updateMedia(env: Env, id: number, patch: Row) {
  const m = await env.DB.prepare("SELECT * FROM media WHERE id=?").bind(id).first<Row>();
  if (!m) throw new HttpError(404, "no such media");
  let speciesId = m.species_id;
  if (patch.species !== undefined) speciesId = patch.species ? (await resolveSpecies(env, patch.species, { create: true }))?.id ?? null : null;
  let diveId = m.dive_id;
  if (patch.dive_ref) {
    const d = await env.DB.prepare("SELECT id FROM dives WHERE ref=?").bind(String(patch.dive_ref)).first<Row>();
    if (!d) throw new HttpError(404, `no dive ${patch.dive_ref}`);
    diveId = d.id;
  }
  await env.DB.prepare("UPDATE media SET caption=?, role=?, sort=?, taken_at=?, species_id=?, dive_id=?, extra=? WHERE id=?").bind(
    patch.caption !== undefined ? patch.caption : m.caption, patch.role ?? m.role,
    patch.cover ? -1 : patch.sort ?? m.sort, patch.taken_at ?? m.taken_at, speciesId, diveId,
    JSON.stringify({ ...json(m.extra, {}), ...sourceOf(patch) }), id
  ).run();
  if (speciesId && diveId) await env.DB.prepare("INSERT OR IGNORE INTO sightings (dive_id, species_id, source) VALUES (?,?, 'explicit')").bind(diveId, speciesId).run();
  return getMedia(env, id);
}

export async function deleteMedia(env: Env, id: number) {
  const m = await env.DB.prepare("SELECT * FROM media WHERE id=?").bind(id).first<Row>();
  if (!m) throw new HttpError(404, "no such media");
  const keys = [m.r2_key, m.thumb_key, m.display_key].filter(Boolean);
  if (keys.length) await env.MEDIA.delete(keys);
  await env.DB.prepare("DELETE FROM media WHERE id=?").bind(id).run();
  return { deleted: id };
}

export async function enrichAll(env: Env, onlySeen = true) {
  const { results } = await env.DB.prepare(
    `SELECT * FROM species WHERE wiki_checked_at IS NULL ${onlySeen ? "AND id IN (SELECT species_id FROM sightings)" : ""} LIMIT 20`
  ).all<Row>();
  let enriched = 0;
  for (const r of results) {
    if (!(await enrichSpecies(env, r))) break; // Wikipedia is rate-limiting or down; the rest stay queued
    enriched++;
    await new Promise((done) => setTimeout(done, 350));
  }
  return { enriched, queued: results.length - enriched };
}

// ---------------------------------------------------------------- share links

/** The dive's link token, or null when it is not shared. */
export async function getShare(env: Env, ref: string): Promise<string | null> {
  const r = await env.DB.prepare("SELECT s.token FROM shares s JOIN dives d ON d.id=s.dive_id WHERE d.ref=?").bind(ref).first<Row>();
  return r?.token ?? null;
}

export async function createShare(env: Env, ref: string, by: string | null): Promise<string> {
  const d = await env.DB.prepare("SELECT id FROM dives WHERE ref=?").bind(ref).first<Row>();
  if (!d) throw new HttpError(404, `no dive ${ref}`);
  const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18)))).replace(/\+/g, "-").replace(/\//g, "_");
  await env.DB.prepare("INSERT OR IGNORE INTO shares (token, dive_id, created_by) VALUES (?,?,?)").bind(token, d.id, by).run();
  return (await getShare(env, ref))!; // an existing link is kept
}

export async function revokeShare(env: Env, ref: string) {
  await env.DB.prepare("DELETE FROM shares WHERE dive_id=(SELECT id FROM dives WHERE ref=?)").bind(ref).run();
  return { shared: false };
}

/** What a share link shows: this one dive, its media, and nothing that leads to the rest of the diary. */
export async function sharedDive(env: Env, token: string) {
  const row = await env.DB.prepare("SELECT d.id, d.ref FROM shares s JOIN dives d ON d.id=s.dive_id WHERE s.token=?").bind(token).first<Row>();
  if (!row) throw new HttpError(404, "this link is not active");
  const { prev, next, updated_at, ...dive } = (await getDive(env, row.ref)) as Row;
  const tag = (u: string | null) => (u?.startsWith("/media/") ? `${u}${u.includes("?") ? "&" : "?"}s=${encodeURIComponent(token)}` : u);
  // The full video sits outside the diary with its own sharing settings, so a share link does not reveal it.
  dive.media = dive.media.map((m: Row) => ({ ...m, source_url: null, url: tag(m.url), thumb: tag(m.thumb), download: tag(m.download) }));
  const { results } = await env.DB.prepare(
    "SELECT sp.* FROM sightings si JOIN species sp ON sp.id=si.species_id WHERE si.dive_id=? ORDER BY sp.common"
  ).bind(row.id).all<Row>();
  return { dive, species: results.map(publicSpecies) };
}

/** True when the file belongs to the dive this link opens. */
export async function shareCovers(env: Env, token: string, key: string) {
  return !!(await env.DB.prepare(
    "SELECT 1 FROM shares s JOIN media m ON m.dive_id=s.dive_id WHERE s.token=?1 AND (m.r2_key=?2 OR m.thumb_key=?2 OR m.display_key=?2)"
  ).bind(token, key).first());
}

export async function mediaFilename(env: Env, key: string): Promise<string> {
  const m = await env.DB.prepare("SELECT filename FROM media WHERE r2_key=?").bind(key).first<Row>();
  return m?.filename || key.split("/").pop()!.replace(/^[a-z0-9]+-[a-f0-9]{6}-/, "");
}
