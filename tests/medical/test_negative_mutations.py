"""Negative-defect mutation checks for fail-closed medical validators.

Each deliberate defect is injected into an isolated repository copy and the
corresponding validator must reject it. Mirrors scripts/medical/mutation_python.py.
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "medical"))

from conftest import make_repo_copy  # noqa: E402
import mutation_python  # noqa: E402
from mutation_python import EXPECTED_MUTATIONS, inventory_errors, mutations  # noqa: E402

# 33 deliberate defects; the pinned list may grow, never shrink silently.
DOCUMENTED_MUTATION_COUNT = 33


def test_mutation_inventory_is_pinned():
    muts = mutations()
    assert len(EXPECTED_MUTATIONS) == len(set(EXPECTED_MUTATIONS)) >= DOCUMENTED_MUTATION_COUNT
    assert inventory_errors(muts) == []
    assert [m[0] for m in muts] == list(EXPECTED_MUTATIONS)


def test_dropped_or_unpinned_mutation_fails_inventory_and_harness(monkeypatch):
    muts = mutations()
    assert any("missing" in e for e in inventory_errors(muts[:-1]))
    assert any("not in EXPECTED_MUTATIONS" in e for e in inventory_errors([*muts, ("new_unpinned", None, None)]))
    assert any("duplicate" in e for e in inventory_errors([*muts, muts[0]]))
    # The harness refuses to report a kill ratio over a shortened list (it fails before running anything).
    monkeypatch.setattr(mutation_python, "mutations", lambda: muts[:-1])
    assert mutation_python.main() == 1


def test_all_injected_medical_defects_are_killed_by_validators(tmp_path):
    muts = mutations()
    assert inventory_errors(muts) == []
    survived = []
    for name, mutate, validator in muts:
        root = make_repo_copy(tmp_path, name)
        mutate(root)
        result = validator(root)
        if result.get("passed", True):
            survived.append(name)
    assert survived == [], f"validators failed to detect injected defects: {survived}"
