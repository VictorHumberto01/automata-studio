/**
 * Exponents, as in aⁿb²ⁿ⁺¹: linear expressions over natural numbers, the constraints on them (i > j, n par…)
 * and what they boil down to: a union of linear sets, each a base vector plus any sum of some period vectors.
 */

export class LanguageError extends Error {}

/** c + Σ coef[v]·v */
export interface Expr {
  c: number;
  coef: Record<string, number>;
}

export type Constraint = { kind: "=" | "≥" | "≠"; e: Expr } /* e ⋈ 0 */ | { kind: "mod"; e: Expr; k: number; r: number };

export const add = (a: Expr, b: Expr, times = 1): Expr => {
  const coef = { ...a.coef };
  for (const v in b.coef) coef[v] = (coef[v] ?? 0) + times * b.coef[v];
  return { c: a.c + times * b.c, coef };
};

/** "2n+1", "n+m", "3": null if it isn't one */
export function parseExpr(src: string): Expr | null {
  const s = src.replace(/[\s·*]/g, "");
  if (!s || !/^[+-]?(\d*[a-z]|\d+)([+-](\d*[a-z]|\d+))*$/.test(s)) return null;
  let e: Expr = { c: 0, coef: {} };
  for (const [, sign, n, v] of s.matchAll(/([+-]?)(\d*)([a-z]?)/g)) {
    if (!n && !v) continue;
    const k = (sign === "-" ? -1 : 1) * (n ? Number(n) : 1);
    e = add(e, v ? { c: 0, coef: { [v]: k } } : { c: k, coef: {} });
  }
  return e;
}

export const valueOf = (e: Expr, at: Record<string, number>) => Object.entries(e.coef).reduce((n, [v, k]) => n + k * (at[v] ?? 0), e.c);

export function holds(c: Constraint, at: Record<string, number>): boolean {
  const n = valueOf(c.e, at);
  if (c.kind === "mod") return n >= 0 && n % c.k === c.r;
  return c.kind === "=" ? n === 0 : c.kind === "≥" ? n >= 0 : n !== 0;
}

/** left ⋈ right, as a constraint on their difference */
export function compare(left: Expr, op: string, right: Expr): Constraint {
  const [big, small] = /[<≤]/.test(op) ? [right, left] : [left, right];
  const e = add(big, small, -1);
  if (op === "=") return { kind: "=", e };
  if (op === "≠") return { kind: "≠", e };
  return { kind: "≥", e: /[<>]/.test(op) ? { ...e, c: e.c - 1 } : e };
}

// ── Linear sets ──────────────────────────────────────────────────

export interface Linear {
  base: number[];
  periods: number[][];
}

const tooHard = () => new LanguageError("As condições sobre os expoentes são complicadas demais para gerar o autômato.");

/**
 * Natural solutions of Σ a[i]·x[i] + c = 0 (Contejean and Devie): the smallest ones, and the vectors that can be
 * added to them any number of times.
 */
export function solve(a: number[], c: number): { starts: number[][]; steps: number[][] } {
  // The constant is one more unknown, used at most once
  const all = c ? [...a, c] : a;
  const n = all.length;
  const found: number[][] = [];
  const covers = (v: number[], w: number[]) => w.every((x, i) => v[i] >= x);
  let front = all.map((_, i) => all.map((__, j) => Number(i === j)));
  for (let round = 0; front.length; round++) {
    const next = new Map<string, number[]>();
    for (const v of front) {
      const sum = v.reduce((s, x, i) => s + x * all[i], 0);
      if (!sum) {
        found.push(v);
        continue;
      }
      for (let j = 0; j < n; j++) {
        if (all[j] * sum >= 0 || (c && j === n - 1 && v[j])) continue;
        const w = v.map((x, i) => x + Number(i === j));
        next.set(w.join(), w);
      }
    }
    front = [...next.values()].filter((v) => !found.some((f) => covers(v, f)));
    if (round > 200 || front.length > 3000) throw tooHard();
  }
  if (!c) return { starts: [a.map(() => 0)], steps: found };
  return {
    starts: found.filter((v) => v[n - 1] === 1).map((v) => v.slice(0, -1)),
    steps: found.filter((v) => !v[n - 1]).map((v) => v.slice(0, -1)),
  };
}

