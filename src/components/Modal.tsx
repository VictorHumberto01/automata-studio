"use client";

import { useEffect } from "react";
import { create } from "zustand";
import { X } from "lucide-react";
import { Button } from "./ui";

const useModal = create<{ title: string; body: React.ReactNode; onClose?: () => void }>(() => ({ title: "", body: null }));

export function closeModal() {
  const { onClose } = useModal.getState();
  useModal.setState({ body: null, onClose: undefined });
  onClose?.();
}

export function showModal(title: string, body: React.ReactNode, onClose?: () => void) {
  closeModal();
  useModal.setState({ title, body, onClose });
}

/** Asks the user to confirm something */
export function askConfirm(message: string, yes: string): Promise<boolean> {
  return new Promise((resolve) => {
    let answer = false;
    const close = (v: boolean) => {
      answer = v;
      closeModal();
    };
    showModal(
      message,
      <div className="flex justify-end gap-2">
        <Button onClick={() => close(false)}>Cancelar</Button>
        <Button variant="danger" autoFocus onClick={() => close(true)}>
          {yes}
        </Button>
      </div>,
      () => resolve(answer)
    );
  });
}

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
      <div role="dialog" aria-label={title} className="animate-pop flex max-h-full w-[520px] flex-col rounded-2xl border border-border bg-elev p-4 shadow-pop">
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
