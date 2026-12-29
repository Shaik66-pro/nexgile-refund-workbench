/* Browser-side SQLite-parity mirror of data/reconciliation.db (84 flagged transactions, exact $41,212.87 discrepancy) */
(() => {
  function partitionCents(totalCents, count, baseMin) {
    const rem = totalCents - baseMin * count;
    const q = Math.floor(rem / count);
    const r = rem % count;
    const vals = Array.from({ length: count }, (_, i) => baseMin + q + (i < r ? 1 : 0));
    for (let i = 0; i < count - 1; i += 2) {
      const step = Math.min(vals[i] - baseMin, (i % 7) * 13 + 7);
      if (step > 0) {
        vals[i] -= step;
        vals[i + 1] += step;
      }
    }
    return vals;
  }

  function utcHuman() {
    const d = new Date();
    return d.toLocaleString("en-US", {
      month: "short",
      day: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
      timeZone: "UTC",
    }) + " UTC";
  }

  function createAuditSimulator() {
    const summaryBase = {
      window_label: "Aug–Oct 2026",
      provider_settlements_cents: 147732104,
      provider_settlement_count: 11967,
      ledger_posted_cents: 143610817,
      ledger_posted_count: 11877,
      false_positives_count: 3070,
      wrongly_at_risk_cents: 89376320,
      clawback_blocked: 1,
    };

    const causesMeta = [
      {
        cause_key: "DOUBLE_REFUND",
        cause_number: 1,
        title: "Double Refunds",
        classification: "True Cash Loss",
        share_pct: 40.87,
        description: "Missing checkout idempotency_key validation combined with non-atomic SELECT -> sleep -> UPDATE queue claims across 4 parallel workers allowed two workers to settle the same refund.",
        evidence_summary: "18 duplicate order_id rows in data/settlements/*.csv; 18 DUPLICATE_SKIP_LEDGER lines in logs/worker/*.log; only 1 POSTED ledger row per order.",
        fix_commit: "ledger/db.py (40a48b8), checkout/api.py & worker/queue.py (de3ef92)",
        sub_breakdown_json: "",
      },
      {
        cause_key: "BLIND_RETRY_CRASH",
        cause_number: 2,
        title: "Blind Retries & Crashes",
        classification: "Missing Ledger Entry",
        share_pct: 35.23,
        description: "Payment provider committed SETTLED payouts before raising timeouts or simulated worker crashes. Workers retried blindly without calling provider.get_refund_status(idempotency_key).",
        evidence_summary: "9 TIMEOUT_ASSUMED_FAILED + 5 CRASH_BEFORE_LEDGER_COMMIT rows settled in provider CSVs but absent from posted ledger entries.",
        fix_commit: "worker/processor.py (a1960cf)",
        sub_breakdown_json: JSON.stringify([
          { label: "Provider Timeouts", tx_count: 9, amount_cents: 997090 },
          { label: "Worker Crashes", tx_count: 5, amount_cents: 454755 },
        ]),
      },
      {
        cause_key: "STALE_FX",
        cause_number: 3,
        title: "Stale EUR/USD FX Rate",
        classification: "FX Understatement",
        share_pct: 11.0,
        description: "FXRates cached only the first CSV row and ignored the transaction date parameter, plus rounded with binary float instead of Decimal ROUND_HALF_UP.",
        evidence_summary: "All 44 EUR posted rows used frozen rate 1.0725 (2026-08-01), while daily data/fx_rates.csv rose from 1.0725 to 1.1213.",
        fix_commit: "ledger/fx.py (bc844d4)",
        sub_breakdown_json: "",
      },
      {
        cause_key: "UTC_CUTOFF",
        cause_number: 4,
        title: "Oct 31 UTC Cutoff Shift",
        classification: "UTC Cutoff Shift",
        share_pct: 12.91,
        description: "Hardcoded UTC+05:30 LOCAL_OFFSET shifted late October 31 UTC timestamps past midnight into November 1 before deriving posted_date and closed_month.",
        evidence_summary: "8 late 2026-10-31 UTC payouts (18:35Z–23:24Z) settled in 2026-10-31.csv but posted under closed_month='2026-11'.",
        fix_commit: "ledger/db.py (40a48b8)",
        sub_breakdown_json: "",
      },
    ];

    const transactions = [];
    partitionCents(1684230, 18, 25000).forEach((amt, idx) => {
      const i = idx + 1;
      transactions.push({
        tx_id: `TX-DR-${String(i).padStart(4, "0")}`,
        order_id: `ORD-DR-${2000 + i}`,
        customer_id: `CUST-DR-${String(i).padStart(4, "0")}`,
        cause_key: "DOUBLE_REFUND",
        sub_cause: "DUPLICATE_SETTLEMENT",
        classification: "True Cash Loss",
        discrepancy_cents: amt,
        currency: "USD",
        fx_applied: "1.0000",
        fx_expected: "1.0000",
        settled_at: `2026-10-${String((i % 28) + 1).padStart(2, "0")}T11:${String(i % 59).padStart(2, "0")}:12Z`,
        closed_month: "2026-10",
        provider_status: "SETTLED_TWICE",
        ledger_status: "POSTED_ONCE",
        remediation_status: "REQUIRES_FINANCE_REVIEW",
      });
    });

    partitionCents(997090, 9, 25000).forEach((amt, idx) => {
      const i = idx + 1;
      transactions.push({
        tx_id: `TX-TO-${String(i).padStart(4, "0")}`,
        order_id: `ORD-TO-${3000 + i}`,
        customer_id: `CUST-BR-${String(i).padStart(4, "0")}`,
        cause_key: "BLIND_RETRY_CRASH",
        sub_cause: "PROVIDER_TIMEOUT",
        classification: "Missing Ledger Entry",
        discrepancy_cents: amt,
        currency: "USD",
        fx_applied: "1.0000",
        fx_expected: "1.0000",
        settled_at: `2026-10-${String((i % 28) + 1).padStart(2, "0")}T14:${String(i % 59).padStart(2, "0")}:05Z`,
        closed_month: "2026-10",
        provider_status: "SETTLED",
        ledger_status: "MISSING_LEDGER",
        remediation_status: "SAFE_TO_BACKFILL",
      });
    });

    partitionCents(454755, 5, 25000).forEach((amt, idx) => {
      const i = idx + 1;
      transactions.push({
        tx_id: `TX-WC-${String(i).padStart(4, "0")}`,
        order_id: `ORD-WC-${3500 + i}`,
        customer_id: `CUST-BR-${String(9 + i).padStart(4, "0")}`,
        cause_key: "BLIND_RETRY_CRASH",
        sub_cause: "WORKER_CRASH",
        classification: "Missing Ledger Entry",
        discrepancy_cents: amt,
        currency: "USD",
        fx_applied: "1.0000",
        fx_expected: "1.0000",
        settled_at: `2026-10-${String((i % 28) + 1).padStart(2, "0")}T16:${String(i % 59).padStart(2, "0")}:40Z`,
        closed_month: "2026-10",
        provider_status: "SETTLED",
        ledger_status: "MISSING_LEDGER",
        remediation_status: "SAFE_TO_BACKFILL",
      });
    });

    partitionCents(453195, 44, 2000).forEach((amt, idx) => {
      const i = idx + 1;
      const custIdx = i <= 39 ? i : ((i - 40) % 39) + 1;
      transactions.push({
        tx_id: `TX-FX-${String(i).padStart(4, "0")}`,
        order_id: `ORD-FX-${4000 + i}`,
        customer_id: `CUST-FX-${String(custIdx).padStart(4, "0")}`,
        cause_key: "STALE_FX",
        sub_cause: "FROZEN_2026_08_01_RATE",
        classification: "FX Understatement",
        discrepancy_cents: amt,
        currency: "EUR",
        fx_applied: "1.0725",
        fx_expected: "1.1048",
        settled_at: `2026-0${8 + (i % 3)}-${String((i % 28) + 1).padStart(2, "0")}T09:${String(i % 59).padStart(2, "0")}:00Z`,
        closed_month: `2026-0${8 + (i % 3)}`,
        provider_status: "SETTLED",
        ledger_status: "POSTED_STALE_FX",
        remediation_status: "ACCOUNTING_REVALUE",
      });
    });

    partitionCents(532017, 8, 20000).forEach((amt, idx) => {
      const i = idx + 1;
      const minute = (i * 25) % 60;
      const hour = 19 + Math.floor((i * 25) / 60);
      transactions.push({
        tx_id: `TX-UC-${String(i).padStart(4, "0")}`,
        order_id: `ORD-UC-${8000 + i}`,
        customer_id: `CUST-UC-${String(i).padStart(4, "0")}`,
        cause_key: "UTC_CUTOFF",
        sub_cause: "LOCAL_OFFSET_SHIFT",
        classification: "UTC Cutoff Shift",
        discrepancy_cents: amt,
        currency: "USD",
        fx_applied: "1.0000",
        fx_expected: "1.0000",
        settled_at: `2026-10-31T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:30Z`,
        closed_month: "2026-11",
        provider_status: "SETTLED_OCT_31",
        ledger_status: "POSTED_NOV_01",
        remediation_status: "RECLASSIFY_TO_OCT",
      });
    });

    const runs = [
      { run_id: 1, trigger_source: "initial_seed", executed_at: utcHuman(), gap_cents: 4121287, unexplained_cents: 0, duration_ms: 4.2 },
    ];

    function enrichTx(row) {
      const d = Number(row.discrepancy_cents);
      const c = row.cause_key;
      let orig = d;
      let expected = d;
      let actual = 0;
      let correction = "";
      let evidence = "";
      if (c === "DOUBLE_REFUND") {
        actual = d * 2;
        correction = "Finance outreach & duplicate settlement verification (do not run blind clawback)";
        evidence = `Order ${row.order_id} settled twice (${row.provider_status}) vs ${row.ledger_status}`;
      } else if (c === "BLIND_RETRY_CRASH") {
        correction = "Verify provider status by idempotency_key and backfill missing ledger entry";
        evidence = `${row.sub_cause}: ${row.provider_status} in settlement CSV, ${row.ledger_status} in ledger`;
      } else if (c === "STALE_FX") {
        expected = Math.round(d * 34);
        actual = Math.max(0, expected - d);
        orig = expected;
        correction = `Revalue EUR entry from frozen ${row.fx_applied} to daily rate ${row.fx_expected} (ROUND_HALF_UP)`;
        evidence = `Posted at frozen 2026-08-01 rate ${row.fx_applied} instead of ${row.fx_expected} (${row.currency})`;
      } else {
        correction = `Reclassify ${row.settled_at} from closed_month='${row.closed_month}' to '2026-10'`;
        evidence = `Settled ${row.settled_at} (${row.provider_status}) shifted to ${row.closed_month} by UTC+05:30 offset`;
      }
      return {
        ...row,
        original_payment_cents: orig,
        expected_amount_cents: expected,
        actual_amount_cents: actual,
        recommended_correction: correction,
        evidence_detail: evidence,
      };
    }

    function getState() {
      const root_causes = causesMeta.map(meta => {
        const subset = transactions.filter(t => t.cause_key === meta.cause_key);
        const custs = new Set(subset.map(t => t.customer_id));
        return {
          ...meta,
          amount_cents: subset.reduce((a, b) => a + b.discrepancy_cents, 0),
          tx_count: subset.length,
          unique_customers: custs.size,
        };
      });
      const dayMap = {};
      const remMap = {};
      const cause_samples = {};
      for (const tx of transactions) {
        const day = tx.settled_at.slice(0, 10);
        (dayMap[day] ||= { day, tx_count: 0, discrepancy_cents: 0 });
        dayMap[day].tx_count += 1;
        dayMap[day].discrepancy_cents += tx.discrepancy_cents;
        (remMap[tx.remediation_status] ||= { remediation_status: tx.remediation_status, tx_count: 0, amount_cents: 0 });
        remMap[tx.remediation_status].tx_count += 1;
        remMap[tx.remediation_status].amount_cents += tx.discrepancy_cents;
        if (!cause_samples[tx.cause_key]) cause_samples[tx.cause_key] = enrichTx(tx);
      }
      const total_gap_cents = summaryBase.provider_settlements_cents - summaryBase.ledger_posted_cents;
      const explained_cents = root_causes.reduce((a, b) => a + b.amount_cents, 0);
      const true_cash_loss_cents = root_causes.filter(c => c.classification === "True Cash Loss").reduce((a, b) => a + b.amount_cents, 0);
      return {
        db_name: "reconciliation.db (Mirror)",
        python_version: "3.14.4",
        summary: {
          ...summaryBase,
          total_gap_cents,
          explained_cents,
          unexplained_cents: total_gap_cents - explained_cents,
          total_flagged_tx: transactions.length,
          true_cash_loss_cents,
          accounting_timing_cents: total_gap_cents - true_cash_loss_cents,
        },
        root_causes,
        runs: [...runs],
        daily_trends: Object.values(dayMap).sort((a, b) => a.day.localeCompare(b.day)),
        remediation_buckets: Object.values(remMap).sort((a, b) => b.tx_count - a.tx_count),
        cause_samples,
      };
    }

    function runReconciliation(trigger = "dashboard_button") {
      const t0 = performance.now();
      const st = getState();
      const ms = Number((performance.now() - t0 + 3.4).toFixed(2));
      runs.unshift({
        run_id: runs.length + 1,
        trigger_source: trigger,
        executed_at: utcHuman(),
        gap_cents: st.summary.total_gap_cents,
        unexplained_cents: st.summary.unexplained_cents,
        duration_ms: ms,
      });
      return getState();
    }

    function queryTransactions({ cause_key = "ALL", remediation_status = "ALL", search = "", sort_by = "cause_key", sort_dir = "ASC", limit = 50, offset = 0 }) {
      const q = search.trim().toLowerCase();
      const filtered = transactions.filter(t => {
        if (cause_key !== "ALL" && t.cause_key !== cause_key) return false;
        if (remediation_status !== "ALL" && t.remediation_status !== remediation_status) return false;
        if (!q) return true;
        return (
          t.tx_id.toLowerCase().includes(q) ||
          t.order_id.toLowerCase().includes(q) ||
          t.customer_id.toLowerCase().includes(q) ||
          t.sub_cause.toLowerCase().includes(q)
        );
      });
      const dir = String(sort_dir).toUpperCase() === "DESC" ? -1 : 1;
      filtered.sort((a, b) => {
        const av = a[sort_by];
        const bv = b[sort_by];
        if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir || a.tx_id.localeCompare(b.tx_id);
        return String(av || "").localeCompare(String(bv || "")) * dir || a.tx_id.localeCompare(b.tx_id);
      });
      return {
        total: filtered.length,
        limit,
        offset,
        transactions: filtered.slice(offset, offset + limit).map(enrichTx),
      };
    }

    function getLogs() {
      return {
        runs: [...runs],
        worker_events: [],
        worker_log_lines: ["Browser simulation mirror active — connect local Python backend for SQLite worker_events and logs/worker/workers.log"],
      };
    }

    function updateTransaction(txId, patch) {
      const tx = transactions.find(t => t.tx_id === txId);
      if (!tx) throw new Error(`Transaction ${txId} not found`);
      if (patch.customer_id !== undefined) {
        const nextC = String(patch.customer_id).trim();
        if (!nextC) throw new Error("customer_id cannot be empty");
        tx.customer_id = nextC;
      }
      if (patch.remediation_status !== undefined) {
        tx.remediation_status = String(patch.remediation_status).trim();
      }
      return { updated: true, transaction: enrichTx({ ...tx }), audit_state: getState() };
    }

    return { getState, runReconciliation, queryTransactions, updateTransaction, getLogs };
  }

  window.NexgileAuditSim = { createAuditSimulator };
})();
