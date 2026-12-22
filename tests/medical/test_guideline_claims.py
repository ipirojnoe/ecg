"""Guideline/statement/consensus evidence added in task T2.3.

`medical/evidence/guideline_claims.json` holds quote anchors plus the topics each
quote supports; build_evidence.py turns them into claims and
build_knowledge_cards.py links them to cards. These tests pin that wiring and the
quality rules applied when the quotes were selected.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
GUIDELINE_TYPES = {"clinical_guideline", "scientific_statement", "consensus_document"}


def _load(rel: str):
    return json.loads((ROOT / rel).read_text(encoding="utf-8"))


def _guideline_claims():
    return _load("medical/evidence/guideline_claims.json")["claims"]


def test_every_guideline_spec_became_a_claim_from_a_guideline_source():
    claims = {c["claim_id"]: c for c in _load("medical/evidence/claims.json")["claims"]}
    sources = {s["id"]: s for s in _load("medical/sources/sources.json")["sources"]}
    specs = _guideline_claims()
    assert len(specs) >= 200
    for g in specs:
        c = claims[g["claim_id"]]
        assert c["source_id"] == g["source_id"]
        assert c["applicability_limits"] == g["applicability_limits"]
        assert c["quote"].startswith(g["start"])
        if g.get("end"):
            assert c["quote"].endswith(g["end"])
        assert sources[g["source_id"]]["type"] in GUIDELINE_TYPES
        assert c["expert_review_status"] == "not_expert_reviewed"


def test_linked_topics_exist_and_cards_cite_the_claims():
    tax = {i["id"] for i in _load("medical/taxonomy/taxonomy.json")["items"]}
    cards = {c["taxonomy_id"]: c for c in _load("public/data/medical/cards.json")["cards"]}
    for g in _guideline_claims():
        assert g["taxonomy_ids"], g["claim_id"]
        for tid in g["taxonomy_ids"]:
            assert tid in tax
            assert g["claim_id"] in cards[tid]["claim_ids"], (tid, g["claim_id"])


def test_every_key_topic_cites_a_guideline_claim():
    targets = _load("acceptance/spec/content_targets.json")
    sources = {s["id"]: s["type"] for s in _load("medical/sources/sources.json")["sources"]}
    claim_type = {c["claim_id"]: sources[c["source_id"]] for c in _load("medical/evidence/claims.json")["claims"]}
    cards = {c["taxonomy_id"]: c for c in _load("public/data/medical/cards.json")["cards"]}
    for tid in targets["key_topics"]["ids"]:
        assert any(claim_type.get(k) in GUIDELINE_TYPES for k in cards[tid]["claim_ids"]), tid


def test_quotes_have_no_pdf_symbol_codes_or_running_headers():
    # Quotes are shown to students verbatim; candidates with undecodable glyph codes
    # (e.g. "/H11002" for a minus sign) or journal running headers were rejected.
    claims = {c["claim_id"]: c for c in _load("medical/evidence/claims.json")["claims"]}
    bad = re.compile(r"/H1\d{4}|JACC Vol\.|Downloaded from")
    for g in _guideline_claims():
        assert not bad.search(claims[g["claim_id"]]["quote"]), g["claim_id"]


def test_new_limits_have_russian_translation_without_glued_abbreviations():
    limits = {x["claim_id"]: x for x in _load("medical/evidence/applicability_limits_ru.json")["limits"]}
    for g in _guideline_claims():
        entry = limits[g["claim_id"]]
        assert entry["original"] == g["applicability_limits"]
        assert entry["translation_status"] == "unreviewed"
        assert re.search("[А-Яа-яЁё]", entry["text_ru"])
        assert not re.search(r"[а-яё][A-Z]{2,}", entry["text_ru"]), g["claim_id"]


def test_sources_added_later_keep_their_own_access_date():
    registry = _load("medical/sources/sources.json")
    by_id = {s["id"]: s for s in registry["sources"]}
    catalog = {s["id"]: s for s in _load("medical/sources/catalog.json")["sources"]}
    for sid, entry in catalog.items():
        expected = entry.get("access_date") or registry["access_date"]
        assert by_id[sid]["access_date"] == expected, sid
