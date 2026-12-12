/** Building the automata: from readers, from blocks such as aⁿbⁿ, and from words that repeat, such as wwᴿ. */

import { minimizeDfa, nfaToDfa } from "../convert";
import { layeredLayout } from "../layout";
import { Automaton, BLANK, MachineType, STACK_START, State, Transition, emptyAutomaton, uid } from "../types";
import { Count, Reader } from "./condition";
import { LanguageError, Linear } from "./linear";

/** An automaton under construction */
export class Draft {
  states: State[] = [];
  transitions: Transition[] = [];
  constructor(public type: MachineType) {}

  state(extra: Partial<State> = {}): string {
    const id = uid("s");
    this.states.push({ id, name: "", x: 0, y: 0, initial: false, final: false, ...extra });
    return id;
  }

  edge(from: string, to: string, t: Partial<Transition>) {
    const same = (x: Transition) => x.from === from && x.to === to && x.read === t.read && x.pop === t.pop && x.push === t.push && x.write === t.write && x.move === t.move;
    const full = { read: "", ...(this.type === "pda" && { pop: "", push: "" }), ...t };
    t = full;
    if (!this.transitions.some(same)) this.transitions.push({ ...full, id: uid("t"), from, to });
  }

  mark(id: string, p: Partial<State>) {
    Object.assign(this.states.find((s) => s.id === id)!, p);
  }

  /** Copies another automaton in; the result says where each of its states went */
  include(a: Pick<Automaton, "states" | "transitions">): Map<string, string> {
    const ids = new Map(a.states.map((s) => [s.id, this.state({ label: s.label })]));
    for (const t of a.transitions) this.edge(ids.get(t.from)!, ids.get(t.to)!, { read: t.read, ...(this.type === "pda" && { pop: t.pop ?? "", push: t.push ?? "" }) });
    return ids;
  }

  /** Names the states in the order they are reached from the start, leaving out those that aren't */
  done(): Automaton {
    const start = this.states.find((s) => s.initial)!;
    const order = [start.id];
    for (const id of order) for (const t of this.transitions) if (t.from === id && !order.includes(t.to)) order.push(t.to);
    const states = order.map((id, i) => ({ ...this.states.find((s) => s.id === id)!, name: `q${i}` }));
    const a = { ...emptyAutomaton(this.type), states, transitions: this.transitions.filter((t) => order.includes(t.from)) };
    return layeredLayout(a);
  }
}

const MAX_STATES = 400;

/** The deterministic automaton of a reader, complete */
export function readerDfa(r: Reader, alphabet: string[]): Automaton {
  const d = new Draft("fa");
  const ids = new Map<string, string>();
  const queue: unknown[] = [];
  const at = (s: unknown) => {
    const key = JSON.stringify(s);
    if (!ids.has(key)) {
      if (ids.size > MAX_STATES) throw new LanguageError("Essa linguagem precisaria de um autômato grande demais.");
      ids.set(key, d.state({ initial: !ids.size, final: r.ok(s as never) }));
      queue.push(s);
    }
    return ids.get(key)!;
  };
  at(r.start);
  for (const s of queue) for (const c of alphabet) d.edge(at(s), at(r.step(s as never, c)), { read: c });
  return d.done();
}

/** Smallest deterministic automaton for the language of a finite one */
export function smallest(a: Automaton): Automaton {
  const m = minimizeDfa(nfaToDfa(a));
  return layeredLayout({ ...m, states: m.states.map((s, i) => ({ ...s, name: `q${i}`, label: undefined })) });
}

// ── Blocks: a word made of runs, as many of each as a linear set says ──

export const isRegular = (sets: Linear[]) => sets.every((s) => s.periods.every((p) => p.filter(Boolean).length < 2));

/** A stack can match pairs of runs, as long as the pairs don't cross */
export const isContextFree = (sets: Linear[]) =>
  sets.every(({ periods }) => {
    const pairs = periods.map((p) => p.flatMap((n, i) => (n ? [i] : []))).filter((p) => p.length > 1);
    return pairs.every((p) => p.length === 2) && !pairs.some(([i, j]) => pairs.some(([k, l]) => i < k && k < j && j < l));
  });

