import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  AnnotationSchema,
  CardsDocSchema,
  CaseIndexSchema,
  CaseSchema,
  ClaimsDocSchema,
  CriteriaDocSchema,
  CurriculumSchema,
  EcgIndexSchema,
  RecordSchema,
  SourcesDocSchema,
  TaxonomyDocSchema,
} from '../../src/medical/schemas';

const ROOT = process.cwd();
const read = (p: string) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));

describe('published data contracts and traceability', () => {
  it('parses taxonomy with 113 mandatory topics and additional curriculum', () => {
    const tax = TaxonomyDocSchema.parse(read('public/data/medical/taxonomy.json'));
    const mandatory = tax.items.filter((i) => i.kind === 'mandatory');
    expect(mandatory).toHaveLength(113);
    expect(mandatory.map((i) => i.taxonomy_number)).toEqual(Array.from({ length: 113 }, (_, i) => i + 1));
    expect(tax.items.filter((i) => i.kind === 'additional').length).toBe(19);
    expect(new Set(tax.items.map((i) => i.id)).size).toBe(tax.items.length);
  });

  it('parses sources, claims, criteria, cards and enforces referential integrity', () => {
    const claims = ClaimsDocSchema.parse(read('public/data/medical/claims.json')).claims;
    const sources = SourcesDocSchema.parse(read('public/data/medical/sources.json')).sources;
    const criteria = CriteriaDocSchema.parse(read('public/data/medical/criteria.json')).criteria;
    const cards = CardsDocSchema.parse(read('public/data/medical/cards.json')).cards;
    const tax = TaxonomyDocSchema.parse(read('public/data/medical/taxonomy.json')).items;
    const claimIds = new Set(claims.map((c) => c.claim_id));
    const sourceIds = new Set(sources.map((s) => s.id));
    const taxIds = new Set(tax.map((t) => t.id));
    expect(claims.length).toBeGreaterThanOrEqual(100);
    expect(sources.length).toBeGreaterThanOrEqual(100);
    expect(cards).toHaveLength(tax.length);
    for (const c of claims) {
      expect(sourceIds.has(c.source_id)).toBe(true);
      expect(c.quote.length).toBeLessThanOrEqual(1200);
      expect(c.expert_review_status).toBe('not_expert_reviewed');
    }
    for (const crit of criteria) {
      for (const c of crit.claim_ids) expect(claimIds.has(c)).toBe(true);
      for (const tid of crit.taxonomy_ids) expect(taxIds.has(tid)).toBe(true);
    }
    for (const card of cards) {
      for (const c of card.claim_ids) expect(claimIds.has(c)).toBe(true);
      for (const s of card.source_ids) expect(sourceIds.has(s)).toBe(true);
      for (const cid of card.quantitative_criteria)
        expect(criteria.some((c) => c.criterion_id === cid)).toBe(true);
      expect(card.expert_review_status).toBe('not_expert_reviewed');
      if (card.verification_status === 'draft') expect(card.claim_ids).toHaveLength(0);
    }
    // Source discrepancies for QT/QTc thresholds are explicitly preserved.
    const qtProlonged = criteria.find((c) => c.criterion_id === 'CRIT-QT-PROLONGED')!;
    expect(qtProlonged.variants?.length).toBeGreaterThanOrEqual(4);
    expect(qtProlonged.notes).toContain('Расхождение источников');
  });

  it('validates every published ECG record, binary checksum, annotations and index', () => {
    const index = EcgIndexSchema.parse(read('public/data/ecg/index.json'));
    expect(index.records).toHaveLength(175);
    const datasets = new Set(index.records.map((r) => r.dataset_id));
    expect(Array.from(datasets).sort()).toEqual(
      [
        'chapman',
        'ludb',
        'mit-bih-arrhythmia',
        'ptb-xl',
        'qtdb',
        'vfdb',
        'ecg-fragment-dangerous-arrhythmia',
      ].sort(),
    );
    for (const entry of index.records) {
      const meta = RecordSchema.parse(read(`public/data/ecg/${entry.record_path}`));
      expect(meta.ecg_id).toBe(entry.ecg_id);
      expect(meta.n_samples * meta.n_leads * 2).toBeGreaterThan(0);
      expect(meta.license).toMatch(/CC-BY-4.0|ODC-By-1.0/);
      const bin = readFileSync(join(ROOT, 'public/data/ecg', meta.signal.file));
      expect(bin.byteLength).toBe(meta.n_samples * meta.n_leads * 2);
      const sha = createHash('sha256').update(bin).digest('hex');
      expect(sha).toBe(meta.prepared_signal_sha256);
      const ann = AnnotationSchema.parse(read(`public/data/ecg/annotations/${meta.ecg_id}.json`));
      expect(ann.ecg_id).toBe(meta.ecg_id);
      if (ann.available) expect(ann.annotation_source.toLowerCase()).not.toContain('synthetic');
      for (const ev of ann.events) {
        expect(ev.sample).toBeGreaterThanOrEqual(0);
        expect(ev.sample).toBeLessThan(meta.n_samples);
        expect(Math.abs(ev.time_ms - (ev.sample * 1000) / meta.sampling_frequency_hz)).toBeLessThan(1e-3);
      }
    }
    // Reads and hashes all 175 published signal binaries: on a loaded machine this exceeds Vitest's default 5 s.
  }, 30_000);

  it('validates all clinical cases: answers, weights, criteria, provenance and disclaimers', () => {
    const index = CaseIndexSchema.parse(read('public/data/cases/index.json'));
    const criteria = CriteriaDocSchema.parse(read('public/data/medical/criteria.json')).criteria;
    const claims = ClaimsDocSchema.parse(read('public/data/medical/claims.json')).claims;
    const criteriaIds = new Set(criteria.map((c) => c.criterion_id));
    const claimIds = new Set(claims.map((c) => c.claim_id));
    expect(index.cases).toHaveLength(175);
    for (const entry of index.cases) {
      const c = CaseSchema.parse(read(`public/data/cases/${entry.case_id}.json`));
      expect(c.tasks.reduce((a, t) => a + t.weight, 0)).toBe(100);
      expect(c.disclaimer.toLowerCase()).toContain('образовательн');
      // No expert has signed off any case yet (medical/review/expert_reviews.json is empty), so a case is either
      // unreviewed or disputed; a disputed case must explain, in Russian, what the expert has to check.
      expect(['not_expert_reviewed', 'disputed']).toContain(c.expert_review_status);
      if (c.expert_review_status === 'disputed')
        expect(c.review_note ?? '').toMatch(/^Требует проверки экспертом\. /);
      else expect(c.review_note).toBeUndefined();
      expect(c.title).toBe(entry.title);
      expect(c.display_number).toBe(entry.display_number);
      expect(c.clinical_context.note).toBe('Данные из метаданных записи; анамнез отсутствует.');
      expect(
        Object.keys(c.patient_context).every((k) => ['age', 'sex', 'note', 'patient_id'].includes(k)),
      ).toBe(true);
      for (const crit of c.criteria_ids) expect(criteriaIds.has(crit)).toBe(true);
      for (const cl of c.claim_ids) expect(claimIds.has(cl)).toBe(true);
      expect(c.claim_ids.length).toBeGreaterThan(0);
      for (const t of c.tasks) {
        expect(t.criteria_ids.length).toBeGreaterThan(0);
        expect(t.claim_ids.length).toBeGreaterThan(0);
        if (t.type === 'multi_select') {
          const optIds = new Set((t.options ?? []).map((o) => o.id));
          for (const id of t.correct_ids ?? []) expect(optIds.has(id)).toBe(true);
        }
        if (t.type === 'numeric') {
          expect(t.answer?.unit).toBe('ms');
          expect(t.answer?.tolerance).toBe(20);
          expect(Number.isFinite(t.answer?.value)).toBe(true);
          expect(t.reference).toBeTruthy();
        }
        if (t.type === 'grouped_select') {
          expect((t.groups ?? []).length).toBeGreaterThanOrEqual(2);
          for (const g of t.groups ?? []) {
            const optIds = new Set(g.options.map((o) => o.id));
            for (const id of g.correct_ids) expect(optIds.has(id)).toBe(true);
          }
        }
      }
    }
  });

  it('contains no synthetic clinical ECG records and only real dataset identifiers', () => {
    const records = readdirSync(join(ROOT, 'public/data/ecg/records')).map((f) =>
      RecordSchema.parse(read(`public/data/ecg/records/${f}`)),
    );
    for (const r of records) {
      expect([
        'ludb',
        'ptb-xl',
        'chapman',
        'mit-bih-arrhythmia',
        'vfdb',
        'qtdb',
        'ecg-fragment-dangerous-arrhythmia',
      ]).toContain(r.dataset_id);
      expect(r.transforms.some((t) => /generate|synthetic (signal|waveform|ecg)|fake/i.test(t))).toBe(false);
      expect(r.source_url).toMatch(/^https:\/\/physionet\.org\//);
    }
  });

  it('validates curriculum, reference measurements and e2e manifest', () => {
    const curriculum = CurriculumSchema.parse(read('public/data/lessons/curriculum.json'));
    expect(curriculum.levels.map((l) => l.level)).toEqual([1, 2, 3, 4, 5]);
    expect(curriculum.modules).toHaveLength(10);
    const cases = new Set(
      CaseIndexSchema.parse(read('public/data/cases/index.json')).cases.map((c) => c.case_id),
    );
    for (const m of curriculum.modules) {
      expect(m.theory.length).toBeGreaterThan(0);
      expect(m.examples.length).toBeGreaterThan(0);
      expect(m.quiz.length).toBeGreaterThan(0);
      for (const ex of m.examples) expect(cases.has(ex.case_id)).toBe(true);
      for (const cid of m.practice_case_ids) expect(cases.has(cid)).toBe(true);
      for (const qq of m.quiz) {
        const optIds = new Set(qq.options.map((o) => o.id));
        for (const c of qq.correct_ids) expect(optIds.has(c)).toBe(true);
      }
    }
    const ref = read('tests/reference/reference_measurements.json').records;
    const withMeasurements = Object.values(ref).filter((r: any) => r.available);
    expect(withMeasurements.length).toBe(52);
    for (const r of withMeasurements) {
      expect((r as any).tolerance.interval_ms).toBe(20);
      expect((r as any).recommended).toBeTruthy();
    }
    const manifest = read('tests/fixtures/ecg_e2e_manifest.json');
    expect(manifest.total_unique_ecgs).toBe(175);
    expect(manifest.sample_count).toBeGreaterThanOrEqual(Math.ceil(175 * 0.2));
    expect(manifest.coverage_percent).toBeGreaterThanOrEqual(20);
    expect(Object.values(manifest.constraints).every(Boolean)).toBe(true);
  });
});
