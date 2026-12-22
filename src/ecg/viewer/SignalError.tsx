import { Button } from '../../components/ui/Button';
import { ru } from '../../copy/ru';
import { tid } from '../../testing/testIds';

/** The signal was not downloaded: nothing is drawn instead of it, the download can be repeated. */
export function SignalError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="stack-sm" role="alert" data-testid={tid('ecg-error')}>
      <p>{ru.ecg.signalError}</p>
      <div>
        <Button onClick={onRetry} data-testid={tid('ecg-retry')}>
          {ru.common.retry}
        </Button>
      </div>
    </div>
  );
}
