"use client";

/** The few Swing components JFLAP is made of, in the Metal look. */

import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { Menu, MenuItem, accelLabel } from "@/lib/menu";
import { isTauri } from "@/lib/tauri";

const cx = (...c: unknown[]) => c.filter(Boolean).join(" ");

// ── Windows ──────────────────────────────────────────────────────

export function TitleBar({ title, onClose, onMinimize, onMaximize }: { title: string; onClose: () => void; onMinimize?: () => void; onMaximize?: () => void }) {
  const button = (tip: string, act: () => void, d: string) => (
    <button className="no-drag" title={tip} aria-label={tip} onClick={act}>
      <svg width="9" height="9" viewBox="0 0 9 9" fill="none" stroke="#333" strokeWidth="1.6">
        <path d={d} />
      </svg>
    </button>
  );
  return (
    <div className="jf-title drag-region" data-tauri-drag-region onDoubleClick={isTauri ? undefined : onMaximize}>
      <svg width="14" height="14" viewBox="0 0 14 14">
        <circle cx="7" cy="7" r="6" fill="#ffff96" stroke="#000" />
        <circle cx="7" cy="7" r="3.8" fill="none" stroke="#000" />
      </svg>
      <span data-tauri-drag-region>{title}</span>
      <i data-tauri-drag-region />
      {onMinimize && button("Minimize", onMinimize, "M1 7.5h7")}
      {onMaximize && button("Maximize", onMaximize, "M1 1h7v7h-7z M1 2h7")}
      {button("Close", onClose, "M1 1l7 7M8 1l-7 7")}
    </div>
  );
}

// ── Dialogs (JOptionPane) ────────────────────────────────────────

interface Dialog {
  id: number;
  title: string;
  render: (close: (v?: unknown) => void) => React.ReactNode;
  close: (v?: unknown) => void;
}

const useDialogs = create<{ list: Dialog[] }>(() => ({ list: [] }));
let dialogId = 0;

/** Shows a dialog and resolves to what it was closed with (undefined = dismissed). */
export function openDialog<T>(title: string, render: (close: (v?: T) => void) => React.ReactNode): Promise<T | undefined> {
  return new Promise((resolve) => {
    const id = ++dialogId;
    const close = (v?: unknown) => {
      useDialogs.setState((s) => ({ list: s.list.filter((d) => d.id !== id) }));
      resolve(v as T | undefined);
    };
    useDialogs.setState((s) => ({ list: [...s.list, { id, title, close, render: render as Dialog["render"] }] }));
  });
}

export const dialogOpen = () => useDialogs.getState().list.length > 0;

export function Dialogs() {
  const list = useDialogs((s) => s.list);
  return list.map((d) => <DialogFrame key={d.id} d={d} />);
}

function DialogFrame({ d }: { d: Dialog }) {
  const [at, setAt] = useState({ x: 0, y: 0 });
  return (
    <div className="jf-shade" onKeyDown={(e) => e.key === "Escape" && d.close()}>
      <div
        className="jf-frame dlg jf-col"
        role="dialog"
        aria-label={d.title}
        style={{ transform: `translate(${at.x}px, ${at.y}px)` }}
        onPointerDown={(e) => {
          if (!(e.target as Element).closest(".jf-title") || (e.target as Element).closest("button")) return;
          const start = { x: e.clientX - at.x, y: e.clientY - at.y };
          const mv = (ev: PointerEvent) => setAt({ x: ev.clientX - start.x, y: ev.clientY - start.y });
          window.addEventListener("pointermove", mv);
          window.addEventListener("pointerup", () => window.removeEventListener("pointermove", mv), { once: true });
        }}
      >
        <TitleBar title={d.title} onClose={() => d.close()} />
        {d.render(d.close)}
      </div>
    </div>
  );
}

type Kind = "info" | "question" | "error" | "warning";

