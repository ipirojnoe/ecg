import { buildHash, type PageProps } from '../../app/routes';
import { EcgExample } from '../../components/EcgExample';
import { FootnoteList, FootnoteRefs, Footnotes } from '../../components/Footnotes';
import { Badge } from '../../components/ui/Badge';
import { LinkButton } from '../../components/ui/Button';
import { Icon } from '../../components/ui/Icon';
import { Card } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { ErrorState, LoadingState, NotFoundState } from '../../components/ui/StateBlock';
import { ru } from '../../copy/ru';
import { useAsync } from '../../hooks/useAsync';
import { useKnowledge } from '../../medical/KnowledgeContext';
import { loadCaseIndex, loadCurriculum } from '../../medical/loadData';
import type { LessonModule } from '../../medical/schemas';
import { useProgress } from '../../state/ProgressContext';
import { tid } from '../../testing/testIds';
import { Contents } from './Contents';
import { LessonQuiz } from './LessonQuiz';
import styles from './Lesson.module.css';

const t = ru.lesson;

/** Statements of the lesson in the order of reading: it numbers the footnotes. */
const lessonClaims = ({ theory, examples, quiz, error_review: mistakes, claim_ids: all }: LessonModule) => [
  ...theory.flatMap((section) => section.paragraphs.flatMap((paragraph) => paragraph.claim_ids)),
  ...[...examples, ...quiz].flatMap((item) => item.claim_ids),
  ...mistakes.claim_ids,
  ...all,
];

const sectionId = (index: number) => `lesson-section-${index}`;

const partsOf = (module: LessonModule) => [
  ...module.theory.map(({ heading }, i) => ({ id: sectionId(i), title: heading })),
  { id: 'lesson-examples', title: t.examples },
  { id: 'lesson-quiz', title: t.quiz },
  { id: 'lesson-mistakes', title: t.mistakes },
  { id: 'lesson-sources', title: t.sources },
];

function Theory({ module }: { module: LessonModule }) {
  return (
    <Card title={t.theory} data-testid={tid('lesson-theory')}>
      <div className="stack-lg prose">
        {module.theory.map((section, i) => (
          <section key={section.heading} id={sectionId(i)} tabIndex={-1} className={`stack ${styles.part}`}>
            <h3>{`${section.heading} `}</h3>
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph.text}>
                {`${paragraph.text} `}
                <FootnoteRefs claimIds={paragraph.claim_ids} />
              </p>
            ))}
          </section>
        ))}
      </div>
    </Card>
  );
}

function Examples({ module, titleOf }: { module: LessonModule; titleOf: (caseId: string) => string }) {
  return (
    <Card title={t.examples} id="lesson-examples" tabIndex={-1} data-testid={tid('lesson-examples')}>
      <p className="small muted">{t.examplesHint}</p>
      <div className="rows">
        {module.examples.map(({ case_id: caseId, caption, claim_ids: claimIds }) => (
          <EcgExample
            key={caseId}
            caseId={caseId}
            title={titleOf(caseId)}
            testId={tid('lesson-example-{caseId}', { caseId })}
            toggleTestId={tid('lesson-example-toggle-{caseId}', { caseId })}
            viewerTestId={tid('lesson-canvas-{caseId}', { caseId })}
          >
            <p className="prose">
              {`${caption} `}
              <FootnoteRefs claimIds={claimIds} />
            </p>
          </EcgExample>
        ))}
      </div>
    </Card>
  );
}

function Pager({ modules, module }: { modules: LessonModule[]; module: LessonModule }) {
  const index = modules.indexOf(module);
  const previous = modules[index - 1];
  const next = modules[index + 1];
  return (
    <div className="stack">
      <div>
        <LinkButton href={buildHash('library', {}, { module: module.module_id })}>
          {ru.common.practiceTopic}
        </LinkButton>
      </div>
      <nav className={styles.pager} aria-label={t.pager}>
        {previous && (
          <LinkButton
            className={styles.previous}
            href={buildHash('lesson', { moduleId: previous.module_id })}
          >
            <Icon name="back" />
            <span>
              <span className={styles.pagerHint}>{`${t.previous} `}</span>
              {previous.title}
            </span>
          </LinkButton>
        )}
        {next && (
          <LinkButton
            variant="primary"
            className={styles.next}
            href={buildHash('lesson', { moduleId: next.module_id })}
            data-testid={tid('lesson-next')}
          >
            <span>
              <span className={styles.pagerHint}>{`${t.next} `}</span>
              {next.title}
            </span>
            <Icon name="forward" />
          </LinkButton>
        )}
      </nav>
    </div>
  );
}

export default function LessonPage({ params }: PageProps) {
  const { moduleId } = params;
  const curriculum = useAsync(loadCurriculum, []);
  const index = useAsync(loadCaseIndex, []);
  const knowledge = useKnowledge();
  const { progress } = useProgress();

  if (curriculum.loading || knowledge.loading || index.loading)
    return <LoadingState label={t.loading} lines={8} />;
  if (!curriculum.data || !knowledge.data || !index.data) {
    const retry = () => [curriculum, knowledge, index].filter((r) => r.error).forEach((r) => r.reload());
    return <ErrorState message={ru.learn.loadError} onRetry={retry} />;
  }
  const { modules, levels } = curriculum.data;
  const module = modules.find((m) => m.module_id === moduleId);
  const back = { href: buildHash('learn'), label: t.back };
  if (!module)
    return (
      <>
        <PageHeader title={ru.notFound.title} back={back} />
        <NotFoundState message={ru.notFound.module} href={back.href} action={ru.notFound.toLearn} />
      </>
    );

  const cases = index.data.cases;
  const titleOf = (caseId: string) => cases.find((c) => c.case_id === caseId)?.title ?? t.example;
  const quiz = progress.moduleQuizzes[moduleId];
  const level = levels.find((l) => l.level === module.level);
  return (
    // Another lesson starts anew: its quiz has its own answers.
    <Footnotes key={moduleId} claimIds={lessonClaims(module)}>
      <PageHeader title={module.title} lead={module.summary} back={back}>
        <Badge tone="info">{ru.learn.level(module.level, level?.title ?? '')}</Badge>
        <span className="small muted">{t.minutes(module.estimated_minutes)}</span>
        {progress.completedModules.includes(moduleId) && <Badge tone="success">{t.passed}</Badge>}
        {quiz && <span className="small muted">{ru.learn.bestResult(quiz.bestPercentage)}</span>}
      </PageHeader>
      <div className={styles.layout}>
        <Contents parts={partsOf(module)} />
        <div className={`stack-lg ${styles.text}`}>
          <Theory module={module} />
          <Examples module={module} titleOf={titleOf} />
          <LessonQuiz module={module} />
          <Card title={t.mistakes} id="lesson-mistakes" tabIndex={-1}>
            <p className="prose">
              {`${module.error_review.text} `}
              <FootnoteRefs claimIds={module.error_review.claim_ids} />
            </p>
          </Card>
          <Card title={t.sources} id="lesson-sources" tabIndex={-1}>
            <FootnoteList />
          </Card>
          <Pager modules={modules} module={module} />
        </div>
      </div>
    </Footnotes>
  );
}
