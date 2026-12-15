"use client";

import { Doc, useStore } from "./store";
import { parseFile, toJson } from "./fileio";
import { docToJff } from "./jflap";
import { currentThemeFile, findAccent, parseTheme, themeFileName } from "./theme";

export interface ElectronAPI {
  isElectron: true;
  platform: string;
  openFile: () => Promise<{ filePath: string; name: string; content: string } | null>;
  saveFile: (opts: {
    filePath?: string;
    defaultName?: string;
    content: string;
    /** "base64" for binary files */
    encoding?: "base64";
    filters?: { name: string; extensions: string[] }[];
  }) => Promise<{ filePath: string; name: string } | null>;
  onMenu: (cb: (channel: string) => void) => () => void;
  /** Sets the native theme source; resolves to whether the native theme is now dark */
  setTheme?: (opts: { mode: string; accent: string; lightOnly: boolean; darkOnly: boolean }) => Promise<boolean>;
  /** What this window should show: its documents, and whether it is a JFLAP-mode window */
  takeSession?: () => Promise<{ jflap: boolean; docs: Doc[] }>;
  putSession?: (docs: Doc[]) => void;
  /** Documents open in the other windows */
  otherDocs?: () => Promise<Doc[]>;
  setJflap?: (opts: { on: boolean; docs: Doc[] }) => Promise<void>;
  /** Opens a JFLAP window for a document, or the "new" window */
  jflapOpen?: (doc: Doc | null) => Promise<void>;
  /** macOS: replaces the menu bar (see lib/menu) */
  setMenus?: (menus: unknown[]) => void;
  windowControl?: (action: "minimize" | "maximize" | "close" | "quit") => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export const electron = () => (typeof window !== "undefined" ? window.electronAPI : undefined);

function baseName(name: string) {
  return name.replace(/\.(automata|jff|json)$/i, "");
}

function browserDownload(name: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function browserPick(): Promise<{ name: string; content: string } | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".automata,.jff,.json";
    input.onchange = async () => {
      const f = input.files?.[0];
      resolve(f ? { name: f.name, content: await f.text() } : null);
    };
    input.click();
  });
}

/** Asks for a file and returns its raw contents. */
export async function pickFile(): Promise<{ name: string; content: string; filePath?: string } | null> {
  const api = electron();
  return api ? api.openFile() : browserPick();
}

export { baseName };

export async function openFile() {
  const { openDoc, showToast } = useStore.getState();
  try {
    const api = electron();
    const res = api ? await api.openFile() : await browserPick();
    if (!res) return;
    const a = parseFile(res.content, res.name);
    const isJff = res.name.toLowerCase().endsWith(".jff");
    openDoc(a, baseName(res.name), {
      filePath: api && !isJff && "filePath" in res ? (res as { filePath: string }).filePath : undefined,
    });
    showToast(`Aberto: ${res.name}`, "ok");
  } catch (e) {
    showToast(`Erro ao abrir: ${(e as Error).message}`, "error");
  }
}

/** @returns whether the document was saved */
export async function saveFile(as = false, ext: "automata" | "jff" = "automata"): Promise<boolean> {
  const { docs, activeId, patchDoc, showToast } = useStore.getState();
  const doc = docs.find((d) => d.id === activeId);
  if (!doc) return false;
  const path = as ? undefined : doc.filePath;
  const jff = path ? /\.jff$/i.test(path) : ext === "jff";
  const content = jff ? docToJff(doc) : toJson(doc.automaton);
  const name = `${doc.title}.${jff ? "jff" : "automata"}`;
  const api = electron();
  if (!api) {
    browserDownload(name, content, jff ? "application/xml" : "application/json");
    patchDoc(doc.id, { dirty: false });
    return true;
  }
  const res = await api.saveFile({
    filePath: path,
    defaultName: name,
    content,
    filters: [jff ? { name: "JFLAP", extensions: ["jff"] } : { name: "Automata Studio", extensions: ["automata"] }],
  });
  if (!res) return false;
  patchDoc(doc.id, { filePath: res.filePath, title: baseName(res.name), dirty: false });
  showToast("Salvo", "ok");
  return true;
}

