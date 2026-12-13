export type PcpMode = "mpcp" | "pcp";

export interface Pair {
  top: string;
  bottom: string;
}

export interface PairValidationError {
  index: number;
  side: "top" | "bottom" | "list";
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: PairValidationError[];
}

export interface MpcpToPcpResult {
  pairs: Pair[];
  y: string[];
  z: string[];
}

export interface SearchOptions {
  mode: PcpMode;
  maxDepth?: number;
  maxNodes?: number;
  maxOverhang?: number;
  indexBase?: 0 | 1;
}

export interface SearchAsyncOptions extends SearchOptions {
  signal?: AbortSignal;
  chunkSize?: number;
}

export interface SearchResult {
  status: "found" | "none" | "inconclusive";
  sequence?: number[];
  string?: string;
  nodes: number;
}

export interface VerifyResult {
  valid: boolean;
  top: string;
  bottom: string;
}

export interface ReplayStep {
  step: number;
  index: number;
  pair: Pair;
  top: string;
  bottom: string;
  common: string;
  ahead: "top" | "bottom" | "equal" | "mismatch";
  overhang: string;
}

export interface PcpExample {
  id: "A" | "B" | "C" | "D";
  title: string;
  description: string;
  mode: PcpMode;
  pairs: Pair[];
}

export const RESERVED_SYMBOLS = ["*", "$"] as const;

export const DEFAULT_MAX_DEPTH = 16;
export const DEFAULT_MAX_NODES = 60000;
export const DEFAULT_MAX_OVERHANG = 40;
export const DEFAULT_CHUNK_SIZE = 4000;

export const INCONCLUSIVE_MESSAGE =
  "Nenhuma solução encontrada até o limite. Isso NÃO prova que não existe. Em geral não dá para provar: o PCP é indecidível (RE e não recursivo).";

export const NONE_MESSAGE = "Não há solução: todas as possibilidades se esgotaram.";

export const PCP_EXAMPLES: PcpExample[] = [
  {
    id: "A",
    title: "MPCP clássico (HMU)",
    description: "Instância clássica de Hopcroft, Motwani & Ullman com solução [1, 2, 2, 3].",
    mode: "mpcp",
    pairs: [
      { top: "10111", bottom: "10" },
      { top: "1", bottom: "111" },
      { top: "10", bottom: "0" },
    ],
  },
  {
    id: "B",
    title: "PCP reordenado",
    description: "Mesmos pares reordenados: tem solução no PCP [2, 1, 1, 3], mas o MPCP exige começar pelo par 1.",
    mode: "pcp",
    pairs: [
      { top: "1", bottom: "111" },
      { top: "10111", bottom: "10" },
      { top: "10", bottom: "0" },
    ],
  },
  {
    id: "C",
    title: "Sem solução",
    description: "Prefixos incompatíveis desde o primeiro símbolo: o espaço de busca se esgota sem solução.",
    mode: "mpcp",
    pairs: [{ top: "a", bottom: "b" }],
  },
  {
    id: "D",
    title: "Crescimento infinito",
    description: "O excesso cresce indefinidamente sem empatar: a busca atinge o limite e resulta inconclusiva.",
    mode: "mpcp",
    pairs: [{ top: "1", bottom: "11" }],
  },
];

/** Splits a string into Unicode code-point symbols. */
export function symbolsOf(s: string): string[] {
  return [...s];
}

/** Counts Unicode code points without allocating intermediate arrays. */
export function codePointLength(s: string): number {
  let count = 0;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < s.length) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) i++;
    }
    count++;
  }
  return count;
}

