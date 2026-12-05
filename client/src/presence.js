// Presencia "Escuchando …" en Discord usando el RPC local del cliente de escritorio
// (ws://127.0.0.1:6463). Requiere: Discord de escritorio abierto en el mismo equipo y el scope
// rpc.activities.write (Discord lo permite al dueño y a los "testers" de la app, o a apps aprobadas).
const PORTS = [6463, 6464, 6465, 6466, 6467, 6468, 6469, 6470, 6471, 6472];
const TOKEN_KEY = "mc-rpc-token";
const SCOPES = ["rpc.activities.write"];

export function createPresence({ clientId, onStatus = () => {} }) {
  let ws = null;
  let authed = false;
  let stopped = false;
  let retryTimer = null;
  let wanted = null; // última actividad pedida
  const pending = new Map();

  const status = (s, detail) => onStatus(s, detail);

  const call = (cmd, args) =>
    new Promise((resolve, reject) => {
      if (!ws || ws.readyState !== 1) return reject(new Error("closed"));
      const nonce = crypto.randomUUID();
      const timer = setTimeout(() => { pending.delete(nonce); reject(new Error("timeout")); }, 90000);
      pending.set(nonce, { resolve, reject, timer });
      ws.send(JSON.stringify({ cmd, args, nonce }));
    });

  const readToken = () => { try { return JSON.parse(localStorage.getItem(TOKEN_KEY)); } catch { return null; } };
  const saveToken = (t) => localStorage.setItem(TOKEN_KEY, JSON.stringify({ ...t, expires_at: Date.now() + (t.expires_in || 604800) * 1000 }));

  async function serverToken(body) {
    const res = await fetch("/api/discord/rpc-token", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "token_error");
    saveToken(data);
    return data;
  }

  async function authenticate() {
    let token = readToken();
    if (token && token.expires_at < Date.now() + 60000 && token.refresh_token) {
      try { token = await serverToken({ refresh_token: token.refresh_token }); } catch { token = null; }
    }
    if (token?.access_token) {
      try { await call("AUTHENTICATE", { access_token: token.access_token }); return; } catch { localStorage.removeItem(TOKEN_KEY); }
    }
    status("authorizing");
    const { code } = await call("AUTHORIZE", { client_id: clientId, scopes: SCOPES });
    const fresh = await serverToken({ code });
    await call("AUTHENTICATE", { access_token: fresh.access_token });
  }

  async function onReady() {
    try {
      await authenticate();
      authed = true;
      status("connected");
      flush();
    } catch (err) {
      authed = false;
      status("error", err.message);
    }
  }

  function flush() {
    if (!authed) return;
    call("SET_ACTIVITY", { activity: wanted || null }).catch((err) => status("error", err.message));
  }

  // Códigos de cierre del RPC de Discord
  const FATAL = { 4000: "invalid-client", 4001: "invalid-origin", 4004: "invalid-version", 4005: "invalid-encoding" };

  function openOn(i) {
    if (stopped) return;
    if (i >= PORTS.length) {
      status("no-discord");
      retryTimer = setTimeout(() => openOn(0), 15000);
      return;
    }
    let socket;
    let opened = false;
    let readyTimer = null;
    try {
      socket = new WebSocket(`ws://127.0.0.1:${PORTS[i]}/?v=1&client_id=${clientId}`);
    } catch { return openOn(i + 1); }
    ws = socket;
    socket.onopen = () => {
      opened = true;
      status("handshake");
      // si Discord acepta el socket pero nunca manda READY, se avisa en vez de quedarse "conectando"
      readyTimer = setTimeout(() => { status("error", "no-ready"); }, 8000);
    };
    socket.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.cmd === "DISPATCH" && msg.evt === "READY") { clearTimeout(readyTimer); return void onReady(); }
      const waiter = msg.nonce && pending.get(msg.nonce);
      if (!waiter) return;
      clearTimeout(waiter.timer);
      pending.delete(msg.nonce);
      if (msg.evt === "ERROR") waiter.reject(new Error(msg.data?.message || "rpc_error"));
      else waiter.resolve(msg.data);
    };
    socket.onerror = () => { if (!opened) { socket.onclose = null; openOn(i + 1); } };
    socket.onclose = (ev) => {
      clearTimeout(readyTimer);
      authed = false;
      for (const w of pending.values()) { clearTimeout(w.timer); w.reject(new Error("closed")); }
      pending.clear();
      if (stopped) return;
      if (FATAL[ev.code]) { status("error", FATAL[ev.code]); return; } // no tiene sentido reintentar
      status("reconnecting", ev.code ? String(ev.code) : "");
      retryTimer = setTimeout(() => openOn(0), ev.code === 4002 ? 20000 : 5000);
    };
  }

  status("connecting");
  openOn(0);

  return {
    set(activity) { wanted = activity; flush(); },
    stop() {
      stopped = true;
      clearTimeout(retryTimer);
      try { if (authed) ws.send(JSON.stringify({ cmd: "SET_ACTIVITY", args: { activity: null }, nonce: crypto.randomUUID() })); } catch { /* nada */ }
      try { ws?.close(); } catch { /* nada */ }
      status("off");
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
