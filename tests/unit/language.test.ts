import { describe, expect, test } from "bun:test";
import { LanguageError, understand } from "@/lib/language";
import { linearSets, parseExpr, reachable, solve } from "@/lib/language/linear";
import { runToEnd } from "@/lib/simulate";
import { analyze } from "@/lib/analyze";
import { strings } from "./helpers";

const times = (w: string, c: string) => w.split(c).length - 1;
const runs = (re: RegExp, ok: (...n: number[]) => boolean) => (w: string) => {
  const m = w.match(re);
  return !!m && ok(...m.slice(1).map((x) => x.length));
};
const back = (w: string) => [...w].reverse().join("");
const ab = /^(a*)(b*)$/;
const abc = /^(a*)(b*)(c*)$/;
const abcd = /^(a*)(b*)(c*)(d*)$/;

type Case = [text: string, machine: "fa" | "pda" | "tm", belongs: (w: string) => boolean];

// What the language is, said again here in JavaScript, so that neither the reading nor the automaton goes unchecked
const CASES: Record<string, Case[]> = {
  "ab": [
    // Exponents
    ["{a^n b^n | n >= 0}", "pda", runs(ab, (n, m) => n === m)],
    ["{aⁿbⁿ | n ≥ 1}", "pda", runs(ab, (n, m) => n === m && n > 0)],
    ["{a^nb^m|n>=1, m>=2}", "fa", runs(ab, (n, m) => n >= 1 && m >= 2)],
    ["L = { a^n b^m : n, m ≥ 0 }", "fa", runs(ab, () => true)],
    ["a^n b^m com n > m", "pda", runs(ab, (n, m) => n > m)],
    ["{a^i b^j | i ≠ j}", "pda", runs(ab, (i, j) => i !== j)],
    ["{a^n b^{2n}}", "pda", runs(ab, (n, m) => m === 2 * n)],
    ["{a^n b^m | n ≤ m ≤ 2n}", "pda", runs(ab, (n, m) => n <= m && m <= 2 * n)],
    ["{a^n b^n | n é par}", "pda", runs(ab, (n, m) => n === m && n % 2 === 0)],
    ["{a^n b^m | n + m é ímpar}", "pda", runs(ab, (n, m) => (n + m) % 2 === 1)],
    ["{a^{n+1} b^n | n ≥ 0}", "pda", runs(ab, (n, m) => n === m + 1)],
    ["{a^n b^k | n ≥ 3 e k ≤ 2}", "fa", runs(ab, (n, k) => n >= 3 && k <= 2)],
    ["{a^n b^m | n = m ou n = 2m}", "pda", runs(ab, (n, m) => n === m || n === 2 * m)],
    ["{a^n b^n a^n}", "tm", runs(/^(a*)(b*)(a*)$/, (x, y, z) => x === y && y === z)],
    ["{(ab)^n | n ≥ 0}", "fa", (w) => /^(ab)*$/.test(w)],
    ["{a^3 b^2}", "fa", (w) => w === "aaabb"],
    ["{ab, ba, ε}", "fa", (w) => ["ab", "ba", ""].includes(w)],
    ["{a^n b^n | n ≥ 1} ∪ {b^n a^n | n ≥ 1}", "pda", (w) => !!w && (runs(ab, (n, m) => n === m)(w) || runs(/^(b*)(a*)$/, (n, m) => n === m)(w))],
    // Words that repeat
    ["{w w^R | w ∈ {a,b}*}", "pda", (w) => w.length % 2 === 0 && w === back(w)],
    ["{wwᴿ | w ∈ {a,b}+}", "pda", (w) => !!w && w.length % 2 === 0 && w === back(w)],
    ["{ww | w ∈ {a,b}*}", "tm", (w) => w.slice(0, w.length / 2) === w.slice(w.length / 2)],
    ["{ww | w ∈ {a,b}+}", "tm", (w) => !!w && w.slice(0, w.length / 2) === w.slice(w.length / 2)],
    ["{a w b | w ∈ {a,b}*}", "fa", (w) => /^a.*b$/.test(w)],
    ["palíndromos sobre {a,b}", "pda", (w) => w === back(w)],
    ["{w ∈ {a,b}* | w = w^R}", "pda", (w) => w === back(w)],
    // Counting
    ["{w ∈ {a,b}* | #a(w) = #b(w)}", "pda", (w) => times(w, "a") === times(w, "b")],
    ["{w ∈ {a,b}* | |w|_a > |w|_b}", "pda", (w) => times(w, "a") > times(w, "b")],
    ["{w | n_a(w) ≠ n_b(w)}", "pda", (w) => times(w, "a") !== times(w, "b")],
    ["{w ∈ {a,b}* | #a(w) = 2#b(w) + 1}", "pda", (w) => times(w, "a") === 2 * times(w, "b") + 1],
    ["não (#a(w) = #b(w))", "pda", (w) => times(w, "a") !== times(w, "b")],
    ["mesmo número de a's e b's e começa com a", "pda", (w) => times(w, "a") === times(w, "b") && w[0] === "a"],
    ["mais a's do que b's", "pda", (w) => times(w, "a") > times(w, "b")],
    ["palavras com número de a's igual ao número de b's", "pda", (w) => times(w, "a") === times(w, "b")],
    ["mesmo número de a's e b's ou termina com bb", "pda", (w) => times(w, "a") === times(w, "b") || w.endsWith("bb")],
    ["{w ∈ {a,b}* | #a(w) ≥ 2 e #b(w) é ímpar}", "fa", (w) => times(w, "a") >= 2 && times(w, "b") % 2 === 1],
    // In words
    ["termina com ab", "fa", (w) => w.endsWith("ab")],
    ["palavras que terminam com ab e têm número par de a's", "fa", (w) => w.endsWith("ab") && times(w, "a") % 2 === 0],
    ["começa com a ou termina com b", "fa", (w) => w.startsWith("a") || w.endsWith("b")],
    ["começa com ab e não termina com ba", "fa", (w) => w.startsWith("ab") && !w.endsWith("ba")],
    ["começa e termina com ab", "fa", (w) => w.startsWith("ab") && w.endsWith("ab")],
    ["contém aa ou bb", "fa", (w) => /aa|bb/.test(w)],
    ["contém a subcadeia aba", "fa", (w) => w.includes("aba")],
    ["não contém bb", "fa", (w) => !w.includes("bb")],
    ["sem aa", "fa", (w) => !w.includes("aa")],
    ["não tem dois a's consecutivos", "fa", (w) => !w.includes("aa")],
    ["não (começa com a e termina com b)", "fa", (w) => !/^a(.*b)?$/.test(w) || w === "a"],
    ["pelo menos 2 a's", "fa", (w) => times(w, "a") >= 2],
    ["exatamente três b's", "fa", (w) => times(w, "b") === 3],
    ["no máximo 1 a e pelo menos um b", "fa", (w) => times(w, "a") <= 1 && times(w, "b") >= 1],
    ["o número de a's é múltiplo de 3", "fa", (w) => times(w, "a") % 3 === 0],
    ["todo a é seguido de b", "fa", (w) => !/a(?!b)/.test(w)],
    ["todo a é seguido de bb", "fa", (w) => !/a(?!bb)/.test(w)],
    ["cada a é precedido por b", "fa", (w) => !/(?<!b)a/.test(w)],
    ["o penúltimo símbolo é a", "fa", (w) => w[w.length - 2] === "a"],
    ["o segundo símbolo é b", "fa", (w) => w[1] === "b"],
    ["o primeiro e o último símbolos são iguais sobre {a,b}", "fa", (w) => !!w && w[0] === w[w.length - 1]],
    ["símbolos alternados", "fa", (w) => !/aa|bb/.test(w)],
    ["{w ∈ {a,b}* | |w| é par}", "fa", (w) => w.length % 2 === 0],
    ["{w ∈ {a,b}* | |w| mod 3 = 1}", "fa", (w) => w.length % 3 === 1],
    ["cadeias de comprimento par", "fa", (w) => w.length % 2 === 0],
    ["comprimento maior que 2", "fa", (w) => w.length > 2],
    ["{ x ∈ {a,b}* | |x| ≥ 2 }", "fa", (w) => w.length >= 2],
    ["toda palavra sobre {a,b} com pelo menos dois a's e no máximo um b", "fa", (w) => times(w, "a") >= 2 && times(w, "b") <= 1],
    // Regular expressions
    ["(a+b)*abb", "fa", (w) => w.endsWith("abb")],
    ["a*b*", "fa", runs(ab, () => true)],
  ],
  "01": [
    ["número par de 0's e número ímpar de 1's", "fa", (w) => times(w, "0") % 2 === 0 && times(w, "1") % 2 === 1],
    ["números binários divisíveis por 3", "fa", (w) => !!w && parseInt(w, 2) % 3 === 0],
    ["o terceiro símbolo a partir do fim é 1", "fa", (w) => w[w.length - 3] === "1"],
    ["{0^i 1^j | i ≥ 2j}", "pda", runs(/^(0*)(1*)$/, (i, j) => i >= 2 * j)],
    ["palavras sobre {0,1} que começam e terminam com o mesmo símbolo", "fa", (w) => !!w && w[0] === w[w.length - 1]],
    ["L = { w ∈ {0,1}* | w termina com 01 }", "fa", (w) => w.endsWith("01")],
  ],
  "abc": [
    ["{a^n b^n c^n | n ≥ 1}", "tm", runs(abc, (x, y, z) => x === y && y === z && x > 0)],
    ["{a^n b^n c^n}", "tm", runs(abc, (x, y, z) => x === y && y === z)],
    ["{a^n b^m c^{n+m} | n, m ≥ 1}", "pda", runs(abc, (n, m, k) => k === n + m && n > 0 && m > 0)],
    ["{a^i b^j c^k | j = i + k}", "pda", runs(abc, (i, j, k) => j === i + k)],
    ["{a^i b^j c^k | i = j ou j = k}", "pda", runs(abc, (i, j, k) => i === j || j === k)],
    ["{a^n b^m c^n}", "pda", runs(abc, (x, _, z) => x === z)],
    ["{a^n b^n c^m | m ≤ n}", "tm", runs(abc, (x, y, z) => x === y && z <= x)],
    ["{w c w^R | w ∈ {a,b}*}", "pda", (w) => times(w, "c") === 1 && w === back(w) && w.length % 2 === 1 && w[(w.length - 1) / 2] === "c"],
    ["{w c w | w ∈ {a,b}*}", "tm", (w) => times(w, "c") === 1 && w.split("c")[0] === w.split("c")[1]],
    ["{w c w | w ∈ {a,b}+}", "tm", (w) => w.length > 1 && times(w, "c") === 1 && w.split("c")[0] === w.split("c")[1]],
    ["{w ∈ {a,b,c}* | #a(w) = #b(w) = #c(w)}", "tm", (w) => times(w, "a") === times(w, "b") && times(w, "b") === times(w, "c")],
  ],
  "abcd": [
    ["{a^n b^m c^m d^n}", "pda", runs(abcd, (n, m, k, l) => n === l && m === k)],
    ["{a^n b^n c^m d^m}", "pda", runs(abcd, (n, m, k, l) => n === m && k === l)],
    ["{a^n b^m c^n d^m | n, m ≥ 1}", "tm", runs(abcd, (n, m, k, l) => n === k && m === l && n > 0 && m > 0)],
  ],
};

