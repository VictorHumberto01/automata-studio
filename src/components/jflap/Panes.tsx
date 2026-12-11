"use client";

/** The tabs JFLAP opens over an automaton: simulations, highlights and conversions. */

import { useMemo, useState } from "react";
import { completeDfa, splitMultiChar } from "@/lib/convert";
import * as J from "@/lib/jflap";
import { Config, RunResult, cellsOf, runToEnd, tracePath } from "@/lib/simulate";
import type { Production } from "@/lib/store";
import { analyze } from "@/lib/analyze";
import { Automaton, BLANK, State, emptyAutomaton, isLambda, normEps, uid } from "@/lib/types";
import { EditorPane, FitView, Tool, useLocalAutomaton } from "./Editor";
import { icons } from "./icons";
import { Btn, Pane, Slider, Split, jAlert, jOption, jPrompt, openDialog } from "./swing";
import { openWindow } from "./windows";

const ARROW: Tool = { id: "arrow", mode: "arrow", icon: icons.arrow, tip: "(A)ttribute Editor", key: "a" };

// ── Configurations ───────────────────────────────────────────────

function Strip({ y, children }: { y: number; children: React.ReactNode }) {
  return (
    <svg x={49} y={y} width={141} height={20} overflow="hidden">
      <path d="M.5.5H139l-3 4 3 4-3 4 3 3-2 4H.5z" fill="#fff" stroke="#000" />
      {children}
    </svg>
  );
}

export function ConfigIcon({ a, c, input }: { a: Automaton; c: Config; input: string }) {
  const s = a.states.find((x) => x.id === c.state)!;
  const from = Math.max(0, c.pos - 8);
  const letter = { fontSize: 12, fontWeight: 700, fill: "#000" };
  const tall = a.type === "pda";
  return (
    <svg width="191" height={tall ? 118 : 96} style={{ display: "block" }}>
      {s.initial && <path d="M18 18L5 5v26z" fill="#fff" stroke="#000" />}
      <circle cx="31" cy="18" r="13" fill="#ffff96" stroke="#000" />
      {s.final && <circle cx="31" cy="18" r="10" fill="none" stroke="#000" />}
      <text x="31" y="18" textAnchor="middle" dominantBaseline="central" fontSize={s.name.length > 3 ? 9 : 12}>
        {s.name}
      </text>
      {a.type === "tm" ? (
        <Strip y={71}>
          <rect x="62" y="1" width="11" height="18" fill="rgb(255 0 0 / .5)" />
          {Array.from({ length: 11 }, (_, i) => (
            <text key={i} x={67.5 + (i - 5) * 11.5} y="14" textAnchor="middle" {...letter}>
              {c.tape[c.head + i - 5] ?? BLANK}
            </text>
          ))}
        </Strip>
      ) : (
        <Strip y={71}>
          <text x="5" y="14" {...letter} xmlSpace="preserve">
            <tspan fill="#888">{input.slice(from, c.pos)}</tspan>
            {input.slice(c.pos)}
          </text>
        </Strip>
      )}
      {tall && (
        <Strip y={95}>
          <text x="5" y="14" {...letter}>
            {c.stack}
          </text>
        </Strip>
      )}
    </svg>
  );
}

function Trace({ a, path, input }: { a: Automaton; path: Config[]; input: string }) {
  return (
    <div style={{ background: "#fff", border: "1px solid #7a8a99", width: 215, maxHeight: "min(400px, 60vh)", overflowY: "scroll" }}>
      {path.map((c, i) => (
        <div key={i}>
          {i > 0 && (
            <svg width="191" height="20" style={{ display: "block" }}>
              <path d="M95 0v19M89 11l6 8 6-8" fill="none" stroke="#000" />
            </svg>
          )}
          <ConfigIcon a={a} c={c} input={input} />
        </div>
      ))}
    </div>
  );
}

const showTrace = (a: Automaton, path: Config[], input: string) =>
  openDialog("Traceback", () => (
    <div style={{ padding: 4, overflow: "auto" }}>
      <Trace a={a} path={path} input={input} />
    </div>
  ));

const TINT = { normal: undefined, accept: "rgb(0 150 0 / .31)", reject: "rgb(255 0 0 / .31)", frozen: "rgb(100 100 255 / .31)" };

