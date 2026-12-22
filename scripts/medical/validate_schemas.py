#!/usr/bin/env python3
"""Validate all medical artifacts with Pydantic models and JSON Schema."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from jsonschema import Draft202012Validator
from pydantic import BaseModel, ValidationError

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import FIXTURES_DIR, MEDICAL, PUBLIC_DATA, ROOT, read_json, write_json  # noqa: E402
from models import (  # noqa: E402
    AnnotationDoc,
    CardsDoc,
    CaseDoc,
    ClaimsDoc,
    CriteriaDoc,
    CurriculumDoc,
    ExpertReviewsDoc,
    MeasurementDoc,
    ProtocolOptionsDoc,
    RecordDoc,
    SourcesDoc,
    TaxonomyDoc,
    TestManifestDoc,
)

SCHEMA_DIR = MEDICAL / "schemas"


SCHEMA_MODELS = {
    "taxonomy": TaxonomyDoc,
    "sources": SourcesDoc,
    "claims": ClaimsDoc,
    "criteria": CriteriaDoc,
    "cards": CardsDoc,
    "record": RecordDoc,
    "annotation": AnnotationDoc,
    "measurement": MeasurementDoc,
    "case": CaseDoc,
    "curriculum": CurriculumDoc,
    "protocol_options": ProtocolOptionsDoc,
    "test_manifest": TestManifestDoc,
    "expert_reviews": ExpertReviewsDoc,
}


def generated_schemas() -> dict[str, dict]:
    out = {}
    for name, model in SCHEMA_MODELS.items():
        schema = model.model_json_schema()
        schema["$schema"] = "https://json-schema.org/draft/2020-12/schema"
        out[name] = schema
    return out


def _write_schemas(root: Path = ROOT) -> None:
    schema_dir = root / 'medical' / 'schemas'
    schema_dir.mkdir(parents=True, exist_ok=True)
    for name, schema in generated_schemas().items():
        write_json(schema_dir / f"{name}.schema.json", schema)


def _validate_one(label: str, model: type[BaseModel], data: dict, schema: dict, errors: list[str]) -> None:
    try:
        model.model_validate(data)
    except ValidationError as exc:
        errors.append(f"{label}: Pydantic validation failed: {exc.errors()[:2]}")
    try:
        Draft202012Validator(schema).validate(data)
    except Exception as exc:
        errors.append(f"{label}: JSON Schema validation failed: {exc}")


def validate_schemas(root: Path = ROOT) -> tuple[bool, dict]:
    med = root / 'medical'
    pub = root / 'public' / 'data'
    errors: list[str] = []
    counts = {}
    expected_schemas = generated_schemas()

    def load_schema(name):
        path = med / 'schemas' / f'{name}.schema.json'
        if not path.exists():
            errors.append(f"checked-in schema missing: {path.relative_to(root)}")
            return expected_schemas[name]
        try:
            stored = read_json(path)
        except Exception as exc:
            errors.append(f"checked-in schema invalid JSON {path.relative_to(root)}: {exc}")
            return expected_schemas[name]
        if stored != expected_schemas[name]:
            errors.append(f"checked-in schema drift for {name}: regenerate explicitly with validate_schemas.py --write-schemas")
        return stored

    _validate_one("taxonomy", TaxonomyDoc, read_json(med / "taxonomy" / "taxonomy.json"), load_schema("taxonomy"), errors)
    _validate_one("sources", SourcesDoc, read_json(med / "sources" / "sources.json"), load_schema("sources"), errors)
    _validate_one("claims", ClaimsDoc, read_json(med / "evidence" / "claims.json"), load_schema("claims"), errors)
    _validate_one("criteria", CriteriaDoc, read_json(med / "criteria" / "criteria.json"), load_schema("criteria"), errors)
    _validate_one("cards", CardsDoc, read_json(med / "knowledge" / "cards.json"), load_schema("cards"), errors)
    _validate_one("curriculum", CurriculumDoc, read_json(med / "lessons" / "curriculum.json"), load_schema("curriculum"), errors)
    _validate_one("protocol_options", ProtocolOptionsDoc, read_json(pub / "medical" / "protocol_options.json"), load_schema("protocol_options"), errors)
    _validate_one("expert_reviews", ExpertReviewsDoc, read_json(med / "review" / "expert_reviews.json"), load_schema("expert_reviews"), errors)
    _validate_one("test_manifest", TestManifestDoc, read_json(root / 'tests' / 'fixtures' / "ecg_e2e_manifest.json"), load_schema("test_manifest"), errors)

    counts["records"] = 0
    for p in sorted((med / "datasets" / "records").glob("*.json")):
        _validate_one(f"record:{p.name}", RecordDoc, read_json(p), load_schema("record"), errors)
        counts["records"] += 1
    counts["annotations"] = 0
    for p in sorted((med / "annotations").glob("*.json")):
        _validate_one(f"annotation:{p.name}", AnnotationDoc, read_json(p), load_schema("annotation"), errors)
        counts["annotations"] += 1
    counts["measurements"] = 0
    for p in sorted((med / "measurements").glob("*.json")):
        _validate_one(f"measurement:{p.name}", MeasurementDoc, read_json(p), load_schema("measurement"), errors)
        counts["measurements"] += 1
    counts["cases"] = 0
    for p in sorted((pub / "cases").glob("case-*.json")):
        _validate_one(f"case:{p.name}", CaseDoc, read_json(p), load_schema("case"), errors)
        counts["cases"] += 1
    return len(errors) == 0, {"validator": "schemas", "passed": len(errors) == 0, "errors": errors, "counts": counts}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--write-schemas", action="store_true", help="Explicitly regenerate medical/schemas/*.schema.json")
    parser.add_argument("--root", default=str(ROOT))
    args = parser.parse_args()
    if args.write_schemas:
        _write_schemas(Path(args.root))
        print(json.dumps({"written": list(SCHEMA_MODELS), "root": args.root}, ensure_ascii=False))
        return 0
    ok, result = validate_schemas(Path(args.root))
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
