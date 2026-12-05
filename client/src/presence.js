// Presencia "Escuchando …" en Discord. El navegador habla solo con tu servidor;
// el servidor habla con Discord por IPC. Requiere Discord de escritorio abierto.
export function createPresence({ onStatus = () => {}, autoLink = true } = {}) {
  let stopped = false;
  let wanted = null;
  let last = "";
  let retryTimer = null;
  let linking = false;
  let triedLink = false;

  const status = (s, d) => {
    const k = d ? `${s}:${d}` : s;
    if (k !== last) { last = k; onStatus(s, d); }
  };

  const post = (activity) =>
    fetch("/api/presence", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ activity }),
    });

  async function push() {
    if (stopped) return;
    clearTimeout(retryTimer);
    let res;
    try {
      res = await post(wanted);
    } catch {
      if (!stopped) status("error", "server");
      retryTimer = setTimeout(push, 10000);
      return;
    }
    if (stopped) return;

    if (res.ok) { status("connected"); return; }

    const data = await res.json().catch(() => ({}));
    if (stopped) return;

    if (res.status === 401) { status("needs-session"); return; }

    if (res.status === 503 || data.error === "no-discord") {
      status("no-discord");
      retryTimer = setTimeout(push, 15000);
      return;
    }

    if (res.status === 409 || data.error === "relink") {
      status("needs-auth");
      if (autoLink && !triedLink) { triedLink = true; link(); }
      return;
    }

    status("error", data.error || String(res.status));
    retryTimer = setTimeout(push, 10000);
  }

  async function link() {
    if (stopped || linking) return false;
    linking = true;
    status("linking");
    try {
      const res = await fetch("/api/presence/link", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        status(res.status === 503 || data.error === "no-discord" ? "no-discord" : "error", data.error);
        return false;
      }
      triedLink = false;
      await push();
      return true;
    } catch {
      status("error", "server");
      return false;
    } finally {
      linking = false;
    }
  }

  status("connecting");
  push();

  return {
    set(activity) { wanted = activity; push(); },
    link,
    retry() { triedLink = false; push(); },
    stop() {
      stopped = true;
      clearTimeout(retryTimer);
      post(null).catch(() => {});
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
    timestamps: duration > 0
      ? { start: Math.round(start), end: Math.round(start + duration * 1000) }
      : { start: Math.round(start) },
    instance: false,
  };
  if (/^https?:\/\//.test(track.artwork || "")) {
    activity.assets = { large_image: track.artwork, large_text: clip(track.album || track.title, 128) };
  }
  const url = track.url || (track.id ? `${location.origin}/track/${encodeURIComponent(track.id)}` : "");
  if (/^https?:\/\//.test(url)) activity.buttons = [{ label: "Escuchar", url }];
  return activity;
}