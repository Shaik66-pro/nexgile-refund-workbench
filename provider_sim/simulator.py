"""Simulated Payment Provider supporting deterministic fault injection and idempotency."""

from __future__ import annotations

import sqlite3
import time
import uuid
from decimal import Decimal

from ledger.db import utc_now
from ledger.fx import convert_cents_to_usd


class ProviderTimeoutError(TimeoutError):
    """Raised when the provider times out (possibly after committing a payout)."""


class ProviderTransientError(RuntimeError):
    """Raised on transient provider 503 unavailability."""


class ProviderDeclinedError(ValueError):
    """Raised on non-retryable validation or decline from provider."""


def process_refund_at_provider(
    conn: sqlite3.Connection,
    *,
    refund_id: str,
    customer_id: str,
    amount_cents: int,
    currency: str,
    idempotency_key: str,
    fault_mode: str = "normal",
    attempt: int = 1,
    enforce_idempotency: bool = True,
    rates: dict[str, Decimal] | None = None,
) -> dict:
    """Simulate calling the external payment provider to issue a refund payout.

    In `enforce_idempotency=True` mode, prior charges for the same `idempotency_key`
    return the already-issued `provider_tx_id` instead of paying twice.
    """
    if fault_mode == "slow":
        time.sleep(0.12)
    elif fault_mode == "transient_fail" and attempt == 1:
        raise ProviderTransientError("Simulated 503 Service Unavailable on attempt 1")
    elif fault_mode == "force_fail":
        raise ProviderDeclinedError("Simulated provider decline: original charge ineligible")

    if enforce_idempotency:
        existing = conn.execute(
            "SELECT provider_tx_id, created_at FROM provider_charges WHERE idempotency_key = ?",
            (idempotency_key,),
        ).fetchone()
        if existing is not None:
            return {
                "provider_tx_id": existing["provider_tx_id"],
                "idempotent_replay": True,
                "settled_at": existing["created_at"],
            }

    now = utc_now()
    provider_tx_id = f"PTX-{uuid.uuid4().hex[:10].upper()}"
    settlement_id = f"STL-{uuid.uuid4().hex[:10].upper()}"
    usd_cents, _ = convert_cents_to_usd(amount_cents, currency, rates)

    conn.execute("BEGIN IMMEDIATE;")
    try:
        if enforce_idempotency:
            conn.execute(
                """
                INSERT INTO provider_charges
                (idempotency_key, provider_tx_id, refund_id, customer_id, amount_cents, currency, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (idempotency_key, provider_tx_id, refund_id, customer_id, amount_cents, currency, now),
            )
        conn.execute(
            """
            INSERT INTO provider_settlements
            (settlement_id, provider_tx_id, refund_id, customer_id, amount_cents, currency, usd_amount_cents, settled_at, source)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (settlement_id, provider_tx_id, refund_id, customer_id, amount_cents, currency, usd_cents, now, "live_sim"),
        )
        conn.execute("COMMIT;")
    except Exception:
        conn.execute("ROLLBACK;")
        raise

    if fault_mode == "timeout_after_charge" and attempt == 1:
        raise ProviderTimeoutError(
            f"Provider committed payout {provider_tx_id} then timed out before responding"
        )

    return {
        "provider_tx_id": provider_tx_id,
        "idempotent_replay": False,
        "settled_at": now,
    }
