import { buildMatcher, findMentions } from "/js/match.js";
import { Chart } from "/js/chart.js";

// ------------------------------------------------------------------ helpers

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const main = $("#main");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const enc = encodeURIComponent;
const has = (v) => v != null && v !== "";

async function api(path, method = "GET", body) {
  const r = await fetch("/api/" + path, { method, headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) }, body: body && JSON.stringify(body) });
  if (!r.ok) {
    const e = new Error((await r.json().catch(() => ({}))).error || r.statusText);
    e.status = r.status;
    throw e;
  }
  return r.json();
}

let catalogP = null, catalogAt = 0;
function catalog() {
  if (!catalogP || Date.now() - catalogAt > 60000) {
    catalogAt = Date.now();
    catalogP = api("species").then((list) => ({ list, bySlug: new Map(list.map((s) => [s.slug, s])), matcher: buildMatcher(list) }));
    catalogP.catch(() => (catalogP = null));
  }
  return catalogP;
}

// who is looking: { role, email, google_client_id }
let meP = null;
const whoami = () => (meP ??= api("whoami").catch((e) => { meP = null; throw e; }));

const fmt = (o) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...o });
const dFull = fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
const dMid = fmt({ day: "numeric", month: "short", year: "numeric" });
const dDay = fmt({ day: "2-digit" });
const dMonYr = fmt({ month: "short", year: "numeric" });
const asDate = (iso) => new Date(String(iso).slice(0, 10) + "T00:00:00Z");
const fmtDate = (iso, f = dMid) => (has(iso) && !isNaN(asDate(iso)) ? f.format(asDate(iso)) : "");
const year = (iso) => String(iso || "").slice(0, 4);
const n1 = (v) => (has(v) ? (Math.round(Number(v) * 10) / 10).toLocaleString("en-GB", { maximumFractionDigits: 1 }) : "");
const unit = (v, u) => (has(v) ? `${n1(v)}<span class="u">${u}</span>` : "");
const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;

function hours(min) {
  const m = Math.round(Number(min) || 0);
  const h = Math.floor(m / 60);
  return h ? `${h}<span class="u">h</span> ${m % 60}<span class="u">min</span>` : `${m}<span class="u">min</span>`;
}

const I = {
  depth: '<path d="M12 3v13M6 11l6 6 6-6M5 21h14"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  temp: '<path d="M14 4v10.540a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z"/>',
  eye: '<path d="M2 12s3.500-7 10-7 10 7 10 7-3.500 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  book: '<path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z"/>',
  fish: '<path d="M6.500 12c.940-3.460 4.940-6 8.500-6 3.560 0 6.060 2.540 7 6-.940 3.470-3.440 6-7 6s-7.560-2.530-8.500-6Z"/><path d="M18 12v.500"/><path d="M7 10.670C7 8 5.580 5.970 2.730 5.500c-1 1.500-1 5 .230 6.500-1.240 1.500-1.240 5-.230 6.500C5.580 18.030 7 16 7 13.330"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.300-4.300"/>',
  left: '<path d="M15 5l-7 7 7 7"/>',
  right: '<path d="M9 5l7 7-7 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.010"/>',
  share: '<path d="M12 15V3M8 7l4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
  down: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
};
const icon = (name, cls = "") => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${I[name]}</svg>`;

const sampleN = (ref) => String(ref).replace(/^sample-/, "");
const isSnorkel = (d) => d.activity === "snorkel";
const snorkels = (n) => plural(n, "snorkelling trip");
/** "12 dives and 2 snorkelling trips": the two are never added together. */
const outings = (dives, trips) => [dives || !trips ? plural(dives, "dive") : "", trips ? snorkels(trips) : ""].filter(Boolean).join(" and ");
const countOutings = (list) => outings(list.filter((d) => !isSnorkel(d)).length, list.filter(isSnorkel).length);
const snorkelBadge = `<span class="badge">Snorkelling</span>`;
const diveNo = (d) => (isSnorkel(d) ? "Snorkelling" : d.number != null ? `Dive ${d.number}` : `Sample ${sampleN(d.ref)}`);
const diveName = (d) => d.title || d.site?.name || fmtDate(d.date);
const diveHref = (d) => `/dives/${enc(d.ref)}`;

function coords(lat, lng) {
  if (lat == null || lng == null) return "";
  const part = (v, pos, neg) => {
    const a = Math.abs(v), deg = Math.floor(a), min = (a - deg) * 60;
    return `${deg}°${min.toFixed(2).padStart(5, "0")}′${v >= 0 ? pos : neg}`;
  };
  return `${part(lat, "N", "S")} ${part(lng, "E", "W")}`;
}

const STAR = '<path d="M12 2.500l2.950 6 6.550.950-4.750 4.650 1.100 6.550L12 17.550l-5.850 3.100 1.100-6.550L2.500 9.450l6.550-.950z"/>';
function rating(r) {
  r = Math.round(Number(r));
  if (!(r > 0)) return "";
  let marks = "";
  for (let i = 1; i <= 5; i++) marks += `<svg viewBox="0 0 24 24" class="${i <= r ? "on" : ""}" aria-hidden="true">${STAR}</svg>`;
  return `<span class="rating" role="img" aria-label="Rated ${r} out of 5">${marks}</span>`;
}

const humanKey = (k) => String(k).replace(/[_-]+/g, " ").replace(/^./, (c) => c.toUpperCase());
function humanVal(v) {
  if (v == null) return "";
  if (Array.isArray(v)) return v.map(humanVal).join(", ");
  if (typeof v === "object") return Object.entries(v).map(([k, x]) => `${humanKey(k)}: ${humanVal(x)}`).join("; ");
  if (typeof v === "boolean") return v ? "Yes" : "No";
  return String(v);
}

const people = (s) => String(s || "").split(/\s*(?:,|;|&|\band\b)\s*/i).map((x) => x.trim()).filter(Boolean);
const peopleLinks = (s, shared) => people(s).map((p) => (shared ? esc(p) : `<a href="/dives?q=${enc(p)}">${esc(p)}</a>`)).join(", ");

/** On a shared page the diary's own species pages are private, so names lead to Wikipedia instead. */
const speciesHref = (s, shared) => (!shared ? `href="/species/${enc(s.slug)}"` : s.wiki_url ? `href="${esc(s.wiki_url)}" target="_blank" rel="noopener"` : "");

/** Notes -> paragraphs, with every species mention turned into a link to its page. */
function linkNotes(text, cat, shared) {
  if (!has(text)) return "";
  return String(text).split(/\n\s*\n/).map((para) => {
    let out = "", at = 0;
    for (const m of findMentions(para, cat.matcher)) {
      const href = speciesHref(cat.bySlug.get(m.slug) || m, shared);
      out += esc(para.slice(at, m.start)) + (href ? `<a class="sp" ${href} data-sp="${esc(m.slug)}">${esc(m.text)}</a>` : esc(m.text));
      at = m.end;
    }
    return `<p>${(out + esc(para.slice(at))).replace(/\n/g, "<br>")}</p>`;
  }).join("");
}

function profileSVG(profile, { w = 640, h = 240 } = {}) {
  const pts = (profile || []).map((p) => (Array.isArray(p) ? p : [p.t ?? p.time ?? p.min, p.d ?? p.depth])).filter((p) => p[0] != null && p[1] != null).map((p) => [Number(p[0]), Number(p[1])]);
  if (pts.length < 2) return "";
  const tMax = Math.max(...pts.map((p) => p[0])), dMax = Math.max(...pts.map((p) => p[1]));
  const padL = 40, padB = 26, padT = 10, padR = 8;
  const stepD = dMax > 45 ? 20 : dMax > 18 ? 10 : 5;
  const dTop = Math.ceil((dMax * 1.04) / stepD) * stepD;
  const X = (t) => padL + (t / tMax) * (w - padL - padR), Y = (d) => padT + (d / dTop) * (h - padT - padB);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join("");
  const area = `${line}L${X(pts[pts.length - 1][0]).toFixed(1)} ${Y(0)}L${X(pts[0][0]).toFixed(1)} ${Y(0)}Z`;
  let grid = "";
  for (let d = 0; d <= dTop + 1e-6; d += stepD) grid += `<line class="pg" x1="${padL}" x2="${w - padR}" y1="${Y(d)}" y2="${Y(d)}"/><text class="pt" x="${padL - 8}" y="${Y(d) + 4}" text-anchor="end">${d} m</text>`;
  const stepT = tMax > 90 ? 20 : 10;
  for (let t = 0; t <= tMax + 1e-6; t += stepT) grid += `<text class="pt" x="${X(t)}" y="${h - 6}" text-anchor="middle">${t} min</text>`;
  const label = `Depth profile: ${n1(dMax)} metres at the deepest, ${Math.round(tMax)} minutes long.`;
  return `<svg class="profile" viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}">${grid}<path class="pa" d="${area}"/><path class="pl" d="${line}"/></svg>`;
}

