
import crypto from "crypto";
import { dbConfigured, upsertUser, getUser, getUserData, saveUserData } from "./db.js";
import { setActivity, linkPresence, revokePresence, sanitizeActivity } from "./presence.js";

const COOKIE = "cosmo_session";
const STATE_COOKIE = "cosmo_oauth";
const SESSION_DAYS = 30;
const API = "https://discord.com/api/v10";

const clientId = () => process.env.DISCORD_CLIENT_ID || "";
const clientSecret = () => process.env.DISCORD_CLIENT_SECRET || "";
const configured = () => Boolean(clientId() && clientSecret());
const sessionSecret = () => process.env.SESSION_SECRET || crypto.createHash("sha256").update(`cosmo:${clientSecret()}`).digest("hex");

const b64 = (buf) => Buffer.from(buf).toString("base64url");
const sign = (text) => b64(crypto.createHmac("sha256", sessionSecret()).update(text).digest());

function makeSession(id) {
  const body = `${id}.${Date.now() + SESSION_DAYS * 864e5}`;
  return `${body}.${sign(body)}`;
}

function readSession(req) {
  const raw = parseCookies(req)[COOKIE];
  if (!raw) return null;
  const i = raw.lastIndexOf(".");
  if (i < 1) return null;
  const body = raw.slice(0, i);
  const sig = raw.slice(i + 1);
  const expected = sign(body);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  const [id, exp] = body.split(".");
  if (!/^\d{5,25}$/.test(id) || Number(exp) < Date.now()) return null;
  return id;
}

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

const isHttps = (req) => (req.headers["x-forwarded-proto"] || "").split(",")[0] === "https" || Boolean(req.socket?.encrypted);

function cookie(req, name, value, maxAgeSec) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${isHttps(req) ? "; Secure" : ""}`;
}

function origin(req) {
  const proto = (req.headers["x-forwarded-proto"] || (req.socket?.encrypted ? "https" : "http")).split(",")[0];
  return `${proto}://${req.headers["x-forwarded-host"] || req.headers.host || "localhost"}`;
}

const redirectUri = (req) => process.env.DISCORD_REDIRECT_URI || `${origin(req)}/api/auth/callback`;

function avatarUrl(u) {
  if (u.avatar) return `https://cdn.discordapp.com/avatars/${u.discord_id}/${u.avatar}.${u.avatar.startsWith("a_") ? "gif" : "png"}?size=128`;
  const idx = Number((BigInt(u.discord_id) >> 22n) % 6n);
  return `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
}

const publicUser = (u) => ({ id: u.discord_id, name: u.global_name || u.username, username: u.username, avatar: avatarUrl(u) });

async function readBody(req, limit = 2_000_000) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Object.assign(new Error("too_large"), { status: 413 });
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); } catch { throw Object.assign(new Error("bad_json"), { status: 400 }); }
}

async function tokenRequest(params) {
  const res = await fetch(`${API}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId(), client_secret: clientSecret(), ...params }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error_description || data.error || "token_error"), { status: 400 });
  return data;
}

const sanitizeList = (v, max) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object").slice(0, max) : []);

const statusFor = (err) =>
  err.code === "no-discord" ? 503 : err.code === "relink" ? 409 : err.status || 500;


