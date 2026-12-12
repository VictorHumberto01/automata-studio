"use client";

import { useEffect, useState } from "react";
import { Download, X } from "lucide-react";
import { useStore } from "@/lib/store";
import { findUpdate, installUpdate } from "@/lib/updates";
import { askConfirm } from "./Modal";
import { Button } from "./ui";

/** Says when there is a new version, and installs it when asked */
export function UpdateNotice() {
  const [version, setVersion] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // After the app is up, without getting in its way
    const t = setTimeout(() => findUpdate().then(setVersion), 4000);
    const asked = (e: Event) => setVersion((e as CustomEvent<string>).detail);
    window.addEventListener("update-found", asked);
    return () => {
      clearTimeout(t);
      window.removeEventListener("update-found", asked);
    };
  }, []);

  if (!version) return null;

  const install = async () => {
    const unsaved = useStore.getState().docs.filter((d) => d.dirty);
    if (unsaved.length && !(await askConfirm(`O app vai reiniciar, e ${unsaved.length === 1 ? "um autômato não salvo será perdido" : `${unsaved.length} autômatos não salvos serão perdidos`}.`, "Reiniciar mesmo assim"))) return;
    setBusy(true);
    try {
      await installUpdate();
    } catch (e) {
      setBusy(false);
      useStore.getState().showToast(`Não consegui atualizar: ${(e as Error).message ?? e}`, "error");
    }
  };

  return (
    <div role="status" className="animate-pop fixed bottom-5 right-5 z-50 w-72 rounded-2xl border border-border bg-elev p-4 shadow-pop">
      <div className="flex items-start gap-3">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
          <Download size={15} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold text-text">Versão {version} disponível</div>
          <div className="mt-0.5 text-[12px] text-muted">Leva alguns segundos e reinicia o app.</div>
        </div>
        <button aria-label="Agora não" className="text-faint hover:text-text" onClick={() => setVersion(null)}>
          <X size={14} />
        </button>
      </div>
      <Button variant="primary" className="mt-3 w-full" onClick={install} disabled={busy}>
        {busy ? "Baixando…" : "Atualizar e reiniciar"}
      </Button>
    </div>
  );
}
