"use client";

import { create } from "zustand";
import { Automaton, MachineType, TYPE_LABEL, emptyAutomaton, uid } from "./types";
import { Pair, PcpMode } from "./pcp";
import { SimState } from "./simulate";
import {
  ACCENT_KEY,
  Accent,
  CUSTOM_KEY,
  DEFAULT_ACCENT,
  JFLAP_KEY,
  MODE_KEY,
  Resolved,
  ThemeMode,
  applyToDocument,
  findAccent,
  fixedMode,
  hasAccent,
  readCustomThemes,
  resolveTheme,
  setCustomThemes,
  systemPrefersDark,
} from "./theme";

export interface Doc {
  id: string;
  title: string;
  filePath?: string;
  automaton: Automaton;
  past: Automaton[];
  future: Automaton[];
  dirty: boolean;
  sim: SimState | null;
  /** Inputs used in the multiple-run panel */
  batch: string;
  /** Bumped to ask the canvas to fit content into view */
  fitNonce: number;
  /** JFLAP mode only: the window holds a regular expression or a grammar instead of an automaton */
  regex?: string;
  grammar?: Production[];
}

export interface Production {
  l: string;
  r: string;
}

export interface ReductionDoc {
  id: string;
  title: string;
  mode: PcpMode;
  pairs: Pair[];
  derived?: boolean;
}

export type Panel = "sim" | "batch" | "convert" | "info";

interface Store {
  docs: Doc[];
  reductions: ReductionDoc[];
  tabOrder: string[];
  activeId: string | null;
  /** User preference */
  themeMode: ThemeMode;
  /** What is actually shown */
  resolvedTheme: Resolved;
  accent: string;
  /** Themes imported from .json files */
  customThemes: Accent[];
  /** The whole interface imitates JFLAP (only while the JFLAP theme is on) */
  jflapMode: boolean;
  /** Which side panel is open, and what the canvas highlights */
  panel: Panel;
  /** Whether that panel is showing */
  panelOpen: boolean;
  showNondet: boolean;
  showLambda: boolean;
  toast: { id: number; text: string; kind: "info" | "error" | "ok" } | null;

  openDoc: (a: Automaton, title?: string, extra?: Partial<Doc>) => string;
  newDoc: (type: MachineType) => string;
  closeDoc: (id: string) => void;
  openReduction: (init?: Partial<Omit<ReductionDoc, "id">>) => string;
  patchReduction: (id: string, patch: Partial<Omit<ReductionDoc, "id">>) => void;
  closeReduction: (id: string) => void;
  setActive: (id: string | null) => void;
  /** Mutate with an undo snapshot */
  apply: (fn: (a: Automaton) => Automaton) => void;
  /** Push an undo snapshot without changing anything (before a drag) */
  snapshot: () => void;
  /** Mutate without recording history (during a drag) */
  mutate: (fn: (a: Automaton) => Automaton) => void;
  undo: () => void;
  redo: () => void;
  patchDoc: (id: string, patch: Partial<Doc>) => void;
  patchUi: (patch: Partial<Pick<Store, "panel" | "panelOpen" | "showNondet" | "showLambda">>) => void;
  setSim: (sim: SimState | null) => void;
  requestFit: () => void;
  setThemeMode: (m: ThemeMode) => void;
  setAccent: (id: string) => void;
  /** Reads the imported themes kept in this browser */
  loadCustomThemes: () => void;
  /** Adds (or replaces, by name) an imported theme and switches to it */
  addCustomTheme: (theme: Accent) => void;
  removeCustomTheme: (id: string) => void;
  setJflapMode: (on: boolean) => void;
  /** Re-resolve "system" after the OS appearance changed */
  syncSystemTheme: () => void;
  /** Switch to the opposite of what is currently shown */
  toggleTheme: () => void;
  showToast: (text: string, kind?: "info" | "error" | "ok") => void;
}

const HISTORY = 200;
let untitled = 0;

function updateActive(s: Store, fn: (d: Doc) => Partial<Doc>): Partial<Store> {
  return { docs: s.docs.map((d) => (d.id === s.activeId ? { ...d, ...fn(d) } : d)) };
}

