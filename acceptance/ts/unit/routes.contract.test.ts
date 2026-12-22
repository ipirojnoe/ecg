// [CHK-TS-02] Route table contract (task T3.5). Expected RED until src/app/routes.ts exists.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROUTES, buildHash, resolveHash } from '../../../src/app/routes';

interface RouteSpec {
  id: string;
  pattern: string;
  example: string;
  root_testid: string;
  params?: Record<string, string[]>;
}
const spec = JSON.parse(readFileSync(join(process.cwd(), 'acceptance/spec/routes.json'), 'utf8')) as {
  routes: RouteSpec[];
  redirects: { from: string; to: string }[];
  unknown_expectations: Record<string, string>;
};

describe('[CHK-TS-02] every route of the target IA is implemented', () => {
  it('[CHK-TS-02] route ids match the spec exactly', () => {
    expect(ROUTES.map((r: { id: string }) => r.id).sort()).toEqual(spec.routes.map((r) => r.id).sort());
  });
  for (const route of spec.routes) {
    it(`[CHK-TS-02] ${route.example} resolves to ${route.id}`, () => {
      const resolved = resolveHash(route.example);
      expect(resolved.id).toBe(route.id);
      expect(resolved.redirectTo).toBeUndefined();
    });
  }
  it('[CHK-TS-02] params and query are extracted', () => {
    expect(resolveHash('#/learn/L2-M1').params).toEqual({ moduleId: 'L2-M1' });
    expect(resolveHash('#/reference/DX-020').params).toEqual({ topicId: 'DX-020' });
    const c = resolveHash('#/case/case-ludb-7?mode=exam');
    expect(c.params).toEqual({ caseId: 'case-ludb-7' });
    expect(c.query.get('mode')).toBe('exam');
    expect(resolveHash('#/practice/daily').params).toEqual({ mode: 'daily' });
    expect(resolveHash('#/compare?a=x&b=y').query.get('b')).toBe('y');
  });
  it('[CHK-TS-02] percent-encoded segments are decoded once', () => {
    expect(resolveHash('#/case/case%2Dludb%2D7').params.caseId).toBe('case-ludb-7');
  });
  it('[CHK-TS-02] session mode is validated', () => {
    const modes = spec.routes.find((r) => r.id === 'session')?.params?.mode ?? [];
    for (const mode of modes) expect(resolveHash(`#/practice/${mode}`).id).toBe('session');
  });
});

describe('[CHK-TS-02] legacy hashes redirect, unknown hashes do not fall back to home', () => {
  for (const r of spec.redirects) {
    it(`[CHK-TS-02] ${r.from} -> ${r.to}`, () => {
      expect(resolveHash(r.from).redirectTo).toBe(r.to);
    });
  }
  it('[CHK-TS-02] unknown top-level and unknown mode are not-found', () => {
    expect(resolveHash('#/no-such-page').id).toBe('not-found');
    expect(resolveHash('#/practice/unknown-mode').id).toBe('not-found');
    expect(resolveHash('').id).toBe('home');
    expect(resolveHash('#/').id).toBe('home');
  });
});

describe('[CHK-TS-02] buildHash is the inverse of resolveHash', () => {
  it('[CHK-TS-02] round-trips parameters and query', () => {
    const hash = buildHash('case', { caseId: 'case-ludb-7' }, { mode: 'free' });
    expect(hash).toBe('#/case/case-ludb-7?mode=free');
    const back = resolveHash(hash);
    expect(back.id).toBe('case');
    expect(back.params.caseId).toBe('case-ludb-7');
    expect(buildHash('home')).toBe('#/');
    expect(buildHash('topic', { topicId: 'DX-020' })).toBe('#/reference/DX-020');
  });
});
