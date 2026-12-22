import { z } from 'zod';

const Loose = () => z.record(z.string(), z.unknown());

export const ClaimSchema = z
  .object({
    claim_id: z.string().min(1),
    source_id: z.string().min(1),
    document_title: z.string().nullable().optional(),
    url: z.string().url(),
    doi: z.string().nullable().optional(),
    pmid: z.string().nullable().optional(),
    document_version: z.union([z.string(), z.number(), z.null()]).optional(),
    publication_date: z.union([z.string(), z.number(), z.null()]).optional(),
    retrieved_date: z.string(),
    locator: z.string().min(1),
    quote: z.string().min(10).max(1200),
    local_source_checksum_sha256: z.string().min(16),
    license: z.string(),
    verification_status: z.string(),
    expert_review_status: z.string(),
    applicability_limits: z.string().nullable().optional(),
    verification_note: z.string().optional(),
  })
  .strict();
export type Claim = z.infer<typeof ClaimSchema>;
export const ClaimsDocSchema = z.object({ schema_version: z.string(), claims: z.array(ClaimSchema), note: z.string().optional() }).strict();

export const SourceSchema = z
  .object({
    id: z.string(),
    type: z.string(),
    title: z.string(),
    authors: z.union([z.string(), z.array(z.string())]).nullable().optional(),
    url: z.string().url(),
    doi: z.string().nullable().optional(),
    pmid: z.string().nullable().optional(),
    license: z.string(),
    license_url: z.string().optional(),
    access_date: z.string(),
    content_sha256: z.string(),
    verification_status: z.string(),
    expert_review_status: z.string(),
    date_published: z.string().nullable().optional(),
    date_modified: z.string().nullable().optional(),
    year: z.number().nullable().optional(),
    retrieval_url: z.string().optional(),
    local_cache_path: z.string().optional(),
    raw_sha256: z.string().optional(),
    retrieval_kind: z.string().optional(),
    slug: z.string().optional(),
    cache_format: z.string().optional(),
    fetched_at: z.string().optional(),
    volume: z.union([z.string(), z.number(), z.null()]).optional(),
    container: z.string().optional(),
    pages: z.union([z.string(), z.number(), z.null()]).optional(),
  })
  .strict();
export type Source = z.infer<typeof SourceSchema>;
export const SourcesDocSchema = z.object({ schema_version: z.string(), access_date: z.string().optional(), registry_note: z.string().optional(), sources: z.array(SourceSchema) }).strict();

export const TaxonomyItemSchema = z
  .object({
    id: z.string(),
    taxonomy_number: z.number().int().nullable(),
    kind: z.enum(['mandatory', 'additional']),
    section: z.string(),
    section_title: z.string(),
    subsection: z.string().nullable(),
    name_ru: z.string(),
    name_en: z.string(),
    classification_source: z.string(),
  })
  .strict();
export type TaxonomyItem = z.infer<typeof TaxonomyItemSchema>;
export const TaxonomyDocSchema = z
  .object({
    schema_version: z.string(),
    title: z.string(),
    mandatory_count: z.number(),
    additional_count: z.number(),
    classification_note: z.string(),
    items: z.array(TaxonomyItemSchema),
    toc_verification: z.unknown().optional(),
  })
  .strict();

export const TextBlockSchema = z
  .object({
    text: z.string(),
    claim_ids: z.array(z.string()),
    /** Topics the block is about (differential diagnosis links). */
    taxonomy_ids: z.array(z.string()).optional(),
  })
  .strict();
export type TextBlock = z.infer<typeof TextBlockSchema>;
export const CardSchema = z
  .object({
    id: z.string(),
    taxonomy_id: z.string(),
    taxonomy_number: z.number().nullable(),
    kind: z.string(),
    section: z.string(),
    section_title: z.string(),
    subsection: z.string().nullable(),
    name_ru: z.string(),
    name_en: z.string(),
    synonyms: z.array(z.string()),
    definition: TextBlockSchema.nullable(),
    mechanism: TextBlockSchema.nullable(),
    mandatory_features: z.array(TextBlockSchema),
    additional_features: z.array(TextBlockSchema),
    quantitative_criteria: z.array(z.string()),
    key_leads: z.array(z.string()),
    recognition_algorithm: z.array(TextBlockSchema),
    differential_diagnosis: z.array(TextBlockSchema),
    common_mistakes: z.array(TextBlockSchema),
    criteria_limitations: z.array(TextBlockSchema),
    clinical_significance: TextBlockSchema.nullable(),
    related_cases: z.array(z.string()),
    source_ids: z.array(z.string()),
    claim_ids: z.array(z.string()),
    evidence_limitations: z.array(z.string()).optional().default([]),
    verification_status: z.string(),
    expert_review_status: z.string(),
    status_note: z.string().optional(),
  })
  .strict();
