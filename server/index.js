import http from "http";
import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { handleAuth } from "./auth.js";
import { setActivity } from "./presence.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const WWW = path.join(ROOT, "client", "www");

function loadEnvFile() {
  const envPath = path.join(ROOT, ".env");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
    const text = line.trim();
    if (!text || text.startsWith("#")) continue;
    const i = text.indexOf("=");
    if (i < 1) continue;
    const key = text.slice(0, i).trim();
    let val = text.slice(i + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] == null) process.env[key] = val;
  }
}
loadEnvFile();

const PORT = Number(process.env.PORT || 3000);
const LRCLIB = "https://lrclib.net";
const ITUNES = "https://itunes.apple.com";
const CLIENT_UA = "MonochromePlayer/1.0 (local-player)";
const BROWSER_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36";
const AUDIUS_APP = "Monochrome";
const dynamicCoverHosts = new Set();

const youtubeVideoSearchCache = new Map();
const resolveCache = new Map();
const browseCache = { data: null, at: 0 };
const lyricsCache = new Map();
const genreProbeCache = new Map();

const GENRES = [
  { id: "music", name: "Music", color: "#d81b60", query: "top hits" },
  { id: "new", name: "New Releases", color: "#5a7a14", query: "new music" },
  { id: "pop", name: "Pop", color: "#4a8aa3", query: "pop hits" },
  { id: "hiphop", name: "Hip-Hop", color: "#4a6d7c", query: "hip hop" },
  { id: "rock", name: "Rock", color: "#b71c1c", query: "rock hits" },
  { id: "rnb", name: "R&B", color: "#6a1b9a", query: "r&b soul" },
  { id: "electronic", name: "Electronic", color: "#1565c0", query: "electronic dance" },
  { id: "indie", name: "Indie", color: "#37474f", query: "indie" },
  { id: "latin", name: "Latin", color: "#ef6c00", query: "latin hits" },
  { id: "reggaeton", name: "Reguetón", color: "#c2185b", query: "reggaeton" },
  { id: "bachata", name: "Bachata", color: "#ad1457", query: "bachata" },
  { id: "dembow", name: "Dembow", color: "#2e7d32", query: "dembow" },
  { id: "kpop", name: "K-Pop", color: "#ec407a", query: "k-pop" },
  { id: "country", name: "Country", color: "#8d6e63", query: "country" },
  { id: "metal", name: "Metal", color: "#263238", query: "metal" },
  { id: "jazz", name: "Jazz", color: "#455a64", query: "jazz" },
  { id: "classical", name: "Classical", color: "#5d4037", query: "classical" },
  { id: "chill", name: "Chill", color: "#0277bd", query: "lofi chill" },
  { id: "workout", name: "Workout", color: "#e53935", query: "workout" },
  { id: "romance", name: "Romance", color: "#ad1457", query: "love songs" },
  { id: "party", name: "Party", color: "#f9a825", query: "party hits" },
  { id: "reggae", name: "Reggae", color: "#2e7d32", query: "reggae" },
];

async function mapPool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  const worker = async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}

const COVER_HOSTS = [
  "mzstatic.com",
  "is1-ssl.mzstatic.com",
  "i.ytimg.com",
  "yt3.googleusercontent.com",
  "lh3.googleusercontent.com",
  "images.genius.com",
];

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
};

function send(res, status, body, headers = {}) {
  const data = typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Type": typeof body === "object" && !Buffer.isBuffer(body) ? "application/json" : "text/plain",
    ...headers,
  });
  res.end(data);
}

function json(res, status, obj) {
  send(res, status, obj, { "Content-Type": "application/json; charset=utf-8" });
}

function parseUrl(req) {
  return new URL(req.url, `http://${req.headers.host || "localhost"}`);
}

function isVideoId(id) {
  return typeof id === "string" && /^[\w-]{11}$/.test(id);
}

