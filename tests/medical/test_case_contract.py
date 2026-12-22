"""Case contract (task T1.1): negative tests per rule for the Pydantic model, and Pydantic ↔ JSON Schema ↔ Zod sync.

The TypeScript twins of the negative tests are in tests/unit/caseContract.test.ts.
"""
from __future__ import annotations

import copy
import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest
from pydantic import ValidationError

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "medical"))

from common import read_json  # noqa: E402
from models import CaseDoc, RecordDoc  # noqa: E402
from validate_schemas import generated_schemas  # noqa: E402

CASE = read_json(ROOT / "public" / "data" / "cases" / "case-ludb-1.json")
# ludb-1 may itself be disputed by the answer-key cross-check (T1.9); the contract tests
# start from a neutral copy so that "disputed without a note" really has no note.
CASE["expert_review_status"] = "not_expert_reviewed"
CASE.pop("review_note", None)
GRADED_SELECT = {"field_id": "rhythm", "input": "select", "graded": True, "options_ref": "rhythm",
                 "reference": {"source": "physician_label", "correct_ids": ["DX-001"]}}


def case(**changes) -> dict:
    c = copy.deepcopy(CASE)
    c.update(changes)
    return c


def protocol(field: dict) -> dict:
    steps = ["rhythm", "rate", "axis", "intervals", "st_t", "conclusion"]
    return {"steps": [{"step_id": s, "fields": [dict(field, field_id=s)]} for s in steps]}


def test_published_case_is_valid():
    CaseDoc.model_validate(CASE)
    CaseDoc.model_validate(case(protocol=protocol(GRADED_SELECT)))


def test_case_without_clinical_context_rejected():
    c = case()
    del c["clinical_context"]
    with pytest.raises(ValidationError, match="clinical_context"):
        CaseDoc.model_validate(c)


def test_disputed_case_without_review_note_rejected():
    with pytest.raises(ValidationError, match="review_note"):
        CaseDoc.model_validate(case(expert_review_status="disputed"))
    with pytest.raises(ValidationError, match="review_note"):
        CaseDoc.model_validate(case(expert_review_status="disputed", review_note="Check the rhythm label of this ECG please."))
    CaseDoc.model_validate(case(expert_review_status="disputed",
                                review_note="Требует проверки экспертом. Тип АВ-блокады II степени в метке не указан."))


def test_graded_field_without_reference_rejected():
    field = {k: v for k, v in GRADED_SELECT.items() if k != "reference"}
    with pytest.raises(ValidationError, match="reference"):
        CaseDoc.model_validate(case(protocol=protocol(field)))
    CaseDoc.model_validate(case(protocol=protocol(dict(field, graded=False))))


def test_case_without_protocol_or_option_rationale_rejected():
    c = case()
    del c["protocol"]
    with pytest.raises(ValidationError, match="protocol"):
        CaseDoc.model_validate(c)
    c = case()
    option = next(o for t in c["tasks"] for g in t.get("groups") or [] for o in g["options"])
    del option["rationale"]
    with pytest.raises(ValidationError, match="rationale"):
        CaseDoc.model_validate(c)


def test_title_must_match_display_number():
    with pytest.raises(ValidationError, match="title"):
        CaseDoc.model_validate(case(title="Учебная запись LUDB #1"))
    with pytest.raises(ValidationError, match="display_number"):
        CaseDoc.model_validate(case(display_number=CASE["display_number"] + 1))


@pytest.mark.parametrize("field", ["source_labels_note", "patient_context", "provenance", "ecg_summary", "scoring_policy"])
def test_case_without_a_field_the_browser_requires_is_rejected(field):
    """The browser CaseSchema requires these fields, so a pipeline-valid case must have them too."""
    c = case()
    del c[field]
    with pytest.raises(ValidationError, match=field):
        CaseDoc.model_validate(c)


def test_case_patient_context_and_ecg_summary_are_closed():
    with pytest.raises(ValidationError, match="anamnesis"):
        CaseDoc.model_validate(case(patient_context={**CASE["patient_context"], "anamnesis": "x"}))
    with pytest.raises(ValidationError, match="n_leads"):
        CaseDoc.model_validate(case(ecg_summary={k: v for k, v in CASE["ecg_summary"].items() if k != "n_leads"}))


# Fields of the canonical record that the browser record (Zod RecordSchema) requires.
BROWSER_REQUIRED_RECORD_FIELDS = [
    "dataset_title", "dataset_url", "dataset_doi", "prepared_signal", "prepared_files_fingerprint_sha256",
    "normalized_diagnoses", "transforms", "annotation_files", "license_url", "expert_review_status", "publish_permission",
]


@pytest.mark.parametrize("field", BROWSER_REQUIRED_RECORD_FIELDS)
def test_record_without_a_field_the_browser_record_requires_is_rejected(field):
    record = read_json(ROOT / "medical" / "datasets" / "records" / "ludb-1.json")
    RecordDoc.model_validate(record)
    del record[field]
    with pytest.raises(ValidationError, match=field):
        RecordDoc.model_validate(record)


