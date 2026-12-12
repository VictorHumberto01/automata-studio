"use client";

/** JFLAP mode: the whole interface as JFLAP 7.1 has it — a start window, and one window per document. */

import { useEffect, useRef, useState } from "react";
import * as J from "@/lib/jflap";
import { analyze } from "@/lib/analyze";
import { Menu, MenuItem, accel, useMenus } from "@/lib/menu";
import { electron, saveFile } from "@/lib/platform";
import { findUpdate, installUpdate } from "@/lib/updates";
import { Doc, Production, packDocs, useActiveDoc, useStore } from "@/lib/store";
import { Automaton, MachineType, Transition, emptyAutomaton, nextStateName, normEps, uid } from "@/lib/types";
import { Draft, EditorPane, Ops, Tool } from "./Editor";
import { icons } from "./icons";
import { ImageFormat, saveImage } from "./image";
import * as P from "./Panes";
import { Btn, Dialogs, MenuBar, Popup, PopupAt, Slider, TitleBar, dialogOpen, jAlert, jOption, jPrompt, jSelect } from "./swing";
import { closeWindow, openFileWindow, openWindow, otherDocs, showNew } from "./windows";
import "./jflap.css";

export function JflapApp() {
  const doc = useActiveDoc();

  // Keep the main process up to date, so other windows can find these documents
  useEffect(() => {
    const api = electron();
    if (!api?.putSession) return;
    let timer: ReturnType<typeof setTimeout>;
    return useStore.subscribe((s, p) => {
      if (s.docs === p.docs) return;
      clearTimeout(timer);
      timer = setTimeout(() => api.putSession!(packDocs(s.docs)), 100);
    });
  }, []);

  // What the modern interface shows as a passing notice
  useEffect(
    () =>
      useStore.subscribe((s, p) => {
        if (s.toast && s.toast !== p.toast && s.toast.kind === "error") jAlert(s.toast.text, "Error", "error");
      }),
    []
  );

  useEffect(() => {
    const t = setTimeout(async () => {
      const v = await findUpdate();
      if (v && (await jOption(`Automata Studio ${v} is available.`, "Update", ["Update and Restart", "Later"])) === "Update and Restart")
        installUpdate().catch((e) => jAlert(String(e), "Update", "error"));
    }, 4000);
    return () => clearTimeout(t);
  }, []);

  const real = !!electron()?.windowControl;
  return (
    <div className="jf jf-col" style={{ height: "100vh", background: real ? "#eee" : "#5a7ba6" }}>
      {doc ? <DocWindow key={doc.id} doc={doc} /> : <StartWindow real={real} />}
      <Dialogs />
    </div>
  );
}

function quit() {
  const api = electron();
  if (api?.windowControl) api.windowControl("quit");
  else leave();
}

const leave = () => useStore.getState().setJflapMode(false);

function useTitle(title: string) {
  useEffect(() => {
    document.title = title;
    // The page's own title may still arrive after this
    const t = setTimeout(() => (document.title = title), 500);
    return () => clearTimeout(t);
  }, [title]);
}

/** For the macOS menu bar, and for the undo shortcuts everywhere; JFLAP has no such menu in its windows */
const editMenu = (undo?: () => void, redo?: () => void): Menu => ({
  label: "Edit",
  items: [
    { label: "Undo", accel: accel("Z"), act: undo },
    { label: "Redo", accel: accel("Z", true), act: redo },
    "-",
    { label: "Cut", role: "cut" },
    { label: "Copy", role: "copy" },
    { label: "Paste", role: "paste" },
    { label: "Select All", role: "selectAll" },
  ],
});

const HELP: MenuItem[] = [
  {
    label: "Help...",
    act: () =>
      jAlert(
        "(A)ttribute Editor: drag states and arrows, click an arrow to edit it, right-click for more.\n(S)tate Creator: click to add a state.\n(T)ransition Creator: drag from one state to another.\n(D)eleter: click what should go away.\n\nJFLAP's own tutorial is at www.jflap.org.",
        "Help"
      ),
  },
  {
    label: "About...",
    act: () =>
      jAlert(
        "JFLAP mode of Automata Studio\n\nA tribute to JFLAP 7.1, by Susan H. Rodger and students at Duke University.\nNot affiliated with, or endorsed by, its authors.",
        "About"
      ),
  },
];

