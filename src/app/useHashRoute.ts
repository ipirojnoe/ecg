import { useEffect, useState } from 'react';
import { resolveHash, type ResolvedRoute } from './routes';

/** Current address; a legacy one is replaced in place, so «Back» in the browser does not return to it. */
function readRoute(): ResolvedRoute {
  const route = resolveHash(window.location.hash);
  if (route.redirectTo) window.history.replaceState(window.history.state, '', route.redirectTo);
  return route;
}

export function useHashRoute(): ResolvedRoute {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    const onChange = () => setRoute(readRoute());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

/** Updates the query of the current page without a new history entry and without a route change. */
export function replaceHash(hash: string): void {
  window.history.replaceState(window.history.state, '', hash);
}
