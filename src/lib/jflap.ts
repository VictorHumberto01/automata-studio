/** Logic behind the JFLAP mode: labels, files, step-by-step simulation, layouts and conversions, as JFLAP 7.1 does them. */

import { parseFile, toJff } from "./fileio";
import { circleLayout, layeredLayout } from "./layout";
import { nfaToDfa } from "./convert";
import { EMPTY, EPS, Re, cat, parse, print, star, union } from "./regex";
import { Config, groupByFrom, isAccepting, startSim, successors } from "./simulate";
import type { Doc, Production } from "./store";
import { Automaton, BLANK, MachineType, STACK_START, State, Transition, emptyAutomaton, uid } from "./types";

// ── Labels ───────────────────────────────────────────────────────

let empty = "λ";
try {
  if (typeof window !== "undefined") empty = localStorage.getItem("jflapEmpty") ?? empty;
} catch {}
/** JFLAP's symbol for the empty string: λ, or ε by preference */
export const emptySym = () => empty;
export function setEmptySym(s: string) {
  empty = s;
  try {
    localStorage.setItem("jflapEmpty", s);
  } catch {}
}

export function jLabel(t: Transition, type: MachineType): string {
  if (type === "fa") return t.read || empty;
  if (type === "pda") return `${t.read || empty} , ${t.pop || empty} ; ${t.push || empty}`;
  return `${t.read || BLANK} ; ${t.write || BLANK} , ${t.move ?? "R"}`;
}

/** The number JFLAP shows for a state: q3 is 3 */
export const stateNum = (s: State) => (/^q\d+$/.test(s.name) ? s.name.slice(1) : s.name);

