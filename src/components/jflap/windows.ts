"use client";

/** Opening and closing JFLAP windows: real ones in the app, one at a time in the browser. */

import { electron, pickFile, baseName } from "@/lib/platform";
import { Content, parseJflap } from "@/lib/jflap";
import { Doc, useStore } from "@/lib/store";
import { uid } from "@/lib/types";
import { jAlert } from "./swing";

let untitled = 0;

export async function openWindow(c: Content & { title?: string; filePath?: string }) {
  const doc: Doc = { id: uid("doc"), title: "", past: [], future: [], dirty: false, sim: null, batch: "", fitNonce: 0, ...c };
  const api = electron();
  if (api?.jflapOpen) return api.jflapOpen(doc);
  // openDoc makes an id of its own
  const { automaton, id: _, ...rest } = doc;
  useStore.getState().openDoc(automaton, undefined, { ...rest, title: doc.title || `untitled${++untitled}` });
}

/** JFLAP's start window */
export function showNew() {
  const api = electron();
  if (api?.jflapOpen) api.jflapOpen(null);
  else useStore.getState().setActive(null);
}

export async function openFileWindow() {
  try {
    const f = await pickFile();
    if (f) await openWindow({ ...parseJflap(f.content, f.name), title: baseName(f.name), filePath: f.filePath });
  } catch (e) {
    jAlert((e as Error).message, "Read Error", "error");
  }
}

/** Documents in the other windows */
export async function otherDocs(): Promise<Doc[]> {
  const api = electron();
  if (api?.otherDocs) return api.otherDocs();
  const { docs, activeId } = useStore.getState();
  return docs.filter((d) => d.id !== activeId);
}

export function closeWindow() {
  const api = electron();
  if (api?.windowControl) return api.windowControl("close");
  const { activeId, closeDoc, setActive } = useStore.getState();
  if (activeId) closeDoc(activeId);
  setActive(null);
}
