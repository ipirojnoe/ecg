"""Fixtures and helpers for medical data validation tests."""
from __future__ import annotations

import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "scripts" / "medical"
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

from common import write_json  # noqa: E402


def _atomic_write(path: Path, data: bytes) -> None:
    fd, tmp_name = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.")
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        os.replace(tmp_name, path)
    except BaseException:
        try:
            os.unlink(tmp_name)
        except FileNotFoundError:
            pass
        raise


def make_repo_copy(tmp_path: Path, name: str = "repo") -> Path:
    """Create a fast hardlinked copy of repo artifacts with isolated mutable files."""
    dst = tmp_path / name
    dst.mkdir(parents=True, exist_ok=True)
    # acceptance/spec holds the expert-review terms read by the expert queue (generate_report).
    for rel in ["medical", "public", "tests/reference", "tests/fixtures", "acceptance/spec"]:
        shutil.copytree(ROOT / rel, dst / rel)
    os.symlink(ROOT / ".cache", dst / ".cache")
    for rel in ["LICENSE", "LICENSE-CONTENT.md", "NOTICE.md", ".gitignore", "MEDICAL_REVIEW_REQUIRED.md"]:
        shutil.copy2(ROOT / rel, dst / rel)
    (dst / "medical" / "reports").mkdir(parents=True, exist_ok=True)
    return dst


def mutate_json(root: Path, rel: str, mutator) -> None:
    path = root / rel
    data = json.loads(path.read_text(encoding="utf-8"))
    mutator(data)
    write_json(path, data)


def replace_bytes(root: Path, rel: str, mutate_fn) -> None:
    path = root / rel
    _atomic_write(path, mutate_fn(path.read_bytes()))


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    return make_repo_copy(tmp_path)
