"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  HelpCircle,
  Info,
  Play,
  Plus,
  SkipBack,
  SkipForward,
  Square,
  StepForward,
  Trash2,
} from "lucide-react";
import {
  INCONCLUSIVE_MESSAGE,
  NONE_MESSAGE,
  PCP_EXAMPLES,
  Pair,
  PcpExample,
  PcpMode,
  SearchResult,
  formatNotebookText,
  mapMpcpSolution,
  mpcpToPcp,
  replaySteps,
  searchSolutionAsync,
  validate,
  verifySolution,
} from "@/lib/pcp";
import { ReductionDoc, useStore } from "@/lib/store";
import { Domino, HighlightedString } from "./Domino";
import { Badge, Button, cx } from "./ui";

const EXAM_QA: { q: string; a: string }[] = [
  {
    q: "O problema possui solução?",
    a: "Depende da instância, e não existe algoritmo que decida isso em geral (PCP é indecidível). É RE: se há solução, uma busca sistemática a encontra.",
  },
  {
    q: "É possível provar que não existe solução?",
    a: "Em instâncias particulares sim (ex.: pares (a,b), ou um argumento de tamanho). No caso geral não há método.",
  },
  {
    q: "O que significa não haver redução de P1 para P2?",
    a: "Que P1 não é mais fácil que P2 pela redução. Por exemplo, se P1 não é RE e P2 é RE, não pode existir redução de P1 para P2. A seta vai do problema difícil conhecido para o novo.",
  },
];

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function ReductionView({ doc }: { doc: ReductionDoc }) {
  const { patchReduction, openReduction, showToast } = useStore.getState();

  const [conversionOpen, setConversionOpen] = useState(false);
  const [convStep, setConvStep] = useState<1 | 2 | 3>(1);
  const [searching, setSearching] = useState(false);
  const [searchState, setSearchState] = useState<{ key: string; result: SearchResult } | null>(null);
  const [replayOpen, setReplayOpen] = useState(false);
  const [replayIndex, setReplayIndex] = useState(0);

  const abortRef = useRef<AbortController | null>(null);

  const indexBase: 0 | 1 = doc.derived ? 0 : 1;

  const instanceKey = useMemo(
    () => JSON.stringify({ mode: doc.mode, derived: !!doc.derived, pairs: doc.pairs }),
    [doc.mode, doc.derived, doc.pairs]
  );

  // Abort in-flight search and reset transient search/replay state whenever the instance changes or unmounts
  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setSearching(false);
    setSearchState(null);
    setReplayOpen(false);
    setReplayIndex(0);

    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [instanceKey]);

  const validation = useMemo(
    () => validate(doc.pairs, { allowReserved: !!doc.derived, indexBase }),
    [doc.pairs, doc.derived, indexBase]
  );

  const errorMap = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const err of validation.errors) {
      if (err.side === "top" || err.side === "bottom") {
        map.set(`${err.index}:${err.side}`, true);
      }
    }
    return map;
  }, [validation.errors]);

  const canConvert = !doc.derived && doc.mode === "mpcp" && validation.valid;

  const derivedResult = useMemo(() => {
    if (!canConvert) return null;
    try {
      return mpcpToPcp(doc.pairs);
    } catch {
      return null;
    }
  }, [canConvert, doc.pairs]);

  const searchResult = searchState?.key === instanceKey ? searchState.result : null;

  const replayStepList = useMemo(() => {
    if (searchResult?.status !== "found" || !searchResult.sequence) return [];
    return replaySteps(doc.pairs, searchResult.sequence, indexBase);
  }, [searchResult, doc.pairs, indexBase]);

  const mappedComparison = useMemo(() => {
    if (!canConvert || !derivedResult || searchResult?.status !== "found" || !searchResult.sequence) {
      return null;
    }
    const mappedSeq = mapMpcpSolution(searchResult.sequence, doc.pairs.length);
    const verified = verifySolution(derivedResult.pairs, mappedSeq, 0);
    return { mappedSeq, verified };
  }, [canConvert, derivedResult, searchResult, doc.pairs.length]);

  const updatePairs = (nextPairs: Pair[]) => {
    patchReduction(doc.id, { pairs: nextPairs });
  };

  const setPairField = (i: number, side: "top" | "bottom", value: string) => {
    const next = doc.pairs.map((p, idx) => (idx === i ? { ...p, [side]: value } : p));
    updatePairs(next);
  };

  const addPair = () => {
    updatePairs([...doc.pairs, { top: "", bottom: "" }]);
  };

  const removePair = (i: number) => {
    updatePairs(doc.pairs.filter((_, idx) => idx !== i));
  };

  const movePair = (i: number, delta: -1 | 1) => {
    const target = i + delta;
    if (target < 0 || target >= doc.pairs.length) return;
    const next = [...doc.pairs];
    [next[i], next[target]] = [next[target], next[i]];
    updatePairs(next);
  };

  const setMode = (mode: PcpMode) => {
    if (doc.derived || doc.mode === mode) return;
    patchReduction(doc.id, { mode });
    if (mode !== "mpcp") setConversionOpen(false);
  };

  const loadExample = (ex: PcpExample) => {
    abortRef.current?.abort();
    abortRef.current = null;
    setConversionOpen(false);
    setConvStep(1);
    patchReduction(doc.id, {
      title: `Exemplo ${ex.id} — ${ex.title}`,
      mode: ex.mode,
      pairs: ex.pairs.map((p) => ({ ...p })),
      derived: false,
    });
  };

  const runSearch = async () => {
    if (!validation.valid) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    const keyAtStart = instanceKey;
    const pairsSnapshot = doc.pairs.map((p) => ({ ...p }));
    setSearching(true);
    setSearchState(null);
    setReplayOpen(false);
    setReplayIndex(0);

    try {
      const result = await searchSolutionAsync(
        pairsSnapshot,
        doc.derived
          ? {
              mode: doc.mode,
              maxDepth: 24,
              maxOverhang: 90,
              indexBase: 0,
              signal: ctrl.signal,
            }
          : {
              mode: doc.mode,
              indexBase: 1,
              signal: ctrl.signal,
            }
      );
      if (ctrl.signal.aborted) return;
      setSearchState({ key: keyAtStart, result });
      setSearching(false);
    } catch (err) {
      if ((err as Error)?.name === "AbortError" || ctrl.signal.aborted) {
        setSearching(false);
        return;
      }
      setSearching(false);
      showToast((err as Error).message || "Erro ao buscar solução", "error");
    }
  };

  const cancelSearch = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setSearching(false);
  };

  const openAsPcp = () => {
    if (!derivedResult) return;
    openReduction({
      title: `${doc.title} · PCP`,
      mode: "pcp",
      pairs: derivedResult.pairs.map((p) => ({ ...p })),
      derived: true,
    });
    showToast("Instância PCP aberta em nova aba", "ok");
  };

  const copyNotebook = async () => {
    if (!canConvert) return;
    const text = formatNotebookText(doc.pairs);
    const ok = await copyText(text);
    if (ok) showToast("Copiado para o caderno", "ok");
    else showToast("Não foi possível copiar para a área de transferência", "error");
  };

  const activeReplayStep = replayStepList.length > 0 ? replayStepList[Math.min(replayIndex, replayStepList.length - 1)] : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-bg lg:flex-row lg:overflow-hidden">
      {/* Main workspace */}
      <main className="min-w-0 flex-1 p-5 md:p-6 lg:overflow-y-auto">
        <div className="mx-auto max-w-4xl space-y-5">
          {/* 1. Header bar */}
          <section className="rounded-2xl border border-border bg-panel p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-[17px] font-bold tracking-tight text-text">{doc.title}</h1>
                {doc.derived ? (
                  <Badge tone="ok">PCP derivado (0..k+1)</Badge>
                ) : doc.mode === "mpcp" ? (
                  <Badge tone="accent">MPCP</Badge>
                ) : (
                  <Badge tone="neutral">PCP</Badge>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="radiogroup"
                  aria-label="Modo do problema"
                  className="inline-flex rounded-lg border border-border bg-panel-2 p-0.5"
                >
                  {(
                    [
                      ["mpcp", "MPCP", "Modo MPCP (início fixo no par 1)"],
                      ["pcp", "PCP", "Modo PCP (qualquer par pode iniciar)"],
                    ] as const
                  ).map(([m, label, aria]) => {
                    const active = doc.mode === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        aria-label={aria}
                        disabled={!!doc.derived}
                        onClick={() => setMode(m)}
                        className={cx(
                          "rounded-md px-3 py-1 text-[12px] font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50",
                          active
                            ? "bg-elev text-text shadow-sm ring-1 ring-border"
                            : "text-muted hover:text-text"
                        )}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                {doc.derived && (
                  <span className="text-[11px] font-medium text-muted">Instância derivada (0..k+1)</span>
                )}
              </div>
            </div>

            {/* Quick examples bar */}
            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
              <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-faint">Exemplos:</span>
              {PCP_EXAMPLES.map((ex) => (
                <Button
                  key={ex.id}
                  type="button"
                  size="sm"
                  variant="secondary"
                  aria-label={`Exemplo ${ex.id} — ${ex.title}`}
                  title={`${ex.title}: ${ex.description}`}
                  onClick={() => loadExample(ex)}
                >
                  <span>Exemplo {ex.id}</span>
                  <span className="font-mono text-[10px] text-muted">{ex.mode.toUpperCase()}</span>
                </Button>
              ))}
            </div>
          </section>

          {/* 2. Pair editor */}
          <section className="rounded-2xl border border-border bg-panel p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-faint">Editor de pares</h2>
              <span className="text-[11px] text-muted">
                {doc.derived
                  ? "Índices 0..k+1 (contém * e $ da construção)"
                  : doc.mode === "mpcp"
                  ? "Par 1 é o início obrigatório no MPCP · símbolos reservados: * e $"
                  : "Qualquer par pode iniciar no PCP · símbolos reservados: * e $"}
              </span>
            </div>

            {doc.derived && (
              <div className="mb-3 flex items-start gap-2 rounded-xl border border-accent/30 bg-accent-soft px-3 py-2 text-[12px] text-text select-text">
                <Info size={15} className="mt-0.5 shrink-0 text-accent" />
                <span>
                  Esta instância é um PCP derivado de um MPCP (pares 0..k+1). Contém os símbolos reservados{" "}
                  <span className="font-mono font-bold">*</span> e <span className="font-mono font-bold">$</span> e não
                  deve ser reconvertida.
                </span>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-border text-[11px] font-semibold uppercase tracking-wider text-faint">
                    <th className="w-20 py-2 pr-2">Índice</th>
                    <th className="py-2 pr-2">{doc.derived ? "Topo (yᵢ)" : "Topo (wᵢ)"}</th>
                    <th className="py-2 pr-2">{doc.derived ? "Base (zᵢ)" : "Base (xᵢ)"}</th>
                    <th className="w-28 py-2 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {doc.pairs.map((pair, i) => {
                    const num = i + indexBase;
                    const topInvalid = errorMap.has(`${i}:top`);
                    const bottomInvalid = errorMap.has(`${i}:bottom`);
                    return (
                      <tr key={i}>
                        <td className="py-2 pr-2 align-middle">
                          <div className="flex items-center gap-1.5">
                            <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-panel-2 px-1.5 font-mono text-[11px] font-bold text-text">
                              {num}
                            </span>
                            {!doc.derived && doc.mode === "mpcp" && i === 0 && (
                              <Badge tone="accent">início</Badge>
                            )}
                            {doc.derived && i === 0 && <Badge tone="accent">0</Badge>}
                            {doc.derived && i === doc.pairs.length - 1 && doc.pairs.length > 1 && (
                              <Badge tone="ok">k+1</Badge>
                            )}
                          </div>
                        </td>
                        <td className="py-2 pr-2 align-middle">
                          <input
                            type="text"
                            value={pair.top}
                            onChange={(e) => setPairField(i, "top", e.target.value)}
                            aria-label={`Topo do par ${num}`}
                            placeholder="ex.: 10111"
                            className={cx("field", topInvalid && "!border-bad")}
                          />
                        </td>
                        <td className="py-2 pr-2 align-middle">
                          <input
                            type="text"
                            value={pair.bottom}
                            onChange={(e) => setPairField(i, "bottom", e.target.value)}
                            aria-label={`Base do par ${num}`}
                            placeholder="ex.: 10"
                            className={cx("field", bottomInvalid && "!border-bad")}
                          />
                        </td>
                        <td className="py-2 text-right align-middle">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              aria-label={`Subir par ${num}`}
                              title={`Subir par ${num}`}
                              disabled={i === 0}
                              onClick={() => movePair(i, -1)}
                              className="grid h-7 w-7 place-items-center rounded-lg border border-border bg-panel-2 text-muted transition-colors hover:border-border-strong hover:text-text disabled:pointer-events-none disabled:opacity-35"
                            >
                              <ArrowUp size={13} />
                            </button>
                            <button
                              type="button"
                              aria-label={`Descer par ${num}`}
                              title={`Descer par ${num}`}
                              disabled={i === doc.pairs.length - 1}
                              onClick={() => movePair(i, 1)}
                              className="grid h-7 w-7 place-items-center rounded-lg border border-border bg-panel-2 text-muted transition-colors hover:border-border-strong hover:text-text disabled:pointer-events-none disabled:opacity-35"
                            >
                              <ArrowDown size={13} />
                            </button>
                            <button
                              type="button"
                              aria-label={`Remover par ${num}`}
                              title={`Remover par ${num}`}
                              onClick={() => removePair(i)}
                              className="grid h-7 w-7 place-items-center rounded-lg border border-border bg-panel-2 text-bad transition-colors hover:bg-bad-soft"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                icon={<Plus size={13} />}
                aria-label="Adicionar par"
                onClick={addPair}
              >
                Adicionar par
              </Button>
              <span className="text-[11px] text-faint">
                {doc.pairs.length} {doc.pairs.length === 1 ? "par" : "pares"}
              </span>
            </div>

            {!validation.valid && (
              <div
                role="alert"
                className="mt-3 space-y-1 rounded-xl border border-bad/40 bg-bad-soft px-3.5 py-2.5 text-[12px] text-bad select-text"
              >
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertCircle size={14} />
                  <span>Corrija os erros abaixo:</span>
                </div>
                <ul className="list-disc space-y-0.5 pl-5">
                  {validation.errors.map((err, idx) => (
                    <li key={idx}>{err.message}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* 3. Dominoes visualization */}
          <section className="rounded-2xl border border-border bg-panel p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-faint">Visualização em dominós</h2>
              <span className="text-[11px] text-muted">
                {doc.derived
                  ? "Destaque para abertura (0), fechamento (k+1) e símbolos * / $"
                  : doc.mode === "mpcp"
                  ? "Par 1 destacado como início fixo do MPCP"
                  : "Modo PCP: qualquer par pode abrir a sequência"}
              </span>
            </div>
            {doc.pairs.length === 0 ? (
              <p className="text-[12px] text-muted">Nenhum par na instância.</p>
            ) : (
              <div className="flex gap-3 overflow-x-auto pb-2 pt-1">
                {doc.pairs.map((pair, i) => {
                  const num = i + indexBase;
                  let tone: "default" | "accent" | "ok" | "warn" = "default";
                  let tag: string | undefined;
                  if (doc.derived) {
                    if (i === 0) {
                      tone = "accent";
                      tag = "abertura";
                    } else if (i === doc.pairs.length - 1 && doc.pairs.length > 1) {
                      tone = "ok";
                      tag = "fechamento";
                    }
                  } else if (doc.mode === "mpcp" && i === 0) {
                    tone = "accent";
                    tag = "início fixo";
                  }
                  return (
                    <Domino
                      key={i}
                      pair={pair}
                      index={num}
                      tone={tone}
                      tag={tag}
                      highlightSpecial={!!doc.derived}
                    />
                  );
                })}
              </div>
            )}
          </section>

          {/* 4. Conversion MPCP -> PCP */}
          <section className="rounded-2xl border border-border bg-panel p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[11px] font-semibold uppercase tracking-wider text-faint">
                  Redução MPCP → PCP (Hopcroft–Motwani–Ullman)
                </h2>
                {doc.derived ? (
                  <p className="mt-1 text-[12px] text-muted">
                    Esta aba já é uma instância PCP derivada (0..k+1) e não deve ser reconvertida.
                  </p>
                ) : doc.mode === "pcp" ? (
                  <p className="mt-1 text-[12px] text-muted">
                    Selecione o modo MPCP para aplicar a redução MPCP → PCP.
                  </p>
                ) : !validation.valid ? (
                  <p className="mt-1 text-[12px] text-muted">
                    Corrija os erros de validação para habilitar a conversão.
                  </p>
                ) : (
                  <p className="mt-1 text-[12px] text-muted">
                    Transforme {doc.pairs.length === 1 ? "o par" : `os ${doc.pairs.length} pares`} do MPCP em {doc.pairs.length + 2} pares do PCP em 3 etapas.
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="primary"
                  icon={<ArrowRightLeft size={14} />}
                  disabled={!canConvert}
                  aria-label="Converter para PCP"
                  onClick={() => {
                    setConversionOpen(true);
                    setConvStep(1);
                  }}
                >
                  Converter para PCP
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  icon={<Copy size={13} />}
                  disabled={!canConvert}
                  aria-label="Copiar para o caderno"
                  onClick={copyNotebook}
                >
                  Copiar para o caderno
                </Button>
              </div>
            </div>

            {conversionOpen && derivedResult && (
              <div className="mt-4 space-y-4 border-t border-border pt-4">
                {/* Step selector */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Etapas da conversão">
                    {(
                      [
                        [1, "1. yᵢ e zᵢ", "Etapa 1: construir y_i e z_i"],
                        [2, "2. Pares 0 e k+1", "Etapa 2: pares 0 e k+1"],
                        [
                          3,
                          `3. Lista final (${derivedResult.pairs.length})`,
                          `Etapa 3: lista final de ${derivedResult.pairs.length} pares`,
                        ],
                      ] as const
                    ).map(([stepNum, label, aria]) => (
                      <button
                        key={stepNum}
                        type="button"
                        role="tab"
                        aria-selected={convStep === stepNum}
                        aria-label={aria}
                        onClick={() => setConvStep(stepNum)}
                        className={cx(
                          "rounded-lg border px-3 py-1.5 text-[12px] font-semibold transition-colors",
                          convStep === stepNum
                            ? "border-accent bg-accent-soft text-accent"
                            : "border-border bg-panel-2 text-muted hover:border-border-strong hover:text-text"
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      icon={<ChevronLeft size={13} />}
                      disabled={convStep === 1}
                      aria-label="Etapa anterior"
                      onClick={() => setConvStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3) : s))}
                    >
                      Etapa anterior
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={convStep === 3}
                      aria-label="Próxima etapa"
                      onClick={() => setConvStep((s) => (s < 3 ? ((s + 1) as 1 | 2 | 3) : s))}
                    >
                      <span>Próxima etapa</span>
                      <ChevronRight size={13} />
                    </Button>
                  </div>
                </div>

                {/* Step 1 */}
                {convStep === 1 && (
                  <div className="space-y-3 rounded-xl border border-border bg-panel-2 p-3.5 select-text">
                    <p className="text-[12px] leading-relaxed text-muted">
                      Para cada par <span className="font-mono text-text">(wᵢ, xᵢ)</span>, construímos{" "}
                      <span className="font-mono font-semibold text-text">yᵢ</span> inserindo{" "}
                      <span className="rounded bg-warn-soft px-1 font-mono font-bold text-warn">*</span>{" "}
                      <strong>depois</strong> de cada símbolo de <span className="font-mono text-text">wᵢ</span>, e{" "}
                      <span className="font-mono font-semibold text-text">zᵢ</span> inserindo{" "}
                      <span className="rounded bg-warn-soft px-1 font-mono font-bold text-warn">*</span>{" "}
                      <strong>antes</strong> de cada símbolo de <span className="font-mono text-text">xᵢ</span>.
                    </p>

                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-left text-[13px]">
                        <thead>
                          <tr className="border-b border-border text-[11px] font-semibold uppercase tracking-wider text-faint">
                            <th className="py-1.5 pr-3">Par</th>
                            <th className="py-1.5 pr-3">wᵢ → yᵢ (* depois)</th>
                            <th className="py-1.5">xᵢ → zᵢ (* antes)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {doc.pairs.map((p, i) => (
                            <tr key={i}>
                              <td className="py-2 pr-3 font-mono text-[12px] font-bold text-muted">{i + 1}</td>
                              <td className="py-2 pr-3 whitespace-nowrap">
                                <span className="font-mono text-muted">{p.top}</span>
                                <span className="mx-2 text-faint">→</span>
                                <HighlightedString value={derivedResult.y[i]} highlightSpecial />
                              </td>
                              <td className="py-2 whitespace-nowrap">
                                <span className="font-mono text-muted">{p.bottom}</span>
                                <span className="mx-2 text-faint">→</span>
                                <HighlightedString value={derivedResult.z[i]} highlightSpecial />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Step 2 */}
                {convStep === 2 && (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 select-text">
                    <div className="flex flex-col gap-3 rounded-xl border border-accent/40 bg-panel-2 p-3.5">
                      <div className="text-[12px] font-semibold text-text">
                        Par 0 = <span className="font-mono">(*y₁, z₁)</span>
                      </div>
                      <div className="overflow-x-auto pb-1">
                        <Domino
                          pair={derivedResult.pairs[0]}
                          index={0}
                          tone="accent"
                          tag="abertura"
                          highlightSpecial
                        />
                      </div>
                      <p className="text-[12px] leading-relaxed text-muted">
                        Único par que pode abrir uma solução, pois tanto o topo (<span className="font-mono">*y₁</span>)
                        quanto a base (<span className="font-mono">z₁</span>) começam com{" "}
                        <span className="font-mono font-bold text-warn">*</span>.
                      </p>
                    </div>

                    <div className="flex flex-col gap-3 rounded-xl border border-ok/40 bg-panel-2 p-3.5">
                      <div className="text-[12px] font-semibold text-text">
                        Par {doc.pairs.length + 1} = <span className="font-mono">($, *$)</span>
                      </div>
                      <div className="overflow-x-auto pb-1">
                        <Domino
                          pair={derivedResult.pairs[derivedResult.pairs.length - 1]}
                          index={doc.pairs.length + 1}
                          tone="ok"
                          tag="fechamento"
                          highlightSpecial
                        />
                      </div>
                      <p className="text-[12px] leading-relaxed text-muted">
                        Único par que fecha a solução: o <span className="font-mono font-bold text-ok">$</span> no topo
                        combina com <span className="font-mono font-bold text-warn">*</span>
                        <span className="font-mono font-bold text-ok">$</span> na base, absorvendo o{" "}
                        <span className="font-mono font-bold text-warn">*</span> extra deixado no fim do topo.
                      </p>
                    </div>
                  </div>
                )}

                {/* Step 3 */}
                {convStep === 3 && (
                  <div className="space-y-3 rounded-xl border border-border bg-panel-2 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[12px] font-semibold text-text select-text">
                        Lista final do PCP derivado ({derivedResult.pairs.length} pares, índices 0..{doc.pairs.length + 1})
                      </div>
                    </div>
                    <div className="flex gap-3 overflow-x-auto pb-2 pt-1">
                      {derivedResult.pairs.map((p, idx) => (
                        <Domino
                          key={idx}
                          pair={p}
                          index={idx}
                          highlightSpecial
                          tone={idx === 0 ? "accent" : idx === derivedResult.pairs.length - 1 ? "ok" : "default"}
                          tag={
                            idx === 0
                              ? "abertura"
                              : idx === derivedResult.pairs.length - 1
                              ? "fechamento"
                              : undefined
                          }
                        />
                      ))}
                    </div>
                  </div>
                )}

                {/* Conversion actions */}
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    icon={<ExternalLink size={13} />}
                    aria-label="Abrir como PCP"
                    onClick={openAsPcp}
                  >
                    Abrir como PCP
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    icon={<Copy size={13} />}
                    aria-label="Copiar construção para o caderno"
                    onClick={copyNotebook}
                  >
                    Copiar para o caderno
                  </Button>
                </div>

                {/* Why it works */}
                <div className="rounded-xl border border-border bg-panel-2 p-3.5 select-text">
                  <div className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-text">
                    <HelpCircle size={14} className="text-accent" />
                    <span>Por que funciona</span>
                  </div>
                  <ul className="list-disc space-y-1.5 pl-5 text-[12px] leading-relaxed text-muted">
                    <li>
                      <strong className="text-text">Abertura única no par 0:</strong> os asteriscos intercalados forçam
                      qualquer solução a começar no par <span className="font-mono text-text">0</span> (único cujo topo
                      e base começam com <span className="font-mono text-warn">*</span>) e impedem que o par{" "}
                      <span className="font-mono text-text">0</span> reapareça no meio dela, antes do fechamento, pois geraria{" "}
                      <span className="font-mono text-warn">**</span> no topo.
                    </li>
                    <li>
                      <strong className="text-text">Fechamento único no par k+1:</strong> com os pares{" "}
                      <span className="font-mono text-text">0..k</span>, o topo sempre termina com um{" "}
                      <span className="font-mono text-warn">*</span> à frente da base; somente o par{" "}
                      <span className="font-mono text-text">k+1</span> (<span className="font-mono">$</span> /{" "}
                      <span className="font-mono">*$</span>) compensa esse{" "}
                      <span className="font-mono text-warn">*</span> extra e encerra a solução.
                    </li>
                    <li>
                      <strong className="text-text">Ida (MPCP → PCP):</strong> se{" "}
                      <span className="font-mono text-text">[1, i₂, …, iₘ]</span> é solução no MPCP, então{" "}
                      <span className="font-mono text-text">[0, i₂, …, iₘ, k+1]</span> é solução no PCP derivado.
                    </li>
                    <li>
                      <strong className="text-text">Volta (PCP → MPCP):</strong> se{" "}
                      <span className="font-mono text-text">[0, i₂, …, iₘ, k+1]</span> é solução no PCP derivado, ao
                      remover <span className="font-mono text-text">k+1</span> do fim e trocar{" "}
                      <span className="font-mono text-text">0</span> por <span className="font-mono text-text">1</span>,
                      obtemos a solução <span className="font-mono text-text">[1, i₂, …, iₘ]</span> no MPCP.
                    </li>
                  </ul>
                </div>
              </div>
            )}
          </section>

          {/* 5. Solver + step-by-step replay */}
          <section className="rounded-2xl border border-border bg-panel p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[11px] font-semibold uppercase tracking-wider text-faint">
                  Solucionador (busca em largura limitada)
                </h2>
                <p className="mt-1 text-[12px] text-muted">
                  Procura uma sequência mais curta que iguale topo e base dentro dos limites de profundidade e nós.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="primary"
                  icon={<Play size={13} />}
                  disabled={!validation.valid || searching}
                  aria-label="Buscar solução"
                  onClick={runSearch}
                >
                  {searching ? "Buscando…" : "Buscar solução"}
                </Button>
                {searching && (
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    icon={<Square size={12} />}
                    aria-label="Cancelar busca"
                    onClick={cancelSearch}
                  >
                    Cancelar
                  </Button>
                )}
              </div>
            </div>

            {searchResult && (
              <div className="mt-4 space-y-4">
                {searchResult.status === "found" && searchResult.sequence && (
                  <div className="rounded-xl border border-ok/40 bg-ok-soft p-3.5 select-text">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 size={16} className="text-ok" />
                        <span className="text-[13px] font-semibold text-text">Solução encontrada</span>
                        <Badge tone="ok">{plural(searchResult.sequence.length, "passo", "passos")}</Badge>
                      </div>
                      <span className="font-mono text-[11px] text-muted">{plural(searchResult.nodes, "nó explorado", "nós explorados")}</span>
                    </div>

                    <div className="mt-3 space-y-1.5 text-[13px]">
                      <div>
                        <span className="text-muted">Sequência: </span>
                        <span className="font-mono font-semibold text-text">
                          {searchResult.sequence.join(", ")}
                        </span>
                      </div>
                      <div className="break-all">
                        <span className="text-muted">String resultante: </span>
                        <HighlightedString
                          value={searchResult.string ?? ""}
                          highlightSpecial={!!doc.derived}
                          className="font-semibold text-text"
                        />
                      </div>
                    </div>

                    <div className="mt-3">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        icon={<StepForward size={13} />}
                        aria-expanded={replayOpen}
                        aria-label="Reproduzir passo a passo"
                        onClick={() => {
                          setReplayOpen((open) => {
                            if (!open) setReplayIndex(0);
                            return !open;
                          });
                        }}
                      >
                        Reproduzir passo a passo
                      </Button>
                    </div>
                  </div>
                )}

                {searchResult.status === "none" && (
                  <div
                    role="status"
                    className="rounded-xl border border-bad/40 bg-bad-soft p-3.5 select-text"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge tone="bad">Sem solução</Badge>
                      <span className="font-mono text-[11px] text-muted">{plural(searchResult.nodes, "nó explorado", "nós explorados")}</span>
                    </div>
                    <p className="mt-2 text-[13px] text-bad">{NONE_MESSAGE}</p>
                  </div>
                )}

                {searchResult.status === "inconclusive" && (
                  <div
                    role="status"
                    className="rounded-xl border border-warn/40 bg-warn-soft p-3.5 select-text"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge tone="warn">Inconclusivo</Badge>
                      <span className="font-mono text-[11px] text-muted">{plural(searchResult.nodes, "nó explorado", "nós explorados")}</span>
                    </div>
                    <p className="mt-2 text-[13px] leading-relaxed text-text">{INCONCLUSIVE_MESSAGE}</p>
                  </div>
                )}

                {/* Step-by-step replay */}
                {replayOpen && activeReplayStep && (
                  <div className="space-y-3 rounded-xl border border-border bg-panel-2 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[12px] font-semibold text-text">
                          Passo {activeReplayStep.step} de {replayStepList.length}
                        </span>
                        <Badge tone="accent">Par {activeReplayStep.index}</Badge>
                      </div>

                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          icon={<SkipBack size={13} />}
                          disabled={replayIndex === 0}
                          aria-label="Início"
                          onClick={() => setReplayIndex(0)}
                        >
                          Início
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          icon={<ChevronLeft size={13} />}
                          disabled={replayIndex === 0}
                          aria-label="Anterior"
                          onClick={() => setReplayIndex((i) => Math.max(0, i - 1))}
                        >
                          Anterior
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={replayIndex >= replayStepList.length - 1}
                          aria-label="Próximo"
                          onClick={() => setReplayIndex((i) => Math.min(replayStepList.length - 1, i + 1))}
                        >
                          <span>Próximo</span>
                          <ChevronRight size={13} />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          icon={<SkipForward size={13} />}
                          disabled={replayIndex >= replayStepList.length - 1}
                          aria-label="Fim"
                          onClick={() => setReplayIndex(replayStepList.length - 1)}
                        >
                          Fim
                        </Button>
                      </div>
                    </div>

                    {/* Stacked/row dominoes up to current step */}
                    <div className="flex gap-2 overflow-x-auto pb-1.5 pt-1">
                      {replayStepList.slice(0, replayIndex + 1).map((s, idx) => (
                        <Domino
                          key={s.step}
                          pair={s.pair}
                          index={s.index}
                          compact
                          highlightSpecial={!!doc.derived}
                          tone={idx === replayIndex ? "accent" : "default"}
                          tag={idx === replayIndex ? `passo ${s.step}` : undefined}
                        />
                      ))}
                    </div>

                    {/* Aligned Top and Bottom rows */}
                    <div className="space-y-1.5 overflow-x-auto rounded-xl border border-border bg-elev p-3 font-mono text-[13px] select-text">
                      <div className="flex items-baseline gap-3 whitespace-nowrap">
                        <span className="w-12 shrink-0 text-[11px] font-sans font-semibold uppercase text-faint">
                          Topo
                        </span>
                        <span>
                          <span className="text-ok">{activeReplayStep.common}</span>
                          {activeReplayStep.ahead === "top" && (
                            <span className="rounded bg-warn-soft px-0.5 font-semibold text-warn">
                              {activeReplayStep.overhang}
                            </span>
                          )}
                          {activeReplayStep.ahead === "mismatch" && (
                            <span className="rounded bg-bad-soft px-0.5 font-semibold text-bad">
                              {activeReplayStep.top.slice(activeReplayStep.common.length)}
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="flex items-baseline gap-3 whitespace-nowrap">
                        <span className="w-12 shrink-0 text-[11px] font-sans font-semibold uppercase text-faint">
                          Base
                        </span>
                        <span>
                          <span className="text-ok">{activeReplayStep.common}</span>
                          {activeReplayStep.ahead === "bottom" && (
                            <span className="rounded bg-warn-soft px-0.5 font-semibold text-warn">
                              {activeReplayStep.overhang}
                            </span>
                          )}
                          {activeReplayStep.ahead === "mismatch" && (
                            <span className="rounded bg-bad-soft px-0.5 font-semibold text-bad">
                              {activeReplayStep.bottom.slice(activeReplayStep.common.length)}
                            </span>
                          )}
                        </span>
                      </div>
                    </div>

                    {/* Overhang status */}
                    <div className="flex flex-wrap items-center gap-2 text-[12px] select-text">
                      {activeReplayStep.ahead === "top" && (
                        <>
                          <span className="text-muted">Sobra no topo:</span>
                          <span className="rounded bg-warn-soft px-1.5 py-0.5 font-mono font-semibold text-warn">
                            {activeReplayStep.overhang}
                          </span>
                        </>
                      )}
                      {activeReplayStep.ahead === "bottom" && (
                        <>
                          <span className="text-muted">Sobra na base:</span>
                          <span className="rounded bg-warn-soft px-1.5 py-0.5 font-mono font-semibold text-warn">
                            {activeReplayStep.overhang}
                          </span>
                        </>
                      )}
                      {activeReplayStep.ahead === "mismatch" && (
                        <Badge tone="bad">Prefixos divergentes</Badge>
                      )}
                      {activeReplayStep.ahead === "equal" && (
                        <>
                          <Badge tone="ok">Topo e base empataram!</Badge>
                          {activeReplayStep.step === replayStepList.length && (
                            <span className="break-all text-muted">
                              String final:{" "}
                              <HighlightedString
                                value={activeReplayStep.top}
                                highlightSpecial={!!doc.derived}
                                className="font-semibold text-ok"
                              />
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* 6. Side-by-side MPCP <-> mapped PCP comparison */}
                {mappedComparison && searchResult.status === "found" && searchResult.sequence && (
                  <div className="rounded-xl border border-border bg-panel-2 p-3.5 select-text">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-faint">
                        Lado a lado · MPCP ↔ PCP derivado
                      </h3>
                      {mappedComparison.verified.valid && <Badge tone="ok">Correspondência verificada</Badge>}
                    </div>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <div className="rounded-xl border border-border bg-elev p-3">
                        <div className="mb-2 flex items-center gap-2">
                          <Badge tone="accent">MPCP</Badge>
                          <span className="text-[12px] font-semibold text-text">Solução no MPCP</span>
                        </div>
                        <div className="space-y-1.5 text-[12px]">
                          <div>
                            <span className="text-muted">Sequência: </span>
                            <span className="font-mono font-semibold text-text">
                              {searchResult.sequence.join(", ")}
                            </span>
                          </div>
                          <div className="break-all">
                            <span className="text-muted">Cadeia: </span>
                            <span className="font-mono font-semibold text-text">{searchResult.string}</span>
                          </div>
                        </div>
                      </div>

                      <div className="rounded-xl border border-border bg-elev p-3">
                        <div className="mb-2 flex items-center gap-2">
                          <Badge tone="ok">PCP derivado</Badge>
                          <span className="text-[12px] font-semibold text-text">Solução mapeada no PCP</span>
                        </div>
                        <div className="space-y-1.5 text-[12px]">
                          <div>
                            <span className="text-muted">Sequência: </span>
                            <span className="font-mono font-semibold text-text">
                              {mappedComparison.mappedSeq.join(", ")}
                            </span>
                          </div>
                          <div className="break-all">
                            <span className="text-muted">Cadeia: </span>
                            <HighlightedString
                              value={mappedComparison.verified.top}
                              highlightSpecial
                              className="font-semibold text-text"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </main>

      {/* 7. Didactic sidebar ("Para a prova") */}
      <aside className="w-full shrink-0 border-t border-border bg-panel p-5 lg:w-[340px] lg:overflow-y-auto lg:border-l lg:border-t-0">
        <div className="space-y-5 select-text">
          <div>
            <div className="mb-3 flex items-center gap-2">
              <BookOpen size={15} className="text-accent" />
              <h2 className="text-[12px] font-bold uppercase tracking-wider text-text">Para a prova</h2>
            </div>

            <div className="space-y-3">
              {EXAM_QA.map((item) => (
                <div key={item.q} className="rounded-xl border border-border bg-panel-2 p-3.5">
                  <h3 className="text-[13px] font-semibold text-text">{item.q}</h3>
                  <p className="mt-1.5 text-[12px] leading-relaxed text-muted">{item.a}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="border-t border-border pt-4">
            <h3 className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-faint">
              Resumo da notação (HMU)
            </h3>
            <ul className="space-y-2 rounded-xl border border-border bg-panel-2 p-3.5 text-[12px] leading-relaxed text-muted">
              <li>
                <span className="font-mono font-semibold text-text">yᵢ</span>: insere{" "}
                <span className="rounded bg-warn-soft px-1 font-mono font-bold text-warn">*</span> depois de cada
                símbolo de <span className="font-mono text-text">wᵢ</span>.
              </li>
              <li>
                <span className="font-mono font-semibold text-text">zᵢ</span>: insere{" "}
                <span className="rounded bg-warn-soft px-1 font-mono font-bold text-warn">*</span> antes de cada
                símbolo de <span className="font-mono text-text">xᵢ</span>.
              </li>
              <li>
                <span className="font-mono font-semibold text-accent">Par 0</span>:{" "}
                <span className="font-mono text-text">(*y₁, z₁)</span> — único que inicia.
              </li>
              <li>
                <span className="font-mono font-semibold text-text">Pares 1..k</span>:{" "}
                <span className="font-mono text-text">(yᵢ, zᵢ)</span>.
              </li>
              <li>
                <span className="font-mono font-semibold text-ok">Par k+1</span>:{" "}
                <span className="font-mono text-text">($, *$)</span> — único que encerra.
              </li>
            </ul>
          </div>
        </div>
      </aside>
    </div>
  );
}
