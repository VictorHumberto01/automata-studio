import { describe, expect, test } from "bun:test";
import { analyze } from "@/lib/analyze";
import { complementDfa, completeDfa, faToRegex, minimizeDfa, nfaToDfa } from "@/lib/convert";
import { EXAMPLES } from "@/lib/examples";
import * as J from "@/lib/jflap";
import { glushkov, parse } from "@/lib/regex";
import { Automaton, emptyAutomaton } from "@/lib/types";
import { accepts, fa, language, random, randomFa, strings } from "./helpers";

// Every conversion must keep the language. Checked on many random automata, against every short string;
// the seed is part of each comparison so that a failure says which automaton broke.
const SEEDS = Array.from({ length: 300 }, (_, i) => i);
const inputs = strings("ab", 5);

/** Compares what a conversion yields with the language of the automaton it came from */
function keepsLanguage(convert: (a: Automaton, seed: number) => Automaton | null) {
  for (const seed of SEEDS) {
    const a = randomFa(seed);
    const b = convert(a, seed);
    if (b) expect({ seed, language: language(b, inputs) }).toEqual({ seed, language: language(a, inputs) });
  }
}

describe("on random automata", () => {
  test("NFA → DFA is deterministic and keeps the language", () =>
    keepsLanguage((a) => {
      const d = nfaToDfa(a);
      expect(analyze(d).deterministic).toBe(true);
      return d;
    }));

  test("minimization keeps the language and has no larger result", () =>
    keepsLanguage((a) => {
      const d = nfaToDfa(a);
      const m = minimizeDfa(d);
      expect(m.states.length).toBeLessThanOrEqual(Math.max(1, d.states.length));
      // Minimizing again changes nothing
      expect(minimizeDfa(m).states.length).toBe(m.states.length);
      return m;
    }));

  test("JFLAP's minimization tree agrees with it", () =>
    keepsLanguage((a) => {
      const d = completeDfa(nfaToDfa(a));
      const root = J.minimizeRoot(d);
      const done = J.completeGroup(d, root, root.id);
      expect(J.leaves(done).flatMap((l) => l.states).sort()).toEqual(d.states.map((s) => s.id).sort());
      return J.minimized(d, done);
    }));

  test("FA → RE → FA keeps the language", () => keepsLanguage((a) => glushkov(parse(faToRegex(a)))));

  test("JFLAP's step-by-step FA → RE keeps the language", () =>
    keepsLanguage((a) => {
      const finals = a.states.filter((s) => s.final);
      if (!finals.length) return null;
      let g = J.addFinal(a, { x: 0, y: 0 });
      const end = g.states.find((s) => s.final)!.id;
      g = { ...g, transitions: [...g.transitions, ...finals.map((s, i) => ({ id: `end${i}`, from: s.id, to: end, read: "" }))] };
      for (const [i, j] of J.parallelPairs(g)) g = J.collapse(g, i, j);
      g = J.addEmpty(g, J.missingPairs(g));
      expect(J.parallelPairs(g)).toEqual([]);
      for (const s of g.states.filter((s) => !s.initial && !s.final)) g = J.removeState(g, s.id);
      return glushkov(J.read(J.finalRegex(g)));
    }));

  test("JFLAP's RE → NFA keeps the language", () =>
    keepsLanguage((a) => {
      let n = J.regexStart(faToRegex(a));
      for (let t = J.complexTransitions(n)[0]; t; t = J.complexTransitions(n)[0]) n = J.splitRegex(n, t.id);
      return n;
    }));

  test("FA → grammar → FA keeps the language", () => keepsLanguage((a) => {
      const { rules } = J.faToGrammar(a);
      if (!rules.length) return null;
      const start = rules.filter((r) => r.l === "S");
      // With no rule for S the language is empty, and there is nothing to start from
      return start.length ? J.grammarToFa([...start, ...rules.filter((r) => r.l !== "S")]) : null;
    }));

  test("the complement accepts exactly the rest", () => {
    for (const seed of SEEDS) {
      const d = nfaToDfa(randomFa(seed));
      // Over the symbols the automaton knows
      const known = strings(J.alphabetOf(d).join(""), 5);
      const c = complementDfa(d);
      for (const s of known) expect([seed, s, accepts(c, s)]).toEqual([seed, s, !accepts(d, s)]);
    }
  });

  test("equivalence agrees with comparing the languages", () => {
    for (const seed of SEEDS) {
      const [a, b] = [randomFa(seed), randomFa(seed + 1000)];
      expect(J.equivalent(a, nfaToDfa(a))).toBe(true);
      const longer = strings("ab", 7);
      const alike = JSON.stringify(language(a, longer)) === JSON.stringify(language(b, longer));
      // Equivalent automata agree on every string; these are small enough for short strings to tell the rest
      expect([seed, J.equivalent(a, b)]).toEqual([seed, alike]);
    }
  });

  test("combining keeps both, with a single initial state and distinct names", () => {
    for (const seed of SEEDS.slice(0, 50)) {
      const [a, b] = [randomFa(seed), randomFa(seed + 500)];
      const c = J.combine(a, b);
      expect(c.states.length).toBe(a.states.length + b.states.length);
      expect(c.transitions.length).toBe(a.transitions.length + b.transitions.length);
      expect(c.states.filter((s) => s.initial).length).toBe(1);
      expect(new Set(c.states.map((s) => s.name)).size).toBe(c.states.length);
      expect(language(c, inputs)).toEqual(language(a, inputs));
    }
  });
});

