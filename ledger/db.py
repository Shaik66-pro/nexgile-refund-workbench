"""SQLite ledger database schema, connection management, and synthetic seed helpers."""

from __future__ import annotations

import csv
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from ledger.fx import convert_cents_to_usd, load_fx_rates, to_cents

BASE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = BASE_DIR / "data" / "ledger.db"
DEFAULT_FX_PATH = BASE_DIR / "data" / "fx_rates.csv"
DEFAULT_SETTLEMENT_CSV = BASE_DIR / "data" / "settlements" / "synthetic_settlements.csv"


def utc_now() -> str:
    """Return an ISO-8601 UTC timestamp string."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def get_connection(db_path: Path | str = DEFAULT_DB_PATH) -> sqlite3.Connection:
    """Open a SQLite connection configured for safe concurrent worker access."""
    path = Path(db_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=15.0, isolation_level=None, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA busy_timeout=15000;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


def init_schema(conn: sqlite3.Connection) -> None:
    """Create tables if they do not exist."""
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS refund_requests (
            id TEXT PRIMARY KEY,
            order_id TEXT NOT NULL,
            customer_id TEXT NOT NULL,
            amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
            currency TEXT NOT NULL,
            idempotency_key TEXT UNIQUE NOT NULL,
            reason TEXT DEFAULT '',
            fault_mode TEXT DEFAULT 'normal',
            communication_status TEXT NOT NULL DEFAULT 'PENDING',
            status TEXT NOT NULL,
            provider_tx_id TEXT,
            attempt_count INTEGER NOT NULL DEFAULT 0,
            last_error TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS refund_queue (
            queue_id INTEGER PRIMARY KEY AUTOINCREMENT,
            refund_id TEXT NOT NULL,
            status TEXT NOT NULL,
            claimed_by TEXT,
            claimed_at TEXT,
            available_at TEXT NOT NULL,
            FOREIGN KEY (refund_id) REFERENCES refund_requests(id)
        );

        CREATE TABLE IF NOT EXISTS ledger_entries (
            entry_id TEXT PRIMARY KEY,
            refund_id TEXT NOT NULL,
            customer_id TEXT NOT NULL,
            provider_tx_id TEXT NOT NULL,
            amount_cents INTEGER NOT NULL,
            currency TEXT NOT NULL,
            usd_amount_cents INTEGER NOT NULL,
            fx_rate TEXT NOT NULL,
            recorded_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS provider_charges (
            idempotency_key TEXT PRIMARY KEY,
            provider_tx_id TEXT UNIQUE NOT NULL,
            refund_id TEXT NOT NULL,
            customer_id TEXT NOT NULL,
            amount_cents INTEGER NOT NULL,
            currency TEXT NOT NULL,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS provider_settlements (
            settlement_id TEXT PRIMARY KEY,
            provider_tx_id TEXT NOT NULL,
            refund_id TEXT,
            customer_id TEXT NOT NULL,
            amount_cents INTEGER NOT NULL,
            currency TEXT NOT NULL,
            usd_amount_cents INTEGER NOT NULL,
            settled_at TEXT NOT NULL,
            source TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS worker_events (
            event_id INTEGER PRIMARY KEY AUTOINCREMENT,
            worker_id TEXT NOT NULL,
            refund_id TEXT NOT NULL,
            event_type TEXT NOT NULL,
            detail TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        """
    )
    cols = {row["name"] for row in conn.execute("PRAGMA table_info(refund_requests)").fetchall()}
    if "communication_status" not in cols:
        conn.execute("ALTER TABLE refund_requests ADD COLUMN communication_status TEXT NOT NULL DEFAULT 'PENDING'")


