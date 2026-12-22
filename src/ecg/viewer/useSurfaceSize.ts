import { useEffect, useLayoutEffect, useState } from 'react';

/** Inner width of the element in CSS pixels (0 until measured) and the pixel density of the screen. */
export function useSurfaceSize(element: HTMLElement | null): { width: number; dpr: number } {
  const [width, setWidth] = useState(0);
  const [dpr, setDpr] = useState(() => window.devicePixelRatio || 1);

  // Layout effect: the first frame the user sees already has the right width.
  useLayoutEffect(() => {
    if (!element) return;
    const measure = () => setWidth(element.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);

  // Moving the window to another screen or zooming the page changes the density: the query stops matching.
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(`(resolution: ${dpr}dppx)`);
    const update = () => setDpr(window.devicePixelRatio || 1);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [dpr]);

  return { width, dpr };
}
