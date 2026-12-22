import { useId, useState } from 'react';
import { ru } from '../../copy/ru';
import { tid } from '../../testing/testIds';
import { SearchField } from '../../components/ui/SearchField';

const t = ru.library;

interface TopicFieldProps {
  topics: { id: string; name: string }[];
  value: string;
  onChange: (topicId: string) => void;
}

/** Choice of a topic with a search by its name. Filters only when the text is the name of a topic. */
export function TopicField({ topics, value, onChange }: TopicFieldProps) {
  const listId = useId();
  const [text, setText] = useState(() => topics.find(({ id }) => id === value)?.name ?? '');
  const onText = (next: string) => {
    setText(next);
    const found = topics.find(({ name }) => name.toLowerCase() === next.trim().toLowerCase());
    const id = found?.id ?? '';
    if (id !== value) onChange(id);
  };
  return (
    <div>
      <SearchField
        label={t.topic}
        placeholder={t.anyTopic}
        list={listId}
        value={text}
        onValueChange={onText}
        data-testid={tid('library-topic')}
      />
      <datalist id={listId}>
        {topics.map(({ id, name }) => (
          <option key={id} value={name} />
        ))}
      </datalist>
    </div>
  );
}