const STACK = "ABCDEFGHIJKLMNOPQRSTUVWXY";

/** Runs of `blocks`, read in order, for automata with or without a stack */
export function blocksAutomaton(blocks: string[], sets: Linear[]): Automaton {
  const pushdown = !isRegular(sets);
  const d = new Draft(pushdown ? "pda" : "fa");
  // Several ways for the word to be: guess one
  const fork = sets.length > 1 ? d.state({ initial: true }) : null;
  const end = pushdown ? d.state({ final: true }) : null;
  const used = new Set(blocks.join(""));
  for (const { base, periods } of sets) {
    let at = d.state({ initial: !fork });
    if (fork) d.edge(fork, at, {});
    let loops = false;
    const taken = new Set(used);
    const symbols = new Map<number[], string>();
    for (const p of periods.filter((p) => p.filter(Boolean).length === 2)) {
      const first = blocks[p.findIndex(Boolean)][0].toUpperCase();
      const symbol = [first, ...STACK].find((c) => /[A-Y]/.test(c) && !taken.has(c)) ?? "Y";
      taken.add(symbol);
      symbols.set(p, symbol);
    }
    blocks.forEach((text, i) => {
      const here = periods.filter((p) => p[i]);
      // A block with nothing to repeat can share the state of the one before
      if (here.length && loops) {
        const next = d.state();
        d.edge(at, next, { read: text.repeat(base[i]) });
        at = next;
      } else if (base[i]) {
        const next = d.state();
        d.edge(at, next, { read: text.repeat(base[i]) });
        at = next;
      }
      if (here.length || base[i]) loops = false;
      for (const p of here) {
        const read = text.repeat(p[i]);
        const symbol = symbols.get(p);
        if (!symbol) d.edge(at, at, { read });
        else d.edge(at, at, p.findIndex(Boolean) === i ? { read, push: symbol } : { read, pop: symbol });
      }
      loops ||= here.length > 0;
    });
    if (end) d.edge(at, end, { pop: STACK_START, push: STACK_START });
    else d.mark(at, { final: true });
  }
  return pushdown ? d.done() : smallest(d.done());
}

/** The same on a tape, for what a stack can't do: each pass over the word marks off one period */
export function blocksMachine(blocks: string[], sets: Linear[]): Automaton {
  if (blocks.some((b) => b.length > 1)) throw new LanguageError("Para essa linguagem, só sei gerar blocos de um símbolo só, como aⁿbⁿcⁿ.");
  const d = new Draft("tm");
  const letters = [...new Set(blocks)];
  const marks = "XYWVUTSRQPONMLKJ".split("").filter((c) => !letters.includes(c));
  if (blocks.length > marks.length) throw new LanguageError("São blocos demais para uma máquina de Turing razoável.");
  const all = [...letters, ...marks.slice(0, blocks.length)];
  const end = d.state({ final: true });
  const stay = (from: string, to: string) => [...all, BLANK].forEach((c) => d.edge(from, to, { read: c, write: c, move: "S" }));

  const check = () => {
    // From here on, only marks, in the order of the blocks
    const states = blocks.map(() => d.state());
    states.forEach((s, i) => {
      for (let j = i; j < blocks.length; j++) d.edge(s, states[j], { read: marks[j], write: marks[j], move: "R" });
      d.edge(s, end, { read: BLANK, write: BLANK, move: "S" });
    });
    return states;
  };

  /**
   * From `start`, at the left end, marks `counts[i]` symbols of each block and goes back to the left end, to `after`.
   * Unless `alone`, there may still be unmarked symbols before the first block that counts.
   */
  const pass = (start: string, counts: number[], after: string, alone = false) => {
    const last = counts.reduce((n, x, i) => (x ? i : n), -1);
    const first = counts.findIndex(Boolean);
    const back = d.state();
    for (const c of all) d.edge(back, back, { read: c, write: c, move: "L" });
    d.edge(back, after, { read: BLANK, write: BLANK, move: "R" });
    // One state per block that has something to mark, over the blocks that don't
    let at = start;
    for (let i = first; i <= last; i++) {
      if (!counts[i]) continue;
      let before = i - 1;
      while (before >= 0 && !counts[before]) before--;
      for (let j = Math.max(before, 0); j <= i; j++) {
        d.edge(at, at, { read: marks[j], write: marks[j], move: "R" });
        if (j < i && !(alone && before < 0)) d.edge(at, at, { read: blocks[j], write: blocks[j], move: "R" });
      }
      for (let k = 0; k < counts[i]; k++) {
        const done = i === last && k === counts[i] - 1;
        const next = done ? back : d.state();
        d.edge(at, next, { read: blocks[i], write: marks[i], move: done ? "L" : "R" });
        at = next;
      }
    }
    return first;
  };

  const starts = sets.map(({ base, periods }) => {
    const start = d.state();
    let hub = start;
    if (base.some(Boolean)) {
      hub = d.state();
      pass(start, base, hub);
    }
    if (periods.length === 1) {
      // When there is nothing left to mark where the pass begins, check instead
      const first = pass(hub, periods[0], hub, true);
      const checks = check();
      for (let j = first + 1; j < blocks.length; j++) d.edge(hub, checks[j], { read: marks[j], write: marks[j], move: "R" });
      d.edge(hub, end, { read: BLANK, write: BLANK, move: "S" });
    } else {
      for (const p of periods) {
        const [begin, next] = [d.state(), d.state()];
        stay(hub, begin);
        pass(begin, p, hub);
        stay(hub, next);
        hub = next;
      }
      stay(hub, check()[0]);
    }
    return start;
  });
  if (starts.length === 1) d.mark(starts[0], { initial: true });
  else {
    const fork = d.state({ initial: true });
    for (const s of starts) stay(fork, s);
  }
  return d.done();
}

