import { Card } from '../../components/ui/Card';
import { ScrollRegion } from '../../components/ui/ScrollRegion';
import { formatBpm, formatMs } from '../../copy/format';
import { ru } from '../../copy/ru';
import { measurementAccuracy, type ProgressState } from '../../education/progress';
import { tid } from '../../testing/testIds';

const t = ru.progress;
const FIELDS = ['pq_ms', 'qrs_ms', 'qt_ms', 'rr_ms', 'hr_bpm'];

/** How far the own measurements are from the manual annotation of the record. */
export function Accuracy({ progress }: { progress: ProgressState }) {
  const rows = measurementAccuracy(progress, FIELDS);
  const empty = rows.every(({ attempts }) => attempts === 0);
  return (
    <Card title={t.accuracy} data-testid={tid('progress-accuracy')}>
      <p className="small muted prose">{empty ? t.accuracyEmpty : t.accuracyNote}</p>
      {!empty && (
        <ScrollRegion className="narrow" label={t.accuracy}>
          <table className="table">
            <thead>
              <tr>
                <th scope="col">{t.measurement}</th>
                <th scope="col">{t.averageError}</th>
                <th scope="col">{t.measured}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ fieldId, attempts, averageError }) => (
                <tr key={fieldId}>
                  <td>{ru.protocol.field(fieldId)}</td>
                  <td>
                    {averageError === null
                      ? '—'
                      : (fieldId === 'hr_bpm' ? formatBpm : formatMs)(averageError)}
                  </td>
                  <td>{attempts}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
    </Card>
  );
}
