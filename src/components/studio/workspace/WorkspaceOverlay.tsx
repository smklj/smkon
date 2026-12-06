"use client";

/**
 * Camada de desenho sobre o canvas (M2): borda do documento, contorno de seleção e de
 * passagem (acompanham a rotação), guias, linhas de encaixe com medidas, rascunho do
 * retângulo. Tudo passa pela matriz do viewport. Atualiza sozinha (imperativo) durante o
 * arrasto, sem re-renderizar o editor inteiro a cada movimento do ponteiro.
 */
import { forwardRef, memo, useCallback, useImperativeHandle, useState } from "react";
import type { Point, Rect } from "@/lib/studio/render/affine";
import type { Guide } from "@/lib/studio/workspace/rulers";
import { formatMeasure, type Measurement, type SnapLine } from "@/lib/studio/workspace/snapping";
import { canvasToScreen, type Size, type Viewport } from "@/lib/studio/workspace/viewport";

export type OverlayHandle = {
  setSnap(lines: SnapLine[], measures: Measurement[]): void;
  setDraft(rect: Rect | null): void;
  setPendingGuide(guide: Guide | null): void;
  refresh(): void;
};

type Props = {
  viewport: Viewport;
  area: Size;
  doc: Size;
  guides: Guide[];
  showGuides: boolean;
  selectedId: string | null;
  hoverId: string | null;
  guidesInteractive: boolean;
  outline: (id: string) => Point[] | null;
  onGuidePointerDown: (guide: Guide, event: React.PointerEvent) => void;
};

function polygon(points: Point[] | null, v: Viewport): string {
  if (!points) return "";
  return points.map((p) => canvasToScreen(v, p)).map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
}

function sizeLabel(points: Point[] | null): string | null {
  if (!points || points.length !== 4) return null;
  const w = Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y);
  const h = Math.hypot(points[3].x - points[0].x, points[3].y - points[0].y);
  return `${formatMeasure(w)} × ${formatMeasure(h)}`;
}

export const WorkspaceOverlay = memo(
  forwardRef<OverlayHandle, Props>(function WorkspaceOverlay(props, ref) {
    const [snap, setSnapState] = useState<{ lines: SnapLine[]; measures: Measurement[] }>({ lines: [], measures: [] });
    const [draft, setDraftState] = useState<Rect | null>(null);
    const [pending, setPending] = useState<Guide | null>(null);
    const [tick, setTick] = useState(0);
    const refresh = useCallback(() => setTick((n) => (n + 1) % 1_000_000), []);

    useImperativeHandle(ref, () => ({
      setSnap: (lines, measures) => setSnapState(lines.length || measures.length ? { lines, measures } : (prev) => (prev.lines.length || prev.measures.length ? { lines: [], measures: [] } : prev)),
      setDraft: setDraftState,
      setPendingGuide: setPending,
      refresh,
    }));

    const { viewport: v, area, doc } = props;
    void tick;
    const selection = props.selectedId ? props.outline(props.selectedId) : null;
    const hover = props.hoverId && props.hoverId !== props.selectedId ? props.outline(props.hoverId) : null;
    const docTl = canvasToScreen(v, { x: 0, y: 0 });
    const label = sizeLabel(selection);
    const labelAt = selection ? selection.map((p) => canvasToScreen(v, p)).reduce((acc, p) => ({ x: acc.x + p.x / 4, y: Math.max(acc.y, p.y) }), { x: 0, y: -Infinity }) : null;
    const guides = props.showGuides ? props.guides : [];

    return (
      <svg className="ws-overlay" width={area.width} height={area.height} aria-hidden="true">
        <rect className="ws-doc-frame" x={docTl.x - 0.5} y={docTl.y - 0.5} width={doc.width * v.zoom + 1} height={doc.height * v.zoom + 1} />
        {hover ? <polygon className="ws-hover" points={polygon(hover, v)} /> : null}
        {selection ? <polygon className="ws-selection" points={polygon(selection, v)} /> : null}
        {label && labelAt ? (
          <g className="ws-size-label" transform={`translate(${labelAt.x.toFixed(1)} ${(labelAt.y + 8).toFixed(1)})`}>
            <rect x={-(label.length * 3.4 + 8)} y={0} width={label.length * 6.8 + 16} height={18} rx={4} />
            <text x={0} y={12.5} textAnchor="middle">{label}</text>
          </g>
        ) : null}
        {[...guides, ...(pending ? [pending] : [])].map((guide) => {
          const at = guide.axis === "x" ? canvasToScreen(v, { x: guide.position, y: 0 }).x : canvasToScreen(v, { x: 0, y: guide.position }).y;
          const p = Math.round(at) + 0.5;
          const line = guide.axis === "x" ? { x1: p, x2: p, y1: 0, y2: area.height } : { x1: 0, x2: area.width, y1: p, y2: p };
          const isPending = guide === pending;
          return (
            <g key={guide.id} className={isPending ? "ws-guide pending" : "ws-guide"}>
              <line {...line} className="ws-guide-line" />
              {!isPending && props.guidesInteractive ? (
                <line {...line} className={`ws-guide-hit ${guide.axis === "x" ? "vertical" : "horizontal"}`} onPointerDown={(event) => props.onGuidePointerDown(guide, event)} />
              ) : null}
              {isPending ? (
                <text className="ws-guide-label" x={guide.axis === "x" ? p + 6 : 6} y={guide.axis === "x" ? 14 : p - 6}>
                  {formatMeasure(guide.position)}
                </text>
              ) : null}
            </g>
          );
        })}
        {snap.lines.map((line, index) => {
          const a = canvasToScreen(v, line.axis === "x" ? { x: line.position, y: line.from } : { x: line.from, y: line.position });
          const b = canvasToScreen(v, line.axis === "x" ? { x: line.position, y: line.to } : { x: line.to, y: line.position });
          return <line key={`s${index}`} className={`ws-snap ws-snap-${line.kind === "guia" ? "guide" : "object"}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />;
        })}
        {snap.measures.map((measure, index) => {
          const a = canvasToScreen(v, measure.axis === "x" ? { x: measure.from, y: measure.at } : { x: measure.at, y: measure.from });
          const b = canvasToScreen(v, measure.axis === "x" ? { x: measure.to, y: measure.at } : { x: measure.at, y: measure.to });
          const text = formatMeasure(measure.value);
          const mx = (a.x + b.x) / 2;
          const my = (a.y + b.y) / 2;
          if (Math.hypot(b.x - a.x, b.y - a.y) < 4) return null;
          return (
            <g key={`m${index}`} className="ws-measure">
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
              <g transform={`translate(${mx.toFixed(1)} ${my.toFixed(1)})`}>
                <rect x={-(text.length * 3.3 + 6)} y={-9} width={text.length * 6.6 + 12} height={18} rx={4} />
                <text x={0} y={4} textAnchor="middle">{text}</text>
              </g>
            </g>
          );
        })}
        {draft ? (
          (() => {
            const a = canvasToScreen(v, { x: draft.x, y: draft.y });
            return <rect className="ws-draft" x={a.x} y={a.y} width={draft.width * v.zoom} height={draft.height * v.zoom} />;
          })()
        ) : null}
      </svg>
    );
  }),
);
