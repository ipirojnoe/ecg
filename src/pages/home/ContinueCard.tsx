import { buildHash } from '../../app/routes';
import { LinkButton } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { modeLabel } from '../../copy/labels';
import { ru } from '../../copy/ru';
import type { ProgressState } from '../../education/progress';
import { unfinishedSession } from '../../education/sessionResult';
import type { LessonModule } from '../../medical/schemas';
import { tid } from '../../testing/testIds';

const t = ru.home;

interface Step {
  heading: string;
  title?: string;
  text: string;
  action: string;
  href: string;
}

/** What to do now: the session or the quiz that was left, then the next module of the program. */
function nextStep(progress: ProgressState, modules: LessonModule[], today: string): Step {
  const session = unfinishedSession(progress.activeSession, today);
  if (session)
    return {
      heading: t.next,
      title: modeLabel(session.mode),
      text: ru.session.caseOf(session.solved.length + 1, session.caseIds.length),
      action: t.nextAction,
      href: buildHash('session', { mode: session.mode }),
    };
  // The draft that was changed last stands last.
  const draft = modules.find((m) => m.module_id === Object.keys(progress.quizDrafts).at(-1));
  if (draft)
    return {
      heading: t.next,
      title: draft.title,
      text: t.quizLeft(Object.keys(progress.quizDrafts[draft.module_id]).length, draft.quiz.length),
      action: t.nextAction,
      href: buildHash('lesson', { moduleId: draft.module_id }),
    };
  const { completedModules } = progress;
  const module = modules.find((m) => !completedModules.includes(m.module_id));
  if (module) {
    const started = completedModules.length > 0;
    return {
      heading: started ? t.next : t.start,
      title: module.title,
      text: module.summary,
      action: started ? t.nextAction : t.startAction,
      href: buildHash('lesson', { moduleId: module.module_id }),
    };
  }
  return modules.length > 0
    ? {
        heading: t.next,
        text: t.programDoneText,
        action: t.toExam,
        href: buildHash('session', { mode: 'exam' }),
      }
    : { heading: t.start, text: '', action: t.openProgram, href: buildHash('learn') };
}

interface ContinueCardProps {
  progress: ProgressState;
  /** Empty while the program is loading or when it could not be loaded. */
  modules: LessonModule[];
  today: string;
}

/** The main action of the home page. */
export function ContinueCard({ progress, modules, today }: ContinueCardProps) {
  const { heading, title, text, action, href } = nextStep(progress, modules, today);
  const done = modules.filter((m) => progress.completedModules.includes(m.module_id)).length;
  return (
    <Card
      title={heading}
      aside={done > 0 && t.modulesDone(done, modules.length)}
      data-testid={tid('home-continue')}
    >
      <div className="stack">
        {title && <h3>{title}</h3>}
        {text && <p className="muted">{text}</p>}
        <div>
          <LinkButton variant="primary" href={href}>
            {action}
          </LinkButton>
        </div>
      </div>
    </Card>
  );
}
