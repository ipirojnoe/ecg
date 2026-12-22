// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { Button, LinkButton } from '../../../src/components/ui/Button';
import { Checkbox, Radio } from '../../../src/components/ui/Choice';
import { FileButton } from '../../../src/components/ui/FileButton';
import { NumberField } from '../../../src/components/ui/NumberField';
import { SearchField } from '../../../src/components/ui/SearchField';
import { SegmentedControl } from '../../../src/components/ui/SegmentedControl';
import { Select } from '../../../src/components/ui/Select';
import { Tabs } from '../../../src/components/ui/Tabs';
import { TextArea } from '../../../src/components/ui/TextArea';

afterEach(cleanup);

const OPTIONS = [
  { value: 'a', label: 'Первый' },
  { value: 'b', label: 'Второй' },
  { value: 'c', label: 'Третий' },
];
const press = (name: string) => fireEvent.keyDown(document.activeElement!, { key: name });

function Segmented() {
  const [value, setValue] = useState('a');
  return <SegmentedControl label="Выбор" value={value} options={OPTIONS} onChange={setValue} />;
}

function TabsHost() {
  const [value, setValue] = useState('a');
  return (
    <Tabs label="Вкладки" value={value} tabs={OPTIONS} onChange={setValue}>
      Содержимое {value}
    </Tabs>
  );
}

describe('SegmentedControl', () => {
  const checked = () => screen.getAllByRole('radio').map((r) => r.getAttribute('aria-checked'));

  it('is one Tab stop; arrows, Home and End move the choice and the focus', () => {
    render(<Segmented />);
    expect(screen.getByRole('radiogroup', { name: 'Выбор' })).toBeTruthy();
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.tabIndex)).toEqual([0, -1, -1]);
    radios[0].focus();
    const steps: [string, number][] = [
      ['ArrowRight', 1],
      ['ArrowDown', 2],
      ['ArrowRight', 0],
      ['ArrowLeft', 2],
      ['ArrowUp', 1],
      ['Home', 0],
      ['End', 2],
      ['x', 2],
    ];
    for (const [name, index] of steps) {
      press(name);
      expect(checked(), name).toEqual(radios.map((_, i) => String(i === index)));
      expect(document.activeElement, name).toBe(radios[index]);
    }
  });

  it('a click selects', () => {
    render(<Segmented />);
    fireEvent.click(screen.getByText('Второй'));
    expect(checked()).toEqual(['false', 'true', 'false']);
  });
});

describe('Tabs', () => {
  it('follows the ARIA tabs pattern', () => {
    render(<TabsHost />);
    const tabs = screen.getAllByRole('tab');
    const panel = screen.getByRole('tabpanel', { name: 'Первый' });
    expect(screen.getByRole('tablist', { name: 'Вкладки' })).toBeTruthy();
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
    expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1, -1]);
    for (const tab of tabs) expect(tab.getAttribute('aria-controls')).toBe(panel.id);
  });

  it('switches with the keyboard and with a click', () => {
    render(<TabsHost />);
    screen.getAllByRole('tab')[0].focus();
    press('ArrowLeft');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Третий' }));
    expect(screen.getByRole('tabpanel', { name: 'Третий' }).textContent).toBe('Содержимое c');
    press('a');
    expect(screen.getByRole('tabpanel').textContent).toBe('Содержимое c');
    fireEvent.click(screen.getByRole('tab', { name: 'Второй' }));
    expect(screen.getByRole('tabpanel').textContent).toBe('Содержимое b');
  });
});

describe('form fields', () => {
  it('every field has a visible label and reports its value', () => {
    const onChange = vi.fn();
    render(
      <>
        <SearchField label="Поиск" onValueChange={onChange} />
        <NumberField label="Длина" unit="мм" onValueChange={onChange} />
        <TextArea label="Заключение" onValueChange={onChange} />
        <Select label="Тема" onChange={(e) => onChange(e.target.value)}>
          <option value="1">Один</option>
          <option value="2">Два</option>
        </Select>
        <FileButton onChange={(e) => onChange(e.target.files?.[0].name)}>Файл</FileButton>
      </>,
    );
    fireEvent.change(screen.getByRole('searchbox', { name: 'Поиск' }), { target: { value: 'q' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Длина' }), { target: { value: '5' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Заключение' }), { target: { value: 't' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Тема' }), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Файл'), { target: { files: [new File(['{}'], 'p.json')] } });
    expect(onChange.mock.calls.flat()).toEqual(['q', '5', 't', '2', 'p.json']);
  });

  it('checkbox and radio are labelled by their text', () => {
    const onChange = vi.fn();
    render(
      <>
        <Checkbox checked={false} onChange={onChange}>
          Галочка
        </Checkbox>
        <Radio name="r" checked={false} onChange={onChange}>
          Точка
        </Radio>
      </>,
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'Галочка' }));
    fireEvent.click(screen.getByText('Точка'));
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('a button does not submit forms by default; a link button stays a link', () => {
    render(
      <>
        <Button variant="danger">Действие</Button>
        <LinkButton href="#/learn" variant="primary">
          Переход
        </LinkButton>
      </>,
    );
    expect(screen.getByRole('button').getAttribute('type')).toBe('button');
    expect(screen.getByRole('link', { name: 'Переход' }).getAttribute('href')).toBe('#/learn');
  });
});