export function orderedTabIds(docs: Doc[], reductions: ReductionDoc[], tabOrder: string[]): string[] {
  const present = new Set<string>([...docs.map((d) => d.id), ...reductions.map((r) => r.id)]);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of tabOrder) {
    if (present.has(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  for (const d of docs) {
    if (!seen.has(d.id)) {
      seen.add(d.id);
      out.push(d.id);
    }
  }
  for (const r of reductions) {
    if (!seen.has(r.id)) {
      seen.add(r.id);
      out.push(r.id);
    }
  }
  return out;
}

export const useStore = create<Store>((set, get) => ({
  docs: [],
  reductions: [],
  tabOrder: [],
  activeId: null,
  themeMode: "system",
  resolvedTheme: "dark",
  accent: DEFAULT_ACCENT,
  customThemes: [],
  jflapMode: false,
  panel: "sim",
  panelOpen: true,
  showNondet: false,
  showLambda: false,
  toast: null,

  openDoc: (automaton, title, extra) => {
    const id = uid("doc");
    const doc: Doc = {
      id,
      title: title ?? `Sem título ${++untitled}`,
      automaton,
      past: [],
      future: [],
      dirty: false,
      sim: null,
      batch: "",
      fitNonce: 1,
      ...extra,
    };
    set((s) => {
      const order = orderedTabIds(s.docs, s.reductions, s.tabOrder);
      return { docs: [...s.docs, doc], tabOrder: [...order, id], activeId: id };
    });
    return id;
  },

  newDoc: (type) => get().openDoc(emptyAutomaton(type), `${TYPE_LABEL[type]} ${++untitled}`, { fitNonce: 0 }),

  closeDoc: (id) =>
    set((s) => {
      const order = orderedTabIds(s.docs, s.reductions, s.tabOrder);
      const idx = order.indexOf(id);
      const docs = s.docs.filter((d) => d.id !== id);
      const nextOrder = order.filter((x) => x !== id);
      let activeId = s.activeId;
      if (activeId === id) activeId = nextOrder[Math.min(idx, nextOrder.length - 1)] ?? null;
      return { docs, tabOrder: nextOrder, activeId };
    }),

  openReduction: (init) => {
    const id = uid("red");
    const red: ReductionDoc = {
      id,
      title: init?.title ?? "Redução MPCP → PCP",
      mode: init?.mode ?? "mpcp",
      pairs: init?.pairs ? init.pairs.map((p) => ({ ...p })) : [{ top: "", bottom: "" }],
      derived: init?.derived ?? false,
    };
    set((s) => {
      const order = orderedTabIds(s.docs, s.reductions, s.tabOrder);
      return { reductions: [...s.reductions, red], tabOrder: [...order, id], activeId: id };
    });
    return id;
  },

  patchReduction: (id, patch) =>
    set((s) => ({
      reductions: s.reductions.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    })),

  closeReduction: (id) =>
    set((s) => {
      const order = orderedTabIds(s.docs, s.reductions, s.tabOrder);
      const idx = order.indexOf(id);
      const reductions = s.reductions.filter((r) => r.id !== id);
      const nextOrder = order.filter((x) => x !== id);
      let activeId = s.activeId;
      if (activeId === id) activeId = nextOrder[Math.min(idx, nextOrder.length - 1)] ?? null;
      return { reductions, tabOrder: nextOrder, activeId };
    }),

  setActive: (id) => set({ activeId: id }),

  apply: (fn) =>
    set((s) =>
      updateActive(s, (d) => {
        const next = fn(d.automaton);
        if (next === d.automaton) return {};
        return {
          automaton: next,
          past: [...d.past.slice(-HISTORY), d.automaton],
          future: [],
          dirty: true,
          sim: null,
        };
      })
    ),

  snapshot: () =>
    set((s) => updateActive(s, (d) => ({ past: [...d.past.slice(-HISTORY), d.automaton], future: [] }))),

  mutate: (fn) => set((s) => updateActive(s, (d) => ({ automaton: fn(d.automaton), dirty: true }))),

  undo: () =>
    set((s) =>
      updateActive(s, (d) => {
        if (!d.past.length) return {};
        return {
          automaton: d.past[d.past.length - 1],
          past: d.past.slice(0, -1),
          future: [d.automaton, ...d.future],
          dirty: true,
          sim: null,
        };
      })
    ),

  redo: () =>
    set((s) =>
      updateActive(s, (d) => {
        if (!d.future.length) return {};
        return {
          automaton: d.future[0],
          past: [...d.past, d.automaton],
          future: d.future.slice(1),
          dirty: true,
          sim: null,
        };
      })
    ),

  patchDoc: (id, patch) => set((s) => ({ docs: s.docs.map((d) => (d.id === id ? { ...d, ...patch } : d)) })),

  // Asking for one of the panels shows it
  patchUi: (patch) => set(patch.panel ? { panelOpen: true, ...patch } : patch),

  setSim: (sim) => set((s) => updateActive(s, () => ({ sim }))),

  requestFit: () => set((s) => updateActive(s, (d) => ({ fitNonce: d.fitNonce + 1 }))),

  setThemeMode: async (themeMode) => {
    try {
      localStorage.setItem(MODE_KEY, themeMode);
    } catch {}
    set({ themeMode });
    await applyAppearance();
  },

  setAccent: async (accent) => {
    if (!hasAccent(accent)) accent = DEFAULT_ACCENT;
    try {
      localStorage.setItem(ACCENT_KEY, accent);
    } catch {}
    set({ accent });
    await applyAppearance();
  },

  loadCustomThemes: () => {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(CUSTOM_KEY);
    } catch {}
    const customThemes = readCustomThemes(raw);
    setCustomThemes(customThemes);
    set({ customThemes });
  },

  addCustomTheme: (theme) => {
    const customThemes = [...get().customThemes.filter((a) => a.id !== theme.id), theme];
    setCustomThemes(customThemes);
    set({ customThemes });
    get().setAccent(theme.id);
  },

  removeCustomTheme: (id) => {
    const customThemes = get().customThemes.filter((a) => a.id !== id);
    // Leave the theme before its colours go
    if (get().accent === id) get().setAccent(DEFAULT_ACCENT);
    setCustomThemes(customThemes);
    set({ customThemes });
  },

  setJflapMode: (on) => {
    try {
      localStorage.setItem(JFLAP_KEY, on ? "1" : "0");
    } catch {}
    const api = window.electronAPI;
    // Electron swaps the windows themselves: JFLAP's are square, frameless, one per document
    if (api?.setJflap) return void api.setJflap({ on, docs: packDocs(get().docs) });
    set((s) => ({ jflapMode: on, activeId: s.docs.some((d) => d.id === s.activeId) ? s.activeId : null }));
    if (!on) set(adoptDocs(get().docs));
  },

  syncSystemTheme: () => {
    const { themeMode, accent, resolvedTheme } = get();
    if (themeMode !== "system") return;
    const resolved = resolveTheme(themeMode, accent, systemPrefersDark());
    if (resolved === resolvedTheme) return;
    setResolved(resolved, accent, themeMode);
    set({ resolvedTheme: resolved });
  },

  toggleTheme: () => {
    const { accent, resolvedTheme, setThemeMode, showToast } = get();
    const only = fixedMode(accent);
    if (only) return showToast(`O tema ${findAccent(accent).name} só tem versão ${only === "dark" ? "escura" : "clara"}`);
    setThemeMode(resolvedTheme === "dark" ? "light" : "dark");
  },

  showToast: (text, kind = "info") => {
    const id = Date.now();
    set({ toast: { id, text, kind } });
    setTimeout(() => {
      if (get().toast?.id === id) set({ toast: null });
    }, 3200);
  },
}));

/** Documents in a form that can be sent to another window. */
export function packDocs(docs: Doc[]): Doc[] {
  return docs.map((d) => ({ ...d, sim: null }));
}

/** Documents the modern interface can show: expressions and grammars only exist in JFLAP mode. */
export function adoptDocs(docs: Doc[]): { docs: Doc[]; activeId: string | null } {
  const kept = docs.filter((d) => d.regex === undefined && !d.grammar).map((d) => ({ ...d, fitNonce: d.fitNonce + 1 }));
  return { docs: kept, activeId: kept[kept.length - 1]?.id ?? null };
}

/** Applies the current mode and accent to the native window and the page. */
async function applyAppearance() {
  const { themeMode, accent } = useStore.getState();
  // In Electron the native theme decides what prefers-color-scheme reports, so set it first
  const nativeDark = await electronTheme(themeMode, accent);
  const now = useStore.getState();
  if (now.themeMode !== themeMode || now.accent !== accent) return;
  const resolved = resolveTheme(themeMode, accent, nativeDark ?? systemPrefersDark());
  setResolved(resolved, accent, themeMode);
  useStore.setState({ resolvedTheme: resolved });
}

function setResolved(resolved: Resolved, accent: string, mode: ThemeMode) {
  const root = document.documentElement;
  root.classList.add("theme-transition");
  applyToDocument(resolved, accent, mode);
  clearTimeout(transitionTimer);
  transitionTimer = setTimeout(() => root.classList.remove("theme-transition"), 320);
}
let transitionTimer: ReturnType<typeof setTimeout> | undefined;

/** Tells Electron (if present) about the theme; resolves to whether the native theme is dark. */
async function electronTheme(mode: ThemeMode, accent: string): Promise<boolean | null> {
  const api = typeof window !== "undefined" ? window.electronAPI : undefined;
  if (!api?.setTheme) return null;
  try {
    return await api.setTheme({
      mode,
      accent,
      lightOnly: fixedMode(accent) === "light",
      darkOnly: fixedMode(accent) === "dark",
    });
  } catch {
    return null;
  }
}

export function useActiveDoc(): Doc | null {
  return useStore((s) => s.docs.find((d) => d.id === s.activeId) ?? null);
}

export function useActiveReduction(): ReductionDoc | null {
  return useStore((s) => s.reductions.find((r) => r.id === s.activeId) ?? null);
}
