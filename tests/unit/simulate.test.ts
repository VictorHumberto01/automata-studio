import { describe, expect, test } from "bun:test";
import { EXAMPLES } from "@/lib/examples";
import { firstConfigs, stepConfigs } from "@/lib/jflap";
import { runToEnd, startSim, stepSim } from "@/lib/simulate";
import { Automaton, emptyAutomaton } from "@/lib/types";
import { accepts, fa, language, randomFa, strings } from "./helpers";

const example = (title: string) => EXAMPLES.find((e) => e.title.includes(title))!.make();
const same = (n: number, s: string, ...letters: string[]) => letters.map((c) => c.repeat(n)).join("") === s;

describe("the examples recognize what they say", () => {
  const ab = strings("ab", 7);
  const cases: [string, string[], (s: string) => boolean][] = [
    ["termina em", ab, (s) => s.endsWith("ab")],
    ["contém", ab, (s) => s.includes("aba")],
    ["AP — aⁿbⁿ", ab, (s) => same(s.length / 2, s, "a", "b")],
    ["palíndromos", ab, (s) => s.length % 2 === 0 && s === [...s].reverse().join("")],
    ["MT — aⁿbⁿ", ab, (s) => Number.isInteger(s.length / 2) && same(s.length / 2, s, "a", "b")],
    ["aⁿbⁿcⁿ", strings("abc", 6), (s) => s.length > 0 && s.length % 3 === 0 && same(s.length / 3, s, "a", "b", "c")],
  ];
  // Of the two titles with aⁿbⁿ, find() must get the exact one
  for (const [title, inputs, belongs] of cases)
    test(title, () => {
      const a = EXAMPLES.find((e) => (title === "MT — aⁿbⁿ" ? e.title === title : e.title.includes(title)))!.make();
      expect(language(a, inputs)).toEqual(inputs.filter((s) => (s.length % 2 && title.includes("aⁿbⁿ") && !title.includes("cⁿ") ? false : belongs(s))));
    });

  test("the binary increment adds one", () => {
    const a = example("incremento");
    for (let n = 0; n < 64; n++) expect(runToEnd(a, n.toString(2)).output).toBe((n + 1).toString(2));
  });
});

describe("finite automata", () => {
  test("λ-transitions, even in a cycle, don't hang", () => {
    const a = fa("p> q r*", [["p", "q", ""], ["q", "p", ""], ["q", "r", "a"]]);
    expect(language(a, strings("a", 3))).toEqual(["a"]);
  });
  test("transitions may read several symbols", () => {
    const a = fa("p> q*", [["p", "q", "ab"], ["q", "p", "c"]]);
    expect(language(a, strings("abc", 5))).toEqual(["ab", "abcab"]);
  });
  test("without an initial state, everything is rejected", () => expect(accepts(fa("p*", []), "")).toBe(false));
});

describe("pushdown automata", () => {
  const pda = (acceptance: "final" | "empty"): Automaton => ({
    ...fa("p> q*", []),
    type: "pda",
    acceptance,
    transitions: [
      { id: "1", from: "p", to: "p", read: "a", pop: "", push: "A" },
      { id: "2", from: "p", to: "p", read: "b", pop: "A", push: "" },
      { id: "3", from: "p", to: "p", read: "", pop: "Z", push: "" },
    ],
  });
  test("accept by empty stack", () => expect(language(pda("empty"), strings("ab", 4))).toEqual(["", "ab", "aabb", "abab"]));
  test("accept by final state", () => expect(language(pda("final"), strings("ab", 4))).toEqual([]));
});