export type KnowledgeCard = z.infer<typeof CardSchema>;
export const CardsDocSchema = z
  .object({
    schema_version: z.string(),
    card_count: z.number(),
    verified_card_count: z.number(),
    draft_card_count: z.number(),
    cards: z.array(CardSchema),
    note: z.string().optional(),
  })
  .strict();

export const CriterionSchema = z
  .object({
    criterion_id: z.string(),
    taxonomy_ids: z.array(z.string()),
    name_ru: z.string(),
    parameter: z.string(),
    operator: z.string(),
    threshold: z.union([z.number(), z.string(), z.null()]),
    threshold_high: z.number().nullable().optional(),
    unit: z.string(),
    leads: z.array(z.string()),
    conditions: z.array(z.string()),
    exceptions: z.array(z.string()),
    age_sex_specific: z.string().nullable().optional(),
    claim_ids: z.array(z.string()),
    source_ids: z.array(z.string()),
    automatable: z.enum(['mathematical', 'measurement_only', 'not_automatable']),
    variants: z.array(Loose()).optional(),
    notes: z.string().optional(),
  })
  .strict();
export type Criterion = z.infer<typeof CriterionSchema>;
export const CriteriaDocSchema = z.object({ schema_version: z.string(), policy: z.string().optional(), criteria: z.array(CriterionSchema) }).strict();

export const NormalizedDiagnosisSchema = z
  .object({
    taxonomy_id: z.string(),
    name_ru: z.string(),
    name_en: z.string(),
    source_label: z.string(),
    source_field: z.string(),
    mapping_rule_id: z.string(),
    mapping_status: z.string(),
    mapping_confidence: z.string(),
    expert_review_status: z.string(),
    limitation_note: z.string().optional(),
    source_label_field: z.string().optional(),
    scp_likelihood: z.number().optional(),
    infarction_stadium1: z.string().nullable().optional(),
    median_rate_bpm: z.number().nullable().optional(),
    rhythm_start_ms: z.number().optional(),
    rhythm_end_ms: z.number().optional(),
    algorithm_statement: z.string().optional(),
    scp_acceptance: z.string().optional(),
  })
  .strict();
export type NormalizedDiagnosis = z.infer<typeof NormalizedDiagnosisSchema>;

export const CalibrationSchema = z
  .object({
    gain_per_mv: z.array(z.number()),
    baseline: z.array(z.number()),
    adc_zero: z.array(z.number()),
    adc_resolution: z.array(z.number()),
  })
  .strict();

export const RecordSchema = z
  .object({
    schema_version: z.string(),
    ecg_id: z.string(),
    dataset_id: z.string(),
    dataset_title: z.string(),
    dataset_version: z.string(),
    dataset_url: z.string().url(),
    dataset_doi: z.string(),
    original_id: z.string(),
    source_url: z.string().url(),
    original_files_fingerprint_sha256: z.string(),
    prepared_signal_sha256: z.string(),
    prepared_signal: z.unknown().optional(),
    prepared_files_fingerprint_sha256: z.string(),
    original_files: z.array(z.record(z.string(), z.unknown())).optional().default([]),
    source_header_comments: z.array(z.unknown()).optional().default([]),
    source_record_path: z.string().optional(),
    annotation_summary: z.record(z.string(), z.unknown()).optional(),
    mapping_status: z.unknown().optional(),
    sampling_frequency_hz: z.number().positive(),
    duration_seconds: z.number().positive(),
    n_samples: z.number().int().positive(),
    n_leads: z.number().int().positive(),
    leads: z.array(z.string()).min(1),
    units: z.array(z.string()),
    calibration: CalibrationSchema,
    source_format: z.string(),
    signal: z.object({
      file: z.string(),
      format: z.string(),
      layout: z.string(),
      raw_adc: z.boolean(),
      scale_formula: z.string(),
      n_samples: z.number(),
      n_leads: z.number(),
    }).strict(),
    labels: z.record(z.string(), z.unknown()),
    normalized_diagnoses: z.array(NormalizedDiagnosisSchema),
    unmapped_raw_labels: z.array(Loose()).optional().default([]),
    metadata: z.record(z.string(), z.unknown()),
    segments: z.unknown().optional(),
    transforms: z.array(z.string()),
    annotation_files: z.array(z.string()),
    license: z.string(),
    license_url: z.string(),
    verification_status: z.string(),
    expert_review_status: z.string(),
    publish_permission: z.string(),
  })
  .strict();
