"""Pydantic contracts for medical data artifacts. JSON Schemas are generated from these models."""
from __future__ import annotations

import re
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TaxonomyItem(StrictModel):
    id: str
    taxonomy_number: int | None
    kind: Literal["mandatory", "additional"]
    section: str
    section_title: str
    subsection: str | None
    name_ru: str
    name_en: str
    classification_source: str


class TaxonomyDoc(StrictModel):
    schema_version: str
    title: str
    mandatory_count: int = 113
    additional_count: int
    classification_note: str
    items: list[TaxonomyItem]
    toc_verification: Any = None


class SourceEntry(StrictModel):
    id: str
    type: str
    title: str
    url: str
    retrieval_url: str
    license: str
    content_sha256: str
    local_cache_path: str
    access_date: str
    verification_status: str
    expert_review_status: str
    raw_sha256: str
    authors: Any = None
    container: Any = None
    year: Any = None
    date_published: Any = None
    date_modified: Any = None
    doi: Any = None
    pmid: Any = None
    retrieval_kind: Any = None
    slug: Any = None
    cache_format: Any = None
    fetched_at: Any = None
    license_url: Any = None
    pages: Any = None
    volume: Any = None


class SourcesDoc(StrictModel):
    schema_version: str
    access_date: str
    sources: list[SourceEntry]
    registry_note: str | None = None


class Claim(StrictModel):
    claim_id: str
    source_id: str
    document_title: str | None
    url: str
    document_version: Any
    publication_date: Any
    retrieved_date: str
    locator: str
    quote: str = Field(min_length=10, max_length=1200)
    local_source_checksum_sha256: str
    license: str
    verification_status: str
    expert_review_status: str
    applicability_limits: str | None
    doi: Any = None
    pmid: Any = None
    verification_note: str | None = None


class ClaimsDoc(StrictModel):
    schema_version: str
    claims: list[Claim]
    note: str | None = None


class Criterion(StrictModel):
    criterion_id: str
    taxonomy_ids: list[str]
    name_ru: str
    parameter: str
    operator: str
    threshold: float | int | str | None
    threshold_high: float | int | None
    unit: str
    leads: list[str]
    conditions: list[str]
    exceptions: list[str]
    claim_ids: list[str]
    source_ids: list[str]
    automatable: Literal["mathematical", "measurement_only", "not_automatable"]
    variants: list[dict[str, Any]] = []
    notes: str | None = None
    age_sex_specific: str | None = None


class CriteriaDoc(StrictModel):
    schema_version: str
    policy: str
    criteria: list[Criterion]


class TextBlock(StrictModel):
    text: str
    claim_ids: list[str]
    # Topics the block is about (differential diagnosis links, task T2.4).
    taxonomy_ids: list[str] | None = None


class KnowledgeCard(StrictModel):
    id: str
    taxonomy_id: str
    taxonomy_number: int | None
    kind: str
    section: str
    name_ru: str
    name_en: str
    synonyms: list[str]
    definition: TextBlock | None
    mechanism: TextBlock | None
    mandatory_features: list[TextBlock]
    additional_features: list[TextBlock]
    quantitative_criteria: list[str]
    key_leads: list[str]
    recognition_algorithm: list[TextBlock]
    differential_diagnosis: list[TextBlock]
    common_mistakes: list[TextBlock]
    criteria_limitations: list[TextBlock]
    clinical_significance: TextBlock | None
    related_cases: list[str]
    source_ids: list[str]
    claim_ids: list[str]
    verification_status: str
    expert_review_status: str
    section_title: str | None = None
    subsection: str | None = None
    evidence_limitations: list[str] = []
    status_note: str | None = None


class CardsDoc(StrictModel):
    schema_version: str
    card_count: int
    verified_card_count: int
    draft_card_count: int
    cards: list[KnowledgeCard]
    note: str | None = None


class PreparedSignal(BaseModel):
    """Only the checksum is contracted here; the other keys describe the published binary."""

    model_config = ConfigDict(extra="allow")
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")


