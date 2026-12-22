import { ru } from '../copy/ru';
import type { ClinicalCase } from '../medical/schemas';
import { tid } from '../testing/testIds';

const t = ru.review;

/** Statement of the ECG machine. It is shown only after the answer and is never a reference (D-06). */
export function MachineStatements({ statements }: { statements: ClinicalCase['machine_statements'] }) {
  if (!statements || statements.statements.length === 0) return null;
  return (
    <section className="stack-sm" data-testid={tid('case-machine-statements')}>
      <h3>{t.machine}</h3>
      <p className="small muted">{t.machineNote}</p>
      <ul>
        {statements.statements.map((statement) => (
          <li key={statement.code}>{statement.text_ru}</li>
        ))}
      </ul>
    </section>
  );
}