export type EcgRecord = z.infer<typeof RecordSchema>;

export const AnnotationEventSchema = z
  .object({
    sample: z.number().int(),
    time_ms: z.number(),
    lead: z.string().nullable().optional(),
    beat_index: z.number().int().optional(),
    wave: z.string().optional(),
    kind: z.string().optional(),
    marker: z.string().optional(),
    symbol: z.string().optional(),
    rhythm_label: z.string().optional(),
    description: z.string().optional(),
    subtype: z.number().optional(),
    chan: z.number().optional(),
    num: z.number().optional(),
    aux_note: z.string().optional(),
    aux_note_raw: z.string().optional(),
  })
  .strict();
export type AnnotationEvent = z.infer<typeof AnnotationEventSchema>;
export const AnnotationWaveSchema = z
  .object({
    wave: z.string().optional(),
    onset_sample: z.number().int().nullable().optional(),
    peak_sample: z.number().int().nullable(),
    offset_sample: z.number().int().nullable().optional(),
    onset_ms: z.number().nullable().optional(),
    peak_ms: z.number().nullable(),
    offset_ms: z.number().nullable().optional(),
  })
  .strict();
export const AnnotationBeatSchema = z
  .object({
    lead: z.string().nullable().optional(),
    beat_index: z.number().int(),
    qrs: AnnotationWaveSchema.nullable().optional(),
    p: AnnotationWaveSchema.nullable().optional(),
    t: AnnotationWaveSchema.nullable().optional(),
    r_peak_sample: z.number().int().optional(),
    r_peak_time_ms: z.number().optional(),
    sample: z.number().int().optional(),
    time_ms: z.number().optional(),
    symbol: z.string().optional(),
    description: z.string().optional(),
    beat_scope: z.string().optional(),
    rr_reference: Loose().nullable().optional(),
  })
  .strict();
export type AnnotationBeat = z.infer<typeof AnnotationBeatSchema>;
export const AnnotationSchema = z
  .object({
    schema_version: z.string(),
    ecg_id: z.string(),
    dataset_id: z.string(),
    available: z.boolean(),
    annotation_source: z.string(),
    annotator: z.string().nullable().optional(),
    reference_time_axis: z.string().optional(),
    sampling_frequency_hz: z.number().nullable().optional(),
    n_samples: z.number().int().nullable().optional(),
    lead_scope: z.string().nullable().optional(),
    events: z.array(AnnotationEventSchema),
    beats: z.array(AnnotationBeatSchema),
    rhythm_annotations: z.array(
      z
        .object({
          start_sample: z.number(),
          end_sample: z.number(),
          start_ms: z.number(),
          end_ms: z.number(),
          rhythm_label: z.string(),
          aux_note_raw: z.string().optional(),
          beat_count: z.number().optional(),
          median_rate_bpm: z.number().nullable().optional(),
          rate_method: z.string().nullable().optional(),
        })
        .strict(),
    ),
    summary: Loose().optional(),
    quality_notes: z.record(z.string(), z.unknown()).optional(),
    source_files: z.array(z.unknown()).optional().default([]),
    rhythm_labels_present: z.array(z.string()).optional().default([]),
    beat_symbols_present: z.array(z.string()).optional().default([]),
    beat_symbol_counts: z.record(z.string(), z.number()).optional().default({}),
    limits: z.array(z.string()),
    verification_status: z.string(),
  })
  .strict();
export type AnnotationDoc = z.infer<typeof AnnotationSchema>;

export const OptionRationaleSchema = z
  .object({ text: z.string().min(40), claim_ids: z.array(z.string()).min(1) })
  .strict();
export const CaseOptionSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1),
    taxonomy_id: z.string().nullable().optional(),
    rationale: OptionRationaleSchema,
  })
  .strict();
