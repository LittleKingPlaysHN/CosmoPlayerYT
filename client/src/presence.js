// presence.js — Puente IPC con el cliente de Discord de escritorio.
// Requiere Discord abierto en el mismo equipo donde corre este servidor.
import crypto from "node:crypto";
import net from "node:net";
import { getRpcToken, setRpcToken, clearRpcToken } from "./src/server/db.js";

const API = "https://discord.com/api/v10";
const RPC_SCOPES = "identify rpc rpc.activities.write";
const RPC_REDIRECT = "http://127.0.0.1";
const MIN_GAP = 4200;        // 5 updates / 20 s
const IDLE_MS = 10 * 60_000;
const CONNECT_TIMEOUT = 5000;

const clientId = () => process.env.DISCORD_CLIENT_ID || "";
const clientSecret = () => process.env.DISCORD_CLIENT_SECRET || "";
const configured = () => Boolean(clientId() && clientSecret());

const OP = { HANDSHAKE: 0, FRAME: 1, CLOSE: 2, PING: 3, PONG: 4 };

const PIPE_PATHS = Array.from({ length: 10 }, (_, i) =>
  process.platform === "win32"
    ? `\\\\?\\pipe\\discord-ipc-${i}`
    : `${process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || "/tmp"}/discord-ipc-${i}`
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (code, status = 500, message = code) => Object.assign(new Error(message), { code, status });

// ---- cifrado del token en reposo ----
const encKey = () =>
  crypto.createHash("sha256")
    .update(`rpc:${process.env.SESSION_SECRET || process.env.DISCORD_CLIENT_SECRET || "cosmo"}`)
    .digest();

function seal(obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", encKey(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]).toString("base64url");
}

function unseal(str) {
  const raw = Buffer.from(str, "base64url");
  const d = crypto.createDecipheriv("aes-256-gcm", encKey(), raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8"));
}

// ---- transporte IPC ----
function openPipe() {
  return new Promise((resolve, reject) => {
    let i = 0;
    const next = () => {
      if (i >= PIPE_PATHS.length) return reject(fail("no-discord", 503));
      const sock = net.createConnection(PIPE_PATHS[i++]);
      const onErr = () => { sock.destroy(); next(); };
      sock.once("error", onErr);
      sock.once("connect", () => { sock.removeListener("error", onErr); resolve(sock); });
    };
    next();
  });
}

class Rpc {
  constructor(socket) {
    this.socket = socket;
    this.buf = Buffer.alloc(0);
    this.pending = new Map();
    this.dead = false;
    this.onClose = null;
    this.ready = null;

    socket.on("data", (chunk) => this.read(chunk));
    socket.on("error", () => this.destroy());
    socket.on("close", () => this.destroy());
  }

  static async connect() {
    const socket = await openPipe();
    const rpc = new Rpc(socket);
    try {
      await rpc.handshake();
    } catch (err) {
      rpc.destroy();
      throw err;
    }
    return rpc;
  }

  handshake() {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(fail("no-discord", 503)), CONNECT_TIMEOUT);
      this.ready = {
        resolve: (d) => { clearTimeout(timer); resolve(d); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      };
      this.write(OP.HANDSHAKE, { v: 1, client_id: clientId() });
    });
  }

  read(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    while (this.buf.length >= 8) {
      const op = this.buf.readUInt32LE(0);
      const len = this.buf.readUInt32LE(4);
      if (this.buf.length < 8 + len) return;
      const payload = this.buf.subarray(8, 8 + len);
      this.buf = this.buf.subarray(8 + len);
      this.handle(op, payload);
    }
  }

  handle(op, payload) {
    if (op === OP.PING) return this.write(OP.PONG, null, payload);
    if (op === OP.CLOSE) return this.destroy();

    let msg;
    try { msg = JSON.parse(payload.toString("utf8")); } catch { return; }

    if (msg.evt === "READY" && this.ready) {
      this.ready.resolve(msg.data);
      this.ready = null;
      return;
    }

    if (!msg.nonce || !this.pending.has(msg.nonce)) return;
    const p = this.pending.get(msg.nonce);
    this.pending.delete(msg.nonce);
    if (msg.evt === "ERROR") p.reject(fail(msg.data?.code || "rpc-error", 400, msg.data?.message));
    else p.resolve(msg.data);
  }

  write(op, obj, raw = null) {
    if (this.dead) return;
    const body = raw || Buffer.from(JSON.stringify(obj ?? {}), "utf8");
    const header = Buffer.alloc(8);
    header.writeUInt32LE(op, 0);
    header.writeUInt32LE(body.length, 4);
    try { this.socket.write(Buffer.concat([header, body])); } catch { this.destroy(); }
  }

  request(cmd, args = {}) {
    return new Promise((resolve, reject) => {
      if (this.dead) return reject(fail("no-discord", 503));
      const nonce = crypto.randomUUID();
      this.pending.set(nonce, { resolve, reject });
      this.write(OP.FRAME, { cmd, args, nonce });
    });
  }

  destroy() {
    if (this.dead) return;
    this.dead = true;
    for (const p of this.pending.values()) p.reject(fail("no-discord", 503));
    this.pending.clear();
    if (this.ready) { this.ready.reject(fail("no-discord", 503)); this.ready = null; }
    try { this.socket.destroy(); } catch { /* ya cerrado */ }
    if (this.onClose) this.onClose();
  }
}

