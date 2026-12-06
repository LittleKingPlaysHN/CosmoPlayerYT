# Cosmo Player

[English](README.md) | Español

Reproductor de música web con interfaz en morado/oscuro, letras sincronizadas, inicio de sesión con Discord y favoritos guardados en la nube. Está basado en **[Monochrome](https://github.com/ayliee/Monochrome)** y adaptado con una interfaz propia, cuentas con Discord y despliegue en Vercel.

> **Estado del proyecto: en desarrollo.** La mayor parte funciona, pero la **Rich Presence de Discord (RPC) aún no está terminada** y hay bugs conocidos. Mira [Estado del RPC](#estado-del-rpc-discord-rich-presence) y [Bugs conocidos](#bugs-conocidos). Si quieres ayudar a terminarlo, los PRs son bienvenidos.

---

## Créditos

- **[ayliee/Monochrome](https://github.com/ayliee/Monochrome)**: proyecto original en el que se basa este reproductor. Todo el crédito de la idea y la base es suyo.
- Fuentes de datos que usa el servidor:
  - [LRCLIB](https://lrclib.net): letras sincronizadas.
  - [iTunes Search API](https://developer.apple.com/library/archive/documentation/AudioVideo/Conceptual/iTuneSearchAPI/): catálogo, portadas y metadatos.
  - [Audius](https://audius.co): catálogo y búsqueda alternativa.
  - [YouTube](https://www.youtube.com): reproducción mediante el reproductor oficial incrustado (iframe).
- Tipografía: Chillax.

> Antes de elegir una licencia para este repositorio, revisa la licencia de Monochrome y respétala.

---

## Qué hace

- Búsqueda de canciones, álbumes y artistas, y exploración por géneros.
- Reproducción con el reproductor de YouTube (iframe) y control desde el sistema (Media Session).
- Letras sincronizadas (LRCLIB).
- Favoritos, recientes y ajustes (tema, color, fuente, idioma ES/EN, efectos, volumen).
- **Inicio de sesión con Discord**: guarda favoritos, recientes, playlists y ajustes en una base de datos MySQL para tenerlos en todos tus dispositivos. Sin sesión, todo se guarda solo en el navegador (`localStorage`).
- Mostrar en Discord lo que escuchas (Rich Presence): **en desarrollo**.

---

## Tecnología

| Parte | Tecnología |
|---|---|
| Interfaz | React 18 + Vite 5 |
| Servidor | Node.js (ES modules), sin framework: `http` nativo |
| Base de datos | MySQL (`mysql2`) |
| Cuentas | OAuth2 de Discord + cookie de sesión firmada |
| Despliegue | Local con Node, o Vercel (interfaz estática + función en `api/`) |

---

## Estructura

```
.
|- api/                 Función serverless de Vercel (reenvía /api/* al servidor)
|- client/
|  |- public/           Fuentes y logo
|  |- src/
|  |  |- App.jsx        Toda la interfaz y la lógica del reproductor
|  |  |- api.js         Llamadas al backend
|  |  |- presence.js    Cliente de la Rich Presence (llama a /api/presence)
|  |  |- genres.js      Géneros
|  |  `- icons.jsx      Iconos
|  `- vite.config.js    Compila a client/www
|- server/
|  |- index.js          Servidor HTTP y rutas /api (búsqueda, letras, portadas...)
|  |- auth.js           Login con Discord, sesión, datos de usuario, rutas de presencia
|  |- db.js             MySQL: crea las tablas solas y guarda datos
|  `- presence.js       Puente IPC con Discord de escritorio (RPC)
|- vercel.json
|- package.json
`- .env.example         Plantilla de variables de entorno
```

---

## Probarlo en tu PC

Necesitas **Node.js 18 o superior**.

```bash
git clone <URL-DE-TU-REPO>
cd <carpeta>
npm install

# 1. Crea tu archivo de variables
cp .env.example .env          # en Windows: copy .env.example .env
# 2. Edita .env con tus datos (ver sección siguiente)

# 3. Compila la interfaz y arranca
npm run build
npm run dev
```

Abre **http://localhost:3000**.

### Probar sin cuenta (modo mínimo)

No necesitas Discord ni base de datos para probar el reproductor. Sin variables, el servidor arranca igual y:

- La búsqueda, géneros, letras y reproducción funcionan.
- Favoritos y recientes se guardan en tu navegador.
- En **Ajustes > Cuenta** aparece *"No disponible: falta configurar Discord/MySQL en el servidor"*. Es normal.

### Comprobar que el servidor responde

| URL | Qué debe salir |
|---|---|
| `/api/health` | `{"ok":true,...}` |
| `/api/auth/me` | `"configured":true,"db":true` si Discord y MySQL están bien configurados |

---

## Variables de entorno

Copia `.env.example` a `.env` y rellénalo. **Nunca subas tu `.env` a Git** (ya está en `.gitignore`).

| Variable | ¿Obligatoria? | Para qué sirve |
|---|---|---|
| `HOST_DB`, `PORT_DB`, `NAME_DB`, `USER_DB`, `CONTRA_DB` | Para cuentas | Conexión a MySQL |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | Para cuentas | Aplicación de Discord |
| `SESSION_SECRET` | Para cuentas | Firma las cookies de sesión (cadena larga y aleatoria) |
| `DISCORD_REDIRECT_URI` | Para cuentas | Callback del login (`.../api/auth/callback`) |
| `DISCORD_RPC_REDIRECT_URI` | Solo RPC | Redirect usado al vincular la presencia (`http://127.0.0.1`) |
| `PORT` | No | Puerto local (por defecto 3000) |
| `YT_DLP_PATH` | No | Ruta a `yt-dlp` si lo quieres como respaldo (no existe en Vercel) |

Generar un `SESSION_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### Configurar la aplicación de Discord

1. Crea una aplicación en el [Discord Developer Portal](https://discord.com/developers/applications).
2. En **OAuth2 > Redirects**, agrega:
   - `http://localhost:3000/api/auth/callback`
   - `https://TU-DOMINIO.vercel.app/api/auth/callback` (si lo despliegas)
   - `http://127.0.0.1` (solo para el RPC)
3. Copia el **Client ID** y el **Client Secret** a tu `.env`.

### Base de datos

Basta una base MySQL/MariaDB vacía. El servidor **crea las tablas solo** al primer uso:

- `cosmo_users`: cuentas de Discord.
- `cosmo_user_data`: favoritos, recientes, playlists y ajustes.

---

## Despliegue en Vercel

1. Sube el repo a GitHub e impórtalo en Vercel.
2. Vercel detecta `vercel.json` (la interfaz se compila a `client/www`).
3. En **Settings > Environment Variables** agrega las variables del `.env` (con `DISCORD_REDIRECT_URI` apuntando a tu dominio de Vercel).
4. Agrega esa misma URL en los Redirects de Discord.
5. Haz **Redeploy** (las variables nuevas solo se aplican en deploys nuevos).

**Importante para la base de datos:** Vercel no tiene IP fija, así que tu MySQL debe aceptar conexiones desde internet. Además, muchos hostings limitan las conexiones simultáneas por usuario (`max_user_connections`); por eso `server/db.js` **no usa pool**: abre una conexión por consulta, la cierra y limita a 2 simultáneas por instancia.

---

## Estado del RPC (Discord Rich Presence)

> **Esta función NO está terminada.** Es lo principal que falta por completar.

### Cómo está planteado hoy

```
Navegador (client/src/presence.js)
   |
   |  POST /api/presence
   v
server/auth.js
   |
   v
server/presence.js
   |
   |  IPC (pipe local)
   v
Discord de escritorio
```

1. La web manda la canción actual a `/api/presence`.
2. `server/presence.js` se conecta por **IPC** (named pipe `discord-ipc-N`) al Discord de escritorio **de la misma máquina donde corre el servidor**.
3. La primera vez pide permiso dentro de Discord (`AUTHORIZE`, scopes `identify rpc rpc.activities.write`), guarda el token **cifrado** (AES-256-GCM) en `cosmo_users.rpc_token` y lo refresca solo.
4. Envía `SET_ACTIVITY` limitado a 5 actualizaciones cada 20 segundos.

### Qué falta / por qué no funciona aún

- **No funciona en Vercel.** El servidor está en la nube y no puede alcanzar el Discord de escritorio de cada usuario. Solo tiene sentido ejecutando el proyecto en tu propio PC (`npm run dev`, luego `http://localhost:3000`) con Discord de escritorio abierto.
- **No está probado de extremo a extremo.** El flujo de vinculación (`/api/presence/link`) y la renovación de tokens necesitan pruebas reales.
- **Permiso `rpc.activities.write`:** Discord solo lo concede al dueño de la app y a los *App Testers* (máx. 50), salvo que la app sea aprobada por Discord. Otros usuarios no podrán usarlo.
- **RPC Origins no está disponible** en el portal para esta app, así que no se puede conectar por WebSocket (`ws://127.0.0.1:6463`) directamente desde el navegador: Discord responde con el error `4001 invalid origin`.
- **Diseño de un solo usuario por máquina:** como habla con el Discord instalado en el servidor, no sirve para un servidor compartido con varios usuarios.
- Código sobrante de un intento anterior (RPC desde el navegador): la ruta `/api/discord/rpc-token` y varios textos de error en `presenceLabel()` de `App.jsx` ya no se usan.

### Caminos posibles para terminarlo

| Opción | Idea | Contras |
|---|---|---|
| **A. Solo local** | Dejarlo como está y documentar que la presencia requiere ejecutar Cosmo en tu PC | No sirve para la web pública |
| **B. App de escritorio** (Electron/Tauri) | Empaquetar Cosmo; el proceso local habla con Discord por IPC | Hay que distribuir un instalador |
| **C. Ayudante local pequeño** | Un script en el PC del usuario al que la web le manda la canción (`127.0.0.1`) | El usuario debe instalarlo/ejecutarlo |
| **D. Aprobación de Discord** | Pedir acceso a RPC para la app y usar RPC Origins | Depende de Discord |

Si quieres tomar esto, abre un *issue* indicando la opción que prefieres.

---

## Bugs conocidos

1. **Presencia de Discord:** no funciona en la web publicada (ver sección anterior).
2. **Caché en memoria:** búsquedas, letras y géneros se cachean en memoria. En Vercel la caché se reinicia a menudo, así que algunas peticiones tardan más.
3. **Tiempo límite de las funciones:** 30 s (`vercel.json`). Peticiones lentas pueden cortarse.
4. **`yt-dlp` no está en Vercel:** el servidor busca directo en YouTube y usa `yt-dlp` solo como respaldo opcional. Si YouTube cambia su formato interno, la búsqueda puede dejar de devolver resultados.
5. **Límite de conexiones MySQL:** si tu hosting permite muy pocas, verás `max_user_connections` en los logs. Las conexiones abiertas por versiones anteriores pueden tardar unos minutos en liberarse.
6. **Mezcla de idiomas:** algunos textos nuevos solo tienen versión ES/EN parcial.
7. **Una sola gran pieza de interfaz:** `App.jsx` concentra casi toda la lógica (más de 1.600 líneas). Conviene dividirlo en componentes.
8. **Sin pruebas automáticas** (tests).

¿Encontraste otro? Abre un *issue* con: qué hiciste, qué esperabas, qué pasó, y el mensaje de la consola del navegador (F12 > Console) o de los logs del servidor.

---

## API del servidor

| Ruta | Método | Descripción |
|---|---|---|
| `/api/health` | GET | Estado del servidor |
| `/api/search` | GET | Carga una colección a partir de una URL |
| `/api/browse` | GET | Contenido de exploración |
| `/api/genres`, `/api/genre`, `/api/genre-meta` | GET | Géneros |
| `/api/collection` | GET | Álbum / lista |
| `/api/videos` | GET | Búsqueda de videos |
| `/api/resolve` | GET | Encuentra el video para una canción |
| `/api/lyrics` | GET | Letras (LRCLIB) |
| `/api/cover` | GET | Portadas |
| `/api/auth/login`, `/api/auth/callback` | GET | Inicio de sesión con Discord |
| `/api/auth/me` | GET | Sesión actual y estado de configuración |
| `/api/auth/logout` | POST | Cerrar sesión |
| `/api/user/data` | GET/PUT | Favoritos, recientes, playlists y ajustes |
| `/api/presence`, `/api/presence/link` | POST | Rich Presence (en desarrollo) |

---

## Contribuir

1. Haz un fork y crea una rama: `git checkout -b mi-cambio`.
2. Prueba en local (`npm run build && npm run dev`).
3. Abre un Pull Request explicando qué cambia y cómo probarlo.

**Seguridad:** no publiques `.env`, contraseñas de base de datos ni el *Client Secret*. Si alguna vez se subieron a Git, cámbialos aunque ya los hayas borrado (siguen en el historial).

---

## Licencia

Pendiente de definir. Revisa primero la licencia de [Monochrome](https://github.com/ayliee/Monochrome).
