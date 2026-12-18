"use client";

/** The editor's tool rail: tools to pick one of, then actions and view toggles, each with a tooltip that names it and its shortcut. */

import { ReactNode, useEffect, useRef, useState } from "react";
import { cx } from "./ui";

/** Once a tooltip has shown, the next one shows at once while the pointer moves along the rail */
let warmUntil = 0;
const DELAY = 350;
const WARM = 450;

export function Tooltip({ label, keys, description, children }: { label: string; keys?: string[]; description?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const show = () => {
    clearTimeout(timer.current);
    if (Date.now() < warmUntil) setOpen(true);
    else timer.current = setTimeout(() => setOpen(true), DELAY);
  };
  const hide = () => {
    clearTimeout(timer.current);
    if (open) warmUntil = Date.now() + WARM;
    setOpen(false);
  };

  return (
    // The wrapper listens, so that disabled buttons explain themselves too
    <div
      className="relative"
      onPointerEnter={show}
      onPointerLeave={hide}
      onPointerDown={hide}
      onFocus={(e) => e.target.matches(":focus-visible") && setOpen(true)}
      onBlur={hide}
    >
      {children}
      {open && (
        <div
          role="tooltip"
          className="tooltip-in pointer-events-none absolute left-full top-1/2 z-50 ml-2.5 w-max max-w-64 -translate-y-1/2 rounded-lg border border-border bg-elev px-2.5 py-1.5 shadow-pop"
        >
          {/* The nub pointing at the button */}
          <span className="absolute -left-[5px] top-1/2 h-2.5 w-2.5 -translate-y-1/2 rotate-45 border-b border-l border-border bg-elev" />
          <div className="relative flex items-center gap-3">
            <span className="text-[12px] font-semibold text-text">{label}</span>
            {keys && (
              <span className="ml-auto flex gap-1">
                {keys.map((k) => (
                  <kbd key={k} className="min-w-5 rounded border border-border-strong bg-panel-2 px-1 text-center font-sans text-[11px] font-medium leading-[18px] text-muted">
                    {k}
                  </kbd>
                ))}
              </span>
            )}
          </div>
          {description && <p className="relative mt-0.5 text-[11.5px] leading-snug text-muted">{description}</p>}
        </div>
      )}
    </div>
  );
}

type Look = "tool" | "toggle" | "action";

export function RailButton({
  label,
  keys,
  description,
  look = "action",
  active = false,
  badge,
  disabled,
  onClick,
  children,
}: {
  label: string;
  keys?: string[];
  description?: string;
  look?: Look;
  active?: boolean;
  /** The key that picks a tool, shown in its corner */
  badge?: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip label={label} keys={keys} description={description}>
      <button
        aria-label={label}
        aria-pressed={look === "action" ? undefined : active}
        disabled={disabled}
        onClick={onClick}
        className={cx(
          "relative grid h-9 w-9 place-items-center rounded-lg transition-colors",
          "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
          "disabled:pointer-events-none disabled:opacity-35",
          look === "tool" && (active ? "bg-accent text-accent-fg shadow-sm" : "text-muted hover:bg-elev hover:text-text"),
          look === "toggle" && (active ? "bg-accent-soft text-accent ring-1 ring-accent/40" : "text-muted hover:bg-panel-2 hover:text-text"),
          look === "action" && "text-muted hover:bg-panel-2 hover:text-text"
        )}
      >
        {children}
        {badge && (
          <span
            aria-hidden
            className={cx("absolute bottom-[3px] right-[4px] font-mono text-[8.5px] font-semibold leading-none", active ? "text-accent-fg/75" : "text-faint")}
          >
            {badge}
          </span>
        )}
        {look === "toggle" && active && <span aria-hidden className="absolute right-[5px] top-[5px] h-1.5 w-1.5 rounded-full bg-accent" />}
      </button>
    </Tooltip>
  );
}

/** A group of the rail; tools sit in a well, to read as "pick one" */
export function RailGroup({ well, label, children }: { well?: boolean; label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className={cx("flex flex-col items-center gap-0.5", well && "rounded-xl border border-border bg-panel-2 p-[3px]")}>
      {children}
    </div>
  );
}

export const RailDivider = () => <div className="my-1.5 h-px w-6 bg-border" />;

// Icons of the automata themselves, which an icon set doesn't have
export function StateIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 9v6M9 12h6" strokeWidth={1.6} />
    </svg>
  );
}

export function TransitionIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="6" cy="18" r="3.5" />
      <circle cx="18" cy="6" r="3.5" />
      <path d="M8.6 15.4L14.6 9.4" />
      <path d="M10.4 9.3h4.3v4.3" />
    </svg>
  );
}
