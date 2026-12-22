import { useLayoutEffect, useRef } from 'react';
import { tid } from '../../testing/testIds';
import { renderEcg, type RenderInput } from '../renderer';
import type { LoupeTarget } from './usePointerGestures';
import styles from './Viewer.module.css';

const SOURCE_PX = 60;
const MAGNIFICATION = 3;
const SIZE = SOURCE_PX * MAGNIFICATION;
const FINGER_GAP = 28;
const EDGE = 8;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));

/** Above the finger; near the top of the screen — beside it, so the finger never covers the loupe. */
export function loupePosition(
  finger: { x: number; y: number },
  screenWidth: number,
): { left: number; top: number } {
  const maxLeft = screenWidth - SIZE - EDGE;
  const above = finger.y - FINGER_GAP - SIZE;
  if (above >= EDGE) return { left: clamp(finger.x - SIZE / 2, EDGE, maxLeft), top: above };
  const beside = finger.x > screenWidth / 2 ? finger.x - FINGER_GAP * 2 - SIZE : finger.x + FINGER_GAP * 2;
  return { left: clamp(beside, EDGE, maxLeft), top: EDGE };
}

interface LoupeProps {
  target: LoupeTarget;
  input: Omit<RenderInput, 'ctx'>;
  /** Canvas pixels per pixel of the layout on the main canvas. */
  pixelScale: number;
  dpr: number;
}

/** Drawn from the signal, not enlarged from the screen: the trace stays sharp. */
export function Loupe({ target, input, pixelScale, dpr }: LoupeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { x, y } = target.layout;

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const size = Math.round(SIZE * dpr);
    canvas.width = size;
    canvas.height = size;
    ctx.fillStyle = input.theme.paper;
    ctx.fillRect(0, 0, size, size);
    const scale = pixelScale * MAGNIFICATION;
    ctx.setTransform(scale, 0, 0, scale, size / 2 - x * scale, size / 2 - y * scale);
    // Only leads near the finger: the rest is outside the loupe.
    const reach = SOURCE_PX / 2 / (pixelScale / dpr);
    const cells = input.layout.cells.filter(
      (c) =>
        x + reach >= c.x && x - reach <= c.x + c.width && y + reach >= c.y && y - reach <= c.y + c.height,
    );
    renderEcg({ ...input, layout: { ...input.layout, cells }, lineScale: 1 / MAGNIFICATION, ctx });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = input.theme.caliperAlt;
    ctx.lineWidth = dpr;
    ctx.beginPath();
    ctx.moveTo(size / 2, 0);
    ctx.lineTo(size / 2, size);
    ctx.moveTo(0, size / 2);
    ctx.lineTo(size, size / 2);
    ctx.stroke();
  }, [x, y, input, pixelScale, dpr]);

  const { left, top } = loupePosition(target.client, document.documentElement.clientWidth);
  return (
    <canvas
      ref={canvasRef}
      className={styles.loupe}
      style={{ width: SIZE, height: SIZE, transform: `translate(${left}px, ${top}px)` }}
      data-testid={tid('ecg-loupe')}
      aria-hidden="true"
    />
  );
}
