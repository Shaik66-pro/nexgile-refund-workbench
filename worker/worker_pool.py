"""Four-worker parallel refund processor supporting safe and legacy-buggy simulation modes."""

from __future__ import annotations

import logging
import sqlite3
import threading
import time
import uuid
from pathlib import Path

from ledger.db import BASE_DIR, DEFAULT_DB_PATH, DEFAULT_FX_PATH, get_connection, utc_now
from ledger.fx import convert_cents_to_usd, load_fx_rates
from provider_sim.simulator import (
    ProviderDeclinedError,
    ProviderTimeoutError,
    ProviderTransientError,
    process_refund_at_provider,
)

DEFAULT_LOG_PATH = BASE_DIR / "logs" / "worker" / "workers.log"


def _get_logger(log_path: Path) -> tuple[logging.Logger, logging.Handler]:
    log_path.parent.mkdir(parents=True, exist_ok=True)
    logger = logging.getLogger(f"nexgile.worker.{log_path}.{threading.get_ident()}")
    logger.setLevel(logging.INFO)
    logger.propagate = False
    handler = logging.FileHandler(log_path, encoding="utf-8")
    handler.setFormatter(logging.Formatter("%(asctime)s [%(levelname)s] %(message)s"))
    logger.addHandler(handler)
    return logger, handler


def _record_event(conn: sqlite3.Connection, logger: logging.Logger, worker_id: str, refund_id: str, event_type: str, detail: str) -> None:
    logger.info("%s refund=%s event=%s %s", worker_id, refund_id, event_type, detail)
    conn.execute(
        "INSERT INTO worker_events (worker_id, refund_id, event_type, detail, created_at) VALUES (?, ?, ?, ?, ?)",
        (worker_id, refund_id, event_type, detail, utc_now()),
    )


def _claim_next_item(conn: sqlite3.Connection, worker_id: str, safe_mode: bool) -> sqlite3.Row | None:
    """Claim one PENDING queue item.

    In `safe_mode=True`, uses `BEGIN IMMEDIATE` so at most one worker claims any item.
    In `safe_mode=False`, reads before updating to reproduce the classic concurrent double-claim race.
    """
    now = utc_now()
    if safe_mode:
        conn.execute("BEGIN IMMEDIATE;")
        try:
            row = conn.execute(
                """
                SELECT q.queue_id, r.*
                FROM refund_queue q
                JOIN refund_requests r ON r.id = q.refund_id
                WHERE q.status = 'PENDING'
                ORDER BY q.queue_id ASC
                LIMIT 1
                """
            ).fetchone()
            if row is None:
                conn.execute("COMMIT;")
                return None
            updated = conn.execute(
                "UPDATE refund_queue SET status = 'CLAIMED', claimed_by = ?, claimed_at = ? WHERE queue_id = ? AND status = 'PENDING'",
                (worker_id, now, row["queue_id"]),
            ).rowcount
            conn.execute("COMMIT;")
            return row if updated == 1 else None
        except Exception:
            conn.execute("ROLLBACK;")
            raise

    # Legacy race-prone claim (for fault demonstration only)
    row = conn.execute(
        """
        SELECT q.queue_id, r.*
        FROM refund_queue q
        JOIN refund_requests r ON r.id = q.refund_id
        WHERE q.status = 'PENDING'
        ORDER BY q.queue_id ASC
        LIMIT 1
        """
    ).fetchone()
    if row is None:
        return None
    time.sleep(0.02)
    conn.execute(
        "UPDATE refund_queue SET status = 'CLAIMED', claimed_by = ?, claimed_at = ? WHERE queue_id = ?",
        (worker_id, now, row["queue_id"]),
    )
    return row


