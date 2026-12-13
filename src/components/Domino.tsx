"use client";

import { Pair, symbolsOf } from "@/lib/pcp";
import { Badge, cx } from "./ui";

export function HighlightedString({
  value,
  highlightSpecial = false,
  className,
}: {
  value: string;
  highlightSpecial?: boolean;
  className?: string;
}) {
  if (!value) {
    return <span className={cx("font-mono italic text-faint", className)}>ε</span>;
  }
  if (!highlightSpecial) {
    return <span className={cx("font-mono", className)}>{value}</span>;
  }
  const syms = symbolsOf(value);
  return (
    <span className={cx("font-mono", className)}>
      {syms.map((ch, i) => {
        if (ch === "*") {
          return (
            <span key={i} className="rounded bg-warn-soft px-0.5 font-bold text-warn">
              *
            </span>
          );
        }
        if (ch === "$") {
          return (
            <span key={i} className="rounded bg-ok-soft px-0.5 font-bold text-ok">
              $
            </span>
          );
        }
        return <span key={i}>{ch}</span>;
      })}
    </span>
  );
}

export interface DominoProps {
  pair: Pair;
  index: number;
  highlightSpecial?: boolean;
  tag?: string;
  tone?: "default" | "accent" | "ok" | "warn";
  compact?: boolean;
}

export function Domino({
  pair,
  index,
  highlightSpecial = false,
  tag,
  tone = "default",
  compact = false,
}: DominoProps) {
  const badgeTone = tone === "default" ? "neutral" : tone;

  return (
    <div
      role="group"
      aria-label={`Par ${index}: topo ${pair.top || "vazio"}, base ${pair.bottom || "vazio"}`}
      className={cx(
        "inline-flex shrink-0 select-text flex-col overflow-hidden rounded-xl border bg-elev transition-colors",
        compact ? "min-w-[60px]" : "min-w-[82px]",
        tone === "default" && "border-border-strong",
        tone === "accent" && "border-accent ring-1 ring-accent/30",
        tone === "ok" && "border-ok ring-1 ring-ok/30",
        tone === "warn" && "border-warn ring-1 ring-warn/30"
      )}
    >
      <div
        className={cx(
          "flex items-center justify-between gap-1.5 border-b border-border bg-panel-2",
          compact ? "px-2 py-1" : "px-2.5 py-1.5"
        )}
      >
        <span
          className={cx(
            "font-mono font-bold",
            compact ? "text-[10px]" : "text-[11px]",
            tone === "accent" && "text-accent",
            tone === "ok" && "text-ok",
            tone === "warn" && "text-warn",
            tone === "default" && "text-muted"
          )}
        >
          Par {index}
        </span>
        {tag && (
          <Badge tone={badgeTone} className={cx(compact && "px-1 py-0 text-[10px]")}>
            {tag}
          </Badge>
        )}
      </div>

      <div
        className={cx(
          "border-b border-border-strong text-center whitespace-nowrap text-text",
          compact ? "px-2.5 py-1.5 text-[12px]" : "px-3.5 py-2 text-[14px]"
        )}
      >
        <HighlightedString value={pair.top} highlightSpecial={highlightSpecial} />
      </div>

      <div
        className={cx(
          "text-center whitespace-nowrap text-text",
          compact ? "px-2.5 py-1.5 text-[12px]" : "px-3.5 py-2 text-[14px]"
        )}
      >
        <HighlightedString value={pair.bottom} highlightSpecial={highlightSpecial} />
      </div>
    </div>
  );
}
