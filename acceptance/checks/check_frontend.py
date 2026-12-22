"""CHK-UI-01..07 and CHK-PERF-01 — static frontend architecture rules and the bundle budget.

CHK-UI-01  colour literals only in design-token files
CHK-UI-02  inline styles only in allow-listed geometry components and never for spacing/colour/typography
CHK-UI-03  file size limits and forbidden calls (reload/alert/confirm/dangerouslySetInnerHTML)
CHK-UI-04  self-hosted fonts present; no external font/CDN URLs in index.html, src
CHK-UI-05  no Cyrillic literals in .tsx (copy lives in the copy dictionary)
CHK-UI-06  test-id registry contains every id of spec/testids.json
CHK-UI-07  production build (dist/, built without VITE_E2E) contains no test hooks
CHK-PERF-01 bundle budget of the production build (entry chunk, any chunk, CSS; route splitting)
"""

from __future__ import annotations

import gzip
import importlib.util
import re
import sys
from pathlib import Path
from typing import Callable

sys.dont_write_bytecode = True
_spec = importlib.util.spec_from_file_location("_common", Path(__file__).with_name("_common.py"))
_common = importlib.util.module_from_spec(_spec)
sys.modules["_common"] = _common
_spec.loader.exec_module(_common)  # type: ignore[union-attr]

COMMENT_RE = re.compile(r"/\*.*?\*/|//[^\n]*", re.S)


def _rules():
    return _common.load_spec("design_rules.json")


def _src_files(root: Path, suffixes: tuple[str, ...]) -> list[Path]:
    return sorted(p for p in (root / "src").rglob("*") if p.is_file() and p.suffix in suffixes)


def _rel(root: Path, p: Path) -> str:
    return p.relative_to(root).as_posix()