export const TaskSchema = z
  .object({
    task_id: z.string(),
    type: z.enum(['multi_select', 'grouped_select', 'numeric']),
    prompt: z.string(),
    weight: z.number(),
    options: z.array(CaseOptionSchema).optional(),
    correct_ids: z.array(z.string()).optional(),
    groups: z
      .array(
        z
          .object({
            id: z.string(),
            label: z.string(),
            prompt: z.string(),
            options: z.array(CaseOptionSchema).min(1),
            correct_ids: z.array(z.string()).min(1),
            scoring: Loose().nullable().optional(),
          })
          .strict(),
      )
      .optional(),
    answer: z
      .object({ value: z.number(), unit: z.string(), tolerance: z.number().positive(), tolerance_type: z.string() })
      .strict()
      .optional(),
    scoring: Loose(),
    criteria_ids: z.array(z.string()),
    claim_ids: z.array(z.string()),
    explanation: z.string(),
    reference: Loose().optional(),
  })
  .strict()
  .superRefine((task, ctx) => {
    if (task.type === 'multi_select' && (!task.options?.length || !task.correct_ids?.length))
      ctx.addIssue({ code: 'custom', message: 'multi_select task needs options and correct_ids' });
    if (task.type === 'grouped_select' && !task.groups?.length)
      ctx.addIssue({ code: 'custom', message: 'grouped_select task needs groups' });
    if (task.type === 'numeric' && !task.answer) ctx.addIssue({ code: 'custom', message: 'numeric task needs answer' });
  });
export type CaseTask = z.infer<typeof TaskSchema>;

/** A real metadata value shown to the student: Russian text plus the source original (D-08). */
export const ContextItemSchema = z
  .object({
    text: z.string().min(1),
    original: z.string().min(1),
    translation_status: z.enum(['dictionary', 'unreviewed', 'expert_reviewed']),
  })
  .strict();
export const ClinicalContextSchema = z
  .object({
    age_display: z.string().regex(/^(\d{1,3} (год|года|лет)|старше 89 лет|не указан)$/),
    sex_display: z.enum(['мужской', 'женский', 'не указан']),
    height_cm: z.number().positive().nullable().optional(),
    weight_kg: z.number().positive().nullable().optional(),
    recording_notes: z.array(ContextItemSchema).optional().default([]),
    medications: z.array(ContextItemSchema).optional().default([]),
    source_comments: z.array(ContextItemSchema).optional().default([]),
    note: z.string().min(1),
  })
  .strict();
export type ClinicalContext = z.infer<typeof ClinicalContextSchema>;

export const ProtocolReferenceSchema = z
  .object({
    source: z.enum(['manual_annotation', 'physician_label']),
    correct_ids: z.array(z.string()).nullable().optional(),
    value: z.number().nullable().optional(),
    unit: z.enum(['ms', 'bpm', 'deg']).nullable().optional(),
    tolerance: z.number().positive().nullable().optional(),
    annotation_file: z.string().nullable().optional(),
    method: z.string().nullable().optional(),
    evidence: z.string().nullable().optional(),
  })
  .strict();
/** Automatic device statement (Marquette 12SL): shown after submission, never a reference. */
export const MachineValueSchema = z
  .object({ source: z.literal('12sl'), value: z.unknown().optional(), text_ru: z.string().nullable().optional() })
  .strict();
export const ProtocolFieldSchema = z
  .object({
    field_id: z.string().min(1),
    input: z.enum(['select', 'number', 'task', 'text']),
    graded: z.boolean(),
    options_ref: z.string().nullable().optional(),
    task_ref: z.string().nullable().optional(),
    reference: ProtocolReferenceSchema.nullable().optional(),
    machine_value: MachineValueSchema.nullable().optional(),
  })
  .strict()
  .superRefine((field, ctx) => {
    if (field.input === 'text' && field.graded)
      ctx.addIssue({ code: 'custom', message: 'free text is never graded automatically (D-18)' });
    if (field.input === 'task' && !field.task_ref) ctx.addIssue({ code: 'custom', message: 'task field needs task_ref' });
    if (!field.graded) return;
    const ref = field.reference;
    if (!ref) {
      ctx.addIssue({ code: 'custom', message: 'graded field needs a reference (D-06)' });
      return;
    }
    if (ref.source === 'manual_annotation' && !ref.annotation_file)
      ctx.addIssue({ code: 'custom', message: 'manual_annotation reference needs annotation_file' });
    if (field.input === 'number' && (ref.unit == null || ref.tolerance == null || ref.value == null))
      ctx.addIssue({ code: 'custom', message: 'graded number field needs reference value, unit and tolerance' });
  });
