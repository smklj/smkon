"use client";

/**
 * Réguas do workspace (M2): desenhadas em canvas 2D na densidade do monitor, acompanham
 * zoom/pan, marcam a posição do cursor e a extensão da seleção. Arrastar a partir de uma
 * régua cria uma guia (régua de cima → guia horizontal; da esquerda → vertical).
 */
import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef } from "react";
import type { Point, Rect } from "@/lib/studio/render/affine";
import { rulerStep, rulerTicks } from "@/lib/studio/workspace/rulers";
import { screenToCanvas, type Size, type Viewport } from "@/lib/studio/workspace/viewport";

export const RULER_SIZE = 20;

export type RulersHandle = { setCursor(doc: Point | null): void; refresh(): void };

type Props = {
  viewport: Viewport;
  area: Size;
  doc: Size;
  /** Caixa da seleção (lida na hora de desenhar, não no render). */
  selection: () => Rect | null;
  /** Muda quando o documento muda (redesenha a faixa da seleção). */
  selectionKey: unknown;
  onStartGuide: (axis: "x" | "y", event: React.PointerEvent) => void;
};

function draw(canvas: HTMLCanvasElement | null, orientation: "top" | "left", props: Props, cursor: Point | null) {
  if (!canvas) return;
  const length = orientation === "top" ? props.area.width : props.area.height;
  if (length <= 0) return;
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const w = orientation === "top" ? length : RULER_SIZE;
  const h = orientation === "top" ? RULER_SIZE : length;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const styles = getComputedStyle(canvas);
  const ink = styles.getPropertyValue("--ruler-ink").trim() || "#8f8f8f";
  const faint = styles.getPropertyValue("--ruler-faint").trim() || "#3a3a3a";
  const accent = styles.getPropertyValue("--ruler-accent").trim() || "#6ea8fe";
  const band = styles.getPropertyValue("--ruler-band").trim() || "rgba(110,168,254,0.18)";
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const { viewport: v } = props;
  const toScreen = (value: number) => value * v.zoom + (orientation === "top" ? v.x : v.y);
  const from = orientation === "top" ? screenToCanvas(v, { x: 0, y: 0 }).x : screenToCanvas(v, { x: 0, y: 0 }).y;
  const to = orientation === "top" ? screenToCanvas(v, { x: length, y: 0 }).x : screenToCanvas(v, { x: 0, y: length }).y;

  // Extensão do documento e da seleção.
  const docLength = orientation === "top" ? props.doc.width : props.doc.height;
  ctx.fillStyle = faint;
  const d0 = toScreen(0);
  const d1 = toScreen(docLength);
  if (orientation === "top") ctx.fillRect(d0, h - 1, d1 - d0, 1);
  else ctx.fillRect(w - 1, d0, 1, d1 - d0);
  const selection = props.selection();
  if (selection) {
    const s0 = toScreen(orientation === "top" ? selection.x : selection.y);
    const s1 = toScreen(orientation === "top" ? selection.x + selection.width : selection.y + selection.height);
    ctx.fillStyle = band;
    if (orientation === "top") ctx.fillRect(s0, 0, s1 - s0, h);
    else ctx.fillRect(0, s0, w, s1 - s0);
  }

  const step = rulerStep(v.zoom, 64);
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineWidth = 1;
  ctx.font = "10px system-ui, sans-serif";
  ctx.textBaseline = "top";
  ctx.beginPath();
  for (const tick of rulerTicks(from, to, step)) {
    const p = Math.round(toScreen(tick.value)) + 0.5;
    const size = tick.major ? RULER_SIZE : tick.value % (step.minor * 5) === 0 && step.major / step.minor >= 10 ? 7 : 4;
    if (orientation === "top") {
      ctx.moveTo(p, h);
      ctx.lineTo(p, h - size);
    } else {
      ctx.moveTo(w, p);
      ctx.lineTo(w - size, p);
    }
    if (tick.major) {
      const label = String(Math.round(tick.value));
      if (orientation === "top") ctx.fillText(label, p + 3, 2);
      else {
        ctx.save();
        ctx.translate(2, p + 3);
        ctx.rotate(Math.PI / 2);
        ctx.fillText(label, 0, -9);
        ctx.restore();
      }
    }
  }
  ctx.stroke();

  if (cursor) {
    const p = Math.round(toScreen(orientation === "top" ? cursor.x : cursor.y)) + 0.5;
    ctx.strokeStyle = accent;
    ctx.beginPath();
    if (orientation === "top") {
      ctx.moveTo(p, 0);
      ctx.lineTo(p, h);
    } else {
      ctx.moveTo(0, p);
      ctx.lineTo(w, p);
    }
    ctx.stroke();
  }
}

export const WorkspaceRulers = memo(
  forwardRef<RulersHandle, Props>(function WorkspaceRulers(props, ref) {
    const topRef = useRef<HTMLCanvasElement>(null);
    const leftRef = useRef<HTMLCanvasElement>(null);
    const cursorRef = useRef<Point | null>(null);
    const propsRef = useRef(props);
    useLayoutEffect(() => {
      propsRef.current = props;
    });
    const frame = useRef(0);

    const redraw = useCallback(() => {
      cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(() => {
        draw(topRef.current, "top", propsRef.current, cursorRef.current);
        draw(leftRef.current, "left", propsRef.current, cursorRef.current);
      });
    }, []);

    useImperativeHandle(ref, () => ({
      setCursor(doc) {
        cursorRef.current = doc;
        redraw();
      },
      refresh: redraw,
    }));

    useEffect(() => {
      redraw();
    }, [props.viewport, props.area, props.doc, props.selection, props.selectionKey, redraw]);

    useEffect(() => () => cancelAnimationFrame(frame.current), []);

    return (
      <>
        <div className="ws-ruler-corner" aria-hidden="true" />
        <canvas
          ref={topRef}
          className="ws-ruler ws-ruler-top"
          aria-label="Régua horizontal. Arraste para baixo para criar uma guia horizontal."
          role="img"
          onPointerDown={(event) => props.onStartGuide("y", event)}
        />
        <canvas
          ref={leftRef}
          className="ws-ruler ws-ruler-left"
          aria-label="Régua vertical. Arraste para a direita para criar uma guia vertical."
          role="img"
          onPointerDown={(event) => props.onStartGuide("x", event)}
        />
      </>
    );
  }),
);
