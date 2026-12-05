
let readyPromise = null;

export const dbConfigured = () => Boolean(process.env.HOST_DB && process.env.NAME_DB && process.env.USER_DB);

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS cosmo_users (
    discord_id VARCHAR(32) NOT NULL PRIMARY KEY,
    username VARCHAR(100) NOT NULL,
    global_name VARCHAR(100) NULL,
    avatar VARCHAR(64) NULL,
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

export function getPool() {
  if (!dbConfigured()) return Promise.resolve(null);
  if (!readyPromise) {
    readyPromise = (async () => {
      const mysql = (await import("mysql2/promise")).default;
      const pool = mysql.createPool({
        host: process.env.HOST_DB,
        port: Number(process.env.PORT_DB || 3306),
        database: process.env.NAME_DB,
        user: process.env.USER_DB,
        password: process.env.CONTRA_DB || "",
        waitForConnections: true,
        connectionLimit: 5,
        charset: "utf8mb4",
      });
      for (const sql of SCHEMA) await pool.query(sql);
      return pool;
    })().catch((err) => {
      readyPromise = null; 
      console.error("[db] no se pudo conectar:", err.message);
      throw err;
    });
  }
  return readyPromise;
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
  const { rows } = await pool.query("SELECT rpc_token FROM users WHERE discord_id = $1", [id]);
  return rows[0]?.rpc_token || null;
}

export async function setRpcToken(id, sealed) {
  await pool.query("UPDATE users SET rpc_token = $1 WHERE discord_id = $2", [sealed, id]);
}

export async function clearRpcToken(id) {
  await pool.query("UPDATE users SET rpc_token = NULL WHERE discord_id = $1", [id]);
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
