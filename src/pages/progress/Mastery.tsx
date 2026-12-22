import { buildHash } from '../../app/routes';
import { LinkButton } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Meter } from '../../components/ui/Meter';
import { sectionLabel } from '../../copy/labels';
import { ru } from '../../copy/ru';
import { sectionMastery, type ProgressState, type SectionMastery } from '../../education/progress';
import { tid } from '../../testing/testIds';

const t = ru.progress;

function Section({ section }: { section: SectionMastery }) {
  return (
    <Meter value={section.percentage} label={sectionLabel(section.key)} note={t.attempts(section.attempts)} />
  );
}

/** Mastery by sections of the classifier. Weak ones stand first, with the practice on them. */
export function Mastery({ progress }: { progress: ProgressState }) {
  const sections = sectionMastery(progress);
  const weak = sections.filter((section) => section.weak);
  const rest = sections.filter((section) => !section.weak);
  return (
    <Card title={t.mastery} data-testid={tid('progress-mastery')}>
      {sections.length === 0 && <p className="muted">{t.masteryEmpty}</p>}
      {weak.length > 0 && (
        <section className="stack-sm">
          <h3>{t.weak}</h3>
          <ul className="rows">
            {weak.map((section) => (
              <li key={section.key}>
                <div>
                  <Section section={section} />
                </div>
                <LinkButton
                  href={buildHash('library', {}, { section: section.key })}
                  aria-label={`${ru.common.practiceTopic}: ${sectionLabel(section.key)}`}
                >
                  {ru.common.practiceTopic}
                </LinkButton>
              </li>
            ))}
          </ul>
        </section>
      )}
      {rest.length > 0 && (
        <div className="grid-2">
          {rest.map((section) => (
            <Section key={section.key} section={section} />
          ))}
        </div>
      )}
      {sections.length > 0 && <p className="small muted">{t.masteryNote}</p>}
    </Card>
  );
}