export function SimulatePane({ a, input, closure }: { a: Automaton; input: string; closure: boolean }) {
  const [list, setList] = useState(() => J.firstConfigs(a, input, closure));
  const [sel, setSel] = useState<Set<string>>(new Set());
  const picked = () => {
    const p = list.filter((s) => sel.has(s.id));
    if (!p.length) jAlert("Select at least one configuration!", "No Configuration Selected", "error");
    return p;
  };
  const setState = (from: J.SimConfig["state"], to: J.SimConfig["state"]) => {
    if (picked().length) setList((l) => l.map((s) => (sel.has(s.id) && s.state === from ? { ...s, state: to } : s)));
  };
  return (
    <div className="jf-col jf-grow">
      <Split dir="col" at={0.6}>
        <FitView a={a} selected={new Set(list.map((s) => s.c.state))} />
        <div className="jf-col jf-grow">
          <div className="jf-configs jf-grow">
            {list.map((s) => (
              <button
                key={s.id}
                className={sel.has(s.id) ? "sel" : ""}
                aria-pressed={sel.has(s.id)}
                style={{ ["--tint" as string]: TINT[s.state] }}
                onClick={() =>
                  setSel((x) => {
                    const n = new Set(x);
                    if (!n.delete(s.id)) n.add(s.id);
                    return n;
                  })
                }
              >
                <div style={{ position: "absolute", top: 0, left: 0 }}>
                  <ConfigIcon a={a} c={s.c} input={input} />
                </div>
              </button>
            ))}
          </div>
          <div className="jf-bar">
            <Btn title="Moves existing valid configurations to the next configurations." onClick={() => setList((l) => J.stepConfigs(a, l, input, closure))}>
              Step
            </Btn>
            <Btn title="Resets the simulation to start conditions." onClick={() => (setList(J.firstConfigs(a, input, closure)), setSel(new Set()))}>
              Reset
            </Btn>
            <Btn onClick={() => setState("normal", "frozen")}>Freeze</Btn>
            <Btn onClick={() => setState("frozen", "normal")}>Thaw</Btn>
            <Btn onClick={() => picked().forEach((s) => showTrace(a, tracePath(s.c), input))}>Trace</Btn>
            <Btn onClick={() => picked().length && setList((l) => l.filter((s) => !sel.has(s.id)))}>Remove</Btn>
          </div>
        </div>
      </Split>
    </div>
  );
}

/** "Fast Run…": looks for accepting configurations, asking before going too far */
export async function fastRun(a: Automaton, input: string) {
  const queue = J.firstConfigs(a, input, false);
  const seen = new Set(queue.map((s) => s.c.key));
  let generated = queue.length;
  let warn = 10000;
  // Tapes and stacks that keep growing fill the memory with fewer configurations
  let cells = 0;
  let warnCells = 1_000_000;
  let accepted = 0;
  while (queue.length) {
    const s = queue.shift()!;
    if (s.state === "accept") {
      accepted++;
      const more = await openDialog<boolean>("Fast Run", (close) => (
        <Pane
          buttons={
            <>
              <button className="jf-btn" autoFocus onClick={() => close(true)}>
                Keep looking
              </button>
              <button className="jf-btn" onClick={() => close(false)}>
                I&apos;m done
              </button>
            </>
          }
        >
          Accepting configuration found!
          <Trace a={a} path={tracePath(s.c)} input={input} />
        </Pane>
      ));
      if (!more) return;
      continue;
    }
    for (const n of J.nextConfigs(a, s.c, input, false)) {
      if (seen.has(n.key)) continue;
      seen.add(n.key);
      generated++;
      cells += cellsOf(n);
      queue.push({ id: "", c: n, state: isAccept(a, n, input) ? "accept" : "normal" });
    }
    if (generated >= warn || cells >= warnCells) {
      warn = Math.max(warn, generated * 2);
      warnCells = Math.max(warnCells, cells * 2);
      const ok = await jOption(`${generated} configurations have been generated.\nShould we continue?`, "Fast Run", ["Yes", "No"]);
      if (ok !== "Yes") return;
    }
  }
  if (!accepted) jAlert("The input was rejected.");
  else jAlert(`${accepted} configuration${accepted === 1 ? "" : "s"} accepted, and\nother possibilities are exhausted.`);
}