class RecordDoc(StrictModel):
    schema_version: str
    ecg_id: str
    dataset_id: str
    dataset_version: str
    original_id: str
    source_url: str
    original_files: list[dict[str, Any]]
    original_files_fingerprint_sha256: str
    prepared_signal_sha256: str | None = None
    # The browser record's prepared_signal_sha256 is prepared_signal.sha256 (validation_lib._expected_browser_record).
    prepared_signal: PreparedSignal
    prepared_files_fingerprint_sha256: str
    sampling_frequency_hz: float
    duration_seconds: float
    n_samples: int
    n_leads: int
    leads: list[str]
    units: list[str]
    calibration: dict[str, list[Any]]
    source_format: str
    signal: dict[str, Any]
    labels: dict[str, Any]
    metadata: dict[str, Any]
    # Required here because the browser record (Zod RecordSchema) requires them.
    normalized_diagnoses: list[dict[str, Any]]
    license: str
    verification_status: str
    dataset_title: str
    dataset_url: str
    dataset_doi: str
    license_url: str
    expert_review_status: str
    publish_permission: str
    source_header_comments: list[Any] = []
    source_record_path: str | None = None
    segments: Any = None
    transforms: list[str]
    annotation_files: list[str]
    annotation_summary: dict[str, Any] | None = None
    mapping_status: Any = None
    unmapped_raw_labels: list[Any] = []
    # Topics a label only suggests (12SL, hedged wording, unresolved/excluded labels): never wrong options.
    label_suggested_taxonomy_ids: list[dict[str, str]] = []


class AnnotationDoc(StrictModel):
    schema_version: str
    ecg_id: str
    dataset_id: str
    available: bool
    annotation_source: str
    events: list[dict[str, Any]]
    beats: list[dict[str, Any]]
    rhythm_annotations: list[dict[str, Any]]
    limits: list[str]
    verification_status: str
    annotator: Any = None
    reference_time_axis: str | None = None
    sampling_frequency_hz: float | None = None
    n_samples: int | None = None
    lead_scope: str | None = None
    summary: dict[str, Any] | None = None
    quality_notes: dict[str, Any] | None = None
    source_files: list[Any] = []
    rhythm_labels_present: list[str] = []
    beat_symbols_present: list[str] = []
    beat_symbol_counts: dict[str, int] = {}


class MeasurementDoc(StrictModel):
    schema_version: str
    ecg_id: str
    dataset_id: str
    available: bool
    source_annotation_file: str | None
    method: str | None
    tolerance: dict[str, Any]
    beats: list[dict[str, Any]]
    limitations: list[str]
    verification_status: str
    formulas: dict[str, Any] = {}
    preferred_lead: str | None = None
    recommended: dict[str, Any] | None = None
    heart_rate: dict[str, Any] | None = None
    reason: str | None = None


# --- Clinical case contract -------------------------

CYRILLIC_RE = re.compile(r"[А-Яа-яЁё]")
AGE_DISPLAY_PATTERN = r"^(\d{1,3} (год|года|лет)|старше 89 лет|не указан)$"
CASE_TITLE_PATTERN = r"^ЭКГ № \d{3}$"
REVIEW_NOTE_MIN_CHARS = 40
PROTOCOL_STEP_ORDER_12_LEAD = ["rhythm", "rate", "axis", "intervals", "st_t", "conclusion"]
PROTOCOL_STEP_ORDER_SHORT = ["rhythm", "rate", "intervals", "conclusion"]


class OptionRationale(StrictModel):
    """Why an option is right or wrong for this ECG (scripts/medical/case_explanations.py)."""

    text: str = Field(min_length=40)
    claim_ids: list[str] = Field(min_length=1)


class CaseOption(StrictModel):
    id: str = Field(min_length=1)
    label: str = Field(min_length=1)
    taxonomy_id: str | None = None
    rationale: OptionRationale


class CaseGroup(StrictModel):
    id: str = Field(min_length=1)
    label: str = Field(min_length=1)
    prompt: str = Field(min_length=1)
    options: list[CaseOption] = Field(min_length=1)
    correct_ids: list[str] = Field(min_length=1)
    scoring: dict[str, Any] | None = None


class NumericAnswer(StrictModel):
    value: float
    unit: str
    tolerance: float = Field(gt=0)
    tolerance_type: str


class CaseTask(StrictModel):
    task_id: str = Field(min_length=1)
    type: Literal["multi_select", "grouped_select", "numeric"]
    prompt: str = Field(min_length=1)
    weight: int = Field(gt=0)
    options: list[CaseOption] | None = None
    correct_ids: list[str] | None = None
    groups: list[CaseGroup] | None = None
    answer: NumericAnswer | None = None
    scoring: dict[str, Any]
    criteria_ids: list[str]
    claim_ids: list[str]
    explanation: str = Field(min_length=1)
    reference: dict[str, Any] | None = None

    @model_validator(mode="after")
    def _shape_matches_type(self) -> "CaseTask":
        if self.type == "multi_select" and (not self.options or not self.correct_ids):
            raise ValueError("multi_select task needs options and correct_ids")
        if self.type == "grouped_select" and not self.groups:
            raise ValueError("grouped_select task needs groups")
        if self.type == "numeric" and self.answer is None:
            raise ValueError("numeric task needs answer")
        return self