describe("regular expressions", () => {
  const re = (src: string) => glushkov(parse(src));
  const cases: [string, RegExp, string][] = [
    ["(a+b)*abb", /^[ab]*abb$/, "ab"],
    ["a|b", /^[ab]$/, "ab"],
    ["a?b", /^a?b$/, "ab"],
    ["(ab)*", /^(ab)*$/, "ab"],
    ["λ+a", /^a?$/, "ab"],
    ["!", /^$/, "ab"],
    ["a(b+ε)a", /^ab?a$/, "ab"],
  ];
  for (const [src, js, alphabet] of cases)
    test(src, () => {
      const all = strings(alphabet, 5);
      expect(language(re(src), all)).toEqual(all.filter((s) => js.test(s)));
    });
  test("∅ is empty", () => expect(language(re("∅"), inputs)).toEqual([]));
  test("\\ escapes", () => expect(language(re("\\+"), ["+", ""])).toEqual(["+"]));
  for (const bad of ["(a", "a)", "*a", "\\"]) test(`${bad} is refused`, () => expect(() => parse(bad)).toThrow());
});

describe("grammars", () => {
  const anbn = [
    { l: "S", r: "aSb" },
    { l: "S", r: "" },
  ];
  const belongs = (s: string) => /^(a*)(b*)$/.test(s) && s.length === 2 * s.lastIndexOf("a") + 2;

  for (const kind of ["LL", "LR"] as const)
    test(`CFG → PDA (${kind})`, () => {
      // Without a rule for λ: an LR automaton could apply it forever
      const p = J.grammarToPda([{ l: "S", r: "aSb" }, { l: "S", r: "ab" }], kind);
      expect(language(p, strings("ab", 6))).toEqual(strings("ab", 6).filter((s) => s !== "" && belongs(s)));
    });

  test("parsing finds derivations, and only for strings of the language", () => {
    for (const s of strings("ab", 6)) {
      const d = J.bruteParse(anbn, s);
      const yes = s === "" || belongs(s);
      expect([s, Array.isArray(d)]).toEqual([s, yes]);
      if (Array.isArray(d)) expect([d[0].form, d[d.length - 1].form]).toEqual(["S", s]);
    }
  });

  test("PDA → grammar generates what the PDA accepts", () => {
    const pda: Automaton = {
      ...fa("p> q f*", []),
      type: "pda",
      transitions: [
        { id: "1", from: "p", to: "p", read: "a", pop: "Z", push: "AZ" },
        { id: "2", from: "p", to: "p", read: "a", pop: "A", push: "AA" },
        { id: "3", from: "p", to: "q", read: "b", pop: "A", push: "" },
        { id: "4", from: "q", to: "q", read: "b", pop: "A", push: "" },
        { id: "5", from: "q", to: "f", read: "", pop: "Z", push: "" },
      ],
    };
    const g = J.nameTriples(pda, J.pdaToGrammar(pda));
    for (const s of strings("ab", 6)) expect([s, Array.isArray(J.bruteParse(g, s))]).toEqual([s, accepts(pda, s)]);
  });

  test("a PDA in the wrong shape is refused", () => {
    expect(() => J.pdaToGrammar({ ...fa("p> q", []), type: "pda" })).toThrow("exactly one final state");
    expect(() => J.pdaToGrammar({ ...fa("p> q*", []), type: "pda", transitions: [{ id: "1", from: "p", to: "q", read: "a", pop: "A", push: "" }] })).toThrow("Z");
  });

  test("types", () => {
    const type = (...ps: [string, string][]) => J.grammarType(ps.map(([l, r]) => ({ l, r })));
    expect(type(["S", "aS"], ["S", ""])).toContain("right-linear");
    expect(type(["S", "Sa"], ["S", "b"])).toContain("left-linear");
    expect(type(["S", "AB"], ["A", "a"])).toContain("CNF");
    expect(type(["S", "aSb"], ["S", ""])).toContain("Context-Free");
    expect(type(["aS", "Sab"])).toContain("Context-Sensitive");
    expect(type(["aSb", "a"])).toContain("Unrestricted");
  });
});

describe("what cannot be converted says so", () => {
  test("no initial state", () => expect(() => nfaToDfa(fa("p", []))).toThrow());
  test("minimizing an NFA", () => expect(() => minimizeDfa(fa("p> q", [["p", "p", "a"], ["p", "q", "a"]]))).toThrow());
  test("capital letters in FA → grammar", () => expect(() => J.faToGrammar(fa("p>", [["p", "p", "A"]]))).toThrow("Capital"));
});

test("the triangle, loops and layouts always have finite positions", () => {
  const r = random(7);
  for (const a of [...EXAMPLES.map((e) => e.make()), randomFa(r.int(999)), emptyAutomaton("fa"), fa("p>", [])])
    for (const l of J.LAYOUTS) {
      const b = J.layout(a, l);
      expect(b.states.map((s) => s.id)).toEqual(a.states.map((s) => s.id));
      expect(b.states.every((s) => Number.isFinite(s.x) && Number.isFinite(s.y))).toBe(true);
      const spots = new Set(b.states.map((s) => `${s.x},${s.y}`));
      expect([l, spots.size]).toEqual([l, a.states.length]);
    }
});

test("reflecting twice, or turning around, comes back", () => {
  const a = EXAMPLES[1].make();
  const at = (x: Automaton) => x.states.map((s) => [Math.round(s.x / 3), Math.round(s.y / 3)]);
  for (const line of ["h", "v", "d1", "d2"] as const) expect(at(J.reflect(J.reflect(a, line), line))).toEqual(at(a));
  expect(at(J.rotate(a, 360))).toEqual(at(a));
});
