/**
 * Conditions on a word, as people write them: "termina com ab e tem número par de a's", "#a(w) = 2·#b(w)"…
 * Each is turned into something that reads the word symbol by symbol, if a finite automaton can decide it,
 * or into a weight for each symbol, when it takes counting.
 */

import { Expr, LanguageError } from "./linear";

/** Decides a word reading it once; `state` must take a limited number of values */
export interface Reader {
  start: unknown;
  step: (state: never, symbol: string) => unknown;
  ok: (state: never) => boolean;
}

/** Compares the sum of the symbols' weights with zero */
export interface Count {
  weights: Record<string, number>;
  c: number;
  op: "=" | "≠" | "≥";
}

export type Condition =
  | { kind: "reader"; make: (alphabet: string[]) => Reader; test: (w: string) => boolean }
  | { kind: "count"; count: (alphabet: string[]) => Count; test: (w: string) => boolean }
  | { kind: "palindrome"; test: (w: string) => boolean }
  | { kind: "and" | "or"; of: Condition[] }
  | { kind: "not"; of: [Condition] };

export function satisfies(c: Condition, w: string): boolean {
  if (c.kind === "not") return !satisfies(c.of[0], w);
  if ("of" in c) return c.kind === "and" ? c.of.every((x) => satisfies(x, w)) : c.of.some((x) => satisfies(x, w));
  return c.test(w);
}

const reader = <S>(start: S, step: (s: S, c: string) => S, ok: (s: S) => boolean, test: (w: string) => boolean): Condition => ({
  kind: "reader",
  make: () => ({ start, step, ok }) as unknown as Reader,
  test,
});

/** The symbols the condition being read speaks of */
let spoken = new Set<string>();
const note = (x: string) => {
  for (const c of x) spoken.add(c);
  return x;
};

/** The longest end of s that x starts with */
const overlap = (s: string, x: string) => {
  for (let i = Math.max(0, s.length - x.length); ; i++) if (x.startsWith(s.slice(i))) return s.slice(i);
};

const endsWith = (x: string) => (note(x), reader("", (s, c) => overlap(s + c, x), (s) => s === x, (w) => w.endsWith(x)));
const contains = (x: string) => (note(x), reader("", (s, c) => (s === x ? s : overlap(s + c, x)), (s) => s === x, (w) => w.includes(x)));
const startsWith = (x: string) =>
  (note(x), reader<string | null>("", (s, c) => (s === x ? s : s !== null && x.startsWith(s + c) ? s + c : null), (s) => s === x, (w) => w.startsWith(x)));
const equals = (x: string) => (note(x), reader<string | null>("", (s, c) => (s !== null && x.startsWith(s + c) ? s + c : null), (s) => s === x, (w) => w === x));
const only = (xs: string[]) => (note(xs.join("")), reader(true, (s, c) => s && xs.includes(c), (s) => s, (w) => [...w].every((c) => xs.includes(c))));
const position = (k: number, x: string, fromEnd: boolean) =>
  (note(x), fromEnd)
    ? reader("", (s, c) => (s + c).slice(-k), (s) => s.length === k && s[0] === x, (w) => w[w.length - k] === x)
    : reader<number | boolean>(1, (s, c) => (typeof s === "number" ? (s === k ? c === x : s + 1) : s), (s) => s === true, (w) => w[k - 1] === x);
const sameEnds = (same: boolean) =>
  reader<[string, string] | null>(
    null,
    (s, c) => [s?.[0] ?? c, c],
    (s) => !!s && (s[0] === s[1]) === same,
    (w) => !!w && (w[0] === w[w.length - 1]) === same
  );
const alternates = () =>
  reader<string | null>("", (s, c) => (s === null || s === c ? null : c), (s) => s !== null, (w) => !/(.)\1/.test(w));
const binary = (k: number, r: number) => (note("01"), reader<number>(-1, (s, c) => ((s < 0 ? 0 : s) * 2 + Number(c)) % k, (s) => s === r, (w) => !!w && parseInt(w, 2) % k === r));