export const PROTOCOL_STEP_ORDER_12_LEAD = ['rhythm', 'rate', 'axis', 'intervals', 'st_t', 'conclusion'] as const;
export const PROTOCOL_STEP_ORDER_SHORT = ['rhythm', 'rate', 'intervals', 'conclusion'] as const;
export const ProtocolStepSchema = z
  .object({
    step_id: z.enum(PROTOCOL_STEP_ORDER_12_LEAD),
    fields: z.array(ProtocolFieldSchema).min(1),
  })
  .strict();
export const ProtocolSchema = z.object({ steps: z.array(ProtocolStepSchema).min(1) }).strict();
export type Protocol = z.infer<typeof ProtocolSchema>;
/** Answer lists of the select fields (`options_ref`), published from medical/cases/protocol_options.json. */
export const ProtocolOptionsSchema = z
  .object({
    schema_version: z.string(),
    lists: z.record(
      z.string(),
      z
        .object({
          label: z.string().min(1),
          options: z.array(z.object({ id: z.string().min(1), label: z.string().min(1) }).strict()).min(2),
        })
        .strict(),
    ),
  })
  .strict();
export type ProtocolOptions = z.infer<typeof ProtocolOptionsSchema>;
export const MachineStatementsSchema = z
  .object({
    source: z.literal('12sl'),
    statements: z.array(
      z.object({ code: z.string().min(1), text_ru: z.string().min(1), original: z.string().min(1) }).strict(),
    ),
  })
  .strict();

export const CaseSchema = z
  .object({
    schema_version: z.string(),
    case_id: z.string(),
    ecg_id: z.string(),
    title: z.string().regex(/^ЭКГ № \d{3}$/),
    display_number: z.number().int().min(1).max(999),
    dataset_id: z.string(),
    dataset_version: z.string(),
    difficulty: z.number().int().min(1).max(3),
    sections: z.array(z.string()),
    section_titles: z.array(z.string()).optional().default([]),
    normalized_diagnoses: z.array(NormalizedDiagnosisSchema),
    raw_labels: z.record(z.string(), z.unknown()),
    unmapped_raw_labels: z.array(Loose()).optional().default([]),
    source_labels_note: z.string(),
    patient_context: z.object({ age: z.string().nullable().optional(), sex: z.string().nullable().optional(), note: z.string(), patient_id: z.string().nullable().optional() }).strict(),
    provenance: z.record(z.string(), z.unknown()),
    ecg_summary: z
      .object({
        n_leads: z.number(),
        leads: z.array(z.string()),
        sampling_frequency_hz: z.number(),
        duration_seconds: z.number(),
        n_samples: z.number(),
        source_format: z.string(),
      })
      .strict(),
    focus: z.object({ time_ms: z.number(), lead: z.string(), reason: z.string() }).nullable().optional(),
    tasks: z.array(TaskSchema).min(1),
    criteria_ids: z.array(z.string()),
    claim_ids: z.array(z.string()),
    source_ids: z.array(z.string()),
    max_score: z.number(),
    passing_score: z.number(),
    scoring_policy: z.string(),
    verification_status: z.string(),
    expert_review_status: z.enum(['not_expert_reviewed', 'disputed', 'expert_reviewed']),
    review_note: z.string().nullable().optional(),
    disclaimer: z.string(),
    limitations: z.array(z.string()),
    clinical_context: ClinicalContextSchema,
    protocol: ProtocolSchema,
    // Only PTB-XL records have an automatic 12SL statement.
    machine_statements: MachineStatementsSchema.nullable().optional(),
  })
  .strict()
  .superRefine((c, ctx) => {
    if (c.title !== `ЭКГ № ${String(c.display_number).padStart(3, '0')}`)
      ctx.addIssue({ code: 'custom', message: 'title must be «ЭКГ № NNN» with NNN = display_number' });
    if (c.expert_review_status === 'disputed') {
      const note = c.review_note ?? '';
      if (note.length < 40 || !/[А-Яа-яЁё]/.test(note))
        ctx.addIssue({ code: 'custom', message: 'disputed case needs a Russian review_note of at least 40 characters' });
    }
    const expected: readonly string[] =
      c.ecg_summary.n_leads >= 12 ? PROTOCOL_STEP_ORDER_12_LEAD : PROTOCOL_STEP_ORDER_SHORT;
    const order = c.protocol.steps.map((s) => s.step_id);
    if (order.join() !== expected.join())
      ctx.addIssue({ code: 'custom', message: `protocol steps ${order.join()} != ${expected.join()}` });
  });