// ── Counting symbols, in any order ───────────────────────────────

/** A stack that holds how far the count is from zero: P for each above, N for each below */
export function countAutomaton({ weights, c, op }: Count, alphabet: string[], dfa: Automaton | null): Automaton {
  const pick = (options: string) => [...options].find((x) => !alphabet.includes(x))!;
  const [P, N] = [pick("PABCD"), pick("NMLKJ")];
  const d = new Draft("pda");
  const steps = (from: string, read: string, n: number, to: string) => {
    const [up, down] = n > 0 ? [P, N] : [N, P];
    for (let i = Math.abs(n), at = from; i > 0; i--) {
      const next = i === 1 ? to : d.state();
      d.edge(at, next, { read, pop: STACK_START, push: up + STACK_START });
      d.edge(at, next, { read, pop: up, push: up + up });
      d.edge(at, next, { read, pop: down, push: "" });
      at = next;
      read = "";
    }
    if (!n) d.edge(from, to, { read });
  };
  // Alongside, what a finite automaton has to say about the word
  const one = dfa ?? { states: [{ id: "q", initial: true, final: true }], transitions: alphabet.map((read) => ({ from: "q", to: "q", read })) };
  const ids = new Map(one.states.map((s) => [s.id, d.state()]));
  for (const t of one.transitions) steps(ids.get(t.from)!, t.read, weights[t.read] ?? 0, ids.get(t.to)!);
  const first = ids.get(one.states.find((s) => s.initial)!.id)!;
  if (c) {
    const start = d.state({ initial: true });
    steps(start, "", c, first);
  } else d.mark(first, { initial: true });
  const end = d.state({ final: true });
  const tops = { "=": [STACK_START], "≠": [P, N], "≥": [STACK_START, P] }[op];
  for (const s of one.states) if (s.final) for (const x of tops) d.edge(ids.get(s.id)!, end, { pop: x, push: x });
  return d.done();
}