const isAccept = (a: Automaton, c: Config, input: string) => {
  const final = a.states.find((s) => s.id === c.state)!.final;
  if (a.type === "tm") return final;
  if (c.pos !== input.length) return false;
  return a.type === "pda" && a.acceptance === "empty" ? !c.stack : final;
};

// ── Multiple Run ─────────────────────────────────────────────────

interface Row {
  text: string;
  r?: RunResult;
}

const VERDICT = { accepted: "Accept", rejected: "Reject", limit: "Cancelled" };

export function MultiplePane({ a, transducer = false }: { a: Automaton; transducer?: boolean }) {
  const [rows, setRows] = useState<Row[]>([{ text: "" }]);
  const [size, setSize] = useState(220);
  const [row, setRow] = useState(0);
  const value = (t: string) => (a.type === "tm" ? (normEps(t) === "" ? "" : t) : normEps(t));
  const edit = (i: number, text: string) =>
    setRows((rs) => {
      const n = rs.map((r, j) => (j === i ? { text } : r));
      return i === n.length - 1 && text ? [...n, { text: "" }] : n;
    });
  const load = () => {
    const el = document.createElement("input");
    el.type = "file";
    el.accept = ".txt,text/plain";
    el.onchange = async () => {
      const words = ((await el.files?.[0]?.text()) ?? "").split(/\s+/).filter(Boolean);
      if (words.length) setRows((rs) => [...rs.filter((r) => r.text), ...words.map((text) => ({ text })), { text: "" }]);
    };
    el.click();
  };
  const trace = () => {
    const r = rows[row];
    if (r?.r?.path.length) showTrace(a, r.r.path, value(r.text));
    else jAlert("Select an accepted input to view its trace.", "View Trace");
  };
  return (
    <div className="jf-col jf-grow">
      <Split dir="row" at={0.5}>
        <FitView a={a} />
        <div className="jf-col jf-grow">
          <Slider label="Table Text Size" value={size} set={setSize} max={600} />
          <div className="jf-grow" style={{ overflow: "auto", border: "1px solid #7a8a99" }}>
            <table className="jf-table" style={{ fontSize: Math.max(8, (size / 220) * 12) }}>
              <thead>
                <tr>
                  <th>Input</th>
                  {transducer && <th>Output</th>}
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className={i === row ? "on" : ""} onClick={() => setRow(i)}>
                    <td style={{ width: transducer ? "34%" : "50%" }}>
                      <input aria-label={`Input ${i + 1}`} value={r.text} spellCheck={false} onFocus={() => setRow(i)} onChange={(e) => edit(i, e.target.value)} />
                    </td>
                    {transducer && <td>{r.r?.status === "accepted" ? r.r.output || J.emptySym() : ""}</td>}
                    <td>{r.r ? VERDICT[r.r.status] : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Split>
      <div className="jf-bar" style={{ justifyContent: "flex-end" }}>
        <Btn onClick={load}>Load Inputs</Btn>
        <Btn onClick={() => setRows((rs) => rs.map((r) => (r.text ? { ...r, r: runToEnd(a, value(r.text)) } : r)))}>Run Inputs</Btn>
        <Btn onClick={() => (setRows([{ text: "" }]), setRow(0))}>Clear</Btn>
        <Btn onClick={() => edit(Math.min(row, rows.length - 1), J.emptySym())}>Enter {J.emptySym() === "λ" ? "Lambda" : "Epsilon"}</Btn>
        <Btn onClick={trace}>View Trace</Btn>
      </div>
    </div>
  );
}

// ── Highlights ───────────────────────────────────────────────────

export function NondeterminismPane({ a }: { a: Automaton }) {
  return (
    <div className="jf-col jf-grow">
      <div style={{ padding: "0 2px" }}>Nondeterministic states are highlighted.</div>
      <FitView a={a} selected={analyze(a).nondetStates} />
    </div>
  );
}

export function LambdaPane({ a }: { a: Automaton }) {
  return (
    <div className="jf-col jf-grow">
      <div style={{ padding: "0 2px" }}>{J.emptySym()}-transitions are highlighted.</div>
      <FitView a={a} marked={new Set(a.transitions.filter(isLambda(a)).map((t) => t.id))} />
    </div>
  );
}

// ── NFA to DFA ───────────────────────────────────────────────────

interface Dfa {
  a: Automaton;
  /** The NFA states each DFA state stands for */
  sets: Record<string, string[]>;
}

export function DfaPane({ a: source, done }: { a: Automaton; done: () => void }) {
  const nfa = useMemo(() => splitMultiChar(source), [source]);
  const alphabet = J.alphabetOf(nfa);
  const order = (ids: Iterable<string>) => nfa.states.filter((s) => new Set(ids).has(s.id)).map((s) => s.id);
  const closure = (ids: string[]) => {
    const out = new Set(ids);
    for (const id of out) for (const t of nfa.transitions) if (t.from === id && !t.read) out.add(t.to);
    return order(out);
  };
  const names = (ids: string[]) => ids.map((id) => J.stateNum(nfa.states.find((s) => s.id === id)!)).join(",");
  const goes = (ids: string[], c: string) => closure(nfa.transitions.filter((t) => ids.includes(t.from) && t.read === c).map((t) => t.to));

  const place = (d: Dfa, set: string[], at?: { x: number; y: number }): [Dfa, string] => {
    const known = d.a.states.find((s) => d.sets[s.id].join() === set.join());
    if (known) return [d, known.id];
    const n = d.a.states.length;
    const s: State = {
      id: uid("s"),
      name: `q${n}`,
      label: names(set),
      ...(at ?? { x: 60 + (n % 4) * 140, y: 60 + Math.floor(n / 4) * 130 }),
      initial: !n,
      final: set.some((id) => nfa.states.find((x) => x.id === id)!.final),
    };
    return [{ a: { ...d.a, states: [...d.a.states, s] }, sets: { ...d.sets, [s.id]: set } }, s.id];
  };
  const expand = (d: Dfa, id: string, c: string, at?: { x: number; y: number }): Dfa => {
    const set = goes(d.sets[id], c);
    if (!set.length || d.a.transitions.some((t) => t.from === id && t.read === c)) return d;
    const [n, to] = place(d, set, at);
    return { ...n, a: { ...n.a, transitions: [...n.a.transitions, { id: uid("t"), from: id, to, read: c }] } };
  };
  const complete = (d: Dfa): Dfa => {
    for (let i = 0; i < d.a.states.length; i++) for (const c of alphabet) d = expand(d, d.a.states[i].id, c);
    return d;
  };

  const [d, setD] = useState<Dfa>(() => place({ a: emptyAutomaton("fa"), sets: {} }, closure(nfa.states.filter((s) => s.initial).map((s) => s.id)), { x: 60, y: 60 })[0]);
  const ops = useMemo(() => {
    const apply = (fn: (a: Automaton) => Automaton) => setD((x) => ({ ...x, a: fn(x.a) }));
    return { apply, mutate: apply, snapshot: () => {} };
  }, []);

  const link = async (from: string, to: State | undefined, at: { x: number; y: number }) => {
    const group = names(d.sets[from]);
    const c = await jPrompt("Expand on what terminal?");
    if (c === undefined) return;
    if (normEps(c) === "") return jAlert("One can't have lambda in the DFA!", "Improper terminal", "error");
    const set = goes(d.sets[from], c.trim());
    if (!set.length) return jAlert(`The group {${group}} does not expand on the terminal ${c}!`, "Improper expansion", "error");
    if (to) {
      if (d.sets[to.id].join() !== set.join())
        return jAlert(`The group {${group}} does not go to\ngroup {${names(d.sets[to.id])}} on terminal ${c}!`, "Improper transition", "error");
    } else {
      const answer = await jPrompt(`Which group of NFA states will that go to on ${c}?`);
      if (answer === undefined) return;
      const typed = answer.split(/[\s,]+/).map((x) => x.replace(/^q(?=\d)/, "")).filter(Boolean);
      if ([...typed].sort().join() !== names(set).split(",").sort().join())
        return jAlert("That list of states is incorrect!", "Wrong set", "error");
    }
    setD((x) => expand(x, from, c.trim(), at));
  };

  const finish = async () => {
    const full = complete(d);
    const [s, t] = [full.a.states.length - d.a.states.length, full.a.transitions.length - d.a.transitions.length];
    if (s || t) {
      const missing = (n: number, what: string) => (n ? `${n} more ${what}${n === 1 ? "" : "s"} must be placed.\n` : `All the ${what}s are there.\n`);
      return jAlert(`The DFA has not been completed.\n${missing(s, "state")}${missing(t, "transition")}`);
    }
    await jAlert("The DFA is fully built!\nIt will now be placed in a new window.");
    openWindow({ automaton: d.a });
    done();
  };

  return (
    <Split dir="row" at={0.25}>
      <FitView a={source} />
      <EditorPane
        a={d.a}
        ops={ops}
        tools={[
          ARROW,
          { id: "expand", mode: "link", icon: icons.expandGroup, tip: "Expand Group on (T)erminal", key: "t" },
          { id: "state", mode: "click", icon: icons.expandState, tip: "(S)tate Expander", key: "s" },
        ]}
        onLink={(_, from, to, at) => link(from, to, at)}
        onClick={(_, hit) => hit.state && setD((x) => alphabet.reduce((y, c) => expand(y, hit.state!.id, c), x))}
        buttons={
          <>
            <span className="gap" />
            <Btn title="This will finish all expansion." onClick={() => setD(complete)}>
              Complete
            </Btn>
            <Btn title="Are we finished?" onClick={finish}>
              Done?
            </Btn>
          </>
        }
      />
    </Split>
  );
}

// ── Minimization ─────────────────────────────────────────────────

function GroupNode({ a, g, root, pick, set }: { a: Automaton; g: J.Group; root: J.Group; pick: string; set: (id: string) => void }) {
  const label = g.states.map((id) => J.stateNum(a.states.find((s) => s.id === id)!)).join(", ");
  return (
    <div className="jf-col" style={{ alignItems: "center", padding: "0 6px" }}>
      <button
        onClick={() => set(g.id)}
        style={{ border: "1px solid #000", borderRadius: 12, padding: "3px 10px", background: g.id === pick ? "#7c7c49" : "#ffff96", color: "#000", whiteSpace: "nowrap" }}
      >
        {label}
      </button>
      {g.id === root.id ? null : g.terminal && <span style={{ fontWeight: 400 }}>{g.terminal}</span>}
      {g.children.length > 0 && (
        <>
          <div style={{ width: 1, height: 14, background: "#000" }} />
          <div className="jf-row" style={{ borderTop: "1px solid #000", paddingTop: 14 }}>
            {g.children.map((c) => (
              <GroupNode key={c.id} {...{ a, root, pick, set }} g={c} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function MinimizePane({ a: source, done }: { a: Automaton; done: () => void }) {
  const a = useMemo(() => {
    const un = analyze(source).unreachable;
    const b = { ...source, states: source.states.filter((s) => !un.has(s.id)), transitions: source.transitions.filter((t) => !un.has(t.from)) };
    const full = completeDfa(b);
    return { ...full, states: full.states.map((s) => ({ ...s, label: undefined })) };
  }, [source]);
  const [root, setRoot] = useState(() => J.minimizeRoot(a));
  const [pick, setPick] = useState(root.id);
  const group = J.findGroup(root, pick)!;
  const guard = (fn: (c: string) => void) => {
    if (group.children.length) return void jAlert("This group is already expanded.", "Error", "error");
    const c = J.splittingTerminal(a, root, group);
    if (c) fn(c);
    else jAlert("This group cannot be split on any terminal!", "Error", "error");
  };
  return (
    <Split dir="row" at={0.35}>
      <FitView a={a} selected={new Set(group.states)} />
      <div className="jf-col jf-grow">
        <div className="jf-bar">
          <Btn
            title="Begins the split of a group on a terminal."
            onClick={() =>
              guard(async () => {
                const c = await jPrompt("What terminal?");
                if (c === undefined) return;
                const next = J.splitGroup(a, root, pick, c.trim());
                if (next) setRoot(next);
                else jAlert("The group doesn't split on that terminal!", "Error", "error");
              })
            }
          >
            Set Terminal
          </Btn>
          <Btn title="Does the split of a group for you." onClick={() => guard((c) => setRoot(J.splitGroup(a, root, pick, c)!))}>
            Auto Partition
          </Btn>
          <Btn title="Does the split of this group and any subgroups for you." onClick={() => setRoot(J.completeGroup(a, root, pick))}>
            Complete Subtree
          </Btn>
          <span className="gap" />
          <Btn
            title="If the tree is done, begins building the automaton."
            onClick={async () => {
              if (J.leaves(root).some((l) => J.splittingTerminal(a, root, l)))
                return jAlert("Can't proceed. Distinguishable groups still exist.", "Error", "error");
              await jAlert("The minimized automaton is fully built!\nIt will now be placed in a new window.");
              openWindow({ automaton: J.minimized(a, root) });
              done();
            }}
          >
            Finish
          </Btn>
        </div>
        <div className="jf-grow" style={{ background: "#fff", border: "1px solid #7a8a99", overflow: "auto", padding: 12 }}>
          <div className="jf-row" style={{ justifyContent: "center", width: "max-content", minWidth: "100%" }}>
            <GroupNode a={a} g={root} root={root} pick={pick} set={setPick} />
          </div>
        </div>
      </div>
    </Split>
  );
}

// ── Trap state ───────────────────────────────────────────────────

export function TrapPane({ a, done }: { a: Automaton; done: () => void }) {
  const full = useMemo(() => {
    const c = completeDfa(a);
    return { ...c, states: c.states.map((s, i) => (i >= a.states.length ? { ...s, label: "Trap State" } : s)) };
  }, [a]);
  const [all, setAll] = useState(false);
  return (
    <div className="jf-col jf-grow">
      <div style={{ padding: "0 2px" }}>
        {all ? "Adding a Trap State and Transitions is Finished!" : "Make Single Trap State"}
        <br />
        {all ? "" : "Create a new state to make a single trap state."}&nbsp;
      </div>
      <div className="jf-bar">
        <Btn
          disabled={all}
          onClick={async () => {
            setAll(true);
            await jAlert("The DFA is now complete!\nIt will now be placed in a new window.");
            openWindow({ automaton: full });
            done();
          }}
        >
          Do All
        </Btn>
      </div>
      <FitView a={all ? full : a} />
    </div>
  );
}

// ── FA to RE ─────────────────────────────────────────────────────

export function FaToRePane({ a: source }: { a: Automaton }) {
  const { a, ops } = useLocalAutomaton(() => ({ ...source, states: source.states.map((s) => ({ ...s, label: undefined })) }));
  /** Old final states not yet connected to the new one */
  const [old, setOld] = useState<string[]>([]);
  const finals = a.states.filter((s) => s.final);
  const pairs = J.parallelPairs(a);
  const missing = J.missingPairs(a);
  const step =
    finals.length !== 1 || finals[0].initial ? "final" : old.length ? "connect" : pairs.length ? "reform" : missing.length ? "empty" : a.states.length > 2 ? "remove" : "done";
  const L = J.emptySym();
  const [title, detail] = {
    final: ["Make Single Noninitial Final State", "Create a new state to make a single final state."],
    connect: ["Make Single Noninitial Final State", `Put ${L}-transitions from old final states to new. ${old.length} more ${L}-transitions needed.`],
    reform: ["Reform Transitions", `Use the collapse tool to turn multiple transitions to one. ${pairs.length} more collapses needed.`],
    empty: ["Reform Transitions", `Put empty transitions between states with no transitions. ${missing.length} more empty transitions needed.`],
    remove: ["Remove States", `Use the collapse state tool to remove nonfinal, noninitial states. ${a.states.length - 2} more removals needed.`],
    done: ["Generalized Transition Graph Finished!", step === "done" ? J.finalRegex(a) : ""],
  }[step];
  const wrong = () => jAlert("That action is inappropriate for this step!", "Out of Order", "error");

  const newFinal = (at: { x: number; y: number }) => {
    setOld(finals.map((s) => s.id));
    ops.apply((x) => J.addFinal(x, at));
  };
  const connect = (ids: string[]) => {
    ops.apply((x) => ({ ...x, transitions: [...x.transitions, ...ids.map((id) => ({ id: uid("t"), from: id, to: x.states.find((s) => s.final)!.id, read: "" }))] }));
    setOld((o) => o.filter((id) => !ids.includes(id)));
  };
  const doIt = () => {
    if (step === "final") newFinal({ x: Math.max(...a.states.map((s) => s.x)) + 120, y: a.states.reduce((n, s) => n + s.y, 0) / a.states.length + 40 });
    else if (step === "connect") connect(old);
    else if (step === "reform") ops.apply((x) => J.parallelPairs(x).reduce((y, [i, j]) => J.collapse(y, i, j), x));
    else if (step === "empty") ops.apply((x) => J.addEmpty(x, J.missingPairs(x)));
    else if (step === "remove") ops.apply((x) => x.states.filter((s) => !s.initial && !s.final).reduce((y, s) => J.removeState(y, s.id), x));
    else jAlert("You're done.  Go away.", "You're Done!");
  };

  return (
    <div className="jf-col jf-grow">
      <div style={{ padding: "0 2px", userSelect: "text" }}>
        {title}
        <br />
        {detail}
      </div>
      <EditorPane
        a={a}
        ops={ops}
        text={(t) => t.read || L}
        tools={[
          ARROW,
          { id: "state", mode: "create", icon: icons.state, tip: "(S)tate Creator", key: "s" },
          { id: "link", mode: "link", icon: icons.transition, tip: "(T)ransition Creator", key: "t" },
          { id: "collapse", mode: "click", icon: icons.collapse, tip: "Transition (C)ollapser", key: "c" },
          { id: "remove", mode: "click", icon: icons.collapseState, tip: "State C(o)llapser", key: "o" },
        ]}
        onCreate={(_, at) => {
          if (step === "final") newFinal(at);
          else wrong();
        }}
        onLink={(_, from, to) => {
          if (!to) return;
          if (step === "connect") {
            if (!to.final) jAlert("Transitions must go to the new final state!", "Bad Destination", "error");
            else if (!old.includes(from)) jAlert("Transitions must come from an old final state!", "Bad Source", "error");
            else connect([from]);
          } else if (step === "empty") {
            if (missing.some(([i, j]) => i === from && j === to.id)) ops.apply((x) => J.addEmpty(x, [[from, to.id]]));
            else jAlert("Transitions must go between states with no transitions!", "Transition Already Exists", "error");
          } else wrong();
        }}
        onClick={(tool, hit) => {
          if (tool === "collapse") {
            const t = hit.transition;
            if (!t) return;
            if (step !== "reform") return void wrong();
            if (!pairs.some(([i, j]) => i === t.from && j === t.to)) return void jAlert("Collapse requires 2 or more transitions!", "Too Few Transitions", "error");
            ops.apply((x) => J.collapse(x, t.from, t.to));
          } else if (hit.state) {
            const s = hit.state;
            if (step !== "remove") return void wrong();
            if (s.initial) return void jAlert("The initial state cannot be removed!", "Initial State Selected", "error");
            if (s.final) return void jAlert("The final state cannot be removed!", "Final State Selected", "error");
            ops.apply((x) => J.removeState(x, s.id));
          }
        }}
        buttons={
          <>
            <span className="gap" />
            <Btn onClick={doIt}>Do It</Btn>
            <Btn onClick={() => (step === "done" ? openWindow({ automaton: emptyAutomaton("fa"), regex: J.finalRegex(a) }) : jAlert("The conversion has not yet finished.", "Not Finished", "error"))}>Export</Btn>
          </>
        }
      />
    </div>
  );
}

// ── RE to NFA ────────────────────────────────────────────────────

export function ReToFaPane({ regex, done }: { regex: string; done: () => void }) {
  const { a, ops } = useLocalAutomaton(() => J.regexStart(regex));
  const left = J.complexTransitions(a);
  const all = (x: Automaton) => {
    for (let t = J.complexTransitions(x)[0]; t; t = J.complexTransitions(x)[0]) x = J.splitRegex(x, t.id);
    return x;
  };
  return (
    <div className="jf-col jf-grow">
      <div style={{ padding: "0 2px" }}>
        {left.length ? "Welcome to the converter." : "The automaton is complete."}
        <br />
        {left.length ? `${left.length} more resolutions needed.` : '"Export" will put it in a new window.'}
      </div>
      <EditorPane
        a={a}
        ops={ops}
        text={(t) => t.read || J.emptySym()}
        tools={[ARROW, { id: "split", mode: "click", icon: icons.split, tip: "(D)e-expressionify Transition", key: "d" }]}
        onClick={(_, hit) => {
          if (!hit.transition) return;
          if (left.includes(hit.transition)) ops.apply((x) => J.splitRegex(x, hit.transition!.id));
          else jAlert("That's as good as it gets.", "No Action Necessary");
        }}
        buttons={
          <>
            <span className="gap" />
            <Btn disabled={!left.length} onClick={() => ops.apply((x) => J.splitRegex(x, left[0].id))}>
              Do Step
            </Btn>
            <Btn disabled={!left.length} onClick={() => ops.apply(all)}>
              Do All
            </Btn>
            <Btn
              disabled={!!left.length}
              onClick={() => {
                openWindow({ automaton: a });
                done();
              }}
            >
              Export
            </Btn>
          </>
        }
      />
    </div>
  );
}

// ── Automaton to grammar ─────────────────────────────────────────

export function GrammarRows({ rules, size }: { rules: Production[]; size: number }) {
  return (
    <div className="jf-grow" style={{ overflow: "auto", border: "1px solid #7a8a99" }}>
      <table className="jf-table big" style={{ fontSize: Math.max(8, (size / 220) * 20) }}>
        <thead style={{ fontSize: 12 }}>
          <tr>
            <th style={{ width: "25%" }}>LHS</th>
            <th style={{ width: 30 }} />
            <th>RHS</th>
          </tr>
        </thead>
        <tbody>
          {rules.map((p, i) => (
            <tr key={i}>
              <td>{p.l}</td>
              <td style={{ textAlign: "center" }}>→</td>
              <td>{p.r || J.emptySym()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function GrammarPane({ a: source }: { a: Automaton }) {
  const { a, rules } = useMemo(() => {
    if (source.type === "pda") return { a: source, rules: J.pdaToGrammar(source) };
    const { vars, rules } = J.faToGrammar(source);
    return { a: { ...source, states: source.states.map((s) => ({ ...s, label: vars.get(s.id) })) }, rules };
  }, [source]);
  const [made, setMade] = useState<Set<string>>(new Set());
  const [size, setSize] = useState(220);
  const [left, setLeft] = useState<Set<string>>(new Set());
  const rest = [...new Set(rules.map((r) => r.from))].filter((id) => !made.has(id));
  const add = (ids: string[]) => {
    setLeft(new Set());
    setMade((m) => new Set([...m, ...ids]));
  };
  return (
    <div className="jf-col jf-grow">
      <div className="jf-bar">
        <Btn title="Shows the productions for one object." onClick={() => add(rest.slice(0, 1))}>
          Hint
        </Btn>
        <Btn title="Shows all productions remaining." onClick={() => add(rest)}>
          Show All
        </Btn>
        <span className="gap" />
        <Btn title="Highlights remaining objects to convert." onClick={() => setLeft(new Set(rest))}>
          What&apos;s Left?
        </Btn>
        <Btn
          title="Exports a finished grammar to a new window."
          onClick={() => {
            if (rest.length) {
              setLeft(new Set(rest));
              return jAlert("Conversion unfinished!  Objects to convert are highlighted.", "Conversion Unfinished", "error");
            }
            try {
              const grammar = a.type === "pda" ? J.nameTriples(a, rules) : rules.map(({ l, r }) => ({ l, r }));
              grammar.sort((x, y) => Number(y.l === "S") - Number(x.l === "S"));
              openWindow({ automaton: emptyAutomaton("fa"), grammar });
            } catch (e) {
              jAlert((e as Error).message, "Error", "error");
            }
          }}
        >
          Export
        </Btn>
      </div>
      <Split dir="row" at={0.6}>
        <FitView
          a={a}
          selected={left}
          marked={left}
          onPick={(h) => {
            const id = h.state?.id ?? h.transition?.id;
            if (!id) return;
            if (!rules.some((r) => r.from === id)) jAlert("There are no productions for that object!");
            else if (made.has(id)) jAlert("This object has already been converted!");
            else add([id]);
          }}
        />
        <GrammarRows rules={rules.filter((r) => made.has(r.from))} size={size} />
      </Split>
      <Slider label="Table Text Size" value={size} set={setSize} max={600} />
    </div>
  );
}