// ------------------------------------------------------------------ shared pieces

const sampleBadge = `<span class="badge is-sample">Sample</span>`;
const emptyState = (ic, title, text) => `<div class="empty">${icon(ic)}<p><b>${title}</b>${text ? `<br>${text}` : ""}</p></div>`;

function statTiles(items) {
  items = items.filter((t) => has(t.value));
  if (!items.length) return "";
  return `<ul class="stats">${items.map((t) => {
    const inner = `<span class="stat-ic">${icon(t.icon)}</span><span class="stat-body"><span class="stat-label">${t.label}</span><span class="stat-value">${t.value}</span>${t.note ? `<span class="stat-note">${t.note}</span>` : ""}</span>`;
    return `<li>${t.href ? `<a class="stat" href="${t.href}">${inner}</a>` : `<div class="stat">${inner}</div>`}</li>`;
  }).join("")}</ul>`;
}

function diveRow(d) {
  const place = [d.title ? d.site?.name : "", d.site?.country || d.site?.region].filter(Boolean).join(" · ");
  const text = [d.title, d.site?.name, d.site?.country, d.site?.region, d.buddy, d.guide, d.notes, d.gas].filter(Boolean).join(" ").toLowerCase();
  return `<li data-text="${esc(text)}" data-year="${esc(year(d.date))}"><a class="dive-row" href="${diveHref(d)}">
    <span class="dr-date"><b>${fmtDate(d.date, dDay)}</b><span>${fmtDate(d.date, dMonYr)}</span></span>
    <span class="dr-main"><span class="dr-title">${esc(diveName(d))}${isSnorkel(d) ? snorkelBadge : ""}</span>${place ? `<span class="dr-site">${esc(place)}</span>` : ""}</span>
    <span class="dr-stats">${has(d.max_depth_m) ? `<span>${unit(d.max_depth_m, "m")}</span>` : ""}${has(d.duration_min) ? `<span>${unit(d.duration_min, "min")}</span>` : ""}${has(d.water_temp_c) ? `<span class="wide">${unit(d.water_temp_c, "°C")}</span>` : ""}</span>
    <span class="dr-rating">${rating(d.rating)}</span>
    ${icon("right", "chev")}
  </a></li>`;
}
const diveList = (dives) => `<ul class="dive-list">${dives.map(diveRow).join("")}</ul>`;

function speciesTiles(list, shared) {
  return `<ul class="sp-grid">${list.map((s) => `<li data-text="${esc([s.common, s.scientific, s.group, ...(s.aliases || [])].filter(Boolean).join(" ").toLowerCase())}" data-group="${esc(s.group || "Other")}"><a class="sp-tile" ${speciesHref(s, shared)}>
    <span class="sp-img">${s.thumb ? `<img src="${esc(s.thumb)}" alt="" loading="lazy" decoding="async">` : icon("fish")}</span>
    <span class="sp-name">${esc(s.common)}</span>
    ${s.scientific ? `<i class="sp-sci">${esc(s.scientific)}</i>` : ""}
    ${s.seen_count > 1 ? `<span class="sp-count">Seen ${s.seen_count} times</span>` : ""}
    ${s.note || s.count ? `<span class="sp-count">${esc([s.count, s.note].filter(Boolean).join(" · "))}</span>` : ""}
  </a></li>`).join("")}</ul>`;
}

const cardHead = (title, link, count) => `<header class="card-head"><h2>${title}${count != null ? ` <span class="count">${count}</span>` : ""}</h2>${link ? `<a href="${link[0]}">${link[1]}${icon("right")}</a>` : ""}</header>`;

const mapTools = `<div class="map-tools" role="group" aria-label="Map controls">
  <button type="button" data-map="in" aria-label="Zoom in">${icon("plus")}</button>
  <button type="button" data-map="out" aria-label="Zoom out">${icon("minus")}</button>
  <button type="button" data-map="reset" aria-label="Show all sites">${icon("fit")}</button>
</div>`;
function bindMapTools(c) {
  $(".map-tools")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-map]");
    if (!b) return;
    if (b.dataset.map === "in") c.zoomBy(1.7);
    else if (b.dataset.map === "out") c.zoomBy(1 / 1.7);
    else c.reset();
  });
}

// ------------------------------------------------------------------ views

const views = {};
let chart = null;

views.home = async () => {
  const o = await api("overview");
  const s = o.stats;
  const y0 = year(s.first_date), y1 = year(s.last_date);
  const span = !y0 ? "" : y0 === y1 ? y0 : `${y0} to ${y1}`;
  const recent = o.species.slice().sort((a, b) => String(b.last_seen).localeCompare(String(a.last_seen))).slice(0, 6);
  if (!s.dives && !s.snorkels) {
    return {
      title: "Dive Diary", nav: "home",
      html: `<div class="page"><header class="page-head"><h1>Dive Diary</h1><p class="sub">Your logbook is ready for its first dive.</p></header>
        <section class="card">${emptyState("book", "No dives logged yet", `Tell your agent about a dive and it appears here. <a href="/agent">How it works</a>`)}</section></div>`,
    };
  }
  return {
    title: "Dive Diary", nav: "home",
    html: `<div class="page">
      <header class="page-head">
        <h1>Dive Diary</h1>
        <p class="sub">${plural(s.dives, "dive")} at ${plural(s.sites, "site")} in ${plural(s.countries, "country", "countries")}${span ? `, ${span}` : ""}${s.snorkels ? `, plus ${snorkels(s.snorkels)}` : ""}</p>
      </header>
      ${s.showing_samples ? `<p class="notice">${icon("info")}<span>These are sample dives so you can see how the diary looks. They disappear when your first real dive is logged.</span></p>` : ""}
      ${statTiles([
        { icon: "book", label: "Dives", value: s.dives, href: "/dives" },
        { icon: "clock", label: "Time under water", value: hours(s.minutes), href: "/totals" },
        { icon: "depth", label: "Deepest", value: unit(s.deepest, "m"), href: s.deepest_ref ? `/dives/${enc(s.deepest_ref)}` : "/totals" },
        { icon: "fish", label: "Species seen", value: s.species, href: "/species" },
      ])}
      <div class="home-grid">
        <section class="card map-card">
          ${cardHead("Where I've dived", ["/sites", "All sites"])}
          <div class="map-wrap"><div id="chart" class="map"></div>${mapTools}</div>
        </section>
        <section class="card">
          ${cardHead(s.snorkels ? "Latest" : "Latest dives", ["/dives", "All dives"])}
          ${diveList(o.dives.slice(0, 5))}
        </section>
      </div>
      ${recent.length ? `<section class="card">
        ${cardHead("Recently seen", ["/species", "All species"])}
        ${speciesTiles(recent)}
      </section>` : ""}
    </div>`,
    mount() {
      chart = new Chart($("#chart"), { sites: o.sites });
      bindMapTools(chart);
    },
  };
};

