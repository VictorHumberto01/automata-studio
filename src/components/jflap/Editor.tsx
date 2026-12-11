"use client";

/** JFLAP's drawing surfaces: the editor (scrolls, with tools) and the still view that fits its pane. */

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { JFLAP_R as R, Pt, computeEdges, labelOf, stateAt } from "@/lib/geometry";
import { jLabel } from "@/lib/jflap";
import { Automaton, BLANK, MachineType, Move, Note, State, Transition, normBlank, normEps } from "@/lib/types";
import { JflapArrowMarker, JflapEdge, JflapNote, JflapState } from "../JflapCanvas";
import { Btn, Slider } from "./swing";

export interface Hit {
  state?: State;
  transition?: Transition;
  note?: Note;
}

/** Change an automaton, with or without recording it for undo */
export interface Ops {
  apply: (fn: (a: Automaton) => Automaton) => void;
  mutate: (fn: (a: Automaton) => Automaton) => void;
  snapshot: () => void;
}

/** Ops over a private automaton, for the panes that work on a copy */
export function useLocalAutomaton(init: () => Automaton): { a: Automaton; ops: Ops } {
  const [a, set] = useState(init);
  return { a, ops: useMemo(() => ({ apply: set, mutate: set, snapshot: () => {} }), []) };
}

function bounds(a: Automaton) {
  const xs = [...a.states, ...a.notes].map((s) => s.x);
  const ys = [...a.states, ...a.notes].map((s) => s.y);
  if (!xs.length) return { x0: 0, y0: 0, x1: 200, y1: 150 };
  return { x0: Math.min(...xs) - 2 * R - 8, y0: Math.min(...ys) - 90, x1: Math.max(...xs) + R + 40, y1: Math.max(...ys) + R + 30 };
}

const isIn = <T,>(x: T | undefined): x is T => x !== undefined;

function Drawing({
  a,
  selected,
  marked,
  hidden,
  cursor,
  text = (t) => jLabel(t, a.type),
}: {
  a: Automaton;
  selected?: Set<string>;
  /** Highlighted transitions */
  marked?: Set<string>;
  hidden?: string;
  cursor?: string;
  text?: (t: Transition) => string;
}) {
  const marker = "jfa" + useId().replace(/\W/g, "");
  const edges = useMemo(() => computeEdges(a, "jflap"), [a]);
  return (
    <>
      <defs>
        <JflapArrowMarker id={marker} />
      </defs>
      {edges.map((e) => (
        <JflapEdge key={e.key} edge={e} text={text} isActive={(t) => !!marked?.has(t.id)} hiddenId={hidden} cursor={cursor} marker={marker} />
      ))}
      {a.states.map((s) => (
        <JflapState key={s.id} state={s} selected={selected?.has(s.id)} cursor={cursor} />
      ))}
      {a.notes.map((n) => (
        <g key={n.id} data-note={n.id}>
          <JflapNote note={n} />
        </g>
      ))}
    </>
  );
}

/** A still automaton scaled to fill its pane */
export function FitView(p: { a: Automaton; selected?: Set<string>; marked?: Set<string>; text?: (t: Transition) => string; onPick?: (h: Hit) => void }) {
  const b = bounds(p.a);
  return (
    <div className="jf-grow" style={{ background: "#fff", border: "1px solid #7a8a99", position: "relative", overflow: "hidden" }}>
      <svg
        data-canvas
        className="absolute inset-0 h-full w-full"
        viewBox={`${b.x0} ${b.y0} ${b.x1 - b.x0} ${b.y1 - b.y0}`}
        onClick={(e) => {
          const el = e.target as Element;
          const s = el.closest("[data-state]")?.getAttribute("data-state");
          const t = el.closest("[data-edge]")?.getAttribute("data-edge");
          p.onPick?.({ state: p.a.states.find((x) => x.id === s), transition: p.a.transitions.find((x) => x.id === t) });
        }}
      >
        <g data-world>
          <Drawing {...p} cursor={p.onPick ? "pointer" : "default"} />
        </g>
      </svg>
    </div>
  );
}

export type ToolMode = "arrow" | "create" | "link" | "click";
export interface Tool {
  id: string;
  mode: ToolMode;
  icon: React.ReactNode;
  tip: string;
  key?: string;
  cursor?: string;
}

