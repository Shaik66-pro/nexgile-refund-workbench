"""Read-only dry-run audit script replacing unsafe automated customer clawbacks.

This script NEVER executes financial actions or modifies customer balances.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ledger.db import DEFAULT_DB_PATH, reset_and_seed_synthetic
from ledger.reconcile import reconcile_from_db


def build_clawback_preview() -> dict:
    """Classify discrepancies into finance-review buckets without modifying state."""
    if not DEFAULT_DB_PATH.exists():
        reset_and_seed_synthetic(include_buggy_baseline=True)
    report = reconcile_from_db(DEFAULT_DB_PATH)
    candidates = [
        d for d in report["discrepancies"] if d["cause"] == "DUPLICATE_PROVIDER_PAYOUT"
    ]
    missing_ledger = [
        d for d in report["discrepancies"] if d["cause"] == "UNRECORDED_PROVIDER_PAYOUT"
    ]
    return {
        "dry_run_only": True,
        "warning": "No customer clawbacks executed. Missing ledger records must NOT be treated as duplicate refunds.",
        "duplicate_payout_candidates_for_review": candidates,
        "unrecorded_valid_payouts_do_not_clawback": missing_ledger,
    }


if __name__ == "__main__":
    print(json.dumps(build_clawback_preview(), indent=2))