/** Every x is right after (or right before) y */
const follows = (x: string, y: string) => (
  note(x + y),
  reader<[string, string] | null>(
    // [what must come now, the tail that may still complete an x]
    ["", ""],
    (s, c) => {
      if (!s) return null;
      const [must, tail] = s;
      if (must && must[0] !== c) return null;
      const t = overlap(tail + c, x);
      return [longer(must.slice(1), t === x ? y : ""), t];
    },
    (s) => !!s && !s[0],
    (w) => [...w].every((_, i) => !w.startsWith(x, i) || w.startsWith(y, i + x.length))
  )
);
/** Two things that must come now: one has to begin with the other. If not, neither can, so ask for both */
const longer = (a: string, b: string) => (a.startsWith(b) ? a : b.startsWith(a) ? b : `${a}\0`);
const precedes = (x: string, y: string) => (
  note(x + y),
  reader<string | null>(
    "",
    (s, c) => {
      if (s === null) return null;
      const t = s + c;
      return t.endsWith(x) && !t.slice(0, -x.length).endsWith(y) ? null : t.slice(-(x.length + y.length));
    },
    (s) => s !== null,
    (w) => [...w].every((_, i) => !w.startsWith(x, i) || w.slice(0, i).endsWith(y))
  )
);

/** The total of the weights, or of 1 for every symbol ("*") */
const total = (e: Expr, w: string) => [...w].reduce((n, c) => n + (e.coef[c] ?? 0) + (e.coef["*"] ?? 0), e.c);

function counting(e: Expr, op: "=" | "≠" | "≥"): Condition {
  const compare = (n: number) => (op === "=" ? n === 0 : op === "≠" ? n !== 0 : n >= 0);
  const test = (w: string) => compare(total(e, w));
  const count = (alphabet: string[]): Count => ({ weights: Object.fromEntries(alphabet.map((c) => [c, (e.coef[c] ?? 0) + (e.coef["*"] ?? 0)])), c: e.c, op });
  return { kind: "count", count, test };
}

/** A count in which every symbol pulls to the same side is decided by a finite automaton */
export function countReader({ weights, c, op }: Count): Reader | null {
  const ws = Object.values(weights);
  const sign = ws.some((x) => x < 0) ? -1 : 1;
  if (ws.some((x) => x * sign < 0)) return null;
  // Once past zero there is no coming back
  return {
    start: c * sign,
    step: (s: number, x: string) => Math.min(s + weights[x] * sign, 1),
    ok: (s: number) => (op === "=" ? s === 0 : op === "≠" ? s !== 0 : s * sign >= 0),
  } as unknown as Reader;
}

const modulo = (e: Expr, k: number, r: number): Condition => ({
  kind: "reader",
  make: () =>
    ({ start: e.c % k, step: (s: number, x: string) => (((s + (e.coef[x] ?? 0) + (e.coef["*"] ?? 0)) % k) + k) % k, ok: (s: number) => s === r }) as unknown as Reader,
  test: (w) => ((total(e, w) % k) + k) % k === r,
});

// ── Parsing ──────────────────────────────────────────────────────

const NUMBERS: Record<string, number> = { zero: 0, um: 1, uma: 1, dois: 2, duas: 2, três: 3, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10 };
const ORDINALS: [RegExp, number][] = [
  [/^prim/i, 1],
  [/^seg/i, 2],
  [/^ter/i, 3],
  [/^quart/i, 4],
  [/^quint/i, 5],
  [/^sext/i, 6],
];
const number = (s: string) => NUMBERS[s.toLowerCase()] ?? Number(s);
const ordinal = (s: string) => (/^\d/.test(s) ? parseInt(s) : ORDINALS.find(([r]) => r.test(s))![1]);

const X = `["“'\`]?([A-Za-z0-9#$%&]+?)(?:["”'\`]|['’]s)?(?![A-Za-zÀ-ÿ0-9^_])`; // a word in the alphabet
const S = `["“'\`]?([A-Za-z0-9#$%&])["”\`]?(?:['’]?s)?(?![A-Za-zÀ-ÿ0-9^_])`; // a symbol, maybe in the plural
const NUM = `(\\d+|${Object.keys(NUMBERS).join("|")})`;
const ORD = `(primeir[oa]|segund[oa]|terceir[oa]|quart[oa]|quint[oa]|sext[oa]|\\d+[ºªo°])`;
const A = `(?:(?:a|o|as|os|uma?|cada|todo|toda)\\s+)?`;
const THING = `(?:${A}(?:subcadeias?|substrings?|subpalavras?|sub-?sequências?|sequências?|padrão|palavras?|cadeias?|strings?|prefixo|sufixo|fator|letras?|símbolos?|s[ií]mbolos?|caracter(?:es)?|dígitos?|bits?)\\s+)?`;