views.dives = async (_m, url) => {
  const sp = url.searchParams.get("species");
  const [dives, cat] = await Promise.all([api("dives" + (sp ? `?species=${enc(sp)}` : "")), catalog()]);
  const spRow = sp ? cat.bySlug.get(sp) : null;
  const q = url.searchParams.get("q") || "", yr = url.searchParams.get("year") || "";
  const years = [...new Set(dives.map((d) => year(d.date)))];
  const byYear = years.map((y) => [y, dives.filter((d) => year(d.date) === y)]);
  return {
    title: "Dives", nav: "dives",
    html: `<div class="page">
      <header class="page-head">
        <h1>Dives</h1>
        <p class="sub">${dives.length ? `${countOutings(dives)}${spRow ? ` with ${esc(spRow.common)}` : ""}, newest first` : "No dives logged yet"}</p>
      </header>
      ${spRow ? `<p class="notice">${icon("fish")}<span>Showing only entries where <a href="/species/${enc(sp)}">${esc(spRow.common)}</a> was seen. <a href="/dives">Show all dives</a></span></p>` : ""}
      ${dives.length ? `<div class="toolbar">
        <label class="search">${icon("search")}<span class="vh">Search dives</span><input type="search" id="q" value="${esc(q)}" placeholder="Search site, buddy, fish or country" autocomplete="off" spellcheck="false"></label>
        ${years.length > 1 ? `<div class="chips" role="group" aria-label="Filter by year"><button type="button" class="chip" data-year="" aria-pressed="${!yr}">All years</button>${years.map((y) => `<button type="button" class="chip" data-year="${esc(y)}" aria-pressed="${yr === y}">${esc(y)}</button>`).join("")}</div>` : ""}
      </div>
      ${byYear.map(([y, list]) => `<section class="year" data-year="${esc(y)}"><h2>${esc(y)} <span class="count">${countOutings(list)}</span></h2><div class="card flush">${diveList(list)}</div></section>`).join("")}
      <div class="card" id="none" hidden>${emptyState("search", "No dives match", "Try a site, a buddy, a fish or a country.")}</div>`
      : `<section class="card">${emptyState("book", "No dives logged yet", `Tell your agent about a dive and it appears here. <a href="/agent">How it works</a>`)}</section>`}
    </div>`,
    mount() {
      const input = $("#q");
      if (!input) return;
      let activeYear = yr;
      const apply = () => {
        const terms = input.value.toLowerCase().split(/\s+/).filter(Boolean);
        let shown = 0;
        for (const sec of $$(".year")) {
          let any = 0;
          for (const li of $$("li[data-text]", sec)) {
            const ok = (!activeYear || li.dataset.year === activeYear) && terms.every((t) => li.dataset.text.includes(t));
            li.hidden = !ok;
            if (ok) any++;
          }
          sec.hidden = !any;
          shown += any;
        }
        $("#none").hidden = shown > 0;
        for (const c of $$(".chip[data-year]")) c.setAttribute("aria-pressed", String(c.dataset.year === activeYear));
        const u = new URL(location.href);
        input.value ? u.searchParams.set("q", input.value) : u.searchParams.delete("q");
        activeYear ? u.searchParams.set("year", activeYear) : u.searchParams.delete("year");
        history.replaceState(history.state, "", u);
      };
      input.addEventListener("input", apply);
      $(".chips")?.addEventListener("click", (e) => {
        const c = e.target.closest(".chip");
        if (!c) return;
        activeYear = c.dataset.year;
        apply();
      });
      if (q || yr) apply();
    },
  };
};

function details(d, shared) {
  const used = has(d.start_bar) && has(d.end_bar) ? d.start_bar - d.end_bar : null;
  const gas = has(d.gas) ? esc(d.gas) + (has(d.o2_pct) && !/\d/.test(d.gas) ? ` (${n1(d.o2_pct)}% O₂)` : "") : has(d.o2_pct) ? `${n1(d.o2_pct)}% O₂` : "";
  const groups = [
    [isSnorkel(d) ? "The trip" : "The dive", [
      ["Average depth", unit(d.avg_depth_m, "m")], ["Time in", has(d.time_in) ? esc(d.time_in) : ""], ["Air temperature", unit(d.air_temp_c, "°C")],
      ["Entry", esc(d.entry)], ["Current", esc(d.current)], ["Conditions", esc(d.conditions)],
    ]],
    ["Gas and kit", [
      ["Gas", gas], ["Pressure", has(d.start_bar) || has(d.end_bar) ? `${has(d.start_bar) ? n1(d.start_bar) : "?"} → ${has(d.end_bar) ? n1(d.end_bar) : "?"}<span class="u">bar</span>` : ""],
      ["Gas used", used != null ? unit(used, "bar") : ""], ["Tank", esc(d.tank)], ["Weight", unit(d.weight_kg, "kg")], ["Suit", esc(d.suit)], ["Computer", esc(d.computer)],
    ]],
    ["People and boat", [["Buddy", peopleLinks(d.buddy, shared)], ["Guide", peopleLinks(d.guide, shared)], ["Boat", esc(d.boat)], ["Dive centre", esc(d.operator)]]],
    ["Also noted", Object.entries(d.extra || {}).filter(([, v]) => has(v)).map(([k, v]) => [esc(humanKey(k)), esc(humanVal(v))])],
  ];
  return groups.map(([name, rows]) => {
    rows = rows.filter((r) => has(r[1]));
    return rows.length ? `<section class="card"><header class="card-head"><h2>${name}</h2></header><dl class="kv">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl></section>` : "";
  }).join("");
}

const ROLE_NAMES = { "dive-computer": "Dive computer", computer: "Dive computer", card: "Card", boat: "Boat", buddy: "Buddy", certificate: "Certificate", document: "Document", map: "Site map" };

