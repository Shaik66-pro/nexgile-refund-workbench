"""Concurrent load generator with failure injection for the 4-worker refund pipeline."""

from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from checkout.app import submit_refund
from ledger.db import get_connection, init_schema, reset_and_seed_synthetic
from ledger.reconcile import reconcile_from_db
from worker.worker_pool import process_queue_with_four_workers


def run_load_scenario(total_refunds: int = 24, safe_mode: bool = True) -> dict:
    """Enqueue `total_refunds` mixed-currency refunds with failure injection and drain with 4 workers."""
    fault_cycle = ["normal", "slow", "transient_fail", "timeout_after_charge", "crash_after_charge"]
    with tempfile.TemporaryDirectory() as tmp:
        db_path = Path(tmp) / "loadgen.db"
        log_path = Path(tmp) / "loadgen_workers.log"
        reset_and_seed_synthetic(db_path=db_path, include_buggy_baseline=False)

        conn = get_connection(db_path)
        init_schema(conn)
        try:
            for idx in range(total_refunds):
                fault = fault_cycle[idx % len(fault_cycle)]
                currency = ("USD", "EUR", "GBP")[idx % 3]
                payload = {
                    "order_id": f"ORD-LOAD-{idx:04d}",
                    "customer_id": f"CUST-LOAD-{idx % 8:03d}",
                    "amount": f"{25 + (idx % 7) * 15}.50",
                    "currency": currency,
                    "idempotency_key": f"idem-load-{idx:04d}",
                    "fault_mode": fault,
                }
                submit_refund(conn, payload, enforce_idempotency=safe_mode)
                # Also inject duplicate client submissions on every 4th refund
                if idx % 4 == 0:
                    submit_refund(conn, payload, enforce_idempotency=safe_mode)
        finally:
            conn.close()

        worker_summary = process_queue_with_four_workers(
            db_path=db_path,
            log_path=log_path,
            safe_mode=safe_mode,
            worker_count=4,
        )
        reconciliation = reconcile_from_db(db_path)
        return {
            "total_logical_refunds": total_refunds,
            "safe_mode": safe_mode,
            "worker_summary": worker_summary,
            "reconciliation": {
                "provider_tx_count": reconciliation["provider_tx_count"],
                "ledger_entry_count": reconciliation["ledger_entry_count"],
                "provider_total_usd": reconciliation["provider_total_usd"],
                "ledger_total_usd": reconciliation["ledger_total_usd"],
                "discrepancy_usd": reconciliation["discrepancy_usd"],
                "reconciled_clean": reconciliation["reconciled_clean"],
            },
        }


if __name__ == "__main__":
    report = {
        "safe_mode_run": run_load_scenario(total_refunds=24, safe_mode=True),
        "legacy_buggy_run": run_load_scenario(total_refunds=12, safe_mode=False),
    }
    print(json.dumps(report, indent=2))