type Atom = [RegExp, (m: string[]) => Condition];
const atom = (src: string, make: (m: string[]) => Condition): Atom => [new RegExp(`^(?:${src})`, "i"), make];
const both = (...of: Condition[]): Condition => ({ kind: "and", of });
const not = (c: Condition): Condition => ({ kind: "not", of: [c] });
const sym = (s: string): Expr => ({ c: 0, coef: { [note(s)]: 1 } });
const minus = (a: Expr, b: Expr, k = 1): Expr => {
  const coef = { ...a.coef };
  for (const v in b.coef) coef[v] = (coef[v] ?? 0) - k * b.coef[v];
  return { c: a.c - k * b.c, coef };
};

/** Compares two totals */
function relation(a: Expr, op: string, b: Expr): Condition {
  if (op === "=" || op === "≠") return counting(minus(a, b), op);
  const d = /[<≤]/.test(op) ? minus(b, a) : minus(a, b);
  return counting(/[<>]/.test(op) ? { ...d, c: d.c - 1 } : d, "≥");
}

const HAS = `(?:tem|têm|tenham?|possu(?:i|em|a|am)|cont(?:ém|em|êm|enha|enham)|com|há|existem?|ocorrem?)`;
const VERBS = {
  ends: `(?:termin(?:a|am|e|em|ad[oa]s?)|acab(?:a|am|e|em|ad[oa]s?)|finaliz(?:a|am|e|em|ad[oa]s?)|ends?)\\s+(?:com|em|por|with)`,
  starts: `(?:come(?:ç|c)(?:a|am|e|em|ad[oa]s?)|inici(?:a|am|e|em|ad[oa]s?)|starts?)\\s+(?:com|em|por|with)`,
};
const BEGIN = `(?:come(?:ç|c)(?:a|am|e|em)|inici(?:a|am|e|em))`;
const END = `(?:termin(?:a|am|e|em)|acab(?:a|am|e|em))`;

