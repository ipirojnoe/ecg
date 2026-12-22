import { ru } from '../copy/ru';
import { useAsync } from '../hooks/useAsync';
import { loadCase, loadEcgRecord, loadProtocolOptions } from '../medical/loadData';
import { ErrorState, LoadingState } from '../components/ui/StateBlock';
import { CaseWorkstation, type CaseWorkstationProps } from './CaseWorkstation';

type CaseLoaderProps = Omit<CaseWorkstationProps, 'caseDoc' | 'record' | 'protocolOptions'> & {
  caseId: string;
};

/** Loads a case with its record and the answer lists, then opens the workstation. */
export function CaseLoader({ caseId, ...rest }: CaseLoaderProps) {
  const loaded = useAsync(async () => {
    const [caseDoc, options] = await Promise.all([loadCase(caseId), loadProtocolOptions()]);
    return { caseDoc, protocolOptions: options.lists, record: await loadEcgRecord(caseDoc.ecg_id) };
  }, [caseId]);
  if (loaded.loading) return <LoadingState label={ru.caseView.loadingCase} lines={8} />;
  if (!loaded.data) return <ErrorState message={ru.caseView.loadError} onRetry={loaded.reload} />;
  return <CaseWorkstation key={caseId} {...loaded.data} {...rest} />;
}
