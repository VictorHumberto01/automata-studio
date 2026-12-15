"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Download, Monitor, Moon, Sun, Upload, X } from "lucide-react";
import { useStore } from "@/lib/store";
import { accel, accelLabel } from "@/lib/menu";
import { ThemeMode, allAccents, canvasStyle, findAccent, fixedMode } from "@/lib/theme";
import { exportTheme, importTheme } from "@/lib/platform";
import { computeEdges } from "@/lib/geometry";
import { Automaton } from "@/lib/types";
import { JflapArrowMarker, JflapEdge, JflapState } from "./JflapCanvas";
import { askConfirm } from "./Modal";
import { Kbd, cx } from "./ui";

const MODES: { id: ThemeMode; label: string; icon: React.ReactNode }[] = [
  { id: "system", label: "Sistema", icon: <Monitor size={14} /> },
  { id: "light", label: "Claro", icon: <Sun size={14} /> },
  { id: "dark", label: "Escuro", icon: <Moon size={14} /> },
];

/** Asks, then forgets an imported theme. */
export async function removeTheme(id: string) {
  const { name } = findAccent(id);
  if (await askConfirm(`Remover o tema ${name}? Para usá-lo de novo, importe o arquivo outra vez.`, "Remover")) useStore.getState().removeCustomTheme(id);
}