function PaneIcon({ kind }: { kind: Kind }) {
  return (
    <svg width="32" height="32" viewBox="0 0 32 32" style={{ flex: "none" }}>
      {kind === "error" ? (
        <path d="M10 1h12l9 9v12l-9 9H10l-9-9V10z" fill="#c00" stroke="#600" />
      ) : kind === "warning" ? (
        <path d="M16 2l14 27H2z" fill="#fc3" stroke="#960" />
      ) : kind === "question" ? (
        <rect x="1.5" y="1.5" width="29" height="29" fill="#9c9" stroke="#363" />
      ) : (
        <circle cx="16" cy="16" r="14.5" fill="#99c" stroke="#336" />
      )}
      <text x="16" y={kind === "warning" ? 26 : 24} textAnchor="middle" fontSize="22" fontWeight="bold" fill={kind === "warning" ? "#333" : "#fff"}>
        {kind === "question" ? "?" : kind === "info" ? "i" : "!"}
      </text>
    </svg>
  );
}

export function Pane({ kind, children, buttons }: { kind?: Kind; children: React.ReactNode; buttons: React.ReactNode }) {
  return (
    <div className="jf-col jf-grow" style={{ padding: 10, gap: 10, flex: "1 1 auto" }}>
      <div className="jf-row" style={{ gap: 12, alignItems: "flex-start", overflow: "auto" }}>
        {kind && <PaneIcon kind={kind} />}
        <div style={{ whiteSpace: "pre-line", flex: 1, minWidth: 0 }}>{children}</div>
      </div>
      <div className="jf-row" style={{ justifyContent: "center", gap: 5 }}>
        {buttons}
      </div>
    </div>
  );
}

export function jAlert(message: string, title = "Message", kind: Kind = "info") {
  return openDialog<void>(title, (close) => (
    <Pane
      kind={kind}
      buttons={
        <button className="jf-btn" autoFocus onClick={() => close()}>
          OK
        </button>
      }
    >
      {message}
    </Pane>
  ));
}

/** Resolves to the label of the pressed button */
export function jOption(message: React.ReactNode, title: string, buttons: string[], kind: Kind | undefined = "question") {
  return openDialog<string>(title, (close) => (
    <Pane
      kind={kind}
      buttons={buttons.map((b, i) => (
        <button key={b} className="jf-btn" autoFocus={!i} onClick={() => close(b)}>
          {b}
        </button>
      ))}
    >
      {message}
    </Pane>
  ));
}

export function jPrompt(message: string, title = "Input", initial = "") {
  return openDialog<string>(title, (close) => <Prompt message={message} initial={initial} close={close} />);
}

function Prompt({ message, initial, close }: { message: string; initial: string; close: (v?: string) => void }) {
  const [v, setV] = useState(initial);
  return (
    <form
      className="jf-col"
      onSubmit={(e) => {
        e.preventDefault();
        close(v);
      }}
    >
      <Pane
        kind="question"
        buttons={
          <>
            <button className="jf-btn">OK</button>
            <button className="jf-btn" type="button" onClick={() => close()}>
              Cancel
            </button>
          </>
        }
      >
        {message}
        <input className="jf-in" style={{ width: "100%", marginTop: 4 }} autoFocus value={v} spellCheck={false} onFocus={(e) => e.target.select()} onChange={(e) => setV(e.target.value)} />
      </Pane>
    </form>
  );
}

/** Resolves to the chosen index */
export function jSelect(message: string, title: string, options: string[]) {
  let pick = 0;
  return openDialog<number>(title, (close) => (
    <Pane
      kind="question"
      buttons={
        <>
          <button className="jf-btn" autoFocus onClick={() => close(pick)}>
            OK
          </button>
          <button className="jf-btn" onClick={() => close()}>
            Cancel
          </button>
        </>
      }
    >
      {message}
      <select className="jf-in" style={{ display: "block", width: "100%", marginTop: 4 }} onChange={(e) => (pick = Number(e.target.value))}>
        {options.map((o, i) => (
          <option key={i} value={i}>
            {o}
          </option>
        ))}
      </select>
    </Pane>
  ));
}

// ── Menus ────────────────────────────────────────────────────────

