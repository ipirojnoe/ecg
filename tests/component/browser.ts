import { existsSync, readFileSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { configure } from '@testing-library/react';
import { vi } from 'vitest';

export const ROOT = process.cwd();

function makeCanvasContext(canvas: HTMLCanvasElement) {
  const target: Record<string, unknown> = { canvas };
  return new Proxy(target, {
    get(obj, prop) {
      if (prop in obj) return obj[prop as string];
      if (prop === 'measureText') return () => ({ width: 10 });
      if (prop === 'getImageData')
        return (_x: number, _y: number, w: number, h: number) => ({
          data: new Uint8ClampedArray(w * h * 4),
          width: w,
          height: h,
        });
      return () => undefined;
    },
    set(obj, prop, value) {
      obj[prop as string] = value;
      return true;
    },
  });
}

/** Browser features missing in jsdom: canvas, media queries, and files of `public/` behind fetch. */
export function installBrowser() {
  // Pages are loaded on demand; the first import of a page takes longer than the default second.
  configure({ asyncUtilTimeout: 10_000 });
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    media: '(prefers-color-scheme: dark)',
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  }));
  Object.defineProperty(window, 'scrollTo', { value: () => undefined, writable: true });
  HTMLCanvasElement.prototype.getContext = function getContext(this: HTMLCanvasElement) {
    return makeCanvasContext(this) as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext'];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      let path = raw.replace(/^https?:\/\/[^/]+/, '').replace(/^\/+/, '');
      if (path.startsWith('medical_ecg/')) path = path.slice('medical_ecg/'.length);
      const filePath = normalize(join(ROOT, 'public', path));
      if (!filePath.startsWith(join(ROOT, 'public')) || !existsSync(filePath)) {
        return new Response('not found', { status: 404 });
      }
      const buf = readFileSync(filePath);
      const contentType = filePath.endsWith('.json') ? 'application/json' : 'application/octet-stream';
      return new Response(buf, { status: 200, headers: { 'content-type': contentType } });
    }),
  );
}