// ── Files ────────────────────────────────────────────────────────

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const jff = (type: string, body: string) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="no"?><!--Created with Automata Studio-->\n<structure>\n\t<type>${type}</type>\n${body}\n</structure>`;

export function docToJff(d: Doc): string {
  if (d.regex !== undefined) return jff("re", `\t<expression>${esc(d.regex)}</expression>`);
  if (d.grammar)
    return jff(
      "grammar",
      d.grammar.map((p) => `\t<production>\n\t\t<left>${esc(p.l)}</left>\n\t\t<right>${esc(p.r)}</right>\n\t</production>`).join("\n")
    );
  return toJff(d.automaton);
}

export type Content = Pick<Doc, "automaton" | "regex" | "grammar">;

export function parseJflap(content: string, name: string): Content {
  if (content.trim().startsWith("<")) {
    const xml = new DOMParser().parseFromString(content.trim(), "application/xml");
    const type = xml.querySelector("structure > type")?.textContent?.trim();
    if (type === "re") return { automaton: emptyAutomaton("fa"), regex: xml.querySelector("expression")?.textContent ?? "" };
    if (type === "grammar")
      return {
        automaton: emptyAutomaton("fa"),
        grammar: [...xml.querySelectorAll("production")].map((p) => ({
          l: p.querySelector("left")?.textContent ?? "",
          r: p.querySelector("right")?.textContent ?? "",
        })),
      };
  }
  return { automaton: parseFile(content, name) };
}

// ── Step-by-step simulation ──────────────────────────────────────

export interface SimConfig {
  id: string;
  c: Config;
  state: "normal" | "accept" | "reject" | "frozen";
}

const finalsOf = (a: Automaton) => new Set(a.states.filter((s) => s.final).map((s) => s.id));

function wrap(a: Automaton, input: string, cs: Config[]): SimConfig[] {
  const finals = finalsOf(a);
  return cs.map((c) => ({ id: uid("c"), c, state: isAccepting(a, c, input, finals) ? "accept" : "normal" }));
}

/** c and everything reachable from it without reading input */
function closure(a: Automaton, c: Config, input: string): Config[] {
  const by = groupByFrom(a);
  const seen = new Set([c.key]);
  const out = [c];
  for (let i = 0; i < out.length && out.length < 500; i++)
    for (const n of successors(a, out[i], input, by))
      if (n.via!.read === "" && !seen.has(n.key)) {
        seen.add(n.key);
        out.push(n);
      }
  return out;
}

export function firstConfigs(a: Automaton, input: string, withClosure: boolean): SimConfig[] {
  const c = startSim(a, input).active[0];
  return c ? wrap(a, input, withClosure ? closure(a, c, input) : [c]) : [];
}

/** Successors of one configuration; with closure, one step reads a symbol and then follows every λ-transition. */
export function nextConfigs(a: Automaton, c: Config, input: string, withClosure: boolean): Config[] {
  const next = successors(a, c, input, groupByFrom(a));
  return withClosure ? next.filter((n) => n.via!.read !== "").flatMap((n) => closure(a, n, input)) : next;
}

/** JFLAP's "Step": finished configurations go away, the others advance; those that cannot turn red. */
export function stepConfigs(a: Automaton, list: SimConfig[], input: string, withClosure: boolean): SimConfig[] {
  const out: SimConfig[] = [];
  for (const s of list) {
    if (s.state === "frozen") out.push(s);
    if (s.state !== "normal") continue;
    const next = nextConfigs(a, s.c, input, withClosure);
    if (next.length) out.push(...wrap(a, input, next));
    else out.push({ ...s, state: "reject" });
  }
  return out.slice(0, 400);
}

// ── Equivalence ──────────────────────────────────────────────────

export function equivalent(x: Automaton, y: Automaton): boolean {
  const [a, b] = [nfaToDfa(x), nfaToDfa(y)];
  const dfa = (m: Automaton) => {
    const d = new Map(m.transitions.map((t) => [`${t.from}|${t.read}`, t.to]));
    return { start: m.states.find((s) => s.initial)!.id, finals: finalsOf(m), go: (s: string, c: string) => d.get(`${s}|${c}`) ?? "" };
  };
  const [da, db] = [dfa(a), dfa(b)];
  const alphabet = [...new Set([...a.transitions, ...b.transitions].map((t) => t.read))];
  const queue: [string, string][] = [[da.start, db.start]];
  const seen = new Set([queue[0].join()]);
  for (const [p, q] of queue) {
    if (da.finals.has(p) !== db.finals.has(q)) return false;
    for (const c of alphabet) {
      const n: [string, string] = [da.go(p, c), db.go(q, c)];
      if (!seen.has(n.join())) {
        seen.add(n.join());
        queue.push(n);
      }
    }
  }
  return true;
}

// ── View menu: moving and laying out vertices ────────────────────

type XY = { x: number; y: number };
const move = (a: Automaton, f: (s: State, i: number) => XY): Automaton => ({
  ...a,
  states: a.states.map((s, i) => {
    const p = f(s, i);
    return { ...s, x: Math.round(p.x), y: Math.round(p.y) };
  }),
});

function box(a: Automaton) {
  const xs = a.states.map((s) => s.x);
  const ys = a.states.map((s) => s.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return { x0, y0, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

export type Reflection = "h" | "v" | "d1" | "d2";
export function reflect(a: Automaton, line: Reflection): Automaton {
  const { cx, cy } = box(a);
  return move(a, ({ x, y }) => {
    const [dx, dy] = [x - cx, y - cy];
    const [u, v] = line === "h" ? [dx, -dy] : line === "v" ? [-dx, dy] : line === "d1" ? [dy, dx] : [-dy, -dx];
    return { x: cx + u, y: cy + v };
  });
}

export function rotate(a: Automaton, degrees: number): Automaton {
  const { cx, cy } = box(a);
  const t = (degrees * Math.PI) / 180;
  return move(a, ({ x, y }) => ({
    x: cx + (x - cx) * Math.cos(t) - (y - cy) * Math.sin(t),
    y: cy + (x - cx) * Math.sin(t) + (y - cy) * Math.cos(t),
  }));
}

export function fill(a: Automaton, w: number, h: number): Automaton {
  const b = box(a);
  const pad = 70;
  return move(a, ({ x, y }) => ({
    x: b.w ? pad + ((x - b.x0) / b.w) * Math.max(0, w - 2 * pad) : w / 2,
    y: b.h ? pad + ((y - b.y0) / b.h) * Math.max(0, h - 2 * pad) : h / 2,
  }));
}

/** Spring layout, in place of JFLAP's GEM */
function springs(a: Automaton): Automaton {
  const n = a.states.length;
  const p = circleLayout(a).states.map((s) => ({ x: s.x, y: s.y }));
  const idx = new Map(a.states.map((s, i) => [s.id, i]));
  const L = 130;
  for (let it = 0; it < 300; it++) {
    const heat = 20 * (1 - it / 300);
    const f = p.map(() => ({ x: 0, y: 0 }));
    const push = (i: number, j: number, k: number) => {
      const [dx, dy] = [p[i].x - p[j].x, p[i].y - p[j].y];
      const d = Math.hypot(dx, dy) || 1;
      const m = k < 0 ? (-d * d) / L : (L * L) / d;
      f[i].x += (dx / d) * m;
      f[i].y += (dy / d) * m;
    };
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j) push(i, j, 1);
    for (const t of a.transitions) {
      const [i, j] = [idx.get(t.from)!, idx.get(t.to)!];
      if (i === j) continue;
      push(i, j, -1);
      push(j, i, -1);
    }
    f.forEach((v, i) => {
      const d = Math.hypot(v.x, v.y) || 1;
      p[i].x += (v.x / d) * Math.min(d, heat);
      p[i].y += (v.y / d) * Math.min(d, heat);
    });
  }
  return move(a, (_, i) => p[i]);
}

const ringLayout = (a: Automaton, group: (s: State) => number): Automaton => {
  const rings = new Map<number, string[]>();
  for (const s of a.states) rings.set(group(s), [...(rings.get(group(s)) ?? []), s.id]);
  let r = 0;
  const pos = new Map<string, XY>();
  for (const k of [...rings.keys()].sort((x, y) => x - y)) {
    const ids = rings.get(k)!;
    r = Math.max(r + (r || ids.length > 1 ? 100 : 0), (ids.length * 80) / (2 * Math.PI));
    ids.forEach((id, i) => {
      const t = (2 * Math.PI * i) / ids.length;
      pos.set(id, { x: r * Math.cos(t), y: r * Math.sin(t) });
    });
  }
  return move(a, (s) => pos.get(s.id)!);
};

/** Levels from top to bottom */
function tree(a: Automaton, level: (s: State) => number): Automaton {
  const rows = new Map<number, string[]>();
  for (const s of a.states) rows.set(level(s), [...(rows.get(level(s)) ?? []), s.id]);
  const pos = new Map<string, XY>();
  [...rows.keys()]
    .sort((x, y) => x - y)
    .forEach((k, y) => {
      const ids = rows.get(k)!;
      ids.forEach((id, i) => pos.set(id, { x: (i - (ids.length - 1) / 2) * 120, y: y * 110 }));
    });
  return move(a, (s) => pos.get(s.id)!);
}

export const LAYOUTS = ["Circle", "GEM", "Random", "Spiral", "Degree", "Hierarchy", "Two Circle"] as const;
export type Layout = (typeof LAYOUTS)[number];

export function layout(a: Automaton, kind: Layout): Automaton {
  if (!a.states.length) return a;
  const degree = (s: State) => new Set(a.transitions.flatMap((t) => (t.from === s.id ? [t.to] : t.to === s.id ? [t.from] : []))).size;
  let b: Automaton;
  if (kind === "Circle") b = circleLayout(a);
  else if (kind === "GEM") b = springs(a);
  else if (kind === "Random") b = move(a, () => ({ x: Math.random() * 600, y: Math.random() * 350 }));
  else if (kind === "Spiral")
    b = move(a, (_, i) => {
      const t = Math.sqrt(i) * 2.4;
      return { x: 45 * t * Math.cos(t), y: 45 * t * Math.sin(t) };
    });
  else if (kind === "Degree") b = tree(a, (s) => -degree(s));
  else if (kind === "Hierarchy") {
    const cols = new Map(layeredLayout(a).states.map((s) => [s.id, s.x]));
    b = tree(a, (s) => cols.get(s.id)!);
  } else b = ringLayout(a, (s) => (degree(s) > 2 ? 0 : 1));
  // Start near the top left, clear of loops and the initial triangle
  const { x0, y0 } = box(b);
  return move(b, (s) => ({ x: s.x - x0 + 70, y: s.y - y0 + 90 }));
}

export function combine(a: Automaton, b: Automaton): Automaton {
  const ids = new Map(b.states.map((s) => [s.id, uid("s")]));
  const dx = a.states.length && b.states.length ? box(a).x0 + box(a).w + 120 - box(b).x0 : 0;
  const taken = new Set(a.states.map((s) => s.name));
  const hasInitial = a.states.some((s) => s.initial);
  let n = a.states.length;
  const states = b.states.map((s) => {
    let name = s.name;
    while (taken.has(name)) name = `q${n++}`;
    taken.add(name);
    return { ...s, id: ids.get(s.id)!, name, x: s.x + dx, initial: s.initial && !hasInitial };
  });
  return {
    ...a,
    states: [...a.states, ...states],
    transitions: [...a.transitions, ...b.transitions.map((t) => ({ ...t, id: uid("t"), from: ids.get(t.from)!, to: ids.get(t.to)! }))],
    notes: [...a.notes, ...b.notes.map((x) => ({ ...x, id: uid("n"), x: x.x + dx }))],
  };
}

// ── FA → RE, on a generalized transition graph ───────────────────

export const read = (t: string): Re => (t === "" ? EPS : t === "∅" ? EMPTY : parse(t));
/** A regular expression as a transition label; λ is the empty string */
export const show = (r: Re): string => (r.k === "eps" ? "" : print(r).replaceAll("ε", "λ"));

const between = (a: Automaton, i: string, j: string) => a.transitions.filter((t) => t.from === i && t.to === j);
const edge = (from: string, to: string, text: string): Transition => ({ id: uid("t"), from, to, read: text });

export function addFinal(a: Automaton, at: XY): Automaton {
  const id = uid("s");
  let n = a.states.length;
  while (a.states.some((s) => s.name === `q${n}`)) n++;
  return {
    ...a,
    states: [...a.states.map((s) => ({ ...s, final: false })), { id, name: `q${n}`, ...at, initial: false, final: true }],
  };
}

/** Merges the parallel transitions between two states */
export function collapse(a: Automaton, i: string, j: string): Automaton {
  const ts = between(a, i, j);
  if (ts.length < 2) return a;
  return {
    ...a,
    transitions: [...a.transitions.filter((t) => !ts.includes(t)), edge(i, j, show(union(...ts.map((t) => read(t.read)))))],
  };
}

export function parallelPairs(a: Automaton): [string, string][] {
  const seen = new Map<string, number>();
  for (const t of a.transitions) seen.set(`${t.from} ${t.to}`, (seen.get(`${t.from} ${t.to}`) ?? 0) + 1);
  return [...seen].filter(([, n]) => n > 1).map(([k]) => k.split(" ") as [string, string]);
}

export function missingPairs(a: Automaton): [string, string][] {
  return a.states.flatMap((x) => a.states.filter((y) => !between(a, x.id, y.id).length).map((y) => [x.id, y.id] as [string, string]));
}

export const addEmpty = (a: Automaton, pairs: [string, string][]): Automaton => ({
  ...a,
  transitions: [...a.transitions, ...pairs.map(([i, j]) => edge(i, j, "∅"))],
});

const exprOf = (a: Automaton, i: string, j: string): Re => union(...between(a, i, j).map((t) => read(t.read)));

export function removeState(a: Automaton, k: string): Automaton {
  const rest = a.states.filter((s) => s.id !== k);
  return {
    ...a,
    states: rest,
    transitions: rest.flatMap((x) =>
      rest.map((y) => {
        const via = cat(exprOf(a, x.id, k), star(exprOf(a, k, k)), exprOf(a, k, y.id));
        return edge(x.id, y.id, show(union(exprOf(a, x.id, y.id), via)));
      })
    ),
  };
}

export function finalRegex(a: Automaton): string {
  const i = a.states.find((s) => s.initial)!.id;
  const f = a.states.find((s) => s.final)!.id;
  const ii = star(exprOf(a, i, i));
  const back = cat(exprOf(a, f, i), ii, exprOf(a, i, f));
  const r = cat(ii, exprOf(a, i, f), star(union(exprOf(a, f, f), back)));
  return show(r) || "λ";
}

// ── RE → NFA ─────────────────────────────────────────────────────

export function regexStart(text: string): Automaton {
  const r = read(text.trim());
  const [i, f] = [uid("s"), uid("s")];
  return {
    ...emptyAutomaton("fa"),
    states: [
      { id: i, name: "q0", x: 80, y: 160, initial: true, final: false },
      { id: f, name: "q1", x: 420, y: 160, initial: false, final: true },
    ],
    transitions: r.k === "empty" ? [] : [edge(i, f, show(r))],
  };
}

const isComplex = (t: Transition) => [...t.read].length > 1 && !["sym", "eps"].includes(read(t.read).k);
export const complexTransitions = (a: Automaton) => a.transitions.filter(isComplex);

/** Splits one expression transition into its parts, joined by λ-transitions */
export function splitRegex(a: Automaton, id: string): Automaton {
  const t = a.transitions.find((x) => x.id === id);
  if (!t || !isComplex(t)) return a;
  const r = read(t.read);
  const parts = r.k === "union" || r.k === "cat" ? r.a : r.k === "star" ? [r.r] : [];
  if (!parts.length) return a;
  const states = [...a.states];
  const add: Transition[] = [];
  const state = () => {
    const id = uid("s");
    states.push({ id, name: `q${states.length}`, x: 0, y: 0, initial: false, final: false });
    return id;
  };
  let prev = t.from;
  for (const p of parts) {
    const [s, e] = [state(), state()];
    add.push(edge(r.k === "union" ? t.from : prev, s, ""), edge(s, e, show(p)));
    if (r.k !== "cat") add.push(edge(e, t.to, ""));
    prev = e;
  }
  if (r.k === "cat") add.push(edge(prev, t.to, ""));
  if (r.k === "star") add.push(edge(t.from, t.to, ""), edge(t.to, t.from, ""));
  return layeredLayout({ ...a, states, transitions: [...a.transitions.filter((x) => x.id !== id), ...add] });
}

// ── Minimization tree ────────────────────────────────────────────

export interface Group {
  id: string;
  states: string[];
  terminal?: string;
  children: Group[];
}

export function leaves(g: Group): Group[] {
  return g.children.length ? g.children.flatMap(leaves) : [g];
}

export function minimizeRoot(a: Automaton): Group {
  const part = (final: boolean): Group => ({
    id: uid("g"),
    states: a.states.filter((s) => s.final === final).map((s) => s.id),
    children: [],
  });
  return { id: uid("g"), states: a.states.map((s) => s.id), children: [part(false), part(true)].filter((g) => g.states.length) };
}

/** The partitions of a group by where `c` leads, or the group alone if it does not split */
function partition(a: Automaton, root: Group, g: Group, c: string): Group[] {
  const leaf = new Map(leaves(root).flatMap((l) => l.states.map((s) => [s, l.id] as const)));
  const by = new Map<string, string[]>();
  for (const s of g.states) {
    const to = a.transitions.find((t) => t.from === s && t.read === c)?.to;
    const k = (to && leaf.get(to)) ?? "";
    by.set(k, [...(by.get(k) ?? []), s]);
  }
  return [...by.values()].map((states) => ({ id: uid("g"), states, children: [] }));
}

export const alphabetOf = (a: Automaton) => [...new Set(a.transitions.map((t) => t.read))].filter(Boolean).sort();

export function splittingTerminal(a: Automaton, root: Group, g: Group): string | undefined {
  return g.children.length ? undefined : alphabetOf(a).find((c) => partition(a, root, g, c).length > 1);
}

/** Splits the group on a terminal; null when the terminal does not distinguish its states */
export function splitGroup(a: Automaton, root: Group, id: string, c: string): Group | null {
  const target = findGroup(root, id)!;
  const children = partition(a, root, target, c);
  if (children.length < 2) return null;
  const go = (g: Group): Group => (g.id === id ? { ...g, terminal: c, children } : { ...g, children: g.children.map(go) });
  return go(root);
}

export function findGroup(g: Group, id: string): Group | undefined {
  if (g.id === id) return g;
  for (const c of g.children) {
    const f = findGroup(c, id);
    if (f) return f;
  }
}

export function completeGroup(a: Automaton, root: Group, id: string): Group {
  for (;;) {
    const next = leaves(findGroup(root, id)!).find((l) => splittingTerminal(a, root, l));
    if (!next) return root;
    root = splitGroup(a, root, next.id, splittingTerminal(a, root, next)!)!;
  }
}

export function minimized(a: Automaton, root: Group): Automaton {
  const ls = leaves(root).sort((x, y) => Number(hasInitial(y)) - Number(hasInitial(x)));
  function hasInitial(g: Group) {
    return g.states.some((s) => a.states.find((x) => x.id === s)!.initial);
  }
  const of = new Map(ls.flatMap((l) => l.states.map((s) => [s, l] as const)));
  const states = ls.map((l, i): State => {
    const m = l.states.map((s) => a.states.find((x) => x.id === s)!);
    return {
      id: l.id,
      name: `q${i}`,
      label: m.map(stateNum).join(","),
      x: m.reduce((n, s) => n + s.x, 0) / m.length,
      y: m.reduce((n, s) => n + s.y, 0) / m.length,
      initial: hasInitial(l),
      final: m.some((s) => s.final),
    };
  });
  const transitions = ls.flatMap((l) =>
    a.transitions.filter((t) => t.from === l.states[0]).map((t) => edge(l.id, of.get(t.to)!.id, t.read))
  );
  return layeredLayout({ ...emptyAutomaton("fa"), states, transitions });
}

// ── Grammars ─────────────────────────────────────────────────────

export interface Rule extends Production {
  /** State or transition it came from */
  from: string;
}

const LETTERS = "ABCDEFGHIJKLMNOPQRTUVWXYZ"; // S is the start

/** @throws Error with JFLAP's message when the automaton cannot be converted */
export function faToGrammar(a: Automaton): { vars: Map<string, string>; rules: Rule[] } {
  if (a.states.length > 26) throw new Error("There may be at most 26 states for conversion.");
  if (a.transitions.some((t) => /[A-Z]/.test(t.read))) throw new Error("Capital letters are reserved for grammar variables.");
  let n = 0;
  const vars = new Map(a.states.map((s) => [s.id, s.initial ? "S" : LETTERS[n++]]));
  return {
    vars,
    rules: [
      ...a.transitions.map((t) => ({ from: t.id, l: vars.get(t.from)!, r: t.read + vars.get(t.to)! })),
      ...a.states.filter((s) => s.final).map((s) => ({ from: s.id, l: vars.get(s.id)!, r: "" })),
    ],
  };
}

/** Triples (qAp), as written by JFLAP, for a PDA that pops one symbol and pushes none or two. */
export function pdaToGrammar(a: Automaton): Rule[] {
  const finals = a.states.filter((s) => s.final);
  if (finals.length !== 1) throw new Error("There must be exactly one final state!");
  const init = a.states.find((s) => s.initial);
  if (!init) throw new Error("The automaton needs an initial state.");
  for (const t of a.transitions) {
    if (t.to === finals[0].id && t.pop !== STACK_START) throw new Error("Transitions to final must pop only 'Z'.");
    if (t.pop?.length !== 1 || ![0, 2].includes(t.push?.length ?? 0)) throw new Error("Transitions must pop 1 and push 0 or 2.");
  }
  const name = new Map(a.states.map((s) => [s.id, s.name]));
  const v = (p: string, s: string, q: string) => `(${name.get(p)}${s}${name.get(q)})`;
  const rules: Rule[] = [];
  for (const t of a.transitions) {
    if (!t.push) rules.push({ from: t.id, l: v(t.from, t.pop!, t.to), r: t.read });
    else
      for (const l of a.states)
        for (const k of a.states)
          rules.push({
            from: t.id,
            l: v(t.from, t.pop!, l.id),
            r: `${t.read}${v(t.to, t.push[0], k.id)}${v(k.id, t.push[1], l.id)}`,
          });
  }
  return rules;
}

/** Turns the triples into single letters, keeping only the rules that can take part in a derivation. */
export function nameTriples(a: Automaton, rules: Rule[]): Production[] {
  const tokens = (r: string) => r.match(/\([^)]*\)|[^()]/g) ?? [];
  const isVar = (t: string) => t.startsWith("(");
  const productive = new Set<string>();
  for (let grew = true; grew; ) {
    grew = false;
    for (const r of rules)
      if (!productive.has(r.l) && tokens(r.r).every((t) => !isVar(t) || productive.has(t))) {
        productive.add(r.l);
        grew = true;
      }
  }
  const good = rules.filter((r) => tokens(r.r).every((t) => !isVar(t) || productive.has(t)));
  const start = `(${a.states.find((s) => s.initial)!.name}${STACK_START}${a.states.find((s) => s.final)!.name})`;
  const order = [start];
  for (const v of order)
    for (const r of good) if (r.l === v) for (const t of tokens(r.r)) if (isVar(t) && !order.includes(t)) order.push(t);
  if (order.length > 26) throw new Error("There are more variables than can be uniquely represented.");
  const letter = new Map(order.map((v, i) => [v, i ? LETTERS[i - 1] : "S"]));
  const seen = new Set<string>();
  return good
    .filter((r) => letter.has(r.l))
    .sort((x, y) => order.indexOf(x.l) - order.indexOf(y.l))
    .map((r) => ({ l: letter.get(r.l)!, r: tokens(r.r).map((t) => letter.get(t) ?? t).join("") }))
    .filter((p) => !seen.has(`${p.l}>${p.r}`) && seen.add(`${p.l}>${p.r}`));
}

const VAR = /[A-Z]/;
const isCfg = (ps: Production[]) => ps.every((p) => p.l.length === 1 && VAR.test(p.l));

export function grammarType(ps: Production[]): string {
  if (isCfg(ps)) {
    const lin = " Grammar (Regular Grammar and Context-Free Grammar)";
    if (ps.every((p) => /^[^A-Z]*[A-Z]?$/.test(p.r))) return `This is a right-linear${lin}`;
    if (ps.every((p) => /^[A-Z]?[^A-Z]*$/.test(p.r))) return `This is a left-linear${lin}`;
    if (ps.every((p) => /^([^A-Z]|[A-Z]{2})$/.test(p.r))) return "This is a CNF Grammar (also Context-Free Grammar)";
    if (ps.every((p) => /^[^A-Z][A-Z]*$/.test(p.r))) return "This is a GNF Grammar (also Context-Free Grammar)";
    return "This is a Context-Free Grammar";
  }
  if (ps.every((p) => p.r.length >= p.l.length)) return "This is a Context-Sensitive Grammar (also Unrestricted Grammar)";
  return "This is an Unrestricted Grammar";
}

const st = (name: string, x: number, y: number, extra: Partial<State> = {}): State => ({
  id: uid("s"),
  name,
  x,
  y,
  initial: false,
  final: false,
  ...extra,
});

export function grammarToFa(ps: Production[]): Automaton {
  if (!isCfg(ps) || !ps.every((p) => /^[^A-Z]*[A-Z]?$/.test(p.r))) throw new Error("This grammar is not right-linear!");
  const names = [...new Set([ps[0].l, ...ps.flatMap((p) => [...(p.l + p.r)].filter((c) => VAR.test(c)))])];
  const states = names.map((v, i) => st(`q${i}`, 0, 0, { label: v, initial: i === 0 }));
  const final = st(`q${names.length}`, 0, 0, { final: true });
  const id = new Map(names.map((v, i) => [v, states[i].id]));
  return layout(
    {
      ...emptyAutomaton("fa"),
      states: [...states, final],
      transitions: ps.map((p) => {
        const v = p.r.match(/[A-Z]$/)?.[0];
        return edge(id.get(p.l)!, v ? id.get(v)! : final.id, v ? p.r.slice(0, -1) : p.r);
      }),
    },
    "Circle"
  );
}

export function grammarToPda(ps: Production[], kind: "LL" | "LR"): Automaton {
  if (!isCfg(ps)) throw new Error("The grammar must be context-free!");
  const [q0, q1, q2] = [st("q0", 100, 200, { initial: true }), st("q1", 300, 200), st("q2", 500, 200, { final: true })];
  const t = (from: State, to: State, r: string, pop: string, push: string): Transition => ({ id: uid("t"), from: from.id, to: to.id, read: r, pop, push });
  const terminals = [...new Set(ps.flatMap((p) => [...p.r]).filter((c) => !VAR.test(c)))];
  const start = ps[0].l;
  const transitions =
    kind === "LL"
      ? [
          t(q0, q1, "", STACK_START, start + STACK_START),
          ...ps.map((p) => t(q1, q1, "", p.l, p.r)),
          ...terminals.map((c) => t(q1, q1, c, c, "")),
          t(q1, q2, "", STACK_START, ""),
        ]
      : [
          ...terminals.map((c) => t(q0, q0, c, "", c)),
          ...ps.map((p) => t(q0, q0, "", [...p.r].reverse().join(""), p.l)),
          t(q0, q1, "", start, ""),
          t(q1, q2, "", STACK_START, ""),
        ];
  return { ...emptyAutomaton("pda"), states: [q0, q1, q2], transitions };
}

export interface Derivation {
  rule?: Production;
  form: string;
}

/** Searches for a derivation of `input`: the steps, null if there is none, or "limit" if it gave up. */
export function bruteParse(ps: Production[], input: string): Derivation[] | null | "limit" {
  const cfg = isCfg(ps);
  const shrinks = ps.some((p) => p.r.length < p.l.length);
  const max = input.length * (shrinks ? 2 : 1) + (shrinks ? 4 : 0);
  type Node = Derivation & { up: Node | null };
  const queue: Node[] = [{ form: ps[0]?.l ?? "S", up: null }];
  const seen = new Set([queue[0].form]);
  // Forms too long to follow that could still have shrunk back
  let cut = false;
  for (let i = 0; i < queue.length; i++) {
    const n = queue[i];
    if (n.form === input) {
      const out: Derivation[] = [];
      for (let x: Node | null = n; x; x = x.up) out.unshift({ rule: x.rule, form: x.form });
      return out;
    }
    if (queue.length > 200000) return "limit";
    const first = n.form.search(VAR);
    if (first < 0) continue;
    for (const p of ps) {
      if (!p.l) continue;
      // Leftmost derivations are enough for a context-free grammar
      for (let at = n.form.indexOf(p.l); at >= 0; at = cfg ? -1 : n.form.indexOf(p.l, at + 1)) {
        if (cfg && at !== first) break;
        const form = n.form.slice(0, at) + p.r + n.form.slice(at + p.l.length);
        const fixed = form.search(VAR);
        const terminals = [...form].filter((c) => !VAR.test(c)).length;
        if (form.length > max) {
          cut ||= shrinks;
          continue;
        }
        if (cfg && terminals > input.length) continue;
        if (cfg && !input.startsWith(fixed < 0 ? form : form.slice(0, fixed))) continue;
        if (seen.has(form)) continue;
        seen.add(form);
        queue.push({ rule: p, form, up: n });
      }
    }
  }
  return cut ? "limit" : null;
}