function resolveYtDlpPath() {
  const candidates = [
    process.env.YT_DLP_PATH,
    path.join(ROOT, "yt-dlp.exe"),
    path.join(ROOT, "bin", "yt-dlp"),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp";
}

function runYtDlpSearch(query) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      resolveYtDlpPath(),
      [
        "--quiet",
        "--no-warnings",
        "--flat-playlist",
        "--dump-single-json",
        "--playlist-end",
        "20",
        `ytsearch20:${query}`,
      ],
      { windowsHide: true }
    );
    const chunks = [];
    let size = 0;
    let stderr = "";
    let settled = false;
    const finish = (error, videos) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(videos);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(new Error("YouTube search timed out"));
    }, 30000);
    child.stdout.on("data", (chunk) => {
      size += chunk.length;
      if (size > 8 * 1024 * 1024) {
        child.kill();
        finish(new Error("YouTube search response was too large"));
        return;
      }
      chunks.push(chunk);
    });
    child.stderr.on("data", (chunk) => {
      if (stderr.length < 4000) stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => finish(error));
    child.on("close", (code) => {
      if (code !== 0) {
        const detail = stderr.replace(/[\r\n\t]+/g, " ").trim().slice(-220);
        finish(new Error(`YouTube search failed${detail ? `: ${detail}` : ""}`));
        return;
      }
      try {
        const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        const videos = (payload.entries || [])
          .filter((entry) => isVideoId(entry.id))
          .map((entry) => ({
            id: entry.id,
            title: String(entry.title || "Video de YouTube").slice(0, 240),
            channel: String(entry.uploader || entry.channel || entry.creator || "YouTube").slice(0, 120),
            duration: Number(entry.duration) || 0,
            thumbnail: `https://i.ytimg.com/vi/${entry.id}/hqdefault.jpg`,
          }));
        finish(null, videos);
      } catch {
        finish(new Error("YouTube returned an invalid search response"));
      }
    });
  });
}

