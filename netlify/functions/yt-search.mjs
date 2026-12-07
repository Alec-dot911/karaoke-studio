// Recherche YouTube officielle (YouTube Data API v3), appelée par l'app via /api/yt-search?q=...
// - La clé reste secrète : variable d'environnement YT_KEY dans Netlify, jamais dans le navigateur.
// - Cache 30 jours maximum (règles développeur YouTube) : on ne garde que l'ID, le titre, la chaîne et la durée.
// - Limite par visiteur pour qu'une seule personne ne vide pas le quota du jour (~100 recherches).
import { getStore } from "@netlify/blobs";

const DAY = 864e5;
const CACHE_DAYS = 30;
const LIMIT_PER_VISITOR = 20; // recherches nouvelles (hors cache) par visiteur et par jour

const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });

export const normQ = (q) =>
  String(q || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().slice(0, 120);

// "PT3M27S" -> 207
export const isoDur = (s) => {
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(s || "");
  return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
};

const unent = (s) =>
  String(s || "").replace(/&(amp|quot|#39|lt|gt);/g, (_, e) => ({ amp: "&", quot: '"', "#39": "'", lt: "<", gt: ">" })[e]);

async function hashVisitor(ip, day) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(day + "|" + ip));
  return Buffer.from(d).toString("hex").slice(0, 24); // on ne stocke jamais l'adresse IP en clair
}

// Logique testable sans Netlify : stores et fetch sont injectés.
export async function search({ q, ip, key, cache, limits, fetchFn = fetch, now = Date.now() }) {
  const k = normQ(q);
  if (!k) return json({ error: "q manquant" }, 400);

  const hit = await cache.get(k, { type: "json" }).catch(() => null);
  if (hit && now - hit.at < CACHE_DAYS * DAY) return json({ items: hit.items, source: "cache" });

  if (!key) return json({ error: "cle_absente" }, 503);

  const day = new Date(now).toISOString().slice(0, 10);
  const vk = day + "/" + (await hashVisitor(ip || "?", day));
  const used = (await limits.get(vk, { type: "json" }).catch(() => 0)) || 0;
  if (used >= LIMIT_PER_VISITOR) return json({ error: "limite" }, 429);
  await limits.setJSON(vk, used + 1);

  const api = "https://www.googleapis.com/youtube/v3/";
  const r = await fetchFn(
    api + "search?part=snippet&type=video&videoEmbeddable=true&maxResults=10&q=" + encodeURIComponent(q) + "&key=" + key
  );
  if (!r.ok) return json({ error: r.status === 403 ? "quota" : "youtube_" + r.status }, 503);
  const s = await r.json();
  const items = (s.items || [])
    .filter((x) => x.id && x.id.videoId)
    .map((x) => ({ id: x.id.videoId, t: unent(x.snippet.title), a: unent(x.snippet.channelTitle), d: 0 }));

  // durées (1 unité de quota pour 10 vidéos) : aident à choisir la bonne version
  if (items.length) {
    const v = await fetchFn(api + "videos?part=contentDetails&id=" + items.map((x) => x.id).join(",") + "&key=" + key).catch(() => null);
    if (v && v.ok) {
      const d = Object.fromEntries(((await v.json()).items || []).map((x) => [x.id, isoDur(x.contentDetails?.duration)]));
      items.forEach((x) => (x.d = d[x.id] || 0));
    }
  }

  await cache.setJSON(k, { at: now, items });
  return json({ items, source: "api" });
}

export default async (req, context) => {
  const q = new URL(req.url).searchParams.get("q");
  return search({
    q,
    ip: context.ip,
    key: process.env.YT_KEY,
    cache: getStore("yt-search"),
    limits: getStore("yt-limits"),
  });
};

export const config = { path: "/api/yt-search" };
