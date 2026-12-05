import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  browseHome,
  coverUrl,
  fetchLyrics,
  formatTime,
  loadCollection,
  loadGenre,
  loadGenreMeta,
  parseLrc,
  prefetch,
  resolveTrack,
  audiusStreamUrl,
  authMe,
  authLogout,
  loadUserData,
  saveUserData,
  searchCatalog,
  searchVideos,
  trackKey,
} from "./api.js";
import { GENRES } from "./genres.js";
import { createPresence, buildActivity } from "./presence.js";

import {
  BackIcon,
  BrowseIcon,
  ClockIcon,
  CloseIcon,
  GearIcon,
  HeartIcon,
  HomeIcon,
  LibraryIcon,
  MoreIcon,
  MusicIcon,
  NextIcon,
  PauseIcon,
  MicIcon,
  PlayIcon,
  PrevIcon,
  QueueIcon,
  RepeatIcon,
  SearchIcon,
  ShuffleIcon,
  VolumeIcon,
  VideoIcon,
} from "./icons.jsx";

const LS_LIKED = "mc-liked";
const LS_RECENT = "mc-recent";
const LS_VOL = "mc-vol";
const LS_THEME = "mc-theme";
const LS_ACCENT = "mc-accent-v2"; // v2: aplica el morado por defecto aunque ya hubiera otro color guardado
const LS_BACKGROUND = "mc-background";
const LS_EFFECTS = "mc-effects";
const LS_LANGUAGE = "mc-language";
const LS_FONT = "mc-font-v2"; // v2: fuerza Chillax por defecto aunque ya hubiera otra guardada
// Para añadir otra fuente: copia el archivo a client/public, declara su @font-face y agrega una línea aquí.
const FONT_OPTIONS = [
  ["chillax", "Chillax", '"Chillax", Inter, "Noto Sans", system-ui, sans-serif'],
  ["inter", "Inter", 'Inter, "Noto Sans", system-ui, sans-serif'],
  ["rounded", "Trebuchet", '"Trebuchet MS", Arial, sans-serif'],
  ["classic", "Georgia", 'Georgia, "Times New Roman", serif'],
  ["system", "System", "system-ui, -apple-system, sans-serif"],
];
const LS_MOTION = "mc-motion";
const LS_SCROLL = "mc-scroll";
const LS_PRESENCE = "mc-presence";
const LS_SYNCED = "mc-synced-user";
const DEFAULT_ACCENT = "#892bfd";
const YT_SCRIPT = "https://www.youtube.com/iframe_api";