class ContextItem(StrictModel):
    """A real metadata value shown to the student: Russian text plus the source original."""

    text: str = Field(min_length=1)
    original: str = Field(min_length=1)
    translation_status: Literal["dictionary", "unreviewed", "expert_reviewed"]


class ClinicalContext(StrictModel):
    """Human-readable real record metadata (decision D-08). Nothing is invented."""

    age_display: str = Field(pattern=AGE_DISPLAY_PATTERN)
    sex_display: Literal["мужской", "женский", "не указан"]
    height_cm: float | None = Field(default=None, gt=0)
    weight_kg: float | None = Field(default=None, gt=0)
    recording_notes: list[ContextItem] = []
    medications: list[ContextItem] = []
    source_comments: list[ContextItem] = []
    note: str = Field(min_length=1)


class ProtocolReference(StrictModel):
    source: Literal["manual_annotation", "physician_label"]
    correct_ids: list[str] | None = None
    value: float | None = None
    unit: Literal["ms", "bpm", "deg"] | None = None
    tolerance: float | None = Field(default=None, gt=0)
    annotation_file: str | None = None
    method: str | None = None
    evidence: str | None = None


class MachineValue(StrictModel):
    """Automatic device statement (Marquette 12SL): shown after submission, never a reference."""

    source: Literal["12sl"]
    value: Any = None
    text_ru: str | None = None


class ProtocolField(StrictModel):
    field_id: str = Field(min_length=1)
    input: Literal["select", "number", "task", "text"]
    graded: bool
    options_ref: str | None = None
    task_ref: str | None = None
    reference: ProtocolReference | None = None
    machine_value: MachineValue | None = None

    @model_validator(mode="after")
    def _graded_needs_reference(self) -> "ProtocolField":
        if self.input == "text" and self.graded:
            raise ValueError("free text is never graded automatically (D-18)")
        if self.input == "task" and not self.task_ref:
            raise ValueError("task field needs task_ref")
        if self.graded:
            if self.reference is None:
                raise ValueError("graded field needs a reference from manual annotation or a physician label (D-06)")
            if self.reference.source == "manual_annotation" and not self.reference.annotation_file:
                raise ValueError("manual_annotation reference needs annotation_file")
            if self.input == "number" and (self.reference.unit is None or self.reference.tolerance is None or self.reference.value is None):
                raise ValueError("graded number field needs reference value, unit and tolerance")
        return self


class ProtocolStep(StrictModel):
    step_id: Literal["rhythm", "rate", "axis", "intervals", "st_t", "conclusion"]
    fields: list[ProtocolField] = Field(min_length=1)


class Protocol(StrictModel):
    steps: list[ProtocolStep] = Field(min_length=1)


class MachineStatement(StrictModel):
    code: str = Field(min_length=1)
    text_ru: str = Field(min_length=1)
    original: str = Field(min_length=1)


class MachineStatements(StrictModel):
    source: Literal["12sl"]
    statements: list[MachineStatement]


class ProtocolOption(StrictModel):
    id: str = Field(min_length=1)
    label: str = Field(min_length=1)


class ProtocolOptionList(StrictModel):
    label: str = Field(min_length=1)
    options: list[ProtocolOption] = Field(min_length=2)


class ProtocolOptionsDoc(StrictModel):
    """Answer lists of the select fields of the protocol (public/data/medical/protocol_options.json)."""

    schema_version: str
    lists: dict[str, ProtocolOptionList]


class PatientContext(StrictModel):
    """Dataset metadata only (decision D-08); never an invented anamnesis."""

    age: str | None = None
    sex: str | None = None
    note: str
    patient_id: str | None = None


class EcgSummary(StrictModel):
    n_leads: int
    leads: list[str]
    sampling_frequency_hz: float
    duration_seconds: float
    n_samples: int
    source_format: str


