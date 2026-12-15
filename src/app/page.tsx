"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, AlertCircle, Info } from "lucide-react";
import { adoptDocs, useActiveDoc, useActiveReduction, useStore } from "@/lib/store";
import { useMenus } from "@/lib/menu";
import "@/lib/tauri"; // before anything asks for electron()
import { electron } from "@/lib/platform";
import { TopBar } from "@/components/TopBar";
import { Home } from "@/components/Home";
import { DocView } from "@/components/DocView";
import { ReductionView } from "@/components/ReductionView";
import { useAppMenus } from "@/components/AppMenus";
import { ModalHost, modalOpen } from "@/components/Modal";
import { UpdateNotice } from "@/components/UpdateNotice";
import { JflapApp } from "@/components/jflap/JflapApp";
import { cx } from "@/components/ui";
import { DEFAULT_ACCENT, JFLAP_KEY, ThemeMode, hasAccent } from "@/lib/theme";

export default function Page() {
  const jflapMode = useStore((s) => s.jflapMode);
  // Which interface to show is only known in the browser
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // Adopt what the pre-paint script applied, then sync Electron's native theme and menu
    const root = document.documentElement;
    useStore.getState().loadCustomThemes();
    const mode = (["system", "light", "dark"].includes(root.dataset.mode ?? "") ? root.dataset.mode : "system") as ThemeMode;
    useStore.setState({
      themeMode: mode,
      resolvedTheme: root.classList.contains("dark") ? "dark" : "light",
      accent: hasAccent(root.dataset.accent ?? "") ? root.dataset.accent! : DEFAULT_ACCENT,
    });
    useStore.getState().setThemeMode(mode);

    const api = electron();
    (async () => {
      const session = await api?.takeSession?.();
      const jflap = session ? session.jflap : root.dataset.accent === "jflap" && localStorage.getItem(JFLAP_KEY) === "1";
      if (jflap && root.dataset.accent !== "jflap") useStore.getState().setAccent("jflap");
      // Documents handed over by the window this one replaces
      if (session?.docs.length && !useStore.getState().docs.length)
        useStore.setState(jflap ? { docs: session.docs, activeId: session.docs[0].id } : adoptDocs(session.docs));
      useStore.setState({ jflapMode: jflap });
      setReady(true);
    })();
  }, []);

  // Follow the OS appearance live while in "system" mode
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => useStore.getState().syncSystemTheme();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (useStore.getState().docs.some((d) => d.dirty) && !electron()) e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  if (!ready) return <div className="h-screen bg-bg" />;
  return jflapMode ? <JflapApp /> : <ModernApp />;
}

function ModernApp() {
  const doc = useActiveDoc();
  const reduction = useActiveReduction();
  const toast = useStore((s) => s.toast);
  const menus = useAppMenus();
  useMenus(menus, modalOpen);

  return (
    <div className="flex h-screen flex-col">
      <TopBar menus={menus} />
      {doc ? <DocView key={doc.id} doc={doc} /> : reduction ? <ReductionView key={reduction.id} doc={reduction} /> : <Home />}
      <ModalHost />
      <UpdateNotice />
      {toast && (
        <div className="pointer-events-none fixed bottom-5 left-1/2 z-50 -translate-x-1/2">
          <div
            key={toast.id}
            className={cx(
              "animate-pop flex items-center gap-2 rounded-xl border bg-elev px-3.5 py-2 text-[13px] font-medium shadow-pop",
              toast.kind === "error" ? "border-bad/40 text-bad" : toast.kind === "ok" ? "border-ok/30 text-text" : "border-border text-text"
            )}
          >
            {toast.kind === "error" ? (
              <AlertCircle size={15} />
            ) : toast.kind === "ok" ? (
              <CheckCircle2 size={15} className="text-ok" />
            ) : (
              <Info size={15} className="text-accent" />
            )}
            {toast.text}
          </div>
        </div>
      )}
    </div>
  );
}