// ── Start window ─────────────────────────────────────────────────

const KINDS: [string, (() => void) | null][] = [
  ["Finite Automaton", () => openWindow({ automaton: emptyAutomaton("fa") })],
  ["Mealy Machine", null],
  ["Moore Machine", null],
  ["Pushdown Automaton", () => openWindow({ automaton: emptyAutomaton("pda") })],
  ["Turing Machine", () => openWindow({ automaton: emptyAutomaton("tm") })],
  ["Multi-Tape Turing Machine", null],
  ["Turing Machine With Building Blocks", null],
  ["Grammar", () => openWindow({ automaton: emptyAutomaton("fa"), grammar: [] })],
  ["L-System", null],
  ["Regular Expression", () => openWindow({ automaton: emptyAutomaton("fa"), regex: "" })],
  ["Regular Pumping Lemma", null],
  ["Context-Free Pumping Lemma", null],
];

function StartWindow({ real }: { real: boolean }) {
  const docs = useStore((s) => s.docs);
  const menus = [
    {
      label: "File",
      items: [
        { label: "Open...", accel: accel("O"), act: openFileWindow },
        { label: "Quit", accel: accel("Q"), act: quit },
      ] as MenuItem[],
    },
    { label: "Help", items: HELP },
    { label: "Batch", items: [{ label: "Batch Test", off: true }] as MenuItem[] },
    {
      label: "Preferences",
      items: [
        {
          label: "Set the Empty String Character",
          act: async () => {
            const r = await jOption("", "Preferences", ["Lambda", "Epsilon"], undefined);
            if (r) J.setEmptySym(r === "Lambda" ? "λ" : "ε");
          },
        },
        "-",
        { label: "Return to Automata Studio", act: leave },
      ] as MenuItem[],
    },
  ];
  useMenus([...menus, editMenu()], dialogOpen);
  useTitle("JFLAP 7.1");
  return (
    <div
      className="jf-frame jf-col"
      style={real ? { height: "100%" } : { margin: "auto", width: 273, boxShadow: "3px 3px 0 rgb(0 0 0 / .25)" }}
    >
      <TitleBar title="JFLAP 7.1" onClose={real ? closeWindow : leave} onMinimize={real ? () => electron()!.windowControl!("minimize") : undefined} />
      <MenuBar menus={menus} />
      {KINDS.map(([label, act]) => (
        <Btn key={label} style={{ height: 25, flex: "1 0 25px" }} disabled={!act} title={act ? undefined : "Not available in Automata Studio"} onClick={act ?? undefined}>
          {label}
        </Btn>
      ))}
      {!real && docs.length > 0 && (
        <div style={{ borderTop: "1px solid #6382bf", padding: 4 }}>
          {docs.map((d) => (
            <Btn key={d.id} style={{ width: "100%" }} onClick={() => useStore.getState().setActive(d.id)}>
              {windowTitle(d)}
            </Btn>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Document windows ─────────────────────────────────────────────

const windowTitle = (d: Doc) => {
  const file = d.filePath?.split(/[\\/]/).pop();
  return `JFLAP : ${file ? `(${file})` : `<${d.title}>`}`;
};

interface Tab {
  id: string;
  title: string;
  node: (done: () => void) => React.ReactNode;
}

async function close(doc: Doc) {
  if (doc.dirty) {
    const r = await jOption(`Save ${doc.title} before closing?`, "Close", ["Yes", "No", "Cancel"]);
    if (!r || r === "Cancel") return;
    if (r === "Yes" && !(await saveFile(false, "jff"))) return;
  }
  closeWindow();
}

/** Asks for the input of a simulation. Undefined if cancelled. */
async function askInput(a: Automaton): Promise<string | undefined> {
  if (!a.states.some((s) => s.initial)) {
    await jAlert("Simulation requires an automaton\nwith an initial state!", "No Initial State", "error");
    return;
  }
  const v = await jPrompt("Input?");
  return v === undefined ? undefined : a.type === "tm" ? v.trim() : normEps(v);
}

function DocWindow({ doc }: { doc: Doc }) {
  const a = doc.automaton;
  const { apply, undo, redo } = useStore.getState();
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [active, setActive] = useState("editor");
  const savedLayout = useRef<Map<string, { x: number; y: number }> | null>(null);
  const canvasSize = useRef<HTMLDivElement>(null);
  const kind: MachineType | "re" | "grammar" = doc.regex !== undefined ? "re" : doc.grammar ? "grammar" : a.type;
  const isAutomaton = kind !== "re" && kind !== "grammar";

  useTitle(windowTitle(doc));

  const open = (title: string, node: Tab["node"]) => {
    const id = uid("tab");
    setTabs((t) => [...t, { id, title, node }]);
    setActive(id);
  };
  const dismiss = (id: string) => {
    const rest = tabs.filter((t) => t.id !== id);
    setTabs(rest);
    if (id === active) setActive(rest[rest.length - 1]?.id ?? "editor");
  };
  // Opening a conversion can fail with a message for the user
  const attempt = (fn: () => void) => {
    try {
      fn();
    } catch (e) {
      jAlert((e as Error).message, "Error", "error");
    }
  };

  const simulate = async (closure: boolean) => {
    const input = await askInput(a);
    if (input !== undefined) open(`Simulate: ${input}`, () => <P.SimulatePane a={a} input={input} closure={closure} />);
  };
  const needsInitial = (message: string) => {
    if (a.states.some((s) => s.initial)) return true;
    jAlert(message, "No Initial State", "error");
    return false;
  };
  const needsDfa = () => {
    if (!needsInitial("The automaton should have an initial state.")) return false;
    if (analyze(a).deterministic) return true;
    jAlert("This isn't a DFA!", "Error", "error");
    return false;
  };
  const moved = (f: (x: Automaton) => Automaton) => a.states.length && apply(f);
  const chooseOther = async (message: string, title: string, none: string) => {
    const others = (await otherDocs()).filter((d) => d.regex === undefined && !d.grammar && d.automaton.type === a.type);
    if (!others.length) return void jAlert(none);
    const i = await jSelect(message, title, others.map(windowTitle));
    return i === undefined ? undefined : others[i].automaton;
  };

  const file: MenuItem[] = [
    { label: "New...", accel: accel("N"), act: showNew },
    { label: "Open...", accel: accel("O"), act: openFileWindow },
    { label: "Save", accel: accel("S"), act: () => saveFile(false, "jff") },
    { label: "Save As...", accel: accel("S", true), act: () => saveFile(true, "jff") },
    ...(isAutomaton
      ? ([
          {
            label: "Save Image As...",
            sub: (["jpg", "png", "gif", "bmp"] as ImageFormat[]).map((f) => ({
              label: `Save Graph as ${f.toUpperCase()}`,
              act: () => saveImage(f, doc.title).catch((e: Error) => jAlert(e.message, "Write Error", "error")),
            })),
          },
        ] as MenuItem[])
      : []),
    { label: "Dismiss Tab", accel: accel("Escape"), off: active === "editor", act: () => dismiss(active) },
    { label: "Close", accel: accel("W"), act: () => close(doc) },
    { label: "Print", accel: accel("P"), act: () => window.print() },
    { label: "Quit", accel: accel("Q"), act: quit },
  ];

  const input: MenuItem[] =
    kind === "grammar"
      ? [{ label: "Brute Force Parse", act: () => open("Brute Parser", () => <BrutePane rules={clean(doc.grammar!)} />) }]
      : [
          ...(kind === "tm"
            ? ([{ label: "Step...", accel: accel("R"), act: () => simulate(false) }] as MenuItem[])
            : ([
                { label: "Step with Closure...", accel: accel("R"), act: () => simulate(true) },
                { label: "Step by State...", accel: accel("R", true), act: () => simulate(false) },
              ] as MenuItem[])),
          {
            label: "Fast Run...",
            act: async () => {
              const v = await askInput(a);
              if (v !== undefined) P.fastRun(a, v);
            },
          },
          {
            label: "Multiple Run",
            accel: accel("M"),
            act: () => needsInitial("Simulation requires an automaton\nwith an initial state!") && open("Multiple Run", () => <P.MultiplePane a={a} />),
          },
          ...(kind === "tm"
            ? ([
                {
                  label: "Multiple Run (Transducer)",
                  accel: accel("T"),
                  act: () => needsInitial("Simulation requires an automaton\nwith an initial state!") && open("Multiple Runs", () => <P.MultiplePane a={a} transducer />),
                },
              ] as MenuItem[])
            : []),
        ];

  const test: MenuItem[] =
    kind === "grammar"
      ? [{ label: "Test for Grammar Type", act: () => jAlert(J.grammarType(clean(doc.grammar!)), "Grammar Type") }]
      : [
          ...(kind === "fa"
            ? ([
                {
                  label: "Compare Equivalence",
                  act: async () => {
                    const b = await chooseOther("Compare against FA", "Compare Equivalence", "No other FAs around!");
                    if (!b) return;
                    if (!needsInitial("This automaton has no initial state!")) return;
                    if (!b.states.some((s) => s.initial)) return jAlert("The other automaton has no initial state!", "Error", "error");
                    jAlert(J.equivalent(a, b) ? "They ARE equivalent!" : "They AREN'T equivalent!");
                  },
                },
              ] as MenuItem[])
            : []),
          { label: "Highlight Nondeterminism", act: () => open("Nondeterminism", () => <P.NondeterminismPane a={a} />) },
          { label: `Highlight ${J.emptySym()}-Transitions`, act: () => open(`${J.emptySym()}-Transitions`, () => <P.LambdaPane a={a} />) },
        ];

  const editing = active === "editor";
  const lay = (label: J.Layout): MenuItem => ({ label, off: !editing, act: () => moved((x) => J.layout(x, label)) });
  const mirror = (label: string, line: J.Reflection): MenuItem => ({ label, act: () => moved((x) => J.reflect(x, line)) });
  const view: MenuItem[] = [
    { label: "Save Current Graph Layout", act: () => void (savedLayout.current = new Map(a.states.map((s) => [s.id, { x: s.x, y: s.y }]))) },
    {
      label: "Restore Saved Graph Layout",
      off: !editing,
      act: () => {
        const l = savedLayout.current;
        if (l) apply((x) => ({ ...x, states: x.states.map((s) => ({ ...s, ...l.get(s.id) })) }));
      },
    },
    {
      label: "Move Vertices",
      off: !editing,
      sub: !editing
        ? undefined
        : [
            {
              label: "Reflect Across Line...",
              sub: [
                mirror("Horizontal Line Through Center", "h"),
                mirror("Vertical Line Through Center", "v"),
                mirror("Diagonal From Upper-Left To Lower-Right", "d1"),
                mirror("Diagonal From Lower-Left To Upper-Right", "d2"),
              ],
            },
            {
              label: "Rotate The Graph",
              act: async () => {
                const v = await jPrompt("Rotate by how many degrees?", "Rotate The Graph", "90");
                if (v !== undefined && Number.isFinite(Number(v))) moved((x) => J.rotate(x, Number(v)));
              },
            },
            {
              label: "Fill Screen With Graph",
              act: () => {
                const r = canvasSize.current!.getBoundingClientRect();
                moved((x) => J.fill(x, r.width - 30, r.height - 110));
              },
            },
          ],
    },
    { label: "Apply A Random Layout Algorithm", off: !editing, act: () => moved((x) => J.layout(x, J.LAYOUTS[Math.floor(Math.random() * J.LAYOUTS.length)])) },
    {
      label: "Apply A Specific Layout Algorithm",
      off: !editing,
      sub: !editing
        ? undefined
        : [lay("Circle"), lay("GEM"), lay("Random"), lay("Spiral"), { label: "Tree", sub: [lay("Degree"), lay("Hierarchy")] }, lay("Two Circle")],
    },
  ];
  const back: MenuItem[] = ["-", { label: "Return to Automata Studio", act: leave }];

  const toGrammar: MenuItem = {
    label: "Convert to Grammar",
    act: () =>
      attempt(() => {
        if (!needsInitial("The automaton needs an initial state.")) return;
        // Check before opening the tab
        if (a.type === "pda") J.pdaToGrammar(a);
        else J.faToGrammar(a);
        open("Convert to Grammar", () => <P.GrammarPane a={a} />);
      }),
  };
  const combine: MenuItem = {
    label: "Combine Automata",
    act: async () => {
      const b = await chooseOther("Combine Two", "Combine Automata", "No other automatons of this type around!");
      if (b) openWindow({ automaton: J.combine(a, b) });
    },
  };
  const fromGrammar = (fn: (r: Production[]) => Automaton) => () => {
    const rules = clean(doc.grammar!);
    if (!rules.length) return void jAlert("The grammar should exist.", "Error", "error");
    attempt(() => void openWindow({ automaton: fn(rules) }));
  };
  const convert: MenuItem[] = {
    fa: [
      {
        label: "Convert to DFA",
        act: () => {
          if (!needsInitial("The automaton needs an initial state.")) return;
          if (analyze(a).deterministic) return void jAlert("This is not an NFA!", "Not an NFA", "error");
          open("NFA to DFA", (done) => <P.DfaPane a={a} done={done} />);
        },
      },
      // The spelling is JFLAP's
      { label: "Miniminize DFA", act: () => needsDfa() && open("Minimization", (done) => <P.MinimizePane a={a} done={done} />) },
      toGrammar,
      {
        label: "Convert FA to RE",
        act: () => {
          if (!needsInitial("Conversion requires an automaton\nwith an initial state!")) return;
          if (!a.states.some((s) => s.final)) return void jAlert("Conversion requires at least\none final state!", "No Final States", "error");
          open("Convert FA to RE", () => <P.FaToRePane a={a} />);
        },
      },
      combine,
      {
        label: "Add Trap State to DFA",
        act: () => {
          if (!needsDfa()) return;
          if (analyze(a).complete) return void jAlert("DFA is complete. No need for the Trap State");
          open("Adding Trap State", (done) => <P.TrapPane a={a} done={done} />);
        },
      },
    ] as MenuItem[],
    pda: [toGrammar, combine],
    tm: [combine, { label: "Convert to Unrestricted Grammar", off: true }] as MenuItem[],
    re: [
      {
        label: "Convert to NFA",
        act: () =>
          attempt(() => {
            J.regexStart(doc.regex!);
            open("Convert RE to NFA", (done) => <P.ReToFaPane regex={doc.regex!} done={done} />);
          }),
      },
    ] as MenuItem[],
    grammar: [
      { label: "Convert CFG to PDA (LL)", act: fromGrammar((r) => J.grammarToPda(r, "LL")) },
      { label: "Convert CFG to PDA (LR)", act: fromGrammar((r) => J.grammarToPda(r, "LR")) },
      { label: "Convert Right-Linear Grammar to FA", act: fromGrammar(J.grammarToFa) },
    ] as MenuItem[],
  }[kind];

  const menus = [
    { label: "File", items: file },
    ...(kind === "re" ? [] : [{ label: "Input", items: input }, { label: "Test", items: test }]),
    { label: "View", items: isAutomaton ? [...view, ...back] : back.slice(1) },
    { label: "Convert", items: convert },
    { label: "Help", items: HELP },
  ];
  // The editor's history only moves while the editor is showing
  useMenus([menus[0], editMenu(editing ? undo : undefined, editing ? redo : undefined), ...menus.slice(1)], dialogOpen);

  const real = electron()?.windowControl;
  return (
    <div className="jf-frame jf-col" style={{ height: "100%" }} ref={canvasSize}>
      <TitleBar
        title={windowTitle(doc) + (doc.dirty ? " *" : "")}
        onClose={() => close(doc)}
        onMinimize={real ? () => real("minimize") : showNew}
        onMaximize={real ? () => real("maximize") : undefined}
      />
      <MenuBar
        menus={menus}
        right={
          <Btn title="Dismiss Tab" aria-label="Dismiss Tab" disabled={editing} style={{ padding: 0, width: 22, minHeight: 0, height: 22, background: "#eee" }} onClick={() => dismiss(active)}>
            ✕
          </Btn>
        }
      />
      <div className="jf-tabs" role="tablist">
        {/* As in JFLAP, the editor waits while something is being done with the automaton */}
        <button role="tab" aria-selected={editing} className={editing ? "on" : ""} disabled={tabs.length > 0} onClick={() => setActive("editor")}>
          Editor
        </button>
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={t.id === active} className={t.id === active ? "on" : ""} onClick={() => setActive(t.id)}>
            {t.title}
          </button>
        ))}
      </div>
      <div className="jf-col jf-grow jf-body" style={{ display: editing ? undefined : "none" }}>
        {kind === "re" ? <RegexEditor doc={doc} /> : kind === "grammar" ? <GrammarEditor doc={doc} /> : <AutomatonEditor doc={doc} on={editing} />}
      </div>
      {tabs.map((t) => (
        <div key={t.id} className="jf-col jf-grow jf-body" style={{ display: t.id === active ? undefined : "none" }}>
          {t.node(() => dismiss(t.id))}
        </div>
      ))}
    </div>
  );
}

// ── Editors ──────────────────────────────────────────────────────

const TOOLS: Tool[] = [
  { id: "arrow", mode: "arrow", icon: icons.arrow, tip: "(A)ttribute Editor", key: "a" },
  { id: "state", mode: "create", icon: icons.state, tip: "(S)tate Creator", key: "s" },
  { id: "transition", mode: "link", icon: icons.transition, tip: "(T)ransition Creator", key: "t" },
  { id: "delete", mode: "click", icon: icons.remove, tip: "(D)eleter", key: "d", cursor: "crosshair" },
];

function AutomatonEditor({ doc, on }: { doc: Doc; on: boolean }) {
  const a = doc.automaton;
  const { apply, mutate, snapshot, undo, redo } = useStore.getState();
  const ops: Ops = { apply, mutate, snapshot };
  const [draft, setDraft] = useState<Draft | null>(null);
  const [popup, setPopup] = useState<PopupAt | null>(null);
  const [labels, setLabels] = useState(true);
  const [zoom, setZoom] = useState(false);

  useEffect(() => {
    if (!on) return;
    const h = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || dialogOpen() || (e.target as Element).closest?.("input, select, textarea")) return;
      if (e.key === "u") undo();
      else if (e.key === "r") redo();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [on, undo, redo]);

  const patchState = (id: string, p: object) => apply((x) => ({ ...x, states: x.states.map((s) => (s.id === id ? { ...s, ...p } : s)) }));
  const editNote = async (id: string) => {
    const text = await jPrompt("", "Note", a.notes.find((n) => n.id === id)?.text);
    if (text !== undefined) apply((x) => ({ ...x, notes: x.notes.map((n) => (n.id === id ? { ...n, text } : n)) }));
  };

  return (
    <>
      <EditorPane
        a={a}
        ops={ops}
        tools={TOOLS}
        shortcuts={on}
        hideLabels={!labels}
        autoZoom={zoom}
        buttons={
          <>
            <Btn className="tool" title="(U)ndoer" aria-label="Undo" disabled={!doc.past.length} onClick={undo}>
              {icons.undo}
            </Btn>
            <Btn className="tool" title="(R)edoer" aria-label="Redo" disabled={!doc.future.length} onClick={redo}>
              {icons.redo}
            </Btn>
          </>
        }
        onCreate={(_, at) => {
          const id = uid("s");
          apply((x) => ({
            ...x,
            states: [...x.states, { id, name: nextStateName(x.states), x: Math.round(at.x), y: Math.round(at.y), initial: false, final: false }],
          }));
          return id;
        }}
        onLink={(_, from, to) => {
          if (!to) return;
          const t: Transition = { id: uid("t"), from, to: to.id, read: "" };
          if (a.type === "pda") Object.assign(t, { pop: "", push: "" });
          if (a.type === "tm") Object.assign(t, { read: "□", write: "□", move: "R" });
          setDraft({ t, isNew: true });
        }}
        onClick={(_, hit) => {
          if (hit.state) {
            const id = hit.state.id;
            apply((x) => ({ ...x, states: x.states.filter((s) => s.id !== id), transitions: x.transitions.filter((t) => t.from !== id && t.to !== id) }));
          } else if (hit.transition) apply((x) => ({ ...x, transitions: x.transitions.filter((t) => t.id !== hit.transition!.id) }));
          else if (hit.note) apply((x) => ({ ...x, notes: x.notes.filter((n) => n.id !== hit.note!.id) }));
        }}
        onEdit={(hit) => {
          if (hit.transition) setDraft({ t: hit.transition, isNew: false });
          else if (hit.note) editNote(hit.note.id);
        }}
        draft={draft}
        onDraft={(d, patch) => {
          setDraft(null);
          if (!patch) return;
          const t = { ...d.t, ...patch };
          apply((x) => ({ ...x, transitions: d.isNew ? [...x.transitions, t] : x.transitions.map((y) => (y.id === t.id ? { ...y, ...patch } : y)) }));
        }}
        onMenu={(hit, at, screen) => {
          const s = hit.state;
          if (hit.transition || hit.note) return;
          const items: MenuItem[] = s
            ? [
                { label: "Final", checked: s.final, act: () => patchState(s.id, { final: !s.final }) },
                {
                  label: "Initial",
                  checked: s.initial,
                  act: () => apply((x) => ({ ...x, states: x.states.map((y) => ({ ...y, initial: y.id === s.id && !s.initial })) })),
                },
                "-",
                {
                  label: "Change Label",
                  act: async () => {
                    const v = await jPrompt("Input a new label, or \nset blank to remove the label", "New Label", s.label ?? "");
                    if (v !== undefined) patchState(s.id, { label: v.trim() || undefined });
                  },
                },
                { label: "Clear Label", off: !s.label, act: () => patchState(s.id, { label: undefined }) },
                { label: "Clear All Labels", act: () => apply((x) => ({ ...x, states: x.states.map((y) => ({ ...y, label: undefined })) })) },
                {
                  label: "Set Name",
                  act: async () => {
                    const v = await jPrompt("Input a new name, or \nset blank to remove the name", "New Name", s.name);
                    if (v === undefined) return;
                    const rest = a.states.filter((y) => y.id !== s.id);
                    patchState(s.id, { name: v.trim() || nextStateName(rest) });
                  },
                },
              ]
            : [
                { label: "Display State Labels", checked: labels, act: () => setLabels(!labels) },
                { label: "Layout Graph", act: () => a.states.length && apply((x) => J.layout(x, "GEM")) },
                {
                  label: "Rename States",
                  act: () =>
                    apply((x) => {
                      // q0 is the initial state, by convention
                      const order = [...x.states].sort((p, q) => Number(q.initial) - Number(p.initial));
                      return { ...x, states: x.states.map((y) => ({ ...y, name: `q${order.indexOf(y)}` })) };
                    }),
                },
                { label: "Add Note", act: () => apply((x) => ({ ...x, notes: [...x.notes, { id: uid("n"), text: "insert_text", x: Math.round(at.x), y: Math.round(at.y) }] })) },
                { label: "Auto-Zoom", checked: zoom, act: () => setZoom(!zoom) },
              ];
          setPopup({ ...screen, items });
        }}
      />
      {popup && <Popup at={popup} close={() => setPopup(null)} />}
    </>
  );
}

function RegexEditor({ doc }: { doc: Doc }) {
  return (
    <div style={{ padding: 2 }}>
      <div>Edit the regular expression below:</div>
      <input
        className="jf-in"
        style={{ width: "100%" }}
        autoFocus
        spellCheck={false}
        aria-label="Regular expression"
        value={doc.regex}
        onChange={(e) => useStore.getState().patchDoc(doc.id, { regex: e.target.value, dirty: true })}
      />
    </div>
  );
}

/** A grammar without its blank rows */
const clean = (rules: Production[]) => rules.filter((p) => p.l.trim()).map((p) => ({ l: p.l.trim(), r: normEps(p.r) }));

function GrammarEditor({ doc }: { doc: Doc }) {
  const [size, setSize] = useState(220);
  const rows = [...doc.grammar!, { l: "", r: "" }];
  const set = (i: number, p: Partial<Production>) =>
    useStore.getState().patchDoc(doc.id, {
      grammar: rows.map((r, j) => (j === i ? { ...r, ...p } : r)).filter((r, j) => r.l || r.r || j < doc.grammar!.length),
      dirty: true,
    });
  return (
    <div className="jf-col jf-grow">
      <div className="jf-grow" style={{ overflow: "auto", border: "1px solid #7a8a99" }}>
        <table className="jf-table big" style={{ fontSize: Math.max(8, (size / 220) * 20) }}>
          <thead style={{ fontSize: 12 }}>
            <tr>
              <th style={{ width: "25%" }}>LHS</th>
              <th style={{ width: 40 }} />
              <th>RHS</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p, i) => (
              <tr key={i}>
                <td>
                  <input aria-label={`LHS ${i + 1}`} spellCheck={false} value={p.l} onChange={(e) => set(i, { l: e.target.value })} />
                </td>
                <td style={{ textAlign: "center" }}>{p.l || p.r ? "→" : ""}</td>
                <td>
                  <input aria-label={`RHS ${i + 1}`} spellCheck={false} value={p.r} placeholder={p.l ? J.emptySym() : ""} onChange={(e) => set(i, { r: e.target.value })} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Slider label="Table Text Size" value={size} set={setSize} max={600} />
    </div>
  );
}

function BrutePane({ rules }: { rules: Production[] }) {
  const [input, setInput] = useState("");
  const [result, setResult] = useState<ReturnType<typeof J.bruteParse> | undefined>();
  return (
    <form
      className="jf-col jf-grow"
      onSubmit={(e) => {
        e.preventDefault();
        setResult(J.bruteParse(rules, normEps(input)));
      }}
    >
      <div className="jf-bar" style={{ gap: 6 }}>
        <button className="jf-btn">Start</button>
        Input
        <input className="jf-in jf-grow" autoFocus spellCheck={false} aria-label="Input" value={input} onChange={(e) => (setInput(e.target.value), setResult(undefined))} />
      </div>
      <div style={{ padding: 3 }}>
        {result === undefined ? "Press Start to parse the input." : result === null ? "String rejected!" : result === "limit" ? "Could not decide: too many possibilities." : "String accepted!"}
      </div>
      <Split2 rules={rules} derivation={Array.isArray(result) ? result : []} />
    </form>
  );
}

function Split2({ rules, derivation }: { rules: Production[]; derivation: J.Derivation[] }) {
  return (
    <div className="jf-row jf-grow">
      <P.GrammarRows rules={rules} size={170} />
      <div className="jf-grow" style={{ overflow: "auto", border: "1px solid #7a8a99" }}>
        <table className="jf-table">
          <thead>
            <tr>
              <th>Production</th>
              <th>Derivation</th>
            </tr>
          </thead>
          <tbody>
            {derivation.map((d, i) => (
              <tr key={i}>
                <td>{d.rule ? `${d.rule.l} → ${d.rule.r || J.emptySym()}` : ""}</td>
                <td>{d.form || J.emptySym()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
