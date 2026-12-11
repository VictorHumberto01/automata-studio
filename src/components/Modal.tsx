"use client";

import { useEffect } from "react";
import { create } from "zustand";
import { X } from "lucide-react";

const useModal = create<{ title: string; body: React.ReactNode }>(() => ({ title: "", body: null }));

export const showModal = (title: string, body: React.ReactNode) => useModal.setState({ title, body });
export const closeModal = () => useModal.setState({ body: null });
export const modalOpen = () => useModal.getState().body !== null;

export function ModalHost() {
  const { title, body } = useModal();
  useEffect(() => {
    if (body === null) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && closeModal();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [body]);
  if (body === null) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-6" onPointerDown={(e) => e.target === e.currentTarget && closeModal()}>
      <div role="dialog" aria-label={title} className="animate-pop flex max-h-full w-[420px] flex-col rounded-2xl border border-border bg-elev p-4 shadow-pop">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-text">{title}</h2>
          <button aria-label="Fechar" className="grid h-7 w-7 place-items-center rounded-lg text-muted hover:bg-panel-2 hover:text-text" onClick={closeModal}>
            <X size={14} />
          </button>
        </div>
        <div className="min-h-0 overflow-auto">{body}</div>
      </div>
    </div>
  );
}
