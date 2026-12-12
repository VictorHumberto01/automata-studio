/**
 * From the description of a language to an automaton for it. Understands set notation ({aⁿbⁿ | n ≥ 0}, {wwᴿ},
 * {w | #a(w) = #b(w)}), conditions in Portuguese ("termina com ab e tem número par de a's") and regular expressions,
 * and picks the simplest machine that will do. What it makes is always checked against the description.
 */

import { runToEnd } from "../simulate";
import { glushkov, parse as parseRegex } from "../regex";
import { Automaton } from "../types";
import { Condition, Reader, countReader, readCondition, satisfies } from "./condition";
import { Constraint, Expr, LanguageError, add, compare, holds, linearSets, parseExpr } from "./linear";
import * as B from "./build";

export { LanguageError };

export type LanguageClass = "regular" | "context-free" | "decidable";

export interface Language {
  automaton: Automaton;
  /** The kinds of machine that can be made for it, the simplest first */
  kinds: Kind[];
  /** Why not the others */
  why: Partial<Record<Kind, string>>;
  simplest: Kind;
  cls: LanguageClass;
  alphabet: string[];
  /** Whether the word belongs, straight from the description */
  has: (w: string) => boolean;
  accepted: string[];
  rejected: string[];
  /** How many words the automaton was checked against */
  checked: number;
}

interface Parsed {
  alphabet: string[];
  has: (w: string) => boolean;
  /** The simplest machine for it */
  build: () => Automaton;
  /** A Turing machine, when the simplest machine has a stack and a tape version is known */
  machine?: () => Automaton;
  /** Words that likely belong, for when they are too rare to come across */
  some?: () => string[];
}

// ── Reading the text ─────────────────────────────────────────────

const SUPER: Record<string, string> = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁺": "+", "⁻": "-", ⁿ: "n", ᵐ: "m", ᵏ: "k", ⁱ: "i", ʲ: "j", ˡ: "l", ᵖ: "p", ʳ: "r", ᴿ: "R" };

function normalize(src: string): string {
  return src
    .normalize("NFC")
    .replace(new RegExp(`[${Object.keys(SUPER).join("")}]+`, "g"), (s) => `^{${[...s].map((c) => SUPER[c]).join("")}}`)
    .replace(/\*\*/g, "^")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/>=|=>|⩾/g, "≥")
    .replace(/<=|⩽/g, "≤")
    .replace(/!=|<>|=\/=/g, "≠")
    .replace(/−|–/g, "-")
    .replace(/\\(?:in|ge|geq|le|leq|neq|mid|cdot|Sigma)\b/g, (s) => ({ "\\in": "∈", "\\mid": "|", "\\cdot": "·", "\\Sigma": "Σ", "\\neq": "≠" })[s] ?? (s.startsWith("\\g") ? "≥" : "≤"))
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^L\s*(?:\(\s*\w\s*\)|[_\d]*)?\s*=\s*/, "")
    .replace(/[.;]$/, "")
    .trim();
}

/** Where `wanted` finds something outside any bracket: [start, end] */
function outside(s: string, wanted: RegExp): [number, number] | null {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if ("{([".includes(s[i])) depth++;
    else if ("})]".includes(s[i])) depth--;
    else if (!depth) {
      const m = s.slice(i).match(wanted);
      if (m?.index === 0) return [i, i + m[0].length];
    }
  }
  return null;
}

function split(s: string, by: RegExp): string[] {
  const out: string[] = [];
  for (let at = outside(s, by); at; at = outside(s, by)) {
    out.push(s.slice(0, at[0]));
    s = s.slice(at[1]);
  }
  return [...out, s].map((x) => x.trim());
}

const unique = <T>(xs: T[]) => [...new Set(xs)];

/** The usual alphabet these symbols come from */
function usual(symbols: string[]): string[] {
  for (const a of ["ab", "01", "abc"]) if (symbols.every((c) => a.includes(c))) return [...a];
  return unique(symbols).sort();
}

const listed = (s: string) => unique(s.split(/[,\s]+/).filter(Boolean));

