import type { Env } from "./service";

/**
 * Who is asking. Three ways in:
 *  - the owner key (Bearer), used by agents;
 *  - a session cookie, set after Google sign-in for an address on OWNER_EMAILS or VIEWER_EMAILS;
 *  - a share link, which is not a role: it opens one dive (see shares in service.ts).
 * Without one of these nothing in the diary is readable, unless PUBLIC_READ is "1".
 */
export type Role = "anonymous" | "viewer" | "editor" | "owner";
export type Identity = { role: Role; email: string | null; via: "key" | "session" | "public" | "none" };
const RANK: Record<Role, number> = { anonymous: 0, viewer: 1, editor: 2, owner: 3 };

export async function identify(req: Request, env: Env): Promise<Identity> {
  const h = req.headers.get("Authorization") || "";
  const token = h.startsWith("Bearer ") ? h.slice(7).trim() : req.headers.get("X-Api-Key") || "";
  if (token && env.DIARY_API_KEY && (await safeEqual(token, env.DIARY_API_KEY))) return { role: "owner", email: null, via: "key" };
  const email = await readSession(req, env);
  if (email) {
    // looked up on every request, so taking an address off the list locks it out at once
    const role = roleForEmail(email, env);
    if (role !== "anonymous") return { role, email, via: "session" };
  }
  if (env.PUBLIC_READ === "1") return { role: "viewer", email: null, via: "public" };
  return { role: "anonymous", email: null, via: "none" };
}

export const atLeast = (role: Role, min: Role) => RANK[role] >= RANK[min];

async function safeEqual(a: string, b: string) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  const x = new Uint8Array(ha), y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

// ---- signed one-time-ish upload URLs (for agents whose shell does not hold the key)

const b64url = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf as ArrayBuffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function hmac(env: Env, data: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.DIARY_API_KEY || ""), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)));
}

export async function makeUploadToken(env: Env, payload: Record<string, any>, ttlSec = 3600) {
  const body = b64url(new TextEncoder().encode(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSec })));
  return `${body}.${await hmac(env, body)}`;
}

export async function readUploadToken(env: Env, token: string): Promise<Record<string, any> | null> {
  const [body, sig] = token.split(".");
  if (!body || !sig || !env.DIARY_API_KEY) return null;
  if ((await hmac(env, body)) !== sig) return null;
  const p = JSON.parse(new TextDecoder().decode(fromB64url(body)));
  if (p.exp < Date.now() / 1000) return null;
  return p;
}

// ---- Google sign-in

/** Gmail ignores dots and case in the local part, so compare addresses the way Gmail does. */
export function canonicalEmail(e: string) {
  const [local, domain] = e.trim().toLowerCase().split("@");
  if (!local || !domain) return "";
  return domain === "gmail.com" || domain === "googlemail.com" ? `${local.replace(/\./g, "")}@gmail.com` : `${local}@${domain}`;
}
const emailList = (v?: string) => (v || "").split(/[\s,;]+/).map(canonicalEmail).filter(Boolean);

export function roleForEmail(email: string, env: Env): Role {
  const e = canonicalEmail(email);
  if (!e) return "anonymous";
  if (emailList(env.OWNER_EMAILS).includes(e)) return "owner";
  if (emailList(env.VIEWER_EMAILS).includes(e)) return "viewer";
  return "anonymous";
}

class GoogleUnreachable extends Error {}
let jwks: { at: number; keys: any[] } | null = null;
async function googleKey(kid: string) {
  for (const fresh of [false, true]) {
    if (fresh || !jwks || Date.now() - jwks.at > 3600_000) {
      const res = await fetch("https://www.googleapis.com/oauth2/v3/certs");
      if (!res.ok) throw new GoogleUnreachable("could not reach Google to check the sign-in");
      jwks = { at: Date.now(), keys: ((await res.json()) as any).keys };
    }
    const k = jwks.keys.find((x) => x.kid === kid);
    if (k) return k;
  }
  return null;
}

/** Checks a Google ID token (signature, issuer, audience, expiry) and returns its verified email, or null. */
export async function verifyGoogleToken(jwt: string, clientId: string): Promise<string | null> {
  try {
    const [h, p, sig] = jwt.split(".");
    if (!h || !p || !sig || !clientId) return null;
    const dec = (x: string) => JSON.parse(new TextDecoder().decode(fromB64url(x)));
    const head = dec(h), claims = dec(p);
    if (head.alg !== "RS256") return null;
    const jwk = await googleKey(head.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    if (!(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, fromB64url(sig), new TextEncoder().encode(`${h}.${p}`)))) return null;
    const now = Date.now() / 1000;
    if (!["accounts.google.com", "https://accounts.google.com"].includes(claims.iss)) return null;
    if (claims.aud !== clientId || !(claims.exp > now - 30) || claims.iat > now + 300) return null;
    if (claims.email_verified !== true || typeof claims.email !== "string") return null;
    return claims.email;
  } catch (e) {
    if (e instanceof GoogleUnreachable) throw e;
    return null; // malformed token
  }
}

// ---- session cookie: signed address + expiry, nothing stored on the server

const COOKIE = "__Host-dive_session";
const SESSION_SEC = 30 * 86400;

export async function makeSessionCookie(env: Env, email: string) {
  const body = b64url(new TextEncoder().encode(JSON.stringify({ email, exp: Math.floor(Date.now() / 1000) + SESSION_SEC })));
  return `${COOKIE}=${body}.${await hmac(env, "session:" + body)}; Path=/; Max-Age=${SESSION_SEC}; HttpOnly; Secure; SameSite=Lax`;
}
export const clearSessionCookie = () => `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

async function readSession(req: Request, env: Env): Promise<string | null> {
  const raw = (req.headers.get("Cookie") || "").split(/;\s*/).find((c) => c.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1);
  const [body, sig] = (raw || "").split(".");
  if (!body || !sig || !env.DIARY_API_KEY) return null;
  if (!(await safeEqual(await hmac(env, "session:" + body), sig))) return null;
  try {
    const p = JSON.parse(new TextDecoder().decode(fromB64url(body)));
    return p.exp > Date.now() / 1000 && typeof p.email === "string" ? p.email : null;
  } catch { return null; }
}

// ---- one-time owner sign-in link: a stopgap that only works while GOOGLE_CLIENT_ID is empty

export async function makeSigninToken(env: Env, email: string, ttlSec = 86400) {
  const body = b64url(new TextEncoder().encode(JSON.stringify({ email, id: crypto.randomUUID(), exp: Math.floor(Date.now() / 1000) + ttlSec })));
  return `${body}.${await hmac(env, "signin:" + body)}`;
}

/** The owner's address if the link is genuine, in date and unused; using it spends it. */
export async function redeemSigninToken(env: Env, token: string): Promise<string | null> {
  const [body, sig] = token.split(".");
  if (!body || !sig || !env.DIARY_API_KEY || env.GOOGLE_CLIENT_ID) return null;
  if (!(await safeEqual(await hmac(env, "signin:" + body), sig))) return null;
  const p = JSON.parse(new TextDecoder().decode(fromB64url(body)));
  if (!(p.exp > Date.now() / 1000) || roleForEmail(p.email, env) !== "owner") return null;
  const spent = await env.DB.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES (?, datetime('now'))").bind("signin-used:" + p.id).run();
  return spent.meta.changes ? p.email : null;
}