function loadJson(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

function Art({ src, alt, className, onClick }) {
  const url = src ? coverUrl(src) : "";
  if (!url) return <div className={className} onClick={onClick} />;
  return <img className={className} src={url} alt={alt || ""} onClick={onClick} draggable={false} />;
}

function NavButton({ id, current, onClick, children, label }) {
  return (
    <button className={`nav-btn ${current === id ? "active" : ""}`} onClick={() => onClick(id)} title={label} aria-label={label}>
      {children}
    </button>
  );
}

function SelectMenu({ value, onChange, options, ariaLabel }) {
  const [open, setOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState(null);
  const rootRef = useRef(null);
  const popoverRef = useRef(null);
  const selected = options.find(([optionValue]) => optionValue === value) || options[0];

  useEffect(() => {
    if (!open) return undefined;
    const rect = rootRef.current?.getBoundingClientRect();
    if (rect) {
      const width = Math.min(window.innerWidth - 24, Math.max(180, rect.width));
      const height = Math.min(options.length * 42 + 12, 220);
      const top = rect.bottom + height + 8 <= window.innerHeight - 12 ? rect.bottom + 8 : Math.max(12, rect.top - height - 8);
      const left = Math.max(12, Math.min(window.innerWidth - width - 12, rect.right - width));
      setMenuPosition({ top, left, width });
    }
    const closeOutside = (event) => {
      if (!rootRef.current?.contains(event.target) && !popoverRef.current?.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    document.addEventListener("scroll", closeOutside, true);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
      document.removeEventListener("scroll", closeOutside, true);
    };
  }, [open, options.length]);

  return (
    <div className={`select-menu ${open ? "open" : ""}`} ref={rootRef}>
      <button className="select-trigger" type="button" aria-label={ariaLabel} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((state) => !state)}>
        <span>{selected?.[1]}</span>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 7 5 5 5-5" /></svg>
      </button>
      {open && createPortal(
        <div className="select-popover" ref={popoverRef} style={menuPosition || { visibility: "hidden" }} role="listbox" aria-label={ariaLabel}>
          {options.map(([optionValue, label]) => (
            <button key={optionValue} type="button" role="option" aria-selected={optionValue === value} className={optionValue === value ? "selected" : ""} onClick={() => { onChange(optionValue); setOpen(false); }}>
              <span>{label}</span>{optionValue === value && <span className="select-check" aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
}

const LANGUAGES = [
  ["es", "Español", "España"],
  ["en", "English", "US"],
];

function Flag({ code }) {
  // Banderas vivas: se recortan en círculo mostrando la parte central (España) o la izquierda con el cantón (EE. UU.)
  const stars = [];
  for (let r = 0; r < 9; r++) {
    const cols = r % 2 === 0 ? 6 : 5;
    for (let c = 0; c < cols; c++) {
      stars.push(<circle key={`${r}-${c}`} cx={(r % 2 === 0 ? 1.9 : 3.8) + c * 3.8} cy={1.8 + r * 1.75} r=".55" fill="#fff" />);
    }
  }
  return (
    <span className="lang-flag" aria-hidden="true">
      {code === "es" ? (
        <svg viewBox="0 0 45 30" preserveAspectRatio="xMidYMid slice">
          <rect width="45" height="30" fill="#e8141c" />
          <rect y="7.5" width="45" height="15" fill="#ffd200" />
          <rect x="12" y="10.5" width="3.2" height="9" rx=".6" fill="#d8392b" opacity=".85" />
          <rect x="16" y="11.5" width="4.4" height="7" rx="1.6" fill="#e8141c" opacity=".9" />
        </svg>
      ) : (
        <svg viewBox="0 0 57 30" preserveAspectRatio="xMinYMid slice">
          <rect width="57" height="30" fill="#fff" />
          {[0, 2, 4, 6, 8, 10, 12].map((i) => (
            <rect key={i} y={(i * 30) / 13} width="57" height={30 / 13} fill="#e41e3b" />
          ))}
          <rect width="24" height={(30 * 7) / 13} fill="#1d2b8f" />
          {stars}
        </svg>
      )}
    </span>
  );
}

function LanguageMenu({ value, onChange, ariaLabel }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const rootRef = useRef(null);
  const popRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const rect = rootRef.current?.getBoundingClientRect();
    if (rect) {
      const width = Math.min(window.innerWidth - 24, 260);
      const height = LANGUAGES.length * 54 + 16;
      const top = rect.bottom + height + 10 <= window.innerHeight - 12 ? rect.bottom + 10 : Math.max(12, rect.top - height - 10);
      const left = Math.max(12, Math.min(window.innerWidth - width - 12, rect.right - width));
      setPos({ top, left, width });
    }
    const closeOutside = (e) => {
      if (!rootRef.current?.contains(e.target) && !popRef.current?.contains(e.target)) setOpen(false);
    };
    const closeOnEscape = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    document.addEventListener("scroll", closeOutside, true);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
      document.removeEventListener("scroll", closeOutside, true);
    };
  }, [open]);

  return (
    <div className={`lang-menu ${open ? "open" : ""}`} ref={rootRef}>
      <button className="lang-trigger" type="button" aria-label={ariaLabel} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((s) => !s)}>
        <Flag code={value} />
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 8 4-4 4 4M6 12l4 4 4-4" /></svg>
      </button>
      {open && createPortal(
        <div className="lang-popover" ref={popRef} style={pos || { visibility: "hidden" }} role="listbox" aria-label={ariaLabel}>
          {LANGUAGES.map(([code, name, region]) => (
            <button key={code} type="button" role="option" aria-selected={code === value} className={`lang-option ${code === value ? "selected" : ""}`} onClick={() => { onChange(code); setOpen(false); }}>
              <Flag code={code} />
              <span className="lang-name"><b>{name}</b><small>({region})</small></span>
              {code === value && <svg className="lang-check" viewBox="0 0 20 20" aria-hidden="true"><path d="m4.5 10.5 3.5 3.5 7.5-8" /></svg>}
            </button>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
}

const ExtIcon = () => (
  <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 14 14 6M7.5 6H14v6.5" />
  </svg>
);

function SeekBar({ value, max, onChange, wide }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="seek" style={wide ? { width: "100%", maxWidth: "none" } : undefined}>
      <span>{formatTime(value)}</span>
      <div className="seek-wrap">
        <div className="seek-track">
          <div className="seek-fill" style={{ width: `${pct}%` }} />
        </div>
        <input
          type="range"
          min={0}
          max={max || 0}
          step={0.1}
          value={Math.min(value, max || 0)}
          onChange={(e) => onChange(Number(e.target.value))}
        />
      </div>
      <span>{formatTime(max)}</span>
    </div>
  );
}

export default function App() {
  const ytHostRef = useRef(null);
  const playerRef = useRef(null);
  const ytReady = useRef(false);
  const ytLoading = useRef(false);
  const pendingRef = useRef(null);
  const audioRef = useRef(null);
  const modeRef = useRef("youtube"); // "youtube" | "audio"
  if (!audioRef.current && typeof Audio !== "undefined") {
    audioRef.current = new Audio();
    audioRef.current.preload = "auto";
  }
  // Motor unificado: YouTube (iframe) o audio directo (Audius), como en NexusMusic
  const engine = useMemo(
    () => ({
      play() {
        if (modeRef.current === "audio") audioRef.current?.play().catch(() => {});
        else if (ytReady.current && playerRef.current) playerRef.current.playVideo();
      },
      pause() {
        if (modeRef.current === "audio") audioRef.current?.pause();
        else if (ytReady.current && playerRef.current) playerRef.current.pauseVideo();
      },
      seek(t) {
        if (modeRef.current === "audio") {
          if (audioRef.current) audioRef.current.currentTime = t;
        } else if (ytReady.current && playerRef.current) playerRef.current.seekTo(t, true);
      },
      setVolume(v) {
        if (audioRef.current) audioRef.current.volume = Math.min(1, Math.max(0, v));
        if (ytReady.current && playerRef.current) playerRef.current.setVolume(v * 100);
      },
    }),
    []
  );
  const candidatesRef = useRef([]);
  const genRef = useRef(0);
  const volRef = useRef(1);
  const mutedRef = useRef(false);
  const playingRef = useRef(false);
  const lyricsRef = useRef(null);
  const searchRef = useRef(null);
  const horizontalDrag = useRef(null);

  const [view, setView] = useState("home");
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState(null);
  const [searchTab, setSearchTab] = useState("tracks");
  const [searchOpen, setSearchOpen] = useState(false);
  const [videoQuery, setVideoQuery] = useState("");
  const [videoResults, setVideoResults] = useState([]);
  const [videoLoading, setVideoLoading] = useState(false);
  const [videoError, setVideoError] = useState("");
  const [selectedVideo, setSelectedVideo] = useState(null);
  const [browse, setBrowse] = useState(null);
  const [collection, setCollection] = useState(null);
  const [collectionLoading, setCollectionLoading] = useState(false);

  const [queue, setQueue] = useState([]);
  const [index, setIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState("off");
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(() => Number(localStorage.getItem(LS_VOL) ?? 0.85));
  const [muted, setMuted] = useState(false);
  const [liked, setLiked] = useState(() => loadJson(LS_LIKED, []));
  const [recent, setRecent] = useState(() => loadJson(LS_RECENT, []));
  const [panel, setPanel] = useState(null);
    const [lyrics, setLyrics] = useState(null);
  const [lyricsStatus, setLyricsStatus] = useState("idle");
  const [ctxMenu, setCtxMenu] = useState(null);
  const [theme, setTheme] = useState(() => localStorage.getItem(LS_THEME) || "monochrome");
  const [accent, setAccent] = useState(() => localStorage.getItem(LS_ACCENT) || DEFAULT_ACCENT);
  const [backgroundMode, setBackgroundMode] = useState(() => localStorage.getItem(LS_BACKGROUND) || "ambient");
  const [effects, setEffects] = useState(() => localStorage.getItem(LS_EFFECTS) !== "off");
  const [language, setLanguage] = useState(() => localStorage.getItem(LS_LANGUAGE) || "es");
  const [fontChoice, setFontChoice] = useState(() => localStorage.getItem(LS_FONT) || "chillax");
  const [motionEffects, setMotionEffects] = useState(() => localStorage.getItem(LS_MOTION) !== "off");
  const [scrollMode, setScrollMode] = useState(() => localStorage.getItem(LS_SCROLL) || "smooth");
  const [account, setAccount] = useState({ configured: false, db: false, clientId: null, user: null, loaded: false, authResult: "" });
  const [presenceOn, setPresenceOn] = useState(() => localStorage.getItem(LS_PRESENCE) === "on");
  const [presenceStatus, setPresenceStatus] = useState("off");
  const [syncTick, setSyncTick] = useState(0);
  const [seekStamp, setSeekStamp] = useState(0);
  const presenceRef = useRef(null);
  const syncReady = useRef(false);
  const timeRef = useRef(0);
  const [buffering, setBuffering] = useState(false);
  const [genres, setGenres] = useState([]);
  const [discoveries, setDiscoveries] = useState(null);
  const [genresLoading, setGenresLoading] = useState(false);
  const [genrePage, setGenrePage] = useState(null);
  const [genreLoading, setGenreLoading] = useState(false);
  const [playError, setPlayError] = useState("");
  const genreProbe = useRef(0);

  const current = index >= 0 ? queue[index] : null;

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem(LS_THEME, theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute("data-background", backgroundMode);
    localStorage.setItem(LS_BACKGROUND, backgroundMode);
  }, [backgroundMode]);
  useEffect(() => {
    document.documentElement.setAttribute("data-effects", effects ? "on" : "off");
    localStorage.setItem(LS_EFFECTS, effects ? "on" : "off");
  }, [effects]);
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.style.setProperty(
      "--font",
      (FONT_OPTIONS.find((f) => f[0] === fontChoice) || FONT_OPTIONS[0])[2]
    );
    localStorage.setItem(LS_LANGUAGE, language);
    localStorage.setItem(LS_FONT, fontChoice);
  }, [language, fontChoice]);
  useEffect(() => {
    document.documentElement.setAttribute("data-motion", motionEffects ? "on" : "off");
    document.documentElement.setAttribute("data-scroll", scrollMode);
    localStorage.setItem(LS_MOTION, motionEffects ? "on" : "off");
    localStorage.setItem(LS_SCROLL, scrollMode);
  }, [motionEffects, scrollMode]);

  useEffect(() => {
    const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ");
    document.documentElement.style.setProperty("--accent", accent);
    document.documentElement.style.setProperty("--accent-rgb", rgb(accent));
    localStorage.setItem(LS_ACCENT, accent);
  }, [accent]);

  useEffect(() => {
    localStorage.setItem(LS_LIKED, JSON.stringify(liked.slice(0, 400)));
  }, [liked]);
  useEffect(() => {
    localStorage.setItem(LS_RECENT, JSON.stringify(recent.slice(0, 80)));
  }, [recent]);

  // ---------- Cuenta de Discord: carga y guardado en MySQL ----------
  timeRef.current = currentTime;

  useEffect(() => { localStorage.setItem(LS_PRESENCE, presenceOn ? "on" : "off"); }, [presenceOn]);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    const authResult = params.get("auth") || "";
    if (authResult) {
      window.history.replaceState(null, "", window.location.pathname);
      setView("settings");
    }
    const mergeBy = (primary, secondary, max) => {
      const seen = new Set();
      return [...primary, ...secondary].filter((t) => {
        const k = trackKey(t);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      }).slice(0, max);
    };
    const applySettings = (st = {}) => {
      if (st.theme === "monochrome" || st.theme === "white") setTheme(st.theme);
      if (typeof st.accent === "string" && /^#[0-9a-f]{6}$/i.test(st.accent)) setAccent(st.accent);
      if (["ambient", "aurora", "solid"].includes(st.backgroundMode)) setBackgroundMode(st.backgroundMode);
      if (typeof st.effects === "boolean") setEffects(st.effects);
      if (st.language === "es" || st.language === "en") setLanguage(st.language);
      if (FONT_OPTIONS.some(([id]) => id === st.fontChoice)) setFontChoice(st.fontChoice);
      if (typeof st.motionEffects === "boolean") setMotionEffects(st.motionEffects);
      if (st.scrollMode === "smooth" || st.scrollMode === "instant") setScrollMode(st.scrollMode);
      if (typeof st.volume === "number" && st.volume >= 0 && st.volume <= 1) setVolume(st.volume);
      if (typeof st.presence === "boolean") setPresenceOn(st.presence);
    };
    authMe()
      .then(async (info) => {
        if (cancelled) return;
        setAccount({ ...info, loaded: true, authResult });
        if (!info.user) return;
        try {
          const { data } = await loadUserData();
          if (cancelled) return;
          const sameDevice = localStorage.getItem(LS_SYNCED) === info.user.id;
          if (data) {
            // primer inicio de sesión en este equipo: se unen los datos locales con los de la cuenta
            setLiked((prev) => (sameDevice ? data.liked : mergeBy(data.liked, prev, 400)));
            setRecent((prev) => (sameDevice ? data.recent : mergeBy(prev, data.recent, 80)));
            applySettings(data.settings);
          }
          localStorage.setItem(LS_SYNCED, info.user.id);
          syncReady.current = true;
          setSyncTick((n) => n + 1);
        } catch { /* sin conexión con la base de datos: se sigue en local */ }
      })
      .catch(() => { if (!cancelled) setAccount((a) => ({ ...a, loaded: true })); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!account.user || !syncReady.current) return undefined;
    const t = setTimeout(() => {
      saveUserData({
        liked: liked.slice(0, 400),
        recent: recent.slice(0, 80),
        playlists: [],
        settings: { theme, accent, backgroundMode, effects, language, fontChoice, motionEffects, scrollMode, volume, presence: presenceOn },
      }).catch(() => {});
    }, 1500);
    return () => clearTimeout(t);
  }, [account.user, syncTick, liked, recent, theme, accent, backgroundMode, effects, language, fontChoice, motionEffects, scrollMode, volume, presenceOn]);

  const logout = useCallback(async () => {
    try { await authLogout(); } catch { /* nada */ }
    syncReady.current = false;
    setAccount((a) => ({ ...a, user: null }));
  }, []);

  // ---------- Presencia de Discord ("Escuchando …") ----------
  useEffect(() => {
    if (!presenceOn || !account.user || !account.clientId) {
      presenceRef.current?.stop();
      presenceRef.current = null;
      setPresenceStatus("off");
      return undefined;
    }
    const p = createPresence({ clientId: account.clientId, onStatus: (st, detail) => setPresenceStatus(detail ? `${st}:${detail}` : st) });
    presenceRef.current = p;
    return () => { p.stop(); if (presenceRef.current === p) presenceRef.current = null; };
  }, [presenceOn, account.user?.id, account.clientId]);

  const currentKey = current ? trackKey(current) : "";
  useEffect(() => {
    const p = presenceRef.current;
    if (!p) return undefined;
    if (!current || !playing) { p.set(null); return undefined; }
    const t = setTimeout(() => p.set(buildActivity(current, { currentTime: timeRef.current, duration })), 1200);
    return () => clearTimeout(t);
  }, [presenceOn, presenceStatus, currentKey, playing, duration, seekStamp]);
  useEffect(() => {
    localStorage.setItem(LS_VOL, String(volume));
    volRef.current = muted ? 0 : volume;
    engine.setVolume(volRef.current);
  }, [volume, muted]);
  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);
  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  useEffect(() => {
    browseHome()
      .then(setBrowse)
      .catch(() => setBrowse({ songs: [], albums: [], artists: [], picks: [] }));
  }, []);

  useEffect(() => {
    const shelves = [
      ["bachata", "Bachata para dedicar", "bachata romantica"],
      ["english", "English hits", "top english pop hits"],
      ["dembow", "Dembow y perreo", "dembow dominicano"],
      ["reggaeton", "Reguetón latino", "reggaeton latino"],
      ["trap", "Trap latino", "latin trap"],
    ];
    Promise.all(
      shelves.map(async ([id, title, query]) => {
        try {
          const result = await searchCatalog(query);
          return { id, title, tracks: (result.tracks || []).filter((t) => t.source === "youtube").slice(0, 12) };
        } catch {
          return { id, title, tracks: [] };
        }
      })
    ).then(setDiscoveries);
  }, []);

  const viewRef = useRef(view);
  useEffect(() => { viewRef.current = view; }, [view]);

  // La búsqueda se lanza solo cuando cambia el texto (no al cambiar de pantalla)
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(() => {
      const q = query.trim();
      if (viewRef.current === "browse" || viewRef.current === "genre") return;
      if (!q) {
        setResults(null);
        setSearching(false);
        return;
      }
      setSearching(true);
      searchCatalog(q)
        .then((r) => {
          if (cancelled) return;
          setResults(r);
          if (viewRef.current !== "browse" && viewRef.current !== "genre") setView("search");
        })
        .catch(() => { if (!cancelled) setResults({ tracks: [], albums: [], artists: [], playlists: [] }); })
        .finally(() => { if (!cancelled) setSearching(false); });
    }, 280);
    return () => { cancelled = true; clearTimeout(t); };
  }, [query]);

  const isLiked = useCallback((t) => liked.some((x) => trackKey(x) === trackKey(t)), [liked]);

  const toggleLike = useCallback((t) => {
    if (!t) return;
    setLiked((prev) => {
      const k = trackKey(t);
      if (prev.some((x) => trackKey(x) === k)) return prev.filter((x) => trackKey(x) !== k);
      return [t, ...prev];
    });
  }, []);

  const pushRecent = useCallback((t) => {
    setRecent((prev) => [t, ...prev.filter((x) => trackKey(x) !== trackKey(t))].slice(0, 80));
  }, []);

  const playAt = useCallback(
    (list, i) => {
      setQueue(list);
      setIndex(i);
      setPlaying(true);
      const t = list[i];
      if (t) {
        pushRecent(t);
        prefetch(list[i + 1]);
      }
    },
    [pushRecent]
  );

  const playTrack = useCallback(
    (track, list) => {
      const src = list && list.length ? list : [track];
      const i = Math.max(0, src.findIndex((x) => trackKey(x) === trackKey(track)));
      playAt(src, i);
    },
    [playAt]
  );

  const addToQueue = (track) => {
    setQueue((q) => (q.length ? [...q, track] : [track]));
    if (index < 0) {
      setIndex(0);
      setPlaying(true);
    }
  };
  const playNext = (track) => {
    setQueue((q) => {
      if (!q.length) {
        setIndex(0);
        setPlaying(true);
        return [track];
      }
      const next = [...q];
      next.splice(index + 1, 0, track);
      return next;
    });
  };

  const skip = useCallback(
    (dir) => {
      if (!queue.length) return;
      if (dir < 0 && currentTime > 3) {
        engine.seek(0);
        return;
      }
      setIndex((i) => {
        if (shuffle && queue.length > 1) {
          let n = i;
          while (n === i) n = Math.floor(Math.random() * queue.length);
          return n;
        }
        const n = i + dir;
        if (n < 0) return repeat === "all" ? queue.length - 1 : 0;
        if (n >= queue.length) return repeat === "all" ? 0 : i;
        return n;
      });
      setPlaying(true);
    },
    [queue, shuffle, repeat, currentTime]
  );

  const seekTo = useCallback((t) => {
    engine.seek(t);
    setCurrentTime(t);
    setSeekStamp((n) => n + 1);
  }, []);

  const createPlayer = useCallback(() => {
    if (playerRef.current || !ytHostRef.current || !window.YT?.Player) return;
    playerRef.current = new window.YT.Player(ytHostRef.current, {
      width: "100%",
      height: "100%",
      playerVars: {
        autoplay: 0,
        controls: 0,
        playsinline: 1,
        rel: 0,
        modestbranding: 1,
        disablekb: 1,
        origin: window.location.origin,
      },
      events: {
        onReady: () => {
          ytReady.current = true;
          playerRef.current.setVolume(volRef.current * 100);
          const pending = pendingRef.current;
          pendingRef.current = null;
          if (pending) playerRef.current.loadVideoById(pending);
        },
        onStateChange: (event) => {
          const S = window.YT.PlayerState;
          if (event.data === S.PLAYING) {
            setBuffering(false);
            setPlaying(true);
            setPlayError("");
          } else if (event.data === S.BUFFERING) {
            setBuffering(true);
          } else if (event.data === S.PAUSED) {
            setPlaying(false);
          } else if (event.data === S.ENDED) {
            setPlaying(false);
            onEndedRef.current?.();
          }
        },
        onError: (event) => onYtErrorRef.current?.(event.data),
      },
    });
  }, []);

  const ensurePlayer = useCallback(() => {
    if (playerRef.current) return;
    if (window.YT?.Player) {
      createPlayer();
      return;
    }
    if (ytLoading.current) return;
    ytLoading.current = true;
    const script = document.createElement("script");
    script.src = YT_SCRIPT;
    script.async = true;
    script.onerror = () => {
      ytLoading.current = false;
      setPlayError("No se pudo cargar YouTube. Revisa tu conexión o un bloqueador.");
    };
    window.onYouTubeIframeAPIReady = () => {
      ytLoading.current = false;
      createPlayer();
    };
    document.head.appendChild(script);
  }, [createPlayer]);

  const playResolved = useCallback(
    (id) => {
      ensurePlayer();
      if (ytReady.current && playerRef.current) {
        playerRef.current.loadVideoById(id);
        return;
      }
      pendingRef.current = id;
    },
    [ensurePlayer]
  );

  const tryNextCandidate = useCallback(() => {
    const nextId = candidatesRef.current.shift();
    if (!nextId) return false;
    playResolved(nextId);
    return true;
  }, [playResolved]);

  const onYtError = useCallback(
    (code) => {
      setBuffering(false);
      if (tryNextCandidate()) return;
      setPlayError(
        code === 100
          ? "Ese video ya no está disponible."
          : code === 5
          ? "El reproductor de YouTube falló. Pulsa play para reintentar."
          : "El titular no permite reproducirlo fuera de YouTube. Prueba otra versión."
      );
    },
    [tryNextCandidate]
  );

  const onYtErrorRef = useRef(null);
  const onEndedRef = useRef(null);
  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    const isAudio = () => modeRef.current === "audio";
    const handlers = {
      playing: () => { if (isAudio()) { setBuffering(false); setPlaying(true); setPlayError(""); } },
      waiting: () => { if (isAudio()) setBuffering(true); },
      pause: () => {},
      ended: () => { if (isAudio()) { setPlaying(false); onEndedRef.current?.(); } },
      error: () => {
        if (!isAudio() || !a.src) return;
        setBuffering(false);
        setPlaying(false);
        setPlayError("No se pudo reproducir este audio. Puede no estar disponible; prueba otra versión.");
      },
    };
    Object.entries(handlers).forEach(([ev, fn]) => a.addEventListener(ev, fn));
    return () => Object.entries(handlers).forEach(([ev, fn]) => a.removeEventListener(ev, fn));
  }, []);
  useEffect(() => {
    onYtErrorRef.current = onYtError;
  }, [onYtError]);

  useEffect(() => {
    const gen = ++genRef.current;
    if (!current) return;
    setPlayError("");
    setBuffering(true);
    setLyrics(null);
    setLyricsStatus("loading");
    if (current.source === "audius") {
      // Audius: audio directo, sin iframe ni anuncios
      modeRef.current = "audio";
      candidatesRef.current = [];
      pendingRef.current = null;
      if (ytReady.current && playerRef.current) playerRef.current.pauseVideo();
      const a = audioRef.current;
      a.src = audiusStreamUrl(current.id);
      a.volume = volRef.current;
      a.play().catch((e) => {
        if (gen !== genRef.current) return;
        setBuffering(false);
        if (e?.name !== "AbortError") setPlayError("Pulsa play para iniciar el audio.");
      });
    } else {
      modeRef.current = "youtube";
      if (audioRef.current) audioRef.current.pause();
    }
    (current.source === "audius" ? Promise.resolve([null]) : resolveTrack(current))
      .then((ids) => {
        if (current.source === "audius") return;
        if (gen !== genRef.current) return;
        if (!ids.length) {
          setBuffering(false);
          setPlayError("No encontramos una versión reproducible de esta canción.");
          return;
        }
        candidatesRef.current = ids.slice(1);
        playResolved(ids[0]);
      })
      .catch(() => {
        if (gen !== genRef.current) return;
        setBuffering(false);
        setPlayError("No se pudo resolver la canción. Inténtalo otra vez.");
      });
    fetchLyrics(current)
      .then((l) => {
        if (gen !== genRef.current) return;
        setLyrics(l);
        setLyricsStatus(l ? "ok" : "empty");
      })
      .catch(() => {
        if (gen !== genRef.current) return;
        setLyricsStatus("empty");
      });
    prefetch(queue[index + 1]);
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: current.title,
        artist: current.author,
        album: current.album || "",
        artwork: current.artwork ? [{ src: coverUrl(current.artwork), sizes: "512x512" }] : [],
      });
      navigator.mediaSession.setActionHandler("play", () => {
        setPlaying(true);
        engine.play();
      });
      navigator.mediaSession.setActionHandler("pause", () => {
        setPlaying(false);
        engine.pause();
      });
      navigator.mediaSession.setActionHandler("previoustrack", () => skip(-1));
      navigator.mediaSession.setActionHandler("nexttrack", () => skip(1));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current && trackKey(current)]);

  useEffect(() => {
    if (playing) engine.play();
    else engine.pause();
  }, [playing]);

  useEffect(() => {
    const id = setInterval(() => {
      let d, t;
      if (modeRef.current === "audio") {
        const a = audioRef.current;
        if (!a) return;
        d = a.duration;
        t = a.currentTime;
      } else {
        if (!ytReady.current || !playerRef.current) return;
        d = playerRef.current.getDuration();
        t = playerRef.current.getCurrentTime();
      }
      if (Number.isFinite(d) && d > 0) {
        setDuration(d);
        setCurrentTime(Number.isFinite(t) ? t : 0);
      }
    }, 400);
    return () => clearInterval(id);
  }, []);

  const onEnded = useCallback(() => {
    if (repeat === "one") {
      seekTo(0);
      engine.play();
      return;
    }
    if (index < queue.length - 1 || repeat === "all") skip(1);
    else setPlaying(false);
  }, [repeat, index, queue.length, skip, seekTo]);

  useEffect(() => {
    onEndedRef.current = onEnded;
  }, [onEnded]);

  useEffect(() => {
    const onKey = (e) => {
      const tag = e.target.tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA";
      if (e.key === "Escape") {
        setPanel(null);
        setCtxMenu(null);
        setSearchOpen(false);
        return;
      }
      if (!typing && (e.key === "/" || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k"))) {
        e.preventDefault();
        setSearchOpen(true);
        searchRef.current?.focus();
        requestAnimationFrame(() => searchRef.current?.focus());
        return;
      }
      if (typing) return;
      if (e.key === " ") {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.key === "ArrowRight" && e.shiftKey) skip(1);
      else if (e.key === "ArrowLeft" && e.shiftKey) skip(-1);
      else if (e.key === "ArrowRight") seekTo(Math.min(currentTime + 10, duration || 0));
      else if (e.key === "ArrowLeft") seekTo(Math.max(currentTime - 10, 0));
      else if (e.key === "ArrowUp") {
        e.preventDefault();
        setVolume((v) => Math.min(1, v + 0.05));
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setVolume((v) => Math.max(0, v - 0.05));
      } else if (e.key.toLowerCase() === "m") setMuted((m) => !m);
      else if (e.key.toLowerCase() === "s") setShuffle((s) => !s);
      else if (e.key.toLowerCase() === "r")
        setRepeat((r) => (r === "off" ? "all" : r === "all" ? "one" : "off"));
      else if (e.key.toLowerCase() === "q") setPanel((p) => (p === "queue" ? null : "queue"));
      else if (e.key.toLowerCase() === "l") setPanel((p) => (p === "lyrics" ? null : "lyrics"));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [skip, seekTo, currentTime, duration]);

  const openCollection = async (item) => {
    if (!item?.url) return;
    setCollectionLoading(true);
    setView("collection");
    setCollection({ info: item, tracks: [] });
    try {
      const data = await loadCollection(item.url);
      setCollection(data);
    } catch {
      /* keep header */
    } finally {
      setCollectionLoading(false);
    }
  };

  const lrc = useMemo(() => parseLrc(lyrics?.syncedLyrics || ""), [lyrics]);
  const lyricIndex = useMemo(() => {
    if (!lrc.length) return -1;
    let i = 0;
    for (let n = 0; n < lrc.length; n++) if (lrc[n].t <= currentTime + 0.15) i = n;
    return i;
  }, [lrc, currentTime]);

  useEffect(() => {
    if (panel !== "lyrics") return;
    const track = lyricsRef.current;
    if (!track) return;
    const active = track.querySelector("[data-active='1']");
    const viewEl = track.parentElement;
    if (!active || !viewEl) return;
    const y = active.offsetTop - viewEl.clientHeight * 0.2;
    track.style.transform = `translate3d(0, ${-y}px, 0)`;
  }, [lyricIndex, panel, lrc.length, lyricsStatus]);

  // Animación de aparición al hacer scroll (cards, filas, secciones)
  useEffect(() => {
    const main = document.querySelector(".main");
    if (!main || !("IntersectionObserver" in window)) return undefined;
    const SEL = ".card, .track-row, .genre-tile, .video-card, .video-ideas, .settings-section, .section-head";
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }),
      { threshold: 0.06, rootMargin: "0px 0px -4% 0px" }
    );
    const watch = (el) => {
      if (el.dataset.rv) return;
      el.dataset.rv = "1";
      const idx = el.parentElement ? Array.prototype.indexOf.call(el.parentElement.children, el) : 0;
      el.style.setProperty("--rv-i", String(Math.min(idx, 8)));
      el.classList.add("rv");
      io.observe(el);
    };
    const scan = (node) => {
      if (node.nodeType !== 1) return;
      if (node.matches && node.matches(SEL)) watch(node);
      if (node.querySelectorAll) node.querySelectorAll(SEL).forEach(watch);
    };
    scan(main);
    const mo = new MutationObserver((list) => list.forEach((m) => m.addedNodes.forEach(scan)));
    mo.observe(main, { childList: true, subtree: true });
    return () => { io.disconnect(); mo.disconnect(); };
  }, []);

  const goHome = () => {
    setQuery("");
    setResults(null);
    setView("home");
    setPanel(null);
  };

  const openBrowse = () => {
    setView("browse");
    setGenrePage(null);
    setQuery("");
    setGenres([]);
    setGenresLoading(true);
    const token = ++genreProbe.current;
    const pending = [...GENRES];
    const workers = Array.from({ length: 6 }, async () => {
      while (pending.length) {
        if (genreProbe.current !== token) return;
        const g = pending.shift();
        try {
          const d = await loadGenreMeta(g.id);
          if (genreProbe.current !== token) return;
          if (d?.ok && d.genre && (d.genre.trackCount || 0) > 0) {
            setGenres((prev) => (prev.some((x) => x.id === d.genre.id) ? prev : [...prev, d.genre]));
          }
        } catch {
          /* skip */
        }
      }
    });
    Promise.all(workers).then(() => {
      if (genreProbe.current === token) setGenresLoading(false);
    });
  };

  const openGenre = (g) => {
    setView("genre");
    setGenrePage({ info: g, tracks: [] });
    setGenreLoading(true);
    loadGenre(g.id)
      .then((d) => setGenrePage({ info: d.genre || g, tracks: d.tracks || [] }))
      .catch(() => setGenrePage({ info: g, tracks: [] }))
      .finally(() => setGenreLoading(false));
  };

  const runVideoSearch = async (value = videoQuery) => {
    const q = String(value || "").trim();
    if (!q) { setVideoError("Escribe qué video quieres buscar."); return; }
    setVideoQuery(q);
    setSelectedVideo(null);
    setVideoLoading(true);
    setVideoError("");
    try {
      const data = await searchVideos(q);
      setVideoResults(data.videos || []);
      if (!data.videos?.length) setVideoError("No encontré videos para esa búsqueda.");
    } catch {
      setVideoError("No se pudo buscar en YouTube. Revisa tu conexión e inténtalo otra vez.");
    } finally { setVideoLoading(false); }
  };

  const selectVideo = (video) => {
    engine.pause();
    setPlaying(false);
    setSelectedVideo(video);
  };

  return (
    <div
      className={`app ${panel === "lyrics" ? "lyrics-open" : ""}`}
      onClick={(event) => {
        if (horizontalDrag.current?.moved) { event.preventDefault(); event.stopPropagation(); horizontalDrag.current = null; return; }
        if (ctxMenu) setCtxMenu(null);
      }}
      onPointerDown={(event) => {
        const row = event.target.closest?.(".h-scroll");
        if (row && event.pointerType === "mouse" && event.button === 0) horizontalDrag.current = { row, x: event.clientX, left: row.scrollLeft, moved: false };
      }}
      onPointerMove={(event) => {
        const drag = horizontalDrag.current;
        if (!drag) return;
        const dx = event.clientX - drag.x;
        if (Math.abs(dx) > 4 && !drag.moved) { drag.moved = true; drag.row.classList.add("dragging"); }
        if (drag.moved) drag.row.scrollLeft = drag.left - dx;
      }}
      onPointerUp={() => {
        const drag = horizontalDrag.current;
        if (!drag) return;
        drag.row.classList.remove("dragging");
        if (!drag.moved) horizontalDrag.current = null;
        else setTimeout(() => { if (horizontalDrag.current === drag) horizontalDrag.current = null; }, 0);
      }}
      onPointerCancel={() => { horizontalDrag.current?.row.classList.remove("dragging"); horizontalDrag.current = null; }}
    >
      <div ref={ytHostRef} className="yt-host" aria-hidden="true" />


      <main className="main">
        <div className="topbar">
          <aside className="sidebar">
            <div className="brand" title="Cosmo">
              <img src="/logo.webp" alt="Cosmo" />
            </div>
            <NavButton id="home" current={view} onClick={goHome} label={language === "es" ? "Inicio" : "Home"}>
              <HomeIcon /><span>{language === "es" ? "Inicio" : "Home"}</span>
            </NavButton>
            <NavButton id="browse" current={view === "genre" ? "browse" : view} onClick={openBrowse} label={language === "es" ? "Explorar" : "Browse"}>
              <BrowseIcon /><span>{language === "es" ? "Explorar" : "Browse"}</span>
            </NavButton>
            <NavButton id="videos" current={view} onClick={setView} label="Videos">
              <VideoIcon /><span>Videos</span>
            </NavButton>
            <NavButton id="library" current={view} onClick={setView} label={language === "es" ? "Biblioteca" : "Library"}>
              <LibraryIcon /><span>{language === "es" ? "Biblioteca" : "Library"}</span>
            </NavButton>
            <NavButton id="recent" current={view} onClick={setView} label={language === "es" ? "Recientes" : "Recently played"}>
              <ClockIcon /><span>{language === "es" ? "Recientes" : "Recent"}</span>
            </NavButton>
            <div className="spacer" />
            <NavButton id="settings" current={view} onClick={setView} label={language === "es" ? "Ajustes" : "Settings"}>
              <GearIcon /><span>{language === "es" ? "Ajustes" : "Settings"}</span>
            </NavButton>
          </aside>
          {(view === "collection" || view === "genre") && (
            <button className="icon-btn" onClick={() => setView(view === "genre" ? "browse" : "home")} aria-label="Back">
              <BackIcon />
            </button>
          )}
          <div className={`search-wrap ${searchOpen ? "is-open" : "is-closed"}`}>
            {searchOpen ? (
              <>
                <SearchIcon size={18} className="search-ico" />
                <input
                  ref={searchRef}
                  placeholder={language === "es" ? "Buscar" : "Search"}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onFocus={() => {
                    if (view === "browse" || view === "genre") return;
                    if (query.trim()) setView("search");
                  }}
                />
                <button className="search-collapse" onClick={() => setSearchOpen(false)} title="Cerrar búsqueda" aria-label="Cerrar búsqueda"><CloseIcon size={16} /></button>
                <button
                  className={`browse-toggle ${view === "browse" || view === "genre" ? "on" : ""}`}
                  onClick={openBrowse}
                  title="Browse all"
                  aria-label="Browse all"
                >
                  <BrowseIcon size={18} />
                </button>
              </>
            ) : (
              <button className="search-trigger" onClick={() => { setSearchOpen(true); requestAnimationFrame(() => searchRef.current?.focus()); }} aria-label="Search" aria-expanded="false" title="Search">
                <SearchIcon size={19} />
              </button>
            )}
          </div>
        </div>
        <div className="content" key={view}>
          {view === "home" && (
            <Home browse={browse} discoveries={discoveries} recent={recent} onPlayTrack={playTrack} onOpen={openCollection} onContext={setCtxMenu} language={language} />
          )}
          {view === "search" && (
            <SearchPage query={query} searching={searching} results={results} tab={searchTab} setTab={setSearchTab} onPlayTrack={playTrack} onOpen={openCollection} onContext={setCtxMenu} language={language} />
          )}
          {view === "videos" && (
            <VideoPage query={videoQuery} onQueryChange={setVideoQuery} videos={videoResults} loading={videoLoading} error={videoError} selected={selectedVideo} onSearch={runVideoSearch} onSelect={selectVideo} onCloseVideo={() => setSelectedVideo(null)} language={language} />
          )}
          {view === "library" && (
            <>
              <h1 className="page-title">{language === "es" ? "Biblioteca" : "Library"}</h1>
              <p className="page-sub">{language === "es" ? "Canciones guardadas en este dispositivo." : "Liked tracks saved on this device."}</p>
              {liked.length ? (
                <TrackList tracks={liked} current={current} playing={playing} onPlay={playTrack} onLike={toggleLike} isLiked={isLiked} onContext={setCtxMenu} />
              ) : (
                <div className="empty">{language === "es" ? "Guarda canciones con Me gusta para encontrarlas aquí." : "Like songs while you listen — they’ll land here."}</div>
              )}
            </>
          )}
          {view === "recent" && (
            <>
              <h1 className="page-title">{language === "es" ? "Reproducido recientemente" : "Recently played"}</h1>
              {recent.length ? (
                <TrackList tracks={recent} current={current} playing={playing} onPlay={playTrack} onLike={toggleLike} isLiked={isLiked} onContext={setCtxMenu} />
              ) : (
                <div className="empty">{language === "es" ? "Aún no hay canciones. Busca una para empezar." : "Nothing yet. Search for a song to get started."}</div>
              )}
            </>
          )}
          {view === "collection" && collection && (
            <CollectionPage data={collection} loading={collectionLoading} current={current} playing={playing} onPlay={playTrack} onLike={toggleLike} isLiked={isLiked} onContext={setCtxMenu} />
          )}
          {view === "browse" && <BrowsePage genres={genres} filter={query} loading={genresLoading} onOpen={openGenre} />}
          {view === "genre" && genrePage && (
            <GenrePage data={genrePage} loading={genreLoading} filter={query} current={current} playing={playing} onPlay={playTrack} onLike={toggleLike} isLiked={isLiked} onContext={setCtxMenu} />
          )}
          {view === "settings" && <Settings theme={theme} setTheme={setTheme} accent={accent} setAccent={setAccent} backgroundMode={backgroundMode} setBackgroundMode={setBackgroundMode} effects={effects} setEffects={setEffects} language={language} setLanguage={setLanguage} fontChoice={fontChoice} setFontChoice={setFontChoice} motionEffects={motionEffects} setMotionEffects={setMotionEffects} scrollMode={scrollMode} setScrollMode={setScrollMode} account={account} onLogout={logout} presenceOn={presenceOn} setPresenceOn={setPresenceOn} presenceStatus={presenceStatus} />}
        </div>
      </main>

      <footer className="player">
        <div className="now">
          {current?.artwork ? (
            <Art src={current.artwork} alt="" />
          ) : (
            <div className="ph">
              <MusicIcon size={28} />
            </div>
          )}
          <div className="txt">
            <div className="t">{current?.title || (language === "es" ? "Nada reproduciéndose" : "Nothing playing")}</div>
            <div className="a">{playError || current?.author || (language === "es" ? "Busca música para empezar" : "Search to start listening")}</div>
          </div>
          {current && (
            <button className={`icon-btn ${isLiked(current) ? "on" : ""}`} onClick={() => toggleLike(current)}>
              <HeartIcon filled={isLiked(current)} size={18} />
            </button>
          )}
        </div>
        <div className="controls">
          <div className="ctrl-row">
            <button className={`icon-btn ${shuffle ? "on" : ""}`} onClick={() => setShuffle((s) => !s)} title="Shuffle">
              <ShuffleIcon size={18} />
            </button>
            <button className="icon-btn" onClick={() => skip(-1)} title="Previous">
              <PrevIcon size={20} />
            </button>
            <button className="play-main" onClick={() => current && setPlaying((p) => !p)} title="Play/Pause">
              {buffering ? <span className="spinner" /> : playing ? <PauseIcon size={18} /> : <PlayIcon size={18} />}
            </button>
            <button className="icon-btn" onClick={() => skip(1)} title="Next">
              <NextIcon size={20} />
            </button>
            <button
              className={`icon-btn ${repeat !== "off" ? "on" : ""}`}
              onClick={() => setRepeat((r) => (r === "off" ? "all" : r === "all" ? "one" : "off"))}
              title="Repeat"
            >
              <RepeatIcon size={18} one={repeat === "one"} />
            </button>
          </div>
          <SeekBar value={currentTime} max={duration || 0} onChange={seekTo} />
        </div>
        <div className="extras">
          <button className={`icon-btn ${panel === "lyrics" ? "on" : ""}`} onClick={() => setPanel(panel === "lyrics" ? null : "lyrics")} title="Lyrics">
            <MicIcon size={18} />
          </button>
          <button className={`icon-btn ${panel === "queue" ? "on" : ""}`} onClick={() => setPanel(panel === "queue" ? null : "queue")} title="Queue">
            <QueueIcon size={18} />
          </button>
          <div className="vol">
            <button className="icon-btn" onClick={() => setMuted((m) => !m)}>
              <VolumeIcon size={18} level={muted ? 0 : volume} />
            </button>
            <div className="vol-wrap">
              <div className="vol-track">
                <div className="vol-fill" style={{ width: `${(muted ? 0 : volume) * 100}%` }} />
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={muted ? 0 : volume}
                onChange={(e) => {
                  setMuted(false);
                  setVolume(Number(e.target.value));
                }}
              />
            </div>
          </div>
        </div>
      </footer>

      <nav className="mobile-nav">
        <NavButton id="home" current={view} onClick={goHome} label={language === "es" ? "Inicio" : "Home"}><HomeIcon size={20} /></NavButton>
        <NavButton id="search" current={view} onClick={() => { setView("search"); setSearchOpen(true); requestAnimationFrame(() => searchRef.current?.focus()); }} label={language === "es" ? "Buscar" : "Search"}><SearchIcon size={20} /></NavButton>
        <NavButton id="videos" current={view} onClick={setView} label={language === "es" ? "Videos" : "Videos"}><VideoIcon size={20} /></NavButton>
        <NavButton id="library" current={view} onClick={setView} label={language === "es" ? "Biblioteca" : "Library"}><LibraryIcon size={20} /></NavButton>
        <NavButton id="recent" current={view} onClick={setView} label={language === "es" ? "Recientes" : "Recent"}><ClockIcon size={20} /></NavButton>
        <NavButton id="settings" current={view} onClick={setView} label={language === "es" ? "Ajustes" : "Settings"}><GearIcon size={20} /></NavButton>
      </nav>

      {panel === "lyrics" && (
        <aside className="lyrics-stage" aria-label="Lyrics">
          <div className="lyrics-bg" aria-hidden="true" />
          <div className="lyrics-veil" />
          <div className="lyrics-song-card">
            <div className="lyrics-cover"><Art src={current?.artwork} alt={current ? `${current.title} cover` : "Album cover"} /></div>
            <div className="lyrics-song-copy">
              <h2>{current?.title || "Nothing playing"}</h2>
              <p>{current?.author || "Search to start listening"}</p>
            </div>
          </div>
          <button className="icon-btn lyrics-close" onClick={() => setPanel(null)} aria-label="Close lyrics">
            <CloseIcon />
          </button>
          <div className="lyrics-viewport">
            {!current && <div className="empty">Play a song to see lyrics.</div>}
            {current && lyricsStatus === "loading" && <div className="empty">Fetching lyrics…</div>}
            {current && lyricsStatus === "empty" && <div className="empty">No lyrics found for this track.</div>}
            {lyrics?.instrumental && <div className="empty">Instrumental</div>}
            {lrc.length > 0 && (
              <div className="lyrics-track" ref={lyricsRef}>
                {lrc.map((line, i) => {
                  const dist = i - lyricIndex;
                  const kind = dist === 0 ? "on" : dist < 0 ? "past" : `next n${Math.min(dist, 6)}`;
                  return (
                    <button type="button" key={i} data-active={dist === 0 ? "1" : "0"} className={`lyric-line ${kind}`} onClick={() => seekTo(line.t)}>
                      {line.text || "♪"}
                    </button>
                  );
                })}
              </div>
            )}
            {!lrc.length && lyrics?.plainLyrics && <div className="lyrics-track lyrics-plain">{lyrics.plainLyrics}</div>}
          </div>
        </aside>
      )}

      {panel === "queue" && (
        <aside className={`drawer ${queue.length ? "" : "is-empty"}`}>
          <header>
            <h3>{language === "es" ? "Cola" : "Queue"}</h3>
            <button className="icon-btn" onClick={() => setPanel(null)}><CloseIcon /></button>
          </header>
          <div className="body">
            {queue.length ? (
              <TrackList tracks={queue} current={current} playing={playing} onPlay={(t, list) => playTrack(t, list)} onLike={toggleLike} isLiked={isLiked} onContext={setCtxMenu} dense />
            ) : (
              <div className="empty">{language === "es" ? "La cola está vacía." : "Queue is empty."}</div>
            )}
          </div>
        </aside>
      )}

      {ctxMenu && (
        <div className="ctx" style={{ left: ctxMenu.x, top: ctxMenu.y }} onClick={(e) => e.stopPropagation()}>
          <button onClick={() => { playTrack(ctxMenu.track, ctxMenu.list); setCtxMenu(null); }}>Play</button>
          <button onClick={() => { playNext(ctxMenu.track); setCtxMenu(null); }}>Play next</button>
          <button onClick={() => { addToQueue(ctxMenu.track); setCtxMenu(null); }}>Add to queue</button>
          <button onClick={() => { toggleLike(ctxMenu.track); setCtxMenu(null); }}>
            {isLiked(ctxMenu.track) ? "Unlike" : "Like"}
          </button>
          {ctxMenu.track.albumUrl && (
            <button onClick={() => { openCollection({ url: ctxMenu.track.albumUrl, name: ctxMenu.track.album, type: "album" }); setCtxMenu(null); }}>
              Go to album
            </button>
          )}
          {ctxMenu.track.artistUrl && (
            <button onClick={() => { openCollection({ url: ctxMenu.track.artistUrl, name: ctxMenu.track.author, type: "artist" }); setCtxMenu(null); }}>
              Go to artist
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function BrowsePage({ genres, filter, loading, onOpen }) {
  const q = String(filter || "").trim().toLowerCase();
  const shown = genres.filter((g) => {
    if ((g.trackCount || 0) <= 0) return false;
    if (!q) return true;
    return g.name.toLowerCase().includes(q) || String(g.query || "").toLowerCase().includes(q);
  });
  return (
    <>
      <h1 className="page-title">Browse all</h1>
      <p className="page-sub">
        {loading ? "Finding genres with songs…" : q ? `${shown.length} matching genre${shown.length === 1 ? "" : "s"}` : "Only genres with available songs are listed."}
      </p>
      {loading && !genres.length && (
        <div className="genre-grid">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="genre-tile skel" style={{ background: "var(--secondary)" }} />
          ))}
        </div>
      )}
      {!loading && !shown.length && <div className="empty">No genres available for that filter.</div>}
      <div className="genre-grid">
        {shown.map((g) => (
          <button key={g.id} className="genre-tile" style={{ background: g.color }} onClick={() => onOpen(g)}>
            <div className="g-name">{g.name}</div>
            <div className="g-art">
              {g.artwork ? <Art src={g.artwork} alt="" /> : <div style={{ width: "100%", height: "100%", background: "#ffffff22" }} />}
            </div>
          </button>
        ))}
      </div>
    </>
  );
}

function GenrePage({ data, loading, filter, current, playing, onPlay, onLike, isLiked, onContext }) {
  const info = data.info || {};
  const q = String(filter || "").trim().toLowerCase();
  const tracks = (data.tracks || []).filter((t) => {
    if (!q) return true;
    return `${t.title} ${t.author} ${t.album || ""}`.toLowerCase().includes(q);
  });
  return (
    <>
      <div className="genre-hero">
        <div className="swatch" style={{ background: info.color || "#333" }} />
        <div>
          <div className="kicker">Genre</div>
          <h1 className="page-title" style={{ margin: "4px 0 8px" }}>{info.name}</h1>
          <p className="page-sub" style={{ margin: 0 }}>
            {loading ? "Loading songs…" : `${tracks.length} song${tracks.length === 1 ? "" : "s"}`}
          </p>
          <div className="row-actions" style={{ marginTop: 14 }}>
            <button className="btn" disabled={!tracks.length} onClick={() => tracks[0] && onPlay(tracks[0], tracks)}>
              Play
            </button>
            <button className="btn ghost" disabled={!tracks.length} onClick={() => tracks[0] && onPlay(tracks[0], shuffleCopy(tracks))}>
              Shuffle play
            </button>
          </div>
        </div>
      </div>
      {!!tracks.length && (
        <TrackList tracks={tracks} current={current} playing={playing} onPlay={onPlay} onLike={onLike} isLiked={isLiked} onContext={onContext} />
      )}
      {!loading && !tracks.length && <div className="empty">{q ? "No songs in this genre match that filter." : "No songs found for this genre."}</div>}
    </>
  );
}

function Home({ browse, discoveries, recent, onPlayTrack, onOpen, onContext, language = "es" }) {
  if (!browse) {
    return (
      <>
        <div className="skel" style={{ height: 36, width: 280, margin: "12px 0 24px" }} />
        <div className="h-scroll">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="card"><div className="skel" style={{ width: 168, height: 168 }} /></div>
          ))}
        </div>
      </>
    );
  }
  return (
    <>
      <div className="welcome-copy">
        <span className="welcome-eyebrow">{language === "es" ? "TU ESPACIO, TU MÚSICA" : "YOUR SPACE, YOUR MUSIC"}</span>
        <h1 className="page-title">{language === "es" ? (recent.length ? "Qué bueno tenerte de vuelta" : "Encuentra tu próximo favorito") : (recent.length ? "Welcome back" : "Find your next favorite")}</h1>
        <p className="page-sub">
          {language === "es" ? (recent.length ? "Sigue donde te quedaste o explora algo nuevo." : "Bachata, éxitos en inglés, dembow, reguetón y trap: empieza por lo que te mueve.") : (recent.length ? "Pick up where you left off or discover something new." : "Bachata, English hits, dembow, reggaeton, and trap: start with what moves you.")}
        </p>
      </div>
      {recent.length > 0 && (
        <section className="section">
          <div className="section-head"><h2>{language === "es" ? "Volver a escuchar" : "Jump Back In"}</h2></div>
          <div className="h-scroll jump-back-in">
            {recent.slice(0, 12).map((t) => (
              <MediaCard key={trackKey(t)} title={t.title} subtitle={t.author} art={t.artwork} onClick={() => onPlayTrack(t, recent)} onPlay={() => onPlayTrack(t, recent)} />
            ))}
          </div>
        </section>
      )}
      {browse.songs?.length > 0 && (
        <section className="section">
          <div className="section-head"><h2>{language === "es" ? "Canciones recomendadas" : "Recommended Songs"}</h2></div>
          <TrackList tracks={browse.songs} onPlay={onPlayTrack} onContext={onContext} compact />
        </section>
      )}
      {discoveries === null && !recent.length && ["Bachata para dedicar", "English hits", "Dembow y perreo", "Reguetón latino", "Trap latino"].map((title) => (
        <section className="section discovery-section" key={title}>
          <div className="section-head"><h2>{title}</h2><span className="discovery-hint">PREPARANDO TU MÚSICA</span></div>
          <div className="h-scroll discovery-scroll">
            {Array.from({ length: 5 }, (_, i) => <div className="card" key={i}><div className="skel" style={{ width: 154, height: 154, borderRadius: 14 }} /></div>)}
          </div>
        </section>
      ))}
      {(discoveries || []).filter((shelf) => shelf.tracks.length > 0).map((shelf) => (
        <section className="section discovery-section" key={shelf.id}>
          <div className="section-head"><h2>{shelf.title}</h2><span className="discovery-hint">PARA TI</span></div>
          <div className="h-scroll discovery-scroll">
            {shelf.tracks.map((track, i) => (
              <MediaCard key={`${trackKey(track)}-${i}`} title={track.title} subtitle={track.author} art={track.artwork} onClick={() => onPlayTrack(track, shelf.tracks)} />
            ))}
          </div>
        </section>
      ))}
      {browse.albums?.length > 0 && (
        <section className="section">
          <div className="section-head"><h2>{language === "es" ? "Álbumes recomendados" : "Recommended Albums"}</h2></div>
          <div className="h-scroll">
            {browse.albums.map((a) => (
              <MediaCard key={a.url} title={a.name} subtitle={a.author} art={a.artwork} onClick={() => onOpen(a)} />
            ))}
          </div>
        </section>
      )}
      {browse.artists?.length > 0 && (
        <section className="section">
          <div className="section-head"><h2>{language === "es" ? "Artistas recomendados" : "Recommended Artists"}</h2></div>
          <div className="h-scroll">
            {browse.artists.map((a) => (
              <MediaCard key={a.url} title={a.author || a.name} subtitle="Artist" art={a.artwork} artist onClick={() => onOpen(a)} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function SearchPage({ query, searching, results, tab, setTab, onPlayTrack, onOpen, onContext, language = "es" }) {
  const es = language === "es";
  if (!query.trim()) return <div className="empty">{es ? "Busca canciones, álbumes y artistas." : "Search for songs, albums, and artists."}</div>;
  if (searching && !results) return <div className="empty">{es ? "Buscando…" : "Searching…"}</div>;
  const r = results || { tracks: [], albums: [], artists: [], playlists: [] };
  const tabs = [
    ["tracks", `${es ? "Canciones" : "Tracks"} (${r.tracks.length})`],
    ["albums", `${es ? "Álbumes" : "Albums"} (${r.albums.length})`],
    ["artists", `${es ? "Artistas" : "Artists"} (${r.artists.length})`],
  ];
  return (
    <>
      <h1 className="page-title">{es ? "Resultados de búsqueda" : "Search Results"}</h1>
      <div className="tabs">
        {tabs.map(([id, label]) => (
          <button key={id} className={`tab ${tab === id ? "on" : ""}`} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab === "tracks" && (
        r.tracks.length ? <TrackList tracks={r.tracks} onPlay={onPlayTrack} onContext={onContext} /> : <div className="empty">{es ? "No hay canciones." : "No tracks."}</div>
      )}
      {tab === "albums" && (
        <div className="h-scroll" style={{ flexWrap: "wrap" }}>
          {r.albums.map((a) => (
            <MediaCard key={a.url} title={a.name} subtitle={a.author} art={a.artwork} onClick={() => onOpen(a)} />
          ))}
          {!r.albums.length && <div className="empty">{es ? "No hay álbumes." : "No albums."}</div>}
        </div>
      )}
      {tab === "artists" && (
        <div className="h-scroll" style={{ flexWrap: "wrap" }}>
          {r.artists.map((a) => (
            <MediaCard key={a.url} title={a.author || a.name} subtitle="Artist" art={a.artwork} artist onClick={() => onOpen(a)} />
          ))}
          {!r.artists.length && <div className="empty">{es ? "No hay artistas." : "No artists."}</div>}
        </div>
      )}
    </>
  );
}

function VideoPage({ query, onQueryChange, videos, loading, error, selected, onSearch, onSelect, onCloseVideo, language = "es" }) {
  const es = language === "es";
  const ideas = ["Bad Bunny", "Tiny Desk", "KEXP Sessions", "Videos musicales"];
  return (
    <div className="videos-page">
      <section className="videos-hero">
        <div className="videos-hero-copy">
          <span className="videos-kicker">YOUTUBE · VIDEOS</span>
          <h1>{es ? "Videos para ver." : "Videos to watch."}</h1>
          <p>{es ? "Busca canciones en video, canales y creadores de YouTube. Abre un resultado y míralo aquí mismo." : "Search YouTube music videos, channels, and creators. Open a result and watch it here."}</p>
          <form className="video-search" onSubmit={(event) => { event.preventDefault(); onSearch(); }}>
            <input value={query} onChange={(event) => onQueryChange(event.target.value)} maxLength={120} placeholder={es ? "Busca videos, canales y artistas…" : "Search videos, channels, and artists…"} aria-label={es ? "Buscar videos de YouTube" : "Search YouTube videos"} />
            <button className="btn" type="submit" disabled={loading}>{loading ? (es ? "Buscando…" : "Searching…") : (es ? "Buscar videos" : "Search videos")}</button>
          </form>
        </div>
      </section>

      <section className="video-ideas" aria-label="Ideas para empezar">
        <span>{es ? "IDEAS PARA EMPEZAR" : "IDEAS TO GET STARTED"}</span>
        <div>{ideas.map((idea) => <button key={idea} onClick={() => onSearch(idea)}>{idea}</button>)}</div>
      </section>

      {selected && (
        <section className="video-player-shell">
          <div className="video-player-heading">
            <div><span>{es ? "REPRODUCIENDO EN YOUTUBE" : "NOW PLAYING ON YOUTUBE"}</span><h2>{selected.title}</h2><p>{selected.channel}</p></div>
            <div className="video-player-actions">
              <a href={`https://www.youtube.com/watch?v=${encodeURIComponent(selected.id)}`} target="_blank" rel="noreferrer">{es ? "Abrir YouTube ↗" : "Open YouTube ↗"}</a>
              <button className="icon-btn" onClick={onCloseVideo} aria-label="Cerrar video"><CloseIcon size={20} /></button>
            </div>
          </div>
          <div className="video-frame-wrap"><iframe key={selected.id} src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(selected.id)}?autoplay=1&rel=0`} title={selected.title} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen /></div>
        </section>
      )}

      {(videos.length > 0 || loading || error) && (
        <section className="video-results">
          <div className="video-results-head">
            <div><span>{es ? "RESULTADOS" : "RESULTS"}</span><h2>{query ? (es ? `Resultados para “${query}”` : `Results for “${query}”`) : (es ? "Videos recomendados" : "Recommended videos")}</h2></div>
            {query && <a href={`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`} target="_blank" rel="noreferrer">{es ? "Abrir YouTube ↗" : "Open YouTube ↗"}</a>}
          </div>
          {loading && <div className="video-message">{es ? "Buscando videos…" : "Searching videos…"}</div>}
          {!loading && error && <div className="video-message">{error}</div>}
          {!loading && videos.length > 0 && <div className="video-grid">{videos.map((video) => (
            <article className="video-card" key={video.id}>
              <button className="video-thumb" onClick={() => onSelect(video)} aria-label={`Reproducir ${video.title}`}>
                <img src={coverUrl(video.thumbnail)} alt="" loading="lazy" /><span className="video-badge">VIDEO</span>
                {video.duration > 0 && <span className="video-duration">{formatTime(video.duration)}</span>}
                <span className="video-play"><PlayIcon size={19} /></span>
              </button>
              <h3 title={video.title}>{video.title}</h3><p>{video.channel}</p><span className="video-source">Video de YouTube</span>
              <button className="btn video-watch" onClick={() => onSelect(video)}>▶ {es ? "Ver video" : "Watch video"}</button>
            </article>
          ))}</div>}
        </section>
      )}
      {!videos.length && !loading && !error && !selected && <div className="video-empty"><VideoIcon size={25} /><p>{es ? "Busca un video y reprodúcelo aquí." : "Search for a video and play it here."}</p></div>}
    </div>
  );
}

function CollectionPage({ data, loading, current, playing, onPlay, onLike, isLiked, onContext }) {
  const info = data.info || {};
  const tracks = data.tracks || [];
  return (
    <>
      <div className="hero">
        <div className={`cover ${info.type === "artist" ? "circle" : ""}`}>
          <Art src={info.artwork} alt="" />
        </div>
        <div>
          <div className="kicker">{info.type || "Collection"}</div>
          <h1>{info.name}</h1>
          <p>
            {info.author}
            {info.totalTracks ? ` · ${info.totalTracks} tracks` : tracks.length ? ` · ${tracks.length} tracks` : ""}
          </p>
          <div className="row-actions">
            <button className="btn" disabled={!tracks.length} onClick={() => tracks[0] && onPlay(tracks[0], tracks)}>
              Play
            </button>
            <button className="btn ghost" disabled={!tracks.length} onClick={() => tracks[0] && onPlay(tracks[0], shuffleCopy(tracks))}>
              Shuffle play
            </button>
          </div>
        </div>
      </div>
      {loading && <div className="empty">Loading tracks…</div>}
      {!!tracks.length && (
        <TrackList tracks={tracks} current={current} playing={playing} onPlay={onPlay} onLike={onLike} isLiked={isLiked} onContext={onContext} />
      )}
    </>
  );
}

function shuffleCopy(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function presenceLabel(status, es) {
  const [kind, detail] = String(status).split(/:(.*)/s);
  const origin = window.location.origin;
  const errors = {
    "invalid-origin": es ? `Discord rechazó el origen. Agrega ${origin} en Developer Portal → OAuth2 → RPC Origins, guarda y reinicia Discord por completo (salir desde la bandeja)` : `Discord rejected the origin. Add ${origin} under Developer Portal → OAuth2 → RPC Origins, save, and fully quit and reopen Discord`,
    "invalid-client": es ? "Discord no reconoce el Client ID (revisa DISCORD_CLIENT_ID)" : "Discord doesn’t recognise the Client ID (check DISCORD_CLIENT_ID)",
    "invalid-version": es ? "Discord rechazó la versión del RPC" : "Discord rejected the RPC version",
    "invalid-encoding": es ? "Discord rechazó la codificación del RPC" : "Discord rejected the RPC encoding",
    "no-ready": es ? `Discord abrió la conexión pero no respondió. Suele ser el origen: agrega ${origin} en RPC Origins y reinicia Discord` : `Discord opened the connection but didn’t answer. Usually the origin: add ${origin} in RPC Origins and restart Discord`,
  };
  const map = {
    connecting: es ? "Buscando Discord de escritorio…" : "Looking for the Discord desktop app…",
    handshake: es ? "Discord encontrado, conectando…" : "Discord found, connecting…",
    authorizing: es ? "Acepta el permiso en la ventana de Discord" : "Accept the prompt in the Discord window",
    connected: es ? "Conectado: se mostrará mientras reproduces" : "Connected: shown while you play",
    reconnecting: es ? `Discord cerró la conexión${detail ? ` (código ${detail})` : ""}. Reintentando…` : `Discord closed the connection${detail ? ` (code ${detail})` : ""}. Retrying…`,
    "no-discord": /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname)
      ? (es ? "No encuentro Discord de escritorio abierto en este equipo" : "Can’t find the Discord desktop app on this device")
      : (es ? "La presencia solo funciona abriendo Cosmo en tu PC (localhost:3000); en la web publicada no está disponible" : "Presence only works when Cosmo runs on your PC (localhost:3000); it isn’t available on the published site"),
    "needs-session": es ? "Inicia sesión con Discord para usar la presencia" : "Sign in with Discord to use presence",
    "needs-auth": es ? "Acepta el permiso en la ventana de Discord" : "Accept the prompt in the Discord window",
    linking: es ? "Acepta el permiso en la ventana de Discord" : "Accept the prompt in the Discord window",
    error: errors[detail] || (es ? `No se pudo conectar${detail ? `: ${detail}` : ""}` : `Couldn’t connect${detail ? `: ${detail}` : ""}`),
  };
  return map[kind] || "";
}

function Settings({ theme, setTheme, accent, setAccent, backgroundMode, setBackgroundMode, effects, setEffects, language, setLanguage, fontChoice, setFontChoice, motionEffects, setMotionEffects, scrollMode, setScrollMode, account, onLogout, presenceOn, setPresenceOn, presenceStatus }) {
  const es = language === "es";
  const accents = [
    ["#892bfd", es ? "Morado" : "Purple"],
    ["#e8959b", es ? "Rosa" : "Rose"],
    ["#f2b8a0", es ? "Durazno" : "Peach"],
    ["#f4d38b", es ? "Dorado" : "Gold"],
    ["#79bff2", es ? "Azul" : "Blue"],
    ["#8bd5bd", es ? "Menta" : "Mint"],
    ["#c7a7f5", es ? "Lavanda" : "Lavender"],
  ];
  return (
    <>
      <h1 className="page-title">{es ? "Ajustes" : "Settings"}</h1>
      <div className="settings">
        <section className="settings-section account-section">
          <h2>{es ? "Cuenta" : "Account"}</h2>
          {account.authResult === "error" && !account.user && (
            <div className="account-alert">{es ? "No se pudo iniciar sesión con Discord. Inténtalo de nuevo." : "Couldn’t sign in with Discord. Please try again."}</div>
          )}
          {account.user ? (
            <>
              <div className="row">
                <div className="account-user">
                  <img src={account.user.avatar} alt="" referrerPolicy="no-referrer" />
                  <div>
                    <div style={{ fontWeight: 600 }}>{account.user.name}</div>
                    <div className="setting-description">{es ? "Favoritos, recientes y ajustes guardados en tu cuenta" : "Likes, recents and settings saved to your account"}</div>
                  </div>
                </div>
                <button className="btn ghost" type="button" onClick={onLogout}>{es ? "Cerrar sesión" : "Log out"}</button>
              </div>
              <div className="row">
                <div>
                  <div style={{ fontWeight: 600 }}>{es ? "Mostrar en Discord lo que escucho" : "Show what I’m listening to on Discord"}</div>
                  <div className="setting-description">
                    {presenceOn ? presenceLabel(presenceStatus, es) : (es ? "Requiere la app de Discord abierta en este equipo" : "Requires the Discord desktop app open on this device")}
                  </div>
                </div>
                <button className={`setting-switch ${presenceOn ? "on" : ""}`} role="switch" aria-checked={presenceOn} aria-label={es ? "Presencia de Discord" : "Discord presence"} onClick={() => setPresenceOn((v) => !v)}><span /></button>
              </div>
            </>
          ) : (
            <div className="row">
              <div>
                <div style={{ fontWeight: 600 }}>{es ? "Inicia sesión con Discord" : "Sign in with Discord"}</div>
                <div className="setting-description">{es ? "Guarda tus favoritos, recientes y ajustes en todos tus dispositivos" : "Keep your likes, recents and settings on every device"}</div>
              </div>
              {account.configured && account.db ? (
                <a className="btn discord-login" href="/api/auth/login">{es ? "Iniciar sesión" : "Sign in"}</a>
              ) : (
                <span className="setting-description">{account.loaded ? (es ? "No disponible: falta configurar Discord/MySQL en el servidor" : "Unavailable: Discord/MySQL not configured on the server") : "…"}</span>
              )}
            </div>
          )}
        </section>
        <section className="settings-section">
          <h2>{es ? "Personalización" : "Personalization"}</h2>
        <div className="row">
          <div><div style={{ fontWeight: 600 }}>{es ? "Idioma" : "Language"}</div><div className="setting-description">{es ? "Elige el idioma de la interfaz" : "Choose the interface language"}</div></div>
          <LanguageMenu value={language} onChange={setLanguage} ariaLabel={es ? "Idioma" : "Language"} />
        </div>
        <div className="row">
          <div>
            <div style={{ fontWeight: 600 }}>{es ? "Tema" : "Theme"}</div>
            <div className="setting-description">{es ? "Elige el tema de la aplicación" : "Choose the app theme"}</div>
          </div>
          <div className="pill">
            <button className={theme === "monochrome" ? "on" : ""} onClick={() => setTheme("monochrome")}>{es ? "Oscuro" : "Dark"}</button>
            <button className={theme === "white" ? "on" : ""} onClick={() => setTheme("white")}>{es ? "Claro" : "Light"}</button>
          </div>
        </div>
        <div className="row accent-setting">
          <div>
            <div style={{ fontWeight: 600 }}>{es ? "Color de acento" : "Accent color"}</div>
            <div className="setting-description">{es ? "Personaliza los controles y el reproductor" : "Customize controls and the player"}</div>
          </div>
          <div className="accent-picker">
          <div className="accent-options" aria-label={es ? "Seleccionar color de acento" : "Choose an accent color"}>
            {accents.map(([color, name]) => (
              <button key={color} type="button" className={`accent-swatch ${accent.toLowerCase() === color ? "selected" : ""}`} style={{ "--swatch": color }} onClick={() => setAccent(color)} title={name} aria-label={name} aria-pressed={accent.toLowerCase() === color}><span>{name}</span></button>
            ))}
            <label className="custom-accent" title={es ? "Elegir otro color" : "Choose a custom color"} aria-label={es ? "Elegir otro color" : "Choose a custom color"}>
              <input type="color" value={accent} onChange={(event) => setAccent(event.target.value)} aria-label={es ? "Elegir otro color" : "Choose a custom color"} />
              <span aria-hidden="true">＋</span>
            </label>
          </div>
          <span className="accent-current">{es ? "Actual" : "Current"}: {accents.find(([color]) => accent.toLowerCase() === color)?.[1] || accent.toUpperCase()}</span>
          </div>
        </div>
        <div className="row">
          <div><div style={{ fontWeight: 600 }}>{es ? "Fondo" : "Background"}</div><div className="setting-description">{es ? "Elige el ambiente de la aplicación" : "Choose an app background"}</div></div>
          <div className="pill">
            <button className={backgroundMode === "ambient" ? "on" : ""} onClick={() => setBackgroundMode("ambient")}>{es ? "Cálido" : "Warm"}</button>
            <button className={backgroundMode === "aurora" ? "on" : ""} onClick={() => setBackgroundMode("aurora")}>{es ? "Aurora" : "Aurora"}</button>
            <button className={backgroundMode === "solid" ? "on" : ""} onClick={() => setBackgroundMode("solid")}>{es ? "Sólido" : "Solid"}</button>
          </div>
        </div>
        <div className="row">
          <div><div style={{ fontWeight: 600 }}>{es ? "Tipografía" : "Font"}</div><div className="setting-description">{es ? "Cambia el estilo del texto" : "Change the text style"}</div></div>
          <SelectMenu value={fontChoice} onChange={setFontChoice} options={FONT_OPTIONS.map(([id, label]) => [id, id === "system" ? (es ? "Sistema" : "System") : label])} ariaLabel={es ? "Tipografía" : "Font"} />
        </div>
        <div className="row">
          <div><div style={{ fontWeight: 600 }}>{es ? "Efectos de vidrio" : "Glass effects"}</div><div className="setting-description">{es ? "Transparencias y desenfoque suave" : "Translucency and soft blur"}</div></div>
          <button className={`setting-switch ${effects ? "on" : ""}`} role="switch" aria-checked={effects} aria-label={es ? "Efectos de vidrio" : "Glass effects"} onClick={() => setEffects((value) => !value)}><span /></button>
        </div>
        <div className="row">
          <div><div style={{ fontWeight: 600 }}>{es ? "Desplazamiento" : "Scrolling"}</div><div className="setting-description">{es ? "Elige cómo se desplaza la página" : "Choose how pages scroll"}</div></div>
          <SelectMenu value={scrollMode} onChange={setScrollMode} options={[["smooth", es ? "Suave" : "Smooth"], ["instant", es ? "Inmediato" : "Instant"]]} ariaLabel={es ? "Desplazamiento" : "Scrolling"} />
        </div>
        <div className="row">
          <div><div style={{ fontWeight: 600 }}>{es ? "Animaciones" : "Animations"}</div><div className="setting-description">{es ? "Transiciones, movimiento del fondo y tarjetas" : "Transitions, background motion, and cards"}</div></div>
          <button className={`setting-switch ${motionEffects ? "on" : ""}`} role="switch" aria-checked={motionEffects} aria-label={es ? "Animaciones" : "Animations"} onClick={() => setMotionEffects((value) => !value)}><span /></button>
        </div>
        </section>
        <section className="settings-section">
          <h2>{es ? "Reproducción" : "Playback"}</h2>
        <div className="row">
          <div>
            <div style={{ fontWeight: 600 }}>{es ? "Reproductor" : "Player"}</div>
            <div className="setting-description">
              {es ? "El audio se reproduce en el navegador mediante el reproductor de YouTube." : "Audio plays in your browser through the YouTube player."}
            </div>
          </div>
        </div>
        <div className="row">
          <div>
            <div style={{ fontWeight: 600 }}>{es ? "Letras" : "Lyrics"}</div>
            <div className="setting-description">{es ? "Letras sincronizadas en vivo proporcionadas por LRCLIB." : "Live synced lyrics provided by LRCLIB."}</div>
          </div>
          <a className="credit-button" href="https://lrclib.net/" target="_blank" rel="noreferrer"><span>LRCLIB</span><ExtIcon /></a>
        </div>
        </section>
        <section className="settings-section">
          <h2>{es ? "Créditos" : "Credits"}</h2>
        <div className="row">
          <div>
            <div style={{ fontWeight: 600 }}>{es ? "Atajos" : "Shortcuts"}</div>
            <div style={{ color: "var(--muted-foreground)", fontSize: 13 }}>
              {es ? "Espacio reproducir/pausar · ←/→ avanzar · Shift+←/→ cambiar canción · S aleatorio · R repetir · L letras · Q cola · / buscar" : "Space play/pause · ←/→ seek · Shift+←/→ skip · S shuffle · R repeat · L lyrics · Q queue · / search"}
            </div>
          </div>
        </div>
        <div className="row">
          <div>
            <div style={{ fontWeight: 600 }}>{es ? "Créditos" : "Credits"}</div>
            <div className="setting-description" style={{ marginTop: 4 }}>{es ? "Diseñado por @littlekingplays · proyecto original de Ayle (@alyfinnn) y AeroX." : "Designed by @littlekingplays · original project by Ayle (@alyfinnn) and AeroX."}</div>
            <div className="credit-links">
              <a className="credit-button" href="https://www.youtube.com/@littlekingplays" target="_blank" rel="noreferrer"><span>@littlekingplays</span><ExtIcon /></a>
              <a className="credit-button" href="https://www.youtube.com/@alyfinnn" target="_blank" rel="noreferrer"><span>@alyfinnn</span><ExtIcon /></a>
              <a className="credit-button" href="https://discord.gg/aerox" target="_blank" rel="noreferrer"><span>AeroX</span><ExtIcon /></a>
            </div>
          </div>
        </div>
        </section>
      </div>
    </>
  );
}

function MediaCard({ title, subtitle, art, artist, onClick, onPlay }) {
  return (
    <div className={`card ${artist ? "artist" : ""}`} onClick={onClick}>
      <div className="art">
        <Art src={art} alt="" />
        {onPlay && (
          <button className="play" onClick={(e) => { e.stopPropagation(); onPlay(); }}>
            <PlayIcon size={18} />
          </button>
        )}
      </div>
      <div className="meta">
        <div className="t">{title}</div>
        <div className="a">{subtitle}</div>
      </div>
    </div>
  );
}

function TrackList({ tracks, current, playing, onPlay, onLike, isLiked, onContext, compact }) {
  const show = compact ? tracks.slice(0, 8) : tracks;
  return (
    <div>
      {show.map((t, i) => {
        const active = current && trackKey(current) === trackKey(t);
        return (
          <div
            key={trackKey(t) + i}
            className={`track-row ${active ? "active" : ""}`}
            onDoubleClick={() => onPlay(t, tracks)}
            onContextMenu={(e) => {
              e.preventDefault();
              onContext?.({ x: e.clientX, y: e.clientY, track: t, list: tracks });
            }}
          >
            <div className="idx">{active && playing ? "♪" : i + 1}</div>
            <div className="art" onClick={() => onPlay(t, tracks)} style={{ cursor: "pointer" }}>
              <Art src={t.artwork} alt="" />
            </div>
            <div style={{ minWidth: 0 }}>
              <div className="title">{t.title}</div>
              <div className="sub">{t.author}</div>
            </div>
            <div className="album">{t.album || ""}</div>
            <div className="dur">{formatTime(t.duration || 0, true)}</div>
            <button className={`icon-btn ${isLiked?.(t) ? "on" : ""}`} onClick={() => onLike?.(t)}>
              <HeartIcon filled={!!isLiked?.(t)} size={16} />
            </button>
            <button className="icon-btn more" onClick={(e) => { e.stopPropagation(); onContext?.({ x: e.clientX, y: e.clientY, track: t, list: tracks }); }}>
              <MoreIcon size={16} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
