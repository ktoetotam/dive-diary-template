// Minimal stateless MCP server (Streamable HTTP transport, JSON responses).
// Spec: https://modelcontextprotocol.io/specification — methods: initialize, ping, tools/list, tools/call.
import * as svc from "./service";
import type { Env } from "./service";
import { makeUploadToken } from "./auth";

const SUPPORTED = ["2025-06-18", "2025-03-26", "2024-11-05"];

const INSTRUCTIONS = `Dive Diary: the owner's personal online dive logbook. You are its editor.
After a dive the owner dictates what happened and may share photos (dive-computer screen, buddy/guide card, boat, fish, scenery) and videos.
1. Read everything: pull numbers from dive-computer photos (max depth, duration, temperature, time in, start/end pressure, profile points if visible); names from cards; the boat/operator from boat photos.
2. Call diary_overview once if you need context (last dive number, existing sites and buddies).
3. Call log_dive with whatever you know. Only 'date' is required. Unknown or unusual facts go in 'extra' (free-form object), never dropped.
   Name the site with coordinates if you know them (mark coords_approx true when estimated). Write 'notes' in the owner's voice, first person, past tense, preserving their wording; every species named in notes is auto-linked.
   Also pass species_seen with every animal mentioned, using common names; include scientific names for anything unusual.
4. Upload photos/videos: call create_upload_url per file and PUT the file there with curl, or attach_media_url for files already online. Tag fish photos with 'species'. Use role 'dive-computer', 'card', 'boat' for documents (they are kept but not shown as the cover) and 'logbook' for handwritten logbook pages (shown as the original entry).
   Never upload full-length videos: cut short clips of the animals and people, and link the full video with source_url, source_start and source_end.
5. Read the result back to the owner briefly and fix anything they correct with update_dive.
Sample dives (ref 'sample-N') are illustrations; call clear_samples once the first real dive is logged if the owner agrees.`;

const loose = (props: Record<string, any>, required: string[] = []) => ({ type: "object", properties: props, required, additionalProperties: true });

const DIVE_FIELDS = {
  date: { type: "string", description: "YYYY-MM-DD" },
  activity: { type: "string", enum: ["dive", "snorkel"], description: "Default dive. 'snorkel' gets no log number and never counts as a dive; its species, site and photos are kept." },
  time_in: { type: "string", description: "HH:MM local" },
  number: { type: "integer", description: "Log number. Omit to use next number." },
  title: { type: "string", description: "Short evocative title" },
  site: {
    description: "Site name, or {name, lat, lng, coords_approx, country, region, description}",
    anyOf: [{ type: "string" }, loose({ name: { type: "string" }, lat: { type: "number" }, lng: { type: "number" }, coords_approx: { type: "boolean" }, country: { type: "string" }, region: { type: "string" }, description: { type: "string" } })],
  },
  duration_min: { type: "number" }, max_depth_m: { type: "number" }, avg_depth_m: { type: "number" },
  water_temp_c: { type: "number" }, air_temp_c: { type: "number" }, visibility_m: { type: "number" },
  current: { type: "string" }, conditions: { type: "string" }, entry: { type: "string", description: "Shore, Boat, Liveaboard…" },
  gas: { type: "string", description: "Air, Nitrox 32, Trimix 21/35…" }, o2_pct: { type: "number" },
  start_bar: { type: "number" }, end_bar: { type: "number" }, tank: { type: "string" }, weight_kg: { type: "number" },
  suit: { type: "string" }, buddy: { type: "string" }, guide: { type: "string" }, operator: { type: "string" }, boat: { type: "string" },
  computer: { type: "string" }, rating: { type: "integer", minimum: 1, maximum: 5 },
  notes: { type: "string", description: "The story of the dive in the owner's voice. Species named here are auto-linked." },
  species_seen: { type: "array", items: { anyOf: [{ type: "string" }, loose({ name: { type: "string" }, scientific: { type: "string" }, count: { type: "string" }, note: { type: "string" } })] } },
  profile: { type: "array", description: "Depth profile as [[minute, depth_m], …]", items: { type: "array", items: { type: "number" } } },
  extra: { type: "object", description: "Anything else worth keeping: deco stops, safety-stop, surface interval, dive type, certification, incidents…", additionalProperties: true },
};