type Drag =
  | { kind: "states"; start: Pt; orig: Map<string, Pt>; moved: boolean; recorded: boolean }
  | { kind: "note"; id: string; start: Pt; orig: Pt; moved: boolean }
  | { kind: "curve"; t: Transition; moved: boolean }
  | { kind: "box"; from: Pt; to: Pt }
  | { kind: "link"; from: string; at: Pt };

export interface Draft {
  t: Transition;
  isNew: boolean;
}

export function EditorPane({
  a,
  ops,
  tools,
  buttons,
  marked,
  text,
  shortcuts = true,
  onCreate,
  onLink,
  onClick,
  onEdit,
  onMenu,
  draft,
  onDraft,
  autoZoom = false,
  hideLabels = false,
  children,
}: {
  a: Automaton;
  ops: Ops;
  tools: Tool[];
  buttons?: React.ReactNode;
  marked?: Set<string>;
  text?: (t: Transition) => string;
  /** Whether the tools answer to their keys (only while the pane is showing) */
  shortcuts?: boolean;
  /** "create" tools: adds something at the point; returns the id of the state to drag along */
  onCreate?: (tool: string, at: Pt) => string | void;
  onLink?: (tool: string, from: string, to: State | undefined, at: Pt) => void;
  onClick?: (tool: string, hit: Hit, at: Pt) => void;
  /** Arrow tool clicked a transition or a note */
  onEdit?: (hit: Hit) => void;
  onMenu?: (hit: Hit, at: Pt, screen: Pt, selected: Set<string>) => void;
  /** Transition being edited in place */
  draft?: Draft | null;
  onDraft?: (d: Draft, patch: Partial<Transition> | null) => void;
  autoZoom?: boolean;
  hideLabels?: boolean;
  children?: React.ReactNode;
}) {
  const [tool, setTool] = useState(tools[0].id);
  const [size, setSize] = useState(220);
  const [vp, setVp] = useState({ w: 600, h: 400 });
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;
  const boxRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const current = tools.find((t) => t.id === tool) ?? tools[0];

  useEffect(() => {
    const el = boxRef.current!;
    const ro = new ResizeObserver(() => el.clientWidth && setVp({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!shortcuts) return;
    const h = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as Element).closest?.("input, textarea, select, .jf-shade")) return;
      const t = tools.find((x) => x.key === e.key.toLowerCase());
      if (t) setTool(t.id);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [tools, shortcuts]);

  // The drawing area grows to hold everything, upwards and to the left too; it stays put during a drag
  const frozen = useRef({ ox: 0, oy: 0, w: 0, h: 0, k: 1 });
  if (!drag) {
    const b = bounds(a);
    const k = autoZoom ? Math.min(3, Math.max(0.2, Math.min(vp.w / (b.x1 - b.x0), vp.h / (b.y1 - b.y0)))) : size / 220;
    const ox = Math.min(0, b.x0);
    const oy = Math.min(0, b.y0);
    frozen.current = { ox, oy, k, w: Math.max(vp.w / k, b.x1 - ox), h: Math.max(vp.h / k, b.y1 - oy) };
  }
  const { ox, oy, w, h, k } = frozen.current;

  const toWorld = (e: { clientX: number; clientY: number }): Pt => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: ox + (e.clientX - r.left) / k, y: oy + (e.clientY - r.top) / k };
  };
  const hitAt = (el: Element): Hit => {
    const id = (attr: string) => el.closest(`[data-${attr}]`)?.getAttribute(`data-${attr}`);
    const [s, t, n] = [id("state"), id("edge"), id("note")];
    return {
      state: a.states.find((x) => x.id === s),
      transition: a.transitions.find((x) => x.id === t),
      note: a.notes.find((x) => x.id === n),
    };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || e.ctrlKey) return;
    // Let a transition being edited commit first
    if (draft) return void (document.activeElement as HTMLElement | null)?.blur();
    const at = toWorld(e);
    const hit = hitAt(e.target as Element);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (current.mode === "click") return onClick?.(tool, hit, at);
    if (current.mode === "link") {
      if (hit.state) setDrag({ kind: "link", from: hit.state.id, at });
      return;
    }
    if (current.mode === "create") {
      const id = onCreate?.(tool, at);
      if (id) setDrag({ kind: "states", start: at, orig: new Map([[id, at]]), moved: false, recorded: true });
      return;
    }
    if (hit.state) {
      const next = sel.has(hit.state.id) ? sel : new Set([hit.state.id]);
      setSel(next);
      const orig = new Map(a.states.filter((s) => next.has(s.id)).map((s) => [s.id, { x: s.x, y: s.y }]));
      return setDrag({ kind: "states", start: at, orig, moved: false, recorded: false });
    }
    setSel(new Set());
    if (hit.note) setDrag({ kind: "note", id: hit.note.id, start: at, orig: hit.note, moved: false });
    else if (hit.transition) setDrag({ kind: "curve", t: hit.transition, moved: false });
    else setDrag({ kind: "box", from: at, to: at });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const at = toWorld(e);
    if (d.kind === "link") return setDrag({ ...d, at });
    if (d.kind === "box") return setDrag({ ...d, to: at });
    if (!d.moved) {
      if (d.kind !== "curve" && Math.hypot(at.x - d.start.x, at.y - d.start.y) < 3) return;
      if (d.kind === "curve") {
        if (d.t.from === d.t.to || Math.hypot(e.movementX, e.movementY) < 2) return;
      }
      if (d.kind !== "states" || !d.recorded) ops.snapshot();
      setDrag({ ...d, moved: true });
    }
    if (d.kind === "states")
      ops.mutate((x) => ({
        ...x,
        states: x.states.map((s) => {
          const o = d.orig.get(s.id);
          return o ? { ...s, x: Math.round(o.x + at.x - d.start.x), y: Math.round(o.y + at.y - d.start.y) } : s;
        }),
      }));
    else if (d.kind === "note")
      ops.mutate((x) => ({
        ...x,
        notes: x.notes.map((n) => (n.id === d.id ? { ...n, x: Math.round(d.orig.x + at.x - d.start.x), y: Math.round(d.orig.y + at.y - d.start.y) } : n)),
      }));
    else {
      const [f, t] = [d.t.from, d.t.to].map((id) => a.states.find((s) => s.id === id)!);
      const ang = Math.atan2(t.y - f.y, t.x - f.x);
      const off = (at.x - (f.x + t.x) / 2) * Math.sin(ang) - (at.y - (f.y + t.y) / 2) * Math.cos(ang);
      const curve = Math.round((off / 15) * 10) / 10;
      ops.mutate((x) => ({ ...x, transitions: x.transitions.map((y) => (y.from === d.t.from && y.to === d.t.to ? { ...y, curve } : y)) }));
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = dragRef.current;
    setDrag(null);
    if (!d) return;
    const at = toWorld(e);
    if (d.kind === "link") onLink?.(tool, d.from, stateAt(a, at, R), at);
    else if (d.kind === "box") {
      const [x0, x1] = [Math.min(d.from.x, d.to.x), Math.max(d.from.x, d.to.x)];
      const [y0, y1] = [Math.min(d.from.y, d.to.y), Math.max(d.from.y, d.to.y)];
      setSel(new Set(a.states.filter((s) => s.x >= x0 && s.x <= x1 && s.y >= y0 && s.y <= y1).map((s) => s.id)));
    } else if (!d.moved && d.kind === "curve") onEdit?.({ transition: d.t });
    else if (!d.moved && d.kind === "note") onEdit?.({ note: a.notes.find((n) => n.id === d.id) });
  };

  const shown = useMemo(() => (hideLabels ? { ...a, states: a.states.map((s) => ({ ...s, label: undefined })) } : a), [a, hideLabels]);
  const linkFrom = drag?.kind === "link" ? a.states.find((s) => s.id === drag.from) : undefined;
  const draftPos = (): Pt => {
    const withDraft = draft!.isNew ? { ...a, transitions: [...a.transitions, draft!.t] } : a;
    return labelOf(computeEdges(withDraft, "jflap"), draft!.t.id) ?? { x: 0, y: 0 };
  };

  return (
    <div className="jf-col jf-grow">
      <div className="jf-bar" style={{ minHeight: 36 }}>
        {tools.map((t) => (
          <Btn key={t.id} className="tool" title={t.tip} aria-label={t.tip} on={t.id === tool} onClick={() => setTool(t.id)}>
            {t.icon}
          </Btn>
        ))}
        {buttons}
      </div>
      <div ref={boxRef} className="jf-scroll jf-grow" style={{ position: "relative" }}>
        <svg
          ref={svgRef}
          data-canvas
          width={w * k}
          height={h * k}
          viewBox={`${ox} ${oy} ${w} ${h}`}
          style={{ display: "block", touchAction: "none", cursor: current.cursor ?? "default" }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onContextMenu={(e) => {
            e.preventDefault();
            onMenu?.(hitAt(e.target as Element), toWorld(e), { x: e.clientX, y: e.clientY }, sel);
          }}
        >
          <g data-world>
            <Drawing a={shown} selected={sel} marked={marked} text={text} hidden={draft?.isNew ? undefined : draft?.t.id} cursor={current.cursor ?? "default"} />
            {linkFrom && drag?.kind === "link" && (
              <line data-ui x1={linkFrom.x} y1={linkFrom.y} x2={drag.at.x} y2={drag.at.y} stroke="rgb(128 128 128 / .5)" strokeWidth={2.4} pointerEvents="none" />
            )}
            {drag?.kind === "box" && (
              <rect
                data-ui
                x={Math.min(drag.from.x, drag.to.x)}
                y={Math.min(drag.from.y, drag.to.y)}
                width={Math.abs(drag.to.x - drag.from.x)}
                height={Math.abs(drag.to.y - drag.from.y)}
                fill="none"
                stroke="#000"
              />
            )}
          </g>
        </svg>
        {draft && onDraft && (
          <TransitionCells
            key={draft.t.id}
            type={a.type}
            t={draft.t}
            at={{ x: (draftPos().x - ox) * k, y: (draftPos().y - oy) * k }}
            done={(patch) => onDraft(draft, patch)}
          />
        )}
        {children}
      </div>
      <Slider label="Automaton Size" value={size} set={setSize} />
    </div>
  );
}

