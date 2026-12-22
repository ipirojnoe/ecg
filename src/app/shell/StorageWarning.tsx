import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Icon } from '../../components/ui/Icon';
import { shell } from '../../copy/ru/shell';
import { useProgress } from '../../state/ProgressContext';
import { tid } from '../../testing/testIds';
import { buildHash } from '../routes';
import styles from './Shell.module.css';

/** Shown while the browser refuses to store the progress. */
export function StorageWarning() {
  const { storageProblem } = useProgress();
  const [hidden, setHidden] = useState(false);
  if (!storageProblem || hidden) return null;
  return (
    <div className={styles.storageWarning} role="alert" data-testid={tid('storage-warning')}>
      <Icon name="warning" />
      <p>{shell.storageWarning[storageProblem]}</p>
      <a href={buildHash('settings')}>{shell.storageExport}</a>
      <Button variant="quiet" onClick={() => setHidden(true)}>
        {shell.storageHide}
      </Button>
    </div>
  );
}