for (const [alphabet, cases] of Object.entries(CASES))
  describe(`over {${[...alphabet].join()}}`, () => {
    const inputs = strings(alphabet, { 2: 8, 3: 6, 4: 5 }[alphabet.length]!);
    // Short words rarely belong to the rarer ones
    const longer = ["aabbccdd", "abbcdd", "aabccd", "abbccd", "aabbbcccdd", "aaabbbccc", "aabbbccc", "abcab", "aabcaab", "abcabc", "abbcabb", "aacaa"].filter((w) => [...w].every((c) => alphabet.includes(c)));
    for (const [text, machine, belongs] of cases)
      test(text, () => {
        const l = understand(text);
        expect(l.automaton.type).toBe(machine);
        for (const w of [...inputs, ...longer]) {
          expect([w, l.has(w)]).toEqual([w, belongs(w)]);
          expect([w, runToEnd(l.automaton, w).status === "accepted"]).toEqual([w, belongs(w)]);
        }
        for (const w of l.accepted) expect(belongs(w)).toBe(true);
        for (const w of l.rejected) expect(belongs(w)).toBe(false);
      });
  });

test("finite automata come out deterministic, and small", () => {
  for (const [text, n] of [["termina com ab", 3], ["número par de a's", 2], ["contém aba", 4], ["números binários divisíveis por 3", 4]] as const) {
    const { automaton } = understand(text);
    expect(analyze(automaton).deterministic).toBe(true);
    expect([text, automaton.states.length]).toEqual([text, n]);
  }
});

