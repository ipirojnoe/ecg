"""Unit tests for acceptance/run_acceptance.py (task T0.4).

Covered: tag mapping from Vitest and Playwright JSON reports, suites that failed to load
(mapped through the tags in the spec file header), --promote leaving deferred/optional checks
alone, and a status.json / check-module mismatch failing the run.
"""
from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path
from typing import Any

import pytest

sys.dont_write_bytecode = True  # importing the runner must not leave __pycache__ inside acceptance/

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = Path(__file__).resolve().parent / "fixtures"


def _load_runner():
    spec = importlib.util.spec_from_file_location("acceptance_runner_under_test", ROOT / "acceptance" / "run_acceptance.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)  # type: ignore[union-attr]
    return module


@pytest.fixture()
def runner():
    return _load_runner()


class _Result:
    def __init__(self, passed: bool, error: str | None = None):
        self.passed = passed
        self.error = error
        self.findings: list[str] = [] if passed else ["finding"]
        self.metrics: dict[str, Any] = {}


def _fixture(name: str) -> dict[str, Any]:
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


# ---------------------------------------------------------------- report parsing and tag mapping


def test_vitest_tags_are_counted_per_check(runner):
    tests = runner._walk_vitest(_fixture("vitest-report.json"))
    tally = runner.tag_results(tests)
    assert tally["CHK-TS-05"] == {"passed": 2, "failed": 0}
    assert tally["CHK-TS-01"] == {"passed": 1, "failed": 1}


def test_vitest_suite_that_failed_to_load_maps_through_file_header_tags(runner, tmp_path):
    (tmp_path / "routes.contract.test.ts").write_text("// [CHK-TS-03] routes contract\n", encoding="utf-8")
    tests = runner._walk_vitest(_fixture("vitest-report.json"))
    tally = runner.tag_results(tests, runner._file_tags(tmp_path))
    assert tally["CHK-TS-03"] == {"passed": 0, "failed": 1}
    without_header = runner.tag_results(tests)
    assert "CHK-TS-03" not in without_header


def test_playwright_nested_suites_skips_and_empty_specs(runner):
    tests = runner._walk_playwright(_fixture("playwright-report.json"))
    tally = runner.tag_results(tests)
    # Tag on the describe block is inherited by its specs.
    assert tally["CHK-E2E-01"] == {"passed": 1, "failed": 1}
    # A skipped test never counts as passed: it fails the check.
    assert tally["CHK-E2E-07"] == {"passed": 1, "failed": 1}
    # A spec with no tests never counts as passed.
    assert tally["CHK-E2E-09"] == {"passed": 0, "failed": 1}


def test_playwright_only_executed_and_passed_tests_confirm_a_check(runner):
    def spec(title: str, tests: list[dict[str, Any]]) -> dict[str, Any]:
        return {"title": title, "tests": tests}

    report = {"suites": [{"title": "x.spec.ts", "specs": [
        spec("[CHK-E2E-03] skipped only", [{"status": "skipped", "results": [{"status": "skipped"}]}]),
        spec("[CHK-E2E-10] no results", [{"status": "expected", "results": []}]),
        spec("[CHK-E2E-11] expected failure", [{"status": "expected", "results": [{"status": "failed"}]}]),
        spec("[CHK-E2E-11] passed", [{"status": "expected", "results": [{"status": "passed"}]}]),
    ]}]}
    tally = runner.tag_results(runner._walk_playwright(report))
    assert tally["CHK-E2E-03"] == {"passed": 0, "failed": 1}
    assert tally["CHK-E2E-10"] == {"passed": 0, "failed": 1}
    assert tally["CHK-E2E-11"] == {"passed": 1, "failed": 1}


def test_required_playwright_check_with_only_skipped_tests_blocks_strict_run(runner, monkeypatch, tmp_path):
    def report(result: str) -> Path:
        status = "expected" if result == "passed" else "skipped"
        path = tmp_path / f"playwright-{result}.json"
        path.write_text(json.dumps({"suites": [{"title": "x.spec.ts", "specs": [
            {"title": "[CHK-E2E-03] spec", "tests": [{"status": status, "results": [{"status": result}]}]},
        ]}]}), encoding="utf-8")
        return path

    checks = [_check("CHK-E2E-03", "playwright", "required")]
    code, _ = _run_main(runner, monkeypatch, tmp_path, checks, {}, argv=["--playwright-json", str(report("passed")), "--strict"])
    assert code == 0
    code, _ = _run_main(runner, monkeypatch, tmp_path, checks, {}, argv=["--playwright-json", str(report("skipped")), "--strict"])
    assert code == 1


def test_playwright_load_errors_map_through_file_header_tags(runner, tmp_path):
    (tmp_path / "mobile.resilience.perf.spec.ts").write_text("// [CHK-E2E-08] [CHK-E2E-10]\n", encoding="utf-8")
    tests = runner._walk_playwright(_fixture("playwright-report.json"))
    tally = runner.tag_results(tests, runner._file_tags(tmp_path))
    assert tally["CHK-E2E-08"] == {"passed": 0, "failed": 1}
    assert tally["CHK-E2E-10"] == {"passed": 0, "failed": 1}


# ---------------------------------------------------------------- main(): promotion and consistency


def _write_status(path: Path, checks: list[dict[str, Any]]) -> None:
    path.write_text(json.dumps({"schema_version": "1.0.0", "checks": checks}, ensure_ascii=False), encoding="utf-8")


def _check(cid: str, kind: str, state: str) -> dict[str, Any]:
    return {"id": cid, "title": cid, "kind": kind, "state": state, "tasks": ["T0.4"], "command": "-"}


def _run_main(runner, monkeypatch, tmp_path, checks, py_results, signoffs=None, argv=()):
    status = tmp_path / "status.json"
    _write_status(status, checks)
    sign = tmp_path / "signoffs.json"
    sign.write_text(json.dumps({"signoffs": signoffs or []}), encoding="utf-8")
    monkeypatch.setattr(runner, "STATUS", status)
    monkeypatch.setattr(runner, "SIGNOFFS", sign)
    monkeypatch.setattr(
        runner,
        "discover_python_checks",
        lambda: {cid: (lambda root, ok=ok: _Result(ok)) for cid, ok in py_results.items()},
    )
    monkeypatch.setattr(sys, "argv", ["run_acceptance.py", *argv])
    code = runner.main()
    return code, json.loads(status.read_text(encoding="utf-8"))


def test_promote_moves_only_passing_pending_checks(runner, monkeypatch, tmp_path):
    checks = [
        _check("CHK-A-01", "python", "pending"),
        _check("CHK-A-02", "python", "pending"),
        _check("CHK-EXP-01", "expert", "deferred"),
        _check("CHK-MAN-07", "manual", "optional"),
        _check("CHK-MAN-01", "manual", "pending"),
    ]
    signoffs = [
        {"check_id": "CHK-EXP-01", "verdict": "approved"},
        {"check_id": "CHK-MAN-07", "verdict": "approved"},
        {"check_id": "CHK-MAN-01", "verdict": "approved"},
    ]
    code, status = _run_main(
        runner, monkeypatch, tmp_path, checks, {"CHK-A-01": True, "CHK-A-02": False}, signoffs, ["--promote"]
    )
    states = {c["id"]: c["state"] for c in status["checks"]}
    assert code == 0
    assert states == {
        "CHK-A-01": "required",
        "CHK-A-02": "pending",
        "CHK-EXP-01": "deferred",
        "CHK-MAN-07": "optional",
        "CHK-MAN-01": "required",
    }


def test_required_failure_blocks_and_pending_failure_does_not(runner, monkeypatch, tmp_path):
    checks = [_check("CHK-A-01", "python", "required"), _check("CHK-A-02", "python", "pending")]
    code, _ = _run_main(runner, monkeypatch, tmp_path, checks, {"CHK-A-01": True, "CHK-A-02": False})
    assert code == 0
    code, _ = _run_main(runner, monkeypatch, tmp_path, checks, {"CHK-A-01": False, "CHK-A-02": True})
    assert code == 1


def test_required_node_check_not_run_fails_only_with_strict(runner, monkeypatch, tmp_path):
    checks = [_check("CHK-TS-05", "vitest", "required")]
    code, _ = _run_main(runner, monkeypatch, tmp_path, checks, {})
    assert code == 0
    code, _ = _run_main(runner, monkeypatch, tmp_path, checks, {}, argv=["--strict"])
    assert code == 1


def test_registry_mismatch_fails_the_run(runner, monkeypatch, tmp_path):
    declared_but_missing = [_check("CHK-A-01", "python", "pending")]
    code, _ = _run_main(runner, monkeypatch, tmp_path, declared_but_missing, {})
    assert code == 1
    undeclared_module = [_check("CHK-A-01", "python", "pending")]
    code, _ = _run_main(runner, monkeypatch, tmp_path, undeclared_module, {"CHK-A-01": True, "CHK-B-01": True})
    assert code == 1


def test_real_registry_matches_check_modules(runner):
    status = json.loads((ROOT / "acceptance" / "status.json").read_text(encoding="utf-8"))
    declared = {c["id"] for c in status["checks"] if c["kind"] == "python"}
    assert declared == set(runner.discover_python_checks())
    assert all(c["state"] in {"required", "pending", "deferred", "optional"} for c in status["checks"])


def test_required_grep_selects_only_required_checks_of_one_kind(runner):
    entries = [
        _check("CHK-E2E-01", "playwright", "required"),
        _check("CHK-E2E-02", "playwright", "pending"),
        _check("CHK-E2E-11", "playwright", "required"),
        _check("CHK-TS-05", "vitest", "required"),
    ]
    pattern = runner.required_grep(entries, "playwright")
    assert pattern == r"\[(CHK-E2E-01|CHK-E2E-11)\]"
    rx = runner.re.compile(pattern)
    assert rx.search("[CHK-E2E-11] home desktop light")
    assert not rx.search("[CHK-E2E-02] axe")
    assert runner.required_grep([_check("CHK-E2E-02", "playwright", "pending")], "playwright") == ""


def test_promote_writes_status_json_in_prettier_style(runner):
    # acceptance/status.json is checked by Prettier (npm run format:check); --promote rewrites it with dump_json,
    # so dump_json must reproduce the Prettier-formatted file byte for byte.
    text = (ROOT / "acceptance" / "status.json").read_text(encoding="utf-8")
    assert runner.dump_json(json.loads(text)) == text
    long_list = {"tasks": [f"T{i}.{j}" for i in range(9) for j in range(1, 8)]}
    assert runner.dump_json(long_list).startswith('{\n  "tasks": [\n    "T0.1",')
