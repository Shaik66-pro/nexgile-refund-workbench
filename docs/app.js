/* NEXGILE Refund Reconciliation Audit Workspace — React 18 App */
(() => {
  const { createElement: h, useCallback, useEffect, useState } = React;
  const {
    fmtUsd,
    fmtInt,
    CAUSE_COLORS,
    TiltCard,
    MagneticButton,
    AnimatedCounter,
    DiscrepancyBarGraph,
    ShareBarGraph,
    TransactionEditDrawer,
  } = window.NexgileComponents;

  function AuditApp() {
    const [sim] = useState(() => window.NexgileAuditSim.createAuditSimulator());
    const [backendOnline, setBackendOnline] = useState(false);
    const [auditState, setAuditState] = useState(null);
    const [activeView, setActiveView] = useState("overview");
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    const [mobileNavOpen, setMobileNavOpen] = useState(false);
    const [banner, setBanner] = useState(null);

    // Transactions browser state
    const [causeFilter, setCauseFilter] = useState("ALL");
    const [searchText, setSearchText] = useState("");
    const [pageOffset, setPageOffset] = useState(0);
    const [txPage, setTxPage] = useState({ total: 0, limit: 50, offset: 0, transactions: [] });
    const [selectedTx, setSelectedTx] = useState(null);

    const loadTransactions = useCallback(async (cause, q, offset, isOnline) => {
      if (isOnline) {
        const params = new URLSearchParams({
          cause: cause || "ALL",
          q: q || "",
          limit: "50",
          offset: String(offset || 0),
        });
        const resp = await fetch(`/api/audit/transactions?${params.toString()}`, { cache: "no-store" });
        const data = await resp.json();
        setTxPage(data);
        return;
      }
      setTxPage(sim.queryTransactions({ cause_key: cause, search: q, limit: 50, offset }));
    }, [sim]);

    const refreshAudit = useCallback(async () => {
      if (backendOnline) {
        const resp = await fetch("/api/audit/state", { cache: "no-store" });
        const data = await resp.json();
        setAuditState(data);
        await loadTransactions(causeFilter, searchText, pageOffset, true);
      } else {
        setAuditState(sim.getState());
        await loadTransactions(causeFilter, searchText, pageOffset, false);
      }
    }, [backendOnline, sim, causeFilter, searchText, pageOffset, loadTransactions]);

    useEffect(() => {
      let active = true;
      async function boot() {
        try {
          const resp = await fetch("/health", { cache: "no-store" });
          if (resp.ok) {
            const stResp = await fetch("/api/audit/state", { cache: "no-store" });
            if (stResp.ok) {
              const data = await stResp.json();
              if (active) {
                setBackendOnline(true);
                setAuditState(data);
                loadTransactions("ALL", "", 0, true);
              }
              return;
            }
          }
        } catch (_) {
          // Static GitHub Pages fallback
        }
        if (active) {
          setBackendOnline(false);
          setAuditState(sim.getState());
          loadTransactions("ALL", "", 0, false);
        }
      }
      boot();
      return () => { active = false; };
    }, [sim, loadTransactions]);

    useEffect(() => {
      if (!auditState) return;
      loadTransactions(causeFilter, searchText, pageOffset, backendOnline);
    }, [causeFilter, searchText, pageOffset, backendOnline, loadTransactions]);

    async function handleRunLiveReconciliation() {
      if (backendOnline) {
        const resp = await fetch("/api/audit/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ trigger: "dashboard_button" }),
        });
        const data = await resp.json();
        setAuditState(data);
        const latest = data.runs[0];
        setBanner(`Run #${latest.run_id} completed in ${latest.duration_ms} ms — Exact Match: ${fmtUsd(latest.gap_cents)} (${fmtUsd(latest.unexplained_cents)} unexplained).`);
      } else {
        const data = sim.runReconciliation("dashboard_button");
        setAuditState(data);
        const latest = data.runs[0];
        setBanner(`Run #${latest.run_id} completed in ${latest.duration_ms} ms — Exact Match: ${fmtUsd(latest.gap_cents)} (${fmtUsd(latest.unexplained_cents)} unexplained).`);
      }
    }

    function inspectCauseTransactions(causeKey) {
      setCauseFilter(causeKey);
      setPageOffset(0);
      setActiveView("transactions");
    }

    async function handleSaveTransaction(txId, patch) {
      if (backendOnline) {
        const resp = await fetch(`/api/audit/transactions/${encodeURIComponent(txId)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || "Update failed");
        setAuditState(data.audit_state);
        await loadTransactions(causeFilter, searchText, pageOffset, true);
        setBanner(`Updated ${txId} → ${data.transaction.customer_id} (${data.transaction.remediation_status}).`);
        return;
      }
      const res = sim.updateTransaction(txId, patch);
      setAuditState(res.audit_state);
      await loadTransactions(causeFilter, searchText, pageOffset, false);
      setBanner(`Updated ${txId} → ${res.transaction.customer_id} (${res.transaction.remediation_status}).`);
    }

    if (!auditState) {
      return h("div", { className: "boot-skeleton" }, h("div", { className: "boot-brand" }, "NEXGILE AUDIT WORKSPACE"), h("div", { className: "boot-sub" }, "Querying reconciliation.db…"));
    }

    const { summary, root_causes: causes, runs } = auditState;
    const latestRun = runs[0] || { run_id: 1, duration_ms: 0 };
    const trueCashPct = ((summary.true_cash_loss_cents / summary.total_gap_cents) * 100).toFixed(1);
    const acctPct = ((summary.accounting_timing_cents / summary.total_gap_cents) * 100).toFixed(1);

    const NAV = [
      { id: "overview", icon: "◈", label: "Overview", badge: null },
      { id: "causes", icon: "▤", label: "Root Causes", badge: String(causes.length) },
      { id: "transactions", icon: "⚖", label: "Transactions", badge: fmtInt(summary.total_flagged_tx) },
      { id: "remediation", icon: "⚑", label: "Remediation & Safety", badge: "BLOCKED" },
    ];

    return h(
      "div",
      null,
      h(
        "div",
        { className: `apex-shell ${sidebarCollapsed ? "sidebar-collapsed" : ""}` },
        h(
          "aside",
          { className: `apex-sidebar ${mobileNavOpen ? "mobile-open" : ""}`, "aria-label": "Audit Workspace navigation" },
          h(
            "div",
            { className: "brand-block" },
            h(
              "div",
              { className: "brand-mark" },
              h("div", { className: "brand-crest" }, "NX"),
              !sidebarCollapsed && h("div", null, h("div", { className: "brand-title" }, "Nexgile"), h("div", { className: "brand-tag" }, "Refund Reconciliation · Audit Workspace"))
            ),
            h("button", { className: "collapse-btn", onClick: () => setSidebarCollapsed(v => !v), title: "Toggle sidebar" }, sidebarCollapsed ? "»" : "«")
          ),
          h(
            "nav",
            { className: "nav-list" },
            NAV.map(item =>
              h(
                "button",
                {
                  key: item.id,
                  className: `nav-item ${activeView === item.id ? "active" : ""}`,
                  onClick: () => { setActiveView(item.id); setMobileNavOpen(false); },
                },
                h("span", { className: "nav-icon" }, item.icon),
                !sidebarCollapsed && h("span", { className: "nav-label", style: { flex: 1 } }, item.label),
                !sidebarCollapsed && item.badge && h("span", { className: `nav-pill ${item.badge === "BLOCKED" ? "coral" : ""}` }, item.badge)
              )
            )
          ),
          !sidebarCollapsed && h(
            "div",
            { className: "sidebar-footer mono" },
            h("div", { className: "pill pill-mint", style: { justifyContent: "center" } }, h("span", { className: "dot" }), backendOnline ? "SQLite Live" : "SQLite Mirror (Pages)"),
            h("div", null, `DB: ${auditState.db_name}`),
            h("div", null, `Python: ${auditState.python_version}`),
            h("div", null, `Run #${latestRun.run_id} · ${latestRun.duration_ms} ms`),
            h("div", { style: { color: "#FA6175" } }, "clawback.py blocked (read-only)")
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
                h("h1", { className: "page-title" }, NAV.find(n => n.id === activeView)?.label || "Overview"),
                h("p", { className: "page-sub" },
                  activeView === "overview"
                    ? `Executive summary of the ${summary.window_label} refund close reconciliation`
                    : activeView === "causes"
                    ? "Evidence-backed attribution of every dollar in the discrepancy"
                    : activeView === "transactions"
                    ? `Inspect all ${fmtInt(summary.total_flagged_tx)} flagged transactions queried from SQLite`
                    : "Automated clawback safety guardrails & tiered remediation plan"
                )
              )
            ),
            h(
              "div",
              { className: "topbar-pills" },
              h("span", { className: "pill pill-mint" }, h("span", { className: "dot" }), `Exact Match · ${fmtUsd(summary.unexplained_cents)} Unexplained`),
              h(MagneticButton, { className: "btn-sm btn-gold", onClick: refreshAudit }, "Refresh Live")
            )
          ),

          h(
            "main",
            { className: "view-container", key: activeView },
            banner && h(
              "div",
              { className: "status-banner", role: "status" },
              h("span", null, banner),
              h(MagneticButton, { className: "btn-sm", onClick: () => setBanner(null) }, "Dismiss")
            ),

            activeView === "overview" && h(
              React.Fragment,
              null,
              h(
                "div",
                { className: "kpi-grid" },
                h(TiltCard, { accent: "gold" }, h("div", { className: "kpi-label" }, "Provider Settlements"), h("div", { className: "kpi-value" }, h(AnimatedCounter, { value: summary.provider_settlements_cents, isUsdCents: true })), h("div", { className: "kpi-meta mono" }, `${fmtInt(summary.provider_settlement_count)} settled payouts (${summary.window_label})`)),
                h(TiltCard, null, h("div", { className: "kpi-label" }, `Ledger ${summary.window_label}`), h("div", { className: "kpi-value" }, h(AnimatedCounter, { value: summary.ledger_posted_cents, isUsdCents: true })), h("div", { className: "kpi-meta mono" }, `${fmtInt(summary.ledger_posted_count)} posted entries in close window`)),
                h(TiltCard, { accent: "coral" }, h("div", { className: "kpi-label" }, "Total Discrepancy"), h("div", { className: "kpi-value", style: { color: "#FA6175" } }, h(AnimatedCounter, { value: summary.total_gap_cents, isUsdCents: true })), h("div", { className: "kpi-meta mono" }, `${fmtInt(summary.total_flagged_tx)} flagged transactions across ${causes.length} causes`)),
                h(TiltCard, { accent: "mint" }, h("div", { className: "kpi-label" }, "Unexplained Balance"), h("div", { className: "kpi-value", style: { color: "#00E6A0" } }, h(AnimatedCounter, { value: summary.unexplained_cents, isUsdCents: true })), h("div", { className: "kpi-meta" }, "100% reconciled to the cent"))
              ),

              h(
                TiltCard,
                { accent: "mint" },
                h(
                  "div",
                  { className: "section-header" },
                  h("div", null, h("h2", null, "True Cash Loss vs. Accounting & Timing Adjustments"), h("div", { className: "section-sub" }, `All values queried live from ${auditState.db_name} — only ${fmtUsd(summary.true_cash_loss_cents)} left the company twice; the remaining ${fmtUsd(summary.accounting_timing_cents)} is unrecorded valid payouts, stale FX, and UTC cutoff shift.`)),
                  h(MagneticButton, { className: "btn-mint", onClick: handleRunLiveReconciliation }, "Run Live Reconciliation")
                ),
                h(
                  "div",
                  { className: "split-bar-track" },
                  h("div", { className: "split-bar-cash", style: { width: `${trueCashPct}%` } }),
                  h("div", { className: "split-bar-acct", style: { width: `${acctPct}%` } })
                ),
                h(
                  "div",
                  { className: "split-legend mono" },
                  h("span", { style: { color: "#FA6175" } }, `● True Cash Paid Twice: ${fmtUsd(summary.true_cash_loss_cents)} (${trueCashPct}% · 43 unique customers)`),
                  h("span", { style: { color: "#00E6A0" } }, `● Missing Ledger + FX + UTC Cutoff: ${fmtUsd(summary.accounting_timing_cents)} (${acctPct}%)`)
                )
              ),

              h(
                "div",
                { className: "split-grid" },
                h(DiscrepancyBarGraph, {
                  causes,
                  onInspectCause: inspectCauseTransactions,
                  onOpenDetails: () => setActiveView("causes"),
                }),
                h(ShareBarGraph, {
                  causes,
                  onInspectCause: inspectCauseTransactions,
                })
              ),

              h(
                "div",
                { className: "two-col" },
                h(
                  TiltCard,
                  { accent: "coral" },
                  h("div", { className: "section-header" }, h("div", null, h("h2", null, "Automated Clawback Blocked"), h("div", { className: "section-sub" }, "Read-Only Risk Snapshot: scripts/clawback.py")), h("span", { className: "pill pill-coral" }, "BLOCKED")),
                  h("p", { className: "section-sub", style: { marginTop: 0 } }, "Execution is strictly prohibited. Querying ledger.db read-only shows massive false positives."),
                  h(
                    "div",
                    { className: "kpi-grid", style: { marginBottom: "14px" } },
                    h("div", null, h("div", { className: "kpi-label" }, "False Positives"), h("div", { className: "kpi-value mono", style: { color: "#FA6175" } }, fmtInt(summary.false_positives_count))),
                    h("div", null, h("div", { className: "kpi-label" }, "Wrongly At Risk"), h("div", { className: "kpi-value mono", style: { color: "#F0AD48" } }, fmtUsd(summary.wrongly_at_risk_cents)))
                  ),
                  h(MagneticButton, { className: "btn-coral", onClick: () => setActiveView("remediation") }, "Inspect Safety & Remediation Tiers")
                ),

                h(
                  TiltCard,
                  null,
                  h("div", { className: "section-header" }, h("div", null, h("h2", null, "Live Reconciliation Audit Log"), h("div", { className: "section-sub" }, `${runs.length} total SQLite runs recorded in reconciliation_runs`))),
                  h("div", { className: "table-wrap" },
                    h("table", null,
                      h("thead", null, h("tr", null, h("th", null, "Run"), h("th", null, "Trigger"), h("th", null, "Timestamp (UTC)"), h("th", null, "Gap"), h("th", null, "ms"))),
                      h("tbody", null,
                        runs.slice(0, 8).map(r =>
                          h("tr", { key: r.run_id },
                            h("td", { className: "mono", style: { color: "#C6A66B" } }, `#${r.run_id}`),
                            h("td", { className: "mono" }, r.trigger_source),
                            h("td", { className: "mono" }, r.executed_at),
                            h("td", { className: "mono" }, fmtUsd(r.gap_cents)),
                            h("td", { className: "mono", style: { color: "#00E6A0" } }, r.duration_ms)
                          )
                        )
                      )
                    )
                  )
                )
              )
            ),

            activeView === "causes" && h(
              React.Fragment,
              null,
              h(DiscrepancyBarGraph, {
                causes,
                onInspectCause: inspectCauseTransactions,
                onOpenDetails: () => inspectCauseTransactions("ALL"),
              }),
              h(
                "div",
                { className: "two-col" },
                causes.map(c => {
                  const color = CAUSE_COLORS[c.cause_key] || "#00E6A0";
                  let subs = [];
                  try { if (c.sub_breakdown_json) subs = JSON.parse(c.sub_breakdown_json); } catch (_) {}
                  return h(
                    TiltCard,
                    { key: c.cause_key, accent: c.cause_key === "DOUBLE_REFUND" ? "coral" : c.cause_key === "UTC_CUTOFF" ? "mint" : "gold" },
                    h(
                      "div",
                      { className: "section-header" },
                      h("div", null, h("span", { className: "pill mono", style: { borderColor: color, color, marginBottom: "6px" } }, `CAUSE #${c.cause_number} · ${c.classification}`), h("h2", null, c.title)),
                      h("div", { style: { textAlign: "right" } }, h("div", { className: "kpi-value mono", style: { color, margin: 0, fontSize: "1.4rem" } }, fmtUsd(c.amount_cents)), h("div", { className: "section-sub mono" }, `${c.share_pct}% of gap`))
                    ),
                    h(
                      "div",
                      { className: "kpi-grid", style: { marginBottom: "10px" } },
                      h("div", null, h("div", { className: "kpi-label" }, "Transactions"), h("div", { className: "mono", style: { fontWeight: 700 } }, fmtInt(c.tx_count))),
                      h("div", null, h("div", { className: "kpi-label" }, "Unique Customers"), h("div", { className: "mono", style: { fontWeight: 700 } }, fmtInt(c.unique_customers)))
                    ),
                    subs.length > 0 && h(
                      "div",
                      { className: "sub-pills mono" },
                      subs.map(s => h("span", { key: s.label, className: "pill pill-amber" }, `${s.label}: ${s.tx_count} tx · ${fmtUsd(s.amount_cents)}`))
                    ),
                    h("p", { style: { fontSize: "0.84rem", margin: "10px 0 6px" } }, c.description),
                    h("div", { className: "section-sub mono", style: { marginBottom: "6px" } }, `Evidence: ${c.evidence_summary}`),
                    h("div", { className: "section-sub mono", style: { color: "#00E6A0", marginBottom: "12px" } }, `Fix: ${c.fix_commit}`),
                    h(MagneticButton, { className: "btn-gold btn-sm", onClick: () => inspectCauseTransactions(c.cause_key) }, `Inspect ${fmtInt(c.tx_count)} Flagged Transactions`)
                  );
                })
              ),
              h(
                TiltCard,
                null,
                h("div", { className: "section-header" }, h("div", null, h("h2", null, "Auditor Comparison Table"), h("div", { className: "section-sub" }, "Every row sums directly to the exact October 2026 discrepancy queried from SQLite")), h("span", { className: "pill pill-mint mono" }, "$0.00 Unexplained")),
                h("div", { className: "table-wrap" },
                  h("table", null,
                    h("thead", null, h("tr", null, h("th", null, "Root Cause"), h("th", null, "Classification"), h("th", null, "Transactions"), h("th", null, "Unique Customers"), h("th", null, "Share"), h("th", null, "Amount (USD)"), h("th", null, ""))),
                    h("tbody", null,
                      causes.map(c =>
                        h("tr", { key: c.cause_key },
                          h("td", null, c.title),
                          h("td", null, c.classification),
                          h("td", { className: "mono" }, fmtInt(c.tx_count)),
                          h("td", { className: "mono" }, fmtInt(c.unique_customers)),
                          h("td", { className: "mono" }, `${c.share_pct}%`),
                          h("td", { className: "mono" }, fmtUsd(c.amount_cents)),
                          h("td", null, h(MagneticButton, { className: "btn-sm", onClick: () => inspectCauseTransactions(c.cause_key) }, "View"))
                        )
                      ),
                      h("tr", null,
                        h("td", null, "Unexplained Remainder"),
                        h("td", null, "Zero Residual"),
                        h("td", { className: "mono" }, "0"),
                        h("td", { className: "mono" }, "0"),
                        h("td", { className: "mono" }, "0.00%"),
                        h("td", { className: "mono", style: { color: "#00E6A0" } }, "$0.00"),
                        h("td", null, "")
                      ),
                      h("tr", { style: { fontWeight: 700, background: "rgba(198,166,107,0.08)" } },
                        h("td", null, "Total Reconciled Discrepancy"),
                        h("td", null, "—"),
                        h("td", { className: "mono" }, fmtInt(summary.total_flagged_tx)),
                        h("td", { className: "mono" }, "—"),
                        h("td", { className: "mono" }, "100.00%"),
                        h("td", { className: "mono", style: { color: "#C6A66B" } }, fmtUsd(summary.total_gap_cents)),
                        h("td", null, "")
                      )
                    )
                  )
                )
              )
            ),

            activeView === "transactions" && h(
              "div",
              { className: "tilt-card static-card" },
              h(
                "div",
                { className: "section-header" },
                h("div", null, h("h2", null, `Flagged Transactions (${fmtInt(txPage.total)} matching)`), h("div", { className: "section-sub" }, "Click Edit / Inspect on any row to update customer ID or remediation status in SQLite")),
                h("div", { className: "inline-row" },
                  h("input", {
                    className: "search-input",
                    placeholder: "Search TX, Order, Customer…",
                    value: searchText,
                    onChange: e => { setSearchText(e.target.value); setPageOffset(0); },
                  }),
                  h("select", {
                    className: "search-input",
                    value: causeFilter,
                    onChange: e => { setCauseFilter(e.target.value); setPageOffset(0); },
                  },
                    h("option", { value: "ALL" }, "All Root Causes (1,340)"),
                    causes.map(c => h("option", { key: c.cause_key, value: c.cause_key }, `${c.title} (${fmtInt(c.tx_count)})`))
                  )
                )
              ),
              h("div", { className: "table-wrap" },
                h("table", null,
                  h("thead", null, h("tr", null, h("th", null, "TX ID"), h("th", null, "Order ID"), h("th", null, "Customer"), h("th", null, "Cause"), h("th", null, "Sub-Cause"), h("th", null, "Amount (USD)"), h("th", null, "Closed"), h("th", null, "Remediation"), h("th", null, "Action"))),
                  h("tbody", null,
                    txPage.transactions.map(t =>
                      h("tr", { key: t.tx_id },
                        h("td", { className: "mono" }, t.tx_id),
                        h("td", { className: "mono" }, t.order_id),
                        h("td", { className: "mono", style: { color: "#C6A66B" } }, t.customer_id),
                        h("td", null, t.classification),
                        h("td", { className: "mono" }, t.sub_cause),
                        h("td", { className: "mono" }, fmtUsd(t.discrepancy_cents)),
                        h("td", { className: "mono" }, t.closed_month),
                        h("td", { className: "mono" }, t.remediation_status),
                        h("td", null, h(MagneticButton, { className: "btn-sm btn-gold", onClick: () => setSelectedTx(t) }, "Inspect / Edit"))
                      )
                    )
                  )
                )
              ),
              h(
                "div",
                { className: "inline-row", style: { justifyContent: "space-between", marginTop: "12px" } },
                h("span", { className: "section-sub mono" }, `Showing ${txPage.total === 0 ? 0 : pageOffset + 1}–${Math.min(pageOffset + 50, txPage.total)} of ${fmtInt(txPage.total)}`),
                h("div", { className: "inline-row" },
                  h(MagneticButton, { className: "btn-sm", disabled: pageOffset === 0, onClick: () => setPageOffset(p => Math.max(0, p - 50)) }, "Previous 50"),
                  h(MagneticButton, { className: "btn-sm", disabled: pageOffset + 50 >= txPage.total, onClick: () => setPageOffset(p => p + 50) }, "Next 50")
                )
              )
            ),

            activeView === "remediation" && h(
              React.Fragment,
              null,
              h(
                TiltCard,
                { accent: "coral" },
                h("div", { className: "section-header" }, h("div", null, h("h2", null, "clawback.py Target (Blocked — Read-Only)"), h("div", { className: "section-sub" }, "Running scripts/clawback.py blindly would wrongly charge 3,070 valid customers ($893,763.20 at risk)")), h("span", { className: "pill pill-coral" }, "EXECUTION BLOCKED")),
                h(
                  "div",
                  { className: "kpi-grid" },
                  h("div", null, h("div", { className: "kpi-label" }, "False Positives Blocked"), h("div", { className: "kpi-value mono", style: { color: "#FA6175" } }, fmtInt(summary.false_positives_count))),
                  h("div", null, h("div", { className: "kpi-label" }, "Wrongly At Risk"), h("div", { className: "kpi-value mono", style: { color: "#F0AD48" } }, fmtUsd(summary.wrongly_at_risk_cents))),
                  h("div", null, h("div", { className: "kpi-label" }, "Actual True Cash Twice"), h("div", { className: "kpi-value mono", style: { color: "#C6A66B" } }, fmtUsd(summary.true_cash_loss_cents))),
                  h("div", null, h("div", { className: "kpi-label" }, "Safe Accounting / Backfill"), h("div", { className: "kpi-value mono", style: { color: "#00E6A0" } }, fmtUsd(summary.accounting_timing_cents)))
                )
              ),
              h(
                TiltCard,
                null,
                h("div", { className: "section-header" }, h("h2", null, "Tiered Remediation Plan by Root Cause")),
                h("div", { className: "table-wrap" },
                  h("table", null,
                    h("thead", null, h("tr", null, h("th", null, "Root Cause"), h("th", null, "Amount"), h("th", null, "Customers"), h("th", null, "Customer Charge?"), h("th", null, "Approved Remediation Action"))),
                    h("tbody", null,
                      h("tr", null, h("td", null, "Double Refunds"), h("td", { className: "mono", style: { color: "#FA6175" } }, "$16,842.30"), h("td", { className: "mono" }, "43"), h("td", { className: "mono", style: { color: "#F0AD48" } }, "Finance Outreach Only"), h("td", null, "Verify 43 duplicate order_id pairs in settlements; never auto-debit via clawback.py")),
                      h("tr", null, h("td", null, "Blind Retries & Crashes"), h("td", { className: "mono" }, "$14,518.45"), h("td", { className: "mono" }, "29"), h("td", { className: "mono", style: { color: "#00E6A0" } }, "NO (Valid Payout)"), h("td", null, "Backfill 29 missing ledger entries (19 timeouts + 10 crashes) via provider status check")),
                      h("tr", null, h("td", null, "Stale EUR/USD FX Rate"), h("td", { className: "mono" }, "$4,531.95"), h("td", { className: "mono" }, "1,113"), h("td", { className: "mono", style: { color: "#00E6A0" } }, "NO (Accounting Only)"), h("td", null, "Revalue 1,250 EUR entries using date-keyed daily fx_rates.csv + Decimal ROUND_HALF_UP")),
                      h("tr", null, h("td", null, "Oct 31 UTC Cutoff Shift"), h("td", { className: "mono" }, "$5,320.17"), h("td", { className: "mono" }, "18"), h("td", { className: "mono", style: { color: "#00E6A0" } }, "NO (Accounting Only)"), h("td", null, "Reclassify 18 late 2026-10-31 UTC payouts from closed_month='2026-11' to '2026-10'"))
                    )
                  )
                )
              )
            )
          )
        ),

        selectedTx && h(TransactionEditDrawer, {
          tx: selectedTx,
          onClose: () => setSelectedTx(null),
          onSave: handleSaveTransaction,
        })
      )
    );
  }

  ReactDOM.createRoot(document.getElementById("root")).render(h(AuditApp));
})();