/** Takes "∈ {a,b}*", "sobre {0,1}", "Σ = {a,b}" out of the text */
function takeAlphabet(src: string): { text: string; alphabet: string[] | null; nonEmpty: boolean } {
  let alphabet: string[] | null = null;
  let nonEmpty = false;
  const text = src
    .replace(/,?\s*(?:(?:e|com|onde|sendo)\s+)?(?:(?:(?:sobre|no|com|em)\s+(?:o\s+)?(?:alfabeto\s+)?)(?:Σ\s*=?\s*)?|Σ\s*=\s*|(?:[a-z](?:\s*,\s*[a-z])*)\s*(?:∈|pertence\s+a|em|in)\s*)(?:\{([^{}]*)\}|(Σ))\s*(?:\^?\{?([*+])\}?)?/gi, (m, set: string | undefined, sigma: string | undefined, power: string | undefined) => {
      if (!set && !sigma) return m;
      if (set) {
        const l = listed(set);
        if (l.some((x) => x.length > 1)) return m;
        alphabet = l;
      }
      nonEmpty ||= power === "+";
      return " ";
    })
    .trim();
  return { text, alphabet, nonEmpty };
}

// ── Blocks: aⁿb²ᵐ, n > m ─────────────────────────────────────────

interface Block {
  text: string;
  exp: Expr;
}

const ONE: Expr = { c: 1, coef: {} };

