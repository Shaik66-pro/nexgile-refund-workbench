"""CLI script to print the synthetic ledger vs. settlement reconciliation report."""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ledger.db import DEFAULT_DB_PATH, reset_and_seed_synthetic
from ledger.reconcile import reconcile_from_db


def main() -> None:
    if not DEFAULT_DB_PATH.exists():
        reset_and_seed_synthetic(include_buggy_baseline=True)
    report = reconcile_from_db(DEFAULT_DB_PATH)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
