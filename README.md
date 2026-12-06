# Cosmo Player

English | [Español](README.es.md)

A web music player with a purple/dark interface, synced lyrics, Discord sign-in and cloud-saved favorites. It is based on **[Monochrome](https://github.com/ayliee/Monochrome)** and adapted with its own interface, Discord accounts and Vercel deployment.

> **Project status: work in progress.** Most of it works, but **Discord Rich Presence (RPC) is not finished yet** and there are known bugs. See [RPC status](#rpc-status-discord-rich-presence) and [Known bugs](#known-bugs). If you want to help finish it, pull requests are welcome.

---

## Credits

- **[ayliee/Monochrome](https://github.com/ayliee/Monochrome)**: the original project this player is based on. All credit for the idea and the foundation goes to them.
- Data sources used by the server:
  - [LRCLIB](https://lrclib.net): synced lyrics.
  - [iTunes Search API](https://developer.apple.com/library/archive/documentation/AudioVideo/Conceptual/iTuneSearchAPI/): catalog, covers and metadata.
  - [Audius](https://audius.co): alternative catalog and search.
  - [YouTube](https://www.youtube.com): playback through the official embedded player (iframe).
- Typeface: Chillax.

> Before choosing a license for this repository, check Monochrome's license and respect it.

---

## What it does

- Search for songs, albums and artists, and browse by genre.
- Playback through the YouTube player (iframe) and system media controls (Media Session).
- Synced lyrics (LRCLIB).
- Favorites, recents and settings (theme, color, font, ES/EN language, effects, volume).
- **Discord sign-in**: saves favorites, recents, playlists and settings in a MySQL database so you have them on all your devices. Without signing in, everything is stored only in the browser (`localStorage`).
- Show what you listen to on Discord (Rich Presence): **in development**.

---

## Tech stack

| Part | Technology |
|---|---|
| Interface | React 18 + Vite 5 |
| Server | Node.js (ES modules), no framework: native `http` |
| Database | MySQL (`mysql2`) |
| Accounts | Discord OAuth2 + signed session cookie |
| Deployment | Locally with Node, or Vercel (static interface + function in `api/`) |

---

## Structure

```
.
|- api/                 Vercel serverless function (forwards /api/* to the server)
|- client/
|  |- public/           Fonts and logo
|  |- src/
|  |  |- App.jsx        The whole interface and player logic
|  |  |- api.js         Backend calls
|  |  |- presence.js    Rich Presence client (calls /api/presence)
|  |  |- genres.js      Genres
|  |  `- icons.jsx      Icons
|  `- vite.config.js    Builds to client/www
|- server/
|  |- index.js          HTTP server and /api routes (search, lyrics, covers...)
|  |- auth.js           Discord login, session, user data, presence routes
|  |- db.js             MySQL: creates the tables by itself and stores data
|  `- presence.js       IPC bridge to the Discord desktop app (RPC)
|- vercel.json
|- package.json
`- .env.example         Environment variables template
```

---

## Try it on your PC

You need **Node.js 18 or newer**.

```bash
git clone <YOUR-REPO-URL>
cd <folder>
npm install

# 1. Create your variables file
cp .env.example .env          # on Windows: copy .env.example .env
# 2. Edit .env with your values (see next section)

# 3. Build the interface and start
npm run build
npm run dev
```

Open **http://localhost:3000**.

### Try it without an account (minimal mode)

You do not need Discord or a database to try the player. Without variables, the server still starts and:

- Search, genres, lyrics and playback work.
- Favorites and recents are saved in your browser.
- **Settings > Account** shows *"Not available: Discord/MySQL is not configured on the server"*. This is expected.

### Check that the server responds

| URL | Expected output |
|---|---|
| `/api/health` | `{"ok":true,...}` |
| `/api/auth/me` | `"configured":true,"db":true` if Discord and MySQL are set up correctly |

---

## Environment variables

Copy `.env.example` to `.env` and fill it in. **Never commit your `.env` to Git** (it is already in `.gitignore`).

| Variable | Required? | Purpose |
|---|---|---|
| `HOST_DB`, `PORT_DB`, `NAME_DB`, `USER_DB`, `CONTRA_DB` | For accounts | MySQL connection |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | For accounts | Discord application |
| `SESSION_SECRET` | For accounts | Signs the session cookies (long random string) |
| `DISCORD_REDIRECT_URI` | For accounts | Login callback (`.../api/auth/callback`) |
| `DISCORD_RPC_REDIRECT_URI` | RPC only | Redirect used when linking presence (`http://127.0.0.1`) |
| `PORT` | No | Local port (default 3000) |
| `YT_DLP_PATH` | No | Path to `yt-dlp` if you want it as a fallback (not available on Vercel) |

Generate a `SESSION_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### Set up the Discord application

1. Create an application in the [Discord Developer Portal](https://discord.com/developers/applications).
2. Under **OAuth2 > Redirects**, add:
   - `http://localhost:3000/api/auth/callback`
   - `https://YOUR-DOMAIN.vercel.app/api/auth/callback` (if you deploy it)
   - `http://127.0.0.1` (RPC only)
3. Copy the **Client ID** and **Client Secret** into your `.env`.

### Database

An empty MySQL/MariaDB database is enough. The server **creates the tables by itself** on first use:

- `cosmo_users`: Discord accounts.
- `cosmo_user_data`: favorites, recents, playlists and settings.

---

## Deploying on Vercel

1. Push the repo to GitHub and import it in Vercel.
2. Vercel picks up `vercel.json` (the interface is built to `client/www`).
3. In **Settings > Environment Variables**, add the variables from your `.env` (with `DISCORD_REDIRECT_URI` pointing to your Vercel domain).
4. Add that same URL to the Discord Redirects.
5. Trigger a **Redeploy** (new variables only apply to new deployments).

**Important for the database:** Vercel has no fixed IP, so your MySQL must accept connections from the internet. Also, many hosts limit simultaneous connections per user (`max_user_connections`); that is why `server/db.js` **does not use a pool**: it opens one connection per query, closes it, and limits to 2 simultaneous connections per instance.

---

## RPC status (Discord Rich Presence)

> **This feature is NOT finished.** It is the main thing still left to complete.

### How it is designed today

```
Browser (client/src/presence.js)
   |
   |  POST /api/presence
   v
server/auth.js
   |
   v
server/presence.js
   |
   |  IPC (local pipe)
   v
Discord desktop app
```

1. The web page sends the current song to `/api/presence`.
2. `server/presence.js` connects over **IPC** (named pipe `discord-ipc-N`) to the Discord desktop app **on the same machine where the server runs**.
3. The first time, it asks for permission inside Discord (`AUTHORIZE`, scopes `identify rpc rpc.activities.write`), stores the token **encrypted** (AES-256-GCM) in `cosmo_users.rpc_token` and refreshes it automatically.
4. It sends `SET_ACTIVITY`, limited to 5 updates every 20 seconds.

### What is missing / why it does not work yet

- **It does not work on Vercel.** The server is in the cloud and cannot reach each user's Discord desktop app. It only makes sense when running the project on your own PC (`npm run dev`, then `http://localhost:3000`) with the Discord desktop app open.
- **It has not been tested end to end.** The linking flow (`/api/presence/link`) and token refresh need real-world testing.
- **`rpc.activities.write` scope:** Discord only grants it to the app owner and *App Testers* (max 50), unless the app is approved by Discord. Other users will not be able to use it.
- **RPC Origins is not available** in the portal for this app, so it is not possible to connect over WebSocket (`ws://127.0.0.1:6463`) directly from the browser: Discord answers with error `4001 invalid origin`.
- **One user per machine design:** since it talks to the Discord installed on the server, it does not work for a shared server with several users.
- Leftover code from an earlier attempt (RPC from the browser): the `/api/discord/rpc-token` route and several error texts in `presenceLabel()` in `App.jsx` are no longer used.

### Possible ways to finish it

| Option | Idea | Downsides |
|---|---|---|
| **A. Local only** | Keep it as is and document that presence requires running Cosmo on your PC | Does not work for the public website |
| **B. Desktop app** (Electron/Tauri) | Package Cosmo; the local process talks to Discord over IPC | An installer must be distributed |
| **C. Small local helper** | A script on the user's PC that the web page sends the song to (`127.0.0.1`) | The user must install/run it |
| **D. Discord approval** | Request RPC access for the app and use RPC Origins | Depends on Discord |

If you want to take this on, open an *issue* saying which option you prefer.

---

## Known bugs

1. **Discord presence:** does not work on the published website (see the previous section).
2. **In-memory cache:** searches, lyrics and genres are cached in memory. On Vercel the cache resets often, so some requests are slower.
3. **Function time limit:** 30 s (`vercel.json`). Slow requests may be cut off.
4. **`yt-dlp` is not on Vercel:** the server searches YouTube directly and uses `yt-dlp` only as an optional fallback. If YouTube changes its internal format, search may stop returning results.
5. **MySQL connection limit:** if your host allows very few, you will see `max_user_connections` in the logs. Connections opened by earlier versions may take a few minutes to be released.
6. **Mixed languages:** some newer texts only have a partial ES/EN version.
7. **One huge interface file:** `App.jsx` holds almost all the logic (over 1,600 lines). It should be split into components.
8. **No automated tests.**

Found another one? Open an *issue* with: what you did, what you expected, what happened, and the browser console message (F12 > Console) or the server logs.

---

## Server API

| Route | Method | Description |
|---|---|---|
| `/api/health` | GET | Server status |
| `/api/search` | GET | Loads a collection from a URL |
| `/api/browse` | GET | Browse content |
| `/api/genres`, `/api/genre`, `/api/genre-meta` | GET | Genres |
| `/api/collection` | GET | Album / list |
| `/api/videos` | GET | Video search |
| `/api/resolve` | GET | Finds the video for a song |
| `/api/lyrics` | GET | Lyrics (LRCLIB) |
| `/api/cover` | GET | Covers |
| `/api/auth/login`, `/api/auth/callback` | GET | Discord sign-in |
| `/api/auth/me` | GET | Current session and configuration status |
| `/api/auth/logout` | POST | Sign out |
| `/api/user/data` | GET/PUT | Favorites, recents, playlists and settings |
| `/api/presence`, `/api/presence/link` | POST | Rich Presence (in development) |

---

## Contributing

1. Fork the repo and create a branch: `git checkout -b my-change`.
2. Test locally (`npm run build && npm run dev`).
3. Open a Pull Request explaining what changes and how to test it.

**Security:** do not publish `.env`, database passwords or the *Client Secret*. If they were ever committed to Git, change them even if you already deleted them (they stay in the history).

---

## License

To be decided. First check the license of [Monochrome](https://github.com/ayliee/Monochrome).
