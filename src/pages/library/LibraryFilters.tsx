import { Checkbox } from '../../components/ui/Choice';
import { SearchField } from '../../components/ui/SearchField';
import { Select } from '../../components/ui/Select';
import { difficultyLabel, sectionLabel } from '../../copy/labels';
import { ru } from '../../copy/ru';
import { tid } from '../../testing/testIds';
import { CASE_STATUSES, SORTS, type FilterKey, type Filters } from './filters';
import { TopicField } from './TopicField';

const t = ru.library;

interface LibraryFiltersProps {
  filters: Filters;
  onChange: (key: FilterKey, value: string) => void;
  sections: string[];
  /** Topics that have at least one record; empty until their names are loaded. */
  topics: { id: string; name: string }[];
  /** How many times all filters were reset. */
  resets: number;
}

export function LibraryFilters({ filters, onChange, sections, topics, resets }: LibraryFiltersProps) {
  const select = (key: FilterKey, label: string, any: string | null, options: [string, string][]) => (
    <Select label={label} value={filters[key]} onChange={(e) => onChange(key, e.target.value)}>
      {any !== null && <option value="">{any}</option>}
      {options.map(([value, text]) => (
        <option key={value} value={value}>
          {text}
        </option>
      ))}
    </Select>
  );
  return (
    <div className="stack-sm" data-testid={tid('library-filters')}>
      <div className="filters">
        <SearchField
          label={t.search}
          placeholder={t.searchPlaceholder}
          inputMode="numeric"
          value={filters.q}
          onValueChange={(value) => onChange('q', value)}
          data-testid={tid('case-search')}
        />
        {select(
          'difficulty',
          t.difficulty,
          t.anyDifficulty,
          [1, 2, 3].map((level) => [String(level), difficultyLabel(level)]),
        )}
        {select('leads', t.leads, t.anyLeads, [
          ['12', t.leads12],
          ['1-2', t.leads1or2],
        ])}
        {select(
          'status',
          t.status,
          t.anyStatus,
          CASE_STATUSES.map((status) => [status, t.statuses[status]]),
        )}
        {select(
          'section',
          t.section,
          t.allSections,
          sections.map((id) => [id, sectionLabel(id)]),
        )}
        {/* The text of the field follows the address when the names arrive and after a reset. */}
        <TopicField
          key={`${resets}:${topics.length}`}
          topics={topics}
          value={filters.topic}
          onChange={(id) => onChange('topic', id)}
        />
      </div>
      <div className="row">
        <Select
          inline
          label={t.sort}
          value={filters.sort || 'number'}
          onChange={(e) => onChange('sort', e.target.value === 'number' ? '' : e.target.value)}
        >
          {SORTS.map((sort) => (
            <option key={sort} value={sort}>
              {t.sorts[sort]}
            </option>
          ))}
        </Select>
        <Checkbox
          checked={filters.measurements === '1'}
          onChange={(e) => onChange('measurements', e.target.checked ? '1' : '')}
        >
          {t.withMeasurements}
        </Checkbox>
      </div>
      <p className="small muted">{t.sectionHint}</p>
    </div>
  );
}