function parseDuration(text) {
  const parts = String(text || "").split(":").map(Number);
  if (!parts.length || parts.some((n) => !Number.isFinite(n))) return 0;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

// Búsqueda directa en YouTube (misma idea que NexusMusic): sin yt-dlp ni binarios.
async function runInnertubeSearch(query) {
  const res = await fetch("https://www.youtube.com/youtubei/v1/search?prettyPrint=false", {
    method: "POST",
    signal: AbortSignal.timeout(15000),
    headers: { "Content-Type": "application/json", "User-Agent": BROWSER_UA },
    body: JSON.stringify({
      context: { client: { clientName: "WEB", clientVersion: "2.20250101.00.00", hl: "es" } },
      query,
      params: "EgIQAQ%3D%3D",
    }),
  });
  if (!res.ok) throw new Error(`youtube_${res.status}`);
  const data = await res.json();
  const sections =
    data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
  const videos = [];
  for (const sec of sections) {
    for (const item of sec?.itemSectionRenderer?.contents || []) {
      const v = item.videoRenderer;
      if (!v || !isVideoId(v.videoId)) continue;
      videos.push({
        id: v.videoId,
        title: String(v.title?.runs?.[0]?.text || "Video de YouTube").slice(0, 240),
        channel: String(v.ownerText?.runs?.[0]?.text || "YouTube").replace(/ - Topic$/, "").slice(0, 120),
        duration: parseDuration(v.lengthText?.simpleText),
        thumbnail: `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
      });
    }
  }
  if (!videos.length) throw new Error("youtube_empty");
  return videos.slice(0, 20);
}

async function searchYoutubeVideos(query) {
  const key = query.toLocaleLowerCase();
  const hit = youtubeVideoSearchCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.videos;
  let videos;
  try {
    videos = await runInnertubeSearch(query);
  } catch (err) {
    console.warn("[youtube] búsqueda directa falló:", err.message);
    videos = await runYtDlpSearch(query); // respaldo opcional si existe yt-dlp
  }
  youtubeVideoSearchCache.set(key, { at: Date.now(), videos });
  if (youtubeVideoSearchCache.size > 80) {
    youtubeVideoSearchCache.delete(youtubeVideoSearchCache.keys().next().value);
  }
  return videos;
}

function videoToTrack(v) {
  return {
    id: v.id,
    title: v.title,
    author: v.channel,
    duration: (v.duration || 0) * 1000,
    artwork: v.thumbnail,
    album: "",
    source: "youtube",
    url: `https://www.youtube.com/watch?v=${v.id}`,
  };
}

function normalizeItunes(item) {
  if (!item?.trackName) return null;
  const art = item.artworkUrl100 || "";
  return {
    id: `it:${item.trackId}`,
    title: String(item.trackName).slice(0, 240),
    author: String(item.artistName || "Desconocido").slice(0, 120),
    duration: Number(item.trackTimeMillis) || 0,
    artwork: art.replace("100x100bb", "600x600bb"),
    album: item.collectionName || "",
    albumUrl: item.collectionId ? `itunes:album:${item.collectionId}` : null,
    artistUrl: item.artistId ? `itunes:artist:${item.artistId}` : null,
    source: "catalog",
    url: item.trackViewUrl || null,
  };
}

async function itunesFetch(pathname, params) {
  const url = new URL(pathname, ITUNES);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, {
    headers: { "User-Agent": CLIENT_UA },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`itunes_${res.status}`);
  return res.json();
}

async function itunesSearch(term, limit = 25) {
  const data = await itunesFetch("/search", {
    term,
    media: "music",
    limit: String(limit),
  });
  return (data.results || []).map(normalizeItunes).filter(Boolean);
}

async function itunesLookup(id, entity) {
  const url = new URL("/lookup", ITUNES);
  url.searchParams.set("id", id);
  url.searchParams.set("entity", entity);
  url.searchParams.set("limit", "200");
  const res = await fetch(url, {
    headers: { "User-Agent": CLIENT_UA },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`itunes_${res.status}`);
  return res.json();
}

function collectionFromItunes(data) {
  const rows = data.results || [];
  const head = rows[0] || {};
  const tracks = rows.slice(1).map(normalizeItunes).filter(Boolean);
  return {
    info: {
      name: head.collectionName || head.artistName || "Colección",
      author: head.artistName || "",
      type: head.wrapperType === "artist" ? "artist" : "album",
      artwork: (head.artworkUrl100 || "").replace("100x100bb", "600x600bb"),
      totalTracks: tracks.length,
      url: null,
    },
    tracks,
  };
}

async function loadCollection(rawUrl) {
  const text = String(rawUrl || "").trim();
  const m = /^itunes:(album|artist):(\d+)$/.exec(text);
  if (!m) {
    if (/^https?:\/\//i.test(text)) {
      const res = await fetch(text, { headers: { "User-Agent": CLIENT_UA }, signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`collection_${res.status}`);
      return collectionFromItunes(await res.json());
    }
    return { info: null, tracks: [] };
  }
  const data = await itunesLookup(m[2], m[1] === "album" ? "song" : "album");
  return collectionFromItunes(data);
}

function normalizeAudius(t) {
  if (!t?.id || !/^[A-Za-z0-9_-]{1,80}$/.test(t.id)) return null;
  const art = t.artwork?.["480x480"] || t.artwork?.["150x150"] || "";
  try {
    if (art) dynamicCoverHosts.add(new URL(art).hostname);
  } catch {}
  return {
    id: `au:${t.id}`,
    title: String(t.title || "Sin título").slice(0, 240),
    author: String(t.user?.name || "Audius").slice(0, 120),
    duration: (Number(t.duration) || 0) * 1000,
    artwork: art,
    album: "",
    source: "audius",
    url: t.permalink ? `https://audius.co${t.permalink}` : null,
  };
}

async function audiusSearch(term, limit = 12) {
  const url = new URL("https://api.audius.co/v1/tracks/search");
  url.searchParams.set("query", term);
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("app_name", AUDIUS_APP);
  const res = await fetch(url, { headers: { "User-Agent": CLIENT_UA }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`audius_${res.status}`);
  const data = await res.json();
  return (data.data || []).map(normalizeAudius).filter(Boolean);
}

async function resolveVideoIds(title, artist, durationSec) {
  const key = `${title}|${artist}|${durationSec}`.toLowerCase();
  const hit = resolveCache.get(key);
  if (hit && Date.now() - hit.at < 30 * 60 * 1000) return hit.ids;
  const videos = await searchYoutubeVideos(`${title} ${artist}`.trim().slice(0, 120));
  const ids = videos
    .map((v) => ({ id: v.id, delta: Math.abs((v.duration || 0) - Number(durationSec || 0)) }))
    .sort((a, b) => a.delta - b.delta)
    .map((v) => v.id)
    .slice(0, 5);
  resolveCache.set(key, { at: Date.now(), ids });
  if (resolveCache.size > 800) resolveCache.delete(resolveCache.keys().next().value);
  return ids;
}

async function probeGenre(g) {
  const hit = genreProbeCache.get(g.id);
  if (hit && Date.now() - hit.at < 8 * 60 * 1000) return hit.data;
  let tracks = [];
  try {
    tracks = await itunesSearch(g.query, 12);
  } catch {
    tracks = [];
  }
  const data = {
    ...g,
    artwork: tracks[0]?.artwork || null,
    trackCount: tracks.length,
  };
  genreProbeCache.set(g.id, { at: Date.now(), data });
  return data;
}

function serveStatic(req, res) {
  const u = parseUrl(req);
  let rel = decodeURIComponent(u.pathname);
  if (rel === "/") rel = "/index.html";
  const file = path.normalize(path.join(WWW, rel));
  if (!file.startsWith(WWW)) return json(res, 403, { error: "Forbidden" });
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      const index = path.join(WWW, "index.html");
      return fs.readFile(index, (e2, buf) => {
        if (e2) return json(res, 404, { error: "Not built" });
        send(res, 200, buf, { "Content-Type": "text/html; charset=utf-8" });
      });
    }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Cache-Control": ext === ".html" ? "no-store" : "public, max-age=3600",
    });
    fs.createReadStream(file).pipe(res);
  });
}

async function handleApi(req, res) {
  const u = parseUrl(req);
  const p = u.pathname;
  const q = Object.fromEntries(u.searchParams.entries());

  if (p.startsWith("/api/auth/") || p.startsWith("/api/user/") || p === "/api/discord/rpc-token") {
    return handleAuth(req, res, u, { json, send });
  }

  if (p === "/api/presence" && req.method === "POST") {
    const ip = req.socket.remoteAddress || "";
    if (!/^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(ip)) return json(res, 403, { error: "local-only" });
    let raw = "";
    for await (const c of req) { raw += c; if (raw.length > 20000) return json(res, 413, { error: "too-large" }); }
    let body = {};
    try { body = JSON.parse(raw || "{}"); } catch {}
    const r = await setActivity(process.env.DISCORD_CLIENT_ID, body.activity);
    return json(res, r.ok ? 200 : 503, r);
  }

  if (p === "/api/health") return json(res, 200, { ok: true, player: "iframe+audio" });

  if (p === "/api/videos") {
    const query = String(q.q || "").trim().slice(0, 120);
    if (!query) return json(res, 200, { videos: [] });
    const videos = await searchYoutubeVideos(query);
    return json(res, 200, { videos });
  }

  if (p === "/api/resolve") {
    const title = String(q.title || "").trim().slice(0, 160);
    const artist = String(q.author || q.artist || "").trim().slice(0, 120);
    if (!title) return json(res, 400, { error: "Missing title" });
    const ids = await resolveVideoIds(title, artist, q.duration);
    return json(res, 200, { ids });
  }

  if (p === "/api/search") {
    const query = String(q.q || "").trim().slice(0, 120);
    if (!query) return json(res, 200, { tracks: [], albums: [], artists: [], playlists: [] });
    const [yt, cat, aud] = await Promise.allSettled([
      searchYoutubeVideos(query),
      itunesSearch(query),
      audiusSearch(query),
    ]);
    const videos = yt.status === "fulfilled" ? yt.value : [];
    const catalog = cat.status === "fulfilled" ? cat.value : [];
    const audius = aud.status === "fulfilled" ? aud.value : [];
    for (const [name, r] of [["youtube", yt], ["catalog", cat], ["audius", aud]]) {
      if (r.status === "rejected") console.warn(`[${name}]`, r.reason?.message);
    }
    const albums = [];
    const artists = [];
    const seenAlbum = new Set();
    const seenArtist = new Set();
    for (const t of catalog) {
      if (t.albumUrl && t.album && !seenAlbum.has(t.albumUrl)) {
        seenAlbum.add(t.albumUrl);
        albums.push({ name: t.album, author: t.author, url: t.albumUrl, artwork: t.artwork, type: "album" });
      }
      if (t.artistUrl && !seenArtist.has(t.artistUrl)) {
        seenArtist.add(t.artistUrl);
        artists.push({ name: t.author, author: t.author, url: t.artistUrl, artwork: t.artwork || null, type: "artist" });
      }
    }
    return json(res, 200, {
      tracks: [...videos.map(videoToTrack), ...audius, ...catalog],
      albums: albums.slice(0, 12),
      artists: artists.slice(0, 8),
      playlists: [],
    });
  }

  if (p === "/api/browse") {
    if (browseCache.data && Date.now() - browseCache.at < 5 * 60 * 1000) return json(res, 200, browseCache.data);
    const seeds = ["Bad Bunny", "The Weeknd", "SZA", "Kendrick Lamar", "Arctic Monkeys", "Rosalía", "Frank Ocean", "Feid"];
    const results = await Promise.allSettled(seeds.map((s) => itunesSearch(s, 12)));
    const songs = [];
    const albums = [];
    const artists = [];
    const seenT = new Set();
    const seenA = new Set();
    const seenR = new Set();
    for (const r of results) {
      if (r.status !== "fulfilled") continue;
      for (const t of r.value) {
        if (!seenT.has(t.id)) {
          seenT.add(t.id);
          songs.push(t);
        }
        if (t.albumUrl && !seenA.has(t.albumUrl)) {
          seenA.add(t.albumUrl);
          albums.push({ name: t.album, author: t.author, url: t.albumUrl, artwork: t.artwork, type: "album" });
        }
        if (t.artistUrl && !seenR.has(t.artistUrl)) {
          seenR.add(t.artistUrl);
          artists.push({ name: t.author, author: t.author, url: t.artistUrl, artwork: t.artwork || null, type: "artist" });
        }
      }
    }
    const data = {
      songs: songs.slice(0, 24),
      albums: albums.slice(0, 18),
      artists: artists.slice(0, 16),
      picks: [],
    };
    browseCache.data = data;
    browseCache.at = Date.now();
    return json(res, 200, data);
  }

  if (p === "/api/genres") {
    const genres = await mapPool(GENRES, 6, async (g) => {
      try {
        return await probeGenre(g);
      } catch {
        return null;
      }
    });
    return json(res, 200, { genres: genres.filter((g) => g && g.trackCount > 0) });
  }

  if (p === "/api/genre-meta") {
    const g = GENRES.find((x) => x.id === String(q.id || ""));
    if (!g) return json(res, 404, { error: "Unknown genre" });
    const rec = await probeGenre(g);
    return json(res, 200, { ok: rec.trackCount > 0, genre: rec });
  }

  if (p === "/api/genre") {
    const g = GENRES.find((x) => x.id === String(q.id || ""));
    if (!g) return json(res, 404, { error: "Unknown genre" });
    const tracks = await itunesSearch(g.query, 30);
    return json(res, 200, { genre: g, tracks });
  }

  if (p === "/api/collection") {
    const url = String(q.url || "").trim();
    if (!url) return json(res, 400, { error: "Missing url" });
    return json(res, 200, await loadCollection(url));
  }

  if (p === "/api/lyrics") {
    const title = String(q.title || "").trim();
    const artist = String(q.artist || "").trim();
    const album = String(q.album || "").trim();
    const duration = Number(q.duration || 0);
    if (!title || !artist) return json(res, 400, { error: "Missing track" });
    const key = `${artist}|${title}|${duration || ""}`.toLowerCase();
    if (lyricsCache.has(key)) return json(res, 200, lyricsCache.get(key));
    const headers = { "User-Agent": CLIENT_UA, "Lrclib-Client": CLIENT_UA };
    const getUrl = new URL("/api/get", LRCLIB);
    getUrl.searchParams.set("track_name", title);
    getUrl.searchParams.set("artist_name", artist);
    if (album) getUrl.searchParams.set("album_name", album);
    if (duration > 0) getUrl.searchParams.set("duration", String(Math.round(duration)));
    let payload = null;
    let r = await fetch(getUrl, { headers, signal: AbortSignal.timeout(12000) });
    if (r.ok) payload = await r.json();
    if (!payload) {
      const sUrl = new URL("/api/search", LRCLIB);
      sUrl.searchParams.set("track_name", title);
      sUrl.searchParams.set("artist_name", artist);
      r = await fetch(sUrl, { headers, signal: AbortSignal.timeout(12000) });
      if (r.ok) {
        const arr = await r.json();
        if (Array.isArray(arr) && arr.length) payload = arr.find((x) => x.syncedLyrics) || arr[0];
      }
    }
    if (!payload) return json(res, 404, { error: "No lyrics" });
    const out = {
      id: payload.id,
      trackName: payload.trackName,
      artistName: payload.artistName,
      albumName: payload.albumName,
      duration: payload.duration,
      instrumental: payload.instrumental,
      plainLyrics: payload.plainLyrics,
      syncedLyrics: payload.syncedLyrics,
    };
    lyricsCache.set(key, out);
    return json(res, 200, out);
  }

  if (p === "/api/cover") {
    let url;
    try {
      url = new URL(String(q.u || ""));
    } catch {
      return send(res, 400, "bad url");
    }
    if (!/^https?:$/.test(url.protocol)) return send(res, 400, "bad url");
    if (
      url.protocol !== "https:" ||
      !(dynamicCoverHosts.has(url.hostname) || COVER_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`)))
    ) {
      return send(res, 400, "bad host");
    }
    const up = await fetch(url, {
      signal: AbortSignal.timeout(12000),
      headers: { "User-Agent": CLIENT_UA },
    });
    if (!up.ok) return send(res, up.status, "cover failed");
    const buf = Buffer.from(await up.arrayBuffer());
    return send(res, 200, buf, {
      "Content-Type": up.headers.get("content-type") || "image/jpeg",
      "Cache-Control": "public, max-age=86400",
    });
  }

  json(res, 404, { error: "Not found" });
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.url.startsWith("/api/")) await handleApi(req, res);
    else serveStatic(req, res);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) json(res, 500, { error: "Server error" });
    else res.end();
  }
});

process.on("uncaughtException", (e) => console.error("uncaught", e));
process.on("unhandledRejection", (e) => console.error("unhandled", e));

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Monochrome listening on ${PORT} (YouTube iframe mode)`);
});