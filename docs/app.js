(() => {
  const FX = { USD: 1.0, EUR: 1.085, GBP: 1.272 };
  let backendOnline = false;
  let activeTab = "requests";
  let currentState = null;

  // Browser simulation state (used automatically when hosted on GitHub Pages without Python backend)
  const sim = {
    requests: [],
    queue: [],
    ledger_entries: [],
    provider_settlements: [],
    provider_charges: {},
    worker_events: [],
    seq: 1,
  };

  function toCents(amount) {
    return Math.round(Number(amount) * 100);
  }
  function usdCents(cents, currency) {
    return Math.round((cents / 100) * FX[currency] * 100);
  }
  function fmtUsd(cents) {
    const sign = cents < 0 ? "-" : "";
    return `${sign}$${(Math.abs(cents) / 100).toFixed(2)}`;
  }
  function nowIso() {
    return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  }

  function simSeedBaseline(includeBuggyBaseline = true) {
    sim.requests = [];
    sim.queue = [];
    sim.ledger_entries = [];
    sim.provider_settlements = [];
    sim.provider_charges = {};
    sim.worker_events = [];
    sim.seq = 1;
    if (!includeBuggyBaseline) return;

    const ts = nowIso();
    sim.requests = [
      { id: "REF-SYN-001", order_id: "ORD-SYN-901", customer_id: "CUST-101", amount_cents: 12000, currency: "USD", idempotency_key: "idem-syn-001", fault_mode: "normal", status: "SUCCEEDED", provider_tx_id: "PTX-SYN-1001", attempt_count: 1 },
      { id: "REF-SYN-002", order_id: "ORD-SYN-902", customer_id: "CUST-102", amount_cents: 8550, currency: "EUR", idempotency_key: "idem-syn-002", fault_mode: "normal", status: "SUCCEEDED", provider_tx_id: "PTX-SYN-1002", attempt_count: 1 },
      { id: "REF-SYN-003", order_id: "ORD-SYN-903", customer_id: "CUST-103", amount_cents: 25000, currency: "USD", idempotency_key: "idem-syn-003", fault_mode: "timeout_after_charge", status: "SUCCEEDED", provider_tx_id: "PTX-SYN-1003A", attempt_count: 2 },
      { id: "REF-SYN-004", order_id: "ORD-SYN-904", customer_id: "CUST-104", amount_cents: 14000, currency: "GBP", idempotency_key: "idem-syn-004", fault_mode: "crash_after_charge", status: "FAILED", provider_tx_id: null, attempt_count: 1 },
    ];
    sim.ledger_entries = [
      { entry_id: "LED-SYN-001", refund_id: "REF-SYN-001", customer_id: "CUST-101", provider_tx_id: "PTX-SYN-1001", amount_cents: 12000, currency: "USD", usd_amount_cents: 12000, fx_rate: "1.0000", recorded_at: ts },
      { entry_id: "LED-SYN-002", refund_id: "REF-SYN-002", customer_id: "CUST-102", provider_tx_id: "PTX-SYN-1002", amount_cents: 8550, currency: "EUR", usd_amount_cents: usdCents(8550, "EUR"), fx_rate: "1.0850", recorded_at: ts },
      { entry_id: "LED-SYN-003", refund_id: "REF-SYN-003", customer_id: "CUST-103", provider_tx_id: "PTX-SYN-1003A", amount_cents: 25000, currency: "USD", usd_amount_cents: 25000, fx_rate: "1.0000", recorded_at: ts },
    ];
    sim.provider_settlements = [
      { settlement_id: "STL-SYN-001", provider_tx_id: "PTX-SYN-1001", refund_id: "REF-SYN-001", customer_id: "CUST-101", amount_cents: 12000, currency: "USD", usd_amount_cents: 12000, settled_at: ts, source: "synthetic_seed" },
      { settlement_id: "STL-SYN-002", provider_tx_id: "PTX-SYN-1002", refund_id: "REF-SYN-002", customer_id: "CUST-102", amount_cents: 8550, currency: "EUR", usd_amount_cents: usdCents(8550, "EUR"), settled_at: ts, source: "synthetic_seed" },
      { settlement_id: "STL-SYN-003", provider_tx_id: "PTX-SYN-1003A", refund_id: "REF-SYN-003", customer_id: "CUST-103", amount_cents: 25000, currency: "USD", usd_amount_cents: 25000, settled_at: ts, source: "synthetic_seed" },
      { settlement_id: "STL-SYN-004", provider_tx_id: "PTX-SYN-1003B", refund_id: "REF-SYN-003", customer_id: "CUST-103", amount_cents: 25000, currency: "USD", usd_amount_cents: 25000, settled_at: ts, source: "synthetic_seed" },
      { settlement_id: "STL-SYN-005", provider_tx_id: "PTX-SYN-1004", refund_id: "REF-SYN-004", customer_id: "CUST-104", amount_cents: 14000, currency: "GBP", usd_amount_cents: usdCents(14000, "GBP"), settled_at: ts, source: "synthetic_seed" },
    ];
    sim.worker_events = [
      { event_id: 2, worker_id: "worker-2", refund_id: "REF-SYN-004", event_type: "WORKER_CRASH", detail: "Simulated legacy worker crash after provider charge PTX-SYN-1004 before ledger write", created_at: ts },
      { event_id: 1, worker_id: "worker-1", refund_id: "REF-SYN-003", event_type: "PROVIDER_TIMEOUT", detail: "Simulated legacy timeout after PTX-SYN-1003A; retry created duplicate PTX-SYN-1003B", created_at: ts },
    ];
  }

  function simReconcile() {
    const ledgerByPtx = {};
    for (const l of sim.ledger_entries) {
      (ledgerByPtx[l.provider_tx_id] ||= []).push(l);
    }
    const stlByRef = {};
    for (const s of sim.provider_settlements) {
      if (s.refund_id) (stlByRef[s.refund_id] ||= []).push(s);
    }
    const primarySeen = new Set();
    const seenPtx = new Set();
    const breakdownMap = {};
    const discrepancies = [];

    for (const s of sim.provider_settlements) {
      seenPtx.add(s.provider_tx_id);
      const matches = ledgerByPtx[s.provider_tx_id] || [];
      if (matches.length === 0) {
        const hasOtherLedger = s.refund_id && (primarySeen.has(s.refund_id) || (stlByRef[s.refund_id] || []).some(o => (ledgerByPtx[o.provider_tx_id] || []).length > 0));
        const cause = hasOtherLedger ? "DUPLICATE_PROVIDER_PAYOUT" : "UNRECORDED_PROVIDER_PAYOUT";
        discrepancies.push({ cause, provider_tx_id: s.provider_tx_id, refund_id: s.refund_id, customer_id: s.customer_id, usd_amount_cents: s.usd_amount_cents });
        const b = (breakdownMap[cause] ||= { cause, usd_amount_cents: 0, tx_count: 0, customers: new Set(), evidence: [] });
        b.usd_amount_cents += s.usd_amount_cents;
        b.tx_count += 1;
        b.customers.add(s.customer_id);
        b.evidence.push(s.provider_tx_id);
      } else {
        primarySeen.add(s.refund_id);
      }
    }

    const providerTotal = sim.provider_settlements.reduce((a, b) => a + b.usd_amount_cents, 0);
    const ledgerTotal = sim.ledger_entries.reduce((a, b) => a + b.usd_amount_cents, 0);
    const diff = providerTotal - ledgerTotal;
    const breakdown = Object.values(breakdownMap).map(b => ({
      cause: b.cause,
      usd_amount_cents: b.usd_amount_cents,
      usd_amount: (b.usd_amount_cents / 100).toFixed(2),
      tx_count: b.tx_count,
      customer_count: b.customers.size,
      evidence: b.evidence,
    }));
    const explained = breakdown.reduce((a, b) => a + b.usd_amount_cents, 0);

    return {
      provider_tx_count: sim.provider_settlements.length,
      ledger_entry_count: sim.ledger_entries.length,
      provider_total_usd_cents: providerTotal,
      ledger_total_usd_cents: ledgerTotal,
      discrepancy_usd_cents: diff,
      unexplained_remainder_usd_cents: diff - explained,
      reconciled_clean: diff === 0,
      breakdown,
      discrepancies,
    };
  }

  function simSubmitAndProcess(payload) {
    const safeMode = Boolean(payload.safe_mode);
    const amountCents = toCents(payload.amount);
    if (!payload.order_id || !payload.customer_id || !payload.idempotency_key || !(amountCents > 0)) {
      throw new Error("Validation failed: order_id, customer_id, idempotency_key, and positive amount are required.");
    }
    if (safeMode) {
      const existing = sim.requests.find(r => r.idempotency_key === payload.idempotency_key);
      if (existing) {
        return { deduplicated: true, refund: existing };
      }
    }
    const id = `REF-SIM-${String(sim.seq++).padStart(4, "0")}`;
    const workerId = `worker-${((sim.seq - 1) % 4) + 1}`;
    const ts = nowIso();
    const reqObj = {
      id,
      order_id: payload.order_id,
      customer_id: payload.customer_id,
      amount_cents: amountCents,
      currency: payload.currency,
      idempotency_key: payload.idempotency_key,
      fault_mode: payload.fault_mode || "normal",
      status: "QUEUED",
      provider_tx_id: null,
      attempt_count: 0,
    };
    sim.requests.unshift(reqObj);
    sim.queue.unshift({ queue_id: sim.seq, refund_id: id, status: "CLAIMED", claimed_by: workerId });

    const maxAttempts = 2;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      reqObj.attempt_count = attempt;
      if (reqObj.fault_mode === "force_fail") {
        reqObj.status = "FAILED";
        sim.worker_events.unshift({ event_id: sim.worker_events.length + 1, worker_id: workerId, refund_id: id, event_type: "PROVIDER_DECLINED", detail: "Simulated decline", created_at: ts });
        return { deduplicated: false, refund: reqObj };
      }
      if (reqObj.fault_mode === "transient_fail" && attempt === 1) {
        sim.worker_events.unshift({ event_id: sim.worker_events.length + 1, worker_id: workerId, refund_id: id, event_type: "RETRYABLE_ERROR", detail: "Simulated 503 on attempt 1", created_at: ts });
        continue;
      }

      let ptx;
      if (safeMode && sim.provider_charges[reqObj.idempotency_key]) {
        ptx = sim.provider_charges[reqObj.idempotency_key];
        sim.worker_events.unshift({ event_id: sim.worker_events.length + 1, worker_id: workerId, refund_id: id, event_type: "IDEMPOTENT_RECOVERY", detail: `Recovered existing ${ptx}`, created_at: ts });
      } else {
        ptx = `PTX-SIM-${Math.random().toString(16).slice(2, 10).toUpperCase()}`;
        if (safeMode) sim.provider_charges[reqObj.idempotency_key] = ptx;
        sim.provider_settlements.unshift({
          settlement_id: `STL-${Math.random().toString(16).slice(2, 8).toUpperCase()}`,
          provider_tx_id: ptx,
          refund_id: id,
          customer_id: reqObj.customer_id,
          amount_cents: amountCents,
          currency: reqObj.currency,
          usd_amount_cents: usdCents(amountCents, reqObj.currency),
          settled_at: ts,
          source: "browser_sim",
        });
      }

      if (reqObj.fault_mode === "timeout_after_charge" && attempt === 1) {
        sim.worker_events.unshift({ event_id: sim.worker_events.length + 1, worker_id: workerId, refund_id: id, event_type: "RETRYABLE_ERROR", detail: `Provider committed ${ptx} then timed out`, created_at: ts });
        continue;
      }

      if (reqObj.fault_mode === "crash_after_charge" && !safeMode) {
        reqObj.status = "FAILED";
        sim.worker_events.unshift({ event_id: sim.worker_events.length + 1, worker_id: workerId, refund_id: id, event_type: "WORKER_CRASH_SIMULATED", detail: `Crashed after ${ptx} before ledger write`, created_at: ts });
        return { deduplicated: false, refund: reqObj };
      }

      sim.ledger_entries.unshift({
        entry_id: `LED-${Math.random().toString(16).slice(2, 8).toUpperCase()}`,
        refund_id: id,
        customer_id: reqObj.customer_id,
        provider_tx_id: ptx,
        amount_cents: amountCents,
        currency: reqObj.currency,
        usd_amount_cents: usdCents(amountCents, reqObj.currency),
        fx_rate: FX[reqObj.currency].toFixed(4),
        recorded_at: ts,
      });
      reqObj.status = "SUCCEEDED";
      reqObj.provider_tx_id = ptx;
      sim.worker_events.unshift({ event_id: sim.worker_events.length + 1, worker_id: workerId, refund_id: id, event_type: "LEDGER_RECORDED", detail: `Recorded ${ptx} on attempt ${attempt}`, created_at: ts });
      return { deduplicated: false, refund: reqObj };
    }
    return { deduplicated: false, refund: reqObj };
  }

  function simGetState() {
    return {
      mode: "browser_simulation",
      requests: sim.requests,
      queue: sim.queue,
      ledger_entries: sim.ledger_entries,
      provider_settlements: sim.provider_settlements,
      worker_events: sim.worker_events,
      reconciliation: simReconcile(),
    };
  }

  async function detectBackend() {
    try {
      const resp = await fetch("/health", { cache: "no-store" });
      if (resp.ok) {
        const data = await resp.json();
        if (data.status === "ok") {
          backendOnline = true;
          const badge = document.getElementById("runtime-badge");
          badge.textContent = "Backend: Local Python + SQLite";
          badge.className = "badge badge-safe";
          const st = await (await fetch("/api/state")).json();
          render(st);
          return;
        }
      }
    } catch (_) {
      // Static GitHub Pages fallback
    }
    backendOnline = false;
    const badge = document.getElementById("runtime-badge");
    badge.textContent = "Browser Simulation Mode (Static Host)";
    badge.className = "badge badge-warn";
    simSeedBaseline(true);
    render(simGetState());
  }

  async function postRefund(payload) {
    if (backendOnline) {
      const resp = await fetch("/api/refunds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || "Request failed");
      render(data.state);
      return data;
    }
    const res = simSubmitAndProcess(payload);
    render(simGetState());
    return res;
  }

  async function resetState(includeBaseline) {
    if (backendOnline) {
      const resp = await fetch("/api/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ include_buggy_baseline: includeBaseline }),
      });
      const data = await resp.json();
      render(data.state);
      return;
    }
    simSeedBaseline(includeBaseline);
    render(simGetState());
  }

  function showBanner(msg) {
    const el = document.getElementById("action-banner");
    el.textContent = msg;
    el.classList.remove("hidden");
  }

  function render(state) {
    currentState = state;
    const recon = state.reconciliation;
    document.getElementById("stat-requests").textContent = state.requests.length;
    document.getElementById("stat-queue").textContent = state.queue.length;
    document.getElementById("stat-settlements").textContent = state.provider_settlements.length;
    document.getElementById("stat-ledger").textContent = state.ledger_entries.length;

    const pCents = recon.provider_total_usd_cents;
    const lCents = recon.ledger_total_usd_cents;
    const dCents = recon.discrepancy_usd_cents;
    const uCents = recon.unexplained_remainder_usd_cents;

    document.getElementById("kpi-provider").textContent = fmtUsd(pCents);
    document.getElementById("kpi-ledger").textContent = fmtUsd(lCents);
    document.getElementById("kpi-diff").textContent = fmtUsd(dCents);
    document.getElementById("kpi-unexplained").textContent = fmtUsd(uCents);

    const pill = document.getElementById("recon-pill");
    pill.textContent = recon.reconciled_clean ? "Reconciled ($0.00 diff)" : `Discrepancy: ${fmtUsd(dCents)}`;
    pill.className = `badge ${recon.reconciled_clean ? "badge-safe" : "badge-bad"}`;

    const bdBody = document.getElementById("breakdown-body");
    if (!recon.breakdown.length) {
      bdBody.innerHTML = `<tr><td colspan="5">No discrepancies found.</td></tr>`;
    } else {
      bdBody.innerHTML = recon.breakdown
        .map(b => `<tr><td class="mono">${b.cause}</td><td class="mono">${fmtUsd(b.usd_amount_cents)}</td><td>${b.tx_count}</td><td>${b.customer_count}</td><td class="mono">${b.evidence.join(", ")}</td></tr>`)
        .join("");
    }
    renderTab();
  }

  function renderTab() {
    if (!currentState) return;
    const box = document.getElementById("tab-content");
    if (activeTab === "requests") {
      box.innerHTML = `<table><thead><tr><th>Refund ID</th><th>Order</th><th>Customer</th><th>Amount</th><th>Idempotency Key</th><th>Fault Mode</th><th>Status</th><th>Provider TX</th></tr></thead><tbody>${
        currentState.requests.map(r => `<tr><td class="mono">${r.id}</td><td class="mono">${r.order_id}</td><td class="mono">${r.customer_id}</td><td class="mono">${(r.amount_cents/100).toFixed(2)} ${r.currency}</td><td class="mono">${r.idempotency_key}</td><td class="mono">${r.fault_mode}</td><td>${r.status}</td><td class="mono">${r.provider_tx_id || "—"}</td></tr>`).join("")
      }</tbody></table>`;
    } else if (activeTab === "settlements") {
      box.innerHTML = `<table><thead><tr><th>Settlement ID</th><th>Provider TX</th><th>Refund ID</th><th>Customer</th><th>Amount</th><th>USD</th><th>Source</th></tr></thead><tbody>${
        currentState.provider_settlements.map(s => `<tr><td class="mono">${s.settlement_id}</td><td class="mono">${s.provider_tx_id}</td><td class="mono">${s.refund_id}</td><td class="mono">${s.customer_id}</td><td class="mono">${(s.amount_cents/100).toFixed(2)} ${s.currency}</td><td class="mono">${fmtUsd(s.usd_amount_cents)}</td><td>${s.source}</td></tr>`).join("")
      }</tbody></table>`;
    } else if (activeTab === "ledger") {
      box.innerHTML = `<table><thead><tr><th>Entry ID</th><th>Refund ID</th><th>Customer</th><th>Provider TX</th><th>Amount</th><th>FX Rate</th><th>USD</th></tr></thead><tbody>${
        currentState.ledger_entries.map(l => `<tr><td class="mono">${l.entry_id}</td><td class="mono">${l.refund_id}</td><td class="mono">${l.customer_id}</td><td class="mono">${l.provider_tx_id}</td><td class="mono">${(l.amount_cents/100).toFixed(2)} ${l.currency}</td><td class="mono">${l.fx_rate}</td><td class="mono">${fmtUsd(l.usd_amount_cents)}</td></tr>`).join("")
      }</tbody></table>`;
    } else if (activeTab === "events") {
      box.innerHTML = `<table><thead><tr><th>Worker</th><th>Refund ID</th><th>Event</th><th>Detail</th><th>Timestamp</th></tr></thead><tbody>${
        currentState.worker_events.map(e => `<tr><td class="mono">${e.worker_id}</td><td class="mono">${e.refund_id}</td><td class="mono">${e.event_type}</td><td>${e.detail}</td><td class="mono">${e.created_at}</td></tr>`).join("")
      }</tbody></table>`;
    } else {
      box.innerHTML = `<div class="lacking-box">
        <strong>What Is Lacking Compared to the Full Nexgile Assessment Prompt:</strong>
        <ul>
          <li><strong>Original Repository &amp; Historical Data:</strong> Nexgile's actual <code>data/ledger.db</code>, <code>data/settlements/</code>, <code>data/fx_rates.csv</code>, <code>logs/worker/</code>, <code>RUNBOOK.md</code>, and <code>scripts/clawback.py</code> were not present in any local directory or remote repo, so this workbench uses <strong>synthetic test fixtures</strong>.</li>
          <li><strong>$41,212.87 Forensic Close Dataset:</strong> Real October close transactions and the 37-customer claim cannot be verified without Nexgile's actual database and settlement CSVs.</li>
          <li><strong>Truncated Specification Tail:</strong> The original prompt cut off at <code>- Duplicate client</code> under <code>Phase 5 &gt; A. Idempotency</code>, so later sections beyond that line were not provided.</li>
          <li><strong>GitHub Pages Hosting Limitation:</strong> GitHub Pages serves static assets only; the live URL runs this workbench in Browser Simulation Mode, while the real Python/SQLite 4-thread backend runs locally via <code>python -m checkout.app</code>.</li>
        </ul>
      </div>`;
    }
  }

  document.getElementById("safe-mode-toggle").addEventListener("change", (e) => {
    const safe = e.target.checked;
    const badge = document.getElementById("mode-badge");
    badge.textContent = safe ? "Mode: Safe (Repaired)" : "Mode: Legacy Buggy (Fault Demo)";
    badge.className = `badge ${safe ? "badge-safe" : "badge-bad"}`;
  });

  document.getElementById("refund-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const payload = {
        order_id: document.getElementById("order_id").value.trim(),
        customer_id: document.getElementById("customer_id").value.trim(),
        amount: document.getElementById("amount").value,
        currency: document.getElementById("currency").value,
        idempotency_key: document.getElementById("idempotency_key").value.trim(),
        fault_mode: document.getElementById("fault_mode").value,
        safe_mode: document.getElementById("safe-mode-toggle").checked,
      };
      const res = await postRefund(payload);
      showBanner(res.deduplicated
        ? `Deduplicated! Returned existing refund ${res.refund.id} (no duplicate payout).`
        : `Processed refund ${res.refund.id} (${res.refund.status}).`);
    } catch (err) {
      showBanner(`Error: ${err.message}`);
    }
  });

  document.getElementById("btn-dup-retry").addEventListener("click", async () => {
    const safe = document.getElementById("safe-mode-toggle").checked;
    const base = {
      order_id: document.getElementById("order_id").value.trim(),
      customer_id: document.getElementById("customer_id").value.trim(),
      amount: document.getElementById("amount").value,
      currency: document.getElementById("currency").value,
      idempotency_key: document.getElementById("idempotency_key").value.trim(),
      fault_mode: "normal",
      safe_mode: safe,
    };
    await postRefund(base);
    const second = await postRefund(base);
    showBanner(second.deduplicated
      ? `Safe Mode blocked duplicate client retry for key ${base.idempotency_key}.`
      : `Legacy Buggy Mode allowed duplicate payout for key ${base.idempotency_key}!`);
  });

  document.getElementById("btn-batch").addEventListener("click", async () => {
    const safe = document.getElementById("safe-mode-toggle").checked;
    const batchTag = Date.now().toString().slice(-4);
    for (let i = 1; i <= 8; i++) {
      await postRefund({
        order_id: `ORD-B${batchTag}-${i}`,
        customer_id: `CUST-${100 + (i % 4)}`,
        amount: (25 * i).toFixed(2),
        currency: i % 3 === 0 ? "EUR" : i % 5 === 0 ? "GBP" : "USD",
        idempotency_key: `idem-b${batchTag}-${i}`,
        fault_mode: i === 3 ? "timeout_after_charge" : i === 6 ? "transient_fail" : "normal",
        safe_mode: safe,
      });
    }
    showBanner(`Processed 8-refund batch across 4 workers in ${safe ? "Safe" : "Legacy Buggy"} mode.`);
  });

  document.getElementById("btn-seed-baseline").addEventListener("click", async () => {
    await resetState(true);
    showBanner("Loaded synthetic baseline discrepancy fixtures (duplicate timeout + crashed worker).");
  });

  document.getElementById("btn-reset-clean").addEventListener("click", async () => {
    await resetState(false);
    showBanner("Reset workbench to clean empty state ($0.00 discrepancy).");
  });

  document.getElementById("btn-download-report").addEventListener("click", () => {
    if (!currentState) return;
    const blob = new Blob([JSON.stringify(currentState.reconciliation, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "synthetic_reconciliation_report.json";
    a.click();
  });

  document.querySelectorAll(".tab").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      activeTab = btn.dataset.tab;
      renderTab();
    });
  });

  detectBackend();
})();
