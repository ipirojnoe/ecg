import { useState, type ReactNode } from 'react';
import { BottomSheet, type SheetPosition } from '../components/ui/BottomSheet';
import { Button } from '../components/ui/Button';
import { Drawer } from '../components/ui/Dialog';
import { ru } from '../copy/ru';
import type { ScreenSize } from '../hooks/useMediaQuery';
import { tid } from '../testing/testIds';
import styles from './Case.module.css';

interface CasePanelProps {
  screen: ScreenSize;
  title: string;
  /** Title of the folded panel on a phone: it also says how far the protocol is. */
  sheetTitle: string;
  position: SheetPosition;
  onPositionChange: (position: SheetPosition) => void;
  /** Button that stays on the screen while the content scrolls. */
  action: ReactNode;
  children: ReactNode;
}

/** Place of the protocol and of the review: a column, a block under the ECG or a sheet at the bottom of a phone. */
export function CasePanel(props: CasePanelProps) {
  const { screen, title, sheetTitle, position, onPositionChange, action, children } = props;
  const [drawer, setDrawer] = useState(false);
  if (screen === 'phone')
    return (
      <BottomSheet
        title={sheetTitle}
        position={position}
        onPositionChange={onPositionChange}
        action={action}
        testId={tid('case-bottom-sheet')}
        handleTestId={tid('case-panel-toggle')}
      >
        <div data-testid={tid('case-protocol')}>{children}</div>
      </BottomSheet>
    );

  const content = (
    <div data-testid={tid('case-protocol')}>
      {children}
      {action && <div className={styles.panelAction}>{action}</div>}
    </div>
  );
  // With an answer the action is gone: the review belongs to the page, next to the ECG.
  if (screen === 'tablet' && drawer && action)
    return (
      <Drawer open title={title} onClose={() => setDrawer(false)}>
        {content}
      </Drawer>
    );
  return (
    <section className={styles.panel} aria-label={title}>
      {screen === 'tablet' && action && (
        <div className="row-between">
          <h2>{title}</h2>
          <Button onClick={() => setDrawer(true)} data-testid={tid('case-panel-toggle')}>
            {ru.caseView.openPanel}
          </Button>
        </div>
      )}
      {content}
    </section>
  );
}