function gallery(media) {
  const pics = media.filter((m) => (m.kind === "image" || m.kind === "video") && (!m.role || m.role === "photo" || m.role === "video"));
  const logbook = media.filter((m) => m.kind === "image" && m.role === "logbook");
  const papers = media.filter((m) => !pics.includes(m) && !logbook.includes(m));
  const images = media.filter((m) => m.kind === "image");
  const item = (m, small) => {
    const named = m.species && (m.caption || "").toLowerCase().includes(m.species.common.toLowerCase());
    const cap = [m.caption, m.species && !named ? m.species.common : ""].filter(Boolean).join(" · ");
    const dl = m.download ? `<a class="dl" href="${esc(m.download)}" download aria-label="Download ${esc(m.caption || (m.kind === "video" ? "video" : "photo"))}" title="Download original">${icon("down")}</a>` : "";
    if (m.kind === "video") {
      return `<figure class="shot is-video">${dl}<video controls playsinline preload="metadata"${m.thumb && m.thumb !== m.url ? ` poster="${esc(m.thumb)}"` : ""} src="${esc(m.url)}"></video>${cap || sourceLine(m) ? `<figcaption>${esc(cap)}${sourceLine(m)}</figcaption>` : ""}</figure>`;
    }
    if (m.kind !== "image") return `<figure class="shot is-file"><a href="${esc(m.download || m.url)}" download>${esc(m.caption || ROLE_NAMES[m.role] || "Attached file")}</a></figure>`;
    const ratio = m.width && m.height ? ` style="aspect-ratio:${Number(m.width)}/${Number(m.height)}"` : "";
    const label = small && ROLE_NAMES[m.role] ? `<b>${ROLE_NAMES[m.role]}</b> ` : "";
    return `<figure class="shot">${dl}
      <button type="button" class="shot-btn" data-lb-i="${images.indexOf(m)}"${ratio} aria-label="Open photo${cap ? ": " + esc(cap) : ""}"><img src="${esc(m.thumb || m.url)}" alt="${esc(m.caption || "")}" loading="lazy" decoding="async"></button>
      ${label || m.caption || m.species ? `<figcaption>${label}${m.caption ? esc(m.caption) : ""}${m.species ? ` <a href="/species/${enc(m.species.slug)}">${esc(m.species.common)}</a>` : ""}</figcaption>` : ""}
    </figure>`;
  };
  return {
    images,
    pics: pics.length ? `<div class="gallery">${pics.map((m) => item(m, false)).join("")}</div>` : "",
    logbook: logbook.length ? `<div class="gallery is-logbook">${logbook.map((m) => item(m, false)).join("")}</div>` : "",
    papers: papers.length ? `<div class="gallery is-papers">${papers.map((m) => item(m, true)).join("")}</div>` : "",
  };
}

const clock = (sec) => {
  const s = Math.floor(sec), two = (n) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
};