export function ThemeMenu() {
  const themeMode = useStore((s) => s.themeMode);
  const resolved = useStore((s) => s.resolvedTheme);
  const accent = useStore((s) => s.accent);
  useStore((s) => s.customThemes);
  const { setThemeMode, setAccent, setJflapMode } = useStore.getState();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const only = fixedMode(accent);
  const Icon = only === "light" ? Sun : only === "dark" ? Moon : themeMode === "system" ? Monitor : resolved === "dark" ? Moon : Sun;

  const enterJflap = async () => {
    setOpen(false);
    if (window.electronAPI?.setJflap && useStore.getState().reductions.length > 0) {
      if (!(await askConfirm("Entrar no modo JFLAP fecha as abas de redução MPCP → PCP abertas. Continuar?", "Continuar"))) return;
    }
    setJflapMode(true);
  };

  return (
    <div className="relative" ref={ref}>
      <button
        title="Aparência"
        aria-label="Aparência"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cx(
          "flex h-8 items-center gap-1.5 rounded-lg px-2 transition-colors",
          open ? "bg-panel-2 text-text" : "text-muted hover:bg-panel-2 hover:text-text"
        )}
      >
        <Icon size={15} />
        <span className="h-2.5 w-2.5 rounded-full ring-1 ring-border" style={{ background: "var(--accent)" }} />
      </button>

      {open && (
        <div className="animate-pop absolute right-0 top-10 z-40 w-72 rounded-2xl border border-border bg-elev p-3 shadow-pop">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">Aparência</div>
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-panel-2 p-1">
            {MODES.map((m) => (
              <button
                key={m.id}
                disabled={!!only}
                onClick={() => setThemeMode(m.id)}
                className={cx(
                  "flex flex-col items-center gap-1 rounded-lg py-2 text-[12px] font-medium transition-all disabled:pointer-events-none disabled:opacity-50",
                  themeMode === m.id ? "bg-elev text-text shadow-sm ring-1 ring-border" : "text-muted hover:text-text"
                )}
              >
                {m.icon}
                {m.label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-faint">
            {only
              ? `O tema ${findAccent(accent).name} só tem versão ${only === "dark" ? "escura" : "clara"}.`
              : themeMode === "system"
              ? `Seguindo o sistema operacional · agora ${resolved === "dark" ? "escuro" : "claro"}`
              : "Alternar claro/escuro rapidamente:"}{" "}
            {!only && themeMode !== "system" && <Kbd>{accelLabel(accel("L", true))}</Kbd>}
          </p>

          <div className="mb-2 mt-4 text-[11px] font-semibold uppercase tracking-wider text-faint">Tema de cor</div>
          <div className="grid grid-cols-4 gap-1.5">
            {allAccents().map((a) => {
              const active = a.id === accent;
              return (
                <div key={a.id} className="group relative">
                  <button
                    onClick={() => setAccent(a.id)}
                    title={a.name}
                    className={cx(
                      "flex w-full flex-col items-center gap-1.5 rounded-xl px-1 py-2 text-[11px] transition-colors",
                      active ? "bg-panel-2 text-text" : "text-muted hover:bg-panel-2/60 hover:text-text"
                    )}
                  >
                    <span
                      className={cx(
                        "grid h-7 w-7 place-items-center rounded-full transition-transform",
                        active ? "scale-110 ring-2 ring-offset-2 ring-offset-elev" : "ring-1 ring-border"
                      )}
                      style={{
                        // A theme with its own canvas is shown as one of its states
                        background: a.canvas
                          ? "radial-gradient(circle, #ffff96 0 62%, #000 64% 68%, #ffff96 70%)"
                          : `linear-gradient(135deg, ${a.light} 0 50%, ${a.dark} 50% 100%)`,
                        border: a.canvas ? "1px solid #000" : undefined,
                        ["--tw-ring-color" as string]: active ? (resolved === "dark" ? a.dark : a.light) : undefined,
                      }}
                    >
                      {active && <Check size={13} strokeWidth={3} className={a.canvas ? "text-black" : "text-white drop-shadow"} />}
                    </span>
                    <span className="max-w-full truncate">{a.name}</span>
                  </button>
                  {a.vars && (
                    <button
                      onClick={() => removeTheme(a.id)}
                      title={`Remover o tema ${a.name}`}
                      aria-label={`Remover o tema ${a.name}`}
                      className="absolute right-0.5 top-0.5 grid h-4 w-4 place-items-center rounded-full bg-elev text-muted opacity-0 ring-1 ring-border transition-opacity hover:text-bad focus-visible:opacity-100 group-hover:opacity-100"
                    >
                      <X size={10} strokeWidth={2.5} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <button
              onClick={() => importTheme()}
              title="Abre um tema salvo em .json"
              className="flex items-center justify-center gap-1.5 rounded-lg border border-border bg-panel px-2 py-1.5 text-[11px] font-medium text-muted transition-colors hover:bg-panel-2 hover:text-text"
            >
              <Upload size={12} />
              Importar .json
            </button>
            <button
              onClick={() => exportTheme()}
              title="Salva o tema atual em .json, para editar e importar de volta"
              className="flex items-center justify-center gap-1.5 rounded-lg border border-border bg-panel px-2 py-1.5 text-[11px] font-medium text-muted transition-colors hover:bg-panel-2 hover:text-text"
            >
              <Download size={12} />
              Exportar atual
            </button>
          </div>

          {canvasStyle(accent) === "jflap" && (
            <button
              onClick={enterJflap}
              className="mt-3 flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-panel px-3 py-2 text-left transition-colors hover:bg-panel-2"
            >
              <span>
                <span className="block text-[12px] font-semibold text-text">Entrar no modo JFLAP</span>
                <span className="block text-[11px] text-faint">Troca a interface inteira pela do JFLAP 7.1</span>
              </span>
              <ArrowRight size={14} className="shrink-0 text-muted" />
            </button>
          )}

          {canvasStyle(accent) === "jflap" ? <JflapPreview /> : <ThemePreview />}
        </div>
      )}
    </div>
  );
}

const PREVIEW: Automaton = {
  type: "fa",
  states: [
    { id: "0", name: "q0", x: 62, y: 46, initial: true, final: false },
    { id: "1", name: "q1", x: 140, y: 46, initial: false, final: false },
    { id: "2", name: "q2", x: 218, y: 46, initial: false, final: true },
  ],
  transitions: [
    { id: "a", from: "0", to: "1", read: "a" },
    { id: "b", from: "1", to: "2", read: "b" },
  ],
  notes: [],
};

/** The same automaton as ThemePreview, in the JFLAP canvas style. */
function JflapPreview() {
  return (
    <div className="mt-4 overflow-hidden rounded-xl border border-border bg-canvas">
      <svg viewBox="0 0 260 84" className="block w-full">
        <defs>
          <JflapArrowMarker id="pv-arrow-jflap" />
        </defs>
        {computeEdges(PREVIEW, "jflap").map((e) => (
          <JflapEdge key={e.key} edge={e} text={(t) => t.read} marker="pv-arrow-jflap" />
        ))}
        {PREVIEW.states.map((s) => (
          <JflapState key={s.id} state={s} active={s.id === "1"} />
        ))}
      </svg>
    </div>
  );
}

/** A tiny automaton drawn with the live theme tokens. */
function ThemePreview() {
  return (
    <div className="mt-4 overflow-hidden rounded-xl border border-border bg-canvas">
      <svg viewBox="0 0 260 70" className="block w-full">
        <defs>
          <marker id="pv-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto">
            <path d="M0,0.5 L10,5 L0,9.5 L2.5,5 z" style={{ fill: "var(--edge)" }} />
          </marker>
          <marker id="pv-arrow-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto">
            <path d="M0,0.5 L10,5 L0,9.5 L2.5,5 z" style={{ fill: "var(--accent)" }} />
          </marker>
        </defs>
        <path d="M14 38 L39 38" style={{ stroke: "var(--edge)" }} strokeWidth={1.5} markerEnd="url(#pv-arrow)" />
        <path d="M70 38 L114 38" style={{ stroke: "var(--accent)" }} strokeWidth={2} markerEnd="url(#pv-arrow-a)" />
        <path d="M146 38 L190 38" style={{ stroke: "var(--edge)" }} strokeWidth={1.5} markerEnd="url(#pv-arrow)" />
        <text x="92" y="30" textAnchor="middle" className="edge-label" style={{ fill: "var(--accent)", fontWeight: 700, fontSize: 11 }}>
          a
        </text>
        <text x="168" y="30" textAnchor="middle" className="edge-label" style={{ fontSize: 11 }}>
          b
        </text>
        <circle cx="55" cy="38" r="15" style={{ fill: "var(--state-fill)", stroke: "var(--state-stroke)" }} strokeWidth={1.5} />
        <circle cx="130" cy="38" r="15" style={{ fill: "var(--active-fill)", stroke: "var(--accent)" }} strokeWidth={2} />
        <circle cx="205" cy="38" r="15" style={{ fill: "color-mix(in srgb, var(--ok) 22%, var(--state-fill))", stroke: "var(--ok)" }} strokeWidth={1.5} />
        <circle cx="205" cy="38" r="11" fill="none" style={{ stroke: "var(--ok)" }} strokeWidth={1.2} />
        {[
          [55, "q0"],
          [130, "q1"],
          [205, "q2"],
        ].map(([x, t]) => (
          <text key={t} x={x} y={38} textAnchor="middle" dominantBaseline="central" style={{ fill: "var(--text)", fontSize: 10, fontWeight: 600 }}>
            {t}
          </text>
        ))}
      </svg>
    </div>
  );
}
