/** Route table (contract: acceptance/spec/routes.json). Addresses are hashes under the base /medical_ecg/ (D-15). */
export type RouteId =
  | 'home'
  | 'learn'
  | 'lesson'
  | 'practice'
  | 'library'
  | 'session'
  | 'case'
  | 'compare'
  | 'reference'
  | 'topic'
  | 'progress'
  | 'history'
  | 'achievements'
  | 'sources'
  | 'settings'
  | 'calibration'
  | 'about'
  | 'not-found';

export type NavId =
  'home' | 'learn' | 'practice' | 'reference' | 'progress' | 'sources' | 'settings' | 'about';

export const PRIMARY_NAV = ['home', 'learn', 'practice', 'reference', 'progress'] as const;
export const SECONDARY_NAV = ['sources', 'settings', 'about'] as const;

export const SESSION_MODES = ['campaign', 'shift', 'detective', 'review', 'exam', 'daily'] as const;
export type SessionMode = (typeof SESSION_MODES)[number];

interface RouteDef {
  id: RouteId;
  /** `:name` is a parameter. The first matching pattern wins, so fixed addresses stand before parametric ones. */
  pattern: string;
  /** Highlighted navigation section; also the parent for «Назад» on nested pages. */
  nav: NavId | null;
  /** Allowed values of parameters; any other value is «not found». */
  params?: Record<string, readonly string[]>;
}

export const ROUTES: readonly RouteDef[] = [
  { id: 'home', pattern: '/', nav: 'home' },
  { id: 'learn', pattern: '/learn', nav: 'learn' },
  { id: 'lesson', pattern: '/learn/:moduleId', nav: 'learn' },
  { id: 'practice', pattern: '/practice', nav: 'practice' },
  { id: 'library', pattern: '/practice/library', nav: 'practice' },
  { id: 'session', pattern: '/practice/:mode', nav: 'practice', params: { mode: SESSION_MODES } },
  { id: 'case', pattern: '/case/:caseId', nav: 'practice' },
  { id: 'compare', pattern: '/compare', nav: 'practice' },
  { id: 'reference', pattern: '/reference', nav: 'reference' },
  { id: 'topic', pattern: '/reference/:topicId', nav: 'reference' },
  { id: 'progress', pattern: '/progress', nav: 'progress' },
  { id: 'history', pattern: '/progress/history', nav: 'progress' },
  { id: 'achievements', pattern: '/progress/achievements', nav: 'progress' },
  { id: 'sources', pattern: '/sources', nav: 'sources' },
  { id: 'settings', pattern: '/settings', nav: 'settings' },
  { id: 'calibration', pattern: '/settings/calibration', nav: 'settings' },
  { id: 'about', pattern: '/about', nav: 'about' },
  { id: 'not-found', pattern: '*', nav: null },
];

/** Addresses of the first version: saved links must keep working. */
const LEGACY: Record<string, string> = {
  '/modes': '/practice',
  '/mode/free': '/practice/library',
  ...Object.fromEntries(SESSION_MODES.map((mode) => [`/mode/${mode}`, `/practice/${mode}`])),
  '/analytics': '/progress',
  '/results': '/progress/history',
  '/achievements': '/progress/achievements',
};

export interface ResolvedRoute {
  id: RouteId;
  params: Record<string, string>;
  query: URLSearchParams;
  /** New address of a legacy hash. */
  redirectTo?: string;
}

/** What a page component receives from the address. */
export type PageProps = Pick<ResolvedRoute, 'params' | 'query'>;

export function routeDef(id: RouteId): RouteDef {
  return ROUTES.find((route) => route.id === id)!;
}

function splitPath(path: string): string[] {
  return path.split('/').filter(Boolean);
}

function matchRoute(route: RouteDef, segments: string[]): Record<string, string> | null {
  const pattern = splitPath(route.pattern);
  if (pattern.length !== segments.length) return null;
  const params: Record<string, string> = {};
  for (const [i, part] of pattern.entries()) {
    if (!part.startsWith(':')) {
      if (part !== segments[i]) return null;
      continue;
    }
    const name = part.slice(1);
    const allowed = route.params?.[name];
    if (allowed && !allowed.includes(segments[i])) return null;
    params[name] = segments[i];
  }
  return params;
}

export function resolveHash(hash: string): ResolvedRoute {
  const [path, search = ''] = hash.replace(/^#/, '').split('?');
  const query = new URLSearchParams(search);
  let segments: string[];
  try {
    segments = splitPath(path).map(decodeURIComponent);
  } catch {
    return { id: 'not-found', params: {}, query };
  }
  const legacy = LEGACY[`/${segments.join('/')}`];
  const target = legacy ? splitPath(legacy) : segments;
  const redirectTo = legacy && `#${legacy}${search && `?${search}`}`;
  for (const route of ROUTES) {
    const params = matchRoute(route, target);
    if (params) return { id: route.id, params, query, ...(redirectTo && { redirectTo }) };
  }
  return { id: 'not-found', params: {}, query };
}

export function buildHash(
  id: Exclude<RouteId, 'not-found'>,
  params: Record<string, string> = {},
  query: Record<string, string> = {},
): string {
  const path = splitPath(routeDef(id).pattern)
    .map((part) => {
      if (!part.startsWith(':')) return part;
      const value = params[part.slice(1)];
      if (!value) throw new Error(`buildHash('${id}'): missing parameter ${part.slice(1)}`);
      return encodeURIComponent(value);
    })
    .join('/');
  const search = new URLSearchParams(query).toString();
  return `#/${path}${search && `?${search}`}`;
}

export const caseHash = (caseId: string, mode = 'free') => buildHash('case', { caseId }, { mode });

/** Section that a nested page belongs to; null on the main page of a section. */
export function parentRoute(id: RouteId): NavId | null {
  const { nav } = routeDef(id);
  return nav !== null && nav !== id ? nav : null;
}
