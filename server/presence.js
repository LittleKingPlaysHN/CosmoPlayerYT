// Rich Presence de Discord por IPC (pipe local). No usa RPC Origins ni OAuth:
// solo necesita el Client ID y Discord de escritorio abierto en el MISMO equipo que este servidor.
import net from "net";
import fs from "fs";
import path from "path";

let sock = null;
let ready = false;
let curClient = "";
let connecting = null;

function pipePaths(i) {
  if (process.platform === "win32") return [`\\\\?\\pipe\\discord-ipc-${i}`];
  const base = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || process.env.TMP || process.env.TEMP || "/tmp";
  return [
    path.join(base, `discord-ipc-${i}`),
    path.join(base, "app", "com.discordapp.Discord", `discord-ipc-${i}`), // flatpak
    path.join(base, "snap.discord", `discord-ipc-${i}`), // snap
  ];
}

function pack(op, data) {
  const body = Buffer.from(JSON.stringify(data));
  const head = Buffer.alloc(8);
  head.writeInt32LE(op, 0);
  head.writeInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

function tryPipe(file, clientId) {
  return new Promise((resolve) => {
    const s = net.createConnection(file);
    let buf = Buffer.alloc(0);
    let done = false;
    const fail = () => { if (!done) { done = true; try { s.destroy(); } catch {} resolve(null); } };
    const timer = setTimeout(fail, 4000);
    s.on("error", fail);
    s.on("connect", () => s.write(pack(0, { v: 1, client_id: clientId })));
    s.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 8) {
        const len = buf.readInt32LE(4);
        if (buf.length < 8 + len) break;
        let msg = {};
        try { msg = JSON.parse(buf.slice(8, 8 + len).toString()); } catch {}
        buf = buf.slice(8 + len);
        if (msg.evt === "READY" && !done) { done = true; clearTimeout(timer); resolve(s); }
        if (msg.evt === "ERROR" && !done) fail();
      }
    });
    s.on("close", fail);
  });
}

async function connect(clientId) {
  for (let i = 0; i < 10; i++) {
    for (const file of pipePaths(i)) {
      if (process.platform !== "win32" && !fs.existsSync(file)) continue;
      const s = await tryPipe(file, clientId);
      if (s) {
        sock = s; ready = true; curClient = clientId;
        s.on("close", () => { if (sock === s) { sock = null; ready = false; } });
        s.on("error", () => {});
        return true;
      }
    }
  }
  return false;
}

async function ensure(clientId) {
  if (sock && ready && curClient === clientId) return true;
  if (sock) { try { sock.destroy(); } catch {} sock = null; ready = false; }
  if (!connecting) connecting = connect(clientId).finally(() => { connecting = null; });
  return connecting;
}

export async function setActivity(clientId, activity) {
  if (!/^\d{5,25}$/.test(String(clientId))) return { ok: false, error: "invalid-client" };
  if (!(await ensure(String(clientId)))) return { ok: false, error: "no-discord" };
  sock.write(pack(1, {
    cmd: "SET_ACTIVITY",
    args: { pid: process.pid, activity: activity || null },
    nonce: Math.random().toString(36).slice(2),
  }));
  return { ok: true };
}