const ATOMS: Atom[] = [
  atom(`${BEGIN}\\s+e\\s+${END}\\s+(?:com|em|por)\\s+(?:o\\s+mesmo|símbolos?\\s+igua(?:l|is)|a\\s+mesma)(?:\\s+(?:símbolo|letra|caractere|dígito))?`, () => sameEnds(true)),
  atom(`${BEGIN}\\s+e\\s+${END}\\s+(?:com|em|por)\\s+(?:símbolos?|letras?)\\s+(?:diferentes?|distint[oa]s?)`, () => sameEnds(false)),
  atom(`(?:o\\s+)?primeiro\\s+(?:símbolo\\s+)?(?:e|é\\s+igual\\s+ao)\\s+(?:o\\s+)?último(?:\\s+símbolos?)?(?:\\s+(?:são\\s+)?iguais)?`, () => sameEnds(true)),
  atom(`(?:o\\s+)?primeiro\\s+(?:símbolo\\s+)?(?:e|é\\s+diferente\\s+do)\\s+(?:o\\s+)?último(?:\\s+símbolos?)?(?:\\s+(?:são\\s+)?(?:diferentes|distintos))`, () => sameEnds(false)),
  atom(`${BEGIN}\\s+e\\s+${END}\\s+(?:com|em|por)\\s+${THING}${X}`, ([, x]) => both(startsWith(x), endsWith(x))),
  atom(`(?:contains?|${HAS})\\s+(?:a\\s+)?(?:cadeia|subcadeia)\\s+vazia`, () => anything()),
  atom(`${VERBS.ends}\\s+${THING}${X}`, ([, x]) => endsWith(x)),
  atom(`${VERBS.starts}\\s+${THING}${X}`, ([, x]) => startsWith(x)),
  atom(`(?:tem|têm)\\s+(?:o\\s+)?sufixo\\s+${X}`, ([, x]) => endsWith(x)),
  atom(`(?:tem|têm)\\s+(?:o\\s+)?prefixo\\s+${X}`, ([, x]) => startsWith(x)),
  atom(`(?:${HAS}|contains?)\\s+${THING}${X}(?:\\s+como\\s+(?:subcadeia|substring|subpalavra|fator))?`, ([, x]) => contains(x)),
  atom(`${X}\\s+(?:é|e|seja)\\s+(?:uma\\s+)?(?:subcadeia|substring|subpalavra|fator)(?:\\s+de\\s+\\w)?`, ([, x]) => contains(x)),
  atom(`sem\\s+${THING}${X}`, ([, x]) => not(contains(x))),
  // Repeated symbols
  atom(`(?:(?:não|nao)\\s+(?:${HAS})|sem)\\s+(?:dois|duas|2)\\s+${S}\\s+(?:consecutiv|seguid|junt)[oa]s`, ([, x]) => not(contains(x + x))),
  atom(`(?:(?:não|nao)\\s+(?:${HAS})|sem)\\s+(?:dois\\s+|duas\\s+)?(?:símbolos|letras)(?:\\s+iguais)?\\s+(?:iguais\\s+)?(?:consecutiv|seguid|adjacent|junt)[oea]s(?:\\s+iguais)?`, () => alternates()),
  atom(`(?:(?:não|nao)\\s+(?:${HAS})|sem)\\s+${S}\\s+(?:consecutiv|seguid)[oa]s`, ([, x]) => not(contains(x + x))),
  atom(`(?:${HAS})\\s+${NUM}\\s+${S}\\s+(?:consecutiv|seguid|junt)[oa]s`, ([, n, x]) => contains(x.repeat(number(n)))),
  atom(`(?:${HAS}\\s+)?(?:os\\s+)?(?:símbolos|letras|dígitos)\\s+alternad[oa]s|alterna[mn]?(?:do)?(?:\\s+(?:os\\s+)?símbolos)?`, () => alternates()),
  atom(`(?:(?:só|somente|apenas)\\s+(?:${HAS}\\s+)?|(?:${HAS}|formad[oa]s?\\s+(?:só\\s+)?por)\\s+(?:só|somente|apenas)\\s+)${S}`, ([, x]) => only([x])),
  // Neighbours
  atom(`(?:(?:todo|toda|cada)\\s+)${S}\\s+(?:é|e|seja|sempre|vem|deve\\s+ser)?\\s*(?:sempre\\s+)?(?:imediatamente\\s+)?(?:seguid[oa]|sucedid[oa])\\s+(?:imediatamente\\s+)?(?:de|por|d[oa])\\s+(?:pelo\\s+menos\\s+)?${THING}(?:um\\s+)?${X}`, ([, x, y]) => follows(x, y)),
  atom(`(?:(?:todo|toda|cada)\\s+)${S}\\s+(?:é|e|seja|sempre|vem|deve\\s+ser)?\\s*(?:sempre\\s+)?(?:imediatamente\\s+)?(?:precedid[oa]|antecedid[oa])\\s+(?:imediatamente\\s+)?(?:de|por|d[oa])\\s+${THING}(?:um\\s+)?${X}`, ([, x, y]) => precedes(x, y)),
  // Positions
  atom(`(?:o\\s+|a\\s+)?penúltim[oa]\\s+(?:símbolo|letra|dígito|bit|caractere)?\\s*(?:é|e|seja|igual\\s+a|=)\\s+(?:um\\s+)?${X}`, ([, x]) => position(2, x, true)),
  atom(`(?:o\\s+|a\\s+)?antepenúltim[oa]\\s+(?:símbolo|letra|dígito|bit|caractere)?\\s*(?:é|e|seja|=)\\s+(?:um\\s+)?${X}`, ([, x]) => position(3, x, true)),
  atom(`(?:o\\s+|a\\s+)?últim[oa]\\s+(?:símbolo|letra|dígito|bit|caractere)?\\s*(?:é|e|seja|=)\\s+(?:um\\s+)?${X}`, ([, x]) => position(1, x, true)),
  atom(
    `(?:o\\s+|a\\s+)?${ORD}\\s+(?:símbolo|letra|dígito|bit|caractere|último)?\\s*(?:(?:a\\s+partir|a\\s+contar|contando)?\\s*(?:do\\s+fim|do\\s+final|da\\s+direita|de\\s+trás\\s+para\\s+frente)\\s*(?:para\\s+a\\s+esquerda\\s*)?)(?:é|e|seja|=)\\s+(?:um\\s+)?${X}`,
    ([, k, x]) => position(ordinal(k), x, true)
  ),
  atom(`(?:o\\s+|a\\s+)?${ORD}\\s+(?:símbolo|letra|dígito|bit|caractere)?\\s*(?:é|e|seja|=)\\s+(?:um\\s+)?${X}`, ([, k, x]) => position(ordinal(k), x, false)),
  // Binary numbers
  atom(
    `(?:(?:é|são|representam?|seja|como)\\s+)?(?:um\\s+)?(?:(?:números?|valor)\\s+)?(?:binári[oa]s?\\s+|em\\s+binário\\s+)?(?:é\\s+|são\\s+|que\\s+(?:é|são)\\s+)?(?:múltiplos?\\s+de|divisíve(?:l|is)\\s+por)\\s+${NUM}(?:\\s+em\\s+binário)?`,
    ([, k]) => binary(number(k), 0)
  ),
  atom(`(?:é\\s+)?(?:um\\s+)?números?\\s+(?:binári[oa]s?\\s+)(ímpar(?:es)?|par(?:es)?)`, ([, p]) => binary(2, /^p/i.test(p) ? 0 : 1)),
  // Counting, in words
  atom(`(?:(?:${HAS})\\s+)?(?:um\\s+|uma\\s+)?(?:(?:número|numero|quantidade|qtde?\\.?)\\s+)?(ímpar|impar|par)\\s+(?:de\\s+)(?:símbolos?|letras?|caracteres|dígitos)(?![a-z])`, ([, p]) => modulo(ALL, 2, /^p/i.test(p) ? 0 : 1)),
  atom(`(?:(?:${HAS})\\s+)?(?:um\\s+|uma\\s+)?(?:(?:número|numero|quantidade|qtde?\\.?)\\s+)?(ímpar|impar|par)\\s+de\\s+${THING}${S}`, ([, p, x]) => modulo(sym(x), 2, /^p/i.test(p) ? 0 : 1)),
  atom(`(?:(?:${HAS})\\s+)?(?:um\\s+)?(?:número|numero|quantidade)\\s+de\\s+${THING}${S}\\s+(?:múltiplo\\s+de|divisível\\s+por)\\s+${NUM}`, ([, x, k]) => modulo(sym(x), number(k), 0)),
  atom(`(?:(?:${HAS})\\s+)?(?:um\\s+)?(?:número|numero|quantidade)\\s+(?:múltiplo\\s+de|divisível\\s+por)\\s+${NUM}\\s+de\\s+${THING}${S}`, ([, k, x]) => modulo(sym(x), number(k), 0)),
  atom(
    `(?:(?:${HAS})\\s+)?(?:o\\s+|a\\s+)?(?:mesm[oa]|um|uma)?\\s*(?:número|numero|quantidade)(?:\\s+igual)?\\s+de\\s+${S}(?:\\s*,\\s*${S})?\\s+(?:e|quanto)\\s+(?:de\\s+)?${S}`,
    ([, x, y, z]) => (y ? both(relation(sym(x), "=", sym(y)), relation(sym(y), "=", sym(z))) : relation(sym(x), "=", sym(z)))
  ),
  atom(`(?:(?:${HAS})\\s+)?tant[oa]s\\s+${S}\\s+quant[oa]s?\\s+${S}`, ([, x, y]) => relation(sym(x), "=", sym(y))),
  atom(`(?:(?:${HAS})\\s+)?o\\s+(dobro|triplo)\\s+de\\s+${S}\\s+(?:em\\s+relação\\s+a|do\\s+que|que)\\s+(?:de\\s+)?${S}`, ([, k, x, y]) => counting(minus(sym(x), sym(y), /^d/i.test(k) ? 2 : 3), "=")),
  atom(`(?:(?:${HAS})\\s+)?(mais|menos)\\s+${S}\\s+(?:do\\s+)?que\\s+(?:de\\s+)?${S}`, ([, op, x, y]) => relation(sym(x), /^mais/i.test(op) ? ">" : "<", sym(y))),
  ...(
    [
      [`(?:pelo\\s+menos|no\\s+mínimo|ao\\s+menos|at\\s+least)`, "≥"],
      [`(?:no\\s+máximo|at\\s+most)`, "≤"],
      [`(?:mais\\s+de|mais\\s+que)`, ">"],
      [`(?:menos\\s+de|menos\\s+que)`, "<"],
      [`(?:exatamente|exactly)`, "="],
    ] as const
  ).flatMap(([words, op]): Atom[] => [
    atom(`(?:(?:${HAS}|comprimento|tamanho)\\s+)*(?:de\\s+)?${words}\\s+${NUM}\\s+(?:símbolos?|letras?|caracteres?|dígitos?)(?![a-z])`, ([, n]) => relation(ALL, op, constant(number(n)))),
    atom(`(?:(?:${HAS})\\s+)?${words}\\s+${NUM}\\s+(?:ocorrências?\\s+de\\s+)?${S}`, ([, n, x]) => relation(sym(x), op, constant(number(n)))),
    atom(`(?:(?:${HAS}|de)\\s+)?(?:comprimento|tamanho)\\s+(?:de\\s+|é\\s+)?${words}\\s+${NUM}`, ([, n]) => relation(ALL, op, constant(number(n)))),
  ]),
  // Whole words
  atom(`(?:é|são)?\\s*(?:(?:um|uma|uns)\\s+)?(?:cadeias?\\s+|palavras?\\s+)?pal[ií]ndrom[oa]s?`, () => PALINDROME),
  atom(`w\\s*=\\s*w(?:\\^?[({]?R[)}]?|ᴿ)`, () => PALINDROME),
  atom(`w\\s*≠\\s*w(?:\\^?\\{?R\\}?)|não\\s+(?:é|são)\\s+(?:um\\s+)?pal[ií]ndrom[oa]s?`, () => not(PALINDROME)),
  atom(`w\\s*=\\s*(?:ε|λ)|(?:é\\s+)?(?:a\\s+)?(?:cadeia|palavra)\\s+vazia|vazias?`, () => equals("")),
  atom(`w\\s*(?:≠|!=)\\s*(?:ε|λ)|não\\s+(?:é\\s+)?vazias?`, () => not(equals(""))),
  atom(`w\\s*=\\s*${X}`, ([, x]) => equals(x)),
  atom(`w\\s*(?:≠|!=)\\s*${X}`, ([, x]) => not(equals(x))),
  atom(`é\\s+(?:a\\s+)?(?:cadeia|palavra)\\s+${X}`, ([, x]) => equals(x)),
];

