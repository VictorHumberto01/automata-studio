import { Automaton, State, Transition, transitionLabel } from "./types";

/** "modern" is the app's own look; "jflap" copies the classic JFLAP drawing. */
export type CanvasStyle = "modern" | "jflap";

export const R = 24;
export const JFLAP_R = 20;
export const stateRadius = (style: CanvasStyle) => (style === "jflap" ? JFLAP_R : R);
export const LINE_H = 17;

export interface Pt {
  x: number;
  y: number;
}

export interface LabelPos extends Pt {
  anchor: "start" | "middle" | "end";
  /** Degrees, around the label's own position */
  rotate?: number;
}

export interface EdgeGeom {
  key: string;
  from: string;
  to: string;
  transitions: Transition[];
  path: string;
  labels: LabelPos[];
}

const unit = (dx: number, dy: number): Pt => {
  const l = Math.hypot(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
};

const CHAR_W = 7.9;

/**
 * Places a vertical stack of labels next to `apex`, pushed along `out` far enough
 * that the label block's bounding box clears the edge line.
 */
function placeLabels(apex: Pt, out: Pt, texts: string[]): LabelPos[] {
  const w = Math.max(...texts.map((t) => [...t].length)) * CHAR_W;
  const h = texts.length * LINE_H;
  const dist = (w / 2) * Math.abs(out.x) + (h / 2) * Math.abs(out.y) + 5;
  const cx = apex.x + out.x * dist;
  const cy = apex.y + out.y * dist;
  return texts.map((_, i) => ({ x: cx, y: cy - h / 2 + LINE_H / 2 + i * LINE_H, anchor: "middle" as const }));
}

/**
 * JFLAP's arrows: nearly straight, or bowed when there is one each way (or `curve` says so); loops are a narrow
 * pointed arc over the state, running right to left. Labels are rotated along the arrow.
 */
function jflapEdge(s1: State, s2: State, count: number, hasReverse: boolean, curve?: number): { path: string; labels: LabelPos[] } {
  const on = (s: State, ang: number): Pt => ({ x: s.x + JFLAP_R * Math.cos(ang), y: s.y + JFLAP_R * Math.sin(ang) });
  const loop = s1.id === s2.id;
  const ang = Math.atan2(s2.y - s1.y, s2.x - s1.x);
  const spread = Math.PI / 25;
  const p1 = loop ? on(s1, -Math.PI / 3) : on(s1, ang - spread);
  const p2 = loop ? on(s1, (-2 * Math.PI) / 3) : on(s2, ang + Math.PI + spread);
  // Side the arrow bows towards, and its labels sit on
  const n: Pt = loop ? { x: 0, y: -1 } : { x: Math.sin(ang), y: -Math.cos(ang) };
  const bend = 30 * (loop ? 2 : (curve ?? (hasReverse ? 0.5 : 0)));
  const side = bend < 0 ? -1 : 1;
  const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  const path = bend
    ? `M ${p1.x} ${p1.y} Q ${mid.x + n.x * bend} ${mid.y + n.y * bend} ${p2.x} ${p2.y}`
    : `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`;
  let rotate = loop ? 0 : (ang * 180) / Math.PI;
  if (Math.abs(rotate) > 90) rotate += 180; // keep the text upright
  const labels = Array.from({ length: count }, (_, i) => {
    const d = bend / 2 + side * (9 + i * 15);
    return { x: mid.x + n.x * d, y: mid.y + n.y * d, anchor: "middle" as const, rotate };
  });
  return { path, labels };
}

export function computeEdges(a: Automaton, style: CanvasStyle = "modern"): EdgeGeom[] {
  const byId = new Map<string, State>(a.states.map((s) => [s.id, s]));
  const groups = new Map<string, Transition[]>();
  for (const t of a.transitions) {
    const k = `${t.from}->${t.to}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(t);
  }
  const label = (t: Transition) => transitionLabel(t, a.type);
  const out: EdgeGeom[] = [];
  for (const [key, ts] of groups) {
    const s1 = byId.get(ts[0].from);
    const s2 = byId.get(ts[0].to);
    if (!s1 || !s2) continue;
    if (style === "jflap") {
      const hasReverse = s1.id !== s2.id && groups.has(`${s2.id}->${s1.id}`);
      out.push({ key, from: s1.id, to: s2.id, transitions: ts, ...jflapEdge(s1, s2, ts.length, hasReverse, ts[0].curve) });
      continue;
    }
    if (s1.id === s2.id) {
      const c = s1;
      const a1 = (-115 * Math.PI) / 180;
      const a2 = (-65 * Math.PI) / 180;
      const ps = { x: c.x + R * Math.cos(a1), y: c.y + R * Math.sin(a1) };
      const pe = { x: c.x + R * Math.cos(a2), y: c.y + R * Math.sin(a2) };
      const top = c.y - R - 52;
      const path = `M ${ps.x} ${ps.y} C ${c.x - 36} ${top}, ${c.x + 36} ${top}, ${pe.x} ${pe.y}`;
      const apexY = 0.125 * ps.y + 0.75 * top + 0.125 * pe.y;
      out.push({ key, from: s1.id, to: s2.id, transitions: ts, path, labels: placeLabels({ x: c.x, y: apexY }, { x: 0, y: -1 }, ts.map(label).reverse()).reverse() });
      continue;
    }
    const hasReverse = groups.has(`${s2.id}->${s1.id}`);
    const dx = s2.x - s1.x;
    const dy = s2.y - s1.y;
    const n = unit(-dy, dx);
    const curv = hasReverse ? 26 : 0;
    const mid = { x: (s1.x + s2.x) / 2, y: (s1.y + s2.y) / 2 };
    const ctrl = { x: mid.x + n.x * curv * 2, y: mid.y + n.y * curv * 2 };
    const u1 = unit(ctrl.x - s1.x, ctrl.y - s1.y);
    const u2 = unit(ctrl.x - s2.x, ctrl.y - s2.y);
    const p1 = { x: s1.x + u1.x * R, y: s1.y + u1.y * R };
    const p2 = { x: s2.x + u2.x * (R + 1), y: s2.y + u2.y * (R + 1) };
    const path = curv
      ? `M ${p1.x} ${p1.y} Q ${ctrl.x} ${ctrl.y} ${p2.x} ${p2.y}`
      : `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`;
    const apex = { x: mid.x + n.x * curv, y: mid.y + n.y * curv };
    // Labels go on the outer side of a curve, or above a straight edge
    let outward = n;
    if (!curv && (n.y > 0 || (n.y === 0 && n.x < 0))) outward = { x: -n.x, y: -n.y };
    out.push({ key, from: s1.id, to: s2.id, transitions: ts, path, labels: placeLabels(apex, outward, ts.map(label)) });
  }
  return out;
}

/** World-space position of the label for a given transition. */
export function labelOf(edges: EdgeGeom[], tid: string): LabelPos | null {
  for (const e of edges) {
    const i = e.transitions.findIndex((t) => t.id === tid);
    if (i >= 0) return e.labels[i];
  }
  return null;
}

export function stateAt(a: Automaton, p: Pt, r = R): State | undefined {
  for (let i = a.states.length - 1; i >= 0; i--) {
    const s = a.states[i];
    if (Math.hypot(s.x - p.x, s.y - p.y) <= r + 2) return s;
  }
}