/** Where a clip sits in the full video, with a link to it. */
function sourceLine(m) {
  const at = m.source_start != null ? clock(m.source_start) + (m.source_end != null ? "–" + clock(m.source_end) : "") : "";
  if (!/^https:\/\//i.test(m.source_url || "")) return at ? `<span class="clip-src">${at} in the full video</span>` : "";
  return `<span class="clip-src">${at ? at + " in the " : ""}<a href="${esc(m.source_url)}" target="_blank" rel="noopener noreferrer">full video</a></span>`;
}

const backLink = (href, label) => `<a class="back" href="${href}">${icon("left")}${label}</a>`;
const locatorOpts = (site) => ({ sites: [{ ...site, dive_count: site.dive_count ?? 1 }], interactive: false, selected: site.slug, zoomK: 700, labels: false, padding: { top: 20, right: 20, bottom: 20, left: 20 } });

views.dive = async (m) => {
  const [d, cat, me] = await Promise.all([api("dives/" + enc(m[1])), catalog(), whoami()]);
  return divePage(d, cat, { canShare: me.role === "owner" });
};

/** Opened from a share link: this one dive, with nothing leading into the private diary. */
views.shared = async (m) => {
  const { dive, species } = await api("shared/" + enc(m[1]));
  const bySlug = new Map(species.map((s) => [s.slug, s]));
  dive.sightings = (dive.sightings || []).map((s) => ({ ...s, wiki_url: bySlug.get(s.slug)?.wiki_url }));
  dive.media = (dive.media || []).map(({ species: sp, ...x }) => ({ ...x, caption: [x.caption, sp?.common].filter(Boolean).join(" · ") }));
  pageCat = { list: species, bySlug, matcher: buildMatcher(species) };
  return divePage(dive, pageCat, { shared: true });
};

function divePage(d, cat, { shared = false, canShare = false } = {}) {
  const g = gallery(d.media || []);
  const site = d.site;
  const hasProfile = profileSVG(d.profile) !== "";
  return {
    title: shared ? diveName(d) : `${diveName(d)} · ${diveNo(d)}`, nav: "dives", shared,
    html: `<article class="page">
      ${shared ? "" : backLink("/dives", "All dives")}
      <header class="detail-head">
        <p class="badges"><span class="badge">${esc(diveNo(d))}</span>${d.demo ? sampleBadge : ""}</p>
        <div class="title-row"><h1>${esc(diveName(d))}</h1>${canShare ? `<button type="button" class="btn is-ghost" id="share">${icon("share")}<span>${d.share_url ? "Shared" : "Share"}</span></button>` : ""}</div>
        <p class="meta">
          <span>${icon("cal")}<span><time datetime="${esc(d.date)}">${fmtDate(d.date, dFull)}</time>${has(d.time_in) ? `, ${esc(d.time_in)}` : ""}</span></span>
          ${site ? `<span>${icon("pin")}<span>${shared ? `<b>${esc(site.name)}</b>` : `<a href="/sites/${enc(site.slug)}">${esc(site.name)}</a>`}${[site.region, site.country].filter(Boolean).length ? `, ${esc([site.region, site.country].filter(Boolean).join(", "))}` : ""}</span></span>` : ""}
          ${rating(d.rating)}
        </p>
      </header>
      ${statTiles([
        { icon: "depth", label: "Max depth", value: unit(d.max_depth_m, "m") },
        { icon: "clock", label: isSnorkel(d) ? "Time in water" : "Dive time", value: unit(d.duration_min, "min") },
        { icon: "temp", label: "Water", value: unit(d.water_temp_c, "°C") },
        { icon: "eye", label: "Visibility", value: unit(d.visibility_m, "m") },
      ])}
      <div class="detail-grid">
        <div class="col-main">
          <section class="card"><header class="card-head"><h2>Notes</h2></header>
            <div class="notes">${linkNotes(d.notes, cat, shared) || `<p class="muted">No notes yet.</p>`}</div>
          </section>
          ${g.pics ? `<section class="card">${cardHead("Photos and video")}${g.pics}</section>` : ""}
          ${d.sightings?.length ? `<section class="card">${cardHead(isSnorkel(d) ? "Seen on this trip" : "Seen on this dive", null, d.sightings.length)}${speciesTiles(d.sightings, shared)}</section>` : ""}
          ${hasProfile ? `<section class="card">${cardHead("Depth profile")}<div id="profile"></div></section>` : ""}
          ${g.papers ? `<section class="card">${cardHead("Dive computer, cards and boat")}${g.papers}</section>` : ""}
        </div>
        <aside class="col-side">
          ${site?.lat != null ? `<section class="card">${cardHead("Location", shared ? null : [`/sites/${enc(site.slug)}`, "Site"])}<div class="map is-small" id="locator"></div><p class="fix">${coords(site.lat, site.lng)}${site.coords_approx ? " (approximate)" : ""}</p></section>` : ""}
          ${details(d, shared)}
          ${g.logbook ? `<section class="card">${cardHead("Original entry")}${g.logbook}</section>` : ""}
        </aside>
      </div>
      ${shared ? "" : `<nav class="pager" aria-label="Neighbouring dives">
        ${d.prev ? `<a rel="prev" href="/dives/${enc(d.prev)}">${icon("left")}Earlier dive</a>` : "<span></span>"}
        ${d.next ? `<a rel="next" href="/dives/${enc(d.next)}">Later dive${icon("right")}</a>` : "<span></span>"}
      </nav>`}
    </article>`,
    mount() {
      if (site?.lat != null) chart = new Chart($("#locator"), locatorOpts(site));
      if (shared && site) for (const a of $$("#locator a")) a.removeAttribute("href"); // the site page is private
      lightboxFor(g.images);
      $("#share")?.addEventListener("click", () => openShare(d));
      const box = $("#profile");
      if (box) {
        let last = 0;
        const fitProfile = () => {
          const w = Math.round(box.clientWidth);
          if (!w || w === last) return;
          last = w;
          box.innerHTML = profileSVG(d.profile, { w, h: Math.round(Math.min(Math.max(w * 0.38, 180), 260)) });
        };
        fitProfile();
        new ResizeObserver(fitProfile).observe(box);
      }
    },
  };
};

views.sites = async () => {
  const sites = await api("sites");
  const dived = sites.filter((s) => s.dive_count > 0);
  const row = (s) => `<li><a class="site-row" href="/sites/${enc(s.slug)}">
    <span class="sr-ic">${icon("pin")}</span>
    <span class="dr-main"><span class="dr-title">${esc(s.name)}</span><span class="dr-site">${esc([s.region, s.country].filter(Boolean).join(", "))}</span></span>
    <span class="dr-stats"><span>${s.dive_count || s.snorkel_count ? outings(s.dive_count, s.snorkel_count) : "Not dived yet"}</span>${has(s.deepest) ? `<span class="wide">${unit(s.deepest, "m")} deepest</span>` : ""}${has(s.last_dived) ? `<span class="wide">${fmtDate(s.last_dived)}</span>` : ""}</span>
    ${icon("right", "chev")}
  </a></li>`;
  return {
    title: "Sites", nav: "sites",
    html: `<div class="page">
      <header class="page-head"><h1>Sites</h1><p class="sub">${sites.length ? `${plural(dived.length, "site")} dived in ${plural(new Set(dived.map((s) => s.country).filter(Boolean)).size, "country", "countries")}` : "No sites yet"}</p></header>
      ${sites.length ? `<section class="card map-card"><div class="map-wrap"><div id="chart" class="map"></div>${mapTools}</div></section>
      <section class="card flush"><ul class="dive-list">${sites.map(row).join("")}</ul></section>` : `<section class="card">${emptyState("pin", "No sites yet", "A site is added the first time a dive names it.")}</section>`}
    </div>`,
    mount() {
      if (!sites.length) return;
      chart = new Chart($("#chart"), { sites });
      bindMapTools(chart);
    },
  };
};

views.site = async (m) => {
  const s = await api("sites/" + enc(m[1]));
  const extra = Object.entries(s.extra || {}).filter(([, v]) => has(v));
  const facts = [...(s.aliases?.length ? [["Also called", esc(s.aliases.join(", "))]] : []), ...extra.map(([k, v]) => [esc(humanKey(k)), esc(humanVal(v))])];
  return {
    title: s.name, nav: "sites",
    html: `<article class="page">
      ${backLink("/sites", "All sites")}
      <header class="detail-head">
        ${s.demo ? `<p class="badges">${sampleBadge}</p>` : ""}
        <h1>${esc(s.name)}</h1>
        <p class="meta">${[s.region, s.country].filter(Boolean).length ? `<span>${icon("globe")}${esc([s.region, s.country].filter(Boolean).join(", "))}</span>` : ""}${s.lat != null ? `<span>${icon("pin")}<span>${coords(s.lat, s.lng)}${s.coords_approx ? " (approximate)" : ""}</span></span>` : ""}</p>
      </header>
      ${statTiles([
        { icon: "book", label: "Dives here", value: s.dives.filter((d) => !isSnorkel(d)).length || "" },
        { icon: "fish", label: "Snorkelling trips", value: s.dives.filter(isSnorkel).length || "" },
        { icon: "depth", label: "Deepest", value: unit(s.deepest, "m") },
        { icon: "fish", label: "Species seen", value: s.species?.length || "" },
        { icon: "cal", label: "Last visit", value: fmtDate(s.last_dived) },
      ])}
      <div class="detail-grid">
        <div class="col-main">
          ${has(s.description) || facts.length ? `<section class="card">${cardHead("About this site")}${has(s.description) ? `<div class="notes"><p>${esc(s.description)}</p></div>` : ""}${facts.length ? `<dl class="kv">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>` : ""}</section>` : ""}
          <section class="card flush">${cardHead(s.dives.some(isSnorkel) ? "Logbook" : "Dives here", null, s.dives.length)}${s.dives.length ? diveList(s.dives) : emptyState("book", "Not dived yet", "")}</section>
          ${s.species?.length ? `<section class="card">${cardHead("Seen here", null, s.species.length)}${speciesTiles(s.species)}</section>` : ""}
        </div>
        <aside class="col-side">
          ${s.lat != null ? `<section class="card">${cardHead("Location")}<div class="map is-small" id="locator"></div></section>` : ""}
        </aside>
      </div>
    </article>`,
    mount() {
      if (s.lat != null) chart = new Chart($("#locator"), locatorOpts(s));
    },
  };
};

views.speciesIndex = async () => {
  const list = await api("species");
  const seen = list.filter((s) => s.seen_count > 0), rest = list.filter((s) => !s.seen_count).sort((a, b) => a.common.localeCompare(b.common));
  const counts = new Map();
  for (const s of seen) counts.set(s.group || "Other", (counts.get(s.group || "Other") || 0) + 1);
  const groups = [...counts].sort((a, b) => b[1] - a[1]);
  return {
    title: "Species", nav: "species",
    html: `<div class="page">
      <header class="page-head"><h1>Species</h1><p class="sub">${seen.length ? `${plural(seen.length, "species", "species")} seen so far` : "No species seen yet"}</p></header>
      ${seen.length ? `<div class="toolbar">
        <label class="search">${icon("search")}<span class="vh">Search species</span><input type="search" id="q" placeholder="Search by name" autocomplete="off" spellcheck="false"></label>
        ${groups.length > 1 ? `<div class="chips" role="group" aria-label="Filter by group"><button type="button" class="chip" data-group="" aria-pressed="true">All</button>${groups.map(([name, n]) => `<button type="button" class="chip" data-group="${esc(name)}" aria-pressed="false">${esc(name)} <span>${n}</span></button>`).join("")}</div>` : ""}
      </div>
      <section class="card" id="seen">${speciesTiles(seen)}</section>
      <div class="card" id="none" hidden>${emptyState("search", "No species match", "Try another name or group.")}</div>`
      : `<section class="card">${emptyState("fish", "No species seen yet", "Name a fish in a dive's notes and it appears here.")}</section>`}
      ${rest.length ? `<details class="card more"><summary>In the catalogue, not seen yet <span class="count">${rest.length}</span></summary><ul class="unseen">${rest.map((s) => `<li><a href="/species/${enc(s.slug)}">${esc(s.common)}</a></li>`).join("")}</ul></details>` : ""}
    </div>`,
    mount() {
      const input = $("#q");
      if (!input) return;
      let group = "";
      const apply = () => {
        const terms = input.value.toLowerCase().split(/\s+/).filter(Boolean);
        let shown = 0;
        for (const li of $$("#seen li[data-text]")) {
          const ok = (!group || li.dataset.group === group) && terms.every((t) => li.dataset.text.includes(t));
          li.hidden = !ok;
          if (ok) shown++;
        }
        $("#seen").hidden = !shown;
        $("#none").hidden = shown > 0;
        for (const c of $$(".chip[data-group]")) c.setAttribute("aria-pressed", String(c.dataset.group === group));
      };
      input.addEventListener("input", apply);
      $(".chips")?.addEventListener("click", (e) => {
        const c = e.target.closest(".chip");
        if (!c) return;
        group = c.dataset.group;
        apply();
      });
    },
  };
};

views.species = async (m) => {
  const s = await api("species/" + enc(m[1]));
  const g = gallery(s.media || []);
  const big = s.image || s.thumb;
  const dives = s.dives.map((d) => ({ ref: d.ref, number: d.number, demo: d.demo, activity: d.activity, date: d.date, title: d.title, max_depth_m: d.max_depth_m, site: d.site_name ? { name: d.site_name, country: d.country } : null }));
  const wiki = s.wiki_url ? `<a href="${esc(s.wiki_url)}" rel="noopener">Wikipedia</a>` : "Wikipedia";
  return {
    title: s.common, nav: "species",
    html: `<article class="page">
      ${backLink("/species", "All species")}
      <header class="detail-head">
        ${s.group ? `<p class="badges"><span class="badge">${esc(s.group)}</span>${s.needs_review ? `<span class="badge is-sample">Identification to confirm</span>` : ""}</p>` : ""}
        <h1>${esc(s.common)}</h1>
        <p class="meta">${[s.scientific ? `<i>${esc(s.scientific)}</i>` : "", esc(s.family)].filter(Boolean).map((x) => `<span>${x}</span>`).join("")}</p>
      </header>
      <div class="detail-grid is-species">
        <figure class="card sp-photo">
          ${big ? `<img src="${esc(big)}" alt="${esc(s.common)}" decoding="async"><figcaption>Photo from ${wiki}</figcaption>` : `${emptyState("fish", "No photo yet", "")}`}
        </figure>
        <div class="col-main">
          <section class="card">${cardHead("About")}
            <div class="notes">
              ${has(s.description) ? `<p>${esc(s.description)}</p>` : ""}
              ${has(s.summary) ? `<p>${esc(s.summary)}</p><p class="muted small">Text from ${wiki}.</p>` : has(s.description) ? "" : `<p class="muted">No description yet.</p>`}
              ${s.aliases?.length ? `<p class="muted small">Also written as ${esc(s.aliases.join(", "))}.</p>` : ""}
            </div>
          </section>
        </div>
      </div>
      <section class="card flush">${cardHead("Seen on", dives.length ? [`/dives?species=${enc(s.slug)}`, "In the logbook"] : null, countOutings(dives))}
        ${dives.length ? diveList(dives) : emptyState("book", "Not seen yet", "It will appear here the first time a dive mentions it.")}
      </section>
      ${g.pics ? `<section class="card">${cardHead("My photos")}${g.pics}</section>` : ""}
    </article>`,
    mount() { lightboxFor(g.images); },
  };
};

views.totals = async () => {
  const [stats, all, species] = await Promise.all([api("stats"), api("dives"), api("species")]);
  const dives = all.filter((d) => !isSnorkel(d)); // every total, record and chart here is dives only
  if (!dives.length) return { title: "Stats", nav: "totals", html: `<div class="page"><header class="page-head"><h1>Stats</h1><p class="sub">Nothing to add up yet</p></header><section class="card">${emptyState("book", "No dives logged yet", "Stats appear after the first dive.")}</section></div>` };
  const group = (key) => {
    const m = new Map();
    for (const d of dives) for (const k of [].concat(key(d) ?? [])) if (has(k)) m.set(k, (m.get(k) || 0) + 1);
    return [...m];
  };
  const bars = (title, rows, href) => {
    if (!rows.length) return "";
    const max = Math.max(...rows.map((r) => r[1]));
    return `<section class="card">${cardHead(title)}<ul class="bars">${rows.map(([label, n]) => {
      const inner = `<span class="bar-label">${esc(label)}</span><span class="bar-track"><span style="--v:${(n / max).toFixed(4)}"></span></span><span class="bar-n">${n}</span>`;
      const h = href?.(label);
      return `<li>${h ? `<a class="bar-row" href="${h}">${inner}</a>` : `<div class="bar-row">${inner}</div>`}</li>`;
    }).join("")}</ul></section>`;
  };
  const bands = [[0, 10], [10, 18], [18, 30], [30, 40], [40, Infinity]];
  const byDepth = bands.map(([a, b]) => [b === Infinity ? `Deeper than ${a} m` : `${a} to ${b} m`, dives.filter((d) => has(d.max_depth_m) && d.max_depth_m > a && d.max_depth_m <= b).length]).filter((r) => r[1]);
  const desc = (a, b) => b[1] - a[1];
  const find = (ref) => dives.find((d) => d.ref === ref);
  const pick = (cmp, f) => dives.filter((d) => has(f(d))).sort(cmp)[0];
  const coldest = pick((a, b) => a.water_temp_c - b.water_temp_c, (d) => d.water_temp_c);
  const warmest = pick((a, b) => b.water_temp_c - a.water_temp_c, (d) => d.water_temp_c);
  const clearest = pick((a, b) => b.visibility_m - a.visibility_m, (d) => d.visibility_m);
  const deepest = find(stats.deepest_ref), longest = find(stats.longest_ref);
  const rec = (ic, label, value, d) => ({ icon: ic, label, value, note: d ? esc(diveName(d)) : "", href: d ? diveHref(d) : "" });
  const top = species.filter((s) => s.seen_count > 0).slice(0, 8);
  const topMax = top[0]?.seen_count || 1;
  return {
    title: "Stats", nav: "totals",
    html: `<div class="page">
      <header class="page-head"><h1>Stats</h1><p class="sub">${plural(stats.dives, "dive")}, ${fmtDate(stats.first_date)} to ${fmtDate(stats.last_date)}${stats.showing_samples ? " (sample data)" : ""}${stats.snorkels ? `. ${snorkels(stats.snorkels).replace(/^./, (c) => c.toUpperCase())} not counted` : ""}</p></header>
      ${statTiles([
        { icon: "book", label: "Dives", value: stats.dives, href: "/dives" },
        { icon: "clock", label: "Time under water", value: hours(stats.minutes), note: `${n1(stats.minutes / stats.dives)} min on average` },
        { icon: "pin", label: "Sites", value: stats.sites, note: `in ${plural(stats.countries, "country", "countries")}`, href: "/sites" },
        { icon: "fish", label: "Species seen", value: stats.species, href: "/species" },
      ])}
      <h2 class="section-title">Records</h2>
      ${statTiles([
        rec("depth", "Deepest", unit(stats.deepest, "m"), deepest),
        rec("clock", "Longest", unit(stats.longest, "min"), longest),
        rec("temp", "Coldest water", unit(coldest?.water_temp_c, "°C"), coldest),
        rec("temp", "Warmest water", unit(warmest?.water_temp_c, "°C"), warmest),
        rec("eye", "Best visibility", unit(clearest?.visibility_m, "m"), clearest),
      ])}
      <h2 class="section-title">Breakdown</h2>
      <div class="two-col">
        ${bars("By year", group((d) => year(d.date)).sort((a, b) => b[0].localeCompare(a[0])), (y) => `/dives?year=${enc(y)}`)}
        ${bars("By depth", byDepth)}
        ${bars("By country", group((d) => d.site?.country).sort(desc), (c) => `/dives?q=${enc(c)}`)}
        ${bars("By buddy", group((d) => people(d.buddy)).sort(desc), (b) => `/dives?q=${enc(b)}`)}
        ${bars("By gas", group((d) => d.gas).sort(desc), (x) => `/dives?q=${enc(x)}`)}
        ${top.length ? `<section class="card">${cardHead("Most often seen", ["/species", "All species"])}<ul class="bars">${top.map((s) => `<li><a class="bar-row" href="/species/${enc(s.slug)}"><span class="bar-label">${esc(s.common)}</span><span class="bar-track"><span style="--v:${(s.seen_count / topMax).toFixed(4)}"></span></span><span class="bar-n">${s.seen_count}</span></a></li>`).join("")}</ul></section>` : ""}
      </div>
    </div>`,
  };
};

views.agent = async () => {
  const o = location.origin;
  return {
    title: "How entries are made",
    html: `<article class="page is-narrow">
      <header class="page-head"><h1>How entries are made</h1><p class="sub">Nothing in this diary is typed into a form</p></header>
      <section class="card"><div class="notes">
        <p>After a dive you talk to an agent: what happened, what you saw, plus photos of the dive computer, the boat and the fish. The agent reads the numbers off the pictures, writes the entry and uploads the media. To correct something, just say what should change.</p>
        <p>Any species named in the notes becomes a link to its page. The map, the species list and the stats are all built from what was written.</p>
      </div></section>
      <section class="card">${cardHead("Connecting an agent")}
        <div class="notes"><p>The diary speaks the Model Context Protocol. The diary is private, so an agent needs the owner's key.</p></div>
        <dl class="kv">
          <div><dt>MCP server</dt><dd><code>${esc(o)}/mcp</code></dd></div>
          <div><dt>REST guide</dt><dd><a href="/api/schema"><code>${esc(o)}/api/schema</code></a></dd></div>
          <div><dt>Authorisation</dt><dd><code>Authorization: Bearer &lt;key&gt;</code></dd></div>
        </dl>
        <div class="notes"><p>In Claude Code, for example:</p></div>
        <pre><code>claude mcp add --transport http dive-diary ${esc(o)}/mcp \\
  --header "Authorization: Bearer $DIARY_API_KEY"</code></pre>
      </section>
    </article>`,
  };
};

// ------------------------------------------------------------------ species hover card

let pageCat = null; // set by a shared page, which carries its own species
const card = $("#sp-card");
let cardFor = null;
async function showCard(a) {
  cardFor = a;
  const cat = pageCat || (await catalog().catch(() => null));
  const s = cat?.bySlug.get(a.dataset.sp);
  if (!s || cardFor !== a) return;
  card.innerHTML = `${s.thumb ? `<img src="${esc(s.thumb)}" alt="">` : ""}<span class="sp-card-text"><b>${esc(s.common)}</b>${s.scientific ? `<i>${esc(s.scientific)}</i>` : ""}${s.seen_count ? `<small>Seen ${plural(s.seen_count, "time")}</small>` : ""}</span>`;
  card.hidden = false;
  const r = a.getBoundingClientRect(), cw = card.offsetWidth, ch = card.offsetHeight;
  const x = Math.min(Math.max(r.left + r.width / 2 - cw / 2, 12), innerWidth - cw - 12);
  const above = r.top > ch + 24;
  card.style.left = `${x + scrollX}px`;
  card.style.top = `${(above ? r.top - ch - 10 : r.bottom + 10) + scrollY}px`;
}
const hideCard = () => { cardFor = null; card.hidden = true; };
document.addEventListener("pointerover", (e) => { const a = e.target.closest?.("a[data-sp]"); if (a && e.pointerType !== "touch") showCard(a); });
document.addEventListener("pointerout", (e) => { if (e.target.closest?.("a[data-sp]")) hideCard(); });
document.addEventListener("focusin", (e) => { const a = e.target.closest?.("a[data-sp]"); a ? showCard(a) : hideCard(); });
addEventListener("scroll", hideCard, { passive: true });

// ------------------------------------------------------------------ lightbox

const lb = $("#lightbox");
let lbItems = [], lbAt = 0;
function lbShow(i) {
  lbAt = (i + lbItems.length) % lbItems.length;
  const m = lbItems[lbAt];
  $(".lb-stage", lb).innerHTML = `<img src="${esc(m.url)}" alt="${esc(m.caption || "")}">`;
  $("figcaption", lb).innerHTML = [m.caption ? esc(m.caption) : "", m.species ? `<a href="/species/${enc(m.species.slug)}">${esc(m.species.common)}</a>` : ""].filter(Boolean).join(" · ");
  $(".lb-count", lb).textContent = lbItems.length > 1 ? `${lbAt + 1} of ${lbItems.length}` : "";
  const dl = $("[data-lb=download]", lb);
  dl.hidden = !m.download;
  if (m.download) dl.href = m.download;
  for (const b of $$("[data-lb=prev],[data-lb=next]", lb)) b.hidden = lbItems.length < 2;
}
function lightboxFor(images) {
  lbItems = images;
  for (const b of $$("[data-lb-i]", main)) b.addEventListener("click", () => { lbShow(Number(b.dataset.lbI)); lb.showModal(); });
}
lb.addEventListener("click", (e) => {
  const b = e.target.closest("[data-lb]");
  if (b?.dataset.lb === "close" || e.target === lb) lb.close();
  else if (b?.dataset.lb === "prev") lbShow(lbAt - 1);
  else if (b?.dataset.lb === "next") lbShow(lbAt + 1);
  else if (e.target.closest("a:not([download])")) lb.close();
});
lb.addEventListener("keydown", (e) => {
  if (lbItems.length < 2) return;
  if (e.key === "ArrowLeft") lbShow(lbAt - 1);
  if (e.key === "ArrowRight") lbShow(lbAt + 1);
});

// ------------------------------------------------------------------ sign-in and account

let googleP = null;
const loadGoogle = () => (googleP ??= new Promise((ok, no) => {
  const el = document.createElement("script");
  el.src = "https://accounts.google.com/gsi/client";
  el.onload = () => ok(window.google.accounts.id);
  el.onerror = () => { googleP = null; el.remove(); no(new Error("blocked")); };
  document.head.append(el);
}));

function signInView(me) {
  const ready = !!me.google_client_id;
  return {
    title: "Sign in",
    html: `<div class="page is-narrow"><section class="card signin">
      ${emptyState("lock", "This dive diary is private", ready ? "Sign in with a Google account that has access." : "Google sign-in is not set up yet.")}
      <div id="gbtn" class="gbtn"></div>
      <p class="signin-msg" role="alert"></p>
    </section></div>`,
    async mount() {
      if (!ready) return;
      const say = (t) => { const p = $(".signin-msg"); if (p) p.textContent = t; };
      try {
        const gid = await loadGoogle();
        gid.initialize({
          client_id: me.google_client_id,
          callback: async ({ credential }) => {
            say("");
            try {
              await api("auth/google", "POST", { credential });
              meP = null; catalogP = null;
              render();
            } catch (e) { say(e.message); }
          },
        });
        const box = $("#gbtn");
        if (box) gid.renderButton(box, { theme: "outline", size: "large", shape: "pill", text: "signin_with", width: 260 });
      } catch { say("The Google button could not load. Check the connection or an ad blocker, then reload the page."); }
    },
  };
}

/** Opened from a one-time link. It is spent by the button, not by opening the page, so link previews cannot use it up. */
views.signin = async (m) => ({
  title: "Sign in",
  html: `<div class="page is-narrow"><section class="card signin">${emptyState("lock", "Open your dive diary", "This link signs you in on this device. It works once.")}
    <p class="empty-actions"><button type="button" class="btn" id="redeem">Sign in</button></p><p class="signin-msg" role="alert"></p></section></div>`,
  mount() {
    $("#redeem").addEventListener("click", async () => {
      try {
        await api("auth/link", "POST", { token: m[1] });
        meP = null; catalogP = null;
        history.replaceState({}, "", "/");
        render();
      } catch (e) { $(".signin-msg").textContent = e.message; }
    });
  },
});

function showAccount(me) {
  const box = $("#account");
  box.hidden = !me?.email;
  if (!me?.email) return;
  box.open = false;
  $("summary", box).textContent = me.email[0].toUpperCase();
  $(".account-mail", box).textContent = me.email;
}
$("#signout").addEventListener("click", async () => {
  await api("auth/logout", "POST").catch(() => {});
  meP = null; catalogP = null;
  render();
});
document.addEventListener("click", (e) => { const box = $("#account"); if (box.open && !box.contains(e.target)) box.open = false; });

// ------------------------------------------------------------------ share dialog

const shareBox = $("#sharebox");
let shareDive = null;
const shareMsg = (t) => ($(".share-msg", shareBox).textContent = t);
async function openShare(d) {
  shareDive = d;
  shareMsg("");
  $("#share-url").value = d.share_url || "";
  $("#share-send").hidden = !navigator.share;
  shareBox.classList.toggle("is-busy", !d.share_url);
  shareBox.showModal();
  if (d.share_url) return;
  try {
    d.share_url = (await api(`dives/${enc(d.ref)}/share`, "POST")).share_url;
    $("#share-url").value = d.share_url;
    const label = $("#share span"); if (label) label.textContent = "Shared";
    shareBox.classList.remove("is-busy");
  } catch (e) { shareMsg(`The link could not be made: ${e.message}`); }
}
$("#share-copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(shareDive.share_url); shareMsg("Link copied."); }
  catch { $("#share-url").select(); shareMsg("Press copy on your keyboard to copy the link."); }
});
$("#share-send").addEventListener("click", () => navigator.share({ title: diveName(shareDive), url: shareDive.share_url }).catch(() => {}));
$("#share-stop").addEventListener("click", async () => {
  try {
    await api(`dives/${enc(shareDive.ref)}/share`, "DELETE");
    shareDive.share_url = null;
    const label = $("#share span"); if (label) label.textContent = "Share";
    shareBox.close();
  } catch (e) { shareMsg(`Sharing could not be switched off: ${e.message}`); }
});
shareBox.addEventListener("click", (e) => { if (e.target === shareBox || e.target.closest("[data-close]")) shareBox.close(); });

