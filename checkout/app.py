"""Checkout API server and refund validation/enqueueing logic."""

from __future__ import annotations

import argparse
import json
import sqlite3
import uuid
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

from ledger.db import BASE_DIR, DEFAULT_DB_PATH, DEFAULT_FX_PATH, get_connection, init_schema, reset_and_seed_synthetic, utc_now
from ledger.fx import load_fx_rates, to_cents
from ledger.reconcile import reconcile_from_db
from worker.worker_pool import DEFAULT_LOG_PATH, process_queue_with_four_workers

VALID_CURRENCIES = {"USD", "EUR", "GBP"}
VALID_FAULT_MODES = {"normal", "slow", "transient_fail", "timeout_after_charge", "crash_after_charge", "force_fail"}
UI_DIR = BASE_DIR / "docs"


class ValidationError(ValueError):
    """Raised when a refund request fails Checkout API validation."""


def validate_refund_payload(payload: dict) -> dict:
    """Validate and normalize an incoming refund request payload."""
    if not isinstance(payload, dict):
        raise ValidationError("JSON object body is required")

    order_id = str(payload.get("order_id") or "").strip()
    customer_id = str(payload.get("customer_id") or "").strip()
    idempotency_key = str(payload.get("idempotency_key") or "").strip()
    currency = str(payload.get("currency") or "USD").strip().upper()
    reason = str(payload.get("reason") or "Customer refund").strip()[:200]
    fault_mode = str(payload.get("fault_mode") or "normal").strip()

    if not order_id:
        raise ValidationError("order_id is required")
    if not customer_id:
        raise ValidationError("customer_id is required")
    if not idempotency_key:
        raise ValidationError("idempotency_key is required")
    if currency not in VALID_CURRENCIES:
        raise ValidationError(f"Unsupported currency '{currency}'. Allowed: {sorted(VALID_CURRENCIES)}")
    if fault_mode not in VALID_FAULT_MODES:
        raise ValidationError(f"Unsupported fault_mode '{fault_mode}'")

    raw_amount = payload.get("amount")
    if raw_amount is None or str(raw_amount).strip() == "":
        raise ValidationError("amount is required")
    try:
        amount_cents = to_cents(raw_amount)
    except Exception as exc:
        raise ValidationError(f"Invalid amount '{raw_amount}'") from exc
    if amount_cents <= 0:
        raise ValidationError("amount must be greater than 0")

    return {
        "order_id": order_id,
        "customer_id": customer_id,
        "amount_cents": amount_cents,
        "currency": currency,
        "idempotency_key": idempotency_key,
        "reason": reason,
        "fault_mode": fault_mode,
    }


def submit_refund(
    conn: sqlite3.Connection,
    payload: dict,
    *,
    enforce_idempotency: bool = True,
    duplicate_queue_bug: bool = False,
) -> tuple[dict, int]:
    """Validate and enqueue a refund request.

    In `enforce_idempotency=True`, duplicate requests with the same `idempotency_key`
    return the existing refund record without enqueueing a duplicate payout.
    """
    cleaned = validate_refund_payload(payload)
    now = utc_now()

    if enforce_idempotency:
        existing = conn.execute(
            "SELECT * FROM refund_requests WHERE idempotency_key = ?",
            (cleaned["idempotency_key"],),
        ).fetchone()
        if existing is not None:
            return {"refund": dict(existing), "deduplicated": True}, HTTPStatus.OK

    refund_id = f"REF-{uuid.uuid4().hex[:8].upper()}"
    idem_key = cleaned["idempotency_key"] if enforce_idempotency else f"{cleaned['idempotency_key']}#{uuid.uuid4().hex[:4]}"

    conn.execute("BEGIN IMMEDIATE;")
    try:
        conn.execute(
            """
            INSERT INTO refund_requests
            (id, order_id, customer_id, amount_cents, currency, idempotency_key, reason, fault_mode, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'QUEUED', ?, ?)
            """,
            (
                refund_id,
                cleaned["order_id"],
                cleaned["customer_id"],
                cleaned["amount_cents"],
                cleaned["currency"],
                idem_key,
                cleaned["reason"],
                cleaned["fault_mode"],
                now,
                now,
            ),
        )
        conn.execute(
            "INSERT INTO refund_queue (refund_id, status, available_at) VALUES (?, 'PENDING', ?)",
            (refund_id, now),
        )
        if duplicate_queue_bug:
            conn.execute(
                "INSERT INTO refund_queue (refund_id, status, available_at) VALUES (?, 'PENDING', ?)",
                (refund_id, now),
            )
        conn.execute("COMMIT;")
    except sqlite3.IntegrityError:
        conn.execute("ROLLBACK;")
        existing = conn.execute(
            "SELECT * FROM refund_requests WHERE idempotency_key = ?",
            (cleaned["idempotency_key"],),
        ).fetchone()
        if existing is not None:
            return {"refund": dict(existing), "deduplicated": True}, HTTPStatus.OK
        raise
    except Exception:
        conn.execute("ROLLBACK;")
        raise

    created = dict(conn.execute("SELECT * FROM refund_requests WHERE id = ?", (refund_id,)).fetchone())
    return {"refund": created, "deduplicated": False}, HTTPStatus.CREATED


