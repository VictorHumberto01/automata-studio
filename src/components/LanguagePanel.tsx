"use client";

import { useEffect, useState } from "react";
import { Check, Wand2, X } from "lucide-react";
import { Kind, Language, LanguageError, understand } from "@/lib/language";
import { useStore } from "@/lib/store";
import { BLANK, EPSILON, TYPE_LABEL } from "@/lib/types";
import { closeModal, showModal } from "./Modal";
import { Badge, Button, cx } from "./ui";

const EXAMPLES = ["{aⁿbⁿ | n ≥ 0}", "termina com ab e tem número par de a's", "{wwᴿ | w ∈ {a,b}*}", "{w ∈ {a,b}* | #a(w) = #b(w)}", "{aⁿbⁿcⁿ | n ≥ 1}"];

type Reading = { language: Language } | { error: string; kinds?: Language["kinds"]; why?: Language["why"] } | null;

const KINDS: { id: Kind | null; label: string }[] = [
  { id: null, label: "Automático" },
  { id: "fa", label: "AFD" },
  { id: "pda", label: "AP" },
  { id: "tm", label: "MT" },
];

function read(src: string, want: Kind | null): Reading {
  if (!src.trim()) return null;
  const wrong = (e: unknown) => {
    if (!(e instanceof LanguageError)) console.warn(e);
    return e instanceof LanguageError ? e.message : "Não consegui gerar o autômato dessa linguagem.";
  };
  let simplest: Language;
  try {
    simplest = understand(src);
  } catch (e) {
    return { error: wrong(e) };
  }
  if (!want || want === simplest.simplest) return { language: simplest };
  try {
    return { language: understand(src, want) };
  } catch (e) {
    return { error: wrong(e), kinds: simplest.kinds, why: simplest.why };
  }
}

/** "A partir da linguagem": in a window over the rest */
export const openLanguage = () => showModal("Novo a partir da linguagem", <LanguagePanel autoFocus onDone={closeModal} />);

/** Write a language, see how it was understood, and get an automaton for it */
export function LanguagePanel({ autoFocus = false, onDone }: { autoFocus?: boolean; onDone?: () => void }) {
  const [src, setSrc] = useState("");
  const [want, setWant] = useState<Kind | null>(null);
  const [reading, setReading] = useState<Reading>(null);
  // What is half written is wrong more often than not: complain only when asked to
  const [insist, setInsist] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setReading(read(src, want)), 180);
    return () => clearTimeout(t);
  }, [src, want]);

  const type = (s: string) => {
    setSrc(s);
    setInsist(false);
  };

  const create = () => {
    // Enter may come before the preview does
    const r = read(src, want);
    setReading(r);
    setInsist(true);
    if (!r || "error" in r) return;
    const { automaton, accepted, rejected } = r.language;
    const empty = automaton.type === "tm" ? BLANK : EPSILON;
    const title = src.trim();
    useStore.getState().openDoc(automaton, title.length > 40 ? `${title.slice(0, 39)}…` : title, {
      batch: [...accepted, ...rejected].map((w) => w || empty).join("\n"),
    });
    onDone?.();
  };

  const language = reading && "language" in reading ? reading.language : null;
  const error = reading && "error" in reading ? reading.error : null;
  // Which kinds this language allows, and why not the others
  const kinds = language?.kinds ?? (reading && "kinds" in reading ? reading.kinds : undefined);
  const why = language?.why ?? (reading && "why" in reading ? reading.why : undefined);

  return (
    <div>
      <div className="flex gap-2">
        <input
          autoFocus={autoFocus}
          className="field"
          style={{ height: 38 }}
          aria-label="Linguagem"
          placeholder="{aⁿbⁿ | n ≥ 0}  ou  termina com ab"
          value={src}
          spellCheck={false}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && create()}
        />
        <Button variant="primary" className="!h-[38px] shrink-0 whitespace-nowrap" icon={<Wand2 size={14} />} onClick={create} disabled={!src.trim()}>
          Gerar autômato
        </Button>
      </div>

      <div role="radiogroup" aria-label="Tipo de autômato" className="mt-2.5 flex items-center gap-2">
        <span className="text-[11px] text-faint">Gerar</span>
        <div className="flex rounded-lg border border-border bg-panel-2 p-0.5">
          {KINDS.map((k) => {
            const off = !!k.id && !!kinds && !kinds.includes(k.id);
            return (
              <button
                key={k.label}
                role="radio"
                aria-checked={want === k.id}
                title={off ? why?.[k.id!] : k.id === null ? "A máquina mais simples que reconhece a linguagem" : undefined}
                className={cx(
                  "rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors",
                  want === k.id ? "bg-elev text-text shadow-sm ring-1 ring-border" : "text-muted hover:text-text",
                  off && "opacity-40"
                )}
                onClick={() => {
                  setWant(k.id);
                  setInsist(false);
                }}
              >
                {k.label}
              </button>
            );
          })}
        </div>
      </div>

      {!src.trim() && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-faint">Exemplos:</span>
          {EXAMPLES.map((e) => (
            <button key={e} className="rounded-md bg-panel-2 px-2 py-0.5 font-mono text-[11px] text-muted hover:text-accent" onClick={() => type(e)}>
              {e}
            </button>
          ))}
        </div>
      )}

      {error && (
        <p role="status" className={cx("mt-2.5 text-[12px]", insist ? "text-bad" : "text-faint")}>
          {error}
        </p>
      )}

      {language && (
        <div role="status" className="animate-pop mt-2.5 space-y-2 text-[12px]">
          <div className="flex flex-wrap items-center gap-2 text-muted">
            <Badge tone="accent">{TYPE_LABEL[language.automaton.type]}</Badge>
            <span>
              {language.automaton.states.length} estado{language.automaton.states.length === 1 ? "" : "s"} · alfabeto {"{"}
              {language.alphabet.join(", ")}
              {"}"} · conferido com {language.checked} palavra{language.checked === 1 ? "" : "s"}
            </span>
          </div>
          <Words tone="ok" label="Aceita" words={language.accepted} />
          <Words tone="bad" label="Rejeita" words={language.rejected} />
        </div>
      )}
    </div>
  );
}

function Words({ tone, label, words }: { tone: "ok" | "bad"; label: string; words: string[] }) {
  if (!words.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className={cx("flex w-16 items-center gap-1 font-medium", tone === "ok" ? "text-ok" : "text-bad")}>
        {tone === "ok" ? <Check size={12} /> : <X size={12} />}
        {label}
      </span>
      {words.map((w) => (
        <span key={w} className="rounded-md bg-panel-2 px-1.5 py-0.5 font-mono text-text">
          {w || EPSILON}
        </span>
      ))}
    </div>
  );
}
