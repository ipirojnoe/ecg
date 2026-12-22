import { findInterval, type EcgEvidence, type IntervalKind } from '../ecg/evidence';
import { ru } from '../copy/ru';
import { accuracyKey, fieldInterval, gradedFields, taskInterval } from '../education/protocol';
import type { AnnotationDoc, ClinicalCase } from '../medical/schemas';

/** Places of the manual annotation that prove the references, by the id of the task or of the protocol field. */
export function caseEvidence(
  caseDoc: ClinicalCase,
  annotations: AnnotationDoc | null,
): Map<string, EcgEvidence> {
  const found = new Map<string, EcgEvidence>();
  if (!annotations?.available) return found;
  const { focus } = caseDoc;
  const add = (key: string, kind: IntervalKind | null, value: number | null | undefined, lead?: unknown) => {
    if (!kind || value == null || !focus) return;
    const at = { lead: typeof lead === 'string' ? lead : focus.lead, timeMs: focus.time_ms };
    const interval = findInterval(annotations, kind, value, at);
    if (interval) found.set(key, { ...interval, lead: at.lead, label: ru.protocol.field(accuracyKey(kind)) });
  };
  for (const task of caseDoc.tasks)
    add(task.task_id, taskInterval(task), task.answer?.value, task.reference?.lead);
  for (const { field } of gradedFields(caseDoc.protocol))
    if (field.reference?.unit === 'ms' && field.input === 'number')
      add(field.field_id, fieldInterval(field.field_id), field.reference.value);
  return found;
}
