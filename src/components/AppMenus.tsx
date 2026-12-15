"use client";

/** The menus JFLAP has, for the modern interface: in the menu bar on macOS, behind a hamburger elsewhere. */

import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, Copy, Menu as MenuIcon } from "lucide-react";
import { analyze } from "@/lib/analyze";
import { complementDfa, completeDfa, faToRegex, minimizeDfa, nfaToDfa } from "@/lib/convert";
import * as J from "@/lib/jflap";
import { layeredLayout } from "@/lib/layout";
import { PCP_EXAMPLES } from "@/lib/pcp";
import { Menu, MenuItem, accel, accelLabel } from "@/lib/menu";
import { exportJff, exportSvg, exportTheme, importTheme, openFile, saveFile } from "@/lib/platform";
import { Doc, useActiveDoc, useActiveReduction, useStore } from "@/lib/store";
import { allAccents, canvasStyle, findAccent, fixedMode, isCustom } from "@/lib/theme";
import { Automaton, EPSILON } from "@/lib/types";
import { openLanguage } from "./LanguagePanel";
import { canUpdate, findUpdate } from "@/lib/updates";
import { askConfirm, closeModal, showModal } from "./Modal";
import { removeTheme } from "./ThemeMenu";
import { ImageFormat, saveImage } from "./jflap/image";
import { Button, cx } from "./ui";

/** Layouts kept by "Salvar layout atual", by document */
const layouts = new Map<string, Map<string, { x: number; y: number }>>();

function TextResult({ text }: { text: string }) {
  return (
    <>
      <pre className="max-h-80 select-text overflow-auto whitespace-pre-wrap break-all rounded-xl border border-border bg-panel-2 p-3 font-mono text-[13px] text-text">{text}</pre>
      <Button
        className="mt-3"
        icon={<Copy size={13} />}
        onClick={() => {
          navigator.clipboard.writeText(text);
          useStore.getState().showToast("Copiado", "ok");
        }}
      >
        Copiar
      </Button>
    </>
  );
}

function Rotate({ apply }: { apply: (degrees: number) => void }) {
  const [v, setV] = useState("90");
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (Number.isFinite(Number(v))) apply(Number(v));
        closeModal();
      }}
    >
      <input className="field" autoFocus aria-label="Graus" value={v} onChange={(e) => setV(e.target.value)} />
      <Button variant="primary" type="submit">
        Girar
      </Button>
    </form>
  );
}

const ABOUT = (
  <div className="space-y-2 text-[13px] text-muted">
    <p>Editor e simulador de autômatos finitos, autômatos de pilha e máquinas de Turing, para estudar Teoria da Computação.</p>
    <p>O tema e o modo JFLAP são um tributo ao JFLAP 7.1, de Susan H. Rodger e alunos da Duke University, sem vínculo com os autores.</p>
    <p>
      Feito por VictorHumberto01 · Software livre (GPL-2.0) ·{" "}
      <a className="text-accent hover:underline" href="https://github.com/VictorHumberto01/automata-studio" target="_blank" rel="noreferrer">
        GitHub
      </a>
    </p>
  </div>
);

const SHORTCUTS = (
  <ul className="space-y-1.5 text-[13px] text-muted">
    {[
      ["V", "selecionar e mover"],
      ["S", "criar estado"],
      ["T", "criar transição"],
      ["D", "apagar"],
      ["Espaço + arrastar", "mover a tela"],
      ["Duplo clique", "criar ou renomear um estado, editar uma transição"],
      ["Clique direito", "estado inicial, final e rótulo"],
    ].map(([k, what]) => (
      <li key={k}>
        <b className="text-text">{k}</b> · {what}
      </li>
    ))}
  </ul>
);

