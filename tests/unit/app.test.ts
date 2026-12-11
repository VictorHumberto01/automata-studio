import { describe, expect, test } from "bun:test";
import { EXAMPLES } from "@/lib/examples";
import { parseFile, toJff, toJson } from "@/lib/fileio";
import { computeEdges, labelOf } from "@/lib/geometry";
import { docToJff } from "@/lib/jflap";
import { ACCENTS, accentCss, resolveTheme } from "@/lib/theme";
import { nextStateName, normBlank, normEps, transitionLabel } from "@/lib/types";
import { bmp, gif } from "@/components/jflap/image";
import { fa } from "./helpers";

describe("naming new states", () => {
  const next = (names: string) => nextStateName(names.split(" ").filter(Boolean).map((name) => ({ name }) as never));
  test("q0 is only ever the first", () => {
    expect(next("")).toBe("q0");
    for (const s of ["A B C", "A q1 q2", "q1 q2 q3", "x"]) expect(next(s)).not.toBe("q0");
  });
  test("names never repeat", () => {
    for (const s of ["q0 q1 q2", "q0 q2", "q3 q4", "q2", "A B q2"]) expect(s.split(" ")).not.toContain(next(s));
    expect(next("A B C")).toBe("q3");
  });
});

describe("symbols typed by the user", () => {
  test("letters are themselves on the tape", () => {
    for (const c of "ABCZabc01XY#$") expect(normBlank(c)).toBe(c);
    for (const c of ["", " ", "_", "□"]) expect(normBlank(c)).toBe("□");
  });
  test("ways to write the empty string", () => {
    for (const c of ["", "ε", "λ", "eps", "lambda"]) expect(normEps(c)).toBe("");
    expect(normEps("e")).toBe("e");
  });
});

describe("files", () => {
  for (const e of EXAMPLES)
    test(`${e.title} survives saving`, () => {
      const a = e.make();
      expect(parseFile(toJson(a), "x.automata")).toEqual(a);
    });
  test("other JSON is refused", () => {
    for (const s of ["{}", "[]", '{"automaton":{"type":"x","states":[],"transitions":[]}}']) expect(() => parseFile(s)).toThrow();
  });
  test(".jff escapes what XML reserves", () => {
    const xml = toJff(fa("a&b>", [["a&b", "a&b", "<"]]));
    expect(xml).toContain("<read>&lt;</read>");
    expect(xml).not.toContain('name="a&b"');
  });
  test("expressions and grammars have their own .jff", () => {
    const doc = (extra: object) => ({ automaton: fa("p>", []), ...extra }) as never;
    expect(docToJff(doc({ regex: "a<b" }))).toContain("<expression>a&lt;b</expression>");
    expect(docToJff(doc({ grammar: [{ l: "S", r: "aS" }] }))).toContain("<left>S</left>");
  });
});

describe("drawing", () => {
  for (const style of ["modern", "jflap"] as const)
    test(`${style} edges are finite, with a label for each transition`, () => {
      for (const e of EXAMPLES) {
        const a = e.make();
        const edges = computeEdges(a, style);
        for (const g of edges) {
          expect(g.path).not.toMatch(/NaN|Infinity/);
          expect(g.labels.length).toBe(g.transitions.length);
        }
        for (const t of a.transitions) expect(labelOf(edges, t.id)).not.toBeNull();
      }
    });
  test("two states in the same place don't break it", () => {
    const a = fa("p> q", [["p", "q", "a"], ["q", "p", "b"]]);
    a.states[1].x = a.states[0].x;
    for (const style of ["modern", "jflap"] as const) for (const g of computeEdges(a, style)) expect(g.path).not.toContain("NaN");
  });
  test("labels name the symbols", () => expect(transitionLabel({ id: "", from: "", to: "", read: "B", write: "1", move: "S" }, "tm")).toBe("B → 1, S"));
});

describe("themes", () => {
  test("only JFLAP's changes the canvas, and it is light only", () => {
    expect(ACCENTS.filter((a) => a.canvas).map((a) => a.id)).toEqual(["jflap"]);
    for (const dark of [true, false]) for (const mode of ["system", "light", "dark"] as const) expect(resolveTheme(mode, "jflap", dark)).toBe("light");
  });
  test("the others follow the mode", () => {
    expect(resolveTheme("system", "violet", true)).toBe("dark");
    expect(resolveTheme("system", "violet", false)).toBe("light");
    expect(resolveTheme("dark", "violet", false)).toBe("dark");
  });
  test("every one has its colours", () => {
    for (const a of ACCENTS) expect(accentCss()).toContain(`[data-accent="${a.id}"]`);
  });
});

describe("pictures", () => {
  const px = new Uint8ClampedArray(7 * 5 * 4).fill(255);
  test("BMP has the size it declares", () => {
    const b = bmp(px, 7, 5);
    const v = new DataView(b.buffer);
    expect([b[0], b[1], v.getUint32(2, true), v.getInt32(18, true), v.getInt32(22, true)]).toEqual([0x42, 0x4d, b.length, 7, 5]);
  });
  test("GIF starts and ends as one", () => {
    const b = gif(px, 7, 5);
    expect(new TextDecoder().decode(b.slice(0, 6))).toBe("GIF89a");
    expect(b[b.length - 1]).toBe(0x3b);
  });
});