export async function exportJff() {
  const { docs, activeId, showToast } = useStore.getState();
  const doc = docs.find((d) => d.id === activeId);
  if (!doc) return;
  const content = docToJff(doc);
  const api = electron();
  if (!api) return browserDownload(`${doc.title}.jff`, content, "application/xml");
  const res = await api.saveFile({
    defaultName: `${doc.title}.jff`,
    content,
    filters: [{ name: "JFLAP", extensions: ["jff"] }],
  });
  if (res) showToast(`Exportado: ${res.name}`, "ok");
}

/** Asks for a theme file and switches to it. */
export async function importTheme() {
  const { addCustomTheme, showToast } = useStore.getState();
  try {
    const res = await pickFile();
    if (!res) return;
    const theme = parseTheme(res.content);
    addCustomTheme(theme);
    showToast(`Tema importado: ${theme.name}`, "ok");
  } catch (e) {
    showToast(`Tema inválido: ${(e as Error).message}`, "error");
  }
}

/** Saves the theme on screen as a .json file, to edit and import back. */
export async function exportTheme() {
  const { accent, showToast } = useStore.getState();
  const file = currentThemeFile(accent);
  const name = themeFileName(file);
  const content = JSON.stringify(file, null, 2) + "\n";
  const api = electron();
  if (!api) return browserDownload(name, content, "application/json");
  const res = await api.saveFile({ defaultName: name, content, filters: [{ name: "Tema", extensions: ["json"] }] });
  if (res) showToast(`Tema ${findAccent(accent).name} exportado: ${res.name}`, "ok");
}

const SVG_VARS = [
  "--canvas",
  "--state-fill",
  "--state-stroke",
  "--edge",
  "--edge-label",
  "--accent",
  "--active-fill",
  "--ok",
  "--bad",
  "--warn",
  "--muted",
  "--text",
  "--font-mono",
  "--font-sans",
];

/** The canvas on screen as a standalone SVG. */
export function canvasSvg(): { content: string; width: number; height: number } | null {
  // JFLAP mode keeps hidden tabs around, so take the one that is showing
  const svg = [...document.querySelectorAll<SVGSVGElement>("svg[data-canvas]")].find((s) => s.getClientRects().length);
  const world = svg?.querySelector<SVGGElement>("g[data-world]");
  if (!svg || !world) return null;
  const bbox = world.getBBox();
  const pad = 30;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.querySelector("[data-grid]")?.remove();
  clone.querySelectorAll("[data-ui]").forEach((n) => n.remove());
  clone.querySelector("g[data-world]")?.setAttribute("transform", "");
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("viewBox", `${bbox.x - pad} ${bbox.y - pad} ${bbox.width + pad * 2} ${bbox.height + pad * 2}`);
  clone.setAttribute("width", String(Math.ceil(bbox.width + pad * 2)));
  clone.setAttribute("height", String(Math.ceil(bbox.height + pad * 2)));
  clone.removeAttribute("class");
  const cs = getComputedStyle(document.documentElement);
  const vars = SVG_VARS.map((v) => `${v}:${cs.getPropertyValue(v)};`).join("");
  const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
  style.textContent = `svg{${vars}background:var(--canvas)} .edge-label{fill:var(--edge-label);paint-order:stroke;stroke:var(--canvas);stroke-width:5px;stroke-linejoin:round;font-family:var(--font-mono);font-size:13px}`;
  clone.insertBefore(style, clone.firstChild);
  return {
    content: new XMLSerializer().serializeToString(clone),
    width: Math.ceil(bbox.width + pad * 2),
    height: Math.ceil(bbox.height + pad * 2),
  };
}

export async function exportSvg() {
  const { docs, activeId, showToast } = useStore.getState();
  const doc = docs.find((d) => d.id === activeId);
  const content = canvasSvg()?.content;
  if (!doc || !content) return;
  const api = electron();
  if (!api) return browserDownload(`${doc.title}.svg`, content, "image/svg+xml");
  const res = await api.saveFile({
    defaultName: `${doc.title}.svg`,
    content,
    filters: [{ name: "SVG", extensions: ["svg"] }],
  });
  if (res) showToast(`Imagem exportada: ${res.name}`, "ok");
}

/** Saves binary data, in the app or as a browser download. */
export async function saveBytes(name: string, ext: string, bytes: Uint8Array, mime: string) {
  const api = electron();
  if (!api) {
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${name}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  await api.saveFile({
    defaultName: `${name}.${ext}`,
    content: btoa(bin),
    encoding: "base64",
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
  });
}
