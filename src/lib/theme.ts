import type { CanvasStyle } from "./geometry";

/** Appearance: light/dark mode (optionally following the OS), accent colour themes and themes imported from .json files. */

export type ThemeMode = "system" | "light" | "dark";
export type Resolved = "light" | "dark";

export interface Accent {
  id: string;
  name: string;
  light: string;
  dark: string;
  /** Text colour on top of the accent */
  fgLight?: string;
  fgDark?: string;
  /** Redraws the canvas in another style. Every other theme only changes colours. */
  canvas?: CanvasStyle;
  /** The theme has a single variant: it is that one whatever the mode says */
  only?: Resolved;
  /** Imported from a .json file: the colours it sets, by mode (see THEME_VARS) */
  vars?: Partial<Record<Resolved, Record<string, string>>>;
}

export const ACCENTS: Accent[] = [
  { id: "violet", name: "Violeta", light: "#5b4cf0", dark: "#8b7dff" },
  { id: "ocean", name: "Oceano", light: "#2563eb", dark: "#60a5fa" },
  { id: "teal", name: "Ciano", light: "#0e7490", dark: "#22d3ee" },
  { id: "forest", name: "Floresta", light: "#0f8a5f", dark: "#34d399" },
  { id: "amber", name: "Âmbar", light: "#b45309", dark: "#fbbf24" },
  { id: "rose", name: "Rosa", light: "#db2777", dark: "#f472b6" },
  { id: "graphite", name: "Grafite", light: "#27272a", dark: "#e4e4e7" },
  { id: "jflap", name: "JFLAP", light: "#4a6ea9", dark: "#4a6ea9", canvas: "jflap", only: "light" },
];

export const DEFAULT_ACCENT = "violet";
export const MODE_KEY = "themeMode";
export const ACCENT_KEY = "accent";
export const JFLAP_KEY = "jflapMode";
/** The imported themes, as their files */
export const CUSTOM_KEY = "customThemes";
/** What the pre-paint script needs of them: their CSS and which have a single variant */
export const CUSTOM_INIT_KEY = "customThemesInit";

export const BG: Record<Resolved, string> = { light: "#f6f6f8", dark: "#0a0b0f" };

/** The colours a theme file can set: the CSS variables of globals.css, without "--". */
export const THEME_VARS = [
  "bg",
  "panel",
  "panel-2",
  "elev",
  "border",
  "border-strong",
  "text",
  "muted",
  "faint",
  "accent",
  "accent-fg",
  "accent-soft",
  "ok",
  "ok-soft",
  "bad",
  "bad-soft",
  "warn",
  "warn-soft",
  "canvas",
  "grid",
  "state-fill",
  "state-stroke",
  "edge",
  "edge-label",
  "active-fill",
] as const;

// ── Imported themes ──────────────────────────────────────────────

/** A theme as a .json file holds it */
export interface ThemeFile {
  name: string;
  light?: Record<string, string>;
  dark?: Record<string, string>;
}

const CUSTOM_PREFIX = "custom-";
let custom: Accent[] = [];

export const customThemes = (): Accent[] => custom;
export const allAccents = (): Accent[] => [...ACCENTS, ...custom];
export const isCustom = (id: string): boolean => custom.some((a) => a.id === id);
export const hasAccent = (id: string): boolean => allAccents().some((a) => a.id === id);

const FUNCTIONS = ["rgb", "rgba", "hsl", "hsla", "hwb", "lab", "lch", "oklab", "oklch", "color", "color-mix", "light-dark", "var"];