/** As many of each of these symbols, whatever the order: crosses out one of each at a time */
export function equalCounts(symbols: string[], alphabet: string[]): Automaton {
  const d = new Draft("tm");
  const X = [..."XYW"].find((c) => !alphabet.includes(c))!;
  const all = [...alphabet, X];
  const others = (skip: string[]) => all.filter((c) => !skip.includes(c));
  const seek = symbols.map(() => d.state());
  const [back, end] = [d.state(), d.state({ final: true })];
  d.mark(seek[0], { initial: true });
  symbols.forEach((s, i) => {
    for (const c of others([s])) d.edge(seek[i], seek[i], { read: c, write: c, move: "R" });
    const last = i === symbols.length - 1;
    const rewind = last ? back : d.state();
    d.edge(seek[i], rewind, { read: s, write: X, move: "L" });
    for (const c of all) d.edge(rewind, rewind, { read: c, write: c, move: "L" });
    d.edge(rewind, seek[last ? 0 : i + 1], { read: BLANK, write: BLANK, move: "R" });
  });
  // None of the first left: there must be none of the rest
  const check = d.state();
  d.edge(seek[0], check, { read: BLANK, write: BLANK, move: "L" });
  for (const c of others(symbols)) d.edge(check, check, { read: c, write: c, move: "L" });
  d.edge(check, end, { read: BLANK, write: BLANK, move: "S" });
  return d.done();
}

// ── Words that come twice ────────────────────────────────────────

/** before · w · middle · wᴿ · after, with w read by `word` */
export function mirrored(before: Automaton | null, word: Automaton, middle: (Automaton | "any")[], after: Automaton | null): Automaton {
  const d = new Draft("pda");
  let ends = [d.state({ initial: true })];
  const then = (a: Automaton, edges: (t: Transition) => Partial<Transition> = () => ({})) => {
    const ids = d.include({ states: a.states, transitions: [] });
    for (const t of a.transitions) d.edge(ids.get(t.from)!, ids.get(t.to)!, { read: t.read, ...edges(t) });
    const start = ids.get(a.states.find((s) => s.initial)!.id)!;
    for (const e of ends) d.edge(e, start, {});
    ends = a.states.filter((s) => s.final).map((s) => ids.get(s.id)!);
  };
  if (before) then(before);
  then(word, (t) => ({ push: t.read }));
  const pop = d.state();
  const letters = [...new Set(word.transitions.map((t) => t.read))];
  for (const m of middle) {
    if (m === "any") for (const e of ends) for (const c of letters) d.edge(e, pop, { read: c });
    else {
      const from = ends;
      then(m);
      for (const e of ends) d.edge(e, pop, {});
      ends = from;
    }
  }
  if (!middle.length || middle.includes("any")) for (const e of ends) d.edge(e, pop, {});
  for (const c of letters) d.edge(pop, pop, { read: c, pop: c });
  ends = [pop];
  if (after) then(after);
  const end = d.state({ final: true });
  for (const e of ends) d.edge(e, end, { pop: STACK_START, push: STACK_START });
  return tidyLambda(d.done());
}

/** Skips the λ-transitions out of the start, when they are all that comes from it */
function tidyLambda(a: Automaton): Automaton {
  const start = a.states.find((s) => s.initial)!;
  const out = a.transitions.filter((t) => t.from === start.id);
  const [only] = out;
  if (out.length !== 1 || only.read || only.pop || only.push || only.to === start.id) return a;
  const d = new Draft("pda");
  d.states = a.states.filter((s) => s !== start).map((s) => ({ ...s, initial: s.id === only.to }));
  d.transitions = a.transitions.filter((t) => t !== only);
  return d.done();
}

/** w · separator · w, on a tape. Without a separator, the machine guesses where the second one starts. */
export function repeated(alphabet: string[], separator: string, empty: boolean): Automaton {
  const d = new Draft("tm");
  const [X, Y] = [..."XYWV"].filter((c) => !alphabet.includes(c) && c !== separator);
  const R = (from: string, to: string, read: string, write = read) => d.edge(from, to, { read, write, move: "R" });
  const [start, back, check, end] = [d.state({ initial: true }), d.state(), d.state(), d.state({ final: true })];
  // Without a separator, the first round (which guesses) isn't like the others
  const round = separator ? start : d.state();
  for (const c of [...alphabet, Y, ...(separator ? [separator] : [])]) d.edge(back, back, { read: c, write: c, move: "L" });
  R(back, round, X);
  for (const s of alphabet) {
    const [go, find] = [d.state(), d.state()];
    R(round, go, s, X);
    for (const c of alphabet) R(go, go, c);
    R(go, find, separator || Y);
    R(find, find, Y);
    d.edge(find, back, { read: s, write: Y, move: "L" });
    if (!separator) {
      const guess = d.state();
      R(start, guess, s, X);
      for (const c of alphabet) R(guess, guess, c);
      d.edge(guess, back, { read: s, write: Y, move: "L" });
    }
  }
  R(round, check, separator || Y);
  R(check, check, Y);
  d.edge(check, end, { read: BLANK, write: BLANK, move: "S" });
  if (separator && !empty) {
    // Nothing on the left: refuse. The first round can't go straight to the check
    const first = d.state({ initial: true });
    d.mark(start, { initial: false });
    for (const t of d.transitions.filter((t) => t.from === start && t.read !== separator)) d.edge(first, t.to, t);
  }
  if (!separator && empty) d.edge(start, end, { read: BLANK, write: BLANK, move: "S" });
  return d.done();
}