function parseBlocks(src: string): Block[] | null {
  const s = src.replace(/[\s·.]/g, "");
  if (!s.includes("^")) return null;
  const blocks: Block[] = [];
  const r = /(?:\(([A-Za-z0-9#$]+)\)|([A-Za-z0-9#$]))(?:\^(?:\{([^{}]*)\}|\(([^()]*)\)|(\d+|[a-z](?![a-z]*\^)|[a-z])))?/y;
  while (r.lastIndex < s.length) {
    const m = r.exec(s);
    if (!m) return null;
    const text = m[1] ?? m[2];
    const raw = m[3] ?? m[4] ?? m[5];
    if (raw === undefined) {
      blocks.push({ text, exp: ONE });
      continue;
    }
    const exp = parseExpr(raw);
    if (!exp) throw new LanguageError(/\^|[a-z]{2}|[a-z]\s*[*·]?\s*[a-z]/.test(raw) ? `Não sei gerar expoentes como “${raw}”: só somas, como 2n+1.` : `Não entendi o expoente “${raw}”.`);
    blocks.push({ text, exp });
  }
  // aⁿaᵐ is aⁿ⁺ᵐ
  return blocks.reduce<Block[]>((l, b) => {
    const p = l[l.length - 1];
    if (p?.text === b.text) l[l.length - 1] = { text: p.text, exp: add(p.exp, b.exp) };
    else l.push(b);
    return l;
  }, []);
}

/** "n ≥ 1, i ≠ j ou k par": a list of alternatives, each a list of constraints */
function parseConstraints(src: string, vars: string[]): Constraint[][] {
  if (!src.trim()) return [[]];
  return split(src, /^\s*(?:\bou\b|∨|\|\||\bor\b)\s*/).map((alternative) => {
    const out: Constraint[] = [];
    let names: Expr[] = [];
    for (const part of split(alternative, /^(?:\s*(?:,|;|∧|&&)\s*|\s+(?:e|and)\s+)/)) {
      const p = part.replace(/^(?:onde|com|para|tal que|sendo|e)\s+/i, "").trim();
      if (!p) continue;
      const wrong = () => new LanguageError(`Não entendi a condição “${p}”.`);
      // Any natural number: what they are anyway
      if (/^(?:[a-z][\s,]*)+(?:∈\s*(?:ℕ|N|\{0.*)|(?:é|são)?\s*(?:um\s+|uns\s+)?(?:números?\s+)?natura(?:l|is)|inteiros?(?:\s+não\s+negativos?)?|quaisquer|qualquer)$/i.test(p)) continue;
      const parity = p.match(/^(.+?)\s+(?:é\s+|são\s+)?(?:um\s+)?(?:número\s+)?(pares|ímpares|impares|par|ímpar|impar)$/i);
      const multiple = p.match(/^(.+?)\s+(?:é\s+)?(?:múltiplo\s+de|divisível\s+por)\s+(\d+)$/i);
      const mod = p.match(/^(.+?)\s*(?:mod|%)\s*(\d+)\s*(?:=|≡)\s*(\d+)$/i);
      const m = parity ?? multiple ?? mod;
      if (m) {
        const e = parseExpr(m[1]);
        if (!e) throw wrong();
        const k = parity ? 2 : Number(m[2]);
        for (const x of [...names, e]) out.push({ kind: "mod", e: x, k, r: parity ? Number(!/^p/i.test(m[2])) : mod ? Number(m[3]) : 0 });
        names = [];
        continue;
      }
      // a ≤ b ≤ c
      const sides = p.split(/\s*([=≠<>≤≥])\s*/);
      const exprs = sides.filter((_, i) => i % 2 === 0).map(parseExpr);
      if (exprs.some((e) => !e)) throw wrong();
      // "n, m" of "n, m ≥ 1"
      if (exprs.length === 1) {
        names.push(exprs[0]!);
        continue;
      }
      for (let i = 1; i < exprs.length; i++) {
        out.push(compare(exprs[i - 1]!, sides[2 * i - 1], exprs[i]!));
        if (i === 1) for (const x of names) out.push(compare(x, sides[1], exprs[1]!));
      }
      names = [];
    }
    if (names.length) throw new LanguageError("A condição sobre os expoentes ficou pela metade.");
    const unknown = out.flatMap((c) => Object.keys(c.e.coef)).find((v) => !vars.includes(v));
    if (unknown) throw new LanguageError(`A condição fala de “${unknown}”, que não aparece na linguagem.`);
    return out;
  });
}

function blocksLanguage(blocks: Block[], conditions: string): Parsed {
  const vars = unique(blocks.flatMap((b) => Object.keys(b.exp.coef)));
  const constraints = parseConstraints(conditions, vars);
  const texts = blocks.map((b) => b.text);
  const sets = linearSets(blocks.map((b) => b.exp), constraints);
  const fits = (counts: number[], max: number) => {
    // Values for the variables that give these counts
    const go = (i: number, at: Record<string, number>): boolean => {
      if (i < vars.length) return Array.from({ length: max + 1 }, (_, n) => n).some((n) => go(i + 1, { ...at, [vars[i]]: n }));
      return blocks.every((b, k) => holds({ kind: "=", e: add(b.exp, { c: counts[k], coef: {} }, -1) }, at)) && constraints.some((cs) => cs.every((c) => holds(c, at)));
    };
    return go(0, {});
  };
  const has = (w: string) => {
    const go = (i: number, k: number, counts: number[]): boolean => {
      if (k === texts.length) return i === w.length && fits(counts, w.length + 4);
      for (let n = 0, j = i; ; n++, j += texts[k].length) {
        if (go(j, k + 1, [...counts, n])) return true;
        if (!w.startsWith(texts[k], j)) return false;
      }
    };
    return go(0, 0, []);
  };
  return {
    alphabet: unique([...texts.join("")]).sort(),
    has,
    build: () => {
      if (!sets.length) throw new LanguageError("Nenhuma palavra satisfaz essas condições: a linguagem é vazia.");
      return B.isRegular(sets) || B.isContextFree(sets) ? B.blocksAutomaton(texts, sets) : B.blocksMachine(texts, sets);
    },
    machine: texts.every((t) => t.length === 1) ? () => B.blocksMachine(texts, sets) : undefined,
    some: () =>
      unique(
        sets.flatMap(({ base, periods }) => {
          const word = (v: number[]) => v.map((n, i) => texts[i].repeat(n)).join("");
          const sum = (a: number[], b: number[], k = 1) => a.map((x, i) => x + k * b[i]);
          return [base, ...periods.flatMap((p, i) => [1, 2, 3].flatMap((k) => [sum(base, p, k), ...periods.slice(i + 1).map((q) => sum(sum(base, p, k), q))]))].map(word);
        })
      ),
  };
}

// ── Words that repeat: {w c wᴿ | w ∈ {a,b}*} ─────────────────────

type Piece = { word: string; reversed: boolean } | { text: string };

function parsePieces(src: string, declared: string[]): Piece[] | null {
  const s = src.replace(/[\s·.]/g, "");
  const r = /([a-zA-Z0-9#$%&])(\^\{?\(?R\)?\}?)?/y;
  const pieces: Piece[] = [];
  while (r.lastIndex < s.length) {
    const m = r.exec(s);
    if (!m) return null;
    const isWord = declared.includes(m[1]) || (!declared.length && /[w-z]/.test(m[1]));
    if (isWord) pieces.push({ word: m[1], reversed: !!m[2] });
    else if (m[2]) return null;
    else {
      const last = pieces[pieces.length - 1];
      if (last && "text" in last) last.text += m[1];
      else pieces.push({ text: m[1] });
    }
  }
  return pieces.some((p) => "word" in p) ? pieces : null;
}

const literal = (text: string): Automaton => {
  const d = new B.Draft("fa");
  let at = d.state({ initial: true });
  for (const c of text) {
    const next = d.state();
    d.edge(at, next, { read: c });
    at = next;
  }
  d.mark(at, { final: true });
  return d.done();
};

function chain(parts: Automaton[]): Automaton | null {
  if (parts.length < 2) return parts[0] ?? null;
  const d = new B.Draft("fa");
  let ends: string[] = [];
  parts.forEach((a, i) => {
    const ids = d.include(a);
    const start = ids.get(a.states.find((s) => s.initial)!.id)!;
    if (!i) d.mark(start, { initial: true });
    for (const e of ends) d.edge(e, start, {});
    ends = a.states.filter((s) => s.final).map((s) => ids.get(s.id)!);
  });
  for (const e of ends) d.mark(e, { final: true });
  return d.done();
}

function piecesLanguage(pieces: Piece[], about: Map<string, Condition[]>, given: string[] | null): Parsed {
  const text = pieces.map((p) => ("text" in p ? p.text : "")).join("");
  const alphabet = given ?? ["a", "b"];
  const names = unique(pieces.flatMap((p) => ("word" in p ? [p.word] : [])));
  const condition = (w: string): Condition => ({ kind: "and", of: about.get(w) ?? [] });
  const backwards = (w: string) => [...w].reverse().join("");

  const has = (w: string) => {
    const go = (i: number, k: number, at: Record<string, string>): boolean => {
      if (k === pieces.length) return i === w.length;
      const p = pieces[k];
      if ("text" in p) return w.startsWith(p.text, i) && go(i + p.text.length, k + 1, at);
      const known = at[p.word];
      if (known !== undefined) {
        const x = p.reversed ? backwards(known) : known;
        return w.startsWith(x, i) && go(i + x.length, k + 1, at);
      }
      for (let j = i; j <= w.length; j++) {
        const x = p.reversed ? backwards(w.slice(i, j)) : w.slice(i, j);
        if ([...x].some((c) => !alphabet.includes(c))) break;
        if (satisfies(condition(p.word), x) && go(j, k + 1, { ...at, [p.word]: x })) return true;
      }
      return false;
    };
    return go(0, 0, {});
  };

  const wordDfa = (w: string) => {
    const r = finite(condition(w), alphabet);
    if (!r) throw new LanguageError(`A condição sobre “${w}” é complicada demais para gerar o autômato.`);
    const a = B.smallest(B.readerDfa(r, alphabet));
    if (!a.states.some((s) => s.final)) throw new LanguageError("Nenhuma palavra satisfaz essas condições: a linguagem é vazia.");
    return a;
  };
  const twice = names.filter((n) => pieces.filter((p) => "word" in p && p.word === n).length > 1);
  const regular = (ps: Piece[]) =>
    chain(
      ps.map((p) => {
        if ("text" in p) return literal(p.text);
        if (p.reversed && about.get(p.word)?.length) throw new LanguageError("Não sei gerar a partir de condições sobre uma palavra que só aparece ao contrário.");
        return wordDfa(p.word);
      })
    );

  const build = () => {
    const tooMuch = () => new LanguageError("Ainda não sei gerar autômatos para esse tipo de repetição.");
    if (!twice.length) return B.smallest(regular(pieces)!);
    if (twice.length > 1) throw tooMuch();
    const at = pieces.flatMap((p, i) => ("word" in p && p.word === twice[0] ? [i] : []));
    if (at.length > 2) throw tooMuch();
    const [x, y] = at.map((i) => pieces[i] as { reversed: boolean });
    const inside = pieces.slice(at[0] + 1, at[1]);
    if (x.reversed !== y.reversed) {
      if (x.reversed && about.get(twice[0])?.length) throw tooMuch();
      return B.mirrored(regular(pieces.slice(0, at[0])), wordDfa(twice[0]), inside.length ? [regular(inside)!] : [], regular(pieces.slice(at[1] + 1)));
    }
    const gap = inside[0];
    const separator = !gap ? "" : "text" in gap && inside.length === 1 && gap.text.length === 1 && !alphabet.includes(gap.text) ? gap.text : null;
    if (separator === null || pieces.length !== 2 + inside.length) throw tooMuch();
    const c = condition(twice[0]);
    // A tape can only be told that the word isn't empty
    const free = ["", ...words(alphabet, 60)].every((w) => satisfies(c, w) || w === "");
    if (!free) throw tooMuch();
    return B.repeated(alphabet, separator, satisfies(c, ""));
  };
  const some = () => {
    const picks = words(alphabet, 30);
    return unique(
      picks.map((w, i) =>
        pieces
          .map((p) => {
            if ("text" in p) return p.text;
            const x = p.word === names[0] ? w : picks[(i * 7 + names.indexOf(p.word)) % picks.length];
            return p.reversed ? backwards(x) : x;
          })
          .join("")
      )
    );
  };
  // On a tape: wwᴿ, or wcwᴿ, when w can be any word (or any but the empty one)
  const mirror = pieces.length >= 2 && pieces.length <= 3 && "word" in pieces[0] && "word" in pieces[pieces.length - 1] && pieces[0].word === (pieces[pieces.length - 1] as { word: string }).word && pieces[0].reversed !== (pieces[pieces.length - 1] as { reversed: boolean }).reversed;
  const middle = pieces.length === 3 ? pieces[1] : null;
  const center = middle && "text" in middle && middle.text.length === 1 && !alphabet.includes(middle.text) ? middle.text : middle ? null : "";
  const c = condition(names[0]);
  const free = ["", ...words(alphabet, 60)].every((w) => satisfies(c, w) || w === "");
  const machine =
    mirror && center !== null && free && names.length === 1 ? () => B.palindromeMachine(alphabet, { odd: false, even: true, center, nonEmpty: !satisfies(c, "") }) : undefined;
  return { alphabet: unique([...alphabet, ...text]).sort(), has, build, some, machine };
}

// ── Conditions on a word ─────────────────────────────────────────

const NOT_EMPTY = () => readCondition("|w| ≥ 1").condition;

/** Something that reads the word once and knows whether the condition holds, if it can be known that way */
function finite(c: Condition, alphabet: string[]): Reader | null {
  if (c.kind === "palindrome") return null;
  if (c.kind === "reader") return c.make(alphabet);
  if (c.kind === "count") return countReader(c.count(alphabet));
  const parts = c.of.map((x) => finite(x, alphabet));
  if (parts.some((p) => !p)) return null;
  const rs = parts as Reader[];
  return {
    start: rs.map((r) => r.start),
    step: (s: never[], x: string) => rs.map((r, i) => r.step(s[i], x)),
    ok: (s: never[]) => (c.kind === "not" ? !rs[0].ok(s[0]) : c.kind === "and" ? rs.every((r, i) => r.ok(s[i])) : rs.some((r, i) => r.ok(s[i]))),
  } as unknown as Reader;
}

/** As an "or" of "and"s, with "not" only on what a finite automaton decides */
function alternatives(c: Condition, alphabet: string[], no = false): Condition[][] {
  if (finite(c, alphabet)) return [[no ? { kind: "not", of: [c] } : c]];
  if (c.kind === "not") return alternatives(c.of[0], alphabet, !no);
  if ("of" in c) {
    const parts = c.of.map((x) => alternatives(x, alphabet, no));
    if ((c.kind === "or") !== no) return parts.flat();
    return parts.reduce<Condition[][]>((l, p) => l.flatMap((a) => p.map((b) => [...a, ...b])), [[]]);
  }
  if (!no) return [[c]];
  if (c.kind === "count") {
    const n = c.count(alphabet);
    const flip = Object.fromEntries(Object.entries(n.weights).map(([x, k]) => [x, -k]));
    const other = n.op === "≥" ? { weights: flip, c: -n.c - 1, op: "≥" as const } : { ...n, op: n.op === "=" ? ("≠" as const) : ("=" as const) };
    return [[{ kind: "count", count: () => other, test: (w) => !c.test(w) }]];
  }
  throw new LanguageError("Ainda não sei gerar o autômato das palavras que não são palíndromos.");
}

function conditionLanguage(c: Condition, alphabet: string[]): Parsed {
  const has = (w: string) => satisfies(c, w);
  const build = () => {
    const whole = finite(c, alphabet);
    if (whole) return B.smallest(B.readerDfa(whole, alphabet));
    const all = alternatives(c, alphabet).map((parts) => {
      const hard = parts.filter((p) => !finite(p, alphabet));
      const easy = parts.filter((p) => !hard.includes(p));
      const dfa = easy.length ? B.smallest(B.readerDfa(finite({ kind: "and", of: easy }, alphabet)!, alphabet)) : null;
      if (!hard.length) return { ...dfa!, type: "pda" as const, acceptance: "final" as const, transitions: dfa!.transitions.map((t) => ({ ...t, pop: "", push: "" })) };
      const tooMuch = () => new LanguageError("Essa combinação de condições é complicada demais para gerar o autômato.");
      if (hard.length > 1) {
        // #a = #b = #c
        const pairs = hard.map((h) => (h.kind === "count" ? h.count(alphabet) : null));
        const groups: string[][] = [];
        for (const p of pairs) {
          const used = p ? alphabet.filter((x) => p.weights[x]) : [];
          if (!p || p.op !== "=" || p.c || used.length !== 2 || p.weights[used[0]] + p.weights[used[1]] || dfa) throw tooMuch();
          const g = groups.find((l) => used.some((x) => l.includes(x)));
          if (g) g.push(...used.filter((x) => !g.includes(x)));
          else groups.push(used);
        }
        if (groups.length > 1) throw tooMuch();
        return B.equalCounts(groups[0], alphabet);
      }
      const [h] = hard;
      if (h.kind === "count") return B.countAutomaton(h.count(alphabet), alphabet, dfa);
      if (h.kind === "palindrome" && !dfa) return B.mirrored(null, B.smallest(B.readerDfa(finite({ kind: "and", of: [] }, alphabet)!, alphabet)), ["any"], null);
      throw tooMuch();
    });
    if (all.some((a) => a.type === "tm") && all.length > 1) throw new LanguageError("Essa combinação de condições é complicada demais para gerar o autômato.");
    return B.either(all);
  };
  // On a tape: palindromes, or as many of one symbol as of another
  const machine = (() => {
    if (c.kind === "palindrome") return () => B.palindromeMachine(alphabet, { odd: true, even: true });
    if (c.kind !== "count") return undefined;
    const { weights, c: k, op } = c.count(alphabet);
    const used = alphabet.filter((x) => weights[x]);
    if (op !== "=" || k || used.length !== 2 || weights[used[0]] + weights[used[1]] || Math.abs(weights[used[0]]) !== 1) return undefined;
    return () => B.equalCounts(used, alphabet);
  })();
  return { alphabet, has, build, machine };
}

// ── All together ─────────────────────────────────────────────────

const finiteSet = (ws: string[]): Parsed => {
  const set = unique(ws.map((w) => (/^(?:ε|λ|vazio)$/.test(w) ? "" : w.replace(/^["']|["']$/g, ""))));
  return {
    alphabet: unique([...set.join("")]).sort(),
    has: (w) => set.includes(w),
    build: () => {
      const d = new B.Draft("fa");
      const start = d.state({ initial: true });
      for (const w of set) {
        let at = start;
        for (const c of w) {
          const next = d.state();
          d.edge(at, next, { read: c });
          at = next;
        }
        d.mark(at, { final: true });
      }
      return B.smallest(d.done());
    },
    some: () => set,
  };
};

const SEPARATOR = /^\s*(?:\||:|;|\btal(?:is)? que\b|\bonde\b|\bem que\b|\bcom\b|\bpara\b(?: todo)?|\bsendo\b)\s*/i;

function parse(src: string): Parsed {
  const text = normalize(src);
  const parts = split(text, /^\s*(?:∪|\bunião(?:\s+com)?\b)\s*/);
  if (parts.length < 2) return parseOne(text);
  const all = parts.map(parseOne);
  const alphabet = unique(all.flatMap((p) => p.alphabet)).sort();
  return {
    alphabet,
    // Each one speaks of words over its own alphabet
    has: (w) => all.some((p) => [...w].every((c) => p.alphabet.includes(c)) && p.has(w)),
    some: () => all.flatMap((p) => p.some?.() ?? []),
    build: () => {
      const made = all.map((p) => p.build());
      if (made.some((a) => a.type === "tm")) throw new LanguageError("Não sei gerar a união com uma linguagem que precisa de máquina de Turing.");
      if (made.every((a) => a.type === "fa")) return B.smallest(B.either(made));
      return B.either(made.map((a) => (a.type === "pda" ? a : { ...a, type: "pda", transitions: a.transitions.map((t) => ({ ...t, pop: "", push: "" })) })));
    },
  };
}

function parseOne(normalized: string): Parsed {
  let s = normalized;
  if (!s) throw new LanguageError("Escreva uma linguagem.");
  if (s === "∅" || /^\{\s*\}$/.test(s)) throw new LanguageError("A linguagem vazia não tem nenhuma palavra para aceitar.");

  // {what | condition}, or just what, condition
  const braces = s.startsWith("{") && outside(s, /^./) === null && s.endsWith("}");
  if (braces) s = s.slice(1, -1).trim();
  if (!s) throw new LanguageError("Escreva uma linguagem.");
  const bar = outside(s, SEPARATOR);
  // A bar at the very start is that of |w|
  const cut = bar && bar[0] > 0 ? bar : null;
  const what = cut ? s.slice(0, cut[0]).trim() : s;
  const rest = cut ? s.slice(cut[1]).trim() : "";

  // {ab, ba, ε}
  if (braces && !cut && s.split(",").every((w) => /^\s*(?:["']?[A-Za-z0-9]+["']?|ε|λ)\s*$/.test(w)) && !/^[w-z]+$/.test(s)) return finiteSet(s.split(",").map((w) => w.trim()));

  // aⁿbⁿ, n ≥ 1
  const comma = cut ? null : outside(s, /^\s*,\s*/);
  const [shape, limits] = comma ? [s.slice(0, comma[0]), s.slice(comma[1])] : [what, rest];
  if (/\^/.test(shape) && !/\^\{?\(?R/.test(shape)) {
    const blocks = parseBlocks(shape);
    if (blocks) return blocksLanguage(blocks, limits);
  }

  const named = takeAlphabet(s);
  const left = takeAlphabet(what);
  const right = takeAlphabet(rest);
  const given = left.alphabet ?? right.alphabet ?? named.alphabet;
  const nonEmpty = left.nonEmpty || right.nonEmpty;

  // wwᴿ, w ∈ {a,b}*
  const head = (comma && !cut ? shape : what).replace(/\s*(?:∈|pertence\s+a|em\s+\{).*$/i, "").trim();
  const isShape = /^[A-Za-z0-9#$·.\s^{}()]+$/.test(head) && (/\^\{?\(?R/.test(head) || /^([w-z])\s*[A-Za-z0-9#$·.\s]*[w-z]$|^[a-z0-9#$·.]{0,4}[w-z][a-z0-9#$·.]{1,4}$|^[a-z0-9#$·.]{1,4}[w-z]$/.test(head.replace(/\s/g, "")));
  if (isShape && !/^[w-z]$/.test(head) && (braces || cut || comma || /R/.test(head))) {
    const limitsText = comma && !cut ? s.slice(comma[1]) : rest;
    const declared = unique([...limitsText.matchAll(/([a-z](?:\s*,\s*[a-z])*)\s*(?:∈|pertence\s+a|em\s*\{)/g)].flatMap((m) => m[1].split(/\s*,\s*/)));
    const pieces = parsePieces(head, declared);
    if (pieces) {
      const limit = takeAlphabet(limitsText).text.replace(/^[,;e\s]+|[,;\s]+$/g, "");
      const conds: Condition[] = [];
      const names = unique(pieces.flatMap((p) => ("word" in p ? [p.word] : [])));
      // The condition parser calls the word w
      if (limit) conds.push(readCondition(names.length === 1 ? limit.replaceAll(new RegExp(`\\b${names[0]}\\b`, "g"), "w") : limit).condition);
      if (nonEmpty || takeAlphabet(limitsText).nonEmpty) conds.push(NOT_EMPTY());
      if (conds.length && names.length > 1 && limit) throw new LanguageError("Ainda não entendo condições sobre mais de uma palavra.");
      return piecesLanguage(pieces, new Map(names.map((n) => [n, conds])), given ?? takeAlphabet(limitsText).alphabet);
    }
  }

  // Conditions on w
  const name = left.text.match(/^([a-z])$/)?.[1] ?? what.match(/^([a-z])\s*∈/)?.[1];
  const isWord = !!cut && (!!name || left.text === "");
  const text = isWord ? right.text : named.text;
  const ask = name && name !== "w" ? text.replaceAll(new RegExp(`(?<=[|(]\\s*)${name}(?=\\s*[|)])`, "g"), "w") : text;
  const condition = () => {
    const trimmed = ask.replace(/^[,;:\s]+|[,;:\s]+$/g, "");
    const { condition: c, symbols } = readCondition(trimmed || "|w| ≥ 0");
    const alphabet = given ?? usual(symbols);
    const foreign = symbols.find((x) => !alphabet.includes(x));
    if (foreign) throw new LanguageError(`“${foreign}” não está no alfabeto {${alphabet.join(", ")}}.`);
    return conditionLanguage(nonEmpty ? { kind: "and", of: [c, NOT_EMPTY()] } : c, alphabet);
  };
  if (isWord) return condition();

  // In words, or as a regular expression?
  const worded = /[A-Za-zÀ-ÿ]{3,}\s|\s[A-Za-zÀ-ÿ]{3,}|#|\|\s*w\s*\||pal[ií]ndromo/.test(s);
  let complaint: unknown;
  if (worded || braces) {
    try {
      return condition();
    } catch (e) {
      if (!(e instanceof LanguageError) || worded) throw e;
      complaint = e;
    }
  }
  try {
    const a = glushkov(parseRegex(s));
    if (!a.states.length) throw complaint;
    const small = B.smallest(a);
    return { alphabet: unique(small.transitions.map((t) => t.read)).sort(), has: (w) => runToEnd(a, w).status === "accepted", build: () => small };
  } catch (e) {
    throw complaint ?? new LanguageError(`Não entendi “${s.length > 60 ? s.slice(0, 60) + "…" : s}”.`);
  }
}

/** The first words over an alphabet, from the shortest */
export function words(alphabet: string[], count: number): string[] {
  const out = [""];
  for (let i = 0; out.length < count && alphabet.length; i++) for (const c of alphabet) out.push(out[i] + c);
  return out.slice(0, count);
}

/** Words one slip away: a symbol less, twice, or swapped with the next */
const almost = (w: string) =>
  [...w].flatMap((c, i) => [w.slice(0, i) + w.slice(i + 1), w.slice(0, i) + c + w.slice(i), w.slice(0, i) + (w[i + 1] ?? "") + c + w.slice(i + 2)]);

const CHECKED = 400;

export type Kind = "fa" | "pda" | "tm";

const NAMES: Record<Kind, string> = { fa: "autômato finito", pda: "autômato de pilha", tm: "máquina de Turing" };

/**
 * @param want the kind of machine: by default, the simplest one there is for the language.
 * The result says which kinds there are (`kinds`), and why not the others (`why`).
 */
export function understand(src: string, want?: Kind): Language {
  const { alphabet, has, build, some, machine } = parse(src);
  const simplest = build();
  const why: Partial<Record<Kind, string>> = {};
  const makers: Partial<Record<Kind, () => Automaton>> = { [simplest.type]: () => simplest };
  if (simplest.type === "fa") {
    makers.pda = () => B.asPushdown(simplest);
    makers.tm = () => B.asMachine(simplest);
  } else {
    why.fa = `Essa linguagem não é regular: nenhum ${NAMES.fa} a reconhece.`;
    if (simplest.type === "pda") {
      if (machine) makers.tm = machine;
      else why.tm = `Ainda não sei gerar uma ${NAMES.tm} para essa linguagem.`;
    } else why.pda = `Essa linguagem precisa de uma ${NAMES.tm}: não sei gerar um ${NAMES.pda} para ela.`;
  }
  const kind = want ?? simplest.type;
  if (!makers[kind]) throw new LanguageError(why[kind]!);
  const automaton = makers[kind]!();
  // All the short words, some that belong, and some that almost do
  const first = words(alphabet, CHECKED);
  const belonging = unique([...(some?.() ?? []).filter((w) => w.length <= 16), ...first.filter(has).slice(0, 12)]);
  const variants = belonging.slice(0, 30).flatMap(almost);
  const all = unique([...first, ...belonging, ...variants.slice(0, 400)]);
  const accepted: string[] = [];
  const rejected: string[] = [];
  let checked = 0;
  for (const w of all) {
    const belongs = has(w);
    (belongs ? accepted : rejected).push(w);
    const { status } = runToEnd(automaton, w, 3000);
    // Not having decided yet isn't being wrong
    if (status === "limit") continue;
    checked++;
    if ((status === "accepted") !== belongs)
      throw new LanguageError(`Não consegui montar um autômato certo para essa linguagem (errei com “${w || EPS}”). Tente descrevê-la de outro jeito.`);
  }
  const cls = automaton.type === "fa" ? "regular" : automaton.type === "pda" ? "context-free" : "decidable";
  // To show: refused words that resemble accepted ones tell the most
  const alike = new Set(variants);
  return {
    automaton,
    kinds: (["fa", "pda", "tm"] as Kind[]).filter((k) => makers[k]),
    why,
    simplest: simplest.type,
    cls,
    alphabet,
    has,
    checked,
    accepted: accepted.sort((x, y) => x.length - y.length).slice(0, 6),
    rejected: rejected.sort((x, y) => Number(alike.has(y)) - Number(alike.has(x)) || x.length - y.length).slice(0, 6),
  };
}

const EPS = "ε";