class CaseDoc(StrictModel):
    schema_version: str
    case_id: str
    ecg_id: str
    title: str = Field(pattern=CASE_TITLE_PATTERN)
    display_number: int = Field(ge=1, le=999)
    dataset_id: str
    dataset_version: str
    difficulty: int = Field(ge=1, le=3)
    sections: list[str]
    normalized_diagnoses: list[dict[str, Any]]
    raw_labels: dict[str, Any]
    tasks: list[CaseTask] = Field(min_length=1)
    criteria_ids: list[str]
    claim_ids: list[str]
    source_ids: list[str]
    max_score: int
    passing_score: int
    verification_status: str
    expert_review_status: Literal["not_expert_reviewed", "disputed", "expert_reviewed"]
    disclaimer: str
    limitations: list[str]
    clinical_context: ClinicalContext
    # Required: the browser CaseSchema (src/medical/schemas.ts) rejects a case without them.
    patient_context: PatientContext
    provenance: dict[str, Any]
    ecg_summary: EcgSummary
    focus: dict[str, Any] | None = None
    scoring_policy: str
    section_titles: list[str] = []
    source_labels_note: str
    unmapped_raw_labels: list[Any] = []
    review_note: str | None = None
    protocol: Protocol
    # Only PTB-XL records have an automatic 12SL statement.
    machine_statements: MachineStatements | None = None

    @model_validator(mode="after")
    def _review_and_protocol_rules(self) -> "CaseDoc":
        if self.title != f"ЭКГ № {self.display_number:03d}":
            raise ValueError("title must be «ЭКГ № NNN» with NNN = display_number")
        if self.expert_review_status == "disputed":
            note = self.review_note or ""
            if len(note) < REVIEW_NOTE_MIN_CHARS or not CYRILLIC_RE.search(note):
                raise ValueError("disputed case needs a Russian review_note of at least 40 characters")
        n_leads = self.ecg_summary.n_leads
        expected = PROTOCOL_STEP_ORDER_12_LEAD if n_leads >= 12 else PROTOCOL_STEP_ORDER_SHORT
        order = [s.step_id for s in self.protocol.steps]
        if order != expected:
            raise ValueError(f"protocol steps {order} != {expected}")
        return self


class CurriculumModule(StrictModel):
    module_id: str
    level: int
    order: int
    title: str
    summary: str
    estimated_minutes: int
    theory: list[dict[str, Any]]
    examples: list[dict[str, Any]]
    practice_case_ids: list[str]
    quiz: list[dict[str, Any]]
    error_review: dict[str, Any]
    criteria_ids: list[str]
    claim_ids: list[str]


class CurriculumDoc(StrictModel):
    schema_version: str
    title: str
    levels: list[dict[str, Any]]
    module_count: int
    modules: list[CurriculumModule]


class TestManifestDoc(StrictModel):
    schema_version: str
    manifest_version: str
    algorithm_version: str
    seed: str
    total_unique_ecgs: int
    sample_count: int
    required_min_count: int
    coverage_percent: float
    constraints: dict[str, bool]
    selected: list[dict[str, Any]]
    constraints_required: list[str] = []
    diagnosis_strata: dict[str, Any] = {}
    missing_diagnoses: list[str] = []
    rare_topics: list[Any] = []
    sampling_policy: str | None = None
    wide_checks: dict[str, Any] = {}


EXPERT_REVIEW_KEYS = ("case_id", "topic_id", "object_id")
ISO_DATE_PATTERN = r"^\d{4}-\d{2}-\d{2}$"


class ExpertReview(StrictModel):
    """One physician decision (decision D-02, INV-04). Filled only by a physician, never by automation.

    Exactly one object key: case_id (case), topic_id (knowledge card topic) or object_id (claim).
    Only verdict "approved" permits expert_reviewed on that object.
    """

    case_id: str | None = Field(default=None, min_length=1)
    topic_id: str | None = Field(default=None, min_length=1)
    object_id: str | None = Field(default=None, min_length=1)
    reviewer: str = Field(min_length=1)
    date: str = Field(pattern=ISO_DATE_PATTERN)
    verdict: Literal["approved", "changes_requested", "rejected"]
    notes: str = Field(min_length=1)

    @model_validator(mode="after")
    def _one_object_and_real_date(self) -> "ExpertReview":
        import datetime

        keys = [k for k in EXPERT_REVIEW_KEYS if getattr(self, k) is not None]
        if len(keys) != 1:
            raise ValueError(f"exactly one of {list(EXPERT_REVIEW_KEYS)} is required, got {keys}")
        datetime.date.fromisoformat(self.date)
        if not self.reviewer.strip() or not self.notes.strip():
            raise ValueError("reviewer and notes must not be blank")
        return self


class ExpertReviewsDoc(StrictModel):
    policy: str = Field(min_length=1)
    reviews: list[ExpertReview]
    schema_version: str
