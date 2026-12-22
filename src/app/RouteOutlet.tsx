import { Component, Suspense, lazy, useLayoutEffect, useState } from 'react';
import type { ComponentType, LazyExoticComponent, ReactNode } from 'react';
import { ErrorState, LoadingState } from '../components/ui/StateBlock';
import { shell } from '../copy/ru/shell';
import { tid } from '../testing/testIds';
import type { PageProps, RouteId } from './routes';

type PageModule = Promise<{ default: ComponentType<PageProps> }>;

/** Every page is a separate chunk, loaded when its address is opened. */
const LOADERS: Record<RouteId, () => PageModule> = {
  home: () => import('../pages/home/HomePage'),
  learn: () => import('../pages/learn/LearnPage'),
  lesson: () => import('../pages/lesson/LessonPage'),
  practice: () => import('../pages/practice/PracticePage'),
  library: () => import('../pages/library/LibraryPage'),
  session: () => import('../pages/session/SessionPage'),
  case: () => import('../pages/case/CasePage'),
  compare: () => import('../pages/compare/ComparePage'),
  reference: () => import('../pages/reference/ReferencePage'),
  topic: () => import('../pages/topic/TopicPage'),
  progress: () => import('../pages/progress/ProgressPage'),
  history: () => import('../pages/history/HistoryPage'),
  achievements: () => import('../pages/achievements/AchievementsPage'),
  sources: () => import('../pages/sources/SourcesPage'),
  settings: () => import('../pages/settings/SettingsPage'),
  calibration: () => import('../pages/calibration/CalibrationPage'),
  about: () => import('../pages/about/AboutPage'),
  'not-found': () => import('../pages/not-found/NotFoundPage'),
};

const loadKnowledge = () =>
  lazy(async () => ({ default: (await import('../medical/KnowledgeContext')).KnowledgeProvider }));
let knowledge = loadKnowledge();

/** Pages that show articles or citations; the others do not download the medical texts. */
const NEEDS_KNOWLEDGE: ReadonlySet<RouteId> = new Set([
  'lesson',
  'session',
  'case',
  'reference',
  'topic',
  'sources',
]);

const loaded = new Map<RouteId, LazyExoticComponent<ComponentType<PageProps>>>();

function pageFor(id: RouteId): LazyExoticComponent<ComponentType<PageProps>> {
  const page = loaded.get(id) ?? lazy(LOADERS[id]);
  loaded.set(id, page);
  return page;
}

interface BoundaryProps {
  onRetry: () => void;
  children: ReactNode;
}

/** A page that could not be loaded or drawn must not take the navigation down with it. */
class PageErrorBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <ErrorState message={shell.pageError} onRetry={this.props.onRetry} />;
  }
}

export function RouteOutlet({ id, params, query }: PageProps & { id: RouteId }) {
  const [attempt, setAttempt] = useState(0);
  // Name of the section until the page sets its own title.
  useLayoutEffect(() => {
    document.title = shell.documentTitle(shell.routes[id]);
  }, [id]);

  const Page = pageFor(id);
  const KnowledgeProvider = knowledge;
  const page = <Page params={params} query={query} />;
  return (
    <div className="stack-lg" data-testid={tid('page-{routeId}', { routeId: id })}>
      <PageErrorBoundary
        key={attempt}
        onRetry={() => {
          // A failed download is remembered by `lazy`, so a retry needs new ones.
          loaded.delete(id);
          knowledge = loadKnowledge();
          setAttempt((n) => n + 1);
        }}
      >
        <Suspense fallback={<LoadingState />}>
          {NEEDS_KNOWLEDGE.has(id) ? <KnowledgeProvider>{page}</KnowledgeProvider> : page}
        </Suspense>
      </PageErrorBoundary>
    </div>
  );
}
