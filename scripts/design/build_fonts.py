#!/usr/bin/env python3
"""Build the bundled web font from the Ubuntu variable font (decision D-38).

Run only to change the character set or the font version; the result is committed. The tools are not
project dependencies, install them into a temporary directory:

    .venv/bin/python -m pip install --target /tmp/fonttools fonttools brotli
    PYTHONPATH=/tmp/fonttools .venv/bin/python scripts/design/build_fonts.py "/path/to/Ubuntu[wdth,wght].ttf"

Source used: package fonts-ubuntu 0.869+git20240321-0ubuntu1. The Ubuntu Font Licence 1.0 requires
a modified version (subset, other format) to be named "Ubuntu derivative X" and to ship with the licence.
"""
from __future__ import annotations

import sys
from io import BytesIO
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "fonts" / "ubuntu-derivative-ecg-trainer.woff2"
FAMILY = "Ubuntu derivative ECG Trainer"
POSTSCRIPT = "UbuntuderivativeECGTrainer"
RANGES = [
    (0x20, 0x7E), (0xA0, 0xFF), (0x400, 0x45F), (0x490, 0x491), (0x2010, 0x2027), (0x2070, 0x208E),
]
SINGLE = [0x394, 0x3BC, 0x2030, 0x2032, 0x2033, 0x2039, 0x203A, 0x20AC, 0x20BD, 0x2116, 0x2122, 0x2212, 0x221A, 0x2248, 0x2260, 0x2264, 0x2265]


def main() -> int:
    font = TTFont(sys.argv[1], recalcTimestamp=False)
    options = subset.Options()
    options.layout_features = ["kern", "mark", "mkmk", "ccmp", "locl", "tnum", "lnum"]
    options.hinting = False
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 7]
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=[c for a, b in RANGES for c in range(a, b + 1)] + SINGLE)
    subsetter.subset(font)
    buffer = BytesIO()
    font.save(buffer)
    buffer.seek(0)
    font = instancer.instantiateVariableFont(TTFont(buffer, recalcTimestamp=False), {"wdth": 100, "wght": (400, 400, 700)})
    version = font["name"].getDebugName(5)
    for record in font["name"].names:
        text = {1: FAMILY, 2: "Regular", 3: f"{version};{POSTSCRIPT}", 4: FAMILY, 6: POSTSCRIPT}.get(record.nameID)
        if text:
            record.string = text
    font.flavor = "woff2"
    OUT.parent.mkdir(parents=True, exist_ok=True)
    font.save(OUT)
    OUT.chmod(0o644)
    print(f"{OUT.relative_to(ROOT)}: {OUT.stat().st_size} bytes, {len(font.getBestCmap())} characters")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
