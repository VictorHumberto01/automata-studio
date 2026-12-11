"use client";

/** On Tauri, offers the same API as Electron's preload script, so the rest of the interface needn't know. */

import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import type { ElectronAPI } from "./platform";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

if (isTauri) {
  const ua = navigator.userAgent;
  const api: ElectronAPI = {
    isElectron: true,
    platform: /Mac/.test(ua) ? "darwin" : /Win/.test(ua) ? "win32" : "linux",
    openFile: () => invoke("file_open"),
    saveFile: (opts) => invoke("file_save", { opts }),
    onMenu: (cb) => {
      const off = getCurrentWebviewWindow().listen<string>("menu", (e) => cb(e.payload));
      return () => void off.then((f) => f());
    },
    setTheme: (opts) => invoke("theme_set", { opts }),
    takeSession: () => invoke("session_take"),
    putSession: (docs) => void invoke("session_put", { docs }),
    otherDocs: () => invoke("session_others"),
    setJflap: (opts) => invoke("jflap_set", opts),
    jflapOpen: (doc) => invoke("jflap_open", { doc }),
    setMenus: (menus) => void invoke("menus_set", { menus }),
    windowControl: (action) => void invoke("window_control", { action }),
  };
  window.electronAPI = api;
  window.print = () => void invoke("window_control", { action: "print" });
  // Links that leave the app open in the browser
  document.addEventListener("click", (e) => {
    const a = (e.target as Element).closest?.<HTMLAnchorElement>('a[target="_blank"]');
    if (!a) return;
    e.preventDefault();
    invoke("url_open", { url: a.href });
  });
}