test("every automaton is ready to be shown", () => {
  for (const [text] of Object.values(CASES).flat()) {
    const { automaton: a } = understand(text);
    expect(a.states.filter((s) => s.initial).map((s) => s.name)).toEqual(["q0"]);
    expect(new Set(a.states.map((s) => s.name)).size).toBe(a.states.length);
    expect(new Set(a.states.map((s) => `${s.x},${s.y}`)).size).toBe(a.states.length);
  }
});

describe("what isn't understood says so, instead of giving something wrong", () => {
  for (const text of ["", "   ", "{}", "∅", "blablabla sem sentido", "{a^n b^{n^2}}", "{a^p | p é primo}", "{a^n b^m | n = }", "{a^n | m > 2}", "{w ∈ {a,b}* | w termina com c}", "{w ∈ {a,b}* | w ≠ w^R}", "{w w^R w}", "termina com", "(termina com a", "{a^n b^n | n > 3 e n < 2}", "{a^{2^n}}"])
    test(JSON.stringify(text), () => expect(() => understand(text)).toThrow(LanguageError));
});

describe("solving for exponents", () => {
  test("solutions are all the solutions", () => {
    for (const [a, c] of [[[1, -1], 0], [[2, -3], 0], [[1, 1, -1], 0], [[1, -1], -2], [[2, -1, -1], 1], [[3, -2], 5], [[1, 1], -3]] as [number[], number][]) {
      const { starts, steps } = solve(a, c);
      const every = strings("012345", a.length).filter((s) => s.length === a.length).map((s) => [...s].map(Number));
      for (const v of every) {
        const is = v.reduce((n, x, i) => n + x * a[i], c) === 0;
        const said = starts.some((s) => reachable(v.map((x, i) => x - s[i]), steps));
        expect([a, c, v, said]).toEqual([a, c, v, is]);
      }
    }
  });
  test("expressions", () => {
    expect(parseExpr("2n+m-1")).toEqual({ c: -1, coef: { n: 2, m: 1 } });
    for (const bad of ["n^2", "nm", "", "2^n", "+"]) expect(parseExpr(bad)).toBeNull();
  });
  test("what contradicts itself is empty", () => {
    const n = parseExpr("n")!;
    expect(linearSets([n], [[{ kind: "≥", e: { c: -5, coef: { n: 1 } } }, { kind: "≥", e: { c: 2, coef: { n: -1 } } }]])).toEqual([]);
  });
});