def _schema_fields(schema: dict, defs: dict, path: str, out: dict[str, set[str]], required: dict[str, set[str]] | None = None) -> None:
    """Collect object property names (and required names) by path from a JSON Schema (resolving $ref/anyOf/items)."""
    if "$ref" in schema:
        _schema_fields(defs[schema["$ref"].split("/")[-1]], defs, path, out, required)
        return
    for key in ("anyOf", "oneOf", "allOf"):
        for sub in schema.get(key, []):
            _schema_fields(sub, defs, path, out, required)
    if schema.get("type") == "array" or "items" in schema:
        if isinstance(schema.get("items"), dict):
            _schema_fields(schema["items"], defs, path + "[]", out, required)
    props = schema.get("properties")
    if props:
        out.setdefault(path, set()).update(props)
        if required is not None:
            required.setdefault(path, set()).update(schema.get("required", []))
        for name, sub in props.items():
            _schema_fields(sub, defs, f"{path}.{name}", out, required)


def _fields(schema: dict) -> dict[str, set[str]]:
    out: dict[str, set[str]] = {}
    _schema_fields(schema, schema.get("$defs", {}), "$", out)
    return out


def _required(schema: dict) -> dict[str, set[str]]:
    out: dict[str, set[str]] = {}
    req: dict[str, set[str]] = {}
    _schema_fields(schema, schema.get("$defs", {}), "$", out, req)
    return req


def _zod_schema(name: str) -> dict:
    helper = ROOT / "tests" / "medical" / "zod_case_schema.mjs"
    proc = subprocess.run(["node", str(helper), name], cwd=ROOT, capture_output=True, text=True, timeout=120, check=False)
    assert proc.returncode == 0, proc.stderr
    return json.loads(proc.stdout)


SYNCED_PATHS = [
    "$", "$.clinical_context", "$.clinical_context.medications[]", "$.tasks[]", "$.tasks[].options[]",
    "$.tasks[].options[].rationale", "$.tasks[].groups[]", "$.tasks[].answer", "$.protocol", "$.protocol.steps[]",
    "$.protocol.steps[].fields[]", "$.protocol.steps[].fields[].reference", "$.protocol.steps[].fields[].machine_value",
    "$.machine_statements", "$.machine_statements.statements[]", "$.patient_context", "$.ecg_summary",
]


@pytest.mark.skipif(shutil.which("node") is None, reason="node is required for the Zod side")
def test_pydantic_json_schema_and_zod_have_the_same_case_fields():
    committed = read_json(ROOT / "medical" / "schemas" / "case.schema.json")
    assert committed == generated_schemas()["case"], "medical/schemas/case.schema.json is stale: run validate_schemas.py --write-schemas"
    zod_schema = _zod_schema("case")
    zod = _fields(zod_schema)
    pyd = _fields(committed)
    zod_req, pyd_req = _required(zod_schema), _required(committed)
    for path in SYNCED_PATHS:
        assert path in pyd, f"{path} missing in JSON Schema"
        assert path in zod, f"{path} missing in Zod schema"
        assert zod[path] == pyd[path], f"{path}: only Zod {sorted(zod[path] - pyd[path])}, only Pydantic {sorted(pyd[path] - zod[path])}"
        # A field the browser requires must be required by the pipeline as well (and the other way round).
        assert zod_req[path] == pyd_req[path], f"{path}: required only by Zod {sorted(zod_req[path] - pyd_req[path])}, only by Pydantic {sorted(pyd_req[path] - zod_req[path])}"


# Canonical-only record fields that the browser record drops (validation_lib._expected_browser_record),
# and browser fields derived from canonical ones.
CANONICAL_ONLY_RECORD_FIELDS = {"label_suggested_taxonomy_ids"}
DERIVED_BROWSER_RECORD_FIELDS = {"prepared_signal_sha256": "prepared_signal"}


@pytest.mark.skipif(shutil.which("node") is None, reason="node is required for the Zod side")
def test_canonical_record_requires_every_field_of_the_browser_record():
    committed = read_json(ROOT / "medical" / "schemas" / "record.schema.json")
    assert committed == generated_schemas()["record"], "medical/schemas/record.schema.json is stale: run validate_schemas.py --write-schemas"
    zod = _zod_schema("record")
    assert set(committed["properties"]) - set(zod["properties"]) == CANONICAL_ONLY_RECORD_FIELDS
    assert set(zod["properties"]) <= set(committed["properties"])
    pyd_required = set(committed["required"]) | {k for k, src in DERIVED_BROWSER_RECORD_FIELDS.items() if src in committed["required"]}
    assert set(zod["required"]) - pyd_required == set(), "Zod RecordSchema requires fields the canonical RecordDoc treats as optional"
