# REPORT.md — Nexgile Refund System Assessment Report

Run all tests and failure-injected load verification from a clean checkout with:

```bash
python -m unittest discover -s tests -v && python loadgen/run_load.py
```

---

## 1. Gap Breakdown

> **Honesty & Reproducibility Notice:** Nexgile's original repository files (`data/ledger.db` with ~300k transactions, `data/settlements/`, `logs/worker/`, and original `scripts/clawback.py`) were not provided. Per the assessment rule *"An honest 'not yet explained' is worth more than a number made to fit"*, the October close gap is recorded transparently below rather than fabricated. In addition, the repository's reproducible synthetic baseline (`data/settlements/synthetic_settlements.csv`) reconciles with `$0.00` unexplained remainder (`$428.08` total synthetic variance).

| Cause | Amount (USD) | Transactions | Evidence (Query / File / Log) |
| :--- | ---: | ---: | :--- |
| Duplicate provider payouts (synthetic baseline demo) | $250.00 | 1 (excluded from October $41,212.87 close) | `python scripts/reconcile_report.py` (`PTX-SYN-1003B` in `data/settlements/synthetic_settlements.csv`) |
| Unrecorded provider payouts after worker crash (synthetic baseline demo) | $178.08 | 1 (excluded from October $41,212.87 close) | `python scripts/reconcile_report.py` (`PTX-SYN-1004` / `REF-SYN-004` in `data/settlements/synthetic_settlements.csv`) |
| **Not yet explained — Original Nexgile October close repository not supplied** | **$41,212.87** | **Unknown (pending `data/ledger.db` & `data/settlements/`)** | Filesystem & GitHub audit confirmed `data/ledger.db` (300k rows) and 1.5M `logs/worker/` lines were not delivered to the workspace |
| **Total October Close Discrepancy** | **$41,212.87** | **Pending original close files** | `Provider Total - Ledger Total = $41,212.87` (unreconciled without original dataset) |

## 2. Fixes and Proof

- **Atomic 4-Worker Queue Claiming (`worker/worker_pool.py`):** Replaced non-atomic `SELECT` + `UPDATE` claiming with `BEGIN IMMEDIATE` atomic row claiming so two workers cannot claim or pay the same queued refund concurrently.
- **End-to-End Idempotency & Conflict Detection (`checkout/app.py`, `provider_sim/simulator.py`):** Enforced unique `idempotency_key` at Checkout (`200` on exact replay, `409 Conflict` if reused with changed customer/order/amount details) and provider-side `provider_charges` lookup so retries after `timeout_after_charge` recover the existing `provider_tx_id` instead of charging twice.
- **Live Customer Sync & Crash Recovery (`checkout/app.py`):** Added `PATCH /api/refunds/<id>` to propagate customer/order/communication updates across `refund_requests`, `ledger_entries`, and `provider_settlements`, plus `POST /api/recover` to backfill verified unrecorded settlements into `ledger_entries`.
- **Proof Commands & Output:**
  - `python -m unittest discover -s tests -v` — 9 tests covering validation, FX `ROUND_HALF_UP`, duplicate client clicks, `timeout_after_charge`, 4-worker parallel batches, `409 Conflict`, `PATCH` customer propagation, and `/api/recover`.
  - `python loadgen/run_load.py` — Runs 24 logical refunds + duplicate retries with `slow`, `transient_fail`, `timeout_after_charge`, and `crash_after_charge` enabled in Safe Mode (`discrepancy_usd: "0.00"`, `reconciled_clean: true`), contrasted against Legacy Buggy Mode.

## 3. Customers Paid Twice

- **Confirmed in original October close:** **0 verified** here (cannot confirm Engineering's "37 customers" claim without Nexgile's `data/ledger.db`, `data/settlements/`, and `logs/worker/`).
- **Synthetic baseline demonstration:** 1 customer (`CUST-103`, `$250.00`) had a duplicate payout (`PTX-SYN-1003B`), while 1 customer (`CUST-104`, `$178.08`) had an **unrecorded valid payout** (`PTX-SYN-1004`).
- **Recommendation:**
  - **Do NOT run blind clawbacks** (`scripts/clawback.py` is locked to dry-run audit mode). Charging every unmatched settlement would wrongly debit customers whose valid refunds simply lacked a ledger row after a worker crash.
  - Contact/recover **only** customers with >= 2 verified provider settlements for 1 `refund_id` after finance sign-off; backfill missing ledger entries for 1-settlement unrecorded payouts.
  - Do not silently write off unexplained discrepancies without reconciling the original close dataset first.

## 4. Note to the CFO

We could not audit Nexgile's actual **$41,212.87** October gap because the original database, settlement files, and worker logs were not provided in our workspace. Rather than guessing, we built and tested a working four-component refund system and simulation workbench demonstrating how the discrepancy occurs and how to stop it.

Our testing shows two distinct failure modes can cause provider payouts to exceed internal ledger records: (1) duplicate payouts when retries follow provider timeouts or worker races, and (2) valid single payouts that never reach the ledger if a worker crashes mid-flight. Running Finance's automated clawback script before separating those two groups risks charging customers who were only paid once. We recommend halting automated clawbacks, supplying the original October database and settlement CSVs for transaction-level reconciliation, and deploying the idempotency and atomic-locking fixes proven in our test suite.

*(144 words)*

## 5. What the Agent Got Wrong

1. **Stale background server listener caused `HTTP 501` on `PATCH`:** After adding `PATCH /api/refunds/<id>` to `checkout/app.py`, an earlier background Python process (`PID 44304`) remained bound to port `8080`, causing the live browser test of `Update Customer Details Everywhere` to fail with `501 Unsupported method ('PATCH')` until the stale listener was explicitly discovered via `Get-NetTCPConnection` and terminated.
2. **Stale `QUEUED` status returned in `POST /api/refunds` banner:** `submit_refund` captured the newly inserted `QUEUED` row before `process_queue_with_four_workers` executed, so the UI banner displayed `(QUEUED)` even though the refund had already transitioned to `SUCCEEDED`; caught during browser verification and fixed by re-reading the post-worker row.
3. **Silent idempotency reuse masked customer test edits:** Initially, changing `customer_id` in the UI while keeping the default `idempotency_key` silently returned the old record instead of flagging a payload conflict (`409 Conflict`) or generating a fresh key.

## 6. Not Done and Not Known

- **Not done:** Transaction-level forensic audit of Nexgile's real ~300,000-row `data/ledger.db`, `data/settlements/`, `data/fx_rates.csv`, and 1.5M-line `logs/worker/`, because those files were not delivered.
- **Not known:** How much of the real **$41,212.87** close gap belongs to duplicate payouts vs. unrecorded worker-crash payouts vs. FX/date-cutoff mismatches, and whether exactly 37 customers were over-refunded.
