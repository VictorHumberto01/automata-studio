import { describe, expect, test } from "bun:test";
import {
  INCONCLUSIVE_MESSAGE,
  NONE_MESSAGE,
  PCP_EXAMPLES,
  Pair,
  codePointLength,
  formatConstructionText,
  mapMpcpSolution,
  mapPcpSolution,
  mpcpToPcp,
  replaySteps,
  searchSolution,
  searchSolutionAsync,
  symbolsOf,
  validate,
  verifySolution,
} from "@/lib/pcp";
import { random } from "./helpers";

describe("PCP / MPCP core examples", () => {
  test("Test A: classic HMU MPCP instance and MPCP -> PCP reduction", () => {
    const pairs: Pair[] = [
      { top: "10111", bottom: "10" },
      { top: "1", bottom: "111" },
      { top: "10", bottom: "0" },
    ];

    const mpcpRes = searchSolution(pairs, { mode: "mpcp" });
    expect(mpcpRes.status).toBe("found");
    expect(mpcpRes.sequence).toEqual([1, 2, 2, 3]);
    expect(mpcpRes.string).toBe("101111110");

    const derived = mpcpToPcp(pairs);
    expect(derived.pairs.map((p) => p.top)).toEqual([
      "*1*0*1*1*1*",
      "1*0*1*1*1*",
      "1*",
      "1*0*",
      "$",
    ]);
    expect(derived.pairs.map((p) => p.bottom)).toEqual([
      "*1*0",
      "*1*0",
      "*1*1*1",
      "*0",
      "*$",
    ]);

    const mapped = mapMpcpSolution([1, 2, 2, 3], 3);
    expect(mapped).toEqual([0, 2, 2, 3, 4]);

    const verified = verifySolution(derived.pairs, mapped, 0);
    expect(verified.valid).toBe(true);
    expect(verified.top).toBe("*1*0*1*1*1*1*1*1*0*$");
    expect(verified.bottom).toBe("*1*0*1*1*1*1*1*1*0*$");

    const pcpRes = searchSolution(derived.pairs, {
      mode: "pcp",
      indexBase: 0,
      maxDepth: 20,
      maxOverhang: 80,
    });
    expect(pcpRes.status).toBe("found");
    expect(pcpRes.sequence).toEqual([0, 2, 2, 3, 4]);
    expect(pcpRes.string).toBe("*1*0*1*1*1*1*1*1*0*$");
    expect(mapPcpSolution(pcpRes.sequence!)).toEqual([1, 2, 2, 3]);
  });

  test("Test B: reordered pairs solve in PCP but are inconclusive in MPCP", () => {
    const pairs: Pair[] = [
      { top: "1", bottom: "111" },
      { top: "10111", bottom: "10" },
      { top: "10", bottom: "0" },
    ];

    const pcpRes = searchSolution(pairs, { mode: "pcp" });
    expect(pcpRes.status).toBe("found");
    expect(pcpRes.sequence).toEqual([2, 1, 1, 3]);
    expect(pcpRes.string).toBe("101111110");

    const mpcpRes = searchSolution(pairs, { mode: "mpcp" });
    expect(mpcpRes.status).toBe("inconclusive");
    expect(mpcpRes.sequence).toBeUndefined();
  });

  test("Test C: (a, b) has no solution in both MPCP and PCP", () => {
    const pairs: Pair[] = [{ top: "a", bottom: "b" }];

    const mpcpRes = searchSolution(pairs, { mode: "mpcp" });
    expect(mpcpRes.status).toBe("none");
    expect(mpcpRes.nodes).toBe(0);

    const pcpRes = searchSolution(pairs, { mode: "pcp" });
    expect(pcpRes.status).toBe("none");
    expect(pcpRes.nodes).toBe(0);
  });

  test("Test D: (1, 11) grows without bound and is inconclusive in both MPCP and PCP", () => {
    const pairs: Pair[] = [{ top: "1", bottom: "11" }];

    const mpcpRes = searchSolution(pairs, { mode: "mpcp" });
    expect(mpcpRes.status).toBe("inconclusive");

    const pcpRes = searchSolution(pairs, { mode: "pcp" });
    expect(pcpRes.status).toBe("inconclusive");
  });

  test("exported examples and exact UI messages match specification", () => {
    expect(PCP_EXAMPLES.map((e) => e.id)).toEqual(["A", "B", "C", "D"]);
    expect(INCONCLUSIVE_MESSAGE).toBe(
      "Nenhuma solução encontrada até o limite. Isso NÃO prova que não existe. Em geral não dá para provar: o PCP é indecidível (RE e não recursivo)."
    );
    expect(NONE_MESSAGE).toBe("Não há solução: todas as possibilidades se esgotaram.");

    for (const ex of PCP_EXAMPLES) {
      expect(validate(ex.pairs).valid).toBe(true);
    }
  });
});