describe("Turing machines", () => {
  const tm = (edges: [string, string, string, string, "L" | "R" | "S"][]): Automaton => ({
    ...emptyAutomaton("tm"),
    states: fa("p> q*", []).states,
    transitions: edges.map(([from, to, read, write, move], i) => ({ id: `${i}`, from, to, read, write, move })),
  });
  test("the letter B is an ordinary symbol", () => {
    const a = tm([["p", "q", "B", "1", "S"]]);
    expect(runToEnd(a, "B").output).toBe("1");
    expect(accepts(a, "")).toBe(false);
  });
  test("a machine in a loop is stopped", () => expect(runToEnd(tm([["p", "p", "□", "1", "R"]]), "", 200).status).toBe("limit"));
  test("going left of the start is fine", () => expect(runToEnd(tm([["p", "q", "1", "0", "L"]]), "1").output).toBe("0"));
});

describe("a machine that never stops is given up on, soon and without taking all the memory", () => {
  const quick = (a: Automaton, input: string) => {
    const t = performance.now();
    const { status } = runToEnd(a, input);
    expect(performance.now() - t).toBeLessThan(8000);
    return status;
  };
  const loop = (read: string, write: string, move: "L" | "R" | "S", extra: Automaton["transitions"] = []): Automaton => ({
    ...emptyAutomaton("tm"),
    states: fa("p> q", []).states,
    transitions: [{ id: "1", from: "p", to: "p", read, write, move }, ...extra],
  });
  test("a tape that grows forever", () => expect(quick(loop("□", "1", "R"), "")).toBe("limit"));
  test("a head that runs away over blanks", () => expect(quick(loop("□", "□", "R"), "")).toBe("limit"));
  test("going back and forth repeats a configuration, so it ends", () =>
    expect(quick(loop("□", "□", "R", [{ id: "2", from: "p", to: "q", read: "□", write: "□", move: "S" }, { id: "3", from: "q", to: "q", read: "□", write: "□", move: "S" }]), "")).toBe("limit"));
  test("a machine that stays in place is rejected", () => expect(quick(loop("□", "□", "S"), "")).toBe("rejected"));
  test("a stack that grows forever", () => {
    const a: Automaton = { ...fa("p> q*", []), type: "pda", transitions: [{ id: "1", from: "p", to: "p", read: "", pop: "", push: "AB" }] };
    expect(quick(a, "ab")).toBe("limit");
  });
  test("a stack that grows in many ways", () => {
    const a: Automaton = { ...fa("p> q*", []), type: "pda", transitions: ["A", "B", "C"].map((push, i) => ({ id: `${i}`, from: "p", to: "p", read: "", pop: "", push })) };
    expect(quick(a, "ab")).toBe("limit");
  });
  test("but a long honest run gets to the end", () => {
    const n = "1".repeat(1500);
    expect(runToEnd(example("incremento"), n).output).toBe("1" + "0".repeat(1500));
    expect(accepts(EXAMPLES.find((e) => e.title === "MT — aⁿbⁿ")!.make(), "a".repeat(60) + "b".repeat(60))).toBe(true);
  });
});

test("step by step ends where a full run does", () => {
  for (let seed = 0; seed < 60; seed++) {
    const a = randomFa(seed);
    for (const s of strings("ab", 3)) {
      let sim = startSim(a, s);
      for (let i = 0; sim.status === "running" && i < 50; i++) sim = stepSim(a, sim);
      expect([seed, s, sim.status]).toEqual([seed, s, runToEnd(a, s).status]);
    }
  }
});

test("JFLAP's stepping, with closure or by state, agrees with a full run", () => {
  for (let seed = 0; seed < 60; seed++) {
    // By state, a λ-cycle would go on forever
    const a = randomFa(seed, { lambda: seed % 2 === 0 });
    for (const s of strings("ab", 3)) {
      let list = firstConfigs(a, s, true);
      let accepted = list.some((c) => c.state === "accept");
      for (let i = 0; list.length && i < 10; i++) {
        list = stepConfigs(a, list, s, true);
        accepted ||= list.some((c) => c.state === "accept");
      }
      expect([seed, s, accepted]).toEqual([seed, s, accepts(a, s)]);
    }
  }
});
