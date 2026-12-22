import { FootnoteRefs } from '../components/Footnotes';
import { Disclosure } from '../components/ui/Disclosure';
import { Icon } from '../components/ui/Icon';
import { ru } from '../copy/ru';
import type { TaskGradeResult } from '../education/grading';
import type { CaseTask } from '../medical/schemas';
import { tid } from '../testing/testIds';
import { ReviewMeasurement, type ShowOnEcg } from './ReviewMeasurement';
import styles from './Case.module.css';

const t = ru.review;

type Option = NonNullable<CaseTask['options']>[number];

interface AnswerGroup {
  id: string;
  label: string | null;
  options: Option[];
  selected: string[];
  correct: string[];
}

function answerGroups(task: CaseTask, { response }: TaskGradeResult): AnswerGroup[] {
  if (task.groups)
    return task.groups.map((group) => ({
      id: group.id,
      label: group.label,
      options: group.options,
      selected: response.groups?.[group.id] ?? [],
      correct: group.correct_ids,
    }));
  return [
    {
      id: task.task_id,
      label: null,
      options: task.options ?? [],
      selected: response.selected ?? [],
      correct: task.correct_ids ?? [],
    },
  ];
}

const labelsOf = (options: Option[], ids: string[]) =>
  options.filter((option) => ids.includes(option.id)).map((option) => option.label);

function Rationale({ option, group }: { option: Option; group: AnswerGroup }) {
  const correct = group.correct.includes(option.id);
  const selected = group.selected.includes(option.id);
  const mark = correct ? (selected ? t.marks.correct : t.marks.missed) : selected ? t.marks.wrong : null;
  return (
    <li data-testid={tid('review-option-rationale-{optionId}', { optionId: option.id })}>
      <p>
        <strong>{option.label}</strong>
        {mark && (
          <span className={styles.mark} data-correct={correct}>
            <Icon name={correct ? 'check' : 'close'} size={14} />
            {mark}
          </span>
        )}
      </p>
      <p>
        {option.rationale.text} <FootnoteRefs claimIds={option.rationale.claim_ids} />
      </p>
    </li>
  );
}

/** Explanation of every option: the correct and the chosen ones first, the rest is folded. */
function Rationales({ group }: { group: AnswerGroup }) {
  const main = group.options.filter(({ id }) => group.correct.includes(id) || group.selected.includes(id));
  const rest = group.options.filter((option) => !main.includes(option));
  const items = (options: Option[]) => (
    <ul className={styles.rationales}>
      {options.map((option) => (
        <Rationale key={option.id} option={option} group={group} />
      ))}
    </ul>
  );
  return (
    <div className="stack-sm small">
      {group.label && <h5>{group.label}</h5>}
      {items(main)}
      {rest.length > 0 && <Disclosure summary={t.otherOptions(rest.length)}>{items(rest)}</Disclosure>}
    </div>
  );
}

interface ReviewTaskProps {
  task: CaseTask;
  result: TaskGradeResult;
  show: ShowOnEcg;
}

export function ReviewTask({ task, result, show }: ReviewTaskProps) {
  const { task_id: taskId, answer } = task;
  const status = result.fullyCorrect ? 'correct' : result.score > 0 ? 'partial' : 'incorrect';
  const groups = answer ? [] : answerGroups(task, result);
  const column = (title: string, testId: string, ids: (group: AnswerGroup) => string[]) => (
    <div className={styles.answerColumn} data-testid={testId}>
      <strong className="small muted">{title}</strong>
      {groups.map((group) => (
        <div key={group.id}>
          {group.label && <p className="small muted">{group.label}</p>}
          <p>{t.answers(labelsOf(group.options, ids(group)))}</p>
        </div>
      ))}
    </div>
  );
  return (
    <section className={styles.taskResult} data-testid={tid('review-task-{taskId}', { taskId })}>
      <div className="row-between" data-status={status} data-testid={tid('result-task-{taskId}', { taskId })}>
        <strong>{t.status[status]}</strong>
        <span className="muted" data-testid={tid('result-task-score')}>
          {t.taskScore(result.score, result.weight)}
        </span>
      </div>
      <h4 className={styles.prompt}>{task.prompt}</h4>
      {answer ? (
        <ReviewMeasurement
          testId={tid('review-measurement-{taskId}', { taskId })}
          evidenceKey={taskId}
          input={result.response.numeric}
          reference={answer}
          show={show}
        />
      ) : (
        <div className={styles.answers}>
          {column(t.yours, tid('review-your-answer-{taskId}', { taskId }), (group) => group.selected)}
          {column(t.reference, tid('review-correct-answer-{taskId}', { taskId }), (group) => group.correct)}
        </div>
      )}
      <p>
        {result.explanation} <FootnoteRefs claimIds={result.claimIds} />
      </p>
      {groups.length > 0 && (
        <Disclosure summary={t.options}>
          {groups.map((group) => (
            <Rationales key={group.id} group={group} />
          ))}
        </Disclosure>
      )}
    </section>
  );
}
