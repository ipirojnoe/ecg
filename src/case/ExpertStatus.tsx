import { Badge, type Tone } from '../components/ui/Badge';
import { Tooltip } from '../components/ui/Tooltip';
import { ru } from '../copy/ru';
import type { ClinicalCase } from '../medical/schemas';
import { tid } from '../testing/testIds';

const t = ru.caseView;

type Status = ClinicalCase['expert_review_status'];

const TONES: Record<Status, Tone> = {
  not_expert_reviewed: 'neutral',
  disputed: 'warning',
  expert_reviewed: 'success',
};

/** Whether a physician has checked the answer. The note about a disputed answer names the diagnosis: it is in the review. */
export function ExpertStatus({ status }: { status: Status }) {
  return (
    <Tooltip text={t.expertHint[status]}>
      <Badge tone={TONES[status]} tabIndex={0} data-testid={tid('case-expert-status')}>
        {t.expertStatus[status]}
      </Badge>
    </Tooltip>
  );
}
