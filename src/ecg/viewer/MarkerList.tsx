import { Button } from '../../components/ui/Button';
import { ru } from '../../copy/ru';
import { tid } from '../../testing/testIds';
import { displayLeadLabel } from '../layout';
import type { UserMarker } from '../renderer';

const t = ru.ecg;

interface MarkerListProps {
  markers: UserMarker[];
  /** Display labels of the channels of the record. */
  leadLabels: string[];
  onDelete: (id: string) => void;
  onClear: () => void;
}

export function MarkerList({ markers, leadLabels, onDelete, onClear }: MarkerListProps) {
  const leadOf = (m: UserMarker) => leadLabels[m.leadIndex ?? -1] ?? displayLeadLabel(m.lead);
  return (
    <>
      {markers.length > 0 && (
        <div className="row-between">
          <strong>{t.markers(markers.length)}</strong>
          <Button variant="quiet" onClick={onClear} data-testid={tid('clear-markers')}>
            {t.clearMarkers}
          </Button>
        </div>
      )}
      <ul className="rows small" data-testid={tid('marker-list')} hidden={markers.length === 0}>
        {markers.map((m, i) => (
          <li key={m.id} data-testid={tid('marker-item')}>
            <span>{t.marker(i + 1, leadOf(m), m.timeMs, m.voltageMv)}</span>
            <Button
              variant="quiet"
              aria-label={t.deleteMarkerLabel(i + 1)}
              onClick={() => onDelete(m.id)}
              data-testid={tid('delete-marker-{markerId}', { markerId: m.id })}
            >
              {t.deleteMarker}
            </Button>
          </li>
        ))}
      </ul>
    </>
  );
}
