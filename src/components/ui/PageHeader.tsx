import { useEffect, type ReactNode } from 'react';
import { shell } from '../../copy/ru/shell';
import { LinkButton } from './Button';
import { Icon } from './Icon';
import styles from './PageHeader.module.css';

interface PageHeaderProps {
  title: string;
  lead?: ReactNode;
  /** Link to the section this page belongs to. */
  back?: { href: string; label: string };
  /** Short name for the browser tab; the heading is used by default. */
  tabTitle?: string;
  children?: ReactNode;
}

/** The only <h1> of a page. It also names the browser tab. */
export function PageHeader({ title, lead, back, tabTitle, children }: PageHeaderProps) {
  useEffect(() => {
    document.title = shell.documentTitle(tabTitle ?? title);
  }, [tabTitle, title]);
  return (
    <header className={styles.header}>
      <div className={styles.text}>
        {back && (
          <LinkButton className={styles.back} href={back.href}>
            <Icon name="back" size={16} />
            {back.label}
          </LinkButton>
        )}
        <h1>{title}</h1>
        {lead && <p className={styles.lead}>{lead}</p>}
      </div>
      {children && <div className="row">{children}</div>}
    </header>
  );
}