describe("validation, Unicode, edge cases, replay, text export, and async search", () => {
  test("validate rejects empty list, empty strings, and reserved symbols (* and $) in Portuguese", () => {
    const emptyList = validate([]);
    expect(emptyList.valid).toBe(false);
    expect(emptyList.errors).toHaveLength(1);
    expect(emptyList.errors[0].side).toBe("list");
    expect(emptyList.errors[0].message).toContain("pelo menos um par");

    const emptySides = validate([{ top: "", bottom: "" }]);
    expect(emptySides.valid).toBe(false);
    expect(emptySides.errors).toHaveLength(2);
    expect(emptySides.errors[0]).toMatchObject({ index: 0, side: "top" });
    expect(emptySides.errors[0].message).toContain("Par 1");
    expect(emptySides.errors[0].message).toContain("vazia");
    expect(emptySides.errors[1]).toMatchObject({ index: 0, side: "bottom" });
    expect(emptySides.errors[1].message).toContain("Par 1");
    expect(emptySides.errors[1].message).toContain("vazia");

    const reserved = validate([
      { top: "a*b", bottom: "c$d" },
      { top: "$", bottom: "*" },
    ]);
    expect(reserved.valid).toBe(false);
    expect(reserved.errors).toHaveLength(4);
    expect(reserved.errors[0].message).toContain('"*"');
    expect(reserved.errors[0].message).toContain("Par 1");
    expect(reserved.errors[1].message).toContain('"$"');
    expect(reserved.errors[1].message).toContain("Par 1");
    expect(reserved.errors[2].message).toContain('"$"');
    expect(reserved.errors[2].message).toContain("Par 2");
    expect(reserved.errors[3].message).toContain('"*"');
    expect(reserved.errors[3].message).toContain("Par 2");

    // allowReserved permits * and $ (used for derived PCP pairs)
    const allowed = validate(
      [
        { top: "*1*", bottom: "*1" },
        { top: "$", bottom: "*$" },
      ],
      { allowReserved: true, indexBase: 0 }
    );
    expect(allowed.valid).toBe(true);
    expect(allowed.errors).toEqual([]);

    // indexBase: 0 numbers pairs starting from Par 0
    const zeroBasedErr = validate([{ top: "", bottom: "1" }], { indexBase: 0 });
    expect(zeroBasedErr.valid).toBe(false);
    expect(zeroBasedErr.errors[0].message).toContain("Par 0");

    // mpcpToPcp throws on invalid input
    expect(() => mpcpToPcp([{ top: "a*", bottom: "a" }])).toThrow('"*"');
  });

  test("Unicode symbols (accented, Greek, astral emoji) are handled by code point", () => {
    expect(symbolsOf("áαβ😀")).toEqual(["á", "α", "β", "😀"]);
    expect(codePointLength("áαβ😀")).toBe(4);
    expect(codePointLength("")).toBe(0);
    expect(codePointLength("😀😀")).toBe(2);

    const pairs: Pair[] = [
      { top: "😀α", bottom: "😀" },
      { top: "é", bottom: "αé" },
    ];
    const derived = mpcpToPcp(pairs);
    expect(derived.y).toEqual(["😀*α*", "é*"]);
    expect(derived.z).toEqual(["*😀", "*α*é"]);
    expect(derived.pairs[0]).toEqual({ top: "*😀*α*", bottom: "*😀" });

    const mpcpRes = searchSolution(pairs, { mode: "mpcp" });
    expect(mpcpRes.status).toBe("found");
    expect(mpcpRes.sequence).toEqual([1, 2]);
    expect(mpcpRes.string).toBe("😀αé");

    const mapped = mapMpcpSolution(mpcpRes.sequence!, pairs.length);
    expect(mapped).toEqual([0, 2, 3]);
    expect(verifySolution(derived.pairs, mapped, 0)).toEqual({
      valid: true,
      top: "*😀*α*é*$",
      bottom: "*😀*α*é*$",
    });

    const pcpRes = searchSolution(derived.pairs, {
      mode: "pcp",
      indexBase: 0,
      maxDepth: 10,
      maxOverhang: 20,
    });
    expect(pcpRes.status).toBe("found");
    expect(pcpRes.sequence).toEqual([0, 2, 3]);
    expect(mapPcpSolution(pcpRes.sequence!)).toEqual([1, 2]);
  });

  test("cyclic dead-end [(ab, a), (ab, ba)] in MPCP proves status: none", () => {
    const pairs: Pair[] = [
      { top: "ab", bottom: "a" },
      { top: "ab", bottom: "ba" },
    ];
    const res = searchSolution(pairs, { mode: "mpcp" });
    expect(res.status).toBe("none");
    expect(res.nodes).toBe(1);
  });

  test("overhang truncation produces inconclusive, never none", () => {
    const pairs: Pair[] = [
      { top: "10111", bottom: "10" },
      { top: "1", bottom: "111" },
      { top: "10", bottom: "0" },
    ];
    // First step overhang is "111" (length 3); maxOverhang = 2 cuts it off immediately
    const res = searchSolution(pairs, { mode: "mpcp", maxOverhang: 2 });
    expect(res.status).toBe("inconclusive");

    // Empty pairs list has no solution
    expect(searchSolution([], { mode: "pcp" })).toEqual({ status: "none", nodes: 0 });
  });

  test("length-1 MPCP solution [(a, a)] maps to [0, 2] and back to [1]", () => {
    const pairs: Pair[] = [{ top: "a", bottom: "a" }];
    const mpcpRes = searchSolution(pairs, { mode: "mpcp" });
    expect(mpcpRes.status).toBe("found");
    expect(mpcpRes.sequence).toEqual([1]);
    expect(mpcpRes.string).toBe("a");
    expect(mpcpRes.nodes).toBe(1);

    const derived = mpcpToPcp(pairs);
    const mapped = mapMpcpSolution(mpcpRes.sequence!, 1);
    expect(mapped).toEqual([0, 2]);
    expect(mapPcpSolution(mapped)).toEqual([1]);
    expect(verifySolution(derived.pairs, mapped, 0)).toEqual({
      valid: true,
      top: "*a*$",
      bottom: "*a*$",
    });

    const pcpRes = searchSolution(derived.pairs, { mode: "pcp", indexBase: 0 });
    expect(pcpRes.status).toBe("found");
    expect(pcpRes.sequence).toEqual([0, 2]);
    expect(pcpRes.string).toBe("*a*$");
  });

  test("mapMpcpSolution and mapPcpSolution validate bounds and handle non-minimal derived PCP solutions", () => {
    expect(() => mapMpcpSolution([], 3)).toThrow();
    expect(() => mapMpcpSolution([2, 1], 3)).toThrow();
    expect(() => mapMpcpSolution([1, 4], 3)).toThrow();
    expect(() => mapMpcpSolution([1], 0)).toThrow();
    expect(() => mapPcpSolution([0])).toThrow();
    expect(() => mapPcpSolution([1, 2])).toThrow();
    expect(() => mapPcpSolution([0, 0])).toThrow();
    expect(() => mapPcpSolution([0, 1])).toThrow();
    expect(() => mapPcpSolution([0, 0, 2])).toThrow();
    expect(() => mapPcpSolution([0, 4, 3])).toThrow();
    expect(() => mapPcpSolution([0, 2, 3], 3)).toThrow();
    expect(() => mapPcpSolution([0, 2, 0])).toThrow();
    expect(() => mapPcpSolution([0, 4, 0], 3)).toThrow();
    expect(() => mapPcpSolution([0, 4, 0, 99], 3)).toThrow();
    expect(() => mapPcpSolution([0, 2, 0, 0])).toThrow();
    expect(() => mapPcpSolution([0, 2, 0, 1])).toThrow();
    expect(() => mapPcpSolution([0, 2, 0, 3])).toThrow();
    expect(() => mapPcpSolution([0, 2, 0, 5, 2])).toThrow();

    // Non-minimal concatenated derived PCP solutions extract the first minimal block
    const pairs: Pair[] = [{ top: "a", bottom: "a" }];
    const derived = mpcpToPcp(pairs);
    expect(verifySolution(derived.pairs, [0, 2, 0, 2], 0).valid).toBe(true);
    const inv = mapPcpSolution([0, 2, 0, 2]);
    expect(inv).toEqual([1]);
    expect(verifySolution(pairs, inv, 1).valid).toBe(true);

    const hmuPairs = PCP_EXAMPLES[0].pairs;
    expect(mapPcpSolution([0, 2, 2, 3, 4, 0, 2, 2, 3, 4], 3)).toEqual([1, 2, 2, 3]);
    expect(verifySolution(hmuPairs, mapPcpSolution([0, 2, 2, 3, 4, 0, 2, 2, 3, 4]), 1).valid).toBe(true);

    expect(verifySolution([{ top: "a", bottom: "a" }], [], 1).valid).toBe(false);
    expect(verifySolution([{ top: "a", bottom: "a" }], [2], 1).valid).toBe(false);
  });

  test("replaySteps tracks cumulative strings, common prefix, ahead side, and overhang", () => {
    const pairs = PCP_EXAMPLES[0].pairs;
    const steps = replaySteps(pairs, [1, 2, 2, 3], 1);
    expect(steps).toHaveLength(4);
    expect(steps[0]).toEqual({
      step: 1,
      index: 1,
      pair: pairs[0],
      top: "10111",
      bottom: "10",
      common: "10",
      ahead: "top",
      overhang: "111",
    });
    expect(steps[1]).toMatchObject({
      step: 2,
      index: 2,
      top: "101111",
      bottom: "10111",
      common: "10111",
      ahead: "top",
      overhang: "1",
    });
    expect(steps[2]).toMatchObject({
      step: 3,
      index: 2,
      top: "1011111",
      bottom: "10111111",
      common: "1011111",
      ahead: "bottom",
      overhang: "1",
    });
    expect(steps[3]).toEqual({
      step: 4,
      index: 3,
      pair: pairs[2],
      top: "101111110",
      bottom: "101111110",
      common: "101111110",
      ahead: "equal",
      overhang: "",
    });

    // Diverging sequences never report ahead: "equal" and measure overhang in code points
    const div1 = replaySteps([{ top: "a", bottom: "b" }], [1], 1);
    expect(div1[0].ahead).toBe("mismatch");
    expect(div1[0].common).toBe("");

    const div2 = replaySteps([{ top: "😀", bottom: "xy" }], [1], 1);
    expect(div2[0].ahead).toBe("mismatch");
    expect(div2[0].overhang).toBe("xy");
  });

  test("searchSolutionAsync matches searchSolution and respects AbortSignal", async () => {
    const pairs = PCP_EXAMPLES[0].pairs;
    const syncRes = searchSolution(pairs, { mode: "mpcp" });
    const asyncRes = await searchSolutionAsync(pairs, { mode: "mpcp", chunkSize: 1 });
    expect(asyncRes).toEqual(syncRes);

    // Pre-aborted signal rejects immediately
    const preAborted = new AbortController();
    preAborted.abort();
    await expect(
      searchSolutionAsync(pairs, { mode: "mpcp", signal: preAborted.signal })
    ).rejects.toMatchObject({ name: "AbortError" });

    // Abort mid-search during a multi-chunk search
    const midController = new AbortController();
    const promise = searchSolutionAsync([{ top: "1", bottom: "11" }], {
      mode: "mpcp",
      maxDepth: 50,
      maxNodes: 50000,
      maxOverhang: 100,
      chunkSize: 2,
      signal: midController.signal,
    });
    midController.abort();
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
  });

  test("formatConstructionText includes y_i, z_i, and derived pairs 0..k+1", () => {
    const pairs = PCP_EXAMPLES[0].pairs;
    const text = formatConstructionText(pairs);
    expect(text).toContain("y_1 = 1*0*1*1*1*");
    expect(text).toContain("z_1 = *1*0");
    expect(text).toContain("y_2 = 1*");
    expect(text).toContain("z_2 = *1*1*1");
    expect(text).toContain("y_3 = 1*0*");
    expect(text).toContain("z_3 = *0");
    expect(text).toContain("Par 0: (*1*0*1*1*1*, *1*0)");
    expect(text).toContain("Par 1: (1*0*1*1*1*, *1*0)");
    expect(text).toContain("Par 2: (1*, *1*1*1)");
    expect(text).toContain("Par 3: (1*0*, *0)");
    expect(text).toContain("Par 4: ($, *$)");
  });
});

