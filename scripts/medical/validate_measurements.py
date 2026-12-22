#!/usr/bin/env python3
import argparse, json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import ROOT
from validation_lib import validate_measurements
parser = argparse.ArgumentParser()
parser.add_argument("--root", default=str(ROOT))
args = parser.parse_args()
res = validate_measurements(Path(args.root))
print(json.dumps(res, ensure_ascii=False, indent=2))
raise SystemExit(0 if res["passed"] else 1)