// ------------------------------------------------------------------ router

const routes = [
  [/^\/$/, "home"],
  [/^\/dives\/?$/, "dives"],
  [/^\/dives\/([^/]+)\/?$/, "dive"],
  [/^\/sites\/?$/, "sites"],
  [/^\/sites\/([^/]+)\/?$/, "site"],
  [/^\/species\/?$/, "speciesIndex"],
  [/^\/species\/([^/]+)\/?$/, "species"],
  [/^\/totals\/?$/, "totals"],
  [/^\/agent\/?$/, "agent"],
  [/^\/s\/([^/]+)\/?$/, "shared"],
  [/^\/signin\/([^/]+)\/?$/, "signin"],
];

let navSeq = 0;
async function render(focus = true) {
  const seq = ++navSeq;
  const url = new URL(location.href);
  hideCard();
  if (lb.open) lb.close();
  if (shareBox.open) shareBox.close();
  let view, me = null;
  try {
    const hit = routes.map(([re, name]) => [url.pathname.match(re), name]).find(([m]) => m);
    if (!hit) throw Object.assign(new Error("not found"), { status: 404 });
    pageCat = null;
    me = await whoami();
    const open = hit[1] === "shared" || hit[1] === "signin" || me.role !== "anonymous";
    view = open ? await views[hit[1]](hit[0].map((x, i) => (i ? decodeURIComponent(x) : x)), url) : signInView(me);
  } catch (e) {
    const missing = e.status === 404;
    const deadLink = missing && /^\/s\//.test(url.pathname);
    if (e.status === 401) { meP = null; me = await whoami().catch(() => null); }
    view = e.status === 401 && me ? signInView(me) : deadLink ? {
      title: "Link not active", shared: true,
      html: `<div class="page is-narrow"><section class="card">${emptyState("lock", "This link is not active", "It may have been switched off. Ask the person who sent it for a new one.")}</section></div>`,
    } : {
      title: missing ? "Page not found" : "Something went wrong",
      html: `<div class="page is-narrow"><section class="card">${emptyState("info", missing ? "Page not found" : "The diary could not be loaded", missing ? "Nothing is logged at this address." : esc(e.message || "Please try again."))}<p class="empty-actions"><a class="btn" href="/">Back to the overview</a>${missing ? "" : `<a class="btn is-ghost" href="${esc(url.pathname + url.search)}">Try again</a>`}</p></section></div>`,
    };
  }
  if (seq !== navSeq) return;
  const swap = () => {
    chart?.destroy();
    chart = null;
    main.innerHTML = view.html;
    const inside = !!me && me.role !== "anonymous";
    document.body.classList.toggle("is-guest", !inside);
    showAccount(me);
    document.title = view.title === "Dive Diary" ? view.title : `${view.title} · Dive Diary`;
    for (const a of $$(".mainnav a")) a.dataset.nav === view.nav ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
    view.mount?.();
    if (focus) { scrollTo(0, 0); main.focus({ preventScroll: true }); }
  };
  if (document.startViewTransition && focus && !matchMedia("(prefers-reduced-motion: reduce)").matches) document.startViewTransition(swap);
  else swap();
}

document.addEventListener("click", (e) => {
  if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest?.("a[href]");
  if (!a || a.target || a.hasAttribute("download")) return;
  const u = new URL(a.href, location.href);
  if (u.origin !== location.origin || /^\/(api|media|mcp|upload)\//.test(u.pathname)) return;
  e.preventDefault();
  if (u.href !== location.href) history.pushState({}, "", u);
  render();
});
addEventListener("popstate", () => render());
render(false);
