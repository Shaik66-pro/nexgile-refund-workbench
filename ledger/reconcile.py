"""Transaction-level reconciliation between provider settlements and internal ledger."""

from __future__ import annotations

import sqlite3
from collections import defaultdict
from pathlib import Path

from ledger.db import DEFAULT_DB_PATH, get_connection
from ledger.fx import cents_to_str


def reconcile_ledger(conn: sqlite3.Connection) -> dict:
    """Reconcile `provider_settlements` against `ledger_entries` and categorize every discrepancy."""
    settlements = [
        dict(r)
        for r in conn.execute(
            "SELECT * FROM provider_settlements ORDER BY settled_at, settlement_id"
        ).fetchall()
    ]
    ledger_rows = [
        dict(r)
        for r in conn.execute(
            "SELECT * FROM ledger_entries ORDER BY recorded_at, entry_id"
        ).fetchall()
    ]

    ledger_by_ptx: dict[str, list[dict]] = defaultdict(list)
    for row in ledger_rows:
        ledger_by_ptx[row["provider_tx_id"]].append(row)

    settlements_by_refund: dict[str, list[dict]] = defaultdict(list)
    for row in settlements:
        if row["refund_id"]:
            settlements_by_refund[row["refund_id"]].append(row)

    seen_ptx: set[str] = set()
    discrepancies: list[dict] = []
    breakdown: dict[str, dict] = defaultdict(
        lambda: {"amount_cents": 0, "tx_count": 0, "customers": set(), "evidence": []}
    )

    # Track which refund_id already had its primary settlement matched
    primary_seen_for_refund: set[str] = set()

    for stl in settlements:
        ptx = stl["provider_tx_id"]
        seen_ptx.add(ptx)
        refund_id = stl["refund_id"] or ""
        matching_ledger = ledger_by_ptx.get(ptx, [])

        if not matching_ledger:
            # Distinguish duplicate retry payout vs unrecorded payout (crash/missing ledger)
            if refund_id and (refund_id in primary_seen_for_refund or len(settlements_by_refund[refund_id]) > 1 and any(ledger_by_ptx.get(other["provider_tx_id"]) for other in settlements_by_refund[refund_id])):
                cause = "DUPLICATE_PROVIDER_PAYOUT"
                detail = f"Duplicate provider payout {ptx} for refund {refund_id} not in ledger"
            else:
                cause = "UNRECORDED_PROVIDER_PAYOUT"
                detail = f"Provider settlement {ptx} ({stl['settlement_id']}) missing from internal ledger"

            discrepancies.append(
                {
                    "cause": cause,
                    "provider_tx_id": ptx,
                    "refund_id": refund_id,
                    "customer_id": stl["customer_id"],
                    "amount_cents": stl["amount_cents"],
                    "currency": stl["currency"],
                    "usd_amount_cents": stl["usd_amount_cents"],
                    "detail": detail,
                }
            )
            bucket = breakdown[cause]
            bucket["amount_cents"] += stl["usd_amount_cents"]
            bucket["tx_count"] += 1
            bucket["customers"].add(stl["customer_id"])
            bucket["evidence"].append(ptx)
        else:
            primary_seen_for_refund.add(refund_id)
            led_usd = sum(item["usd_amount_cents"] for item in matching_ledger)
            if len(matching_ledger) > 1:
                extra_usd = led_usd - matching_ledger[0]["usd_amount_cents"]
                cause = "DUPLICATE_LEDGER_ENTRY"
                discrepancies.append(
                    {
                        "cause": cause,
                        "provider_tx_id": ptx,
                        "refund_id": refund_id,
                        "customer_id": stl["customer_id"],
                        "amount_cents": stl["amount_cents"],
                        "currency": stl["currency"],
                        "usd_amount_cents": -extra_usd,
                        "detail": f"Multiple ledger rows ({len(matching_ledger)}) for {ptx}",
                    }
                )
                bucket = breakdown[cause]
                bucket["amount_cents"] -= extra_usd
                bucket["tx_count"] += len(matching_ledger) - 1
                bucket["customers"].add(stl["customer_id"])
                bucket["evidence"].append(ptx)
            elif led_usd != stl["usd_amount_cents"]:
                diff_usd = stl["usd_amount_cents"] - led_usd
                cause = "FX_OR_AMOUNT_MISMATCH"
                discrepancies.append(
                    {
                        "cause": cause,
                        "provider_tx_id": ptx,
                        "refund_id": refund_id,
                        "customer_id": stl["customer_id"],
                        "amount_cents": stl["amount_cents"],
                        "currency": stl["currency"],
                        "usd_amount_cents": diff_usd,
                        "detail": f"Settlement USD ({cents_to_str(stl['usd_amount_cents'])}) != Ledger USD ({cents_to_str(led_usd)})",
                    }
                )
                bucket = breakdown[cause]
                bucket["amount_cents"] += diff_usd
                bucket["tx_count"] += 1
                bucket["customers"].add(stl["customer_id"])
                bucket["evidence"].append(ptx)

    for row in ledger_rows:
        if row["provider_tx_id"] not in seen_ptx:
            cause = "ORPHAN_LEDGER_ENTRY"
            discrepancies.append(
                {
                    "cause": cause,
                    "provider_tx_id": row["provider_tx_id"],
                    "refund_id": row["refund_id"],
                    "customer_id": row["customer_id"],
                    "amount_cents": row["amount_cents"],
                    "currency": row["currency"],
                    "usd_amount_cents": -row["usd_amount_cents"],
                    "detail": f"Ledger entry {row['entry_id']} has no provider settlement",
                }
            )
            bucket = breakdown[cause]
            bucket["amount_cents"] -= row["usd_amount_cents"]
            bucket["tx_count"] += 1
            bucket["customers"].add(row["customer_id"])
            bucket["evidence"].append(row["entry_id"])

    provider_total_cents = sum(s["usd_amount_cents"] for s in settlements)
    ledger_total_cents = sum(l["usd_amount_cents"] for l in ledger_rows)
    discrepancy_cents = provider_total_cents - ledger_total_cents
    explained_cents = sum(b["amount_cents"] for b in breakdown.values())

    formatted_breakdown = [
        {
            "cause": cause,
            "usd_amount_cents": data["amount_cents"],
            "usd_amount": cents_to_str(data["amount_cents"]),
            "tx_count": data["tx_count"],
            "customer_count": len(data["customers"]),
            "customers": sorted(data["customers"]),
            "evidence": data["evidence"],
        }
        for cause, data in sorted(breakdown.items())
    ]

    return {
        "synthetic_disclaimer": "Synthetic test workbench data — not Nexgile production or October close records.",
        "provider_tx_count": len(settlements),
        "ledger_entry_count": len(ledger_rows),
        "provider_total_usd_cents": provider_total_cents,
        "provider_total_usd": cents_to_str(provider_total_cents),
        "ledger_total_usd_cents": ledger_total_cents,
        "ledger_total_usd": cents_to_str(ledger_total_cents),
        "discrepancy_usd_cents": discrepancy_cents,
        "discrepancy_usd": cents_to_str(discrepancy_cents),
        "explained_usd_cents": explained_cents,
        "explained_usd": cents_to_str(explained_cents),
        "unexplained_remainder_usd_cents": discrepancy_cents - explained_cents,
        "unexplained_remainder_usd": cents_to_str(discrepancy_cents - explained_cents),
        "reconciled_clean": discrepancy_cents == 0,
        "breakdown": formatted_breakdown,
        "discrepancies": discrepancies,
    }


def reconcile_from_db(db_path: Path | str = DEFAULT_DB_PATH) -> dict:
    """Open `db_path` and run reconciliation."""
    conn = get_connection(db_path)
    try:
        return reconcile_ledger(conn)
    finally:
        conn.close()
