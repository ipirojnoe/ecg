import {
  AnnotationSchema,
  CardsDocSchema,
  CaseIndexSchema,
  CaseSchema,
  ClaimsDocSchema,
  CriteriaDocSchema,
  CurriculumSchema,
  ProtocolOptionsSchema,
  RecordSchema,
  SourcesDocSchema,
  TaxonomyDocSchema,
  type AnnotationDoc,
  type CaseIndexEntry,
  type Claim,
  type ClinicalCase,
  type Criterion,
  type Curriculum,
  type EcgRecord,
  type KnowledgeCard,
  type Source,
  type TaxonomyItem,
} from './schemas';

const cache = new Map<string, Promise<unknown>>();

export function assetUrl(path: string): string {
  const base = import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`;
  return `${base}${path.replace(/^\/+/, '')}`;
}

async function fetchJson<T>(path: string, parser: { parse: (v: unknown) => T }): Promise<T> {
  const res = await fetch(assetUrl(path));
  if (!res.ok) throw new Error(`Не удалось загрузить ${path} (HTTP ${res.status})`);
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    throw new Error(`Некорректный JSON в ${path}`);
  }
  return parser.parse(json);
}

function cached<T>(key: string, loader: () => Promise<T>): Promise<T> {
  const existing = cache.get(key);
  if (existing) return existing as Promise<T>;
  const holder: { promise?: Promise<T> } = {};
  const promise = loader().catch((err) => {
    // Failed requests must not poison the cache: retries need a fresh fetch.
    if (cache.get(key) === holder.promise) cache.delete(key);
    throw err;
  });
  holder.promise = promise;
  cache.set(key, promise);
  return promise;
}


export const loadEcgRecord = (ecgId: string) =>
  cached(`record:${ecgId}`, () => fetchJson(`data/ecg/records/${ecgId}.json`, RecordSchema));
export const loadAnnotations = (ecgId: string) =>
  cached(`annotations:${ecgId}`, () => fetchJson(`data/ecg/annotations/${ecgId}.json`, AnnotationSchema));
export const loadCaseIndex = () => cached('case-index', () => fetchJson('data/cases/index.json', CaseIndexSchema));
export const loadCase = (caseId: string) =>
  cached(`case:${caseId}`, () => fetchJson(`data/cases/${caseId}.json`, CaseSchema));
export const loadTaxonomy = () =>
  cached('taxonomy', () => fetchJson('data/medical/taxonomy.json', TaxonomyDocSchema));
export const loadCards = () => cached('cards', () => fetchJson('data/medical/cards.json', CardsDocSchema));
export const loadCriteria = () =>
  cached('criteria', () => fetchJson('data/medical/criteria.json', CriteriaDocSchema));
export const loadClaims = () => cached('claims', () => fetchJson('data/medical/claims.json', ClaimsDocSchema));
export const loadSources = () => cached('sources', () => fetchJson('data/medical/sources.json', SourcesDocSchema));
export const loadProtocolOptions = () =>
  cached('protocol-options', () => fetchJson('data/medical/protocol_options.json', ProtocolOptionsSchema));
export const loadCurriculum = () =>
  cached('curriculum', () => fetchJson('data/lessons/curriculum.json', CurriculumSchema));

export async function fetchSignalBuffer(record: EcgRecord): Promise<ArrayBuffer> {
  const path = `data/ecg/${record.signal.file}`;
  const res = await fetch(assetUrl(path));
  if (!res.ok) throw new Error(`Не удалось загрузить сигнал ${path} (HTTP ${res.status})`);
  const buf = await res.arrayBuffer();
  const expected = record.n_samples * record.n_leads * 2;
  if (buf.byteLength !== expected) {
    throw new Error(`Размер сигнала ${buf.byteLength} не соответствует ожидаемому ${expected}`);
  }
  return buf;
}

export type LoadedData = {
  taxonomy: TaxonomyItem[];
  cards: KnowledgeCard[];
  criteria: Criterion[];
  claims: Claim[];
  sources: Source[];
};

export async function loadKnowledgeBundle(): Promise<LoadedData> {
  const [tax, cardsDoc, critDoc, claimsDoc, sourcesDoc] = await Promise.all([
    loadTaxonomy(),
    loadCards(),
    loadCriteria(),
    loadClaims(),
    loadSources(),
  ]);
  return {
    taxonomy: tax.items,
    cards: cardsDoc.cards,
    criteria: critDoc.criteria,
    claims: claimsDoc.claims,
    sources: sourcesDoc.sources,
  };
}

export type { AnnotationDoc, CaseIndexEntry, ClinicalCase, Criterion, Curriculum, EcgRecord, KnowledgeCard, Source, TaxonomyItem };
