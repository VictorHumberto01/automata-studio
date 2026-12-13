"use client";

import { useEffect, useRef, useState } from "react";
import { Download, FolderOpen, Plus, Save, X, Home as HomeIcon } from "lucide-react";
import { orderedTabIds, useStore } from "@/lib/store";
import { electron, exportJff, exportSvg, openFile, saveFile } from "@/lib/platform";
import { Menu, accel, accelLabel, nativeMenus } from "@/lib/menu";
import { TYPE_SHORT } from "@/lib/types";
import { Hamburger } from "./AppMenus";
import { Logo } from "./Home";
import { askConfirm } from "./Modal";
import { ThemeMenu } from "./ThemeMenu";
import { WindowControls } from "./WindowControls";
import { cx } from "./ui";

export function TopBar({ menus }: { menus: Menu[] }) {
  const docs = useStore((s) => s.docs);
  const reductions = useStore((s) => s.reductions);
  const tabOrder = useStore((s) => s.tabOrder);
  const activeId = useStore((s) => s.activeId);
  const { setActive, closeDoc, closeReduction } = useStore.getState();
  const [mac, setMac] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);

  const docMap = new Map(docs.map((d) => [d.id, d]));
  const redMap = new Map(reductions.map((r) => [r.id, r]));
  const tabs = orderedTabIds(docs, reductions, tabOrder)
    .map((id) => {
      const d = docMap.get(id);
      if (d) return { kind: "doc" as const, doc: d };
      const r = redMap.get(id);
      if (r) return { kind: "reduction" as const, red: r };
      return null;
    })
    .filter((t): t is NonNullable<typeof t> => t !== null);

  const activeIsAutomaton = docs.some((d) => d.id === activeId);

  useEffect(() => setMac(electron()?.platform === "darwin"), []);
  useEffect(() => {
    if (!activeIsAutomaton) setExportOpen(false);
  }, [activeIsAutomaton]);
  useEffect(() => {
    if (!exportOpen) return;
    const h = (e: PointerEvent) => {
      if (!exportRef.current?.contains(e.target as Node)) setExportOpen(false);
    };
    window.addEventListener("pointerdown", h);
    return () => window.removeEventListener("pointerdown", h);
  }, [exportOpen]);

  const close = async (id: string) => {
    const d = docMap.get(id);
    if (d) {
      if (d.dirty && !(await askConfirm(`Fechar “${d.title}” sem salvar?`, "Fechar"))) return;
      closeDoc(id);
      return;
    }
    if (redMap.has(id)) {
      closeReduction(id);
    }
  };

  return (
    <header data-tauri-drag-region className={cx("drag-region flex h-11 shrink-0 items-center gap-2 border-b border-border bg-panel pr-2", mac ? "pl-20" : "pl-3")}>
      {!nativeMenus() && <Hamburger menus={menus} />}
      <button className="no-drag flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-panel-2" onClick={() => setActive(null)} title="Início">
        <Logo size={22} />
        {!tabs.length && <span className="text-[13px] font-semibold text-text">Automata Studio</span>}
      </button>

      <nav data-tauri-drag-region className="no-drag flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
        {tabs.length > 0 && (
          <button
            className={cx(
              "grid h-7 w-7 shrink-0 place-items-center rounded-lg",
              activeId === null ? "bg-panel-2 text-text" : "text-muted hover:bg-panel-2 hover:text-text"
            )}
            onClick={() => setActive(null)}
            title="Início"
            aria-label="Início"
          >
            <HomeIcon size={14} />
          </button>
        )}
        {tabs.map((tab) => {
          const id = tab.kind === "doc" ? tab.doc.id : tab.red.id;
          const title = tab.kind === "doc" ? tab.doc.title : tab.red.title;
          const badge = tab.kind === "doc" ? TYPE_SHORT[tab.doc.automaton.type] : tab.red.mode === "mpcp" ? "MPCP" : "PCP";
          const dirty = tab.kind === "doc" && tab.doc.dirty;
          return (
            <div
              key={id}
              onClick={() => setActive(id)}
              onAuxClick={(e) => e.button === 1 && close(id)}
              className={cx(
                "group flex h-7 max-w-56 shrink-0 cursor-default items-center gap-2 rounded-lg pl-2 pr-1 text-[12px] transition-colors",
                id === activeId ? "bg-panel-2 text-text shadow-sm ring-1 ring-border" : "text-muted hover:bg-panel-2/60 hover:text-text"
              )}
            >
              <span
                className={cx(
                  "rounded px-1 font-mono text-[9px] font-bold",
                  id === activeId ? "bg-accent-soft text-accent" : "bg-panel-2 text-faint"
                )}
              >
                {badge}
              </span>
              <span className="truncate font-medium">{title}</span>
              <button
                aria-label={`Fechar ${title}`}
                className="grid h-5 w-5 shrink-0 place-items-center rounded text-faint hover:bg-border hover:text-text"
                onClick={(e) => {
                  e.stopPropagation();
                  close(id);
                }}
              >
                {dirty ? (
                  <>
                    <span className="h-1.5 w-1.5 rounded-full bg-accent group-hover:hidden" />
                    <X size={12} className="hidden group-hover:block" />
                  </>
                ) : (
                  <X size={12} className="opacity-0 group-hover:opacity-100" />
                )}
              </button>
            </div>
          );
        })}
        {tabs.length > 0 && (
          <button
            className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted hover:bg-panel-2 hover:text-text"
            onClick={() => setActive(null)}
            title="Novo"
            aria-label="Novo"
          >
            <Plus size={14} />
          </button>
        )}
      </nav>

      <div className="no-drag flex items-center gap-0.5">
        <TopIcon label={`Abrir (${accelLabel(accel("O"))})`} onClick={openFile}>
          <FolderOpen size={15} />
        </TopIcon>
        <TopIcon label={`Salvar (${accelLabel(accel("S"))})`} onClick={() => saveFile()} disabled={!activeIsAutomaton}>
          <Save size={15} />
        </TopIcon>
        <div className="relative" ref={exportRef}>
          <TopIcon label="Exportar" onClick={() => setExportOpen((v) => !v)} disabled={!activeIsAutomaton}>
            <Download size={15} />
          </TopIcon>
          {exportOpen && activeIsAutomaton && (
            <div className="animate-pop absolute right-0 top-9 z-40 w-56 rounded-xl border border-border bg-elev p-1 shadow-pop">
              {[
                ["Arquivo JFLAP (.jff)", exportJff],
                ["Imagem vetorial (.svg)", exportSvg],
                ["Salvar como… (.automata)", () => saveFile(true)],
              ].map(([label, fn]) => (
                <button
                  key={label as string}
                  className="w-full rounded-lg px-2.5 py-1.5 text-left text-[13px] text-text hover:bg-panel-2"
                  onClick={() => {
                    setExportOpen(false);
                    (fn as () => void)();
                  }}
                >
                  {label as string}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="mx-1 h-5 w-px bg-border" />
        <ThemeMenu />
        <WindowControls />
      </div>
    </header>
  );
}

function TopIcon({
  label,
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      title={label}
      aria-label={label}
      className="grid h-8 w-8 place-items-center rounded-lg text-muted transition-colors hover:bg-panel-2 hover:text-text disabled:pointer-events-none disabled:opacity-35"
      {...rest}
    >
      {children}
    </button>
  );
}