def get_system_state(db_path: Path | str = DEFAULT_DB_PATH) -> dict:
    """Return full current state across requests, queue, ledger, settlements, events, and reconciliation."""
    conn = get_connection(db_path)
    try:
        init_schema(conn)
        requests = [dict(r) for r in conn.execute("SELECT * FROM refund_requests ORDER BY created_at DESC, id DESC").fetchall()]
        queue = [dict(r) for r in conn.execute("SELECT * FROM refund_queue ORDER BY queue_id DESC").fetchall()]
        ledger = [dict(r) for r in conn.execute("SELECT * FROM ledger_entries ORDER BY recorded_at DESC, entry_id DESC").fetchall()]
        settlements = [dict(r) for r in conn.execute("SELECT * FROM provider_settlements ORDER BY settled_at DESC, settlement_id DESC").fetchall()]
        events = [dict(r) for r in conn.execute("SELECT * FROM worker_events ORDER BY event_id DESC LIMIT 60").fetchall()]
        rates = {k: str(v) for k, v in load_fx_rates(DEFAULT_FX_PATH).items()}
        return {
            "mode": "local_python_backend",
            "synthetic_disclaimer": "Synthetic test workbench data — not Nexgile production data.",
            "fx_rates": rates,
            "requests": requests,
            "queue": queue,
            "ledger_entries": ledger,
            "provider_settlements": settlements,
            "worker_events": events,
            "reconciliation": reconcile_from_db(db_path),
        }
    finally:
        conn.close()


def create_handler(db_path: Path | str = DEFAULT_DB_PATH):
    """Build an HTTP request handler bound to `db_path`."""

    class WorkbenchHandler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args) -> None:
            return

        def _send_json(self, status: int, body: dict) -> None:
            raw = json.dumps(body, indent=2).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def _read_json(self) -> dict:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            return json.loads(raw.decode("utf-8"))

        def do_GET(self) -> None:
            parsed = urlparse(self.path)
            if parsed.path == "/health":
                self._send_json(HTTPStatus.OK, {"status": "ok", "backend": "python-sqlite"})
                return
            if parsed.path == "/api/state":
                self._send_json(HTTPStatus.OK, get_system_state(db_path))
                return
            if parsed.path == "/api/reconcile":
                self._send_json(HTTPStatus.OK, reconcile_from_db(db_path))
                return

            rel = "index.html" if parsed.path in ("/", "") else parsed.path.lstrip("/")
            target = (UI_DIR / rel).resolve()
            if not str(target).startswith(str(UI_DIR.resolve())) or not target.is_file():
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})
                return

            ctype = "text/html; charset=utf-8"
            if target.suffix == ".css":
                ctype = "text/css; charset=utf-8"
            elif target.suffix == ".js":
                ctype = "application/javascript; charset=utf-8"
            data = target.read_bytes()
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_POST(self) -> None:
            parsed = urlparse(self.path)
            try:
                body = self._read_json()
            except Exception:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid JSON payload"})
                return

            if parsed.path == "/api/refunds":
                safe_mode = bool(body.get("safe_mode", True))
                process_now = bool(body.get("process_now", True))
                conn = get_connection(db_path)
                try:
                    init_schema(conn)
                    res, status = submit_refund(
                        conn,
                        body,
                        enforce_idempotency=safe_mode,
                        duplicate_queue_bug=bool(body.get("duplicate_queue_bug", False) and not safe_mode),
                    )
                except ValidationError as exc:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                    return
                finally:
                    conn.close()

                worker_summary = None
                if process_now:
                    worker_summary = process_queue_with_four_workers(db_path, safe_mode=safe_mode, log_path=DEFAULT_LOG_PATH)
                self._send_json(status, {**res, "worker_summary": worker_summary, "state": get_system_state(db_path)})
                return

            if parsed.path == "/api/process-queue":
                safe_mode = bool(body.get("safe_mode", True))
                summary = process_queue_with_four_workers(db_path, safe_mode=safe_mode, log_path=DEFAULT_LOG_PATH)
                self._send_json(HTTPStatus.OK, {"worker_summary": summary, "state": get_system_state(db_path)})
                return

            if parsed.path == "/api/reset":
                include_baseline = bool(body.get("include_buggy_baseline", True))
                reset_and_seed_synthetic(db_path=db_path, include_buggy_baseline=include_baseline)
                self._send_json(HTTPStatus.OK, {"reset": True, "state": get_system_state(db_path)})
                return

            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Endpoint not found"})

    return WorkbenchHandler


def run_server(host: str = "127.0.0.1", port: int = 8080, db_path: Path | str = DEFAULT_DB_PATH) -> None:
    """Start the local Checkout API & Workbench HTTP server."""
    if not Path(db_path).exists():
        reset_and_seed_synthetic(db_path=db_path, include_buggy_baseline=True)
    else:
        conn = get_connection(db_path)
        init_schema(conn)
        conn.close()

    server = ThreadingHTTPServer((host, port), create_handler(db_path))
    print(f"Nexgile Refund Test Workbench running at http://{host}:{port}/")
    server.serve_forever()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run Nexgile Refund Test Workbench server")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8080)
    parser.add_argument("--db", default=str(DEFAULT_DB_PATH))
    args = parser.parse_args()
    run_server(host=args.host, port=args.port, db_path=args.db)
