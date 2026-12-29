# UNDERSTANDING.md — Nexgile Refund System Architecture & Assessment Plan

> **Scope Note:** Nexgile's original assessment dataset (`data/ledger.db` with ~300k rows, `data/settlements/`, `logs/worker/`, and original `scripts/clawback.py`) was not supplied in the workspace. This document describes the four-component architecture implemented in this repository's synthetic workbench and explicitly documents what remains unverified pending the original close files.

## 1. System Understanding (Four-Component Flow)

1. **Checkout API (`checkout/app.py`)**
   - Accepts refund requests (`order_id`, `customer_id`, `amount`, `currency`, `idempotency_key`, `reason`), validates positive decimal amounts and supported currencies (`USD`, `EUR`, `GBP`), enforces key-to-payload consistency (`200 OK` on identical replay, `409 Conflict` on mismatched customer/amount reuse), and atomically inserts `refund_requests` + `PENDING` rows in `refund_queue`.
2. **Refund Queue & Four Parallel Workers (`worker/worker_pool.py`)**
   - Four concurrent worker threads (`worker-1`..`worker-4`) poll `refund_queue`.
   - In **Safe Mode**, workers claim queue items atomically inside `BEGIN IMMEDIATE` transactions, preventing two workers from claiming the same refund simultaneously.
   - In **Legacy Buggy Mode** (for fault demonstration), reading before updating reproduces concurrent double-claims and crash-before-ledger failures.
3. **Payment Provider Simulator (`provider_sim/simulator.py`)**
   - Simulates external settlement creation with injectable faults (`normal`, `slow`, `transient_fail`, `timeout_after_charge`, `crash_after_charge`, `force_fail`).
   - In Safe Mode, the provider stores an idempotency record (`provider_charges` keyed by `idempotency_key`) so retries after `timeout_after_charge` return the existing `provider_tx_id` instead of issuing a second payout.
4. **Ledger Database & Reconciliation (`ledger/db.py`, `ledger/fx.py`, `ledger/reconcile.py`)**
   - Stores internal `ledger_entries` using exact integer cents and `Decimal` (`ROUND_HALF_UP`) FX rates from `data/fx_rates.csv`.
   - Reconciles `provider_settlements` against `ledger_entries` by `provider_tx_id` and `refund_id`, categorizing variances into `DUPLICATE_PROVIDER_PAYOUT`, `UNRECORDED_PROVIDER_PAYOUT`, `DUPLICATE_LEDGER_ENTRY`, `FX_OR_AMOUNT_MISMATCH`, and `ORPHAN_LEDGER_ENTRY`.

## 2. What in the Brief We Doubt and Why

- **Claim: "All $41,212.87 is caused by a double-refund bug hitting 37 customers."**  
  Doubtful without transaction-level proof: timeout retries, worker crashes after provider charge, duplicate client clicks, and FX conversion/rounding differences can all inflate provider settlements relative to the internal ledger.
- **Claim: "Finance's `scripts/clawback.py` is safe to run immediately."**  
  Dangerous: if any portion of the discrepancy is caused by *unrecorded valid payouts* (worker crashed after provider charge before writing `ledger_entries`), re-charging those customers would steal valid refunds and create legal/chargeback liability.
- **Claim: "Every provider payment has a matching refund ID or ledger row."**  
  Unverified until settlement CSVs and worker logs are joined against `ledger.db`.

## 3. Ranked Hypotheses

| Hypothesis | Likelihood | Evidence Required to Confirm or Rule Out | Status |
| :--- | :--- | :--- | :--- |
| Provider timeout after charge followed by blind retry | High | `PROVIDER_TIMEOUT` log lines + 2 distinct `provider_tx_id`s for 1 `refund_id` | Confirmed in synthetic lab; unverified on real October data |
| Worker crash after provider payout before ledger commit | High | Provider settlement present with 0 matching `ledger_entries` and 1 payout per `refund_id` | Confirmed in synthetic lab; unverified on real October data |
| Concurrent worker double-claim race on queue | Medium-High | Two `worker-*` logs claiming identical `refund_id` within milliseconds | Confirmed in synthetic lab; unverified on real October data |
| Duplicate client/mobile retries without idempotency key | Medium | Multiple `refund_requests` for same `order_id` within short window | Unverified on real October data |
| EUR FX rate or rounding mismatch | Low-Medium | Comparison of settlement USD vs `data/fx_rates.csv` * ledger EUR | Unverified on real October data |

## 4. Two Genuinely Different Approaches & Choice

- **Approach A: End-to-End Idempotency Keys + Atomic Queue Claiming + Conflict Rejection**
  - Enforce unique `idempotency_key` at Checkout (`409` on payload mismatch, `200` on replay), `BEGIN IMMEDIATE` queue claim across workers, and provider-side `idempotency_key` lookup (`provider_charges`).
  - *Trade-offs:* Simple, fast, prevents duplicates *at the source*, requires provider idempotency support.
- **Approach B: Outbox / Saga State Machine + Periodic Provider Reconciliation Recovery**
  - Persist explicit state transitions (`CREATED -> PROVIDER_PENDING -> SETTLED -> LEDGER_COMMITTED`), plus an asynchronous recovery job that queries provider settlements and backfills missing ledger rows (`POST /api/recover`).
  - *Trade-offs:* Recovers cleanly even if a worker crashes mid-flight after provider commit, slightly more operational surface.

**Chosen Strategy:** Combine **Approach A** (atomic queue claim + strict idempotency keys to stop new duplicates) with **Approach B's recovery path** (`POST /api/recover` + reconciliation engine) to safely repair crash-induced missing ledger records without blind clawbacks.

## 5. Priority Plan

1. Preserve evidence & enforce read-only safety on customer clawbacks (`scripts/clawback.py`).
2. Add Checkout idempotency enforcement and payload-conflict detection (`409 Conflict`).
3. Enforce atomic SQLite `BEGIN IMMEDIATE` queue claiming across all 4 parallel workers and provider-side idempotency lookup.
4. Implement safe unrecorded-payout recovery (`POST /api/recover`) and customer-update propagation (`PATCH /api/refunds/<id>`).
5. Verify under concurrent load with failures switched on (`loadgen/run_load.py` and `unittest`).
