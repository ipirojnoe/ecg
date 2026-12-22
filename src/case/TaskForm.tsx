import { Checkbox } from '../components/ui/Choice';
import { ru } from '../copy/ru';
import { accuracyKey, taskInterval } from '../education/protocol';
import type { CaseTask } from '../medical/schemas';
import { tid } from '../testing/testIds';
import { MeasuredField } from './MeasuredField';
import type { CaseSession } from './useCaseSession';
import styles from './Case.module.css';

const t = ru.caseView;

const toggled = (list: string[] = [], id: string) =>
  list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

interface TaskFormProps {
  tasks: CaseTask[];
  session: CaseSession;
}

/** Tasks of the case with their inputs. */
export function TaskForm({ tasks, session }: TaskFormProps) {
  const { answerTask, measurement } = session;
  return tasks.map((task) => {
    const taskId = task.task_id;
    const answer = session.tasks[taskId];
    const interval = taskInterval(task);
    return (
      <fieldset key={taskId} className={styles.task} data-testid={tid('task-{taskId}', { taskId })}>
        <legend>{task.prompt}</legend>
        <p className="small muted">{`${t.points(task.weight)} `}</p>
        {task.options && (
          <div data-answer-group>
            {task.options.map((option) => (
              <Checkbox
                key={option.id}
                checked={answer?.selected?.includes(option.id) ?? false}
                onChange={() => answerTask(taskId, { selected: toggled(answer?.selected, option.id) })}
                data-testid={tid('option-{taskId}-{optionId}', { taskId, optionId: option.id })}
              >
                {option.label}
              </Checkbox>
            ))}
          </div>
        )}
        {task.groups?.map((group) => (
          <fieldset key={group.id} className={styles.taskGroup} data-answer-group>
            <legend>{group.label}</legend>
            <p className="small muted">{group.prompt}</p>
            {group.options.map((option) => (
              <Checkbox
                key={option.id}
                checked={answer?.groups?.[group.id]?.includes(option.id) ?? false}
                onChange={() =>
                  answerTask(taskId, {
                    groups: { ...answer?.groups, [group.id]: toggled(answer?.groups?.[group.id], option.id) },
                  })
                }
                data-testid={tid('option-{taskId}-{groupId}-{optionId}', {
                  taskId,
                  groupId: group.id,
                  optionId: option.id,
                })}
              >
                {option.label}
              </Checkbox>
            ))}
          </fieldset>
        ))}
        {task.answer && (
          <MeasuredField
            label={interval ? ru.protocol.field(accuracyKey(interval)) : t.value}
            unit="ms"
            interval={interval}
            measurement={measurement}
            value={answer?.numeric}
            onValueChange={(numeric) => answerTask(taskId, { numeric })}
            testId={tid('numeric-{taskId}', { taskId })}
          />
        )}
      </fieldset>
    );
  });
}