/** The little table JFLAP edits transitions in */
function TransitionCells({ type, t, at, done }: { type: MachineType; t: Transition; at: Pt; done: (patch: Partial<Transition> | null) => void }) {
  const blank = (s?: string) => (s === BLANK ? "" : (s ?? ""));
  const [v, setV] = useState(type === "tm" ? [blank(t.read), blank(t.write)] : [t.read, t.pop, t.push].filter(isIn));
  const [move, setMove] = useState<Move>(t.move ?? "R");
  const ref = useRef<HTMLDivElement>(null);
  const over = useRef(false);
  const finish = (ok: boolean) => {
    if (over.current) return;
    over.current = true;
    if (!ok) done(null);
    else if (type === "tm") done({ read: [...normBlank(v[0])][0], write: [...normBlank(v[1])][0], move });
    else done(type === "fa" ? { read: normEps(v[0]) } : { read: normEps(v[0]), pop: normEps(v[1]), push: normEps(v[2]) });
  };
  const count = { fa: 1, pda: 3, tm: 2 }[type];
  const tips = type === "tm" ? ["Read", "Write"] : ["Read", "Pop", "Push"];
  return (
    <div
      ref={ref}
      className="jf-cell"
      style={{ left: Math.max(at.x, 40 * count), top: Math.max(at.y, 12) }}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish(true);
        else if (e.key === "Escape") finish(false);
      }}
      onBlur={(e) => !ref.current?.contains(e.relatedTarget as Node) && finish(true)}
    >
      {Array.from({ length: count }, (_, i) => (
        <input
          key={i}
          autoFocus={!i}
          aria-label={tips[i]}
          title={tips[i]}
          spellCheck={false}
          value={v[i] ?? ""}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setV(Array.from({ length: count }, (_, j) => (j === i ? e.target.value : (v[j] ?? ""))))}
        />
      ))}
      {type === "tm" && (
        <select aria-label="Direction" value={move} onChange={(e) => setMove(e.target.value as Move)}>
          {["R", "S", "L"].map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      )}
    </div>
  );
}