const TOOLS = [
  { name: "diary_overview", description: "Totals, last dives, sites, buddies used before. Call first for context.", inputSchema: loose({}) },
  { name: "log_dive", description: "Create a new dive (or overwrite one if 'number' exists, set replace:true). Loose: unknown keys are kept in extra.", inputSchema: loose(DIVE_FIELDS, ["date"]) },
  { name: "update_dive", description: "Patch an existing dive by ref (log number as string, or 'sample-N'). Only given fields change. Passing species_seen replaces the explicit list.", inputSchema: loose({ ref: { type: "string" }, ...DIVE_FIELDS }, ["ref"]) },
  { name: "get_dive", description: "Full dive with sightings and media.", inputSchema: loose({ ref: { type: "string" } }, ["ref"]) },
  { name: "list_dives", description: "Compact dive list; filter by site slug, species slug, year or text query.", inputSchema: loose({ site: { type: "string" }, species: { type: "string" }, year: { type: "string" }, q: { type: "string" }, limit: { type: "integer" } }) },
  { name: "delete_dive", description: "Delete a dive and its media. Confirm with the owner first.", inputSchema: loose({ ref: { type: "string" } }, ["ref"]) },
  { name: "upsert_site", description: "Create or edit a dive site (name, lat, lng, coords_approx, country, region, description, aliases[]).", inputSchema: loose({ name: { type: "string" }, slug: { type: "string" }, lat: { type: "number" }, lng: { type: "number" } }, ["name"]) },
  { name: "list_sites", description: "All sites with dive counts.", inputSchema: loose({}) },
  { name: "upsert_species", description: "Add or fix a species (common, scientific, aliases[], family, group, description). Use to correct identifications or add local names.", inputSchema: loose({ common: { type: "string" }, scientific: { type: "string" }, aliases: { type: "array", items: { type: "string" } }, slug: { type: "string" } }, ["common"]) },
  { name: "search_species", description: "Find species in the catalog by any name.", inputSchema: loose({ q: { type: "string" } }, ["q"]) },
  { name: "create_upload_url", description: "Get a one-hour URL to upload one photo/video for a dive with: curl -T <file> -H 'Content-Type: <mime>' '<url>'. Optional caption, role (photo|dive-computer|card|boat|scenery), species. Videos must be short clips (max 25 MB): put the full video's https link in source_url and the clip's position in it, in seconds, in source_start and source_end.", inputSchema: loose({ dive_ref: { type: "string" }, filename: { type: "string" }, caption: { type: "string" }, role: { type: "string" }, species: { type: "string" }, source_url: { type: "string" }, source_start: { type: "number" }, source_end: { type: "number" } }, ["dive_ref", "filename"]) },
  { name: "attach_media_url", description: "Copy a photo/video from a public URL into the dive.", inputSchema: loose({ dive_ref: { type: "string" }, url: { type: "string" }, caption: { type: "string" }, role: { type: "string" }, species: { type: "string" } }, ["dive_ref", "url"]) },
  { name: "update_media", description: "Edit a media item: caption, role, species, cover:true, sort, dive_ref (move), source_url/source_start/source_end (full video link and the clip's seconds in it).", inputSchema: loose({ id: { type: "integer" } }, ["id"]) },
  { name: "delete_media", description: "Delete one media item.", inputSchema: loose({ id: { type: "integer" } }, ["id"]) },
  { name: "share_dive", description: "Make a public link to one dive and return it. Anyone with the link sees that dive and can download its photos; the rest of the diary stays private. Only when the owner asks.", inputSchema: loose({ ref: { type: "string" } }, ["ref"]) },
  { name: "unshare_dive", description: "Switch off a dive's public link.", inputSchema: loose({ ref: { type: "string" } }, ["ref"]) },
  { name: "clear_samples", description: "Remove the illustrative sample dives.", inputSchema: loose({}) },
];

