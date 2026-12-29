# Operational Runbook (Synthetic Sandbox)

## 1. Run Verification Tests
```bash
python -m unittest discover -s tests -v
```

## 2. Start Local Workbench Server
```bash
python -m checkout.app --host 127.0.0.1 --port 8080
```
Open `http://127.0.0.1:8080/`.

## 3. Run CLI Reconciliation & Dry-Run Audit
```bash
python scripts/reconcile_report.py
python scripts/clawback_preview.py
```

`scripts/clawback_preview.py` is strictly read-only and never executes external charges or customer clawbacks.
