# DECISIONS.md — Chronological Assessment & Engineering Decisions

## Entry 1 — Initial Repository Discovery (2026-12-29 19:18 IST)
- **Update received:** Nexgile assessment prompt referencing `checkout/`, `worker/`, `provider_sim/`, `ledger/`, `loadgen/`, `scripts/clawback.py`, `data/ledger.db`, `data/settlements/`, `data/fx_rates.csv`, and `logs/worker/`.
- **Previous assumption:** Expected an existing assessment repository in the active workspace.
- **What changed / Evidence:** Full filesystem search across local drives and GitHub showed no existing Nexgile refund repository or historical close dataset. Stopped before modifying anything and asked the user for the repository path or link.
- **Action taken:** Confirmed with the user before creating a synthetic demo workbench.
- **Work stopped:** Did not fabricate any `$41,212.87` financial close dataset.

## Entry 2 — Synthetic Workbench & GitHub Pages Deployment (2026-12-29 19:32 IST)
- **Update received:** User confirmed they did not have an existing repo or link and asked to create a public repo under `Shaik66-pro` with a live test link and a clear list of what is lacking.
- **Action taken:** Built `Shaik66-pro/nexgile-refund-workbench` using Python 3 stdlib + SQLite + a dual-mode workbench (`docs/`) that runs in Browser Simulation Mode on GitHub Pages and connects to the 4-worker Python backend locally.

## Entry 3 — NEXGILE APEX 3D UI & Customer Live-Update Bug Fix (2026-12-29 20:02 IST)
- **Update received:** User requested the **NEXGILE APEX** 3D financial dashboard and reported that updating/changing customer details during testing did not update the dashboard UI.
- **Evidence / Root causes found:**
  1. Reusing an unchanged `idempotency_key` after editing `customer_id`/`order_id`/`amount` silently returned the old record.
  2. No `PATCH /api/refunds/<id>` endpoint existed to update customer metadata across `refund_requests`, `ledger_entries`, and `provider_settlements`.
  3. During browser verification, a stale background Python process (`PID 44304`) on port `8080` returned `HTTP 501 Unsupported method ('PATCH')`, and `POST /api/refunds` returned the pre-worker `QUEUED` status in the banner.
- **Action taken:** Implemented `409 Conflict` on mismatched idempotency-key reuse, added auto-key refresh in the Fault Lab, added `PATCH /api/refunds/<id>` and `POST /api/recover`, refreshed post-worker refund status, and terminated stale port-8080 processes.

## Entry 4 — Printed 3-Page Rubric Alignment (2026-12-29 20:09 IST)
- **Update received:** User uploaded pages 1–3 of the printed Nexgile System Test ("The books don't balance") requiring `UNDERSTANDING.md`, `DECISIONS.md`, `REPORT.md` (6 sections + `$41,212.87` gap table), `loadgen/`, `scripts/clawback.py`, and `agent-conversation/`.
- **Action taken:** Added `loadgen/run_load.py`, `scripts/clawback.py` (audit-only), `UNDERSTANDING.md`, `DECISIONS.md`, `REPORT.md`, and `agent-conversation/README.md`, leaving the `$41,212.87` original close amount honestly listed as `Not yet explained — original Nexgile dataset not supplied` per the rubric ("An honest 'not yet explained' is worth more than a number made to fit").