async function callTool(env: Env, req: Request, name: string, a: any) {
  switch (name) {
    case "diary_overview": {
      const [stats, dives, sites] = await Promise.all([svc.getStats(env), svc.listDives(env, { limit: 5 }), svc.listSites(env)]);
      const buddies = Array.from(new Set((await svc.listDives(env, { limit: 200 })).flatMap((d: any) => String(d.buddy || "").split(/,\s*/)).filter(Boolean)));
      return { stats, last_dives: dives.map((d: any) => ({ ref: d.ref, date: d.date, site: d.site?.name, title: d.title })), sites: sites.map((s: any) => ({ slug: s.slug, name: s.name, country: s.country, dives: s.dive_count })), buddies };
    }
    case "log_dive": {
      const { replace, ...rest } = a;
      if (replace && rest.number != null) return svc.saveDive(env, rest, { ref: String(rest.number) });
      return svc.saveDive(env, rest);
    }
    case "update_dive": {
      const { ref, ...rest } = a;
      return svc.saveDive(env, rest, { ref: String(ref), update: true });
    }
    case "get_dive": return svc.getDive(env, String(a.ref));
    case "list_dives": return svc.listDives(env, a);
    case "delete_dive": return svc.deleteDive(env, String(a.ref));
    case "upsert_site": return svc.upsertSite(env, a);
    case "list_sites": return svc.listSites(env);
    case "upsert_species": return svc.upsertSpecies(env, a);
    case "search_species": {
      const q = String(a.q || "").toLowerCase();
      const all = await svc.allSpecies(env);
      return all.filter((s) => [s.common, s.scientific, ...s.aliases].some((n: string) => n && n.toLowerCase().includes(q)))
        .slice(0, 20).map((s) => ({ slug: s.slug, common: s.common, scientific: s.scientific, aliases: s.aliases }));
    }
    case "create_upload_url": {
      await svc.getDive(env, String(a.dive_ref));
      const token = await makeUploadToken(env, { dive_ref: String(a.dive_ref), filename: a.filename, caption: a.caption, role: a.role, species: a.species,
        source_url: a.source_url, source_start: a.source_start, source_end: a.source_end });
      const url = `${new URL(req.url).origin}/upload/${token}`;
      return { url, expires_in_sec: 3600, how: `curl -sS -T "<path/to/${a.filename || "file"}>" -H "Content-Type: <mime type>" "${url}"`, limit: "95 MB per photo or document, 25 MB per video" };
    }
    case "attach_media_url": return svc.attachMediaUrl(env, String(a.dive_ref), a.url, a);
    case "update_media": return svc.updateMedia(env, Number(a.id), a);
    case "delete_media": return svc.deleteMedia(env, Number(a.id));
    case "share_dive": return { share_url: `${new URL(req.url).origin}/s/${await svc.createShare(env, String(a.ref), null)}` };
    case "unshare_dive": return svc.revokeShare(env, String(a.ref));
    case "clear_samples": return svc.clearSamples(env);
  }
  throw new svc.HttpError(400, `unknown tool ${name}`);
}

async function handleOne(env: Env, req: Request, msg: any): Promise<any | null> {
  const { id, method, params } = msg || {};
  const reply = (result: any) => ({ jsonrpc: "2.0", id, result });
  const fail = (code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
  if (id === undefined) return null; // notification
  try {
    switch (method) {
      case "initialize": {
        const v = params?.protocolVersion;
        return reply({
          protocolVersion: SUPPORTED.includes(v) ? v : SUPPORTED[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "dive-diary", title: "Dive Diary", version: "1.0.0" },
          instructions: INSTRUCTIONS,
        });
      }
      case "ping": return reply({});
      case "tools/list": return reply({ tools: TOOLS });
      case "tools/call": {
        try {
          const out = await callTool(env, req, params?.name, params?.arguments || {});
          return reply({ content: [{ type: "text", text: JSON.stringify(out, null, 1) }], structuredContent: Array.isArray(out) ? { items: out } : out });
        } catch (e: any) {
          return reply({ content: [{ type: "text", text: `Error: ${e.message}` }], isError: true });
        }
      }
      case "resources/list": return reply({ resources: [] });
      case "prompts/list": return reply({ prompts: [] });
      default: return fail(-32601, `method not found: ${method}`);
    }
  } catch (e: any) {
    return fail(-32603, e.message);
  }
}

export async function handleMcp(req: Request, env: Env): Promise<Response> {
  if (req.method === "GET") return new Response("SSE stream not offered; POST JSON-RPC to this endpoint.", { status: 405, headers: { Allow: "POST" } });
  if (req.method === "DELETE") return new Response(null, { status: 204 });
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
  let body: any;
  try { body = await req.json(); } catch { return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }, { status: 400 }); }
  const msgs = Array.isArray(body) ? body : [body];
  const out = (await Promise.all(msgs.map((m) => handleOne(env, req, m)))).filter(Boolean);
  if (!out.length) return new Response(null, { status: 202 });
  return Response.json(Array.isArray(body) ? out : out[0]);
}