export function useAppMenus(): Menu[] {
  const doc = useActiveDoc();
  const reduction = useActiveReduction();
  const docs = useStore((s) => s.docs);
  const themeMode = useStore((s) => s.themeMode);
  const accent = useStore((s) => s.accent);
  useStore((s) => s.customThemes); // the theme menu lists them
  const showNondet = useStore((s) => s.showNondet);
  const showLambda = useStore((s) => s.showLambda);
  const panelOpen = useStore((s) => s.panelOpen);
  const s = useStore.getState();
  const a = doc?.automaton;
  const none = !doc;

  /** Runs something that may fail with a message for the user */
  const attempt = (fn: () => void) => {
    try {
      fn();
    } catch (e) {
      s.showToast((e as Error).message, "error");
    }
  };
  const convert = (fn: (a: Automaton) => Automaton, suffix: string) => () => attempt(() => s.openDoc(fn(a!), `${doc!.title} · ${suffix}`));
  const move = (fn: (a: Automaton) => Automaton) => () => {
    if (!a?.states.length) return;
    s.apply(fn);
    s.requestFit();
  };
  /** Asks for another open automaton of the same type */
  const withOther = (title: string, fn: (other: Doc) => void) => () => {
    const others = docs.filter((d) => d !== doc && d.automaton.type === a!.type);
    if (!others.length) return s.showToast("Abra outro autômato do mesmo tipo primeiro", "error");
    showModal(
      title,
      <div className="space-y-1.5">
        {others.map((d) => (
          <Button
            key={d.id}
            className="w-full"
            onClick={() => {
              closeModal();
              attempt(() => fn(d));
            }}
          >
            {d.title}
          </Button>
        ))}
      </div>
    );
  };
  const lay = (label: string, kind: J.Layout): MenuItem => ({ label, act: move((x) => J.layout(x, kind)) });
  const mirror = (label: string, line: J.Reflection): MenuItem => ({ label, act: move((x) => J.reflect(x, line)) });
  const close = async () => {
    if (reduction) return s.closeReduction(reduction.id);
    if (doc && (!doc.dirty || (await askConfirm(`Fechar “${doc.title}” sem salvar?`, "Fechar")))) s.closeDoc(doc.id);
  };
  const enterJflap = async () => {
    if (window.electronAPI?.setJflap && useStore.getState().reductions.length > 0) {
      if (!(await askConfirm("Entrar no modo JFLAP fecha as abas de redução MPCP → PCP abertas. Continuar?", "Continuar"))) return;
    }
    s.setJflapMode(true);
  };

  const file: MenuItem[] = [
    { label: "Novo…", accel: accel("N"), act: () => s.setActive(null) },
    { label: "Novo a partir da linguagem…", act: openLanguage },
    { label: "Abrir…", accel: accel("O"), act: openFile },
    "-",
    { label: "Salvar", accel: accel("S"), off: none, act: () => saveFile() },
    { label: "Salvar como…", accel: accel("S", true), off: none, act: () => saveFile(true) },
    { label: "Exportar como .jff (JFLAP)…", off: none, act: exportJff },
    {
      label: "Salvar imagem como",
      off: none,
      sub: none
        ? undefined
        : [
            { label: "SVG", act: exportSvg },
            ...(["png", "jpg", "gif", "bmp"] as ImageFormat[]).map((f) => ({
              label: f.toUpperCase(),
              act: () => void saveImage(f, doc.title).catch((e: Error) => s.showToast(e.message, "error")),
            })),
          ],
    },
    "-",
    { label: "Fechar aba", accel: accel("W"), off: !doc && !reduction, act: close },
  ];
  const edit: MenuItem[] = [
    { label: "Desfazer", accel: accel("Z"), act: s.undo },
    { label: "Refazer", accel: accel("Z", true), act: s.redo },
    "-",
    { label: "Recortar", role: "cut" },
    { label: "Copiar", role: "copy" },
    { label: "Colar", role: "paste" },
    { label: "Selecionar tudo", role: "selectAll" },
  ];
  const input: MenuItem[] = [
    { label: "Simular entrada…", accel: accel("R"), off: none, act: () => s.patchUi({ panel: "sim" }) },
    { label: "Múltiplas entradas…", accel: accel("M", true), off: none, act: () => s.patchUi({ panel: "batch" }) },
  ];
  const test: MenuItem[] = [
    {
      label: "Comparar equivalência…",
      off: a?.type !== "fa",
      act: withOther("Comparar com", (d) => {
        if (![a!, d.automaton].every((x) => x.states.some((q) => q.initial))) throw new Error("Os dois autômatos precisam de um estado inicial");
        if (J.equivalent(a!, d.automaton)) s.showToast("Os autômatos são equivalentes", "ok");
        else s.showToast("Os autômatos NÃO são equivalentes");
      }),
    },
    { label: "Destacar não-determinismo", checked: showNondet, off: none, act: () => s.patchUi({ showNondet: !showNondet }) },
    { label: `Destacar transições ${EPSILON}`, checked: showLambda, off: none, act: () => s.patchUi({ showLambda: !showLambda }) },
  ];
  const locked = !!fixedMode(accent);
  const view: MenuItem[] = [
    { label: "Ajustar à tela", accel: accel("0"), off: none, act: s.requestFit },
    { label: "Organizar automaticamente", off: none, act: move((x) => layeredLayout(x)) },
    { label: "Painel lateral", checked: panelOpen, off: none, act: () => s.patchUi({ panelOpen: !panelOpen }) },
    "-",
    { label: "Salvar layout atual", off: none, act: () => layouts.set(doc!.id, new Map(a!.states.map((q) => [q.id, { x: q.x, y: q.y }]))) },
    {
      label: "Restaurar layout salvo",
      off: none,
      act: () => {
        const l = layouts.get(doc!.id);
        if (l) s.apply((x) => ({ ...x, states: x.states.map((q) => ({ ...q, ...l.get(q.id) })) }));
        else s.showToast("Nenhum layout salvo para este autômato");
      },
    },
    {
      label: "Mover vértices",
      off: none,
      sub: none
        ? undefined
        : [
            mirror("Refletir na horizontal", "h"),
            mirror("Refletir na vertical", "v"),
            mirror("Refletir na diagonal ↘", "d1"),
            mirror("Refletir na diagonal ↗", "d2"),
            { label: "Girar…", act: () => showModal("Girar quantos graus?", <Rotate apply={(d) => move((x) => J.rotate(x, d))()} />) },
          ],
    },
    { label: "Aplicar layout aleatório", off: none, act: move((x) => J.layout(x, J.LAYOUTS[Math.floor(Math.random() * J.LAYOUTS.length)])) },
    {
      label: "Aplicar layout",
      off: none,
      sub: none
        ? undefined
        : [
            lay("Círculo", "Circle"),
            lay("Forças (GEM)", "GEM"),
            lay("Aleatório", "Random"),
            lay("Espiral", "Spiral"),
            lay("Árvore por grau", "Degree"),
            lay("Árvore hierárquica", "Hierarchy"),
            lay("Dois círculos", "Two Circle"),
          ],
    },
    "-",
    {
      label: "Aparência",
      sub: [
        ...(
          [
            ["system", "Seguir o sistema"],
            ["light", "Claro"],
            ["dark", "Escuro"],
          ] as const
        ).map(([mode, label]): MenuItem => ({ label, checked: themeMode === mode, off: locked, act: () => s.setThemeMode(mode) })),
        "-",
        { label: "Alternar claro/escuro", accel: accel("L", true), act: s.toggleTheme },
      ],
    },
    {
      label: "Tema de cor",
      sub: [
        ...allAccents().map((x): MenuItem => ({ label: x.name, checked: x.id === accent, act: () => s.setAccent(x.id) })),
        "-",
        { label: "Importar tema (.json)…", act: importTheme },
        { label: "Exportar tema atual…", act: exportTheme },
        ...(isCustom(accent) ? [{ label: `Remover tema ${findAccent(accent).name}`, act: () => removeTheme(accent) }] : []),
      ],
    },
    ...(canvasStyle(accent) === "jflap" ? [{ label: "Entrar no modo JFLAP", act: enterJflap }] : []),
    "-",
    { label: "Tela cheia", role: "togglefullscreen" },
    { label: "Ferramentas de desenvolvedor", role: "toggleDevTools" },
  ];
  const grammar = () =>
    attempt(() => {
      if (!a!.states.some((q) => q.initial)) throw new Error("Defina um estado inicial primeiro");
      const rules = a!.type === "pda" ? J.nameTriples(a!, J.pdaToGrammar(a!)) : J.faToGrammar(a!).rules;
      const sorted = [...rules].sort((x, y) => Number(y.l === "S") - Number(x.l === "S"));
      showModal("Gramática", <TextResult text={sorted.map((r) => `${r.l} → ${r.r || EPSILON}`).join("\n")} />);
    });
  const dfa = a?.type === "fa" && analyze(a).deterministic;
  const fa = a?.type === "fa";
  const conversions: MenuItem[] = [
    { label: "AFN → AFD", off: !fa, act: convert(nfaToDfa, "AFD") },
    { label: "Minimizar AFD", off: !dfa, act: convert(minimizeDfa, "mínimo") },
    { label: "Converter para gramática", off: !a || a.type === "tm", act: grammar },
    { label: "Converter para expressão regular", off: !fa, act: () => attempt(() => showModal("Expressão regular", <TextResult text={faToRegex(a!)} />)) },
    { label: "Combinar autômatos…", off: none, act: withOther("Combinar com", (d) => s.openDoc(J.combine(a!, d.automaton), `${doc!.title} + ${d.title}`)) },
    { label: "Adicionar estado armadilha", off: !dfa, act: convert((x) => completeDfa(x), "completo") },
    { label: "Complemento", off: !dfa, act: convert(complementDfa, "complemento") },
    "-",
    {
      label: "Redução MPCP → PCP",
      sub: [
        { label: "Nova instância", act: () => s.openReduction() },
        "-",
        ...PCP_EXAMPLES.map(
          (ex): MenuItem => ({
            label: `Exemplo ${ex.id} — ${ex.title}`,
            act: () => s.openReduction({ title: `Exemplo ${ex.id} — ${ex.title}`, mode: ex.mode, pairs: ex.pairs }),
          })
        ),
      ],
    },
  ];
  const help: MenuItem[] = [
    { label: "Atalhos", act: () => showModal("Atalhos", SHORTCUTS) },
    { label: "Sobre o Automata Studio", act: () => showModal("Automata Studio", ABOUT) },
    ...(canUpdate()
      ? [
          {
            label: "Procurar atualizações…",
            act: () =>
              findUpdate(true).then(
                (v) => (v ? window.dispatchEvent(new CustomEvent("update-found", { detail: v })) : s.showToast("Você já tem a versão mais recente", "ok")),
                (e: Error) => s.showToast(`Não consegui procurar atualizações: ${e.message}`, "error")
              ),
          },
        ]
      : []),
  ];
  return [
    { label: "Arquivo", items: file },
    { label: "Editar", items: edit },
    { label: "Entrada", items: input },
    { label: "Testar", items: test },
    { label: "Visualizar", items: view },
    { label: "Converter", items: conversions },
    { label: "Ajuda", items: help },
  ];
}

