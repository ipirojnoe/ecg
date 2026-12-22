// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { BottomSheet, type SheetPosition } from '../../../src/components/ui/BottomSheet';
import { ConfirmDialog, Dialog, Drawer } from '../../../src/components/ui/Dialog';
import { Toast } from '../../../src/components/ui/Toast';
import { Tooltip } from '../../../src/components/ui/Tooltip';

afterEach(cleanup);

const key = (name: string, init = {}) => fireEvent.keyDown(document.activeElement!, { key: name, ...init });

function DialogHost() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Открыть
      </button>
      <Dialog open={open} title="Заголовок" onClose={() => setOpen(false)} testId="dialog">
        <button type="button">Первая</button>
        <button type="button">Последняя</button>
      </Dialog>
    </>
  );
}

function openDialog() {
  render(<DialogHost />);
  const opener = screen.getByText('Открыть');
  opener.focus();
  fireEvent.click(opener);
  return opener;
}

describe('Dialog', () => {
  it('is named by its title and takes the focus', () => {
    openDialog();
    const dialog = screen.getByRole('dialog', { name: 'Заголовок' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement).toBe(screen.getByText('Первая'));
  });

  it('keeps Tab inside in both directions', () => {
    openDialog();
    key('Tab', { shiftKey: true });
    expect(document.activeElement).toBe(screen.getByText('Последняя'));
    key('Tab');
    expect(document.activeElement).toBe(screen.getByText('Первая'));
  });

  it('closes on Esc and returns the focus to the opener', () => {
    const opener = openDialog();
    key('Escape');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('closes on a press on the backdrop, not inside', () => {
    openDialog();
    const dialog = screen.getByRole('dialog');
    fireEvent.mouseDown(dialog);
    expect(screen.queryByRole('dialog')).toBeTruthy();
    fireEvent.mouseDown(dialog.parentElement!);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('ConfirmDialog and Drawer', () => {
  it('starts on «Отмена» and separates the two answers', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <ConfirmDialog open title="Сбросить?" confirmLabel="Сбросить" onConfirm={onConfirm} onCancel={onCancel}>
        <p>Текст</p>
      </ConfirmDialog>,
    );
    expect(document.activeElement).toBe(screen.getByTestId('confirm-dialog-cancel'));
    fireEvent.click(screen.getByTestId('confirm-dialog-accept'));
    expect([onConfirm.mock.calls.length, onCancel.mock.calls.length]).toEqual([1, 0]);
    key('Escape');
    expect([onConfirm.mock.calls.length, onCancel.mock.calls.length]).toEqual([1, 1]);
  });

  it('the drawer has its own close button', () => {
    const onClose = vi.fn();
    render(
      <Drawer open title="Панель" onClose={onClose}>
        <p>Текст</p>
      </Drawer>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

function SheetHost() {
  const [position, setPosition] = useState<SheetPosition>('collapsed');
  return (
    <BottomSheet
      title="Задания"
      position={position}
      onPositionChange={setPosition}
      action={<button type="button">Проверить</button>}
      testId="sheet"
    >
      <button type="button">Внутри</button>
    </BottomSheet>
  );
}

describe('BottomSheet', () => {
  const sheet = () => screen.getByTestId('sheet');
  const handle = () => screen.getByRole('button', { name: 'Задания' });

  it('keeps its action within reach in every position', () => {
    render(<SheetHost />);
    for (const position of ['End', 'ArrowUp', 'Home']) {
      fireEvent.keyDown(handle(), { key: position });
      expect(screen.getByRole('button', { name: 'Проверить' })).toBeTruthy();
    }
  });

  it('has three positions, changed with the keyboard', () => {
    render(<SheetHost />);
    handle().focus();
    expect(sheet().dataset.position).toBe('collapsed');
    expect(screen.queryByRole('button', { name: 'Внутри' })).toBeNull();
    const steps = [
      ['ArrowUp', 'half'],
      ['ArrowUp', 'full'],
      ['ArrowUp', 'full'],
      ['ArrowDown', 'half'],
      ['Home', 'full'],
      ['End', 'collapsed'],
      ['ArrowDown', 'collapsed'],
    ];
    for (const [name, position] of steps) {
      fireEvent.keyDown(handle(), { key: name });
      expect(sheet().dataset.position, name).toBe(position);
    }
  });

  it('is a modal dialog only at full height', () => {
    render(<SheetHost />);
    fireEvent.click(handle());
    expect(sheet().getAttribute('role')).toBe('region');
    expect(handle().getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(handle(), { key: 'ArrowUp' });
    expect(sheet().getAttribute('role')).toBe('dialog');
    expect(sheet().getAttribute('aria-modal')).toBe('true');
  });

  it.each(['half', 'full'])('Esc collapses it from «%s» and returns the focus to the handle', (from) => {
    render(<SheetHost />);
    fireEvent.click(handle());
    if (from === 'full') fireEvent.keyDown(handle(), { key: 'Home' });
    screen.getByRole('button', { name: 'Внутри' }).focus();
    key('Escape');
    expect(sheet().dataset.position).toBe('collapsed');
    expect(document.activeElement).toBe(handle());
  });
});

describe('Tooltip and Toast', () => {
  it('the tooltip describes the control on focus and on hover, and Esc hides it', () => {
    render(
      <Tooltip text="Пояснение">
        <button type="button">Кнопка</button>
      </Tooltip>,
    );
    const button = screen.getByRole('button');
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.focus(button);
    expect(button.getAttribute('aria-describedby')).toBe(screen.getByRole('tooltip').id);
    fireEvent.keyDown(button, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.mouseEnter(button.parentElement!);
    expect(screen.getByRole('tooltip').textContent).toBe('Пояснение');
    fireEvent.mouseLeave(button.parentElement!);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('the toast is announced and closed by the user', () => {
    const onClose = vi.fn();
    const { rerender } = render(<Toast message={null} onClose={onClose} />);
    expect(screen.getByRole('status').textContent).toBe('');
    rerender(<Toast message="Готово" onClose={onClose} />);
    expect(screen.getByRole('status').textContent).toContain('Готово');
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