def reset_and_seed_synthetic(
    db_path: Path | str = DEFAULT_DB_PATH,
    fx_path: Path = DEFAULT_FX_PATH,
    settlement_csv: Path = DEFAULT_SETTLEMENT_CSV,
    include_buggy_baseline: bool = True,
) -> None:
    """Reset the database and optionally load clearly labeled synthetic baseline fixtures."""
    conn = get_connection(db_path)
    try:
        init_schema(conn)
        conn.executescript(
            """
            DELETE FROM worker_events;
            DELETE FROM refund_queue;
            DELETE FROM ledger_entries;
            DELETE FROM provider_settlements;
            DELETE FROM provider_charges;
            DELETE FROM refund_requests;
            """
        )
        if not include_buggy_baseline or not settlement_csv.exists():
            return

        rates = load_fx_rates(fx_path)
        seed_requests = [
            ("REF-SYN-001", "ORD-SYN-901", "CUST-101", 12000, "USD", "idem-syn-001", "Damaged item", "normal", "SUCCEEDED", "PTX-SYN-1001", 1, None),
            ("REF-SYN-002", "ORD-SYN-902", "CUST-102", 8550, "EUR", "idem-syn-002", "Size mismatch", "normal", "SUCCEEDED", "PTX-SYN-1002", 1, None),
            ("REF-SYN-003", "ORD-SYN-903", "CUST-103", 25000, "USD", "idem-syn-003", "Cancelled order", "timeout_after_charge", "SUCCEEDED", "PTX-SYN-1003A", 2, "Recovered after simulated legacy timeout"),
            ("REF-SYN-004", "ORD-SYN-904", "CUST-104", 14000, "GBP", "idem-syn-004", "Late delivery", "crash_after_charge", "FAILED", None, 1, "Simulated legacy worker crash before ledger write"),
        ]
        now = utc_now()
        conn.execute("BEGIN IMMEDIATE;")
        for req in seed_requests:
            conn.execute(
                """
                INSERT INTO refund_requests
                (id, order_id, customer_id, amount_cents, currency, idempotency_key, reason, fault_mode, status, provider_tx_id, attempt_count, last_error, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (*req, now, now),
            )

        # Ledger entries for REF-SYN-001, REF-SYN-002, REF-SYN-003 (only 1 recorded, while provider settled 2 + 1 unrecorded)
        ledger_seed = [
            ("LED-SYN-001", "REF-SYN-001", "CUST-101", "PTX-SYN-1001", 12000, "USD", "2026-10-15T10:01:02Z"),
            ("LED-SYN-002", "REF-SYN-002", "CUST-102", "PTX-SYN-1002", 8550, "EUR", "2026-10-15T10:05:02Z"),
            ("LED-SYN-003", "REF-SYN-003", "CUST-103", "PTX-SYN-1003A", 25000, "USD", "2026-10-15T10:12:01Z"),
        ]
        for entry_id, refund_id, customer_id, ptx_id, amt_cents, currency, ts in ledger_seed:
            usd_cents, rate_str = convert_cents_to_usd(amt_cents, currency, rates)
            conn.execute(
                """
                INSERT INTO ledger_entries
                (entry_id, refund_id, customer_id, provider_tx_id, amount_cents, currency, usd_amount_cents, fx_rate, recorded_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (entry_id, refund_id, customer_id, ptx_id, amt_cents, currency, usd_cents, rate_str, ts),
            )

        with settlement_csv.open("r", encoding="utf-8", newline="") as handle:
            filtered = (line for line in handle if line.strip() and not line.lstrip().startswith("#"))
            for row in csv.DictReader(filtered):
                amt_cents = to_cents(row["amount"])
                usd_cents, _ = convert_cents_to_usd(amt_cents, row["currency"], rates)
                conn.execute(
                    """
                    INSERT INTO provider_settlements
                    (settlement_id, provider_tx_id, refund_id, customer_id, amount_cents, currency, usd_amount_cents, settled_at, source)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        row["settlement_id"],
                        row["provider_tx_id"],
                        row["refund_id"],
                        row["customer_id"],
                        amt_cents,
                        row["currency"].upper(),
                        usd_cents,
                        row["settled_at"],
                        "synthetic_seed",
                    ),
                )

        conn.execute(
            """
            INSERT INTO worker_events (worker_id, refund_id, event_type, detail, created_at)
            VALUES
              ('worker-1', 'REF-SYN-003', 'PROVIDER_TIMEOUT', 'Synthetic baseline: timeout after provider charge PTX-SYN-1003A; legacy retry produced PTX-SYN-1003B', ?),
              ('worker-2', 'REF-SYN-004', 'WORKER_CRASH', 'Synthetic baseline: worker crashed after provider charge PTX-SYN-1004 before writing ledger', ?)
            """,
            (now, now),
        )
        conn.execute("COMMIT;")
    finally:
        conn.close()
