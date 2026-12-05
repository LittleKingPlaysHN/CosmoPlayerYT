// Presencia "Escuchando …" en Discord. El navegador le pide al servidor local (/api/presence)
// y el servidor habla con Discord de escritorio por IPC. Requiere Discord abierto en el mismo equipo del servidor.
export function createPresence({ onStatus = () => {} }) {
  let stopped = false;
  let wanted = null;
  let last = "";
  let retryTimer = null;

  const status = (s, d) => { const k = d ? `${s}:${d}` : s; if (k !== last) { last = k; onStatus(s, d); } };

  async function push() {
    if (stopped) return;
    clearTimeout(retryTimer);
    try {
      const res = await fetch("/api/presence", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ activity: wanted }) });
      const data = await res.json().catch(() => ({}));
      if (stopped) return;
      if (res.ok) return status("connected");
      status(data.error === "no-discord" ? "no-discord" : "error", data.error === "no-discord" ? "" : data.error || String(res.status));
    } catch { if (!stopped) status("error", "server"); }
    retryTimer = setTimeout(push, 10000);
  }

  status("connecting");
  push();

  return {
    set(activity) { wanted = activity; push(); },
    stop() {
      stopped = true;
      clearTimeout(retryTimer);
      fetch("/api/presence", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ activity: null }) }).catch(() => {});
      onStatus("off");
    },
  };
}

export function buildActivity(track, { currentTime = 0, duration = 0, appName = "Cosmo" } = {}) {
  if (!track) return null;
  const clip = (t, n = 128) => String(t || "").slice(0, n);
  const start = Date.now() - Math.max(0, currentTime) * 1000;
  const activity = {
    type: 2, // Listening
    details: clip(track.title) || appName,
    state: clip(track.author, 128).padEnd(2, " ") || appName,
    timestamps: duration > 0 ? { start: Math.round(start), end: Math.round(start + duration * 1000) } : { start: Math.round(start) },
    instance: false,
  };
  if (/^https?:\/\//.test(track.artwork || "")) {
    activity.assets = { large_image: track.artwork, large_text: clip(track.album || track.title, 128) };
  }
  return activity;
}