def check_colors(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-UI-01", "Цвета только в файлах дизайн-токенов")
    r = _rules()
    rx = re.compile(r["color_literal_pattern"])
    allowed = set(r["color_literal_allowed_files"])
    total = 0
    for p in _src_files(root, (".ts", ".tsx", ".css")):
        rel = _rel(root, p)
        if rel in allowed or "/test" in rel:
            continue
        text = COMMENT_RE.sub("", p.read_text(encoding="utf-8"))
        hits = rx.findall(text)
        if hits:
            total += len(hits)
            res.add(rel, f"{len(hits)} цветовых литералов (например «{hits[0]}»)")
    for name in allowed:
        if not (root / name).exists():
            res.add(name, "файл токенов отсутствует")
    res.metrics = {"color_literals_outside_tokens": total}
    return res


def check_inline_styles(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-UI-02", "Inline-стили только для вычисляемой геометрии в разрешённых компонентах")
    cfg = _rules()["inline_style"]
    allowed = set(cfg["allowed_files"])
    forbidden = re.compile(cfg["forbidden_properties_pattern"])
    total = 0
    for p in _src_files(root, (".tsx",)):
        rel = _rel(root, p)
        text = p.read_text(encoding="utf-8")
        for m in re.finditer(r"style=\{\{(.*?)\}\}", text, re.S):
            total += 1
            body = m.group(1)
            if rel not in allowed:
                res.add(rel, f"inline style вне разрешённых файлов: {body.strip()[:60]}")
            elif forbidden.search(body):
                res.add(rel, f"inline style задаёт оформление: {body.strip()[:60]}")
    res.metrics = {"inline_styles": total}
    return res


def check_size_and_calls(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-UI-03", "Размер модулей и запрещённые вызовы")
    r = _rules()
    limits = r["max_lines"]
    exempt = set(r["max_lines_exempt"])
    calls = [(re.compile(c["pattern"]), c["why"]) for c in r["forbidden_calls"]]
    for p in _src_files(root, (".ts", ".tsx", ".css")):
        rel = _rel(root, p)
        text = p.read_text(encoding="utf-8")
        n = text.count("\n") + 1
        limit = limits.get(p.suffix.lstrip("."))
        if limit and n > limit and rel not in exempt:
            res.add(rel, f"{n} строк > {limit}")
        code = COMMENT_RE.sub("", text)
        for rx, why in calls:
            if rx.search(code):
                res.add(rel, f"запрещено: {why}")
    return res


def check_fonts(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-UI-04", "Шрифты размещены локально, внешних CDN нет")
    r = _rules()
    ext = re.compile(r["external_url_pattern"])
    for p in [root / "index.html", *_src_files(root, (".ts", ".tsx", ".css", ".html"))]:
        if p.exists() and ext.search(p.read_text(encoding="utf-8")):
            res.add(_rel(root, p), "ссылка на внешний CDN/шрифтовой сервис")
    font_files = []
    for d in r["fonts"]["dir_candidates"]:
        if (root / d).exists():
            font_files += [f.name for f in (root / d).rglob(f"*{r['fonts']['format']}")]
    for fam in r["fonts"]["required_families"]:
        if not any(fam.lower() in f.lower().replace("-", "").replace("_", "") for f in font_files):
            res.add("fonts", f"нет файла {fam}*{r['fonts']['format']}")
    css = "".join(p.read_text(encoding="utf-8") for p in _src_files(root, (".css",)))
    if "@font-face" not in css:
        res.add("css", "нет @font-face")
    return res


def check_copy(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-UI-05", "Тексты интерфейса вынесены в словарь (нет кириллицы в .tsx)")
    cfg = _rules()["copy"]
    if not (root / cfg["dictionary_file"]).exists():
        res.add(cfg["dictionary_file"], "словарь текстов отсутствует")
    total = 0
    for g in cfg["scan_globs"]:
        base = root / g
        if not base.exists():
            continue
        for p in sorted(base.rglob("*.tsx")):
            rel = _rel(root, p)
            if rel in cfg["allow_files"]:
                continue
            code = COMMENT_RE.sub("", p.read_text(encoding="utf-8"))
            hits = re.findall(r"[А-Яа-яЁё][А-Яа-яЁё .,:;!?«»—–-]*", code)
            if hits:
                total += len(hits)
                res.add(rel, f"{len(hits)} кириллических литералов (например «{hits[0][:40]}»)")
    res.metrics = {"cyrillic_literals": total}
    return res


def check_testids(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-UI-06", "Реестр data-testid содержит все id контракта селекторов")
    registry = root / _rules()["testid_registry_file"]
    spec = _common.load_spec("testids.json")
    if not registry.exists():
        res.add(_rules()["testid_registry_file"], "реестр отсутствует")
        return res
    text = registry.read_text(encoding="utf-8")
    for group in spec["groups"]:
        for tid in group["ids"]:
            literal = tid.split("{")[0]
            if f"'{literal}" not in text and f'"{literal}' not in text and f"`{literal}" not in text:
                res.add(group["name"], f"нет id «{tid}»")
    return res


def _dist(root: Path, res: "_common.CheckResult") -> Path | None:
    dist = root / "dist"
    index = dist / "index.html"
    if not index.exists():
        res.error = "нет dist/index.html — сначала `npm run build` (без VITE_E2E)"
        return None
    newest_src = max((p.stat().st_mtime for p in (root / "src").rglob("*") if p.is_file()), default=0)
    if index.stat().st_mtime < newest_src:
        res.error = "dist/ старше исходников в src/ — пересоберите `npm run build`"
        return None
    return dist


def check_production_hooks(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-UI-07", "Production-сборка не содержит тестовых хуков")
    dist = _dist(root, res)
    if dist is None:
        return res
    forbidden = _rules()["production_forbidden_strings"]["strings"]
    for js in sorted((dist / "assets").glob("*.js")):
        text = js.read_text(encoding="utf-8", errors="replace")
        for needle in forbidden:
            if needle in text:
                res.add(_rel(root, js), f"содержит «{needle}»")
    return res


def _gzip_kib(p: Path) -> float:
    return len(gzip.compress(p.read_bytes(), compresslevel=9)) / 1024


def check_bundle_budget(root: Path) -> "_common.CheckResult":
    res = _common.CheckResult("CHK-PERF-01", "Бюджет размера production-сборки")
    dist = _dist(root, res)
    if dist is None:
        return res
    budget = _rules()["bundle_budget"]
    html = (dist / "index.html").read_text(encoding="utf-8")
    entry_names = set(re.findall(r'<script[^>]+src="[^"]*/assets/([^"/]+\.js)"', html))
    entry_names |= set(re.findall(r'<link[^>]+rel="modulepreload"[^>]+href="[^"]*/assets/([^"/]+\.js)"', html))
    chunks = sorted((dist / "assets").glob("*.js"))
    entry_kib = sum(_gzip_kib(dist / "assets" / n) for n in entry_names if (dist / "assets" / n).exists())
    if entry_kib > budget["entry_js_gzip_kib_max"]:
        res.add("dist/index.html", f"начальный JS {entry_kib:.1f} KiB gzip > {budget['entry_js_gzip_kib_max']}")
    for js in chunks:
        kib = _gzip_kib(js)
        if kib > budget["any_js_chunk_gzip_kib_max"]:
            res.add(_rel(root, js), f"{kib:.1f} KiB gzip > {budget['any_js_chunk_gzip_kib_max']}")
    css_kib = sum(_gzip_kib(c) for c in (dist / "assets").glob("*.css"))
    if css_kib > budget["css_gzip_kib_max"]:
        res.add("dist/assets/*.css", f"CSS {css_kib:.1f} KiB gzip > {budget['css_gzip_kib_max']}")
    if len(chunks) < budget["require_route_level_splitting_min_chunks"]:
        res.add("dist/assets", f"{len(chunks)} JS-чанк(ов) — нет разделения по маршрутам (нужно ≥ {budget['require_route_level_splitting_min_chunks']})")
    res.metrics = {"entry_js_gzip_kib": round(entry_kib, 1), "js_chunks": len(chunks), "css_gzip_kib": round(css_kib, 1)}
    return res


CHECKS: list[tuple[str, Callable[[Path], "_common.CheckResult"]]] = [
    ("CHK-UI-01", check_colors),
    ("CHK-UI-02", check_inline_styles),
    ("CHK-UI-03", check_size_and_calls),
    ("CHK-UI-04", check_fonts),
    ("CHK-UI-05", check_copy),
    ("CHK-UI-06", check_testids),
    ("CHK-UI-07", check_production_hooks),
    ("CHK-PERF-01", check_bundle_budget),
]

if __name__ == "__main__":
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.cwd()
    ok = True
    for _, fn in CHECKS:
        r = fn(root)
        ok = ok and r.passed
        print(f"== {r.check_id} {'PASS' if r.passed else 'FAIL'} findings={len(r.findings)} {r.metrics}")
        for f in r.findings[:6]:
            print("  ", f)
    sys.exit(0 if ok else 1)
