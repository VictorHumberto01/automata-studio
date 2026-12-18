"use client";

/** Menus shared by the macOS menu bar, the hamburger menu and JFLAP mode's windows. */

import { useEffect, useRef } from "react";
import { electron } from "./platform";

export type MenuItem =
  | "-"
  | {
      label: string;
      /** In Electron's format: "CmdOrCtrl+Shift+S" */
      accel?: string;
      act?: () => void;
      off?: boolean;
      checked?: boolean;
      sub?: MenuItem[];
      /** Native behaviour, only in the macOS menu bar */
      role?: string;
    };

export interface Menu {
  label: string;
  items: MenuItem[];
}

export const accel = (key: string, shift = false) => `CmdOrCtrl+${shift ? "Shift+" : ""}${key}`;

const isMac = () => /Mac/.test(navigator.platform);

/** "⌘" on a Mac, "Ctrl" elsewhere */
export const modKey = () => (isMac() ? "⌘" : "Ctrl");

/** How a shortcut is shown to the user */
export function accelLabel(a: string): string {
  const key = a.split("+").pop()!;
  const shift = a.includes("Shift");
  const name = key === "Escape" ? "Esc" : key;
  return isMac() ? `${shift ? "⇧" : ""}⌘${name}` : `Ctrl+${shift ? "Shift+" : ""}${name}`;
}

/** The keys of a shortcut, one by one: ["⇧", "⌘", "Z"] on a Mac, ["Ctrl", "Shift", "Z"] elsewhere */
export function accelKeys(a: string): string[] {
  const key = a.split("+").pop()!;
  const shift = a.includes("Shift");
  const name = key === "Escape" ? "Esc" : key;
  return isMac() ? [...(shift ? ["⇧"] : []), "⌘", name] : ["Ctrl", ...(shift ? ["Shift"] : []), name];
}

/** On macOS the menus go to the system's menu bar, which also handles their shortcuts. */
export const nativeMenus = () => electron()?.platform === "darwin" && !!electron()?.setMenus;

const strip = (items: MenuItem[], path: string): unknown[] =>
  items.map((it, i) =>
    it === "-"
      ? { type: "separator" }
      : {
          label: it.label,
          ...(it.accel && { accelerator: it.accel }),
          ...(it.role ? { role: it.role } : { id: `${path}.${i}` }),
          ...(it.off && { enabled: false }),
          ...(it.checked !== undefined && { type: "checkbox", checked: it.checked }),
          ...(it.sub && { submenu: strip(it.sub, `${path}.${i}`) }),
        }
  );

const find = (items: MenuItem[], a: string): Exclude<MenuItem, "-"> | undefined => {
  for (const it of items) {
    if (it === "-") continue;
    if (it.accel === a && !it.role) return it;
    const sub = it.sub && find(it.sub, a);
    if (sub) return sub;
  }
};

const inField = () => !!document.activeElement?.closest("input, textarea");

/** Puts the menus in the menu bar (macOS) or just answers to their shortcuts. `blocked` is true under a dialog. */
export function useMenus(menus: Menu[], blocked: () => boolean) {
  const ref = useRef({ menus, blocked });
  ref.current = { menus, blocked };
  const native = nativeMenus();
  const spec = native ? JSON.stringify(menus.map((m, i) => ({ label: m.label, submenu: strip(m.items, String(i)) }))) : "";

  useEffect(() => {
    if (native) electron()!.setMenus!(JSON.parse(spec));
  }, [native, spec]);

  useEffect(() => {
    const run = (it: Exclude<MenuItem, "-"> | undefined) => {
      if (!it || it.off) return;
      // Inside text fields, undo is the field's own
      if (inField() && /\+Z$/.test(it.accel ?? "")) return void document.execCommand(it.accel!.includes("Shift") ? "redo" : "undo");
      if (!ref.current.blocked()) it.act?.();
    };
    if (native)
      return electron()!.onMenu((channel) => {
        if (!channel.startsWith("item:")) return;
        const [m, ...path] = channel.slice(5).split(".").map(Number);
        let items: MenuItem[] | undefined = ref.current.menus[m]?.items;
        let it: MenuItem | undefined;
        for (const i of path) {
          it = items?.[i];
          items = it && it !== "-" ? it.sub : undefined;
        }
        run(it === "-" ? undefined : it);
      });
    const onKey = (e: KeyboardEvent) => {
      if (!(isMac() ? e.metaKey : e.ctrlKey) || e.altKey) return;
      const it = find(ref.current.menus.flatMap((m) => m.items), accel(e.key === "Escape" ? e.key : e.key.toUpperCase(), e.shiftKey));
      if (!it || (inField() && /\+Z$/.test(it.accel!))) return;
      e.preventDefault();
      run(it);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [native]);
}
