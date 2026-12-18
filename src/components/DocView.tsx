"use client";

import { useState } from "react";
import { Eraser, Expand, LayoutGrid, MousePointer2, Redo2, Split, Undo2 } from "lucide-react";
import { Doc, Panel, useStore } from "@/lib/store";
import { layeredLayout } from "@/lib/layout";
import { Canvas, Tool } from "./Canvas";
import { SimulatePanel } from "./SimulatePanel";
import { BatchPanel } from "./BatchPanel";
import { ConvertPanel } from "./ConvertPanel";
import { InfoPanel } from "./InfoPanel";
import { SidePanel } from "./SidePanel";
import { accel, accelKeys } from "@/lib/menu";
import { cx } from "./ui";
import { RailButton, RailDivider, RailGroup, StateIcon, TransitionIcon } from "./Toolbar";

const TOOLS: { id: Tool; label: string; key: string; icon: React.ReactNode; tip: string; hint: string }[] = [
  {
    id: "select",
    label: "Selecionar e mover",
    key: "V",
    icon: <MousePointer2 size={17} />,
    tip: "Arraste estados para movê-los, ou arraste no vazio para selecionar vários.",
    hint: "Arraste estados · arraste no vazio para selecionar · duplo clique cria estado",
  },
  {
    id: "state",
    label: "Criar estado",
    key: "S",
    icon: <StateIcon />,
    tip: "Clique no canvas para pôr um estado.",
    hint: "Clique no canvas para criar um estado",
  },
  {
    id: "transition",
    label: "Criar transição",
    key: "T",
    icon: <TransitionIcon />,
    tip: "Arraste de um estado a outro, ou a ele mesmo para um laço.",
    hint: "Arraste de um estado para outro (ou para ele mesmo)",
  },
  {
    id: "delete",
    label: "Apagar",
    key: "D",
    icon: <Eraser size={17} />,
    tip: "Clique em um estado ou transição para apagá-lo.",
    hint: "Clique em um estado ou transição para apagar",
  },
];


export function DocView({ doc }: { doc: Doc }) {
  const [tool, setTool] = useState<Tool>(doc.automaton.states.length ? "select" : "state");
  const tab = useStore((s) => s.panel);
  const showNondet = useStore((s) => s.showNondet);
  const showLambda = useStore((s) => s.showLambda);
  const { patchUi, undo, redo, apply, requestFit } = useStore.getState();

  const tabs: { id: Panel; label: string }[] = [
    { id: "sim", label: "Simular" },
    { id: "batch", label: "Lote" },
    ...(doc.automaton.type === "fa" ? [{ id: "convert" as Panel, label: "Converter" }] : []),
    { id: "info", label: "Definição" },
  ];
  const activeTab = tabs.some((t) => t.id === tab) ? tab : "sim";
  const hint = TOOLS.find((t) => t.id === tool)!.hint;

  return (
    <div className="relative flex min-h-0 flex-1">
      {/* Toolbar */}
      <div className="relative z-30 flex w-[60px] shrink-0 flex-col items-center border-r border-border bg-panel py-3">
        <RailGroup well label="Ferramentas">
          {TOOLS.map((t) => (
            <RailButton
              key={t.id}
              look="tool"
              label={t.label}
              keys={[t.key]}
              badge={t.key}
              description={t.tip}
              active={tool === t.id}
              onClick={() => setTool(t.id)}
            >
              {t.icon}
            </RailButton>
          ))}
        </RailGroup>
        <RailDivider />
        <RailGroup label="Histórico">
          <RailButton
            label="Desfazer"
            keys={accelKeys(accel("Z"))}
            description={doc.past.length ? undefined : "Nada para desfazer ainda."}
            onClick={undo}
            disabled={!doc.past.length}
          >
            <Undo2 size={17} />
          </RailButton>
          <RailButton
            label="Refazer"
            keys={accelKeys(accel("Z", true))}
            description={doc.future.length ? undefined : "Nada para refazer."}
            onClick={redo}
            disabled={!doc.future.length}
          >
            <Redo2 size={17} />
          </RailButton>
        </RailGroup>
        <RailDivider />
        <RailGroup label="Vista">
          <RailButton
            label="Organizar automaticamente"
            description={doc.automaton.states.length ? "Põe os estados em colunas, pela distância ao estado inicial." : "Crie estados primeiro."}
            onClick={() => {
              apply((a) => layeredLayout(a));
              requestFit();
            }}
            disabled={!doc.automaton.states.length}
          >
            <LayoutGrid size={17} />
          </RailButton>
          <RailButton label="Ajustar à tela" keys={accelKeys(accel("0"))} description="Enquadra o autômato inteiro." onClick={requestFit}>
            <Expand size={17} />
          </RailButton>
          <RailButton
            look="toggle"
            label="Destacar não-determinismo"
            description={showNondet ? "Ligado: os estados com mais de uma escolha estão marcados." : "Marca os estados em que o autômato tem mais de uma escolha."}
            active={showNondet}
            onClick={() => patchUi({ showNondet: !showNondet })}
          >
            <Split size={17} className="rotate-90" />
          </RailButton>
        </RailGroup>
      </div>

      {/* Canvas */}
      <div className="relative min-w-0 flex-1">
        <Canvas doc={doc} tool={tool} setTool={setTool} showNondet={showNondet} showLambda={showLambda} />
        <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full border border-border bg-panel/85 px-3 py-1 text-[11px] text-muted shadow-pop backdrop-blur">
          {hint}
        </div>
      </div>

      <SidePanel
        title={tabs.find((t) => t.id === activeTab)!.label}
        tabs={tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => patchUi({ panel: t.id })}
              className={cx(
                "flex-1 rounded-lg py-1.5 text-[12px] font-semibold transition-colors",
                activeTab === t.id ? "bg-panel-2 text-text shadow-sm" : "text-muted hover:text-text"
              )}
            >
              {t.label}
            </button>
          ))}
      >
        {activeTab === "sim" && <SimulatePanel doc={doc} />}
        {activeTab === "batch" && <BatchPanel doc={doc} />}
        {activeTab === "convert" && <ConvertPanel doc={doc} />}
        {activeTab === "info" && <InfoPanel doc={doc} />}
      </SidePanel>
    </div>
  );
}
