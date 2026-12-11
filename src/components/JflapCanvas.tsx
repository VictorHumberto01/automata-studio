"use client";

/** Canvas shapes of the JFLAP theme: the look of the classic Java app, drawn in SVG. */

import { Note, State, Transition } from "@/lib/types";
import { EdgeGeom, JFLAP_R as R } from "@/lib/geometry";

const FONT = "var(--font-sans)";
/** JFLAP's teal for "Highlight Nondeterminism" */
const NONDET = "#64c8c8";
const HIGHLIGHT = "#ff0000";

/** Open "V" arrowhead: 15 units long, 18° to each side. */
export function JflapArrowMarker({ id = "arrow-jflap" }: { id?: string }) {
  return (
    <marker
      id={id}
      viewBox="0 0 16 12"
      refX="15"
      refY="6"
      markerWidth="16"
      markerHeight="12"
      markerUnits="userSpaceOnUse"
      orient="auto"
    >
      <path d="M0.7 1.4 L15 6 L0.7 10.6" fill="none" style={{ stroke: "var(--edge)" }} strokeWidth={1} />
    </marker>
  );
}

export function JflapState({
  state: s,
  selected = false,
  active = false,
  accepted = false,
  dead = false,
  nondet = false,
  cursor,
}: {
  state: Pick<State, "id" | "name" | "label" | "x" | "y" | "initial" | "final">;
  /** Selected, or the current drop target of a new transition */
  selected?: boolean;
  active?: boolean;
  accepted?: boolean;
  dead?: boolean;
  nondet?: boolean;
  cursor?: string;
}) {
  const fill = accepted
    ? "color-mix(in srgb, var(--ok) 50%, var(--state-fill))"
    : dead
      ? "color-mix(in srgb, var(--bad) 55%, var(--state-fill))"
      : active || selected
        ? "var(--active-fill)"
        : nondet
          ? NONDET
          : "var(--state-fill)";
  const stroke = "var(--state-stroke)";
  const labelW = s.label ? [...s.label].length * 6.8 + 8 : 0;
  return (
    <g data-state={s.id} style={{ cursor }}>
      {s.initial && (
        <path
          d={`M ${s.x - R} ${s.y} L ${s.x - 2 * R} ${s.y - R} L ${s.x - 2 * R} ${s.y + R} Z`}
          style={{ fill: "var(--canvas)", stroke }}
          strokeWidth={1}
        />
      )}
      <circle cx={s.x} cy={s.y} r={R} style={{ fill, stroke }} strokeWidth={1} />
      {s.final && <circle cx={s.x} cy={s.y} r={R - 3} fill="none" style={{ stroke }} strokeWidth={1} />}
      <text
        x={s.x}
        y={s.y}
        textAnchor="middle"
        dominantBaseline="central"
        style={{ fill: "var(--text)", fontSize: s.name.length > 5 ? 9 : 12, fontFamily: FONT, pointerEvents: "none" }}
      >
        {s.name}
      </text>
      {s.label && (
        <g style={{ pointerEvents: "none" }}>
          <rect
            x={s.x - labelW / 2}
            y={s.y + R - 3}
            width={labelW}
            height={17}
            style={{ fill: "var(--state-fill)", stroke }}
            strokeWidth={1}
          />
          <text
            x={s.x}
            y={s.y + R + 6}
            textAnchor="middle"
            dominantBaseline="central"
            style={{ fill: "var(--text)", fontSize: 12, fontFamily: FONT }}
          >
            {s.label}
          </text>
        </g>
      )}
    </g>
  );
}

export function JflapEdge({
  edge,
  text,
  isActive = () => false,
  hiddenId,
  cursor,
  marker = "arrow-jflap",
}: {
  edge: EdgeGeom;
  text: (t: Transition) => string;
  /** Selected or just taken by the simulation */
  isActive?: (t: Transition) => boolean;
  /** Transition whose label is hidden because it is being edited */
  hiddenId?: string;
  cursor?: string;
  marker?: string;
}) {
  const highlighted = edge.transitions.some(isActive);
  return (
    <g>
      <path d={edge.path} fill="none" stroke="transparent" strokeWidth={14} data-edge={edge.transitions[0].id} style={{ cursor }} />
      {highlighted && <path data-ui d={edge.path} fill="none" stroke={HIGHLIGHT} strokeWidth={6} pointerEvents="none" />}
      <path
        d={edge.path}
        fill="none"
        style={{ stroke: "var(--edge)" }}
        strokeWidth={1}
        markerEnd={`url(#${marker})`}
        pointerEvents="none"
      />
      {edge.transitions.map((t, i) => {
        const p = edge.labels[i];
        return (
          <text
            key={t.id}
            data-edge={t.id}
            x={p.x}
            y={p.y}
            transform={p.rotate ? `rotate(${p.rotate} ${p.x} ${p.y})` : undefined}
            textAnchor={p.anchor}
            dominantBaseline="central"
            style={{
              cursor,
              // With several transitions on one arrow, show which of them is the active one
              fill: isActive(t) ? "#c00000" : "var(--edge-label)",
              fontFamily: FONT,
              fontSize: 12,
              opacity: t.id === hiddenId ? 0 : 1,
            }}
          >
            {text(t)}
          </text>
        );
      })}
    </g>
  );
}

export function JflapNote({ note: n }: { note: Note }) {
  return (
    <g>
      <rect
        x={n.x - 4}
        y={n.y - 14}
        width={[...n.text].length * 6.8 + 8}
        height={20}
        style={{ fill: "var(--state-fill)" }}
      />
      <text x={n.x} y={n.y} style={{ fill: "var(--text)", fontSize: 12, fontFamily: FONT }}>
        {n.text}
      </text>
    </g>
  );
}