def _write_ledger_if_missing(
    conn: sqlite3.Connection,
    *,
    refund_id: str,
    customer_id: str,
    provider_tx_id: str,
    amount_cents: int,
    currency: str,
    rates: dict,
    safe_mode: bool,
) -> bool:
    """Insert a ledger row atomically and mark the refund SUCCEEDED."""
    usd_cents, rate_str = convert_cents_to_usd(amount_cents, currency, rates)
    now = utc_now()
    conn.execute("BEGIN IMMEDIATE;")
    try:
        if safe_mode:
            exists = conn.execute(
                "SELECT 1 FROM ledger_entries WHERE provider_tx_id = ? OR refund_id = ?",
                (provider_tx_id, refund_id),
            ).fetchone()
            if exists is not None:
                conn.execute(
                    "UPDATE refund_requests SET status = 'SUCCEEDED', provider_tx_id = ?, updated_at = ? WHERE id = ?",
                    (provider_tx_id, now, refund_id),
                )
                conn.execute("COMMIT;")
                return False

        conn.execute(
            """
            INSERT INTO ledger_entries
            (entry_id, refund_id, customer_id, provider_tx_id, amount_cents, currency, usd_amount_cents, fx_rate, recorded_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (f"LED-{uuid.uuid4().hex[:10].upper()}", refund_id, customer_id, provider_tx_id, amount_cents, currency, usd_cents, rate_str, now),
        )
        conn.execute(
            "UPDATE refund_requests SET status = 'SUCCEEDED', provider_tx_id = ?, last_error = NULL, updated_at = ? WHERE id = ?",
            (provider_tx_id, now, refund_id),
        )
        conn.execute("COMMIT;")
        return True
    except Exception:
        conn.execute("ROLLBACK;")
        raise


def _process_single_item(
    conn: sqlite3.Connection,
    logger: logging.Logger,
    worker_id: str,
    item: sqlite3.Row,
    rates: dict,
    *,
    safe_mode: bool,
    max_attempts: int = 3,
) -> None:
    refund_id = item["id"]
    if safe_mode:
        latest = conn.execute(
            "SELECT status, provider_tx_id FROM refund_requests WHERE id = ?",
            (refund_id,),
        ).fetchone()
        if latest and latest["status"] == "SUCCEEDED" and latest["provider_tx_id"]:
            _record_event(conn, logger, worker_id, refund_id, "SKIPPED_ALREADY_SUCCEEDED", f"Already paid via {latest['provider_tx_id']}")
            conn.execute("UPDATE refund_queue SET status = 'DONE' WHERE queue_id = ?", (item["queue_id"],))
            return

    _record_event(conn, logger, worker_id, refund_id, "CLAIMED", f"fault_mode={item['fault_mode']} safe_mode={safe_mode}")
    conn.execute("UPDATE refund_requests SET status = 'PROCESSING', updated_at = ? WHERE id = ?", (utc_now(), refund_id))

    for attempt in range(1, max_attempts + 1):
        conn.execute("UPDATE refund_requests SET attempt_count = attempt_count + 1, updated_at = ? WHERE id = ?", (utc_now(), refund_id))
        try:
            result = process_refund_at_provider(
                conn,
                refund_id=refund_id,
                customer_id=item["customer_id"],
                amount_cents=item["amount_cents"],
                currency=item["currency"],
                idempotency_key=item["idempotency_key"],
                fault_mode=item["fault_mode"],
                attempt=attempt,
                enforce_idempotency=safe_mode,
                rates=rates,
            )
            ptx = result["provider_tx_id"]
            if item["fault_mode"] == "crash_after_charge" and not safe_mode:
                _record_event(conn, logger, worker_id, refund_id, "WORKER_CRASH_SIMULATED", f"Crashed after provider charge {ptx} before ledger write")
                conn.execute(
                    "UPDATE refund_requests SET status = 'FAILED', last_error = ?, updated_at = ? WHERE id = ?",
                    (f"Simulated crash after provider payout {ptx}", utc_now(), refund_id),
                )
                conn.execute("UPDATE refund_queue SET status = 'DEAD_LETTER' WHERE queue_id = ?", (item["queue_id"],))
                return

            if result["idempotent_replay"]:
                _record_event(conn, logger, worker_id, refund_id, "IDEMPOTENT_RECOVERY", f"Recovered existing provider tx {ptx} on attempt {attempt}")

            _write_ledger_if_missing(
                conn,
                refund_id=refund_id,
                customer_id=item["customer_id"],
                provider_tx_id=ptx,
                amount_cents=item["amount_cents"],
                currency=item["currency"],
                rates=rates,
                safe_mode=safe_mode,
            )
            _record_event(conn, logger, worker_id, refund_id, "LEDGER_RECORDED", f"Recorded {ptx} on attempt {attempt}")
            conn.execute("UPDATE refund_queue SET status = 'DONE' WHERE queue_id = ?", (item["queue_id"],))
            return

        except (ProviderTimeoutError, ProviderTransientError) as exc:
            _record_event(conn, logger, worker_id, refund_id, "RETRYABLE_ERROR", f"attempt={attempt} err={exc}")
            conn.execute("UPDATE refund_requests SET last_error = ?, updated_at = ? WHERE id = ?", (str(exc), utc_now(), refund_id))
            if attempt == max_attempts:
                conn.execute("UPDATE refund_requests SET status = 'FAILED', updated_at = ? WHERE id = ?", (utc_now(), refund_id))
                conn.execute("UPDATE refund_queue SET status = 'DEAD_LETTER' WHERE queue_id = ?", (item["queue_id"],))
                return
            time.sleep(0.02)

        except ProviderDeclinedError as exc:
            _record_event(conn, logger, worker_id, refund_id, "PROVIDER_DECLINED", str(exc))
            conn.execute("UPDATE refund_requests SET status = 'FAILED', last_error = ?, updated_at = ? WHERE id = ?", (str(exc), utc_now(), refund_id))
            conn.execute("UPDATE refund_queue SET status = 'DEAD_LETTER' WHERE queue_id = ?", (item["queue_id"],))
            return


def process_queue_with_four_workers(
    db_path: Path | str = DEFAULT_DB_PATH,
    *,
    fx_path: Path = DEFAULT_FX_PATH,
    log_path: Path = DEFAULT_LOG_PATH,
    safe_mode: bool = True,
    worker_count: int = 4,
) -> dict:
    """Drain all PENDING items from `refund_queue` using 4 concurrent worker threads."""
    rates = load_fx_rates(fx_path)
    logger, handler = _get_logger(log_path)
    processed_by: dict[str, int] = {f"worker-{i}": 0 for i in range(1, worker_count + 1)}
    lock = threading.Lock()

    def worker_loop(worker_id: str) -> None:
        conn = get_connection(db_path)
        try:
            while True:
                item = _claim_next_item(conn, worker_id, safe_mode=safe_mode)
                if item is None:
                    break
                _process_single_item(conn, logger, worker_id, item, rates, safe_mode=safe_mode)
                with lock:
                    processed_by[worker_id] += 1
        finally:
            conn.close()

    threads = [
        threading.Thread(target=worker_loop, args=(f"worker-{i}",), daemon=True)
        for i in range(1, worker_count + 1)
    ]
    try:
        for t in threads:
            t.start()
        for t in threads:
            t.join(timeout=30.0)
    finally:
        logger.removeHandler(handler)
        handler.close()

    return {"worker_count": worker_count, "safe_mode": safe_mode, "processed_by": processed_by}
