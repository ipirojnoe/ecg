import { useEffect, useLayoutEffect, useRef, useState, type CanvasHTMLAttributes } from 'react';
import { ru } from '../../copy/ru';
import { tid } from '../../testing/testIds';
import { CANVAS_FONT_FAMILY, renderEcg, type RenderInput, type RenderSummary } from '../renderer';
import type { HighlightRect } from '../renderer/highlights';
import { Loupe } from './Loupe';
import type { CaliperHandle } from './useCaliper';
import type { LoupeTarget } from './usePointerGestures';
import styles from './Viewer.module.css';

/** What the canvas shows now; read by the test API. */
export interface DrawnFrame {
  summary: RenderSummary;
  canvasWidth: number;
  canvasHeight: number;
}

interface EcgCanvasSurfaceProps extends CanvasHTMLAttributes<HTMLCanvasElement> {
  viewerId: string;
  /** Size in CSS pixels. */
  width: number;
  height: number;
  cssScale: number;
  dpr: number;
  /** Null while the signal is loading. */
  input: Omit<RenderInput, 'ctx'> | null;
  handles: CaliperHandle[];
  loupe: LoupeTarget | null;
  /** Places of the record to frame, in pixels of the layout. */
  highlights: HighlightRect[];
  scrollRef: (element: HTMLDivElement | null) => void;
  onDraw: (frame: DrawnFrame) => void;
}

/** Number that changes when the font of the canvas labels is ready: canvas text does not update by itself. */
function useCanvasFont(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!document.fonts?.load) return;
    let cancelled = false;
    const sizes = ['10px', '600 12px'];
    Promise.all(
      sizes.map((size) => document.fonts.load(`${size} ${CANVAS_FONT_FAMILY}`, `${ru.ecg.pulseHeight} I`)),
    )
      .then(() => {
        if (!cancelled) setVersion(1);
      })
      .catch(() => undefined); // labels stay in the fallback font
    return () => {
      cancelled = true;
    };
  }, []);
  return version;
}

/** The canvas in its scrolled frame, with the caliper handles and the loupe above it. */
export function EcgCanvasSurface({
  viewerId,
  width,
  height,
  cssScale,
  dpr,
  input,
  handles,
  loupe,
  highlights,
  scrollRef,
  onDraw,
  ...canvasProps
}: EcgCanvasSurfaceProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fontVersion = useCanvasFont();
  const pixelScale = cssScale * dpr;

  // Layout effect: the new size and the new drawing appear together. Drawn a frame later, the old ECG would be
  // stretched into the new frame.
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !input) return;
    const canvasWidth = Math.round(input.layout.width * pixelScale);
    const canvasHeight = Math.round(input.layout.height * pixelScale);
    if (canvas.width !== canvasWidth) canvas.width = canvasWidth;
    if (canvas.height !== canvasHeight) canvas.height = canvasHeight;
    ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0);
    onDraw({ summary: renderEcg({ ...input, ctx }), canvasWidth, canvasHeight });
  }, [input, pixelScale, fontVersion, onDraw]);

  return (
    <>
      <div ref={scrollRef} className={styles.scroll} data-testid={tid('ecg-scroll')}>
        <div className={styles.sheet} style={{ width, height }}>
          <canvas
            ref={canvasRef}
            data-testid={tid('{viewerId}', { viewerId })}
            data-ecg-canvas="true"
            role="application"
            tabIndex={0}
            style={{ width, height }}
            {...canvasProps}
          />
          {highlights.map((rect, index) => (
            <span
              key={index}
              className={styles.highlight}
              style={{
                width: rect.width * cssScale,
                height: rect.height * cssScale,
                transform: `translate(${rect.x * cssScale}px, ${rect.y * cssScale}px)`,
              }}
              data-testid={tid('ecg-highlight-{index}', { index })}
              aria-hidden="true"
            />
          ))}
          {handles.map(({ index, x, y }) => (
            <span
              key={index}
              className={styles.handle}
              style={{ transform: `translate(${x * cssScale}px, ${y * cssScale}px)` }}
              data-testid={tid('ecg-caliper-handle-{index}', { index })}
              aria-hidden="true"
            />
          ))}
        </div>
      </div>
      {loupe && input && <Loupe target={loupe} input={input} pixelScale={pixelScale} dpr={dpr} />}
    </>
  );
}
