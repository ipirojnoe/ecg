import { buildHash } from '../../app/routes';
import { LinkButton } from '../../components/ui/Button';
import { PageHeader } from '../../components/ui/PageHeader';
import { ru } from '../../copy/ru';

const t = ru.notFound;

export default function NotFoundPage() {
  return (
    <>
      <PageHeader title={t.title} lead={t.lead} />
      <div>
        <LinkButton href={buildHash('home')}>{t.home}</LinkButton>
      </div>
    </>
  );
}