// ── Hamburger ────────────────────────────────────────────────────

/** Keeps a submenu inside the window: it moves up when it would run past the bottom. */
function fitFlyout(wrapper: HTMLElement) {
  const menu = wrapper.querySelector<HTMLElement>(":scope > .flyout-menu");
  if (!menu) return;
  menu.style.top = "";
  const r = menu.getBoundingClientRect();
  const over = r.bottom - (window.innerHeight - 8);
  if (over > 0) menu.style.top = `${-Math.min(over, r.top - 8)}px`;
}

function Entries({ items, close }: { items: MenuItem[]; close: () => void }) {
  // Native-only items, and the separators they leave behind, stay out
  const shown = items.filter((it) => it === "-" || !it.role).filter((it, i, l) => it !== "-" || (i > 0 && i < l.length - 1 && l[i + 1] !== "-"));
  return shown.map((it, i) =>
    it === "-" ? (
      <div key={i} className="my-1 h-px bg-border" />
    ) : (
      <div
        key={it.label}
        className={cx(it.sub && !it.off && "flyout", "relative")}
        onMouseEnter={it.sub && !it.off ? (e) => fitFlyout(e.currentTarget) : undefined}
        onFocus={it.sub && !it.off ? (e) => fitFlyout(e.currentTarget) : undefined}
      >
        <button
          disabled={it.off}
          className="flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left text-[13px] text-text hover:bg-panel-2 disabled:opacity-40"
          onClick={() => {
            if (it.sub) return;
            close();
            it.act?.();
          }}
        >
          <span className="w-3.5 text-accent">{it.checked && <Check size={13} />}</span>
          <span className="flex-1">{it.label}</span>
          {it.accel && <span className="pl-4 text-[11px] text-faint">{accelLabel(it.accel)}</span>}
          {it.sub && <ChevronRight size={13} className="text-faint" />}
        </button>
        {it.sub && !it.off && (
          <div className="flyout-menu absolute left-full top-0 z-50 max-h-[80vh] min-w-52 rounded-xl border border-border bg-elev p-1 shadow-pop">
            <Entries items={it.sub} close={close} />
          </div>
        )}
      </div>
    )
  );
}

export function Hamburger({ menus }: { menus: Menu[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", h);
    window.addEventListener("keydown", k);
    return () => {
      window.removeEventListener("pointerdown", h);
      window.removeEventListener("keydown", k);
    };
  }, [open]);
  return (
    <div className="no-drag relative" ref={ref}>
      <button
        title="Menu"
        aria-label="Menu"
        aria-expanded={open}
        className={cx("grid h-8 w-8 place-items-center rounded-lg transition-colors", open ? "bg-panel-2 text-text" : "text-muted hover:bg-panel-2 hover:text-text")}
        onClick={() => setOpen(!open)}
      >
        <MenuIcon size={16} />
      </button>
      {open && (
        <div className="animate-pop absolute left-0 top-9 z-40 w-44 rounded-xl border border-border bg-elev p-1 shadow-pop">
          <Entries items={menus.map((m) => ({ label: m.label, sub: m.items }))} close={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}
