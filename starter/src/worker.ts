import * as svc from "./service";
import { HttpError, type Env } from "./service";
import { atLeast, clearSessionCookie, identify, makeSessionCookie, makeSigninToken, readUploadToken, redeemSigninToken, roleForEmail, verifyGoogleToken } from "./auth";
import { handleMcp } from "./mcp";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Api-Key, Mcp-Session-Id, Mcp-Protocol-Version, X-Filename",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
};

const ok = (data: any, status = 200) => Response.json(data, { status, headers: { ...CORS, "Cache-Control": "no-store" } });
const err = (status: number, message: string) => ok({ error: message }, status);

function metaFromQuery(url: URL, req: Request) {
  const q = Object.fromEntries(url.searchParams);
  return {
    filename: q.filename || req.headers.get("X-Filename") || "file",
    caption: q.caption, role: q.role, species: q.species, kind: q.kind,
    width: q.width, height: q.height, taken_at: q.taken_at,
    source_url: q.source_url, source_start: q.source_start, source_end: q.source_end,
    content_type: req.headers.get("Content-Type")?.split(";")[0] || undefined,
  };
}

async function readBody(req: Request) {
  const len = Number(req.headers.get("Content-Length") || 0);
  if (len > 99_000_000) throw new HttpError(413, "file too large for one request (max ~95 MB); compress the video first");
  // R2 needs a known length; buffer small files, stream the rest when length is declared
  if (len && req.body) return req.body;
  return req.arrayBuffer();
}

async function api(req: Request, env: Env, ctx: ExecutionContext, url: URL): Promise<Response> {
  const parts = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  const m = req.method;
  const who = await identify(req, env);
  const { role } = who;
  const write = m !== "GET" && m !== "HEAD";
  const body = async (): Promise<Record<string, any>> => (m === "GET" ? {} : ((await req.json().catch(() => ({}))) as Record<string, any>));
  const q = Object.fromEntries(url.searchParams);
  const [a, b, c] = parts;
  const sameOrigin = req.headers.get("Origin") === url.origin;

  // ---- open to everyone
  if (a === "whoami" && m === "GET") return ok({ role, email: who.email, google_client_id: env.GOOGLE_CLIENT_ID || null });
  if (a === "schema" && m === "GET") return ok(schemaDoc(url.origin));
  if (a === "shared" && b && !c && m === "GET") return ok(await svc.sharedDive(env, b));
  if (a === "auth" && m === "POST") {
    if (!sameOrigin) return err(403, "sign in from the diary itself");
    if (b === "google") {
      if (!env.GOOGLE_CLIENT_ID) return err(503, "Google sign-in is not set up yet");
      const email = await verifyGoogleToken(String((await body()).credential || ""), env.GOOGLE_CLIENT_ID);
      if (!email) return err(401, "Google could not confirm this sign-in. Please try again.");
      const granted = roleForEmail(email, env);
      if (granted === "anonymous") return err(403, `${email} does not have access to this diary.`);
      const res = ok({ role: granted, email });
      res.headers.append("Set-Cookie", await makeSessionCookie(env, email));
      return res;
    }
    if (b === "link") {
      const email = await redeemSigninToken(env, String((await body()).token || ""));
      if (!email) return err(403, "This sign-in link has expired or was already used. Ask for a new one.");
      const res = ok({ role: "owner", email });
      res.headers.append("Set-Cookie", await makeSessionCookie(env, email));
      return res;
    }
    if (b === "logout") {
      const res = ok({ role: "anonymous" });
      res.headers.append("Set-Cookie", clearSessionCookie());
      return res;
    }
  }

  // ---- everything else: viewers read, the owner writes
  if (!atLeast(role, write ? "owner" : "viewer")) {
    if (who.via === "session") return err(403, "only the owner can change the diary");
    return new Response(JSON.stringify({ error: "sign in, or send Authorization: Bearer <DIARY_API_KEY>" }), {
      status: 401, headers: { ...CORS, "Content-Type": "application/json", "WWW-Authenticate": "Bearer" },
    });
  }
  // a cookie travels on its own, so a write that relies on it must come from our own pages
  if (write && who.via === "session" && !sameOrigin) return err(403, "cross-site request refused");

  if (a === "overview" && m === "GET") {
    ctx.waitUntil(svc.enrichAll(env)); // picks up species still waiting for their Wikipedia image
    return ok(await svc.overview(env));
  }
  if (a === "stats" && m === "GET") return ok(await svc.getStats(env));

  if (a === "dives") {
    if (!b && m === "GET") return ok(await svc.listDives(env, { ...q, limit: q.limit ? Number(q.limit) : undefined }));
    if (!b && m === "POST") {
      const r = await svc.saveDive(env, await body());
      ctx.waitUntil(svc.enrichAll(env));
      return ok(r, 201);
    }
    if (b && !c && m === "GET") {
      const dive = await svc.getDive(env, b);
      if (!atLeast(role, "owner")) return ok(dive);
      const token = await svc.getShare(env, b);
      return ok({ ...dive, share_url: token ? `${url.origin}/s/${token}` : null });
    }
    if (b && c === "share" && m === "POST") return ok({ shared: true, share_url: `${url.origin}/s/${await svc.createShare(env, b, who.email)}` });
    if (b && c === "share" && m === "DELETE") return ok(await svc.revokeShare(env, b));
    if (b && !c && (m === "PATCH" || m === "PUT")) {
      const r = await svc.saveDive(env, await body(), { ref: b, update: true });
      ctx.waitUntil(svc.enrichAll(env));
      return ok(r);
    }
    if (b && !c && m === "DELETE") return ok(await svc.deleteDive(env, b));
    if (b && c === "media" && (m === "PUT" || m === "POST")) return ok(await svc.storeMedia(env, b, await readBody(req), metaFromQuery(url, req)), 201);
  }
  if (a === "sites") {
    if (!b && m === "GET") return ok(await svc.listSites(env));
    if (!b && (m === "POST" || m === "PUT")) return ok(await svc.upsertSite(env, await body()));
    if (b && m === "GET") return ok(await svc.getSite(env, b));
    if (b && (m === "PATCH" || m === "PUT")) return ok(await svc.upsertSite(env, { ...(await body()), slug: b }));
  }
  if (a === "species") {
    if (!b && m === "GET") return ok(await svc.listSpecies(env));
    if (!b && (m === "POST" || m === "PUT")) return ok(await svc.upsertSpecies(env, await body()));
    if (b && m === "GET") return ok(await svc.getSpecies(env, b, ctx));
    if (b && (m === "PATCH" || m === "PUT")) return ok(await svc.upsertSpecies(env, { ...(await body()), slug: b }));
  }
  if (a === "media" && b) {
    const id = Number(b);
    if ((c === "thumb" || c === "display") && (m === "PUT" || m === "POST")) return ok(await svc.setVariant(env, id, c, await readBody(req), req.headers.get("Content-Type") || "image/jpeg"));
    if (!c && m === "GET") return ok(await svc.getMedia(env, id));
    if (!c && m === "PATCH") return ok(await svc.updateMedia(env, id, await body()));
    if (!c && m === "DELETE") return ok(await svc.deleteMedia(env, id));
  }
  if (a === "admin") {
    if (b === "signin-link" && m === "POST") {
      if (who.via !== "key") return err(403, "needs the owner key");
      if (env.GOOGLE_CLIENT_ID) return err(409, "Google sign-in is on; use that");
      const email = String((await body()).email || "");
      if (roleForEmail(email, env) !== "owner") return err(400, "not an owner address");
      return ok({ url: `${url.origin}/signin/${await makeSigninToken(env, email)}`, note: "works once, for 24 hours" });
    }
    if (b === "clear-samples" && m === "POST") return ok(await svc.clearSamples(env));
    if (b === "enrich" && m === "POST") return ok(await svc.enrichAll(env, q.all !== "1"));
  }
  return err(404, `no route ${m} ${url.pathname}`);
}