describe("choosing the kind of machine", () => {
  const check = (text: string, kind: "fa" | "pda" | "tm", belongs: (w: string) => boolean, alphabet = "ab") => {
    const l = understand(text, kind);
    expect(l.automaton.type).toBe(kind);
    for (const w of [...strings(alphabet, 7), "aabbaa", "abbaabba", "aaabbb"]) expect([kind, w, runToEnd(l.automaton, w).status === "accepted"]).toEqual([kind, w, belongs(w)]);
  };
  test("a regular language, on any of the three", () => {
    for (const kind of ["fa", "pda", "tm"] as const) check("termina com ab", kind, (w) => w.endsWith("ab"));
    expect(understand("termina com ab").kinds).toEqual(["fa", "pda", "tm"]);
  });
  test("a context-free one, on a stack or a tape", () => {
    for (const kind of ["pda", "tm"] as const) {
      check("{a^n b^n | n ≥ 1}", kind, runs(ab, (n, m) => n === m && n > 0));
      check("palíndromos sobre {a,b}", kind, (w) => w === back(w));
      check("{w w^R | w ∈ {a,b}*}", kind, (w) => w.length % 2 === 0 && w === back(w));
      check("{w w^R | w ∈ {a,b}+}", kind, (w) => !!w && w.length % 2 === 0 && w === back(w));
      check("{w c w^R | w ∈ {a,b}*}", kind, (w) => times(w, "c") === 1 && w === back(w) && w[(w.length - 1) / 2] === "c", "abc");
      check("mesmo número de a's e b's", kind, (w) => times(w, "a") === times(w, "b"));
    }
  });
  test("what can't be made says why", () => {
    const l = understand("{a^n b^n}");
    expect(l.kinds).toEqual(["pda", "tm"]);
    expect(l.why.fa).toContain("não é regular");
    expect(() => understand("{a^n b^n}", "fa")).toThrow("não é regular");
    expect(() => understand("{a^n b^n c^n}", "pda")).toThrow(LanguageError);
    expect(() => understand("mais a's do que b's", "tm")).toThrow("Ainda não sei");
  });
});
