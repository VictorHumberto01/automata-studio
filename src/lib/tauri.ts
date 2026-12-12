"use client";

/** On Tauri, offers the same API as Electron's preload script, so the rest of the interface needn't know. */

import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { browserPick, type ElectronAPI } from "./platform";
import type { Doc } from "./store";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** Android has no file dialogs: what is open is kept in the app itself, between runs */
const ANDROID_DOCS = "androidDocs";

if (isTauri) {
  const ua = navigator.userAgent;
  const android = /Android/.test(ua);
  const api: ElectronAPI = {
    isElectron: true,
    platform: android ? "android" : /Mac/.test(ua) ? "darwin" : /Win/.test(ua) ? "win32" : "linux",
    // A file chosen on Android has no path to save back to
    openFile: () => (android ? browserPick().then((f) => f && { ...f, filePath: "" }) : invoke("file_open")),
    saveFile: (opts) => invoke("file_save", { opts }),
    onMenu: (cb) => {
      const off = getCurrentWebviewWindow().listen<string>("menu", (e) => cb(e.payload));
      return () => void off.then((f) => f());
    },
    setTheme: (opts) => invoke("theme_set", { opts }),
    takeSession: android
      ? async () => ({ jflap: localStorage.getItem("jflapMode") === "1" && localStorage.getItem("accent") === "jflap", docs: JSON.parse(localStorage.getItem(ANDROID_DOCS) ?? "[]") as Doc[] })
      : () => invoke("session_take"),
    putSession: android ? (docs) => localStorage.setItem(ANDROID_DOCS, JSON.stringify(docs)) : (docs) => void invoke("session_put", { docs }),
    // Android has a single window: JFLAP mode draws its windows inside it, as in a browser
    ...(!android && {
      otherDocs: () => invoke("session_others"),
      setJflap: (opts) => invoke("jflap_set", opts),
      jflapOpen: (doc) => invoke("jflap_open", { doc }),
      windowControl: (action) => void invoke("window_control", { action }),
    }),
    setMenus: (menus) => void invoke("menus_set", { menus }),
  };
  window.electronAPI = api;
  window.print = () => void invoke("window_control", { action: "print" });
  // The web view's own ways to reload the page would throw the open documents away
  window.addEventListener("contextmenu", (e) => {
    if (!(e.target as Element).closest?.("input, textarea")) e.preventDefault();
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "F5" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "r")) e.preventDefault();
  });
  // Links that leave the app open in the browser
  document.addEventListener("click", (e) => {
    const a = (e.target as Element).closest?.<HTMLAnchorElement>('a[target="_blank"]');
    if (!a) return;
    e.preventDefault();
    invoke("url_open", { url: a.href });
  });
}