/** Whether v is a sum of the vectors */
export function reachable(v: number[], vectors: number[][]): boolean {
  if (v.every((x) => !x)) return true;
  if (v.some((x) => x < 0)) return false;
  return vectors.some((p, i) => p.some(Boolean) && reachable(v.map((x, k) => x - p[k]), vectors.slice(i)));
}

function tidy(sets: Linear[]): Linear[] {
  const simple = sets.map(({ base, periods }) => {
    let ps = [...new Map(periods.filter((p) => p.some(Boolean)).map((p) => [p.join(), p])).values()];
    // A period that others add up to says nothing new
    for (const p of [...ps].sort((x, y) => y.reduce((s, n) => s + n, 0) - x.reduce((s, n) => s + n, 0))) {
      const rest = ps.filter((q) => q !== p);
      if (reachable(p, rest)) ps = rest;
    }
    return { base, periods: ps };
  });
  const inside = (x: Linear, y: Linear) =>
    reachable(x.base.map((n, i) => n - y.base[i]), y.periods) && x.periods.every((p) => reachable(p, y.periods));
  return simple.filter((x, i) => !simple.some((y, j) => i !== j && inside(x, y) && (j < i || !inside(y, x))));
}

/** The vectors of values the expressions can take, all together, when the constraints hold */
export function linearSets(exprs: Expr[], alternatives: Constraint[][]): Linear[] {
  const vars = [...new Set([...exprs, ...alternatives.flat().map((c) => c.e)].flatMap((e) => Object.keys(e.coef)))];
  const out: Linear[] = [];
  for (const constraints of alternatives) {
    // Each set gives the variables' values, in terms of fresh unknowns that are free to be anything
    let sets: Linear[] = [{ base: vars.map(() => 0), periods: vars.map((_, i) => vars.map((__, j) => Number(i === j))) }];
    const dot = (e: Expr, v: number[]) => vars.reduce((n, x, i) => n + (e.coef[x] ?? 0) * v[i], 0);
    const restrict = (e: Expr, slack: number[], offset = 0) => {
      sets = sets.flatMap((s) => {
        const { starts, steps } = solve([...s.periods.map((p) => dot(e, p)), ...slack], e.c + dot(e, s.base) + offset);
        const sum = (t: number[], from: number[]) => from.map((x, i) => x + s.periods.reduce((n, p, k) => n + t[k] * p[i], 0));
        return starts.map((t) => ({ base: sum(t, s.base), periods: steps.map((u) => sum(u, vars.map(() => 0))) }));
      });
      sets = tidy(sets);
      if (sets.length > 60) throw tooHard();
    };
    // Exponents can't be negative
    const natural = exprs.filter((e) => e.c < 0 || Object.values(e.coef).some((k) => k < 0)).map((e): Constraint => ({ kind: "≥", e }));
    for (const c of [...natural, ...constraints]) {
      if (c.kind === "=") restrict(c.e, []);
      else if (c.kind === "≥") restrict(c.e, [-1]);
      else if (c.kind === "mod") restrict(c.e, [-c.k], -c.r);
      else {
        const before = sets;
        restrict(c.e, [-1], -1);
        const above = sets;
        sets = before;
        restrict(c.e, [1], 1);
        sets = tidy([...above, ...sets]);
      }
    }
    const zero = exprs.map(() => 0);
    out.push(
      ...sets.map((s) => ({
        base: exprs.map((e) => e.c + dot(e, s.base)),
        periods: s.periods.map((p) => zero.map((_, i) => dot(exprs[i], p))),
      }))
    );
  }
  return tidy(out);
}
