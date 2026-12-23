// Finds species mentions in free text. Shared by the Worker (to record sightings)
// and the browser (to turn mentions into links). Plain ES module, no dependencies.

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function normalizeName(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’']/g, "'")
    .replace(/[\s_-]+/g, " ")
    .trim();
}

/** species: [{ slug, common, scientific, aliases: [] }] */
export function buildMatcher(species) {
  const terms = new Map();
  for (const sp of species) {
    const names = [sp.common, sp.scientific, ...(sp.aliases || [])].filter(Boolean);
    for (const n of names) {
      const key = normalizeName(n);
      // a bare family / order name like "Muraenidae" still links; skip 1-char junk
      if (key.length < 2 || terms.has(key)) continue;
      terms.set(key, sp.slug);
    }
  }
  const sorted = [...terms.keys()].sort((a, b) => b.length - a.length);
  if (!sorted.length) return { re: null, terms };
  const alts = sorted.map((t) => escape(t).replace(/ /g, "[\\s\\-]+").replace(/'/g, "['’]"));
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts.join("|")})(?:e?s)?(?![\\p{L}\\p{N}])`, "giu");
  return { re, terms };
}

/** returns [{ start, end, slug, text }] non-overlapping, in order */
export function findMentions(text, matcher) {
  const out = [];
  if (!text || !matcher.re) return out;
  matcher.re.lastIndex = 0;
  let m;
  while ((m = matcher.re.exec(text))) {
    const raw = m[0];
    let key = normalizeName(raw);
    let slug = matcher.terms.get(key);
    if (!slug && /s$/.test(key)) slug = matcher.terms.get(key.slice(0, -1));
    if (!slug && /es$/.test(key)) slug = matcher.terms.get(key.slice(0, -2));
    if (slug) out.push({ start: m.index, end: m.index + raw.length, slug, text: raw });
  }
  return out;
}

export function slugify(s) {
  return normalizeName(s)
    .replace(/'/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "item";
}
