import { useState, type ChangeEvent } from 'react';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { FileButton } from '../../components/ui/FileButton';
import { Toast } from '../../components/ui/Toast';
import { ru } from '../../copy/ru';
import { todayIso } from '../../education/progress';
import { MAX_PROGRESS_BYTES } from '../../education/progressMigration';
import { useProgress } from '../../state/ProgressContext';
import { tid } from '../../testing/testIds';

const t = ru.settings;

function downloadJson(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** Export, import and reset of the stored progress. */
export function ProgressData() {
  const { progress, actions } = useProgress();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const attempts = Object.values(progress.taskStats).reduce((sum, stats) => sum + stats.attempts, 0);

  const readFile = async (file: File): Promise<{ ok: boolean; text: string }> => {
    if (file.size > MAX_PROGRESS_BYTES) return { ok: false, text: t.tooLarge };
    try {
      const result = await actions.importProgress(await file.text());
      return result.ok
        ? { ok: true, text: t.imported }
        : { ok: false, text: t.importFailed(result.error ?? '') };
    } catch {
      return { ok: false, text: t.readFailed };
    }
  };
  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    setMessage(null);
    setMessage(await readFile(file));
    // The same file can be chosen again after it has been corrected.
    input.value = '';
  };
  const exportFile = () => {
    downloadJson(`ecg-progress-${todayIso()}.json`, actions.exportProgress());
    setToast(t.exported);
  };
  const reset = () => {
    actions.resetProgress();
    setConfirming(false);
    setMessage({ ok: true, text: t.resetDone });
  };

  return (
    <>
      <Card title={t.data}>
        <div className="stack">
          <p className="prose">{t.dataText}</p>
          <p className="muted">{t.current(Object.keys(progress.cases).length, attempts)}</p>
          <div className="row">
            <Button onClick={exportFile} data-testid={tid('export-progress')}>
              {t.export}
            </Button>
            <FileButton
              accept="application/json,.json"
              onChange={onFile}
              data-testid={tid('import-progress')}
            >
              {t.import}
            </FileButton>
            <Button variant="danger" onClick={() => setConfirming(true)} data-testid={tid('reset-progress')}>
              {t.reset}
            </Button>
          </div>
          {message && (
            <p role={message.ok ? 'status' : 'alert'} data-testid={tid('import-message')}>
              {message.text}
            </p>
          )}
        </div>
        <ConfirmDialog
          open={confirming}
          title={t.resetTitle}
          confirmLabel={t.resetConfirm}
          onConfirm={reset}
          onCancel={() => setConfirming(false)}
          acceptTestId={tid('confirm-reset')}
        >
          <p>{t.resetText}</p>
        </ConfirmDialog>
      </Card>
      <Toast message={toast} onClose={() => setToast(null)} />
    </>
  );
}