describe("Test E: property test across 150 random small MPCP instances", () => {
  test("MPCP solutions and derived PCP solutions correspond bijectively", () => {
    const rng = random(20261213);
    const alphabet = ["0", "1"] as const;

    const randWord = () => {
      const len = 1 + rng.int(3);
      let s = "";
      for (let i = 0; i < len; i++) s += rng.pick(alphabet);
      return s;
    };

    let mpcpFoundCount = 0;
    let pcpFoundCount = 0;

    for (let trial = 0; trial < 150; trial++) {
      const k = 1 + rng.int(4);
      const pairs: Pair[] = Array.from({ length: k }, () => ({
        top: randWord(),
        bottom: randWord(),
      }));

      const derived = mpcpToPcp(pairs);

      const mpcpRes = searchSolution(pairs, {
        mode: "mpcp",
        maxDepth: 10,
        maxNodes: 15000,
        maxOverhang: 25,
      });

      if (mpcpRes.status === "found") {
        mpcpFoundCount++;
        const seq = mpcpRes.sequence!;
        expect(verifySolution(pairs, seq, 1).valid).toBe(true);

        const mapped = mapMpcpSolution(seq, k);
        expect(verifySolution(derived.pairs, mapped, 0).valid).toBe(true);
      }

      const pcpRes = searchSolution(derived.pairs, {
        mode: "pcp",
        indexBase: 0,
        maxDepth: 12,
        maxNodes: 30000,
        maxOverhang: 60,
      });

      if (pcpRes.status === "found") {
        pcpFoundCount++;
        const pcpSeq = pcpRes.sequence!;
        expect(pcpSeq[0]).toBe(0);
        expect(pcpSeq[pcpSeq.length - 1]).toBe(k + 1);
        expect(verifySolution(derived.pairs, pcpSeq, 0).valid).toBe(true);

        const inv = mapPcpSolution(pcpSeq);
        expect(inv[0]).toBe(1);
        expect(verifySolution(pairs, inv, 1).valid).toBe(true);
      }
    }

    expect(mpcpFoundCount).toBeGreaterThan(10);
    expect(pcpFoundCount).toBeGreaterThan(10);
  });
});
