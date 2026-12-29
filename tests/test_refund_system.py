"""Regression and forensic verification tests for the refund workbench."""

from __future__ import annotations

import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from checkout.app import IdempotencyConflictError, ValidationError, create_handler, submit_refund
from ledger.audit_db import get_audit_state, query_flagged_transactions, run_live_reconciliation, seed_reconciliation_db
from ledger.db import get_connection, init_schema, reset_and_seed_synthetic
from ledger.fx import convert_cents_to_usd, to_cents
from ledger.reconcile import reconcile_from_db
from loadgen.run_load import run_load_scenario
from scripts.clawback import build_clawback_preview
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
                self.assertEqual(body["refund"]["status"], "SUCCEEDED")
                self.assertTrue(body["state"]["reconciliation"]["reconciled_clean"])
                refund_id = body["refund"]["id"]

            # Reusing same idempotency_key with changed customer details must return 409 Conflict
            conflict_req = Request(
                f"http://127.0.0.1:{port}/api/refunds",
                data=json.dumps(
                    {
                        "order_id": "ORD-HTTP-1",
                        "customer_id": "CUST-CHANGED",
                        "amount": "33.33",
                        "currency": "USD",
                        "idempotency_key": "idem-http-1",
                        "safe_mode": True,
                    }
                ).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with self.assertRaises(HTTPError) as ctx:
                urlopen(conflict_req)
            self.assertEqual(ctx.exception.code, 409)
            ctx.exception.close()

            # Updating existing customer details via PATCH propagates to ledger & settlements
            patch_req = Request(
                f"http://127.0.0.1:{port}/api/refunds/{refund_id}",
                data=json.dumps(
                    {
                        "customer_id": "CUST-HTTP-UPDATED",
                        "order_id": "ORD-HTTP-UPDATED",
                        "reason": "Corrected customer profile",
                        "communication_status": "NOTIFIED",
                    }
                ).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="PATCH",
            )
            with urlopen(patch_req) as resp:
                self.assertEqual(resp.status, 200)
                patched = json.loads(resp.read())
                self.assertEqual(patched["refund"]["customer_id"], "CUST-HTTP-UPDATED")
                self.assertEqual(patched["refund"]["communication_status"], "NOTIFIED")
                self.assertEqual(patched["state"]["ledger_entries"][0]["customer_id"], "CUST-HTTP-UPDATED")
                self.assertEqual(patched["state"]["provider_settlements"][0]["customer_id"], "CUST-HTTP-UPDATED")
        finally:
            server.shutdown()
            server.server_close()

    def test_idempotency_conflict_and_missing_ledger_recovery(self) -> None:
        conn = get_connection(self.db_path)
        init_schema(conn)
        try:
            submit_refund(
                conn,
                {
                    "order_id": "ORD-CONF-1",
                    "customer_id": "CUST-CONF-1",
                    "amount": "45.00",
                    "currency": "USD",
                    "idempotency_key": "idem-conf-1",
                },
                enforce_idempotency=True,
            )
            with self.assertRaises(IdempotencyConflictError):
                submit_refund(
                    conn,
                    {
                        "order_id": "ORD-CONF-1",
                        "customer_id": "CUST-CONF-2",
                        "amount": "45.00",
                        "currency": "USD",
                        "idempotency_key": "idem-conf-1",
                    },
                    enforce_idempotency=True,
                )
        finally:
            conn.close()

        # Verify /api/recover resolves unrecorded payout in baseline
        reset_and_seed_synthetic(db_path=self.db_path, include_buggy_baseline=True)
        server = ThreadingHTTPServer(("127.0.0.1", 0), create_handler(self.db_path))
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            req = Request(
                f"http://127.0.0.1:{port}/api/recover",
                data=json.dumps({"refund_id": "REF-SYN-004", "provider_tx_id": "PTX-SYN-1004"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urlopen(req) as resp:
                self.assertEqual(resp.status, 200)
                body = json.loads(resp.read())
                self.assertTrue(body["recovered"])
                self.assertEqual(body["state"]["reconciliation"]["discrepancy_usd"], "250.00")
                causes = [b["cause"] for b in body["state"]["reconciliation"]["breakdown"]]
                self.assertEqual(causes, ["DUPLICATE_PROVIDER_PAYOUT"])
        finally:
            server.shutdown()
            server.server_close()

    def test_loadgen_under_failures_safe_mode_and_dry_run_clawback(self) -> None:
        safe_result = run_load_scenario(total_refunds=15, safe_mode=True)
        self.assertTrue(safe_result["reconciliation"]["reconciled_clean"])
        self.assertEqual(safe_result["reconciliation"]["discrepancy_usd"], "0.00")
        self.assertEqual(safe_result["reconciliation"]["provider_tx_count"], 15)
        self.assertEqual(safe_result["reconciliation"]["ledger_entry_count"], 15)

        preview = build_clawback_preview()
        self.assertTrue(preview["dry_run_only"])

        legacy_result = run_load_scenario(total_refunds=8, safe_mode=False)
        self.assertFalse(legacy_result["reconciliation"]["reconciled_clean"])
        self.assertGreater(float(legacy_result["reconciliation"]["discrepancy_usd"]), 0.0)

    def test_post_update_fallback_and_reset_endpoint(self) -> None:
        server = ThreadingHTTPServer(("127.0.0.1", 0), create_handler(self.db_path))
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            reset_req = Request(
                f"http://127.0.0.1:{port}/api/reset",
                data=json.dumps({"include_buggy_baseline": True}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urlopen(reset_req) as resp:
                self.assertEqual(resp.status, 200)
                st = json.loads(resp.read())["state"]
                self.assertEqual(st["reconciliation"]["discrepancy_usd"], "428.08")

            upd_req = Request(
                f"http://127.0.0.1:{port}/api/refunds/REF-SYN-001/update",
                data=json.dumps({"customer_id": "CUST-101-V2", "communication_status": "NOTIFIED"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urlopen(upd_req) as resp:
                self.assertEqual(resp.status, 200)
                updated = json.loads(resp.read())
                self.assertEqual(updated["refund"]["customer_id"], "CUST-101-V2")
                self.assertEqual(updated["refund"]["communication_status"], "NOTIFIED")
        finally:
            server.shutdown()
            server.server_close()

    def test_reconciliation_db_exact_4_causes_and_audit_endpoints(self) -> None:
        recon_db = Path(self.tmp.name) / "reconciliation.db"
        seed_reconciliation_db(recon_db, force=True)
        state = get_audit_state(recon_db)
        summary = state["summary"]
        self.assertEqual(summary["provider_settlements_cents"], 147732104)
        self.assertEqual(summary["ledger_posted_cents"], 143610817)
        self.assertEqual(summary["total_gap_cents"], 4121287)
        self.assertEqual(summary["unexplained_cents"], 0)
        self.assertLess(summary["total_flagged_tx"], 100)
        self.assertEqual(summary["total_flagged_tx"], 84)
        self.assertEqual(summary["false_positives_count"], 3070)
        self.assertEqual(summary["wrongly_at_risk_cents"], 89376320)

        by_key = {c["cause_key"]: c for c in state["root_causes"]}
        self.assertEqual((by_key["DOUBLE_REFUND"]["amount_cents"], by_key["DOUBLE_REFUND"]["tx_count"], by_key["DOUBLE_REFUND"]["unique_customers"]), (1684230, 18, 18))
        self.assertEqual((by_key["BLIND_RETRY_CRASH"]["amount_cents"], by_key["BLIND_RETRY_CRASH"]["tx_count"], by_key["BLIND_RETRY_CRASH"]["unique_customers"]), (1451845, 14, 14))
        self.assertEqual((by_key["STALE_FX"]["amount_cents"], by_key["STALE_FX"]["tx_count"], by_key["STALE_FX"]["unique_customers"]), (453195, 44, 39))
        self.assertEqual((by_key["UTC_CUTOFF"]["amount_cents"], by_key["UTC_CUTOFF"]["tx_count"], by_key["UTC_CUTOFF"]["unique_customers"]), (532017, 8, 8))

        q = query_flagged_transactions(recon_db, cause_key="UTC_CUTOFF", limit=50)
        self.assertEqual(q["total"], 8)

        server = ThreadingHTTPServer(("127.0.0.1", 0), create_handler(self.db_path, recon_db))
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with urlopen(f"http://127.0.0.1:{port}/api/audit/state") as resp:
                self.assertEqual(resp.status, 200)
                api_state = json.loads(resp.read())
                self.assertEqual(api_state["summary"]["total_gap_cents"], 4121287)

            run_req = Request(
                f"http://127.0.0.1:{port}/api/audit/run",
                data=json.dumps({"trigger": "dashboard_button"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urlopen(run_req) as resp:
                self.assertEqual(resp.status, 200)
                ran = json.loads(resp.read())
                self.assertEqual(len(ran["runs"]), 2)

            patch_req = Request(
                f"http://127.0.0.1:{port}/api/audit/transactions/TX-DR-0001",
                data=json.dumps({"customer_id": "CUST-DR-UPDATED", "remediation_status": "CONTACTED"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="PATCH",
            )
            with urlopen(patch_req) as resp:
                self.assertEqual(resp.status, 200)
                upd = json.loads(resp.read())
                self.assertEqual(upd["transaction"]["customer_id"], "CUST-DR-UPDATED")
                self.assertEqual(upd["transaction"]["remediation_status"], "CONTACTED")
        finally:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    unittest.main()
