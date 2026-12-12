"use client";

/** Updates of the desktop app, from the releases on GitHub (only in the Tauri app). */

import { isTauri } from "./tauri";

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(command, args);
}

// Android gets new versions from a store
export const canUpdate = () => isTauri && !/Android/.test(navigator.userAgent);

/**
 * The version there is to update to, or null. Unless `again`, only the first window asks, once per run.
 * @throws when GitHub can't be reached, if `again`
 */
export async function findUpdate(again = false): Promise<string | null> {
  if (!canUpdate()) return null;
  try {
    return await call<string | null>("update_check", { again });
  } catch (e) {
    if (again) throw new Error(String(e));
    return null;
  }
}

/** Downloads and installs it, then restarts the app */
export const installUpdate = () => call<void>("update_install");
