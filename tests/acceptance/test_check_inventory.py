"""Unit tests for CHK-INV-01 (acceptance/checks/check_inventory.py): removals and count decreases.

A count backed by an ID set may drop only by the removals documented for that set; counts without an
ID set never drop; an undocumented missing element always fails.
"""
from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path

import pytest

sys.dont_write_bytecode = True

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture()
def inventory(tmp_path, monkeypatch):
    spec = importlib.util.spec_from_file_location("check_inventory_under_test", ROOT / "acceptance" / "checks" / "check_inventory.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)  # type: ignore[union-attr]
    base = {"counts": {"covered_mandatory_topics": 3, "tasks": 5}, "sets": {"covered_mandatory_topics": ["DX-001", "DX-002", "DX-003"]}}
    (tmp_path / "baseline.json").write_text(json.dumps(base))
    monkeypatch.setattr(module, "BASELINE", tmp_path / "baseline.json")
    monkeypatch.setattr(module, "REMOVALS", tmp_path / "removals.json")

    def run(current_topics: list[str], tasks: int, removals: list[dict]) -> list[str]:
        (tmp_path / "removals.json").write_text(json.dumps({"removals": removals}))
        current = {"counts": {"covered_mandatory_topics": len(current_topics), "tasks": tasks},
                   "sets": {"covered_mandatory_topics": current_topics}}
        monkeypatch.setattr(module, "snapshot", lambda root: current)
        return [str(f) for f in module.check_non_regression(tmp_path).findings]

    return run


REMOVAL = {"set": "covered_mandatory_topics", "id": "DX-003", "reason": "Нет подтверждённой врачебной меткой ЭКГ.", "task": "T1.2"}


def test_unchanged_inventory_passes(inventory):
    assert inventory(["DX-001", "DX-002", "DX-003"], 5, []) == []


def test_undocumented_loss_fails_on_set_and_count(inventory):
    findings = inventory(["DX-001", "DX-002"], 5, [])
    assert any("DX-003" in f for f in findings)
    assert any("уменьшилось" in f for f in findings)


def test_documented_removal_allows_matching_count_decrease(inventory):
    assert inventory(["DX-001", "DX-002"], 5, [REMOVAL]) == []


def test_documented_removal_does_not_cover_a_second_loss(inventory):
    findings = inventory(["DX-001"], 5, [REMOVAL])
    assert any("DX-002" in f for f in findings)
    assert any("уменьшилось" in f for f in findings)


def test_removal_without_reason_is_ignored(inventory):
    assert inventory(["DX-001", "DX-002"], 5, [{**REMOVAL, "reason": " "}])


def test_counts_without_id_set_never_decrease(inventory):
    assert any("tasks" in f for f in inventory(["DX-001", "DX-002", "DX-003"], 4, [REMOVAL]))
