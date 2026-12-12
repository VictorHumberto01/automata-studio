"use client";

import { useEffect, useRef, useState } from "react";
import { PanelRight, PanelRightClose } from "lucide-react";
import { useStore } from "@/lib/store";
import { cx } from "./ui";

const WIDTH = 360;
const MIN = 280;
const WIDTH_KEY = "panelWidth";
const HIDDEN_KEY = "panelHidden";
const NARROW = "(max-width: 899px)";

/**
 * The panel on the right: its width can be dragged and it can be put away, leaving a button to bring it back.
 * On a narrow screen (a tablet held upright, a small window) it is a drawer over the canvas instead.
 */
export function SidePanel({ title, tabs, children }: { title: string; tabs: React.ReactNode; children: React.ReactNode }) {
  const open = useStore((s) => s.panelOpen);
  const { patchUi } = useStore.getState();
  const narrow = useNarrow();
  const [width, setWidth] = useState(WIDTH);
  const dragging = useRef(false);

  useEffect(() => {
    const saved = Number(localStorage.getItem(WIDTH_KEY));
    if (saved >= MIN) setWidth(saved);
    // A drawer starts closed; a panel as it was left
    patchUi({ panelOpen: !window.matchMedia(NARROW).matches && localStorage.getItem(HIDDEN_KEY) !== "1" });
  }, [patchUi]);

  const show = (v: boolean) => patchUi({ panelOpen: v });

  // However it was put away (here or from the menus), it opens that way next time; a drawer always starts closed
  const read = useRef(false);
  useEffect(() => {
    if (read.current && !narrow) localStorage.setItem(HIDDEN_KEY, open ? "0" : "1");
    read.current = true;
  }, [open, narrow]);

  // No wider than most of the window
  const max = () => Math.max(MIN, Math.min(720, window.innerWidth * 0.6));
  const resize = (e: React.PointerEvent) => {
    if (!dragging.current) return;
    setWidth(Math.round(Math.min(max(), Math.max(MIN, window.innerWidth - e.clientX))));
  };

  return (
    <>
      {!open && (
        <button
          className="touch-target absolute bottom-3 right-3 z-20 flex items-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-[13px] font-semibold text-accent-fg shadow-pop transition-transform hover:brightness-110 active:scale-[0.98]"
          onClick={() => show(true)}
          title="Mostrar o painel"
        >
          <PanelRight size={15} />
          {title}
        </button>
      )}
      <aside
        aria-label="Painel"
        className={cx(
          "relative flex flex-col border-l border-border bg-panel",
          narrow ? "absolute inset-y-0 right-0 z-30 w-full max-w-[380px] shadow-pop" : "shrink-0",
          !open && "hidden"
        )}
        style={narrow ? undefined : { width }}
      >
        {!narrow && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Largura do painel"
            aria-valuenow={width}
            title="Arraste para mudar a largura · duplo clique volta ao normal"
            className="group absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize touch-none"
            onPointerDown={(e) => {
              dragging.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={resize}
            onPointerUp={() => {
              dragging.current = false;
              localStorage.setItem(WIDTH_KEY, String(width));
            }}
            onDoubleClick={() => {
              setWidth(WIDTH);
              localStorage.setItem(WIDTH_KEY, String(WIDTH));
            }}
          >
            <div className="mx-auto h-full w-0.5 bg-transparent transition-colors group-hover:bg-accent/60" />
          </div>
        )}
        <div className="flex gap-1 border-b border-border p-2">
          {tabs}
          <button
            aria-label={narrow ? "Fechar painel" : "Recolher painel"}
            title={narrow ? "Fechar painel" : "Recolher painel"}
            className="touch-target grid w-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-panel-2 hover:text-text"
            onClick={() => show(false)}
          >
            <PanelRightClose size={15} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </aside>
    </>
  );
}

/** Too narrow for the canvas and the panel together */
function useNarrow() {
  // Known from the first render, so that the canvas is fitted to the room it really has
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia(NARROW).matches);
  useEffect(() => {
    const mq = window.matchMedia(NARROW);
    const update = () => setNarrow(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return narrow;
}