/** A colour as CSS writes it. Nothing that could leave the declaration, or load anything. */
export function isColor(v: string): boolean {
  if (v.length > 200 || /url\(|image|expression|[;{}<>\\"'@]/i.test(v)) return false;
  if (/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v) || /^[a-z]+$/i.test(v)) return true;
  const fn = /^([a-z-]+)\((.*)\)$/i.exec(v);
  return !!fn && FUNCTIONS.includes(fn[1].toLowerCase());
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function slug(name: string): string {
  const s = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return s || "tema";
}

function parseColors(v: unknown, mode: Resolved): Record<string, string> {
  if (!isObject(v)) throw new Error(`"${mode}" precisa ser um objeto de cores`);
  const out: Record<string, string> = {};
  for (const [k, value] of Object.entries(v)) {
    const key = k.replace(/^--/, "");
    if (!(THEME_VARS as readonly string[]).includes(key)) throw new Error(`"${mode}.${k}" não é uma cor do tema`);
    if (typeof value !== "string" || !isColor(value.trim())) throw new Error(`"${mode}.${k}" não é uma cor válida`);
    out[key] = value.trim();
  }
  if (!Object.keys(out).length) throw new Error(`"${mode}" não tem nenhuma cor`);
  return out;
}

/** Reads a theme file. Throws with a message for the user if it is not one. */
export function parseTheme(data: unknown): Accent {
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      throw new Error("o arquivo não é um JSON válido");
    }
  }
  if (!isObject(data)) throw new Error("o tema precisa ser um objeto JSON");
  const name = typeof data.name === "string" ? data.name.trim() : "";
  if (!name) throw new Error('falta o nome do tema ("name")');
  if (name.length > 40) throw new Error("o nome do tema é longo demais (máx. 40 letras)");
  const light = data.light === undefined ? undefined : parseColors(data.light, "light");
  const dark = data.dark === undefined ? undefined : parseColors(data.dark, "dark");
  if (!light && !dark) throw new Error('o tema precisa de cores em "light", "dark" ou nos dois');
  const base = ACCENTS[0];
  return {
    id: CUSTOM_PREFIX + slug(name),
    name,
    light: light?.accent ?? dark?.accent ?? base.light,
    dark: dark?.accent ?? light?.accent ?? base.dark,
    fgLight: light?.["accent-fg"] ?? dark?.["accent-fg"],
    fgDark: dark?.["accent-fg"] ?? light?.["accent-fg"],
    only: light && dark ? undefined : light ? "light" : "dark",
    vars: { ...(light && { light }), ...(dark && { dark }) },
  };
}

/** An imported theme back as its file. */
export function themeFile(a: Accent): ThemeFile {
  return { name: a.name, ...(a.vars?.light && { light: a.vars.light }), ...(a.vars?.dark && { dark: a.vars.dark }) };
}

/** The stored themes, skipping any that no longer read. */
export function readCustomThemes(raw: string | null): Accent[] {
  let list: unknown;
  try {
    list = JSON.parse(raw ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  const out: Accent[] = [];
  for (const t of list) {
    try {
      const a = parseTheme(t);
      if (!out.some((b) => b.id === a.id)) out.push(a);
    } catch {}
  }
  return out;
}

/** CSS rules for imported themes. Each mode only sets what the file gives; the rest is the app's. */
export function customCss(list: Accent[]): string {
  return list
    .flatMap((a) =>
      (["light", "dark"] as const)
        .filter((m) => a.vars?.[m])
        .map((m) => {
          const body = Object.entries(a.vars![m]!)
            .map(([k, v]) => `--${k}:${v}`)
            .join(";");
          return `:root${m === "dark" ? ".dark" : ":not(.dark)"}[data-accent="${a.id}"]{${body}}`;
        })
    )
    .join("\n");
}

/** Makes the imported themes available, and (in the browser) applies and stores them. */
export function setCustomThemes(list: Accent[], persist = true) {
  custom = list;
  if (typeof document === "undefined") return;
  const css = customCss(list);
  let style = document.getElementById("custom-themes");
  if (!style) {
    style = document.createElement("style");
    style.id = "custom-themes";
    document.head.appendChild(style);
  }
  style.textContent = css;
  if (!persist) return;
  try {
    localStorage.setItem(CUSTOM_KEY, JSON.stringify(list.map(themeFile)));
    const only = Object.fromEntries(list.filter((a) => a.only).map((a) => [a.id, a.only]));
    localStorage.setItem(CUSTOM_INIT_KEY, JSON.stringify({ css, only }));
  } catch {}
}

// ── Lookups ──────────────────────────────────────────────────────

export const findAccent = (id: string): Accent => allAccents().find((a) => a.id === id) ?? ACCENTS[0];
/** The one mode a theme has, if it has only one */
export const fixedMode = (accent: string): Resolved | undefined => findAccent(accent).only;
export const canvasStyle = (accent: string): CanvasStyle => findAccent(accent).canvas ?? "modern";

export function resolveTheme(mode: ThemeMode, accent: string, prefersDark: boolean): Resolved {
  const only = fixedMode(accent);
  if (only) return only;
  return mode === "system" ? (prefersDark ? "dark" : "light") : mode;
}

/** CSS rules for every accent, in both modes. Rendered once in <head>. */
export function accentCss(): string {
  return ACCENTS.map(
    (a) =>
      `:root[data-accent="${a.id}"]{--accent:${a.light};--accent-fg:${a.fgLight ?? "#ffffff"}}` +
      `:root.dark[data-accent="${a.id}"]{--accent:${a.dark};--accent-fg:${a.fgDark ?? "#0b0a12"}}`
  ).join("\n");
}

const BUILTIN_ONLY = Object.fromEntries(ACCENTS.filter((a) => a.only).map((a) => [a.id, a.only]));

/** Runs before first paint so the page never flashes the wrong theme. */
export const THEME_INIT_SCRIPT = `(function(){var d=document.documentElement;try{
var m=localStorage.getItem("${MODE_KEY}");
if(!m){var legacy=localStorage.getItem("theme");m=legacy==="light"||legacy==="dark"?legacy:"system";}
var a=localStorage.getItem("${ACCENT_KEY}")||"${DEFAULT_ACCENT}";
var dark=m==="dark"||(m==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);
var only=${JSON.stringify(BUILTIN_ONLY)};
try{var c=JSON.parse(localStorage.getItem("${CUSTOM_INIT_KEY}")||"null");
if(c&&c.css){var s=document.createElement("style");s.id="custom-themes";s.textContent=c.css;document.head.appendChild(s);}
if(c&&c.only)for(var k in c.only)only[k]=c.only[k];}catch(e){}
if(only[a])dark=only[a]==="dark";
d.classList.toggle("dark",dark);d.dataset.accent=a;d.dataset.mode=m;
}catch(e){d.classList.add("dark");d.dataset.accent="${DEFAULT_ACCENT}";}})()`;

export function systemPrefersDark(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function applyToDocument(resolved: Resolved, accent: string, mode: ThemeMode) {
  const d = document.documentElement;
  d.classList.toggle("dark", resolved === "dark");
  d.dataset.accent = accent;
  d.dataset.mode = mode;
}

/**
 * The theme on screen as a file, to start a new one from. Built-in themes are read from
 * the page, every colour of each of their modes.
 */
export function currentThemeFile(accent: string): ThemeFile {
  const a = findAccent(accent);
  if (a.vars) return themeFile(a);
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  // Nothing may animate while the other mode is looked at
  const freeze = document.createElement("style");
  freeze.textContent = "*,*::before,*::after{transition:none!important}";
  document.head.appendChild(freeze);
  const read = (m: Resolved) => {
    root.classList.toggle("dark", m === "dark");
    const cs = getComputedStyle(root);
    return Object.fromEntries(THEME_VARS.map((v) => [v, cs.getPropertyValue(`--${v}`).trim()]));
  };
  const file: ThemeFile = { name: `${a.name} personalizado` };
  for (const m of a.only ? [a.only] : (["light", "dark"] as const)) file[m] = read(m);
  root.classList.toggle("dark", wasDark);
  void getComputedStyle(root).color;
  freeze.remove();
  return file;
}

export const themeFileName = (file: ThemeFile): string => `${slug(file.name)}.json`;
