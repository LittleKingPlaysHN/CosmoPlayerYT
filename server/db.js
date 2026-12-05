export const dbConfigured = () => Boolean(process.env.HOST_DB && process.env.NAME_DB && process.env.USER_DB);

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS cosmo_users (
    discord_id VARCHAR(32) NOT NULL PRIMARY KEY,
    username VARCHAR(100) NOT NULL,
    global_name VARCHAR(100) NULL,
    avatar VARCHAR(64) NULL,
    rpc_token LONGTEXT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_login TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS cosmo_user_data (
    discord_id VARCHAR(32) NOT NULL PRIMARY KEY,
    liked LONGTEXT NULL,
    recent LONGTEXT NULL,
    playlists LONGTEXT NULL,
    settings LONGTEXT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
];

// Para tablas cosmo_users que ya existían sin la columna rpc_token.
// Si la columna ya existe, MySQL responde con error 1060 y se ignora.
const MIGRATIONS = [`ALTER TABLE cosmo_users ADD COLUMN rpc_token LONGTEXT NULL`];

// Vercel (serverless): el MySQL del hosting solo permite pocas conexiones (max_user_connections).
// Por eso NO se mantiene un pool: cada consulta abre una conexión, la usa y la cierra,
// y como máximo hay MAX_CONN abiertas a la vez por instancia.
const MAX_CONN = 2;
let active = 0;
const waiting = [];
let schemaPromise = null;

const acquire = () => new Promise((resolve) => { if (active < MAX_CONN) { active++; resolve(); } else waiting.push(resolve); });
const release = () => { const next = waiting.shift(); if (next) next(); else active--; };

async function openConnection() {
  const mysql = (await import("mysql2/promise")).default;
  return mysql.createConnection({
    host: process.env.HOST_DB,
    port: Number(process.env.PORT_DB || 3306),
    database: process.env.NAME_DB,
    user: process.env.USER_DB,
    password: process.env.CONTRA_DB || "",
    charset: "utf8mb4",
    connectTimeout: 10000,
  });
}

async function run(sql, params) {
  await acquire();
  let conn;
  try {
    conn = await openConnection();
    return await conn.query(sql, params);
  } finally {
    if (conn) conn.end().catch(() => {});
    release();
  }
}

function ensureSchema() {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      for (const sql of SCHEMA) await run(sql);
      for (const sql of MIGRATIONS) {
        try { await run(sql); } catch (err) { if (err.errno !== 1060) throw err; }
      }
    })().catch((err) => {
      schemaPromise = null;
      console.error("[db] no se pudo conectar:", err.message);
      throw err;
    });
  }
  return schemaPromise;
}

export function getPool() {
  if (!dbConfigured()) return Promise.resolve(null);
  return ensureSchema().then(() => ({ query: run }));
}

export async function upsertUser(u) {
  const pool = await getPool();
  if (!pool) return;
  await pool.query(
    `INSERT INTO cosmo_users (discord_id, username, global_name, avatar) VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE username = VALUES(username), global_name = VALUES(global_name), avatar = VALUES(avatar), last_login = CURRENT_TIMESTAMP`,
    [u.id, u.username, u.global_name || null, u.avatar || null]
  );
}

export async function getUser(id) {
  const pool = await getPool();
  if (!pool) return null;
  const [rows] = await pool.query("SELECT discord_id, username, global_name, avatar FROM cosmo_users WHERE discord_id = ?", [id]);
  return rows[0] || null;
}

const parse = (text, fallback) => {
  try { const v = JSON.parse(text); return v ?? fallback; } catch { return fallback; }
};

export async function getUserData(id) {
  const pool = await getPool();
  if (!pool) return null;
  const [rows] = await pool.query("SELECT liked, recent, playlists, settings FROM cosmo_user_data WHERE discord_id = ?", [id]);
  if (!rows[0]) return null;
  return {
    liked: parse(rows[0].liked, []),
    recent: parse(rows[0].recent, []),
    playlists: parse(rows[0].playlists, []),
    settings: parse(rows[0].settings, {}),
  };
}

export async function getRpcToken(id) {
  const pool = await getPool();
  if (!pool) return null;
  const [rows] = await pool.query("SELECT rpc_token FROM cosmo_users WHERE discord_id = ?", [id]);
  return rows[0]?.rpc_token || null;
}

export async function setRpcToken(id, sealed) {
  const pool = await getPool();
  if (!pool) return;
  await pool.query("UPDATE cosmo_users SET rpc_token = ? WHERE discord_id = ?", [sealed, id]);
}

export async function clearRpcToken(id) {
  const pool = await getPool();
  if (!pool) return;
  await pool.query("UPDATE cosmo_users SET rpc_token = NULL WHERE discord_id = ?", [id]);
}

export async function saveUserData(id, d) {
  const pool = await getPool();
  if (!pool) return;
  await pool.query(
    `INSERT INTO cosmo_user_data (discord_id, liked, recent, playlists, settings) VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE liked = VALUES(liked), recent = VALUES(recent), playlists = VALUES(playlists), settings = VALUES(settings)`,
    [id, JSON.stringify(d.liked), JSON.stringify(d.recent), JSON.stringify(d.playlists), JSON.stringify(d.settings)]
  );
}