// ---- OAuth ----
async function exchange(params) {
  const res = await fetch(`${API}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId(), client_secret: clientSecret(), ...params }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw fail(data.error || "token_error", 400, data.error_description || data.error);
  return data;
}

const toRecord = (t) => ({
  access: t.access_token,
  refresh: t.refresh_token,
  exp: Date.now() + (t.expires_in || 604800) * 1000,
});

async function readToken(userId) {
  const sealed = await getRpcToken(userId);
  if (!sealed) return null;
  try { return unseal(sealed); } catch { await clearRpcToken(userId); return null; }
}

async function writeToken(userId, rec) {
  await setRpcToken(userId, seal(rec));
}

async function refreshToken(userId, rec) {
  if (!rec.refresh) { await clearRpcToken(userId); throw fail("relink", 409); }
  try {
    const next = toRecord(await exchange({ grant_type: "refresh_token", refresh_token: rec.refresh }));
    await writeToken(userId, next);
    return next;
  } catch (err) {
    await clearRpcToken(userId);
    throw fail("relink", 409, err.message);
  }
}

// ---- estado por usuario ----
const states = new Map();

function state(userId) {
  let s = states.get(userId);
  if (!s) {
    s = { rpc: null, connecting: null, pending: null, hasPending: false, flushing: null, last: 0, idle: null };
    states.set(userId, s);
  }
  return s;
}

function touch(userId) {
  const s = state(userId);
  clearTimeout(s.idle);
  s.idle = setTimeout(() => {
    if (s.rpc) s.rpc.destroy();
    states.delete(userId);
  }, IDLE_MS);
  s.idle.unref?.();
}

async function authenticate(userId) {
  const s = state(userId);
  if (s.rpc && !s.rpc.dead) return s.rpc;
  if (s.connecting) return s.connecting;

  s.connecting = (async () => {
    let rec = await readToken(userId);
    if (!rec) throw fail("relink", 409);
    if (rec.exp - Date.now() < 120_000) rec = await refreshToken(userId, rec);

    const rpc = await Rpc.connect();
    rpc.onClose = () => { if (s.rpc === rpc) s.rpc = null; };

    try {
      await rpc.request("AUTHENTICATE", { access_token: rec.access });
    } catch (err) {
      rpc.destroy();
      if (err.code === "invalid_token") {
        await clearRpcToken(userId);
        throw fail("relink", 409);
      }
      throw err;
    }

    s.rpc = rpc;
    return rpc;
  })().finally(() => { s.connecting = null; });

  return s.connecting;
}

// Consentimiento explícito: abre el diálogo dentro del cliente de Discord.
export async function linkPresence(userId) {
  if (!configured()) throw fail("no-discord", 503);
  const rpc = await Rpc.connect();
  try {
    const { code } = await rpc.request("AUTHORIZE", {
      client_id: clientId(),
      scopes: RPC_SCOPES.split(" "),
      prompt: "consent",
    });
    const rec = toRecord(await exchange({
      grant_type: "authorization_code",
      code,
      redirect_uri: RPC_REDIRECT,
      scope: RPC_SCOPES,
    }));
    await writeToken(userId, rec);
    await rpc.request("AUTHENTICATE", { access_token: rec.access });
    const s = state(userId);
    if (s.rpc) s.rpc.destroy();
    rpc.onClose = () => { if (s.rpc === rpc) s.rpc = null; };
    s.rpc = rpc;
    touch(userId);
  } catch (err) {
    rpc.destroy();
    throw err.code ? err : fail("error", 500, err.message);
  }
}

async function drain(userId) {
  const s = state(userId);
  if (s.flushing) return s.flushing;

  s.flushing = (async () => {
    while (s.hasPending) {
      const wait = s.last + MIN_GAP - Date.now();
      if (wait > 0) await sleep(wait);
      const activity = s.pending;
      s.hasPending = false;
      s.last = Date.now();
      const rpc = await authenticate(userId);
      await rpc.request("SET_ACTIVITY", { pid: process.pid, activity });
    }
  })().finally(() => { s.flushing = null; });

  return s.flushing;
}

export function setActivity(userId, activity) {
  const s = state(userId);
  s.pending = activity;
  s.hasPending = true;
  touch(userId);
  return drain(userId);
}

export async function clearPresence(userId) {
  const s = states.get(userId);
  if (!s) return;
  clearTimeout(s.idle);
  try {
    if (s.rpc && !s.rpc.dead) await s.rpc.request("SET_ACTIVITY", { pid: process.pid, activity: null });
  } catch { /* da igual */ }
  if (s.rpc) s.rpc.destroy();
  states.delete(userId);
}

export async function revokePresence(userId) {
  const rec = await readToken(userId);
  if (rec) {
    fetch(`${API}/oauth2/token/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId(), client_secret: clientSecret(), token: rec.access }),
    }).catch(() => {});
  }
  await clearPresence(userId);
  await clearRpcToken(userId);
}

