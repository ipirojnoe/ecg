import type { Source } from '../../medical/schemas';

export const authorsText = ({ authors }: Source): string =>
  Array.isArray(authors) ? authors.join(', ') : (authors ?? '');
