/* NEXGILE APEX — Main React 18 Financial Intelligence Application */
(() => {
  const { createElement: h, useCallback, useEffect, useMemo, useState } = React;
  const {
    fmtUsd,
    TiltCard,
    MagneticButton,
    AnimatedCounter,
    ApexFinancialCore,
    IntegrityMatrix,
    TransactionTraceDrawer,
  } = window.NexgileComponents;

  const NAV_ITEMS = [
    { id: "command", icon: "◈", label: "Executive Command" },
    { id: "reconciliation", icon: "⚖", label: "Reconciliation Center" },
    { id: "transactions", icon: "▤", label: "Transaction Intel" },
    { id: "journey", icon: "⟿", label: "Refund Journey 3D" },
    { id: "workers", icon: "⚙", label: "Worker Operations" },
    { id: "lab", icon: "⚡", label: "Fault Injection Lab" },
    { id: "recovery", icon: "✦", label: "Customer Impact" },
  ];

  function genIdemKey(prefix = "idem-apex") {
    return `${prefix}-${Date.now().toString(36).slice(-4)}-${Math.random().toString(36).slice(2, 6)}`;
  }

  function ApexApp() {
    const [sim] = useState(() => window.NexgileSimEngine.createBrowserSimulator());
    const [backendOnline, setBackendOnline] = useState(false);
    const [state, setState] = useState(null);
    const [activeView, setActiveView] = useState("command");
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    const [mobileNavOpen, setMobileNavOpen] = useState(false);
    const [safeMode, setSafeMode] = useState(true);
    const [selectedRefundId, setSelectedRefundId] = useState(null);
    const [banner, setBanner] = useState(null);

    // Search & filter state for Transaction Intelligence
    const [searchQuery, setSearchQuery] = useState("");
    const [statusFilter, setStatusFilter] = useState("ALL");
    const [currencyFilter, setCurrencyFilter] = useState("ALL");

    // Fault Injection Lab form state
    const [form, setForm] = useState({
      order_id: "ORD-2026-501",
      customer_id: "CUST-501",
      amount: "125.00",
      currency: "USD",
      idempotency_key: "idem-cust-501",
      fault_mode: "normal",
      reason: "Customer refund",
    });
    const [autoFreshKeyOnEdit, setAutoFreshKeyOnEdit] = useState(true);

    const notify = useCallback((message, isError = false) => {
      setBanner({ message, isError });
    }, []);

    useEffect(() => {
      let active = true;
      async function boot() {
        try {
          const resp = await fetch("/health", { cache: "no-store" });
          if (resp.ok) {
            const info = await resp.json();
            if (info.status === "ok") {
              const stResp = await fetch("/api/state", { cache: "no-store" });
              const stData = await stResp.json();
              if (active) {
                setBackendOnline(true);
                setState(stData);
              }
              return;
            }
          }
        } catch (_) {
          // Static GitHub Pages fallback
        }
        if (active) {
          setBackendOnline(false);
          setState(sim.seedBaseline(true));
        }
      }
      boot();
      return () => { active = false; };
    }, [sim]);

    const submitRefund = useCallback(async (payload) => {
      try {
        if (backendOnline) {
          const resp = await fetch("/api/refunds", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          const data = await resp.json();
          if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
          setState(data.state);
          notify(data.deduplicated
            ? `Idempotent replay: returned existing ${data.refund.id} for ${data.refund.customer_id} (no duplicate payout).`
            : `Processed ${data.refund.id} for ${data.refund.customer_id} (${data.refund.status}).`);
          return data;
        }
        const res = sim.submitRefund(payload);
        setState(res.state);
        notify(res.deduplicated
          ? `Idempotent replay: returned existing ${res.refund.id} for ${res.refund.customer_id}.`
          : `Processed ${res.refund.id} for ${res.refund.customer_id} (${res.refund.status}).`);
        return res;
      } catch (err) {
        notify(err.message, true);
        return null;
      }
    }, [backendOnline, sim, notify]);

    const updateCustomer = useCallback(async (refundId, patch) => {
      try {
        if (backendOnline) {
          const resp = await fetch(`/api/refunds/${encodeURIComponent(refundId)}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(patch),
          });
          const data = await resp.json();
          if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
          setState(data.state);
          notify(`Updated customer details for ${refundId} → ${data.refund.customer_id} (${data.refund.communication_status}).`);
          return;
        }
        const res = sim.updateCustomer(refundId, patch);
        setState(res.state);
        notify(`Updated customer details for ${refundId} → ${res.refund.customer_id} (${res.refund.communication_status}).`);
      } catch (err) {
        notify(err.message, true);
      }
    }, [backendOnline, sim, notify]);

    const recoverPayout = useCallback(async (refundId, providerTxId) => {
      try {
        if (backendOnline) {
          const resp = await fetch("/api/recover", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refund_id: refundId, provider_tx_id: providerTxId }),
          });
          const data = await resp.json();
          if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
          setState(data.state);
          notify(`Recovered missing ledger entry for ${refundId} (${providerTxId}).`);
          return;
        }
        const res = sim.recoverPayout(refundId, providerTxId);
        setState(res.state);
        notify(`Recovered missing ledger entry for ${refundId} (${providerTxId}).`);
      } catch (err) {
        notify(err.message, true);
      }
    }, [backendOnline, sim, notify]);

    const resetWorkspace = useCallback(async (includeBaseline) => {
      if (backendOnline) {
        const resp = await fetch("/api/reset", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ include_buggy_baseline: includeBaseline }),
        });
        const data = await resp.json();
        setState(data.state);
      } else {
        setState(sim.seedBaseline(includeBaseline));
      }
      notify(includeBaseline
        ? "Loaded synthetic baseline discrepancy fixtures ($428.08 variance)."
        : "Reset workspace to clean empty state ($0.00 discrepancy).");
    }, [backendOnline, sim, notify]);

    function updateFormField(field, val) {
      setForm(prev => {
        const next = { ...prev, [field]: val };
        if (autoFreshKeyOnEdit && ["customer_id", "order_id", "amount", "currency"].includes(field)) {
          next.idempotency_key = genIdemKey("idem");
        }
        return next;
      });
    }

    const filteredRequests = useMemo(() => {
      if (!state) return [];
      const q = searchQuery.trim().toLowerCase();
      return state.requests.filter(r => {
        if (statusFilter !== "ALL" && r.status !== statusFilter) return false;
        if (currencyFilter !== "ALL" && r.currency !== currencyFilter) return false;
        if (!q) return true;
        return (
          r.id.toLowerCase().includes(q) ||
          r.customer_id.toLowerCase().includes(q) ||
          r.order_id.toLowerCase().includes(q) ||
          (r.provider_tx_id || "").toLowerCase().includes(q) ||
          r.idempotency_key.toLowerCase().includes(q)
        );
      });
    }, [state, searchQuery, statusFilter, currencyFilter]);

    const workerMetrics = useMemo(() => {
      const workers = ["worker-1", "worker-2", "worker-3", "worker-4"].map(id => ({
        id,
        claimed: 0,
        succeeded: 0,
        retries: 0,
        failures: 0,
        lastEvent: "Idle",
      }));
      if (!state) return workers;
      const map = Object.fromEntries(workers.map(w => [w.id, w]));
      for (const q of state.queue) {
        if (q.claimed_by && map[q.claimed_by]) map[q.claimed_by].claimed += 1;
      }
      for (const ev of state.worker_events.slice().reverse()) {
        const w = map[ev.worker_id];
        if (!w) continue;
        w.lastEvent = `${ev.event_type} (${ev.refund_id})`;
        if (ev.event_type === "LEDGER_RECORDED" || ev.event_type === "IDEMPOTENT_RECOVERY") w.succeeded += 1;
        if (ev.event_type.includes("RETRY") || ev.event_type.includes("TIMEOUT")) w.retries += 1;
        if (ev.event_type.includes("CRASH") || ev.event_type.includes("DECLINED")) w.failures += 1;
      }
      return workers;
    }, [state]);

    const customerImpactRows = useMemo(() => {
      if (!state) return [];
      const byCust = {};
      for (const d of state.reconciliation.discrepancies) {
        const entry = (byCust[d.customer_id] ||= {
          customer_id: d.customer_id,
          duplicate_usd_cents: 0,
          unrecorded_usd_cents: 0,
          refund_ids: new Set(),
          provider_txs: [],
          causes: new Set(),
        });
        entry.refund_ids.add(d.refund_id);
        entry.provider_txs.push({ refund_id: d.refund_id, ptx: d.provider_tx_id, cause: d.cause });
        entry.causes.add(d.cause);
        if (d.cause === "DUPLICATE_PROVIDER_PAYOUT") entry.duplicate_usd_cents += d.usd_amount_cents;
        else entry.unrecorded_usd_cents += d.usd_amount_cents;
      }
      return Object.values(byCust).map(item => {
        const refId = Array.from(item.refund_ids)[0];
        const req = state.requests.find(r => r.id === refId);
        return {
          ...item,
          primary_refund_id: refId,
          communication_status: req ? (req.communication_status || "PENDING") : "PENDING",
          unrecorded_tx: item.provider_txs.find(t => t.cause === "UNRECORDED_PROVIDER_PAYOUT") || null,
          recommendation: item.duplicate_usd_cents > 0
            ? "Finance review + customer outreach (duplicate payout confirmed)"
            : "Backfill internal ledger entry (valid payout, DO NOT clawback)",
        };
      });
    }, [state]);

    if (!state) {
      return h("div", { className: "boot-skeleton" }, h("div", { className: "boot-brand" }, "NEXGILE APEX"), h("div", { className: "boot-sub" }, "Synchronizing ledger state…"));
    }

    const recon = state.reconciliation;
    const isClean = recon.reconciled_clean;

    function exportJson() {
      const blob = new Blob([JSON.stringify(recon, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "nexgile_apex_reconciliation.json";
      a.click();
    }

    async function runBatch() {
      const tag = Date.now().toString().slice(-4);
      for (let i = 1; i <= 6; i++) {
        await submitRefund({
          order_id: `ORD-B${tag}-${i}`,
          customer_id: `CUST-${600 + i}`,
          amount: (35 * i).toFixed(2),
          currency: i % 3 === 0 ? "EUR" : i % 2 === 0 ? "GBP" : "USD",
          idempotency_key: `idem-b${tag}-${i}`,
          fault_mode: i === 2 ? "timeout_after_charge" : i === 4 ? "transient_fail" : "normal",
          reason: "Batch simulation",
          safe_mode: safeMode,
        });
      }
    }

    return h(
      "div",
      null,
      h(
        "div",
        { className: "disclaimer-ribbon" },
        h("span", null, h("strong", null, "SYNTHETIC SANDBOX DATA:"), " Nexgile's original October close repository ($41,212.87) was not supplied. All values below are computed live from real application state using synthetic test fixtures."),
        h("span", { className: "mono" }, "Every Transaction. Every Dollar. Accounted For.")
      ),
      h(
        "div",
        { className: `apex-shell ${sidebarCollapsed ? "sidebar-collapsed" : ""}` },
        h(
          "aside",
          { className: `apex-sidebar ${mobileNavOpen ? "mobile-open" : ""}`, "aria-label": "Primary navigation" },
          h(
            "div",
            { className: "brand-block" },
            h(
              "div",
              { className: "brand-mark" },
              h("div", { className: "brand-crest" }, "NX"),
              !sidebarCollapsed && h("div", null, h("div", { className: "brand-title" }, "NEXGILE APEX"), h("div", { className: "brand-tag" }, "FINANCIAL COMMAND"))
            ),
            h("button", { className: "collapse-btn", onClick: () => setSidebarCollapsed(v => !v), title: "Toggle sidebar" }, sidebarCollapsed ? "»" : "«")
          ),
          h(
            "nav",
            { className: "nav-list" },
            NAV_ITEMS.map(item =>
              h(
                "button",
                {
                  key: item.id,
                  className: `nav-item ${activeView === item.id ? "active" : ""}`,
                  onClick: () => { setActiveView(item.id); setMobileNavOpen(false); },
                },
                h("span", { className: "nav-icon" }, item.icon),
                !sidebarCollapsed && h("span", { className: "nav-label" }, item.label)
              )
            )
          ),
          !sidebarCollapsed && h(
            "div",
            { className: "sidebar-footer" },
            h("div", null, "FX Basis: USD=1.0000 · EUR=1.0850 · GBP=1.2720"),
            h("div", { className: "mono" }, `Queue Depth: ${state.queue.length} · Events: ${state.worker_events.length}`)
          )
        ),

        h(
          "div",
          { className: "apex-main" },
          h(
            "header",
            { className: "topbar" },
            h(
              "div",
              { className: "topbar-left" },
              h("button", { className: "mobile-menu-btn", onClick: () => setMobileNavOpen(v => !v) }, "☰"),
              h("div", null,
                h("h1", { className: "page-title" }, NAV_ITEMS.find(n => n.id === activeView)?.label || "NEXGILE APEX"),
                h("p", { className: "page-sub" }, "Every Transaction. Every Dollar. Accounted For.")
              )
            ),
            h(
              "div",
              { className: "topbar-pills" },
              h("span", { className: `pill ${backendOnline ? "pill-mint" : "pill-amber"}` }, h("span", { className: "dot" }), backendOnline ? "Live Python + SQLite" : "Browser Simulation (GitHub Pages)"),
              h("button", {
                className: `pill ${safeMode ? "pill-mint" : "pill-coral"}`,
                style: { cursor: "pointer" },
                onClick: () => setSafeMode(v => !v),
                title: "Toggle between Repaired Safe Mode and Legacy Buggy Mode",
              }, h("span", { className: "dot" }), safeMode ? "Safe Mode: Repaired" : "Mode: Legacy Buggy"),
              h("span", { className: `pill ${isClean ? "pill-mint" : "pill-coral"}` }, isClean ? "Reconciled ($0.00)" : `Variance ${fmtUsd(recon.discrepancy_usd_cents)}`)
            )
          ),

          h(
            "main",
            { className: "view-container", key: activeView },
            banner && h(
              "div",
              { className: `status-banner ${banner.isError ? "error" : ""}`, role: "status" },
              h("span", null, banner.message),
              h(MagneticButton, { className: "btn-sm", onClick: () => setBanner(null) }, "Dismiss")
            ),

            activeView === "command" && h(
              React.Fragment,
              null,
              h(
                "div",
                { className: "kpi-grid" },
                h(TiltCard, { accent: "gold" }, h("div", { className: "kpi-label" }, "Total Provider Payouts"), h("div", { className: "kpi-value" }, h(AnimatedCounter, { value: recon.provider_total_usd_cents, isUsdCents: true })), h("div", { className: "kpi-meta mono" }, `${recon.provider_tx_count} settlement rows`)),
                h(TiltCard, { accent: "mint" }, h("div", { className: "kpi-label" }, "Total Ledger Records"), h("div", { className: "kpi-value" }, h(AnimatedCounter, { value: recon.ledger_total_usd_cents, isUsdCents: true })), h("div", { className: "kpi-meta mono" }, `${recon.ledger_entry_count} ledger rows`)),
                h(TiltCard, { accent: isClean ? "mint" : "coral" }, h("div", { className: "kpi-label" }, "Financial Discrepancy"), h("div", { className: "kpi-value", style: { color: isClean ? "#00E6A0" : "#FA6175" } }, h(AnimatedCounter, { value: recon.discrepancy_usd_cents, isUsdCents: true })), h("div", { className: "kpi-meta mono" }, `Unexplained: ${fmtUsd(recon.unexplained_remainder_usd_cents)}`)),
                h(TiltCard, null, h("div", { className: "kpi-label" }, "Transaction Volume"), h("div", { className: "kpi-value" }, h(AnimatedCounter, { value: state.requests.length })), h("div", { className: "kpi-meta" }, "4 Parallel Workers Online"))
              ),
              h(
                "div",
                { className: "split-grid" },
                h(ApexFinancialCore, { state }),
                h(
                  TiltCard,
                  null,
                  h("div", { className: "section-header" }, h("h2", null, "Quick Executive Controls"), h("span", { className: "pill pill-gold" }, "Live State")),
                  h("p", { className: "section-sub", style: { marginTop: 0 } }, "Test customer updates, fault injection, and reconciliation directly from this console."),
                  h("div", { className: "inline-row", style: { marginBottom: "12px" } },
                    h(MagneticButton, { className: "btn-mint", onClick: () => setActiveView("lab") }, "Open Fault Lab"),
                    h(MagneticButton, { className: "btn-gold", onClick: () => setActiveView("transactions") }, "Edit / Inspect Customers"),
                    h(MagneticButton, { onClick: () => resetWorkspace(true) }, "Seed Discrepancy"),
                    h(MagneticButton, { onClick: () => resetWorkspace(false) }, "Clean Reset")
                  ),
                  h("h3", { style: { fontSize: "0.84rem", color: "#C6A66B", margin: "12px 0 8px" } }, "Root-Cause Discrepancy Breakdown"),
                  h("div", { className: "table-wrap" },
                    h("table", null,
                      h("thead", null, h("tr", null, h("th", null, "Cause"), h("th", null, "USD"), h("th", null, "Tx"), h("th", null, "Cust"))),
                      h("tbody", null,
                        recon.breakdown.length === 0
                          ? h("tr", null, h("td", { colSpan: 4, style: { color: "#00E6A0" } }, "Zero variance — all provider payouts match internal ledger."))
                          : recon.breakdown.map(b => h("tr", { key: b.cause }, h("td", { className: "mono" }, b.cause), h("td", { className: "mono", style: { color: "#FA6175" } }, fmtUsd(b.usd_amount_cents)), h("td", null, b.tx_count), h("td", null, b.customer_count)))
                      )
                    )
                  )
                )
              ),
              h(IntegrityMatrix, { state, onSelectRefund: setSelectedRefundId })
            ),

            activeView === "reconciliation" && h(
              React.Fragment,
              null,
              h(
                "div",
                { className: "two-col" },
                h(
                  TiltCard,
                  { accent: isClean ? "mint" : "coral" },
                  h("div", { className: "section-header" }, h("h2", null, "Provider vs. Ledger Comparison"), h(MagneticButton, { className: "btn-sm btn-gold", onClick: exportJson }, "Export JSON")),
                  h("div", { className: "kpi-grid" },
                    h("div", null, h("div", { className: "kpi-label" }, "Provider Total"), h("div", { className: "kpi-value mono" }, fmtUsd(recon.provider_total_usd_cents))),
                    h("div", null, h("div", { className: "kpi-label" }, "Ledger Total"), h("div", { className: "kpi-value mono" }, fmtUsd(recon.ledger_total_usd_cents))),
                    h("div", null, h("div", { className: "kpi-label" }, "Difference"), h("div", { className: "kpi-value mono", style: { color: isClean ? "#00E6A0" : "#FA6175" } }, fmtUsd(recon.discrepancy_usd_cents))),
                    h("div", null, h("div", { className: "kpi-label" }, "Unexplained"), h("div", { className: "kpi-value mono" }, fmtUsd(recon.unexplained_remainder_usd_cents)))
                  )
                ),
                h(
                  TiltCard,
                  null,
                  h("div", { className: "section-header" }, h("h2", null, "Evidence-Linked Discrepancies")),
                  h("div", { className: "table-wrap" },
                    h("table", null,
                      h("thead", null, h("tr", null, h("th", null, "Cause"), h("th", null, "Customer"), h("th", null, "Provider TX"), h("th", null, "USD"), h("th", null, "Trace"))),
                      h("tbody", null,
                        recon.discrepancies.length === 0
                          ? h("tr", null, h("td", { colSpan: 5, style: { color: "#00E6A0" } }, "No discrepancies."))
                          : recon.discrepancies.map(d =>
                              h("tr", { key: d.provider_tx_id },
                                h("td", { className: "mono" }, d.cause),
                                h("td", { className: "mono" }, d.customer_id),
                                h("td", { className: "mono" }, d.provider_tx_id),
                                h("td", { className: "mono", style: { color: "#FA6175" } }, fmtUsd(d.usd_amount_cents)),
                                h("td", null, d.refund_id ? h(MagneticButton, { className: "btn-sm", onClick: () => setSelectedRefundId(d.refund_id) }, "Inspect") : "—")
                              )
                            )
                      )
                    )
                  )
                )
              ),
              h(IntegrityMatrix, { state, onSelectRefund: setSelectedRefundId })
            ),

            activeView === "transactions" && h(
              TiltCard,
              null,
              h("div", { className: "section-header" },
                h("div", null, h("h2", null, "Transaction Intelligence"), h("div", { className: "section-sub" }, "Search, inspect traces, or edit customer details (updates reflect across all modules immediately)")),
                h("div", { className: "inline-row" },
                  h("input", { className: "search-input", placeholder: "Search customer, order, refund, PTX…", value: searchQuery, onChange: e => setSearchQuery(e.target.value) }),
                  h("select", { className: "search-input", value: statusFilter, onChange: e => setStatusFilter(e.target.value) },
                    h("option", { value: "ALL" }, "All Statuses"),
                    h("option", { value: "SUCCEEDED" }, "SUCCEEDED"),
                    h("option", { value: "FAILED" }, "FAILED"),
                    h("option", { value: "QUEUED" }, "QUEUED")
                  ),
                  h("select", { className: "search-input", value: currencyFilter, onChange: e => setCurrencyFilter(e.target.value) },
                    h("option", { value: "ALL" }, "All Currencies"),
                    h("option", { value: "USD" }, "USD"),
                    h("option", { value: "EUR" }, "EUR"),
                    h("option", { value: "GBP" }, "GBP")
                  )
                )
              ),
              h("div", { className: "table-wrap" },
                h("table", null,
                  h("thead", null, h("tr", null, h("th", null, "Refund ID"), h("th", null, "Customer"), h("th", null, "Order"), h("th", null, "Amount"), h("th", null, "Status"), h("th", null, "Provider TX"), h("th", null, "Ledger Ref"), h("th", null, "Comm"), h("th", null, "Actions"))),
                  h("tbody", null,
                    filteredRequests.map(r => {
                      const led = state.ledger_entries.find(l => l.refund_id === r.id);
                      return h("tr", { key: r.id },
                        h("td", { className: "mono" }, r.id),
                        h("td", { className: "mono", style: { color: "#C6A66B" } }, r.customer_id),
                        h("td", { className: "mono" }, r.order_id),
                        h("td", { className: "mono" }, `${(r.amount_cents / 100).toFixed(2)} ${r.currency}`),
                        h("td", null, h("span", { className: `pill ${r.status === "SUCCEEDED" ? "pill-mint" : "pill-coral"}` }, r.status)),
                        h("td", { className: "mono" }, r.provider_tx_id || "—"),
                        h("td", { className: "mono" }, led ? led.entry_id : "MISSING"),
                        h("td", { className: "mono" }, r.communication_status || "PENDING"),
                        h("td", null, h(MagneticButton, { className: "btn-sm btn-gold", onClick: () => setSelectedRefundId(r.id) }, "Trace / Edit"))
                      );
                    })
                  )
                )
              )
            ),

            activeView === "journey" && h(
              React.Fragment,
              null,
              h(
                TiltCard,
                null,
                h("div", { className: "section-header" }, h("h2", null, "3D Refund Journey Pipeline"), h("span", { className: "section-sub" }, "End-to-end live stage telemetry & anomaly highlighting")),
                h(
                  "div",
                  { className: "journey-stage" },
                  h("div", { className: "journey-node node-ok" }, h("div", { className: "kpi-label" }, "1. Checkout API"), h("div", { className: "kpi-value mono" }, state.requests.length), h("div", { className: "kpi-meta" }, safeMode ? "Strict Idempotency + 409 Check" : "Unprotected Enqueue")),
                  h("div", { className: "journey-link" }, h("div", { className: "flow-pulse" })),
                  h("div", { className: "journey-node node-ok" }, h("div", { className: "kpi-label" }, "2. Refund Queue"), h("div", { className: "kpi-value mono" }, state.queue.length), h("div", { className: "kpi-meta" }, "SQLite WAL Queue")),
                  h("div", { className: "journey-link" }, h("div", { className: "flow-pulse" })),
                  h("div", { className: `journey-node ${workerMetrics.some(w => w.failures > 0) ? "node-alert" : "node-ok"}` }, h("div", { className: "kpi-label" }, "3. 4 Parallel Workers"), h("div", { className: "kpi-value mono" }, "4"), h("div", { className: "kpi-meta" }, safeMode ? "Atomic BEGIN IMMEDIATE Claim" : "Race-Prone Claim")),
                  h("div", { className: "journey-link" }, h("div", { className: "flow-pulse" })),
                  h("div", { className: `journey-node ${recon.breakdown.some(b => b.cause === "DUPLICATE_PROVIDER_PAYOUT") ? "node-alert" : "node-ok"}` }, h("div", { className: "kpi-label" }, "4. Payment Provider"), h("div", { className: "kpi-value mono" }, recon.provider_tx_count), h("div", { className: "kpi-meta" }, fmtUsd(recon.provider_total_usd_cents))),
                  h("div", { className: "journey-link" }, h("div", { className: "flow-pulse" })),
                  h("div", { className: `journey-node ${isClean ? "node-ok" : "node-alert"}` }, h("div", { className: "kpi-label" }, "5. Ledger Database"), h("div", { className: "kpi-value mono" }, recon.ledger_entry_count), h("div", { className: "kpi-meta" }, fmtUsd(recon.ledger_total_usd_cents)))
                )
              ),
              h(ApexFinancialCore, { state })
            ),

            activeView === "workers" && h(
              React.Fragment,
              null,
              h(
                "div",
                { className: "workers-grid" },
                workerMetrics.map(w =>
                  h(TiltCard, { key: w.id, accent: w.failures > 0 ? "coral" : "mint" },
                    h("div", { className: "section-header" }, h("h3", { className: "mono" }, w.id), h("span", { className: `pill ${w.failures > 0 ? "pill-coral" : "pill-mint"}` }, w.failures > 0 ? "Alert" : "Healthy")),
                    h("div", { className: "kpi-grid" },
                      h("div", null, h("div", { className: "kpi-label" }, "Succeeded"), h("div", { className: "kpi-value mono" }, w.succeeded)),
                      h("div", null, h("div", { className: "kpi-label" }, "Retries"), h("div", { className: "kpi-value mono", style: { color: "#F0AD48" } }, w.retries))
                    ),
                    h("div", { className: "kpi-meta mono", style: { marginTop: "8px" } }, `Last: ${w.lastEvent}`)
                  )
                )
              ),
              h(
                TiltCard,
                null,
                h("div", { className: "section-header" }, h("h2", null, "Live Worker Event Stream"), h("span", { className: "mono section-sub" }, `${state.worker_events.length} events`)),
                h("div", { className: "table-wrap" },
                  h("table", null,
                    h("thead", null, h("tr", null, h("th", null, "Worker"), h("th", null, "Refund"), h("th", null, "Event"), h("th", null, "Detail"), h("th", null, "Timestamp"))),
                    h("tbody", null,
                      state.worker_events.map((ev, i) => h("tr", { key: `${ev.event_id}-${i}` }, h("td", { className: "mono" }, ev.worker_id), h("td", { className: "mono" }, ev.refund_id), h("td", { className: "mono" }, ev.event_type), h("td", null, ev.detail), h("td", { className: "mono" }, ev.created_at)))
                    )
                  )
                )
              )
            ),

            activeView === "lab" && h(
              "div",
              { className: "two-col" },
              h(
                TiltCard,
                { accent: "gold" },
                h("div", { className: "section-header" },
                  h("div", null, h("h2", null, "Fault Injection & Simulation Lab"), h("div", { className: "section-sub" }, "Changing Customer, Order, or Amount auto-generates a new Idempotency Key when enabled")),
                  h("label", { className: "switch-row" }, h("input", { type: "checkbox", checked: autoFreshKeyOnEdit, onChange: e => setAutoFreshKeyOnEdit(e.target.checked) }), h("span", null, "Auto-new key on edit"))
                ),
                h(
                  "form",
                  {
                    className: "form-grid",
                    onSubmit: async (e) => {
                      e.preventDefault();
                      await submitRefund({ ...form, safe_mode: safeMode });
                    },
                  },
                  h("label", { className: "field" }, "Order ID", h("input", { value: form.order_id, onChange: e => updateFormField("order_id", e.target.value), required: true })),
                  h("label", { className: "field" }, "Customer ID", h("input", { value: form.customer_id, onChange: e => updateFormField("customer_id", e.target.value), required: true })),
                  h("label", { className: "field" }, "Amount", h("input", { type: "number", step: "0.01", min: "0.01", value: form.amount, onChange: e => updateFormField("amount", e.target.value), required: true })),
                  h("label", { className: "field" }, "Currency",
                    h("select", { value: form.currency, onChange: e => updateFormField("currency", e.target.value) },
                      h("option", { value: "USD" }, "USD (1.0000)"),
                      h("option", { value: "EUR" }, "EUR (1.0850)"),
                      h("option", { value: "GBP" }, "GBP (1.2720)")
                    )
                  ),
                  h("label", { className: "field" }, "Idempotency Key",
                    h("div", { className: "inline-row" },
                      h("input", { style: { flex: 1 }, value: form.idempotency_key, onChange: e => setForm(p => ({ ...p, idempotency_key: e.target.value })), required: true }),
                      h(MagneticButton, { className: "btn-sm", onClick: () => setForm(p => ({ ...p, idempotency_key: genIdemKey("idem") })) }, "New Key")
                    )
                  ),
                  h("label", { className: "field" }, "Fault Scenario",
                    h("select", { value: form.fault_mode, onChange: e => updateFormField("fault_mode", e.target.value) },
                      h("option", { value: "normal" }, "Normal processing"),
                      h("option", { value: "transient_fail" }, "Transient failure (503 retry)"),
                      h("option", { value: "timeout_after_charge" }, "Timeout after charge"),
                      h("option", { value: "crash_after_charge" }, "Crash after charge"),
                      h("option", { value: "slow" }, "Slow provider response"),
                      h("option", { value: "force_fail" }, "Provider decline")
                    )
                  ),
                  h("div", { className: "full-span inline-row" },
                    h(MagneticButton, { type: "submit", className: "btn-mint" }, "Execute Refund"),
                    h(MagneticButton, { onClick: async () => { await submitRefund({ ...form, fault_mode: "normal", safe_mode: safeMode }); await submitRefund({ ...form, fault_mode: "normal", safe_mode: safeMode }); } }, "Duplicate Client Retry"),
                    h(MagneticButton, { className: "btn-gold", onClick: runBatch }, "Run 6-Refund 4-Worker Batch")
                  )
                )
              ),
              h(
                TiltCard,
                null,
                h("div", { className: "section-header" }, h("h2", null, "Scenario Presets & Workspace Reset")),
                h("div", { className: "inline-row", style: { marginBottom: "14px" } },
                  h(MagneticButton, { onClick: () => resetWorkspace(true) }, "Load Synthetic Discrepancy Baseline"),
                  h(MagneticButton, { className: "btn-coral", onClick: () => resetWorkspace(false) }, "Reset to Clean Empty State")
                ),
                h("div", { className: "section-sub" }, "Tip: Toggle 'Safe Mode' in the top header to Legacy Buggy Mode, then run 'Timeout after charge' or 'Crash after charge' to watch live reconciliation variance appear across every module.")
              )
            ),

            activeView === "recovery" && h(
              TiltCard,
              null,
              h("div", { className: "section-header" }, h("div", null, h("h2", null, "Customer Impact & Recovery"), h("div", { className: "section-sub" }, "Never execute blind clawbacks on unrecorded valid payouts — separate duplicates from missing ledger entries"))),
              h("div", { className: "table-wrap" },
                h("table", null,
                  h("thead", null, h("tr", null, h("th", null, "Customer"), h("th", null, "Duplicate Payout"), h("th", null, "Missing Ledger"), h("th", null, "Recommended Action"), h("th", null, "Communication"), h("th", null, "Action"))),
                  h("tbody", null,
                    customerImpactRows.length === 0
                      ? h("tr", null, h("td", { colSpan: 6, style: { color: "#00E6A0" } }, "No customers currently impacted by reconciliation discrepancies."))
                      : customerImpactRows.map(c =>
                          h("tr", { key: c.customer_id },
                            h("td", { className: "mono", style: { color: "#C6A66B" } }, c.customer_id),
                            h("td", { className: "mono", style: { color: c.duplicate_usd_cents > 0 ? "#FA6175" : "#8B9BB0" } }, fmtUsd(c.duplicate_usd_cents)),
                            h("td", { className: "mono", style: { color: c.unrecorded_usd_cents > 0 ? "#F0AD48" : "#8B9BB0" } }, fmtUsd(c.unrecorded_usd_cents)),
                            h("td", null, c.recommendation),
                            h("td", null,
                              h("select", {
                                className: "search-input",
                                value: c.communication_status,
                                onChange: e => updateCustomer(c.primary_refund_id, { communication_status: e.target.value }),
                              },
                                h("option", { value: "PENDING" }, "PENDING"),
                                h("option", { value: "NOTIFIED" }, "NOTIFIED"),
                                h("option", { value: "RESOLVED" }, "RESOLVED"),
                                h("option", { value: "DISPUTED" }, "DISPUTED")
                              )
                            ),
                            h("td", null,
                              c.unrecorded_tx
                                ? h(MagneticButton, { className: "btn-sm btn-mint", onClick: () => recoverPayout(c.unrecorded_tx.refund_id, c.unrecorded_tx.ptx) }, "Recover Ledger")
                                : h(MagneticButton, { className: "btn-sm btn-gold", onClick: () => setSelectedRefundId(c.primary_refund_id) }, "Inspect")
                            )
                          )
                        )
                  )
                )
              )
            )
          )
        ),

        selectedRefundId && h(TransactionTraceDrawer, {
          refundId: selectedRefundId,
          state,
          onClose: () => setSelectedRefundId(null),
          onUpdateCustomer: updateCustomer,
          onRecoverPayout: recoverPayout,
        })
      )
    );
  }

  ReactDOM.createRoot(document.getElementById("root")).render(h(ApexApp));
})();
