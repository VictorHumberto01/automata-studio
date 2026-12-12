"use client";

import { useEffect, useState } from "react";
import { electron } from "@/lib/platform";
import { cx } from "./ui";

/**
 * Windows and Linux: the app draws its own title bar, so it carries the window's buttons too.
 * (On macOS the system puts its buttons over the bar, on the left.)
 */
export function WindowControls() {
  const api = electron();
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    const check = () => setMaximized(window.outerWidth >= screen.availWidth && window.outerHeight >= screen.availHeight);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);
  // macOS has the system's, and a tablet has no windows
  if (!api?.windowControl || !["win32", "linux"].includes(api.platform)) return null;
  const control = api.windowControl;
  const button = (label: string, action: "minimize" | "maximize" | "close", icon: React.ReactNode) => (
    <button
      title={label}
      aria-label={label}
      className={cx(
        "no-drag grid h-11 w-12 place-items-center text-muted transition-colors hover:text-text",
        action === "close" ? "hover:bg-[#e81123] hover:!text-white" : "hover:bg-panel-2"
      )}
      onClick={() => control(action)}
    >
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1">
        {icon}
      </svg>
    </button>
  );
  return (
    <div className="-mr-2 ml-1 flex self-stretch">
      {button("Minimizar", "minimize", <path d="M0 5.5h10" />)}
      {button(
        maximized ? "Restaurar" : "Maximizar",
        "maximize",
        maximized ? <path d="M2.5 2.5V.5h7v7h-2M.5 2.5h7v7h-7z" /> : <rect x=".5" y=".5" width="9" height="9" />
      )}
      {button("Fechar", "close", <path d="M.5.5l9 9M9.5.5l-9 9" />)}
    </div>
  );
}
