# Nexgile Refund Test Workbench (Synthetic Sandbox)

> **Important Scope Notice:** The original Nexgile assessment repository (`data/ledger.db`, `data/settlements/`, `logs/worker/`, `scripts/clawback.py`, `RUNBOOK.md`) was not supplied. All data, settlement fixtures, and FX rates in this repository are **synthetic test fixtures** built to test and demonstrate the 4-component refund architecture.

## Live & Local Test Links

- **GitHub Pages Live Test Workbench (Browser Simulation Mode):** `https://shaik66-pro.github.io/nexgile-refund-workbench/`
- **Local Python + SQLite Server:** Run `python -m checkout.app --port 8080` and open `http://127.0.0.1:8080/` (the UI automatically connects to `/api/*`).

## System Architecture

```mermaid
flowchart LR
    C[Checkout API<br/>checkout/app.py] -->|Validate & Idempotency Check| Q[(Refund Queue<br/>SQLite refund_queue)]
    Q -->|BEGIN IMMEDIATE Atomic Claim| W1[Worker 1]
    Q -->|BEGIN IMMEDIATE Atomic Claim| W2[Worker 2]
    Q -->|BEGIN IMMEDIATE Atomic Claim| W3[Worker 3]
    Q -->|BEGIN IMMEDIATE Atomic Claim| W4[Worker 4]
    W1 & W2 & W3 & W4 -->|Idempotency Key| P[Payment Provider Simulator<br/>provider_sim/simulator.py]
    P -->|Success / Idempotent Replay| L[(Ledger DB<br/>ledger_entries)]
    P -->|Transient 503 / Timeout After Charge| R[Retry With Same Idempotency Key]
    R --> P
    P -->|Non-Retryable Decline / Max Attempts| DLQ[(DEAD_LETTER + worker_events)]
    P -->|Settlement Export| S[(provider_settlements)]
    L & S --> REC[Reconciliation Engine<br/>ledger/reconcile.py]
```

## Components

1. **Checkout API (`checkout/app.py`)** — Validates `order_id`, `customer_id`, positive decimal `amount`, `currency` (`USD`, `EUR`, `GBP`), and `idempotency_key`; deduplicates repeated client requests; enqueues work into `refund_queue`; serves the Workbench UI and REST API.
2. **Refund Worker Pool (`worker/worker_pool.py`)** — Runs 4 concurrent worker threads (`worker-1`..`worker-4`) claiming queue items atomically in Safe Mode (or demonstrating race/crash faults in Legacy Buggy Mode), logging to `logs/worker/workers.log` and `worker_events`.
3. **Payment Provider Simulator (`provider_sim/simulator.py`)** — Supports `normal`, `slow`, `transient_fail`, `timeout_after_charge`, `crash_after_charge`, and `force_fail`, with provider-side `provider_charges` idempotency lookup in Safe Mode.
4. **Ledger & Reconciliation (`ledger/db.py`, `ledger/fx.py`, `ledger/reconcile.py`)** — Exact `Decimal` + integer-cents FX math (`ROUND_HALF_UP`) and transaction-level settlement-to-ledger reconciliation.
5. **Operational Scripts (`scripts/`)** — `reconcile_report.py` and dry-run-only `clawback_preview.py`.

## Quickstart (Local Python Backend)

```bash
python -m unittest discover -s tests -v
python -m checkout.app --host 127.0.0.1 --port 8080
```

## What Is Lacking vs. Full Nexgile Assessment

1. **Original Nexgile Repository & Historical Data:** Nexgile's real `data/ledger.db`, `data/settlements/`, `data/fx_rates.csv`, `logs/worker/`, `loadgen/`, and `scripts/clawback.py` are not present; therefore the **$41,212.87** October close discrepancy and the **37-customer** claim cannot be forensically audited here.
2. **Truncated Assessment Specification:** The pasted prompt ended mid-sentence at `Phase 5 > A. Idempotency > - Duplicate client`, so any later phases/acceptance criteria were unavailable.
3. **Static Hosting vs. Python Backend:** GitHub Pages hosts static HTML/CSS/JS only, so the live Pages URL runs in **Browser Simulation Mode**, while full SQLite + 4-thread concurrency runs locally via `python -m checkout.app`.
