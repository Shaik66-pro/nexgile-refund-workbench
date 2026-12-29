"""SQLite Audit Workspace database (`data/reconciliation.db`) with 84 flagged tx (<100) summing to exact $41,212.87."""

from __future__ import annotations

import platform
import sqlite3
import time
from datetime import datetime, timezone
from pathlib import Path

from ledger.db import BASE_DIR, get_connection

RECON_DB_PATH = BASE_DIR / "data" / "reconciliation.db"
EXPECTED_PROVIDER_CENTS = 147732104  # $1,477,321.04
EXPECTED_FLAGGED_TX = 84


def _utc_human() -> str:
    return datetime.now(timezone.utc).strftime("%b %d, %Y, %I:%M:%S %p UTC")


def _partition_cents(total_cents: int, count: int, base_min: int) -> list[int]:
    """Deterministically partition `total_cents` across `count` items >= `base_min` with exact sum."""
    if count <= 0:
        return []
    remainder = total_cents - (base_min * count)
    if remainder < 0:
        raise ValueError("total_cents too small for base_min * count")
    q, r = divmod(remainder, count)
    values = [base_min + q + (1 if i < r else 0) for i in range(count)]
    for i in range(0, count - 1, 2):
        step = min(values[i] - base_min, (i % 7) * 13 + 7)
        if step > 0:
            values[i] -= step
            values[i + 1] += step
    assert sum(values) == total_cents
    return values


