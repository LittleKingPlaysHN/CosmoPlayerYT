// Ayudante local de Cosmo: corre en TU PC y habla con Discord de escritorio por IPC.
// La web (https://cosmo-music.vercel.app) le manda la canción desde el navegador.
// Uso:  npm run rpc      (déjalo abierto mientras usas la web)
import http from "http";
import { setActivity } from "./ipc.js";

const PORT = Number(process.env.RPC_HELPER_PORT || 6480);
const ALLOWED = (process.env.RPC_ALLOWED_ORIGINS || "https://cosmo-music.vercel.app,http://localhost:3000,http://localhost:5173")
  .split(",").map((s) => s.trim()).filter(Boolean);

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin || "";
  const allowed = ALLOWED.includes(origin);
  const cors = allowed
    ? {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Allow-Private-Network": "true",
        "Access-Control-Allow-Local-Network": "true",
        "Vary": "Origin",
      }
    : {};
  const reply = (code, obj) => {
    res.writeHead(code, { "Content-Type": "application/json", ...cors });
    res.end(JSON.stringify(obj));
  };

  if (req.method === "OPTIONS") { res.writeHead(allowed ? 204 : 403, cors); return res.end(); }
  if (!allowed) return reply(403, { error: "origin-not-allowed" });

  if (req.method === "GET" && req.url === "/ping") return reply(200, { ok: true });

  if (req.method === "POST" && req.url === "/activity") {
    let raw = "";
    for await (const c of req) { raw += c; if (raw.length > 20000) return reply(413, { error: "too-large" }); }
    let body = {};
    try { body = JSON.parse(raw || "{}"); } catch { /* vacío */ }
    const r = await setActivity(body.clientId, body.activity);
    return reply(r.ok ? 200 : 503, r);
  }
  reply(404, { error: "not-found" });
});

process.on("uncaughtException", (e) => console.error("error:", e.message));
server.listen(PORT, "127.0.0.1", () => {
  console.log(`Cosmo RPC helper listo en http://127.0.0.1:${PORT}`);
  console.log("Abre Discord de escritorio y activa la presencia en la web. Orígenes permitidos:", ALLOWED.join(", "));
});