function Items({ items, close }: { items: MenuItem[]; close: () => void }) {
  return items.map((it, i) =>
    it === "-" ? (
      <hr key={i} />
    ) : (
      <div
        key={it.label}
        role="menuitem"
        aria-disabled={it.off}
        className={cx("it", it.off && "off")}
        onClick={(e) => {
          e.stopPropagation();
          if (it.off || it.sub) return;
          close();
          it.act?.();
        }}
      >
        {it.checked !== undefined && <span className="mark">{it.checked ? "✓" : ""}</span>}
        {it.label}
        {it.accel && <em>{accelLabel(it.accel)}</em>}
        {it.sub && <em>▶</em>}
        {it.sub && (
          <div className="jf-menu">
            <Items items={it.sub} close={close} />
          </div>
        )}
      </div>
    )
  );
}

export function MenuBar({ menus, right }: { menus: Menu[]; right?: React.ReactNode }) {
  const [open, setOpen] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(null);
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    window.addEventListener("pointerdown", h);
    window.addEventListener("keydown", k);
    return () => {
      window.removeEventListener("pointerdown", h);
      window.removeEventListener("keydown", k);
    };
  }, [open]);
  return (
    <div className="jf-menubar" ref={ref} role="menubar">
      {menus.map((m) => (
        <div key={m.label}>
          <button className={cx("top", open === m.label && "on")} onClick={() => setOpen(open === m.label ? null : m.label)} onPointerEnter={() => open && setOpen(m.label)}>
            {m.label}
          </button>
          {open === m.label && (
            <div className="jf-menu" style={{ top: "100%", left: 0 }}>
              <Items items={m.items} close={() => setOpen(null)} />
            </div>
          )}
        </div>
      ))}
      <div style={{ flex: 1 }} />
      {right}
    </div>
  );
}

export interface PopupAt {
  x: number;
  y: number;
  items: MenuItem[];
}

export function Popup({ at, close }: { at: PopupAt; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: at.x, top: at.y });
  useEffect(() => {
    const r = ref.current!.getBoundingClientRect();
    setPos({ left: Math.max(0, Math.min(at.x, innerWidth - r.width - 4)), top: Math.max(0, Math.min(at.y, innerHeight - r.height - 4)) });
    const h = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && close();
    window.addEventListener("pointerdown", h);
    return () => window.removeEventListener("pointerdown", h);
  }, [at, close]);
  return (
    <div className="jf-menu" ref={ref} style={{ position: "fixed", ...pos }}>
      <Items items={at.items} close={close} />
    </div>
  );
}

// ── Others ───────────────────────────────────────────────────────

export function Btn({ on, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean }) {
  return <button type="button" {...rest} className={cx("jf-btn", on && "on", rest.className)} />;
}

export function Slider({ label, value, set, max = 800 }: { label: string; value: number; set: (v: number) => void; max?: number }) {
  return (
    <div className="jf-slider">
      <label>{label}</label>
      <input aria-label={label} type="range" min={1} max={max} value={value} style={{ ["--v" as string]: `${(value / max) * 100}%` }} onChange={(e) => set(Number(e.target.value))} />
    </div>
  );
}

/** Two panes with a divider that can be dragged. `at` is the first pane's share. */
export function Split({ dir, at, children: [a, b] }: { dir: "row" | "col"; at: number; children: [React.ReactNode, React.ReactNode] }) {
  const [share, setShare] = useState(at);
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref} className={cx(dir === "row" ? "jf-row" : "jf-col", "jf-grow")}>
      <div className="jf-col" style={{ flex: `${share} 1 0` }}>
        {a}
      </div>
      <div
        className={cx("jf-split", dir === "row" ? "v" : "h")}
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (!e.buttons) return;
          const r = ref.current!.getBoundingClientRect();
          const v = dir === "row" ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height;
          setShare(Math.min(0.9, Math.max(0.1, v)));
        }}
      />
      <div className="jf-col" style={{ flex: `${1 - share} 1 0` }}>
        {b}
      </div>
    </div>
  );
}
