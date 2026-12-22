import { ProgressProvider } from '../state/ProgressContext';
import { ThemeController } from '../state/ThemeController';
import { RouteOutlet } from './RouteOutlet';
import { AppShell } from './shell/AppShell';
import { useHashRoute } from './useHashRoute';

function Screen() {
  const { id, params, query } = useHashRoute();
  const pageKey = `${id}:${Object.values(params).join('/')}?${query}`;
  return (
    <AppShell routeId={id} pageKey={pageKey}>
      <RouteOutlet key={pageKey} id={id} params={params} query={query} />
    </AppShell>
  );
}

export function App() {
  return (
    <ProgressProvider>
      <ThemeController>
        <Screen />
      </ThemeController>
    </ProgressProvider>
  );
}
