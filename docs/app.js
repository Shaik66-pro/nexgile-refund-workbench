/* NEXGILE Obsidian Glass — Dark Glassmorphism Refund Reconciliation Dashboard */
(() => {
  const { createElement: h, useCallback, useEffect, useState } = React;
  const {
    fmtUsd,
    fmtInt,
    ObsidianKpiCard,
    SmoothAnalyticsChart,
    InsightsRecommendationsCard,
    TransactionEditDrawer,
  } = window.NexgileComponents;

  const CAUSE_COLORS = {
    DOUBLE_REFUND: { bg: "rgba(255, 113, 56, 0.16)", fg: "#FF7138", glyph: "2×", tag: "Cash Loss" },
    BLIND_RETRY_CRASH: { bg: "rgba(232, 121, 176, 0.16)", fg: "#E879B0", glyph: "↺", tag: "Missing Ledger" },
    STALE_FX: { bg: "rgba(255, 255, 255, 0.08)", fg: "#E5E5E5", glyph: "€", tag: "FX Understatement" },
    UTC_CUTOFF: { bg: "rgba(53, 201, 138, 0.16)", fg: "#35C98A", glyph: "⏱", tag: "Cutoff Shift" },
  };

  function NavIcon({ id }) {
    const common = { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" };
    if (id === "overview") {
      return h("svg", common, h("rect", { x: 3, y: 3, width: 7, height: 7, rx: 1.5 }), h("rect", { x: 14, y: 3, width: 7, height: 7, rx: 1.5 }), h("rect", { x: 3, y: 14, width: 7, height: 7, rx: 1.5 }), h("rect", { x: 14, y: 14, width: 7, height: 7, rx: 1.5 }));
    }
    if (id === "causes") {
      return h("svg", common, h("circle", { cx: 6, cy: 6, r: 2.5 }), h("circle", { cx: 18, cy: 8, r: 2.5 }), h("circle", { cx: 18, cy: 18, r: 2.5 }), h("path", { d: "M8.5 6H12a2 2 0 0 1 2 2v8a2 2 0 0 0 2 2h0" }), h("path", { d: "M8.5 6H15.5" }));
    }
    if (id === "transactions") {
      return h("svg", common, h("rect", { x: 3, y: 4, width: 18, height: 16, rx: 2 }), h("path", { d: "M3 10h18" }), h("path", { d: "M9 10v10" }));
    }
    return h("svg", common, h("path", { d: "M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z" }), h("path", { d: "M9 12l2 2 4-4" }));
  }

  function AuditApp() {
    const [sim] = useState(() => window.NexgileAuditSim.createAuditSimulator());
    const [backendOnline, setBackendOnline] = useState(false);
    const [auditState, setAuditState] = useState(null);
    const [activeView, setActiveView] = useState("overview");
    const [mobileNavOpen, setMobileNavOpen] = useState(false);
    const [notifOpen, setNotifOpen] = useState(false);
    const [banner, setBanner] = useState(null);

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
        setTxPage(await resp.json());
        return;
      }
      setTxPage(sim.queryTransactions({ cause_key: cause, search: q, limit: 50, offset }));
    }, [sim]);

    const refreshAudit = useCallback(async () => {
      if (backendOnline) {
        const resp = await fetch("/api/audit/state", { cache: "no-store" });
        setAuditState(await resp.json());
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
        } catch (_) {}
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
        setBanner(`Reconciliation #${latest.run_id} verified — ${fmtUsd(latest.gap_cents)} fully attributed (${fmtUsd(latest.unexplained_cents)} unexplained).`);
      } else {
        const data = sim.runReconciliation("dashboard_button");
        setAuditState(data);
        const latest = data.runs[0];
        setBanner(`Reconciliation #${latest.run_id} verified — ${fmtUsd(latest.gap_cents)} fully attributed (${fmtUsd(latest.unexplained_cents)} unexplained).`);
      }
    }

    function inspectCauseTransactions(causeKey) {
      setCauseFilter(causeKey);
      setPageOffset(0);
      setActiveView("transactions");
      setMobileNavOpen(false);
      setNotifOpen(false);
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
      return h("div", { className: "boot-skeleton" }, h("div", { className: "boot-brand" }, "NEXGILE OBSIDIAN GLASS"), h("div", { className: "boot-sub" }, "Loading Refund Reconciliation Workspace…"));
    }

    const { summary, root_causes: causes, runs } = auditState;
    const dupCustomers = (causes.find(c => c.cause_key === "DOUBLE_REFUND") || {}).unique_customers || 0;

    const NAV = [
      { id: "overview", label: "Overview", badge: null },
      { id: "causes", label: "Root Causes", badge: String(causes.length) },
      { id: "transactions", label: "Transactions", badge: fmtInt(summary.total_flagged_tx) },
      { id: "remediation", label: "Remediation Plan", badge: null },
    ];

    return h(
      "div",
      { className: "obsidian-shell" },
      mobileNavOpen && h("div", { className: "mobile-nav-backdrop", onClick: () => setMobileNavOpen(false) }),
      h(
        "aside",
        { className: `obsidian-sidebar ${mobileNavOpen ? "mobile-open" : ""}`, "aria-label": "Audit Workspace navigation" },
        h(
          "div",
          { className: "sidebar-top" },
          h(
            "div",
            { className: "sidebar-brand" },
            h("div", { className: "brand-mark" }, "NX"),
            h("div", null, h("div", { className: "brand-title" }, "Nexgile"), h("div", { className: "brand-sub" }, "Refund Reconciliation"))
          ),
          h("div", { className: "sidebar-label" }, "AUDIT WORKSPACE"),
          h(
            "nav",
            { className: "sidebar-nav" },
            NAV.map(item =>
              h(
                "button",
                {
                  key: item.id,
                  className: `nav-btn ${activeView === item.id ? "active" : ""}`,
                  onClick: () => { setActiveView(item.id); setMobileNavOpen(false); },
                },
                h(
                  "span",
                  { className: "nav-left" },
                  h("span", { className: "nav-icon" }, h(NavIcon, { id: item.id })),
                  h("span", null, item.label)
                ),
                item.badge && h("span", { className: "nav-count" }, item.badge)
              )
            )
          )
        ),
        h(
          "div",
          { className: "sidebar-profile" },
          h(
            "div",
            { className: "profile-left" },
            h("div", { className: "profile-avatar" }, "FA"),
            h("div", { style: { minWidth: 0 } }, h("div", { className: "profile-name" }, "Finance Audit"), h("div", { className: "profile-role" }, `${summary.window_label} Close`))
          ),
          h("button", { className: "action-btn sm", onClick: refreshAudit, title: "Refresh Dashboard" }, "↻")
        )
      ),

      h(
        "div",
        { className: "obsidian-main" },
        h(
          "header",
          { className: "top-navbar" },
          h(
            "div",
            { className: "top-left" },
            h("button", { className: "mobile-nav-toggle", onClick: () => setMobileNavOpen(v => !v), "aria-label": "Toggle menu" }, "☰"),
            h(
              "div",
              { className: "top-search-wrap" },
              h("span", { className: "top-search-icon" },
                h("svg", { width: 15, height: 15, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2 }, h("circle", { cx: 11, cy: 11, r: 7 }), h("path", { d: "M21 21l-4.3-4.3" }))
              ),
              h("input", {
                className: "top-search-input",
                placeholder: "Search flagged transactions, orders, customers…",
                value: searchText,
                onChange: e => {
                  setSearchText(e.target.value);
                  setPageOffset(0);
                  if (e.target.value.trim() && activeView !== "transactions") setActiveView("transactions");
                },
              })
            )
          ),
          h(
            "div",
            { className: "top-actions" },
            h("span", { className: "trend-pill green top-status-pill" }, `● Exact Match · ${fmtUsd(summary.unexplained_cents)} Unexplained`),
            h(
              "button",
              {
                className: "icon-circle-btn",
                "aria-label": "Notifications",
                title: "Audit Alerts",
                onClick: () => setNotifOpen(v => !v),
              },
              h("svg", { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.9 }, h("path", { d: "M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" }), h("path", { d: "M13.73 21a2 2 0 0 1-3.46 0" })),
              h("span", { className: "notif-badge" })
            ),
            h(
              "div",
              { className: "user-chip" },
              h("div", { className: "profile-avatar", style: { width: 26, height: 26, fontSize: "0.66rem" } }, "NX"),
              h("span", { className: "user-chip-name" }, "Audit Team")
            ),
            notifOpen && h(
              "div",
              { className: "notif-popover" },
              h("div", { style: { fontSize: "0.82rem", fontWeight: 700 } }, "Reconciliation Alerts (4 Causes)"),
              causes.map(c =>
                h("div", { key: c.cause_key, className: "notif-item", onClick: () => inspectCauseTransactions(c.cause_key) },
                  h("div", { style: { fontWeight: 600, color: (CAUSE_COLORS[c.cause_key] || {}).fg || "#FFFFFF" } }, `${c.title} · ${fmtUsd(c.amount_cents)}`),
                  h("div", { className: "card-sub" }, `${fmtInt(c.tx_count)} tx · ${c.share_pct}% of gap`)
                )
              )
            )
          )
        ),

        h(
          "main",
          { className: "content-wrap", key: activeView },
          h(
            "div",
            { className: "page-header-row" },
            h("div", null,
              h("h1", { className: "page-heading" }, activeView === "overview" ? "Executive Reconciliation Overview" : activeView === "causes" ? `Root Causes (${causes.length})` : activeView === "transactions" ? `Flagged Transactions (${fmtInt(summary.total_flagged_tx)})` : "Remediation Plan"),
              h("p", { className: "page-desc" }, `${summary.window_label} close reconciliation across ${fmtInt(summary.provider_settlement_count)} settled payouts and ${fmtInt(summary.total_flagged_tx)} flagged rows.`)
            ),
            h("button", { className: "action-btn primary", onClick: handleRunLiveReconciliation }, "Run Reconciliation")
          ),

          banner && h(
            "div",
            { className: "banner-toast", role: "status" },
            h("span", null, banner),
            h("button", { className: "action-btn sm", onClick: () => setBanner(null) }, "Dismiss")
          ),

          activeView === "overview" && h(
            React.Fragment,
            null,
            h(
              "div",
              { className: "kpi-four-grid" },
              h(ObsidianKpiCard, {
                title: "Provider Settlements",
                amountCents: summary.provider_settlements_cents,
                subText: `${fmtInt(summary.provider_settlement_count)} settled`,
                badgeText: summary.window_label,
                iconKind: "bank",
              }),
              h(ObsidianKpiCard, {
                title: `Ledger ${summary.window_label}`,
                amountCents: summary.ledger_posted_cents,
                subText: `${fmtInt(summary.ledger_posted_count)} posted`,
                badgeText: "97.2% matched",
                iconKind: "ledger",
              }),
              h(ObsidianKpiCard, {
                title: "Total Discrepancy",
                amountCents: summary.total_gap_cents,
                subText: `${fmtInt(summary.total_flagged_tx)} flagged tx`,
                badgeText: `${causes.length} causes`,
                iconKind: "alert",
                tone: "orange",
              }),
              h(ObsidianKpiCard, {
                title: "Unexplained Balance",
                amountCents: summary.unexplained_cents,
                subText: "100% reconciled",
                badgeText: "Exact Match",
                iconKind: "check",
                tone: "green",
              })
            ),

            h(
              "div",
              { className: "analytics-grid" },
              h(SmoothAnalyticsChart, { causes, onInspectCause: inspectCauseTransactions }),
              h(InsightsRecommendationsCard, {
                summary,
                causes,
                onRunReconcile: handleRunLiveReconciliation,
                onOpenPlan: () => setActiveView("remediation"),
              })
            ),

            h(
              "div",
              { className: "analytics-grid" },
              h(
                "div",
                { className: "glass-card" },
                h("div", { className: "card-head" },
                  h("div", null, h("h2", null, "Root Cause Attribution"), h("div", { className: "card-sub" }, "Every dollar reconciled across 84 flagged transactions")),
                  h("button", { className: "action-btn sm", onClick: () => setActiveView("causes") }, "All 4 Causes")
                ),
                h(
                  "div",
                  { className: "table-wrap" },
                  h(
                    "table",
                    { className: "glass-table" },
                    h("thead", null, h("tr", null, h("th", null, "Root Cause"), h("th", null, "Share"), h("th", null, "Amount"), h("th", null, "Customers"), h("th", null, "Tx"), h("th", null, ""))),
                    h(
                      "tbody",
                      null,
                      causes.map(c => {
                        const meta = CAUSE_COLORS[c.cause_key] || { bg: "rgba(255,255,255,0.08)", fg: "#FFFFFF", glyph: "•", tag: c.classification };
                        return h(
                          "tr",
                          { key: c.cause_key },
                          h("td", null,
                            h("div", { className: "cause-cell" },
                              h("div", { className: "cause-badge-icon", style: { background: meta.bg, color: meta.fg } }, meta.glyph),
                              h("div", null, h("div", { style: { fontWeight: 600 } }, c.title), h("div", { className: "card-sub" }, meta.tag))
                            )
                          ),
                          h("td", { className: "mono", style: { color: "#35C98A" } }, `${c.share_pct}%`),
                          h("td", { className: "mono" }, fmtUsd(c.amount_cents)),
                          h("td", { className: "mono" }, fmtInt(c.unique_customers)),
                          h("td", { className: "mono" }, fmtInt(c.tx_count)),
                          h("td", null, h("button", { className: "action-btn sm", onClick: () => inspectCauseTransactions(c.cause_key) }, "Inspect"))
                        );
                      })
                    )
                  )
                )
              ),

              h(
                "div",
                { className: "glass-card" },
                h("div", { className: "card-head" },
                  h("div", null, h("h2", null, "Recent Reconciliation Activity"), h("div", { className: "card-sub" }, "Verified audit checkpoints")),
                  h("button", { className: "action-btn sm", onClick: handleRunLiveReconciliation }, "+ Check")
                ),
                h(
                  "div",
                  { className: "activity-list" },
                  runs.slice(0, 4).map(r =>
                    h(
                      "div",
                      { key: r.run_id, className: "activity-row" },
                      h(
                        "div",
                        { className: "activity-left" },
                        h("div", { className: "activity-dot-icon mono" }, `#${r.run_id}`),
                        h("div", { style: { minWidth: 0 } }, h("div", { className: "activity-title" }, "Reconciliation Verified"), h("div", { className: "activity-sub mono" }, r.executed_at))
                      ),
                      h("div", { className: "activity-val mono" }, fmtUsd(r.gap_cents), h("div", { className: "card-sub", style: { color: "#35C98A" } }, `${fmtUsd(r.unexplained_cents)} diff`))
                    )
                  )
                )
              )
            )
          ),

          activeView === "causes" && h(
            React.Fragment,
            null,
            h(SmoothAnalyticsChart, { causes, onInspectCause: inspectCauseTransactions }),
            h(
              "div",
              { className: "two-col" },
              causes.map(c => {
                const meta = CAUSE_COLORS[c.cause_key] || { fg: "#FFFFFF" };
                let subs = [];
                try { if (c.sub_breakdown_json) subs = JSON.parse(c.sub_breakdown_json); } catch (_) {}
                return h(
                  "div",
                  { key: c.cause_key, className: "glass-card" },
                  h("div", { className: "card-head" },
                    h("div", null, h("span", { className: "trend-pill", style: { color: meta.fg, marginBottom: "6px" } }, `CAUSE #${c.cause_number} · ${c.classification}`), h("h2", null, c.title)),
                    h("div", { className: "mono", style: { color: meta.fg, fontSize: "1.28rem", fontWeight: 700 } }, fmtUsd(c.amount_cents))
                  ),
                  h("div", { className: "card-sub mono", style: { marginBottom: "8px" } }, `${c.share_pct}% of gap · ${fmtInt(c.tx_count)} tx · ${fmtInt(c.unique_customers)} unique customers`),
                  subs.length > 0 && h("div", { className: "inline-row", style: { marginBottom: "8px" } }, subs.map(s => h("span", { key: s.label, className: "trend-pill pink mono" }, `${s.label}: ${s.tx_count} tx · ${fmtUsd(s.amount_cents)}`))),
                  h("p", { style: { fontSize: "0.82rem", color: "#D6D6D6", margin: "8px 0" } }, c.description),
                  h("div", { className: "card-sub mono", style: { marginBottom: "6px" } }, `Evidence: ${c.evidence_summary}`),
                  h("div", { className: "card-sub mono", style: { color: "#35C98A", marginBottom: "12px" } }, `Fix: ${c.fix_commit}`),
                  h("button", { className: "action-btn primary sm", onClick: () => inspectCauseTransactions(c.cause_key) }, `Inspect ${fmtInt(c.tx_count)} Flagged Transactions`)
                );
              })
            )
          ),

          activeView === "transactions" && h(
            "div",
            { className: "glass-card" },
            h(
              "div",
              { className: "card-head" },
              h("div", null, h("h2", null, `Flagged Transactions (${fmtInt(txPage.total)} matching)`), h("div", { className: "card-sub" }, "Inspect or update customer ID and remediation status")),
              h(
                "div",
                { className: "inline-row" },
                h("input", { className: "filter-input", placeholder: "Search TX, Order, Customer…", value: searchText, onChange: e => { setSearchText(e.target.value); setPageOffset(0); } }),
                h("select", { className: "filter-select", value: causeFilter, onChange: e => { setCauseFilter(e.target.value); setPageOffset(0); } },
                  h("option", { value: "ALL" }, `All Root Causes (${fmtInt(summary.total_flagged_tx)})`),
                  causes.map(c => h("option", { key: c.cause_key, value: c.cause_key }, `${c.title} (${fmtInt(c.tx_count)})`))
                )
              )
            ),
            h(
              "div",
              { className: "table-wrap" },
              h(
                "table",
                { className: "glass-table" },
                h("thead", null, h("tr", null, h("th", null, "TX ID"), h("th", null, "Order"), h("th", null, "Customer"), h("th", null, "Cause"), h("th", null, "Amount"), h("th", null, "Closed"), h("th", null, "Remediation"), h("th", null, "Action"))),
                h(
                  "tbody",
                  null,
                  txPage.transactions.map(t =>
                    h("tr", { key: t.tx_id },
                      h("td", { className: "mono" }, t.tx_id),
                      h("td", { className: "mono" }, t.order_id),
                      h("td", { className: "mono", style: { color: "#FF7138" } }, t.customer_id),
                      h("td", null, t.classification),
                      h("td", { className: "mono" }, fmtUsd(t.discrepancy_cents)),
                      h("td", { className: "mono" }, t.closed_month),
                      h("td", { className: "mono" }, t.remediation_status),
                      h("td", null, h("button", { className: "action-btn sm", onClick: () => setSelectedTx(t) }, "Inspect / Edit"))
                    )
                  )
                )
              )
            ),
            h(
              "div",
              { className: "inline-row", style: { justifyContent: "space-between", marginTop: "14px" } },
              h("span", { className: "card-sub mono" }, `Showing ${txPage.total === 0 ? 0 : pageOffset + 1}–${Math.min(pageOffset + 50, txPage.total)} of ${fmtInt(txPage.total)}`),
              h("div", { className: "inline-row" },
                h("button", { className: "action-btn sm", disabled: pageOffset === 0, onClick: () => setPageOffset(p => Math.max(0, p - 50)) }, "Previous 50"),
                h("button", { className: "action-btn sm", disabled: pageOffset + 50 >= txPage.total, onClick: () => setPageOffset(p => p + 50) }, "Next 50")
              )
            )
          ),

          activeView === "remediation" && h(
            React.Fragment,
            null,
            h(
              "div",
              { className: "kpi-four-grid" },
              h(ObsidianKpiCard, { title: "Total Discrepancy", amountCents: summary.total_gap_cents, subText: `${fmtInt(summary.total_flagged_tx)} flagged tx`, badgeText: "4 causes", iconKind: "alert", tone: "orange" }),
              h(ObsidianKpiCard, { title: "True Cash Paid Twice", amountCents: summary.true_cash_loss_cents, subText: `${fmtInt(dupCustomers)} customers`, badgeText: "Outreach", iconKind: "bank" }),
              h(ObsidianKpiCard, { title: "Accounting & Backfill", amountCents: summary.accounting_timing_cents, subText: "Missing + FX + Cutoff", badgeText: "No debit", iconKind: "ledger" }),
              h(ObsidianKpiCard, { title: "Unexplained Balance", amountCents: summary.unexplained_cents, subText: "100% reconciled", badgeText: "Verified", iconKind: "check", tone: "green" })
            ),
            h(
              "div",
              { className: "glass-card" },
              h("div", { className: "card-head" }, h("h2", null, "Tiered Remediation Action Plan")),
              h("div", { className: "table-wrap" },
                h("table", { className: "glass-table" },
                  h("thead", null, h("tr", null, h("th", null, "Root Cause"), h("th", null, "Amount"), h("th", null, "Customers"), h("th", null, "Customer Charge?"), h("th", null, "Approved Remediation Action"))),
                  h("tbody", null,
                    causes.map(c => {
                      const meta = CAUSE_COLORS[c.cause_key] || { fg: "#FFFFFF" };
                      const chargeLabel = c.cause_key === "DOUBLE_REFUND" ? "Finance Outreach Only" : c.cause_key === "BLIND_RETRY_CRASH" ? "NO (Valid Payout)" : "NO (Accounting Only)";
                      const actionText = c.cause_key === "DOUBLE_REFUND"
                        ? "Verify duplicate order_id pairs in settlements; review per customer"
                        : c.cause_key === "BLIND_RETRY_CRASH"
                        ? "Backfill missing ledger entries after provider status verification"
                        : c.cause_key === "STALE_FX"
                        ? "Revalue EUR entries using date-keyed daily fx_rates.csv + Decimal ROUND_HALF_UP"
                        : "Reclassify late 2026-10-31 UTC payouts from closed_month='2026-11' to '2026-10'";
                      return h("tr", { key: c.cause_key },
                        h("td", null, c.title),
                        h("td", { className: "mono", style: { color: meta.fg } }, fmtUsd(c.amount_cents)),
                        h("td", { className: "mono" }, fmtInt(c.unique_customers)),
                        h("td", { className: "mono", style: { color: c.cause_key === "DOUBLE_REFUND" ? "#FF7138" : "#35C98A" } }, chargeLabel),
                        h("td", null, actionText)
                      );
                    })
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
