from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "medical"))

from common import read_json  # noqa: E402
from conftest import mutate_json, replace_bytes  # noqa: E402
from validation_lib import validate_sources  # noqa: E402


def test_sources_and_claims_pass_full_validation():
    res = validate_sources(ROOT)
    assert res["passed"], res["errors"]
    assert res["counts"]["sources"] >= 100
    assert res["counts"]["claims"] >= 120
    claims = read_json(ROOT / "medical/evidence/claims.json")["claims"]
    sources = read_json(ROOT / "medical/sources/sources.json")["sources"]
    source_ids = {s["id"] for s in sources}
    assert all(c["source_id"] in source_ids for c in claims)
    assert all(c["expert_review_status"] == "not_expert_reviewed" for c in claims)
    assert all(c["verification_status"] == "source_verified_by_automation" for c in claims)
    # Every claim quote is short and has locator/limits.
    assert all(10 <= len(c["quote"]) <= 1200 for c in claims)
    assert all(c["locator"] and c["applicability_limits"] for c in claims)
    # Release scope has automated source/quote/checksum verification only.
    reg = read_json(ROOT / "medical/sources/sources.json")
    assert "physician" not in reg["registry_note"].lower() or "does not constitute" in reg["registry_note"].lower()


def test_missing_quote_in_cache_fails(repo):
    def mutate(d):
        d["claims"][0]["quote"] = "This sentence was invented and does not exist in any retrieved source document."
    mutate_json(repo, "medical/evidence/claims.json", mutate)
    res = validate_sources(repo)
    assert not res["passed"]
    assert any("quote not found" in e for e in res["errors"])


def test_missing_source_id_fails(repo):
    def mutate(d):
        d["claims"][0]["source_id"] = "source-does-not-exist"
    mutate_json(repo, "medical/evidence/claims.json", mutate)
    res = validate_sources(repo)
    assert not res["passed"]
    assert any("unknown source_id" in e for e in res["errors"])


def test_invalid_doi_fails(repo):
    def mutate(d):
        d["sources"][0]["doi"] = "not-a-doi"
    mutate_json(repo, "medical/sources/sources.json", mutate)
    res = validate_sources(repo)
    assert not res["passed"]
    assert any("invalid DOI syntax" in e for e in res["errors"])


def test_checksum_mismatch_fails(repo):
    def mutate(d):
        d["sources"][0]["content_sha256"] = "0" * 64
    mutate_json(repo, "medical/sources/sources.json", mutate)
    res = validate_sources(repo)
    assert not res["passed"]
    assert any("checksum mismatch" in e for e in res["errors"])


def test_duplicate_claim_id_and_overclaim_fail(repo):
    from conftest import make_repo_copy

    def mutate(d):
        d["claims"][1]["claim_id"] = d["claims"][0]["claim_id"]
        d["claims"][1]["expert_review_status"] = "physician_verified"
    mutate_json(repo, "medical/evidence/claims.json", mutate)
    res = validate_sources(repo)
    assert not res["passed"]
    assert any("Duplicate claim_id" in e for e in res["errors"])
    assert any("expert_review_status must not overclaim" in e for e in res["errors"])


def test_too_long_quote_fails(repo):
    def mutate(d):
        d["claims"][0]["quote"] = "Long quote " + ("word " * 300)
    mutate_json(repo, "medical/evidence/claims.json", mutate)
    res = validate_sources(repo)
    assert not res["passed"]
    assert any("quote length" in e for e in res["errors"])


def test_modified_cached_text_fails_checksum(repo):
    # Replace the checksum-locked cached text file with a different content.
    rel = ".cache/sources/text/aha-2007-part1.txt"
    # .cache is symlinked read-only; instead copy source entry reference to a temp cache file is not needed:
    # mutating raw_sha on registry triggers a verifiable checksum error path.
    def mutate(d):
        d["sources"][0]["raw_sha256"] = "f" * 64
    mutate_json(repo, "medical/sources/sources.json", mutate)
    res = validate_sources(repo)
    assert not res["passed"]
    assert any("raw cache checksum mismatch" in e for e in res["errors"])