const ALL: Expr = { c: 0, coef: { "*": 1 } };
function constant(c: number): Expr {
  return { c, coef: {} };
}
/** Every word contains the empty one */
function anything(): Condition {
  return reader(true, () => true, () => true, () => true);
}
const PALINDROME: Condition = { kind: "palindrome", test: (w) => w === [...w].reverse().join("") };

// ── Counting, in symbols: #a(w) + 1 ≥ 2·#b(w), |w| mod 3 = 1 ─────

const TERM: [RegExp, (m: string[]) => Expr][] = [
  [/^\|\s*w\s*\|_\{?([A-Za-z0-9])\}?/, ([, x]) => sym(x)],
  [/^#_?\{?([A-Za-z0-9])\}?(?:\s*\(\s*w\s*\))?/, ([, x]) => sym(x)],
  [/^[nN]_?\{?([A-Za-z0-9])\}?\s*\(\s*w\s*\)/, ([, x]) => sym(x)],
  [/^\|\s*w\s*\|/, () => ALL],
  [/^(?:o\s+)?(?:comprimento|tamanho)(?:\s+d(?:e\s+w|a\s+(?:cadeia|palavra)))?/i, () => ALL],
  [/^(?:o\s+|a\s+|ao\s+|à\s+)?(?:número|numero|quantidade|qtde?\.?)\s+(?:total\s+)?de\s+(?:símbolos|letras|caracteres)(?![A-Za-z])/i, () => ALL],
  [new RegExp(`^(?:o\\s+|a\\s+|ao\\s+|à\\s+|do\\s+|da\\s+)?(?:número|numero|quantidade|qtde?\\.?)\\s+de\\s+${THING}${S}`, "i"), ([, x]) => sym(x)],
];

const OPS: [RegExp, string][] = [
  [/^(?:≥|>=|=>|(?:é\s+)?maior\s+ou\s+igual\s+(?:a|à|ao)|(?:é\s+)?(?:de\s+)?(?:pelo\s+menos|no\s+mínimo))/i, "≥"],
  [/^(?:≤|<=|(?:é\s+)?menor\s+ou\s+igual\s+(?:a|à|ao)|(?:é\s+)?(?:de\s+)?no\s+máximo)/i, "≤"],
  [/^(?:≠|!=|<>|(?:é\s+|seja\s+)?diferente\s+d[aoe])/i, "≠"],
  [/^(?:>|(?:é\s+|seja\s+)?maior\s+(?:do\s+)?que|(?:é\s+)?maior)/i, ">"],
  [/^(?:<|(?:é\s+|seja\s+)?menor\s+(?:do\s+)?que|(?:é\s+)?menor)/i, "<"],
  [/^(?:==?|(?:é\s+|seja\s+)?igual\s+(?:a|à)(?:o)?|é(?=\s+\d)|exatamente)/i, "="],
];

class Cursor {
  i = 0;
  constructor(public s: string) {}
  rest = () => this.s.slice(this.i);
  space() {
    this.i += this.rest().match(/^\s*/)![0].length;
  }
  take(r: RegExp): RegExpMatchArray | null {
    this.space();
    const m = this.rest().match(r);
    if (m) this.i += m[0].length;
    return m;
  }
}

function sum(c: Cursor): { e: Expr; counts: boolean } | null {
  let e = constant(0);
  let counts = false;
  for (let first = true; ; first = false) {
    const sign = c.take(/^[+\-−]/);
    if (!first && !sign) break;
    const k = c.take(/^(\d+)\s*[·*×]?/);
    let term: Expr | null = null;
    if (!k && c.take(/^o\s+dobro\s+d[ao]?\s*/i)) {
      const t = sum(c);
      if (!t) return null;
      return { e: minus(constant(0), t.e, -2), counts: true };
    }
    for (const [r, make] of TERM) {
      const m = c.take(r);
      if (!m) continue;
      term = make(m);
      counts = true;
      break;
    }
    if (!term && !k) return null;
    const n = (k ? Number(k[1]) : 1) * (sign && sign[0] !== "+" ? -1 : 1);
    e = minus(e, term ?? constant(1), -n);
  }
  return { e, counts };
}

function numeric(c: Cursor): Condition | null {
  const start = c.i;
  const out: Condition[] = [];
  let left = sum(c);
  while (left) {
    let m: RegExpMatchArray | null;
    if ((m = c.take(/^(?:é\s+|seja\s+)?(?:um\s+número\s+)?(ímpar|impar|par)(?![A-Za-zÀ-ÿ])/i))) out.push(modulo(left.e, 2, /^p/i.test(m[1]) ? 0 : 1));
    else if ((m = c.take(new RegExp(`^(?:é\\s+|seja\\s+)?(?:múltiplo\\s+de|divisível\\s+por)\\s+${NUM}`, "i")))) out.push(modulo(left.e, number(m[1]), 0));
    else if ((m = c.take(/^(?:mod|%)\s*(\d+)\s*(?:=|é|≡)\s*(\d+)/i))) out.push(modulo(left.e, Number(m[1]), Number(m[2])));
    else if ((m = c.take(/^≡\s*(\d+)\s*\(?\s*mod\.?\s*(\d+)\s*\)?/i))) out.push(modulo(left.e, Number(m[2]), Number(m[1])));
    else {
      const at = c.i;
      const op = OPS.find(([r]) => c.take(r))?.[1] ?? (/^(?:comprimento|tamanho)/i.test(c.s.slice(start)) && /^\s*(?:de\s+)?\d/.test(c.rest()) && (c.take(/^de\s+/), "=")) ?? null;
      const right = op ? (wordNumber(c) ?? sum(c)) : null;
      if (!op || !right) {
        c.i = at;
        break;
      }
      if (left.counts || right.counts) out.push(relation(left.e, op, right.e));
      left = right;
      continue;
    }
    break;
  }
  if (out.length && out.every(Boolean)) return out.length === 1 ? out[0] : both(...out);
  c.i = start;
  return null;
}

function wordNumber(c: Cursor) {
  const m = c.take(new RegExp(`^(${Object.keys(NUMBERS).join("|")})(?![A-Za-zÀ-ÿ])`, "i"));
  return m && { e: constant(NUMBERS[m[1].toLowerCase()]), counts: false };
}

/** Words that say nothing by themselves */
const FILLER =
  /^(?:(?:(?:todas?|todos?)\s+(?:as|os)\s+|toda\s+|qualquer\s+)?(?:as\s+|os\s+)?(?:palavras?|cadeias?|strings?|sequências?|w(?!\s*[=≠!^]))(?:\s+(?:binárias?))?|(?:o\s+)?conjunto\s+(?:d[aeo]s?)|(?:a\s+)?linguagem\s+(?:d[aeo]s?)?|tal(?:is)?\s+que|onde|em\s+que|cuj[oa]s?|que|quais|(?:formad|compost)[oa]s?\s+por|(?:tem|têm|tenha|possui|possuem|com|de)(?=\s+(?:um\s+|o\s+)?(?:comprimento|tamanho|(?:n[úu]mero|quantidade)\s+(?:total\s+)?de))|ela|elas|é\s+uma\s+(?:palavra|cadeia)|is|that)(?![A-Za-zÀ-ÿ0-9=^|])\s*[,:]?/i;

/** Reads a condition; `symbols` are those it speaks of */
export function readCondition(src: string): { condition: Condition; symbols: string[] } {
  spoken = new Set();
  const condition = parseCondition(src);
  return { condition, symbols: [...spoken] };
}

function parseCondition(src: string): Condition {
  const c = new Cursor(src);
  // For "contém aa ou bb": the last thing said of a word
  let last: ((x: string) => Condition) | null = null;

  const skip = () => {
    while (c.take(FILLER));
    c.space();
  };

  function or(): Condition {
    const of = [and()];
    while ((skip(), c.take(/^(?:ou|or|∨|\|\|)(?![A-Za-zÀ-ÿ])|^∨/i))) of.push(and());
    return of.length === 1 ? of[0] : { kind: "or", of };
  }

  function and(): Condition {
    const of = [unary()];
    while ((skip(), c.take(/^(?:,\s*)?(?:mas\s+também|mas|porém|e|and|∧|&&|,|;)(?![A-Za-zÀ-ÿ])/i))) of.push(unary());
    return of.length === 1 ? of[0] : { kind: "and", of };
  }

  function unary(): Condition {
    skip();
    const whole = longest();
    if (whole) return whole;
    if (c.take(/^(?:não|nao|not|¬|!)(?![=A-Za-zÀ-ÿ])/i)) return not(unary());
    if (c.take(/^\(/)) {
      const r = or();
      if (!c.take(/^\)/)) throw new LanguageError("Falta fechar um parêntese.");
      return r;
    }
    const literal = last && c.take(new RegExp(`^${THING}${X}`, "i"));
    if (literal) return last!(literal[1]);
    const rest = c.rest().trim();
    throw new LanguageError(rest ? `Não entendi “${rest.length > 60 ? rest.slice(0, 60) + "…" : rest}”.` : "A descrição ficou pela metade.");
  }

  /** Of all that could be read here, what takes the most text */
  function longest(): Condition | null {
    c.space();
    const start = c.i;
    let best: { end: number; make: () => Condition } | null = null;
    const before = new Set(spoken);
    const n = numeric(c);
    const counted = spoken;
    spoken = before;
    if (n) best = { end: c.i, make: () => ((spoken = counted), n) };
    c.i = start;
    const rest = c.rest();
    for (const [r, make] of ATOMS) {
      const m = rest.match(r);
      if (m?.[0] && (!best || start + m[0].length > best.end))
        best = {
          end: start + m[0].length,
          make: () => {
            const args = [...m];
            last = args.length === 2 ? (x) => make([m[0], x]) : null;
            return make(args);
          },
        };
    }
    if (!best) return null;
    c.i = best.end;
    return best.make();
  }

  const r = or();
  skip();
  c.take(/^[.;]/);
  c.space();
  if (c.rest()) throw new LanguageError(`Não entendi “${c.rest().slice(0, 60)}”.`);
  return r;
}
