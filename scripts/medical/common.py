"""Shared utilities for the reproducible ECG data pipeline.

All generated files are written deterministically (sorted keys, LF, UTF-8,
stable layout) so that repeated runs on identical inputs produce identical
bytes and checksums.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import tempfile
from pathlib import Path
from typing import Any, Iterable

ROOT = Path(__file__).resolve().parents[2]
MEDICAL = ROOT / "medical"
PUBLIC_DATA = ROOT / "public" / "data"
CACHE = ROOT / ".cache"
SOURCE_CACHE = CACHE / "sources"
DATASET_CACHE = CACHE / "datasets"
TESTS = ROOT / "tests"
REFERENCE_DIR = TESTS / "reference"
FIXTURES_DIR = TESTS / "fixtures"
REPORTS_DIR = ROOT / "medical" / "reports"

DATE_ACCESS = "2026-12-19"


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def canonical_json_bytes(value: Any) -> bytes:
    return json.dumps(
        value, ensure_ascii=False, sort_keys=True, separators=(",", ":")
    ).encode("utf-8")


def write_json(path: Path, value: Any, *, compact: bool = False) -> None:
    """Write sorted JSON atomically; `compact` drops indentation (browser data under the size budget)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    if compact:
        text = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n"
    else:
        text = json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2) + "\n"
    # Atomic write prevents a half-written artifact after interruption.
    fd, tmp_name = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.")
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(text)
        os.chmod(tmp_name, 0o644)
        os.replace(tmp_name, path)
    except BaseException:
        try:
            os.unlink(tmp_name)
        except FileNotFoundError:
            pass
        raise


def prune_stale(directory: Path, pattern: str, keep: Iterable[str]) -> list[Path]:
    """Delete generated files matching `pattern` whose stem is not in `keep`.

    Builders write one file per current record/module; without this a file of a removed or replaced
    record would survive every rebuild (and be published). Validators reject such orphans too.
    """
    keep_set = set(keep)
    removed = []
    for path in sorted(directory.glob(pattern)):
        if path.is_file() and path.stem not in keep_set:
            path.unlink()
            removed.append(path)
            print(f"removed stale generated file {path}", flush=True)
    return removed


LOCAL_ONLY_KEYS = {"local_cache_path", "raw_sha256", "retrieval_url"}


def sanitize_browser_value(value: Any) -> Any:
    """Recursively strip local-only keys and scrub local-cache path mentions for browser JSON."""
    if isinstance(value, dict):
        return {k: sanitize_browser_value(v) for k, v in value.items() if k not in LOCAL_ONLY_KEYS}
    if isinstance(value, list):
        return [sanitize_browser_value(v) for v in value]
    if isinstance(value, str):
        return (
            value.replace(".cache/sources/local/", "локальный кэш (не распространяется): ")
            .replace("Tsimmerman_Klinicheskaya_elektrokardiografia.pdf", "[local reference removed]")
        )
    return value


def read_json(path: Path) -> Any:
    with path.open(encoding="utf-8") as fh:
        return json.load(fh)


def normalize_text(text: str) -> str:
    """Normalize extracted prose for quote verification.

    Whitespace, soft hyphens, and a small set of typographic characters are
    normalized. Words themselves are never altered.
    """
    text = text.replace("\u00ad", "").replace("\ufb01", "fi").replace("\ufb02", "fl")
    text = text.replace("\u2019", "'").replace("\u2018", "'")
    text = text.replace("\u201c", '"').replace("\u201d", '"')
    text = text.replace("\u2013", "-").replace("\u2014", "-")
    text = text.replace("\u00a0", " ")
    # PDF ligature and soft-hyphen artifacts occasionally split words.
    text = re.sub(r"-\s*\n\s*", "-", text)
    text = re.sub(r"\s+", " ", text)
    return text.strip()


def sample_to_time_ms(sample: int, sampling_frequency_hz: float) -> float:
    """Convert a source sample index to physical milliseconds using the record sampling frequency."""
    if sampling_frequency_hz <= 0:
        raise ValueError("sampling_frequency_hz must be positive")
    return sample * 1000.0 / sampling_frequency_hz


def clean_cell(value: Any) -> str | None:
    if value is None:
        return None
    try:
        import math

        if isinstance(value, float) and math.isnan(value):
            return None
    except Exception:
        pass
    text = str(value).strip().strip('"').strip()
    if text.lower() in {"", "nan", "none", "null"}:
        return None
    return text


def lines(value: Any) -> list[str]:
    text = clean_cell(value)
    if not text:
        return []
    return [part.strip() for part in text.split("\n") if part.strip()]


def seeded_rank(seed: str, item_id: str) -> str:
    """Deterministic pseudo-random ordering key, independent of Python hash seed."""
    return sha256_bytes(f"{seed}:{item_id}".encode("utf-8"))


def sorted_unique(items: Iterable[str]) -> list[str]:
    return sorted(set(items))


def ensure_dirs() -> None:
    for path in [SOURCE_CACHE, DATASET_CACHE, REFERENCE_DIR, FIXTURES_DIR, REPORTS_DIR]:
        path.mkdir(parents=True, exist_ok=True)
