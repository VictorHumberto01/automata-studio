import { runToEnd } from "@/lib/simulate";
import { Automaton, State, Transition, emptyAutomaton } from "@/lib/types";

/** A repeatable source of random numbers, so a failure can be reproduced from its seed */
export function random(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  return { next, int: (n: number) => Math.floor(next() * n), pick: <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)] };
}

/** Every string over the alphabet, up to the given length */
export function strings(alphabet: string, max: number): string[] {
  const out = [""];
  for (let from = 0, len = 0; len < max; len++) {
    const to = out.length;
    for (let i = from; i < to; i++) for (const c of alphabet) out.push(out[i] + c);
    from = to;
  }
  return out;
}

export const accepts = (a: Automaton, input: string) => runToEnd(a, input).status === "accepted";

/** The strings among `inputs` that the automaton accepts */
export const language = (a: Automaton, inputs: string[]) => inputs.filter((s) => accepts(a, s));

export function fa(states: string, edges: [string, string, string][]): Automaton {
  // "q0> q1 q2*": > marks the initial state, * the final ones
  const list = states.split(" ").map((s, i): State => {
    const name = s.replace(/[>*]/g, "");
    return { id: name, name, x: 100 + i * 120, y: 200, initial: s.includes(">"), final: s.includes("*") };
  });
  return { ...emptyAutomaton("fa"), states: list, transitions: edges.map(([from, to, read], i): Transition => ({ id: `t${i}`, from, to, read })) };
}

export function randomFa(seed: number, { lambda = true, alphabet = "ab" } = {}): Automaton {
  const r = random(seed);
  const n = 1 + r.int(5);
  const names = Array.from({ length: n }, (_, i) => `q${i}`);
  const symbols = [...alphabet, ...(lambda ? [""] : [])];
  const a = fa(
    names.map((q, i) => q + (i ? "" : ">") + (r.next() < 0.4 ? "*" : "")).join(" "),
    Array.from({ length: r.int(n * 3 + 1) }, () => [r.pick(names), r.pick(names), r.pick(symbols)])
  );
  return a;
}