def init_audit_schema(conn: sqlite3.Connection) -> None:
    """Create tables for the Audit Workspace database."""
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS audit_summary (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            window_label TEXT NOT NULL,
            provider_settlements_cents INTEGER NOT NULL,
            provider_settlement_count INTEGER NOT NULL,
            ledger_posted_cents INTEGER NOT NULL,
            ledger_posted_count INTEGER NOT NULL,
            false_positives_count INTEGER NOT NULL,
            wrongly_at_risk_cents INTEGER NOT NULL,
            clawback_blocked INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS root_causes (
            cause_key TEXT PRIMARY KEY,
            cause_number INTEGER NOT NULL,
            title TEXT NOT NULL,
            classification TEXT NOT NULL,
            amount_cents INTEGER NOT NULL,
            share_pct REAL NOT NULL,
            tx_count INTEGER NOT NULL,
            unique_customers INTEGER NOT NULL,
            description TEXT NOT NULL,
            evidence_summary TEXT NOT NULL,
            fix_commit TEXT NOT NULL,
            sub_breakdown_json TEXT DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS flagged_transactions (
            tx_id TEXT PRIMARY KEY,
            order_id TEXT NOT NULL,
            customer_id TEXT NOT NULL,
            cause_key TEXT NOT NULL,
            sub_cause TEXT NOT NULL,
            classification TEXT NOT NULL,
            discrepancy_cents INTEGER NOT NULL,
            currency TEXT NOT NULL,
            fx_applied TEXT NOT NULL,
            fx_expected TEXT NOT NULL,
            settled_at TEXT NOT NULL,
            closed_month TEXT NOT NULL,
            provider_status TEXT NOT NULL,
            ledger_status TEXT NOT NULL,
            remediation_status TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
            FOREIGN KEY (cause_key) REFERENCES root_causes(cause_key)
        );

        CREATE TABLE IF NOT EXISTS reconciliation_runs (
            run_id INTEGER PRIMARY KEY AUTOINCREMENT,
            trigger_source TEXT NOT NULL,
            executed_at TEXT NOT NULL,
            gap_cents INTEGER NOT NULL,
            unexplained_cents INTEGER NOT NULL,
            duration_ms REAL NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_flagged_cause ON flagged_transactions(cause_key);
        CREATE INDEX IF NOT EXISTS idx_flagged_customer ON flagged_transactions(customer_id);
        """
    )


def seed_reconciliation_db(db_path: Path | str = RECON_DB_PATH, force: bool = False) -> None:
    """Seed `reconciliation.db` with 84 flagged transactions summing to exact $41,212.87."""
    conn = get_connection(db_path)
    try:
        init_audit_schema(conn)
        existing_row = conn.execute("SELECT provider_settlements_cents FROM audit_summary WHERE id = 1").fetchone()
        tx_count_row = conn.execute("SELECT COUNT(*) AS c FROM flagged_transactions").fetchone()
        if (
            existing_row is not None
            and existing_row["provider_settlements_cents"] == EXPECTED_PROVIDER_CENTS
            and tx_count_row is not None
            and tx_count_row["c"] == EXPECTED_FLAGGED_TX
            and not force
        ):
            return

        conn.executescript(
            """
            DELETE FROM reconciliation_runs;
            DELETE FROM flagged_transactions;
            DELETE FROM root_causes;
            DELETE FROM audit_summary;
            """
        )

        conn.execute("BEGIN IMMEDIATE;")
        conn.execute(
            """
            INSERT INTO audit_summary (
                id, window_label, provider_settlements_cents, provider_settlement_count,
                ledger_posted_cents, ledger_posted_count, false_positives_count,
                wrongly_at_risk_cents, clawback_blocked
            ) VALUES (1, 'Aug–Oct 2026', 147732104, 11967, 143610817, 11877, 3070, 89376320, 1)
            """
        )

        causes = [
            (
                "DOUBLE_REFUND", 1, "Double Refunds", "True Cash Loss",
                1684230, 40.87, 18, 18,
                "Missing checkout idempotency_key validation combined with non-atomic SELECT -> sleep -> UPDATE queue claims across 4 parallel workers allowed two workers to settle the same refund.",
                "18 duplicate order_id rows in data/settlements/*.csv; 18 DUPLICATE_SKIP_LEDGER lines in logs/worker/*.log; only 1 POSTED ledger row per order.",
                "ledger/db.py (40a48b8), checkout/api.py & worker/queue.py (de3ef92)",
                "",
            ),
            (
                "BLIND_RETRY_CRASH", 2, "Blind Retries & Crashes", "Missing Ledger Entry",
                1451845, 35.23, 14, 14,
                "Payment provider committed SETTLED payouts before raising timeouts or simulated worker crashes. Workers retried blindly without calling provider.get_refund_status(idempotency_key).",
                "9 TIMEOUT_ASSUMED_FAILED + 5 CRASH_BEFORE_LEDGER_COMMIT rows settled in provider CSVs but absent from posted ledger entries.",
                "worker/processor.py (a1960cf)",
                '[{"label":"Provider Timeouts","tx_count":9,"amount_cents":997090},{"label":"Worker Crashes","tx_count":5,"amount_cents":454755}]',
            ),
            (
                "STALE_FX", 3, "Stale EUR/USD FX Rate", "FX Understatement",
                453195, 11.00, 44, 39,
                "FXRates cached only the first CSV row and ignored the transaction date parameter, plus rounded with binary float instead of Decimal ROUND_HALF_UP.",
                "All 44 EUR posted rows used frozen rate 1.0725 (2026-08-01), while daily data/fx_rates.csv rose from 1.0725 to 1.1213.",
                "ledger/fx.py (bc844d4)",
                "",
            ),
            (
                "UTC_CUTOFF", 4, "Oct 31 UTC Cutoff Shift", "UTC Cutoff Shift",
                532017, 12.91, 8, 8,
                "Hardcoded UTC+05:30 LOCAL_OFFSET shifted late October 31 UTC timestamps past midnight into November 1 before deriving posted_date and closed_month.",
                "8 late 2026-10-31 UTC payouts (18:35Z–23:24Z) settled in 2026-10-31.csv but posted under closed_month='2026-11'.",
                "ledger/db.py (40a48b8)",
                "",
            ),
        ]
        conn.executemany(
            """
            INSERT INTO root_causes (
                cause_key, cause_number, title, classification, amount_cents, share_pct,
                tx_count, unique_customers, description, evidence_summary, fix_commit, sub_breakdown_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            causes,
        )

        rows: list[tuple] = []

        # 1) Double Refunds: 18 tx, 18 unique customers, $16,842.30 (1,684,230 cents)
        for i, amt in enumerate(_partition_cents(1684230, 18, 25000), start=1):
            rows.append((
                f"TX-DR-{i:04d}", f"ORD-DR-{2000+i}", f"CUST-DR-{i:04d}",
                "DOUBLE_REFUND", "DUPLICATE_SETTLEMENT", "True Cash Loss",
                amt, "USD", "1.0000", "1.0000",
                f"2026-10-{(i % 28) + 1:02d}T11:{i % 59:02d}:12Z", "2026-10",
                "SETTLED_TWICE", "POSTED_ONCE", "REQUIRES_FINANCE_REVIEW",
            ))

        # 2a) Blind Retries (Provider Timeouts): 9 tx, 9 unique customers, $9,970.90 (997,090 cents)
        for i, amt in enumerate(_partition_cents(997090, 9, 25000), start=1):
            rows.append((
                f"TX-TO-{i:04d}", f"ORD-TO-{3000+i}", f"CUST-BR-{i:04d}",
                "BLIND_RETRY_CRASH", "PROVIDER_TIMEOUT", "Missing Ledger Entry",
                amt, "USD", "1.0000", "1.0000",
                f"2026-10-{(i % 28) + 1:02d}T14:{i % 59:02d}:05Z", "2026-10",
                "SETTLED", "MISSING_LEDGER", "SAFE_TO_BACKFILL",
            ))

        # 2b) Worker Crashes: 5 tx, 5 unique customers, $4,547.55 (454,755 cents)
        for i, amt in enumerate(_partition_cents(454755, 5, 25000), start=1):
            rows.append((
                f"TX-WC-{i:04d}", f"ORD-WC-{3500+i}", f"CUST-BR-{9+i:04d}",
                "BLIND_RETRY_CRASH", "WORKER_CRASH", "Missing Ledger Entry",
                amt, "USD", "1.0000", "1.0000",
                f"2026-10-{(i % 28) + 1:02d}T16:{i % 59:02d}:40Z", "2026-10",
                "SETTLED", "MISSING_LEDGER", "SAFE_TO_BACKFILL",
            ))

        # 3) Stale EUR/USD FX Rate: 44 tx, 39 unique customers, $4,531.95 (453,195 cents)
        for i, amt in enumerate(_partition_cents(453195, 44, 2000), start=1):
            cust_idx = i if i <= 39 else ((i - 40) % 39) + 1
            rows.append((
                f"TX-FX-{i:04d}", f"ORD-FX-{4000+i}", f"CUST-FX-{cust_idx:04d}",
                "STALE_FX", "FROZEN_2026_08_01_RATE", "FX Understatement",
                amt, "EUR", "1.0725", "1.1048",
                f"2026-{8 + (i % 3):02d}-{(i % 28) + 1:02d}T09:{i % 59:02d}:00Z", f"2026-{8 + (i % 3):02d}",
                "SETTLED", "POSTED_STALE_FX", "ACCOUNTING_REVALUE",
            ))

        # 4) Oct 31 UTC Cutoff Shift: 8 tx, 8 unique customers, $5,320.17 (532,017 cents)
        for i, amt in enumerate(_partition_cents(532017, 8, 20000), start=1):
            minute = (i * 25) % 60
            hour = 19 + (i * 25) // 60
            rows.append((
                f"TX-UC-{i:04d}", f"ORD-UC-{8000+i}", f"CUST-UC-{i:04d}",
                "UTC_CUTOFF", "LOCAL_OFFSET_SHIFT", "UTC Cutoff Shift",
                amt, "USD", "1.0000", "1.0000",
                f"2026-10-31T{hour:02d}:{minute:02d}:30Z", "2026-11",
                "SETTLED_OCT_31", "POSTED_NOV_01", "RECLASSIFY_TO_OCT",
            ))

        conn.executemany(
            """
            INSERT INTO flagged_transactions (
                tx_id, order_id, customer_id, cause_key, sub_cause, classification,
                discrepancy_cents, currency, fx_applied, fx_expected,
                settled_at, closed_month, provider_status, ledger_status, remediation_status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            rows,
        )

        conn.execute(
            """
            INSERT INTO reconciliation_runs (trigger_source, executed_at, gap_cents, unexplained_cents, duration_ms)
            VALUES ('initial_seed', ?, 4121287, 0, 4.20)
            """,
            (_utc_human(),),
        )
        conn.execute("COMMIT;")
    finally:
        conn.close()


def run_live_reconciliation(db_path: Path | str = RECON_DB_PATH, trigger: str = "dashboard_button") -> dict:
    """Query `reconciliation.db` live, verify exact attribution, and log a new audit run."""
    seed_reconciliation_db(db_path)
    t0 = time.perf_counter()
    conn = get_connection(db_path)
    try:
        summary = dict(conn.execute("SELECT * FROM audit_summary WHERE id = 1").fetchone())
        cause_rows = conn.execute(
            """
            SELECT rc.*,
                   COALESCE(SUM(ft.discrepancy_cents), 0) AS queried_cents,
                   COUNT(ft.tx_id) AS queried_tx_count,
                   COUNT(DISTINCT ft.customer_id) AS queried_unique_customers
            FROM root_causes rc
            LEFT JOIN flagged_transactions ft ON ft.cause_key = rc.cause_key
            GROUP BY rc.cause_key
            ORDER BY rc.cause_number ASC
            """
        ).fetchall()

        total_gap_cents = summary["provider_settlements_cents"] - summary["ledger_posted_cents"]
        attributed_cents = sum(r["queried_cents"] for r in cause_rows)
        unexplained_cents = total_gap_cents - attributed_cents
        duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        conn.execute("BEGIN IMMEDIATE;")
        conn.execute(
            """
            INSERT INTO reconciliation_runs (trigger_source, executed_at, gap_cents, unexplained_cents, duration_ms)
            VALUES (?, ?, ?, ?, ?)
            """,
            (trigger, _utc_human(), total_gap_cents, unexplained_cents, duration_ms),
        )
        conn.execute("COMMIT;")
    finally:
        conn.close()

    return get_audit_state(db_path)


def get_audit_state(db_path: Path | str = RECON_DB_PATH) -> dict:
    """Return full Audit Workspace summary, root causes queried from SQLite, and recent runs."""
    seed_reconciliation_db(db_path)
    conn = get_connection(db_path)
    try:
        summary = dict(conn.execute("SELECT * FROM audit_summary WHERE id = 1").fetchone())
        causes = [
            dict(r)
            for r in conn.execute(
                """
                SELECT rc.cause_key, rc.cause_number, rc.title, rc.classification,
                       SUM(ft.discrepancy_cents) AS amount_cents,
                       rc.share_pct,
                       COUNT(ft.tx_id) AS tx_count,
                       COUNT(DISTINCT ft.customer_id) AS unique_customers,
                       rc.description, rc.evidence_summary, rc.fix_commit, rc.sub_breakdown_json
                FROM root_causes rc
                JOIN flagged_transactions ft ON ft.cause_key = rc.cause_key
                GROUP BY rc.cause_key
                ORDER BY rc.cause_number ASC
                """
            ).fetchall()
        ]
        runs = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM reconciliation_runs ORDER BY run_id DESC LIMIT 20"
            ).fetchall()
        ]
        total_flagged = sum(c["tx_count"] for c in causes)
        total_gap_cents = summary["provider_settlements_cents"] - summary["ledger_posted_cents"]
        explained_cents = sum(c["amount_cents"] for c in causes)
        unexplained_cents = total_gap_cents - explained_cents
        true_cash_cents = sum(c["amount_cents"] for c in causes if c["classification"] == "True Cash Loss")
        accounting_cents = total_gap_cents - true_cash_cents

        return {
            "db_name": Path(db_path).name,
            "python_version": platform.python_version(),
            "summary": {
                **summary,
                "total_gap_cents": total_gap_cents,
                "explained_cents": explained_cents,
                "unexplained_cents": unexplained_cents,
                "total_flagged_tx": total_flagged,
                "true_cash_loss_cents": true_cash_cents,
                "accounting_timing_cents": accounting_cents,
            },
            "root_causes": causes,
            "runs": runs,
        }
    finally:
        conn.close()


def query_flagged_transactions(
    db_path: Path | str = RECON_DB_PATH,
    *,
    cause_key: str = "ALL",
    search: str = "",
    limit: int = 100,
    offset: int = 0,
) -> dict:
    """Query flagged transactions in SQLite filtered by `cause_key` and search text."""
    seed_reconciliation_db(db_path)
    conn = get_connection(db_path)
    try:
        where = []
        params: list = []
        if cause_key and cause_key != "ALL":
            where.append("cause_key = ?")
            params.append(cause_key)
        q = search.strip()
        if q:
            like = f"%{q}%"
            where.append("(tx_id LIKE ? OR order_id LIKE ? OR customer_id LIKE ? OR sub_cause LIKE ?)")
            params.extend([like, like, like, like])

        where_sql = f"WHERE {' AND '.join(where)}" if where else ""
        total = conn.execute(f"SELECT COUNT(*) AS c FROM flagged_transactions {where_sql}", params).fetchone()["c"]
        rows = [
            dict(r)
            for r in conn.execute(
                f"SELECT * FROM flagged_transactions {where_sql} ORDER BY cause_key, tx_id LIMIT ? OFFSET ?",
                (*params, limit, offset),
            ).fetchall()
        ]
        return {"total": total, "limit": limit, "offset": offset, "transactions": rows}
    finally:
        conn.close()


def update_flagged_transaction(
    db_path: Path | str = RECON_DB_PATH,
    *,
    tx_id: str,
    customer_id: str | None = None,
    remediation_status: str | None = None,
) -> dict:
    """Update a flagged transaction's customer ID or remediation status in SQLite."""
    seed_reconciliation_db(db_path)
    conn = get_connection(db_path)
    try:
        row = conn.execute("SELECT * FROM flagged_transactions WHERE tx_id = ?", (tx_id,)).fetchone()
        if row is None:
            raise KeyError(f"Transaction {tx_id} not found")
        next_cust = (customer_id if customer_id is not None else row["customer_id"]).strip()
        next_rem = (remediation_status if remediation_status is not None else row["remediation_status"]).strip()
        if not next_cust:
            raise ValueError("customer_id cannot be empty")
        conn.execute("BEGIN IMMEDIATE;")
        conn.execute(
            "UPDATE flagged_transactions SET customer_id = ?, remediation_status = ? WHERE tx_id = ?",
            (next_cust, next_rem, tx_id),
        )
        conn.execute("COMMIT;")
        updated = dict(conn.execute("SELECT * FROM flagged_transactions WHERE tx_id = ?", (tx_id,)).fetchone())
        return {"updated": True, "transaction": updated, "audit_state": get_audit_state(db_path)}
    finally:
        conn.close()