export type ClinicalCase = z.infer<typeof CaseSchema>;

export const CaseIndexEntrySchema = z
  .object({
    case_id: z.string(),
    ecg_id: z.string(),
    title: z.string().regex(/^ЭКГ № \d{3}$/),
    display_number: z.number().int().min(1).max(999),
    dataset_id: z.string(),
    dataset_version: z.string(),
    difficulty: z.number(),
    sections: z.array(z.string()),
    section_titles: z.array(z.string()),
    has_measurements: z.boolean(),
    has_annotations: z.boolean(),
    task_types: z.array(z.string()),
    n_tasks: z.number(),
    expert_review_status: z.enum(['not_expert_reviewed', 'disputed', 'expert_reviewed']),
    n_leads: z.number(),
    duration_seconds: z.number(),
    sampling_frequency_hz: z.number(),
    focus: z.object({ time_ms: z.number(), lead: z.string(), reason: z.string() }).nullable().optional(),
    normalized_taxonomy_ids: z.array(z.string()),
    case_path: z.string(),
  })
  .strict();
export type CaseIndexEntry = z.infer<typeof CaseIndexEntrySchema>;
export const CaseIndexSchema = z.object({ schema_version: z.string(), case_count: z.number(), cases: z.array(CaseIndexEntrySchema) }).strict();

export const TheoryParagraphSchema = z.object({ text: z.string(), claim_ids: z.array(z.string()) }).strict();
export const TheorySectionSchema = z.object({ heading: z.string(), paragraphs: z.array(TheoryParagraphSchema), claim_ids: z.array(z.string()) }).strict();
export const QuizQuestionSchema = z
  .object({
    question_id: z.string(),
    type: z.enum(['single_choice', 'multi_choice']),
    prompt: z.string(),
    options: z.array(z.object({ id: z.string(), text: z.string() })),
    correct_ids: z.array(z.string()),
    explanation: z.string(),
    claim_ids: z.array(z.string()),
    criteria_ids: z.array(z.string()),
  })
  .strict();
export type QuizQuestion = z.infer<typeof QuizQuestionSchema>;
export const LessonModuleSchema = z
  .object({
    module_id: z.string(),
    level: z.number(),
    order: z.number(),
    title: z.string(),
    summary: z.string(),
    estimated_minutes: z.number(),
    theory: z.array(TheorySectionSchema),
    examples: z.array(z.object({ case_id: z.string(), caption: z.string(), claim_ids: z.array(z.string()) }).strict()),
    practice_case_ids: z.array(z.string()),
    quiz: z.array(QuizQuestionSchema),
    error_review: z.object({ text: z.string(), claim_ids: z.array(z.string()) }),
    criteria_ids: z.array(z.string()),
    claim_ids: z.array(z.string()),
  })
  .strict();
export type LessonModule = z.infer<typeof LessonModuleSchema>;
export const CurriculumSchema = z
  .object({
    schema_version: z.string(),
    title: z.string(),
    levels: z.array(z.object({ level: z.number(), title: z.string(), description: z.string() }).strict()),
    module_count: z.number(),
    modules: z.array(LessonModuleSchema),
  })
  .strict();
export type Curriculum = z.infer<typeof CurriculumSchema>;

export const EcgIndexEntrySchema = z
  .object({
    ecg_id: z.string(),
    dataset_id: z.string(),
    dataset_version: z.string(),
    original_id: z.string(),
    title: z.string(),
    n_leads: z.number(),
    leads: z.array(z.string()),
    sampling_frequency_hz: z.number(),
    duration_seconds: z.number(),
    n_samples: z.number(),
    has_annotations: z.boolean(),
    source_format: z.string(),
    license: z.string(),
    prepared_signal_sha256: z.string(),
    record_path: z.string(),
    signal_path: z.string(),
  })
  .strict();
export type EcgIndexEntry = z.infer<typeof EcgIndexEntrySchema>;
export const EcgIndexSchema = z
  .object({
    schema_version: z.string(),
    signal_format: Loose(),
    records: z.array(EcgIndexEntrySchema),
  })
  .strict();
