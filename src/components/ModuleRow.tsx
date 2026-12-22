import { buildHash } from '../app/routes';
import { ru } from '../copy/ru';
import type { LessonModule } from '../medical/schemas';
import { useProgress } from '../state/ProgressContext';
import { tid } from '../testing/testIds';
import { Badge, DifficultyBadge, type Tone } from './ui/Badge';
import { LinkButton } from './ui/Button';

const t = ru.learn;

/** Levels of the program in the three words of the difficulty: 1–2 basic, 3 medium, 4–5 advanced. */
const difficultyOf = (level: number) => (level <= 2 ? 1 : level === 3 ? 2 : 3);

/** One lesson in a list: title, size, status and the link. */
export function ModuleRow({ module }: { module: LessonModule }) {
  const { completedModules, moduleQuizzes, quizDrafts } = useProgress().progress;
  const { module_id: moduleId } = module;
  const draft = quizDrafts[moduleId];
  const best = moduleQuizzes[moduleId]?.bestPercentage;
  const done = completedModules.includes(moduleId);
  const status: { tone: Tone; text: string } | null = draft
    ? { tone: 'info', text: t.inProgress(Object.keys(draft).length, module.quiz.length) }
    : done
      ? { tone: 'success', text: t.moduleDone(best ?? 0) }
      : best !== undefined
        ? { tone: 'warning', text: t.notPassed(best) }
        : null;
  const action = draft ? t.continueModule : done ? t.repeat : t.open;
  return (
    <li data-testid={tid('learn-module-{moduleId}', { moduleId })}>
      <div className="stack-sm">
        <div className="row">
          <strong>{`${module.title} `}</strong>
          <DifficultyBadge difficulty={difficultyOf(module.level)} />
          {status && <Badge tone={status.tone}>{status.text}</Badge>}
        </div>
        <p className="small muted">{`${module.summary} `}</p>
        <p className="small muted">
          {t.moduleFacts(module.estimated_minutes, module.examples.length, module.quiz.length)}
        </p>
      </div>
      <LinkButton href={buildHash('lesson', { moduleId })} aria-label={`${action}: ${module.title}`}>
        {action}
      </LinkButton>
    </li>
  );
}