/** Validates a list of (top, bottom) pairs for MPCP/PCP and the MPCP -> PCP reduction. */
export function validate(
  pairs: Pair[],
  opts?: { allowReserved?: boolean; indexBase?: 0 | 1 }
): ValidationResult {
  const allowReserved = opts?.allowReserved ?? false;
  const indexBase = opts?.indexBase ?? 1;
  const errors: PairValidationError[] = [];

  if (pairs.length === 0) {
    errors.push({
      index: -1,
      side: "list",
      message: "Adicione pelo menos um par.",
    });
    return { valid: false, errors };
  }

  for (let i = 0; i < pairs.length; i++) {
    const pair = pairs[i];
    const label = `Par ${i + indexBase}`;

    if (pair.top.length === 0) {
      errors.push({
        index: i,
        side: "top",
        message: `${label} (topo): cadeia vazia não é permitida.`,
      });
    } else if (!allowReserved) {
      for (const sym of RESERVED_SYMBOLS) {
        if (pair.top.includes(sym)) {
          errors.push({
            index: i,
            side: "top",
            message: `${label} (topo): o símbolo "${sym}" é reservado pela construção.`,
          });
        }
      }
    }

    if (pair.bottom.length === 0) {
      errors.push({
        index: i,
        side: "bottom",
        message: `${label} (base): cadeia vazia não é permitida.`,
      });
    } else if (!allowReserved) {
      for (const sym of RESERVED_SYMBOLS) {
        if (pair.bottom.includes(sym)) {
          errors.push({
            index: i,
            side: "bottom",
            message: `${label} (base): o símbolo "${sym}" é reservado pela construção.`,
          });
        }
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Standard HMU reduction from MPCP to PCP.
 *
 * Given `k` pairs `(w_i, x_i)` (1-based `i = 1..k`), constructs:
 * - `y_i`: `w_i` with `*` inserted after each Unicode symbol
 * - `z_i`: `x_i` with `*` inserted before each Unicode symbol
 * - `k + 2` derived PCP pairs (0-based `0..k+1`):
 *   - `0`: `(*y_1, z_1)`
 *   - `1..k`: `(y_i, z_i)`
 *   - `k + 1`: `($, *$)`
 */
export function mpcpToPcp(pairs: Pair[]): MpcpToPcpResult {
  const check = validate(pairs);
  if (!check.valid) {
    throw new Error(check.errors[0].message);
  }

  const y = pairs.map((p) => symbolsOf(p.top).map((c) => c + "*").join(""));
  const z = pairs.map((p) => symbolsOf(p.bottom).map((c) => "*" + c).join(""));

  const derivedPairs: Pair[] = [{ top: "*" + y[0], bottom: z[0] }];
  for (let i = 0; i < pairs.length; i++) {
    derivedPairs.push({ top: y[i], bottom: z[i] });
  }
  derivedPairs.push({ top: "$", bottom: "*$" });

  return { pairs: derivedPairs, y, z };
}

/**
 * Maps a 1-based MPCP solution sequence `[1, i_2, ..., i_m]` (indices in `1..k`)
 * to the corresponding 0-based derived PCP solution sequence `[0, i_2, ..., i_m, k + 1]`
 * (indices in `0..k+1`).
 */
export function mapMpcpSolution(seq: number[], k: number): number[] {
  if (!Number.isInteger(k) || k < 1) {
    throw new Error(`Número de pares inválido: k deve ser um inteiro >= 1 (recebido ${k}).`);
  }
  if (seq.length < 1) {
    throw new Error("A sequência de solução do MPCP não pode ser vazia.");
  }
  if (seq[0] !== 1) {
    throw new Error(`Uma solução de MPCP deve começar pelo par 1 (recebido ${seq[0]}).`);
  }
  for (let i = 0; i < seq.length; i++) {
    const idx = seq[i];
    if (!Number.isInteger(idx) || idx < 1 || idx > k) {
      throw new Error(`Índice inválido na posição ${i}: esperado inteiro em 1..${k} (recebido ${idx}).`);
    }
  }
  return [0, ...seq.slice(1), k + 1];
}

/**
 * Maps a 0-based derived PCP solution sequence `[0, i_2, ..., i_m, k + 1]`
 * (indices in `0..k+1`) back to the 1-based MPCP solution sequence `[1, i_2, ..., i_m]`
 * (indices in `1..k`).
 *
 * For non-minimal derived PCP solutions formed by concatenating multiple `$`-terminated
 * blocks (e.g. `[0, 2, 0, 2]`), extracts the first minimal block up to the next `0`.
 */
export function mapPcpSolution(seq: number[], k?: number): number[] {
  if (seq.length < 2) {
    throw new Error("A sequência do PCP derivado deve ter pelo menos 2 índices (início 0 e término k+1).");
  }
  if (seq[0] !== 0) {
    throw new Error(`A solução do PCP derivado deve começar pelo par 0 (recebido ${seq[0]}).`);
  }
  for (let i = 0; i < seq.length; i++) {
    if (!Number.isInteger(seq[i]) || seq[i] < 0) {
      throw new Error(`Índice inválido na posição ${i}: esperado inteiro >= 0 (recebido ${seq[i]}).`);
    }
  }
  if (k !== undefined && (!Number.isInteger(k) || k < 1)) {
    throw new Error(`Número de pares inválido: k deve ser um inteiro >= 1 (recebido ${k}).`);
  }

  const blocks: number[][] = [];
  let start = 0;
  for (let i = 1; i < seq.length; i++) {
    if (seq[i] === 0) {
      blocks.push(seq.slice(start, i));
      start = i;
    }
  }
  blocks.push(seq.slice(start));

  const firstBlock = blocks[0];
  if (firstBlock.length < 2) {
    throw new Error("Bloco inicial inválido na solução do PCP derivado: esperado [0, ..., k+1].");
  }

  const expectedClose = k !== undefined ? k + 1 : firstBlock[firstBlock.length - 1];
  if (expectedClose < 2) {
    throw new Error(`Índice de fechamento inválido: esperado k+1 >= 2 (recebido ${expectedClose}).`);
  }

  for (let b = 0; b < blocks.length; b++) {
    const block = blocks[b];
    if (block.length < 2) {
      throw new Error(`Bloco ${b + 1} inválido na solução do PCP derivado: esperado [0, ..., ${expectedClose}].`);
    }
    const close = block[block.length - 1];
    if (close !== expectedClose) {
      throw new Error(
        `Índice de fechamento inválido no bloco ${b + 1}: esperado ${expectedClose} (recebido ${close}).`
      );
    }
    for (let j = 1; j < block.length - 1; j++) {
      const idx = block[j];
      if (idx < 1 || idx >= expectedClose) {
        throw new Error(
          `Índice intermediário inválido no bloco ${b + 1} (posição ${j}): esperado inteiro em 1..${expectedClose - 1} (recebido ${idx}).`
        );
      }
    }
  }

  return [1, ...firstBlock.slice(1, -1)];
}

/** Verifies whether concatenating the indexed pairs yields identical top and bottom strings. */
export function verifySolution(
  pairs: Pair[],
  sequence: number[],
  indexBase: 0 | 1 = 1
): VerifyResult {
  if (sequence.length === 0) {
    return { valid: false, top: "", bottom: "" };
  }

  let top = "";
  let bottom = "";
  for (let s = 0; s < sequence.length; s++) {
    const idx = sequence[s] - indexBase;
    if (!Number.isInteger(idx) || idx < 0 || idx >= pairs.length) {
      return { valid: false, top: "", bottom: "" };
    }
    top += pairs[idx].top;
    bottom += pairs[idx].bottom;
  }

  return { valid: top === bottom, top, bottom };
}

function commonCodePointPrefix(a: string, b: string): string {
  const symsA = symbolsOf(a);
  const symsB = symbolsOf(b);
  const limit = Math.min(symsA.length, symsB.length);
  let i = 0;
  while (i < limit && symsA[i] === symsB[i]) i++;
  return symsA.slice(0, i).join("");
}

/** Produces step-by-step prefix/overhang snapshots for replaying a sequence in the UI. */
export function replaySteps(
  pairs: Pair[],
  sequence: number[],
  indexBase: 0 | 1 = 1
): ReplayStep[] {
  const steps: ReplayStep[] = [];
  let top = "";
  let bottom = "";

  for (let s = 0; s < sequence.length; s++) {
    const index = sequence[s];
    const idx = index - indexBase;
    if (!Number.isInteger(idx) || idx < 0 || idx >= pairs.length) {
      throw new Error(`Índice de par fora dos limites no passo ${s + 1}: ${index}.`);
    }

    const pair = pairs[idx];
    top += pair.top;
    bottom += pair.bottom;

    let common: string;
    let ahead: "top" | "bottom" | "equal" | "mismatch";
    let overhang: string;

    if (top === bottom) {
      common = top;
      ahead = "equal";
      overhang = "";
    } else if (top.startsWith(bottom)) {
      common = bottom;
      ahead = "top";
      overhang = top.slice(bottom.length);
    } else if (bottom.startsWith(top)) {
      common = top;
      ahead = "bottom";
      overhang = bottom.slice(top.length);
    } else {
      common = commonCodePointPrefix(top, bottom);
      const topRem = top.slice(common.length);
      const botRem = bottom.slice(common.length);
      ahead = "mismatch";
      overhang = codePointLength(topRem) >= codePointLength(botRem) ? topRem : botRem;
    }

    steps.push({
      step: s + 1,
      index,
      pair,
      top,
      bottom,
      common,
      ahead,
      overhang,
    });
  }

  return steps;
}

/** Formats the MPCP -> PCP construction as plain Portuguese text suitable for copying to a notebook. */
export function formatNotebookText(pairs: Pair[]): string {
  const { pairs: derived, y, z } = mpcpToPcp(pairs);
  const k = pairs.length;
  const lines: string[] = [];

  lines.push(`Redução MPCP → PCP (k = ${k} ${k === 1 ? "par" : "pares"})`);
  lines.push("");
  lines.push("Cadeias auxiliares:");
  for (let i = 0; i < k; i++) {
    lines.push(`y_${i + 1} = ${y[i]}`);
    lines.push(`z_${i + 1} = ${z[i]}`);
  }
  lines.push("");
  lines.push(`Pares derivados do PCP (0..${k + 1}):`);
  for (let i = 0; i < derived.length; i++) {
    lines.push(`Par ${i}: (${derived[i].top}, ${derived[i].bottom})`);
  }

  return lines.join("\n");
}

interface SearchNode {
  ahead: "top" | "bottom";
  overhang: string;
  overhangLen: number;
  depth: number;
  parentIdx: number;
  pairIdx: number;
}

function reconstructAndVerify(
  pairs: Pair[],
  queue: SearchNode[],
  parentIdx: number,
  pairIdx: number,
  indexBase: 0 | 1,
  nodes: number
): SearchResult {
  const seq0: number[] = [pairIdx];
  let cur = parentIdx;
  while (cur !== -1) {
    seq0.push(queue[cur].pairIdx);
    cur = queue[cur].parentIdx;
  }
  seq0.reverse();

  let topCat = "";
  let botCat = "";
  for (let i = 0; i < seq0.length; i++) {
    topCat += pairs[seq0[i]].top;
    botCat += pairs[seq0[i]].bottom;
  }
  if (topCat !== botCat) {
    throw new Error("Erro interno: solução reconstruída não satisfaz topo === base.");
  }

  return {
    status: "found",
    sequence: seq0.map((i) => i + indexBase),
    string: topCat,
    nodes,
  };
}

function* searchStepper(
  pairs: Pair[],
  opts: SearchOptions,
  chunkSize = DEFAULT_CHUNK_SIZE
): Generator<void, SearchResult, void> {
  if (pairs.length === 0) {
    return { status: "none", nodes: 0 };
  }

  const maxDepth = opts.maxDepth ?? DEFAULT_MAX_DEPTH;
  const maxNodes = opts.maxNodes ?? DEFAULT_MAX_NODES;
  const maxOverhang = opts.maxOverhang ?? DEFAULT_MAX_OVERHANG;
  const indexBase = opts.indexBase ?? 1;
  const stepChunk = chunkSize === Number.POSITIVE_INFINITY ? Number.POSITIVE_INFINITY : Math.max(1, Math.floor(chunkSize));

  const n = pairs.length;
  const topLens = new Array<number>(n);
  const botLens = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    topLens[i] = codePointLength(pairs[i].top);
    botLens[i] = codePointLength(pairs[i].bottom);
  }

  const queue: SearchNode[] = [];
  const visited = new Set<string>();
  let head = 0;
  let nodes = 0;
  let truncated = false;

  // Depth 0 -> 1
  const firstLimit = opts.mode === "mpcp" ? 1 : n;
  for (let pairIdx = 0; pairIdx < firstLimit; pairIdx++) {
    const a = pairs[pairIdx].top;
    const b = pairs[pairIdx].bottom;
    const aLen = topLens[pairIdx];
    const bLen = botLens[pairIdx];

    if (aLen === bLen) {
      if (a !== b) continue;
      if (1 > maxDepth) {
        truncated = true;
        continue;
      }
      if (maxNodes < 1) {
        truncated = true;
        return { status: "inconclusive", nodes };
      }
      nodes++;
      return reconstructAndVerify(pairs, queue, -1, pairIdx, indexBase, nodes);
    }

    let nextAhead: "top" | "bottom";
    let nextOverhang: string;
    let nextLen: number;

    if (aLen > bLen) {
      if (!a.startsWith(b)) continue;
      nextAhead = "top";
      nextOverhang = a.slice(b.length);
      nextLen = aLen - bLen;
    } else {
      if (!b.startsWith(a)) continue;
      nextAhead = "bottom";
      nextOverhang = b.slice(a.length);
      nextLen = bLen - aLen;
    }

    const key = (nextAhead === "top" ? "T:" : "B:") + nextOverhang;
    if (visited.has(key)) continue;
    if (1 > maxDepth) {
      truncated = true;
      continue;
    }
    if (nextLen > maxOverhang) {
      truncated = true;
      continue;
    }
    if (nodes >= maxNodes) {
      truncated = true;
      return { status: "inconclusive", nodes };
    }

    visited.add(key);
    nodes++;
    queue.push({
      ahead: nextAhead,
      overhang: nextOverhang,
      overhangLen: nextLen,
      depth: 1,
      parentIdx: -1,
      pairIdx,
    });
  }

  // Depth >= 1 -> depth + 1
  let expandedInChunk = 0;
  while (head < queue.length) {
    const nodeIdx = head++;
    const node = queue[nodeIdx];
    const nextDepth = node.depth + 1;

    for (let pairIdx = 0; pairIdx < n; pairIdx++) {
      let a: string;
      let b: string;
      let aLen: number;
      let bLen: number;

      if (node.ahead === "top") {
        a = node.overhang + pairs[pairIdx].top;
        b = pairs[pairIdx].bottom;
        aLen = node.overhangLen + topLens[pairIdx];
        bLen = botLens[pairIdx];
      } else {
        a = pairs[pairIdx].top;
        b = node.overhang + pairs[pairIdx].bottom;
        aLen = topLens[pairIdx];
        bLen = node.overhangLen + botLens[pairIdx];
      }

      if (aLen === bLen) {
        if (a !== b) continue;
        if (nextDepth > maxDepth) {
          truncated = true;
          continue;
        }
        nodes++;
        return reconstructAndVerify(pairs, queue, nodeIdx, pairIdx, indexBase, nodes);
      }

      let nextAhead: "top" | "bottom";
      let nextOverhang: string;
      let nextLen: number;

      if (aLen > bLen) {
        if (!a.startsWith(b)) continue;
        nextAhead = "top";
        nextOverhang = a.slice(b.length);
        nextLen = aLen - bLen;
      } else {
        if (!b.startsWith(a)) continue;
        nextAhead = "bottom";
        nextOverhang = b.slice(a.length);
        nextLen = bLen - aLen;
      }

      const key = (nextAhead === "top" ? "T:" : "B:") + nextOverhang;
      if (visited.has(key)) continue;
      if (nextDepth > maxDepth) {
        truncated = true;
        continue;
      }
      if (nextLen > maxOverhang) {
        truncated = true;
        continue;
      }
      if (nodes >= maxNodes) {
        truncated = true;
        return { status: "inconclusive", nodes };
      }

      visited.add(key);
      nodes++;
      queue.push({
        ahead: nextAhead,
        overhang: nextOverhang,
        overhangLen: nextLen,
        depth: nextDepth,
        parentIdx: nodeIdx,
        pairIdx,
      });
    }

    expandedInChunk++;
    if (expandedInChunk >= stepChunk) {
      expandedInChunk = 0;
      yield;
    }
  }

  return { status: truncated ? "inconclusive" : "none", nodes };
}

/** Synchronously searches for a shortest MPCP or PCP solution via bounded BFS. */
export function searchSolution(pairs: Pair[], opts: SearchOptions): SearchResult {
  const gen = searchStepper(pairs, opts, Number.POSITIVE_INFINITY);
  while (true) {
    const step = gen.next();
    if (step.done) return step.value;
  }
}

function createAbortError(): Error {
  if (typeof DOMException !== "undefined") {
    return new DOMException("Busca cancelada.", "AbortError");
  }
  const err = new Error("Busca cancelada.");
  err.name = "AbortError";
  return err;
}

/** Asynchronously searches for a shortest MPCP or PCP solution, yielding between chunks and supporting AbortSignal. */
export async function searchSolutionAsync(
  pairs: Pair[],
  opts: SearchAsyncOptions
): Promise<SearchResult> {
  const { signal, chunkSize = DEFAULT_CHUNK_SIZE, ...searchOpts } = opts;
  if (signal?.aborted) {
    throw createAbortError();
  }

  const gen = searchStepper(pairs, searchOpts, chunkSize);
  while (true) {
    const step = gen.next();
    if (step.done) return step.value;

    await new Promise<void>((resolve, reject) => {
      if (signal?.aborted) {
        reject(createAbortError());
        return;
      }
      const onAbort = () => {
        clearTimeout(timer);
        reject(createAbortError());
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      }, 0);
      signal?.addEventListener("abort", onAbort, { once: true });
    });

    if (signal?.aborted) {
      throw createAbortError();
    }
  }
}
