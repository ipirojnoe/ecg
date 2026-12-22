#!/usr/bin/env python3
"""Acceptance runner: executes acceptance checks and compares them with acceptance/status.json.

Usage (from the project root):
    python3 -I acceptance/run_acceptance.py                 # Python checks, table, exit 1 if a required one fails
    python3 -I acceptance/run_acceptance.py --only CHK-CASE-01,CHK-INV-01
    python3 -I acceptance/run_acceptance.py --with-node      # also run vitest + Playwright acceptance suites
    python3 -I acceptance/run_acceptance.py --vitest-json tmp/acceptance/vitest.json \
                                            --playwright-json tmp/acceptance/playwright.json   # reuse reports
    python3 -I acceptance/run_acceptance.py --json tmp/acceptance/report.json --details
    python3 -I acceptance/run_acceptance.py --promote        # pending checks that now PASS -> required
    python3 -I acceptance/run_acceptance.py --list
    python3 -I acceptance/run_acceptance.py --required-grep playwright   # regex of required E2E check tags

Result per check: PASS, FAIL, ERROR (check could not run), NOT RUN (node suite not executed),
SIGNED / UNSIGNED (manual and expert checks, from acceptance/signoffs.json), EXTERNAL (a check of a kind this runner does not run).
Exit code 1 if any check in state "required" is FAIL / ERROR / UNSIGNED, or NOT RUN with --strict,
or if status.json and the check modules disagree.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Callable

sys.dont_write_bytecode = True  # keep acceptance/checks free of __pycache__ (repo-structure hygiene)

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
STATUS = HERE / "status.json"
SIGNOFFS = HERE / "signoffs.json"
TAG_RE = re.compile(r"\[(CHK-[A-Z0-9]+-\d+)\]")


def _load_module(path: Path):
    spec = importlib.util.spec_from_file_location(path.stem, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[path.stem] = module
    spec.loader.exec_module(module)  # type: ignore[union-attr]
    return module


def discover_python_checks() -> dict[str, Callable[[Path], Any]]:
    found: dict[str, Callable[[Path], Any]] = {}
    for path in sorted((HERE / "checks").glob("check_*.py")):
        module = _load_module(path)
        if hasattr(module, "CHECKS"):
            for check_id, fn in module.CHECKS:
                found[check_id] = fn
        elif hasattr(module, "run") and hasattr(module, "CHECK_ID"):
            found[module.CHECK_ID] = module.run
    return found


def _walk_vitest(report: dict[str, Any]) -> list[tuple[str, bool]]:
    out = []
    for suite in report.get("testResults", []):
        for t in suite.get("assertionResults", []):
            title = " ".join(t.get("ancestorTitles", []) + [t.get("title", "")])
            out.append((title, t.get("status") == "passed"))
        if not suite.get("assertionResults") and suite.get("status") == "failed":
            # suite failed to load (e.g. module under test does not exist yet)
            out.append((Path(suite.get("name", "")).name + " " + suite.get("message", ""), False))
    return out


def _walk_playwright(report: dict[str, Any]) -> list[tuple[str, bool]]:
    out: list[tuple[str, bool]] = []

    def visit(suite: dict[str, Any], prefix: str) -> None:
        for spec in suite.get("specs", []):
            # Only an executed and passed test counts: a skipped test, a test without results and an
            # expected failure (`test.fail`) never confirm a check (skips never count as passed).
            tests = spec.get("tests", [])
            ok = bool(tests) and all(
                t.get("status") == "expected"
                and bool(t.get("results"))
                and all(r.get("status") == "passed" for r in t["results"])
                for t in tests
            )
            out.append((f"{prefix} {spec.get('title', '')}", ok))
        for child in suite.get("suites", []):
            visit(child, f"{prefix} {child.get('title', '')}")

    for suite in report.get("suites", []):
        visit(suite, suite.get("title", ""))
    for err in report.get("errors", []):
        out.append((f"load-error {err.get('message', '')[:200]}", False))
    return out


def tag_results(tests: list[tuple[str, bool]], file_tags: dict[str, set[str]] | None = None) -> dict[str, dict[str, int]]:
    tally: dict[str, dict[str, int]] = {}
    for title, ok in tests:
        tags = set(TAG_RE.findall(title))
        if not tags and file_tags:
            for fname, ftags in file_tags.items():
                if fname in title:
                    tags |= ftags
        for tag in tags:
            t = tally.setdefault(tag, {"passed": 0, "failed": 0})
            t["passed" if ok else "failed"] += 1
    return tally


def _file_tags(directory: Path) -> dict[str, set[str]]:
    """Map spec file names to the tags declared in their header comments (used for load failures)."""
    tags = {}
    for p in directory.rglob("*.ts"):
        tags[p.name] = set(TAG_RE.findall(p.read_text(encoding="utf-8")))
    return tags


def run_node_suite(kind: str, out_file: Path) -> tuple[Path | None, str | None]:
    npx = shutil.which("npx")
    if not npx:
        return None, "npx не найден (нужен Node ≥ 22, см. задачу T0.1)"
    out_file.parent.mkdir(parents=True, exist_ok=True)
    if kind == "vitest":
        cmd = [npx, "vitest", "run", "-c", "acceptance/ts/vitest.acceptance.config.ts", "--reporter=json",
               f"--outputFile={out_file}"]
        env_extra = {}
    else:
        cmd = [npx, "playwright", "test", "-c", "acceptance/ts/playwright.acceptance.config.ts"]
        env_extra = {"ACCEPTANCE_PW_JSON": str(out_file)}
    import os

    env = dict(os.environ, **env_extra)
    proc = subprocess.run(cmd, cwd=ROOT, env=env, capture_output=True, text=True, timeout=3600)
    if not out_file.exists():
        return None, f"{kind}: отчёт не создан (код {proc.returncode}): {proc.stderr[-500:]}"
    return out_file, None


PRINT_WIDTH = 110  # .prettierrc.json


def dump_json(value: Any) -> str:
    """Serialize like Prettier does for this repository: objects expanded, arrays of scalars on one line when
    the line fits into printWidth. status.json is rewritten by --promote and must stay Prettier-clean."""

    def render(v: Any, indent: int, prefix_len: int) -> str:
        pad = " " * indent
        if isinstance(v, dict):
            if not v:
                return "{}"
            items = [f'{pad}  {json.dumps(k, ensure_ascii=False)}: ' for k in v]
            body = ",\n".join(item + render(val, indent + 2, len(item)) for item, val in zip(items, v.values()))
            return "{\n" + body + "\n" + pad + "}"
        if isinstance(v, list):
            if not v:
                return "[]"
            if all(not isinstance(x, (dict, list)) for x in v):
                inline = "[" + ", ".join(json.dumps(x, ensure_ascii=False) for x in v) + "]"
                if prefix_len + len(inline) + 1 <= PRINT_WIDTH:
                    return inline
            body = ",\n".join(f"{pad}  " + render(x, indent + 2, indent + 2) for x in v)
            return "[\n" + body + "\n" + pad + "]"
        return json.dumps(v, ensure_ascii=False)

    return render(value, 0, 0) + "\n"


def required_grep(entries: list[dict[str, Any]], kind: str) -> str:
    """Regex for `--grep` that selects the tests of required checks of one kind; empty string if there are none."""
    ids = sorted(e["id"] for e in entries if e["kind"] == kind and e["state"] == "required")
    # Check ids match TAG_RE ([A-Z0-9-] only), so they need no escaping in a JavaScript RegExp.
    return r"\[(" + "|".join(ids) + r")\]" if ids else ""


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--only", help="comma-separated check ids")
    ap.add_argument("--with-node", action="store_true", help="run vitest and Playwright acceptance suites")
    ap.add_argument("--vitest-json", type=Path)
    ap.add_argument("--playwright-json", type=Path)
    ap.add_argument("--json", type=Path, help="write machine-readable report")
    ap.add_argument("--details", action="store_true", help="print findings of failing checks")
    ap.add_argument("--max-findings", type=int, default=10)
    ap.add_argument("--strict", action="store_true", help="required checks that were NOT RUN fail the run")
    ap.add_argument("--promote", action="store_true", help="move passing pending checks to required in status.json")
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--required-grep", choices=["vitest", "playwright"],
                    help="print a --grep regex matching the tags of required checks of this kind (empty if none)")
    args = ap.parse_args()

    status = json.loads(STATUS.read_text(encoding="utf-8"))
    entries: list[dict[str, Any]] = status["checks"]
    if args.required_grep:
        print(required_grep(entries, args.required_grep))
        return 0
    if args.list:
        for e in entries:
            print(f"{e['id']:<12} {e['kind']:<10} {e['state']:<9} {','.join(e['tasks']):<22} {e['title']}")
        return 0
    only = {s.strip() for s in args.only.split(",")} if args.only else None

    py_checks = discover_python_checks()
    consistency: list[str] = []
    declared_py = {e["id"] for e in entries if e["kind"] == "python"}
    for missing in sorted(declared_py - set(py_checks)):
        consistency.append(f"{missing}: объявлена в status.json, но нет в acceptance/checks")
    for extra in sorted(set(py_checks) - declared_py):
        consistency.append(f"{extra}: есть в acceptance/checks, но не объявлена в status.json")

    node_tally: dict[str, dict[str, int]] = {}
    node_errors: dict[str, str] = {}
    reports = {"vitest": args.vitest_json, "playwright": args.playwright_json}
    if args.with_node:
        for kind in ("vitest", "playwright"):
            if reports[kind] is None:
                path, err = run_node_suite(kind, ROOT / "tmp" / "acceptance" / f"{kind}.json")
                reports[kind] = path
                if err:
                    node_errors[kind] = err
    for kind, path in reports.items():
        if path is None:
            continue
        if not Path(path).exists():
            node_errors[kind] = f"нет файла {path}"
            continue
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        tests = _walk_vitest(data) if kind == "vitest" else _walk_playwright(data)
        ftags = _file_tags(HERE / "ts" / ("unit" if kind == "vitest" else "e2e"))
        for tag, t in tag_results(tests, ftags).items():
            agg = node_tally.setdefault(tag, {"passed": 0, "failed": 0})
            agg["passed"] += t["passed"]
            agg["failed"] += t["failed"]

    signoffs = {}
    if SIGNOFFS.exists():
        for s in json.loads(SIGNOFFS.read_text(encoding="utf-8")).get("signoffs", []):
            signoffs.setdefault(s.get("check_id"), []).append(s)

    rows = []
    for e in entries:
        if only and e["id"] not in only:
            continue
        row: dict[str, Any] = {"id": e["id"], "kind": e["kind"], "state": e["state"], "tasks": e["tasks"],
                               "title": e["title"], "findings": [], "metrics": {}}
        started = time.monotonic()
        if e["kind"] == "python":
            fn = py_checks.get(e["id"])
            if fn is None:
                row["result"] = "ERROR"
                row["error"] = "проверка не найдена"
            else:
                try:
                    res = fn(ROOT)
                    row["result"] = "PASS" if res.passed else ("ERROR" if res.error else "FAIL")
                    row["error"] = res.error
                    row["count"] = len(res.findings)
                    row["findings"] = [str(f) for f in res.findings]
                    row["metrics"] = res.metrics
                except Exception as exc:  # noqa: BLE001 - a crashing check is reported, not raised
                    row["result"] = "ERROR"
                    row["error"] = f"{type(exc).__name__}: {exc}"
        elif e["kind"] in {"vitest", "playwright"}:
            t = node_tally.get(e["id"])
            if reports.get(e["kind"]) is None or e["kind"] in node_errors:
                row["result"] = "NOT RUN"
                row["error"] = node_errors.get(e["kind"], "нужен --with-node или --%s-json" % e["kind"])
            elif not t:
                row["result"] = "FAIL"
                row["error"] = "в отчёте нет тестов с этим тегом"
            else:
                row["result"] = "PASS" if t["failed"] == 0 else "FAIL"
                row["count"] = t["failed"]
                row["metrics"] = t
        elif e["kind"] in {"manual", "expert"}:
            approved = [s for s in signoffs.get(e["id"], []) if s.get("verdict") == "approved"]
            row["result"] = "SIGNED" if approved else "UNSIGNED"
            row["metrics"] = {"signoffs": len(signoffs.get(e["id"], []))}
        else:
            row["result"] = "EXTERNAL"
        row["seconds"] = round(time.monotonic() - started, 2)
        rows.append(row)

    bad_results = {"FAIL", "ERROR", "UNSIGNED"} | ({"NOT RUN"} if args.strict else set())
    blocking = [r for r in rows if r["state"] == "required" and r["result"] in bad_results]
    ready = [r for r in rows if r["state"] == "pending" and r["result"] in {"PASS", "SIGNED"}]

    print(f"{'Проверка':<12} {'Вид':<10} {'Статус':<9} {'Результат':<9} {'Нах.':>5}  Задачи / название")
    print("-" * 110)
    for r in rows:
        count = r.get("count")
        print(f"{r['id']:<12} {r['kind']:<10} {r['state']:<9} {r['result']:<9} {'' if count is None else count:>5}  "
              f"{','.join(r['tasks'])} — {r['title']}")
        if r.get("error"):
            print(f"{'':<44}↳ {r['error']}")
        if args.details and r["result"] == "FAIL" and r["findings"]:
            for f in r["findings"][: args.max_findings]:
                print(f"{'':<44}· {f}")
            if len(r["findings"]) > args.max_findings:
                print(f"{'':<44}· … ещё {len(r['findings']) - args.max_findings}")
    print("-" * 110)
    summary: dict[str, int] = {}
    for r in rows:
        summary[r["result"]] = summary.get(r["result"], 0) + 1
    print("Итого:", ", ".join(f"{k} {v}" for k, v in sorted(summary.items())))
    for c in consistency:
        print("НЕСОГЛАСОВАННОСТЬ:", c)
    if ready:
        print("Готовы к переводу в required:", ", ".join(r["id"] for r in ready))
    if blocking:
        print("БЛОКИРУЮТ (required):", ", ".join(f"{r['id']}={r['result']}" for r in blocking))

    if args.promote and ready:
        ids = {r["id"] for r in ready if r["kind"] not in {"manual", "expert"} or r["result"] == "SIGNED"}
        for e in entries:
            if e["id"] in ids:
                e["state"] = "required"
        STATUS.write_text(dump_json(status), encoding="utf-8")
        print("Переведены в required:", ", ".join(sorted(ids)))

    if args.json:
        args.json.parent.mkdir(parents=True, exist_ok=True)
        args.json.write_text(json.dumps({"rows": rows, "summary": summary, "consistency": consistency,
                                         "blocking": [r["id"] for r in blocking],
                                         "ready_to_promote": [r["id"] for r in ready]},
                                        ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return 1 if blocking or consistency else 0


if __name__ == "__main__":
    sys.exit(main())