/** One automaton for any of these */
export function either(all: Automaton[]): Automaton {
  if (all.length === 1) return all[0];
  const d = new Draft(all[0].type);
  const start = d.state({ initial: true });
  for (const a of all) {
    const ids = d.include(a);
    d.edge(start, ids.get(a.states.find((s) => s.initial)!.id)!, {});
    for (const s of a.states) if (s.final) d.mark(ids.get(s.id)!, { final: true });
  }
  return d.done();
}

// ── The same language, on a more powerful machine ────────────────

/** A finite automaton as a pushdown one that never uses its stack */
export const asPushdown = (a: Automaton): Automaton => ({ ...a, type: "pda", acceptance: "final", transitions: a.transitions.map((t) => ({ ...t, pop: "", push: "" })) });

/** A deterministic finite automaton as a Turing machine that reads its tape left to right */
export function asMachine(a: Automaton): Automaton {
  const d = new Draft("tm");
  const ids = new Map(a.states.map((s) => [s.id, d.state({ initial: s.initial })]));
  const end = d.state({ final: true });
  for (const t of a.transitions) d.edge(ids.get(t.from)!, ids.get(t.to)!, { read: t.read, write: t.read, move: "R" });
  // A machine stops as soon as it reaches a final state: only at the end of the word may it
  for (const s of a.states) if (s.final) d.edge(ids.get(s.id)!, end, { read: BLANK, write: BLANK, move: "S" });
  return d.done();
}

/**
 * Palindromes on a tape: erases the first symbol, checks that the last is the same, erases it, and so on.
 * `odd`/`even`: which lengths are allowed; `center`: a symbol that must be in the middle, and only there.
 */
export function palindromeMachine(alphabet: string[], { odd, even, center = "", nonEmpty = false }: { odd: boolean; even: boolean; center?: string; nonEmpty?: boolean }): Automaton {
  const d = new Draft("tm");
  const [first, round, back, end] = [d.state({ initial: true }), d.state(), d.state(), d.state({ final: true })];
  const tape = [...alphabet, ...(center ? [center] : [])];
  for (const c of tape) d.edge(back, back, { read: c, write: c, move: "L" });
  d.edge(back, round, { read: BLANK, write: BLANK, move: "R" });
  for (const from of [first, round]) {
    // What is left once the ends have been matched
    if (center) {
      const after = d.state();
      d.edge(from, after, { read: center, write: BLANK, move: "R" });
      d.edge(after, end, { read: BLANK, write: BLANK, move: "S" });
    } else if (even && (from === round || !nonEmpty)) d.edge(from, end, { read: BLANK, write: BLANK, move: "S" });
    for (const s of alphabet) {
      const [go, last] = [d.state(), d.state()];
      d.edge(from, go, { read: s, write: BLANK, move: "R" });
      for (const c of tape) d.edge(go, go, { read: c, write: c, move: "R" });
      d.edge(go, last, { read: BLANK, write: BLANK, move: "L" });
      d.edge(last, back, { read: s, write: BLANK, move: "L" });
      // The first symbol was also the last: a word of odd length
      if (odd && !center) d.edge(last, end, { read: BLANK, write: BLANK, move: "S" });
    }
  }
  return d.done();
}