export function sanitizeActivity(a) {
  if (!a || typeof a !== "object") return null;
  const clip = (v, n) => String(v || "").slice(0, n);
  const out = { instance: false };
  const type = Number(a.type);
  out.type = type === 0 || type === 3 ? type : 2;
  if (a.details) out.details = clip(a.details, 128);
  if (a.state) out.state = clip(a.state, 128);

  if (a.timestamps && typeof a.timestamps === "object") {
    const ts = {};
    if (Number.isFinite(a.timestamps.start)) ts.start = Math.round(a.timestamps.start);
    if (Number.isFinite(a.timestamps.end)) ts.end = Math.round(a.timestamps.end);
    if (Object.keys(ts).length) out.timestamps = ts;
  }

  if (a.assets && typeof a.assets === "object") {
    const assets = {};
    for (const k of ["large_image", "large_text", "small_image", "small_text"]) {
      if (typeof a.assets[k] === "string" && a.assets[k]) assets[k] = clip(a.assets[k], 256);
    }
    if (Object.keys(assets).length) out.assets = assets;
  }

  if (Array.isArray(a.buttons)) {
    const buttons = a.buttons
      .filter((b) => b && /^https?:\/\//.test(String(b.url || "")))
      .slice(0, 2)
      .map((b) => ({ label: clip(b.label || "Abrir", 32), url: clip(b.url, 512) }));
    if (buttons.length) out.buttons = buttons;
  }

  return out;
}