export async function handleAuth(req, res, url, { json, send }) {
  const p = url.pathname;

  if (p === "/api/auth/me" && req.method === "GET") {
    let user = null;
    const id = readSession(req);
    if (id && dbConfigured()) {
      try { const row = await getUser(id); if (row) user = publicUser(row); } catch { /* base de datos caída */ }
    }
    return json(res, 200, { configured: configured(), db: dbConfigured(), clientId: configured() ? clientId() : null, user });
  }

  if (p === "/api/auth/login" && req.method === "GET") {
    if (!configured() || !dbConfigured()) return json(res, 503, { error: "Discord o la base de datos no están configurados en .env" });
    const state = crypto.randomBytes(16).toString("hex");
    const target = new URL("https://discord.com/oauth2/authorize");
    target.search = new URLSearchParams({
      client_id: clientId(),
      response_type: "code",
      scope: "identify",
      redirect_uri: redirectUri(req),
      state,
      prompt: "none",
    }).toString();
    return send(res, 302, "", { Location: target.toString(), "Set-Cookie": cookie(req, STATE_COOKIE, state, 600) });
  }

  if (p === "/api/auth/callback" && req.method === "GET") {
    const back = (qs) => send(res, 302, "", { Location: `/${qs}`, "Set-Cookie": cookie(req, STATE_COOKIE, "", 0) });
    try {
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      if (!code || !state || state !== parseCookies(req)[STATE_COOKIE]) return back("?auth=error");
      const token = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri(req) });
      const me = await fetch(`${API}/users/@me`, { headers: { Authorization: `Bearer ${token.access_token}` } }).then((r) => r.json());
      if (!me?.id) return back("?auth=error");
      await upsertUser(me);
      return send(res, 302, "", {
        Location: "/?auth=ok",
        "Set-Cookie": [cookie(req, COOKIE, makeSession(me.id), SESSION_DAYS * 86400), cookie(req, STATE_COOKIE, "", 0)],
      });
    } catch (err) {
      console.error("[auth] callback:", err.message);
      return back("?auth=error");
    }
  }

  if (p === "/api/auth/logout" && req.method === "POST") {
    const id = readSession(req);
    if (id) revokePresence(id).catch(() => {});
    return send(res, 200, { ok: true }, { "Content-Type": "application/json; charset=utf-8", "Set-Cookie": cookie(req, COOKIE, "", 0) });
  }

  if (p === "/api/user/data") {
    const id = readSession(req);
    if (!id) return json(res, 401, { error: "No has iniciado sesión" });
    if (!dbConfigured()) return json(res, 503, { error: "Base de datos no configurada" });
    if (req.method === "GET") return json(res, 200, { data: await getUserData(id) });
    if (req.method === "PUT") {
      const body = await readBody(req);
      await saveUserData(id, {
        liked: sanitizeList(body.liked, 400),
        recent: sanitizeList(body.recent, 80),
        playlists: sanitizeList(body.playlists, 100),
        settings: body.settings && typeof body.settings === "object" && !Array.isArray(body.settings) ? body.settings : {},
      });
      return json(res, 200, { ok: true });
    }
  }


  if (p === "/api/discord/rpc-token" && req.method === "POST") {
    if (!readSession(req)) return json(res, 401, { error: "No has iniciado sesión" });
    if (!configured()) return json(res, 503, { error: "Discord no configurado" });
    const body = await readBody(req, 10_000);
    try {
      const params = body.refresh_token
        ? { grant_type: "refresh_token", refresh_token: String(body.refresh_token) }
        : { grant_type: "authorization_code", code: String(body.code || ""), redirect_uri: process.env.DISCORD_RPC_REDIRECT_URI || "http://127.0.0.1" };
      const t = await tokenRequest(params);
      return json(res, 200, { access_token: t.access_token, refresh_token: t.refresh_token, expires_in: t.expires_in });
    } catch (err) {
      return json(res, err.status || 400, { error: err.message });
    }
  }

  if (p === "/api/presence" && req.method === "POST") {
    const id = readSession(req);
    if (!id) return json(res, 401, { error: "no-session" });
    try {
      const body = await readBody(req, 20_000);
      await setActivity(id, sanitizeActivity(body.activity));
      return json(res, 200, { ok: true });
    } catch (err) {
      return json(res, statusFor(err), { error: err.code || "error" });
    }
  }

  if (p === "/api/presence/link" && req.method === "POST") {
    const id = readSession(req);
    if (!id) return json(res, 401, { error: "no-session" });
    try {
      await linkPresence(id);
      return json(res, 200, { ok: true });
    } catch (err) {
      return json(res, statusFor(err), { error: err.code || "error" });
    }
  }

  return json(res, 404, { error: "Not found" });
}