async function serveMedia(req: Request, env: Env, url: URL): Promise<Response> {
  const key = decodeURIComponent(url.pathname.slice(7));
  const share = url.searchParams.get("s");
  const allowed = share ? await svc.shareCovers(env, share, key) : atLeast((await identify(req, env)).role, "viewer");
  if (!allowed) return new Response("not available", { status: share ? 404 : 401, headers: { "Cache-Control": "no-store" } });
  const range = req.headers.get("Range");
  const obj = await env.MEDIA.get(key, range ? { range: req.headers } : { onlyIf: req.headers });
  if (!obj) return new Response("not found", { status: 404 });
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("ETag", obj.httpEtag);
  headers.set("Accept-Ranges", "bytes");
  // private: only the visitor's own browser may keep a copy, and it re-checks within the hour
  headers.set("Cache-Control", "private, max-age=3600");
  headers.set("X-Content-Type-Options", "nosniff");
  if (url.searchParams.has("download")) {
    const name = await svc.mediaFilename(env, key);
    headers.set("Content-Disposition", `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  }
  if (!("body" in obj) || !obj.body) return new Response(null, { status: 304, headers });
  if (range && obj.range) {
    const r = obj.range as { offset?: number; length?: number; suffix?: number };
    const offset = r.suffix != null ? obj.size - r.suffix : r.offset ?? 0;
    const length = r.suffix != null ? r.suffix : r.length ?? obj.size - offset;
    headers.set("Content-Range", `bytes ${offset}-${offset + length - 1}/${obj.size}`);
    headers.set("Content-Length", String(length));
    return new Response(obj.body, { status: 206, headers });
  }
  headers.set("Content-Length", String(obj.size));
  return new Response(obj.body, { headers });
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    try {
      if (url.pathname.startsWith("/media/")) return await serveMedia(req, env, url);
      await svc.ensureSeeded(env);
      if (url.pathname === "/mcp" || url.pathname.startsWith("/mcp/")) {
        if ((await identify(req, env)).via !== "key") {
          return new Response(JSON.stringify({ error: "MCP needs Authorization: Bearer <DIARY_API_KEY>" }), {
            status: 401, headers: { ...CORS, "Content-Type": "application/json", "WWW-Authenticate": 'Bearer realm="dive-diary"' },
          });
        }
        const res = await handleMcp(req, env);
        ctx.waitUntil(svc.enrichAll(env));
        const h = new Headers(res.headers);
        for (const [k, v] of Object.entries(CORS)) h.set(k, v);
        return new Response(res.body, { status: res.status, headers: h });
      }
      if (url.pathname.startsWith("/upload/") && (req.method === "PUT" || req.method === "POST")) {
        const t = await readUploadToken(env, url.pathname.slice(8));
        if (!t) return err(403, "upload link expired or invalid; ask for a new one");
        const meta = { ...metaFromQuery(url, req), ...Object.fromEntries(Object.entries(t).filter(([, v]) => v != null)) };
        return ok(await svc.storeMedia(env, t.dive_ref, await readBody(req), meta), 201);
      }
      if (url.pathname.startsWith("/api/")) return await api(req, env, ctx, url);
      if (url.pathname.startsWith("/s/")) return await sharePage(req, env, url);
      return env.ASSETS.fetch(req);
    } catch (e: any) {
      if (e instanceof HttpError) return err(e.status, e.message);
      console.error(e);
      return err(500, e?.message || "server error");
    }
  },
} satisfies ExportedHandler<Env>;

/** The normal page shell, plus a title and picture for the preview chat apps show for a link. */
async function sharePage(req: Request, env: Env, url: URL): Promise<Response> {
  const page = await env.ASSETS.fetch(req);
  const shared = await svc.sharedDive(env, url.pathname.slice(3).replace(/\/$/, "")).catch(() => null);
  if (!shared || !page.headers.get("Content-Type")?.includes("text/html")) return page;
  const d = shared.dive as Record<string, any>;
  const title = d.title || d.site?.name || "A dive";
  const text = [d.site?.name !== title && d.site?.name, d.site?.country, d.date, d.max_depth_m && `${d.max_depth_m} m`, d.duration_min && `${d.duration_min} min`].filter(Boolean).join(" · ");
  const cover = d.media.find((x: any) => x.kind === "image" && x.role === "photo");
  const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const tags = [["og:type", "article"], ["og:site_name", "Dive Diary"], ["og:title", title], ["og:description", text], ...(cover ? [["og:image", url.origin + cover.thumb]] : [])];
  return new HTMLRewriter()
    .on("title", { element(e) { e.setInnerContent(`${title} · Dive Diary`); } })
    .on("meta[name=description]", { element(e) { e.setAttribute("content", text); } })
    .on("head", { element(e) { e.append(tags.map(([p, c]) => `<meta property="${p}" content="${attr(c)}">`).join(""), { html: true }); } })
    .transform(page);
}

function schemaDoc(origin: string) {
  return {
    about: "Dive Diary REST API. The diary is private: every call needs Authorization: Bearer <DIARY_API_KEY>, or a signed-in session for reading. MCP endpoint: " + origin + "/mcp",
    loose_input: "Every dive field is optional except date. Unknown keys are stored under extra. Synonyms accepted (depth, duration, temp, vis, buddies…).",
    endpoints: {
      "GET /api/overview": "stats + sites + recent dives + species seen",
      "GET /api/dives?site=&species=&year=&q=": "list",
      "GET /api/dives/:ref": "one dive",
      "POST /api/dives": "create {date, site, notes, species_seen[], …}",
      "PATCH /api/dives/:ref": "update",
      "DELETE /api/dives/:ref": "delete",
      "POST|DELETE /api/dives/:ref/share": "make or switch off the public link to this one dive",
      "GET /api/shared/:token": "the shared dive (no sign-in)",
      "PUT /api/dives/:ref/media?filename=&caption=&role=&species=&width=&height=&source_url=&source_start=&source_end=": "raw file body (Content-Type header); videos up to 25 MB, with the full video linked by source_url and its seconds in source_start/source_end",
      "PUT /api/media/:id/thumb": "raw small image body, for tiles",
      "PUT /api/media/:id/display": "raw page-size image or MP4 body; the original stays the download",
      "PATCH /api/media/:id": "{caption, role, species, cover, sort, dive_ref, source_url, source_start, source_end}",
      "DELETE /api/media/:id": "",
      "GET|POST /api/sites, GET|PATCH /api/sites/:slug": "",
      "GET|POST /api/species, GET|PATCH /api/species/:slug": "",
      "POST /api/admin/clear-samples": "remove sample dives",
      "POST /api/admin/enrich?all=1": "fetch Wikipedia summaries/thumbnails",
    },
  };
}
