export function coverUrl(url) {
  if (!url) return "";
  return `/api/cover?u=${encodeURIComponent(url)}`;
}

export async function apiGet(path) {
  const res = await fetch(path);
  if (!res.ok) {
    const err = new Error("request_failed");
    err.status = res.status;
    throw err;
  }
  return res.json();
}

export const searchCatalog = (q) => apiGet(`/api/search?q=${encodeURIComponent(q)}`);
export const searchVideos = (q) => apiGet(`/api/videos?q=${encodeURIComponent(q)}`);
export const browseHome = () => apiGet("/api/browse");
export const loadCollection = (url) => apiGet(`/api/collection?url=${encodeURIComponent(url)}`);
export const loadGenres = () => apiGet("/api/genres");
export const loadGenre = (id) => apiGet(`/api/genre?id=${encodeURIComponent(id)}`);
export const loadGenreMeta = (id) => apiGet(`/api/genre-meta?id=${encodeURIComponent(id)}`);

export async function resolveTrack(track) {
  if (!track) return [];
  if (track.source === "audius") return []; // se reproduce directo con <audio>
  if (track.source === "youtube" && /^[\w-]{11}$/.test(track.id || "")) return [track.id];
  const p = new URLSearchParams({
    title: track.title || "",
    author: track.author || "",
    duration: String(Math.round((track.duration || 0) / 1000)),
  });
  const res = await fetch(`/api/resolve?${p}`);
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data.ids) ? data.ids : [];
}

export async function fetchLyrics(track) {
  const p = new URLSearchParams({
    title: track.title || "",
    artist: track.author || "",
  });
  if (track.album) p.set("album", track.album);
  if (track.duration) p.set("duration", String(Math.round(track.duration / 1000)));
  const res = await fetch(`/api/lyrics?${p}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("lyrics");
  return res.json();
}

export const audiusStreamUrl = (id) =>
  `https://api.audius.co/v1/tracks/${encodeURIComponent(String(id).replace(/^au:/, ""))}/stream?app_name=Monochrome`;

export function prefetch(track) {
  if (!track || track.source === "audius") return;
  resolveTrack(track).catch(() => {});
}

export function formatTime(msOrSec, isMs = false) {
  let sec = isMs ? Math.floor(msOrSec / 1000) : Math.floor(msOrSec);
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function parseLrc(text) {
  if (!text) return [];
  const lines = [];
  for (const raw of text.split("\n")) {
    const matches = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!matches.length) continue;
    const content = raw.replace(/\[\d+:\d+(?:\.\d+)?\]/g, "").trim();
    for (const m of matches) {
      lines.push({ t: Number(m[1]) * 60 + Number(m[2]), text: content });
    }
  }
  lines.sort((a, b) => a.t - b.t);
  return lines;
}

export function trackKey(t) {
  return `${t.source || ""}:${t.id}`;
}
// ---- Cuenta de Discord y datos del usuario ----
export const authMe = () => apiGet("/api/auth/me");
export const authLogout = () => fetch("/api/auth/logout", { method: "POST" });
export const loadUserData = () => apiGet("/api/user/data");
export async function saveUserData(data) {
  const res = await fetch("/api/user/data", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  if (!res.ok) throw new Error("save_failed");
}
