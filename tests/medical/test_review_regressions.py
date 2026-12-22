from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "medical"))

from conftest import make_repo_copy, mutate_json  # noqa: E402
from validate_schemas import validate_schemas  # noqa: E402


def test_validate_schemas_fails_on_checked_in_schema_drift_without_rewriting(tmp_path):
    root = make_repo_copy(tmp_path, "schema_drift")
    schema_path = root / "medical/schemas/taxonomy.schema.json"
    original = schema_path.read_bytes()
    mutate_json(root, "medical/schemas/taxonomy.schema.json", lambda d: d.update({"additionalProperties": True}))
    tampered = schema_path.read_bytes()
    assert tampered != original
    ok, result = validate_schemas(root)
    assert ok is False
    assert schema_path.read_bytes() == tampered, "validation must not rewrite checked-in schemas"
    assert any("schema drift" in e for e in result["errors"])


def test_validate_schemas_rejects_unknown_fields_in_strict_models(tmp_path):
    root = make_repo_copy(tmp_path, "unknown_field")
    mutate_json(root, "medical/taxonomy/taxonomy.json", lambda d: d["items"][0].__setitem__("unexpected_field", 1))
    ok, result = validate_schemas(root)
    assert ok is False
    assert any("unexpected_field" in e or "Extra inputs" in e or "additional" in e.lower() for e in result["errors"])
