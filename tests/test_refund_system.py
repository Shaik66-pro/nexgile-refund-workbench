"""Regression and forensic verification tests for the refund workbench."""

from __future__ import annotations

import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.request import Request, urlopen

from checkout.app import ValidationError, create_handler, submit_refund
from ledger.db import get_connection, init_schema, reset_and_seed_synthetic
from ledger.fx import convert_cents_to_usd, to_cents
from ledger.reconcile import reconcile_from_db
from worker.worker_pool import process_queue_with_four_workers


class RefundSystemTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp.name) / "test_ledger.db"
        self.log_path = Path(self.tmp.name) / "workers.log"
        reset_and_seed_synthetic(db_path=self.db_path, include_buggy_baseline=False)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_validation_rejects_invalid_inputs(self) -> None:
        conn = get_connection(self.db_path)
        init_schema(conn)
        try:
            with self.assertRaises(ValidationError):
                submit_refund(conn, {"order_id": "O1", "customer_id": "C1", "amount": "0", "currency": "USD", "idempotency_key": "k1"})
            with self.assertRaises(ValidationError):
                submit_refund(conn, {"order_id": "O1", "customer_id": "C1", "amount": "10.00", "currency": "JPY", "idempotency_key": "k2"})
            with self.assertRaises(ValidationError):
                submit_refund(conn, {"order_id": "O1", "customer_id": "C1", "amount": "10.00", "currency": "USD", "idempotency_key": ""})
        finally:
            conn.close()

    def test_fx_conversion_precision_and_rounding(self) -> None:
        usd_cents, rate = convert_cents_to_usd(to_cents("85.50"), "EUR")
        self.assertEqual(rate, "1.0850")
        # 85.50 * 1.0850 = 92.7675 -> 92.77
        self.assertEqual(usd_cents, 9277)

    def test_idempotent_duplicate_requests_produce_single_payout(self) -> None:
        conn = get_connection(self.db_path)
        init_schema(conn)
        try:
            payload = {
                "order_id": "ORD-100",
                "customer_id": "CUST-100",
                "amount": "49.99",
                "currency": "USD",
                "idempotency_key": "idem-dup-100",
            }
            first, s1 = submit_refund(conn, payload, enforce_idempotency=True)
            second, s2 = submit_refund(conn, payload, enforce_idempotency=True)
            self.assertEqual(s1, 201)
            self.assertEqual(s2, 200)
            self.assertFalse(first["deduplicated"])
            self.assertTrue(second["deduplicated"])
            self.assertEqual(first["refund"]["id"], second["refund"]["id"])
        finally:
            conn.close()

        process_queue_with_four_workers(self.db_path, log_path=self.log_path, safe_mode=True)
        report = reconcile_from_db(self.db_path)
        self.assertEqual(report["provider_tx_count"], 1)
        self.assertEqual(report["ledger_entry_count"], 1)
        self.assertTrue(report["reconciled_clean"])
        self.assertEqual(report["discrepancy_usd"], "0.00")

    def test_timeout_after_charge_safe_mode_recovers_without_duplicate(self) -> None:
        conn = get_connection(self.db_path)
        init_schema(conn)
        try:
            submit_refund(
                conn,
                {
                    "order_id": "ORD-200",
                    "customer_id": "CUST-200",
                    "amount": "250.00",
                    "currency": "USD",
                    "idempotency_key": "idem-timeout-200",
                    "fault_mode": "timeout_after_charge",
                },
                enforce_idempotency=True,
            )
        finally:
            conn.close()

        process_queue_with_four_workers(self.db_path, log_path=self.log_path, safe_mode=True)
        report = reconcile_from_db(self.db_path)
        self.assertEqual(report["provider_tx_count"], 1)
        self.assertEqual(report["ledger_entry_count"], 1)
        self.assertTrue(report["reconciled_clean"])
        self.assertEqual(report["discrepancy_usd"], "0.00")

    def test_four_parallel_workers_batch_safe_mode(self) -> None:
        conn = get_connection(self.db_path)
        init_schema(conn)
        try:
            for idx in range(12):
                submit_refund(
                    conn,
                    {
                        "order_id": f"ORD-{idx}",
                        "customer_id": f"CUST-{idx % 5}",
                        "amount": "19.95",
                        "currency": "EUR" if idx % 2 else "USD",
                        "idempotency_key": f"idem-batch-{idx}",
                        "fault_mode": "transient_fail" if idx % 4 == 0 else "normal",
                    },
                    enforce_idempotency=True,
                )
        finally:
            conn.close()

        summary = process_queue_with_four_workers(self.db_path, log_path=self.log_path, safe_mode=True)
        self.assertEqual(sum(summary["processed_by"].values()), 12)
        report = reconcile_from_db(self.db_path)
        self.assertEqual(report["provider_tx_count"], 12)
        self.assertEqual(report["ledger_entry_count"], 12)
        self.assertTrue(report["reconciled_clean"])

    def test_legacy_buggy_mode_reproduces_and_categorizes_discrepancy(self) -> None:
        conn = get_connection(self.db_path)
        init_schema(conn)
        try:
            submit_refund(
                conn,
                {
                    "order_id": "ORD-BUG-1",
                    "customer_id": "CUST-BUG-1",
                    "amount": "100.00",
                    "currency": "USD",
                    "idempotency_key": "idem-bug-1",
                    "fault_mode": "timeout_after_charge",
                },
                enforce_idempotency=False,
            )
            submit_refund(
                conn,
                {
                    "order_id": "ORD-BUG-2",
                    "customer_id": "CUST-BUG-2",
                    "amount": "50.00",
                    "currency": "USD",
                    "idempotency_key": "idem-bug-2",
                    "fault_mode": "crash_after_charge",
                },
                enforce_idempotency=False,
            )
        finally:
            conn.close()

        process_queue_with_four_workers(self.db_path, log_path=self.log_path, safe_mode=False, worker_count=1)
        report = reconcile_from_db(self.db_path)
        self.assertFalse(report["reconciled_clean"])
        self.assertEqual(report["discrepancy_usd"], "150.00")
        self.assertEqual(report["unexplained_remainder_usd"], "0.00")
        causes = {row["cause"] for row in report["breakdown"]}
        self.assertEqual(causes, {"DUPLICATE_PROVIDER_PAYOUT", "UNRECORDED_PROVIDER_PAYOUT"})

    def test_synthetic_baseline_seed_reconciles_with_zero_unexplained_remainder(self) -> None:
        reset_and_seed_synthetic(db_path=self.db_path, include_buggy_baseline=True)
        report = reconcile_from_db(self.db_path)
        self.assertEqual(report["provider_tx_count"], 5)
        self.assertEqual(report["ledger_entry_count"], 3)
        self.assertEqual(report["unexplained_remainder_usd"], "0.00")
        self.assertEqual(
            report["provider_total_usd_cents"] - report["ledger_total_usd_cents"],
            report["discrepancy_usd_cents"],
        )

    def test_http_server_endpoints(self) -> None:
        server = ThreadingHTTPServer(("127.0.0.1", 0), create_handler(self.db_path))
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with urlopen(f"http://127.0.0.1:{port}/health") as resp:
                self.assertEqual(resp.status, 200)
                self.assertEqual(json.loads(resp.read())["status"], "ok")

            req = Request(
                f"http://127.0.0.1:{port}/api/refunds",
                data=json.dumps(
                    {
                        "order_id": "ORD-HTTP-1",
                        "customer_id": "CUST-HTTP-1",
                        "amount": "33.33",
                        "currency": "USD",
                        "idempotency_key": "idem-http-1",
                        "safe_mode": True,
                    }
                ).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urlopen(req) as resp:
                body = json.loads(resp.read())
                self.assertEqual(resp.status, 201)
                self.assertTrue(body["state"]["reconciliation"]["reconciled_clean"])
        finally:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    unittest.main()
