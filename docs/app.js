/* NEXGILE Refund Reconciliation Audit Workspace — Clean Executive UI */
(() => {
  const { createElement: h, useCallback, useEffect, useRef, useState } = React;
  const {
    fmtUsd,
    fmtInt,
    ExecutiveKpiCard,
    VerticalGroupedBarChart,
    CashVsAccountingCard,
    TransactionEditDrawer,
  } = window.NexgileComponents;

  const CAUSE_ICONS = {
    DOUBLE_REFUND: { bg: "rgba(242,92,105,0.18)", fg: "#F25C69", glyph: "2×", tag: "Cash Loss" },
    BLIND_RETRY_CRASH: { bg: "rgba(240,173,72,0.18)", fg: "#F0AD48", glyph: "↺", tag: "Missing" },
    STALE_FX: { bg: "rgba(92,205,242,0.18)", fg: "#5CCDF2", glyph: "€", tag: "Fixed FX" },
    UTC_CUTOFF: { bg: "rgba(215,245,168,0.18)", fg: "#D7F5A8", glyph: "⏱", tag: "Shifted" },
  };

  function SidebarIcon({ id }) {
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
    const [banner, setBanner] = useState(null);

    const [causeFilter, setCauseFilter] = useState("ALL");
    const [searchText, setSearchText] = useState("");
    const [pageOffset, setPageOffset] = useState(0);
    const [txPage, setTxPage] = useState({ total: 0, limit: 50, offset: 0, transactions: [] });
    const [selectedTx, setSelectedTx] = useState(null);
    const skipFirstFilterFetch = useRef(true);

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
        const isStaticPages = window.location.hostname.endsWith("github.io") || window.location.protocol === "file:";
        if (!isStaticPages) {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 800);
          try {
            const [stResp, txResp] = await Promise.all([
              fetch("/api/audit/state", { cache: "no-store", signal: ctrl.signal }),
              fetch("/api/audit/transactions?cause=ALL&q=&limit=50&offset=0", { cache: "no-store", signal: ctrl.signal }),
            ]);
            clearTimeout(timer);
            if (stResp.ok && txResp.ok) {
              const [stData, txData] = await Promise.all([stResp.json(), txResp.json()]);
              if (active) {
                setBackendOnline(true);
                setAuditState(stData);
                setTxPage(txData);
              }
              return;
            }
          } catch (_) {
            clearTimeout(timer);
          }
        }
        if (active) {
          setBackendOnline(false);
          setAuditState(sim.getState());
          setTxPage(sim.queryTransactions({ cause_key: "ALL", search: "", limit: 50, offset: 0 }));
        }
      }
      boot();
      return () => { active = false; };
    }, [sim]);

    useEffect(() => {
      if (!auditState) return;
      if (skipFirstFilterFetch.current) {
        skipFirstFilterFetch.current = false;
        return;
      }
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
        setBanner(`Reconciliation #${latest.run_id} completed — ${fmtUsd(latest.gap_cents)} fully attributed (${fmtUsd(latest.unexplained_cents)} unexplained).`);
      } else {
        const data = sim.runReconciliation("dashboard_button");
        setAuditState(data);
        const latest = data.runs[0];
        setBanner(`Reconciliation #${latest.run_id} completed — ${fmtUsd(latest.gap_cents)} fully attributed (${fmtUsd(latest.unexplained_cents)} unexplained).`);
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
      return h("div", { className: "boot-skeleton" }, h("div", { className: "boot-brand" }, "NEXGILE AUDIT WORKSPACE"), h("div", { className: "boot-sub" }, "Loading Refund Reconciliation Telemetry…"));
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
      { className: "stage-canvas" },
      h(
        "div",
        { className: "glass-frame" },
        h(
          "aside",
          { className: "audit-sidebar", "aria-label": "Audit Workspace navigation" },
          h(
            "div",
            { className: "sidebar-top" },
            h(
              "div",
              { className: "sidebar-brand" },
              h("div", { className: "nx-badge" }, "NX"),
              h("div", null, h("div", { className: "brand-name" }, "Nexgile"), h("div", { className: "brand-sub" }, "Refund Reconciliation"))
            ),
            h("div", { className: "sidebar-section-label" }, "AUDIT WORKSPACE"),
            h(
              "nav",
              { className: "sidebar-nav" },
              NAV.map(item =>
                h(
                  "button",
                  {
                    key: item.id,
                    className: `sidebar-item ${activeView === item.id ? "active" : ""}`,
                    onClick: () => setActiveView(item.id),
                  },
                  h(
                    "span",
                    { className: "sidebar-item-left" },
                    h("span", { className: "sidebar-item-icon" }, h(SidebarIcon, { id: item.id })),
                    h("span", { className: "sidebar-item-label" }, item.label)
                  ),
                  item.badge && h("span", { className: "sidebar-count-pill" }, item.badge)
                )
              )
            )
          ),
          h(
            "div",
            { className: "sidebar-bottom" },
            h("button", { className: "btn-pill", style: { width: "100%" }, onClick: refreshAudit }, "↻ Refresh Dashboard")
          )
        ),

        h(
          "main",
          { className: "workspace-body" },
          h(
            "header",
            { className: "subtle-header" },
            h(
              "div",
              { className: "subtle-title" },
              h("strong", null, activeView === "overview" ? "Overview" : activeView === "causes" ? `Root Causes (${causes.length})` : activeView === "transactions" ? `Flagged Transactions (${fmtInt(summary.total_flagged_tx)})` : "Remediation Plan"),
              h("span", { className: "mono" }, `${summary.window_label} Close Reconciliation`)
            ),
            h(
              "div",
              { className: "status-pills" },
              h("span", { className: "pill pill-mint" }, h("span", { className: "dot" }), `Exact Match · ${fmtUsd(summary.unexplained_cents)} Unexplained`)
            )
          ),

          banner && h(
            "div",
            { className: "banner-toast", role: "status" },
            h("span", null, banner),
            h("button", { className: "icon-dots-btn", onClick: () => setBanner(null) }, "Dismiss")
          ),

          activeView === "overview" && h(
            React.Fragment,
            null,
            h(
              "div",
              { className: "kpi-four-grid" },
              h(ExecutiveKpiCard, {
                title: "Provider Settlements",
                amountCents: summary.provider_settlements_cents,
                subText: `${fmtInt(summary.provider_settlement_count)} settled (${summary.window_label})`,
                iconKind: "bank",
                tone: "neutral",
              }),
              h(ExecutiveKpiCard, {
                title: `Ledger ${summary.window_label}`,
                amountCents: summary.ledger_posted_cents,
                subText: `${fmtInt(summary.ledger_posted_count)} posted in close window`,
                iconKind: "ledger",
                tone: "neutral",
              }),
              h(ExecutiveKpiCard, {
                title: "Total Discrepancy",
                amountCents: summary.total_gap_cents,
                subText: `${fmtInt(summary.total_flagged_tx)} flagged across ${causes.length} causes`,
                iconKind: "alert",
                tone: "amber",
              }),
              h(ExecutiveKpiCard, {
                title: "Unexplained Balance",
                amountCents: summary.unexplained_cents,
                subText: "100% reconciled to the cent",
                iconKind: "check",
                tone: "mint",
              })
            ),

            h(CashVsAccountingCard, {
              summary,
              causes,
              onRunReconcile: handleRunLiveReconciliation,
              onOpenPlan: () => setActiveView("remediation"),
            }),

            h(
              "div",
              { className: "asymmetric-grid" },
              h(VerticalGroupedBarChart, {
                causes,
                onInspectCause: inspectCauseTransactions,
              }),

              h(
                "div",
                { className: "neo-card" },
                h(
                  "div",
                  { className: "card-head" },
                  h("div", null, h("h2", null, "Reconciliation History"), h("div", { className: "asset-sub" }, "Verified close checks")),
                  h("button", { className: "circle-action-btn", onClick: handleRunLiveReconciliation, title: "Run Reconciliation Check" }, "+")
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
                        h("div", { className: "activity-icon mono" }, `#${r.run_id}`),
                        h("div", { style: { minWidth: 0 } }, h("div", { className: "activity-title" }, "Reconciliation Verified"), h("div", { className: "activity-sub mono" }, r.executed_at))
                      ),
                      h("div", { className: "activity-val mono" }, fmtUsd(r.gap_cents), h("div", { className: "asset-sub", style: { color: "#4BE3AC" } }, `${fmtUsd(r.unexplained_cents)} diff`))
                    )
                  )
                )
              )
            ),

            h(
              "div",
              { className: "neo-card" },
              h(
                "div",
                { className: "card-head" },
                h("h2", null, "Root Cause Attribution"),
                h("button", { className: "icon-dots-btn", onClick: () => setActiveView("causes") }, "View All 4 Causes")
              ),
              h(
                "div",
                { className: "table-wrap" },
                h(
                  "table",
                  { className: "neo-table" },
                  h("thead", null, h("tr", null, h("th", null, "Root Cause"), h("th", null, "Share"), h("th", null, "Amount (USD)"), h("th", null, "Customers"), h("th", null, "Classification"), h("th", null, "Tx"), h("th", null, ""))),
                  h(
                    "tbody",
                    null,
                    causes.map(c => {
                      const meta = CAUSE_ICONS[c.cause_key] || { bg: "rgba(255,255,255,0.1)", fg: "#D7F5A8", glyph: "•", tag: c.classification };
                      return h(
                        "tr",
                        { key: c.cause_key },
                        h("td", null,
                          h("div", { className: "asset-cell" },
                            h("div", { className: "asset-icon", style: { background: meta.bg, color: meta.fg } }, meta.glyph),
                            h("div", null, h("div", { className: "asset-name" }, c.title), h("div", { className: "asset-sub mono" }, c.classification))
                          )
                        ),
                        h("td", { className: "mono", style: { color: "#4BE3AC" } }, `${c.share_pct}%`),
                        h("td", { className: "mono" }, fmtUsd(c.amount_cents)),
                        h("td", { className: "mono" }, fmtInt(c.unique_customers)),
                        h("td", null, h("span", { className: "status-bar-tag", style: { color: meta.fg } }, meta.tag)),
                        h("td", { className: "mono" }, fmtInt(c.tx_count)),
                        h("td", null, h("button", { className: "icon-dots-btn", onClick: () => inspectCauseTransactions(c.cause_key), title: "Inspect flagged transactions" }, "Inspect"))
                      );
                    })
                  )
                )
              )
            )
          ),

          activeView === "causes" && h(
            React.Fragment,
            null,
            h(VerticalGroupedBarChart, { causes, onInspectCause: inspectCauseTransactions }),
            h(
              "div",
              { className: "two-col" },
              causes.map(c => {
                const meta = CAUSE_ICONS[c.cause_key] || { fg: "#D7F5A8" };
                let subs = [];
                try { if (c.sub_breakdown_json) subs = JSON.parse(c.sub_breakdown_json); } catch (_) {}
                return h(
                  "div",
                  { key: c.cause_key, className: "neo-card" },
                  h("div", { className: "card-head" },
                    h("div", null, h("span", { className: "pill", style: { color: meta.fg, marginBottom: "6px" } }, `CAUSE #${c.cause_number} · ${c.classification}`), h("h2", null, c.title)),
                    h("div", { className: "mono", style: { color: meta.fg, fontSize: "1.25rem", fontWeight: 700 } }, fmtUsd(c.amount_cents))
                  ),
                  h("div", { className: "asset-sub mono", style: { marginBottom: "8px" } }, `${c.share_pct}% of gap · ${fmtInt(c.tx_count)} tx · ${fmtInt(c.unique_customers)} unique customers`),
                  subs.length > 0 && h("div", { className: "inline-row", style: { marginBottom: "8px" } }, subs.map(s => h("span", { key: s.label, className: "pill mono" }, `${s.label}: ${s.tx_count} tx · ${fmtUsd(s.amount_cents)}`))),
                  h("p", { style: { fontSize: "0.82rem", color: "#DCE6E1", margin: "8px 0" } }, c.description),
                  h("div", { className: "asset-sub mono", style: { marginBottom: "6px" } }, `Evidence: ${c.evidence_summary}`),
                  h("div", { className: "asset-sub mono", style: { color: "#4BE3AC", marginBottom: "10px" } }, `Fix: ${c.fix_commit}`),
                  h("button", { className: "btn-pill lime", onClick: () => inspectCauseTransactions(c.cause_key) }, `Inspect ${fmtInt(c.tx_count)} Flagged Transactions`)
                );
              })
            )
          ),

          activeView === "transactions" && h(
            "div",
            { className: "neo-card" },
            h(
              "div",
              { className: "card-head" },
              h("div", null, h("h2", null, `Flagged Transactions (${fmtInt(txPage.total)} matching)`), h("div", { className: "asset-sub" }, "Click Inspect / Edit to update customer ID or remediation status")),
              h(
                "div",
                { className: "inline-row" },
                h("input", { className: "search-input", placeholder: "Search TX, Order, Customer…", value: searchText, onChange: e => { setSearchText(e.target.value); setPageOffset(0); } }),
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
                { className: "neo-table" },
                h("thead", null, h("tr", null, h("th", null, "TX ID"), h("th", null, "Order"), h("th", null, "Customer"), h("th", null, "Cause"), h("th", null, "Amount"), h("th", null, "Closed"), h("th", null, "Remediation"), h("th", null, "Action"))),
                h(
                  "tbody",
                  null,
                  txPage.transactions.map(t =>
                    h("tr", { key: t.tx_id },
                      h("td", { className: "mono" }, t.tx_id),
                      h("td", { className: "mono" }, t.order_id),
                      h("td", { className: "mono", style: { color: "#D7F5A8" } }, t.customer_id),
                      h("td", null, t.classification),
                      h("td", { className: "mono" }, fmtUsd(t.discrepancy_cents)),
                      h("td", { className: "mono" }, t.closed_month),
                      h("td", { className: "mono" }, t.remediation_status),
                      h("td", null, h("button", { className: "icon-dots-btn", onClick: () => setSelectedTx(t) }, "Inspect / Edit"))
                    )
                  )
                )
              )
            ),
            h(
              "div",
              { className: "inline-row", style: { justifyContent: "space-between", marginTop: "12px" } },
              h("span", { className: "asset-sub mono" }, `Showing ${txPage.total === 0 ? 0 : pageOffset + 1}–${Math.min(pageOffset + 50, txPage.total)} of ${fmtInt(txPage.total)}`),
              h("div", { className: "inline-row" },
                h("button", { className: "btn-pill", disabled: pageOffset === 0, onClick: () => setPageOffset(p => Math.max(0, p - 50)) }, "Previous 50"),
                h("button", { className: "btn-pill", disabled: pageOffset + 50 >= txPage.total, onClick: () => setPageOffset(p => p + 50) }, "Next 50")
              )
            )
          ),

          activeView === "remediation" && h(
            React.Fragment,
            null,
            h(
              "div",
              { className: "kpi-four-grid" },
              h(ExecutiveKpiCard, { title: "Total Discrepancy", amountCents: summary.total_gap_cents, subText: `${fmtInt(summary.total_flagged_tx)} flagged transactions`, iconKind: "alert", tone: "amber" }),
              h(ExecutiveKpiCard, { title: "True Cash Paid Twice", amountCents: summary.true_cash_loss_cents, subText: `${fmtInt(dupCustomers)} unique customers · Finance outreach`, iconKind: "bank", tone: "neutral" }),
              h(ExecutiveKpiCard, { title: "Accounting & Backfill", amountCents: summary.accounting_timing_cents, subText: "Missing ledger + FX + UTC cutoff", iconKind: "ledger", tone: "neutral" }),
              h(ExecutiveKpiCard, { title: "Unexplained Balance", amountCents: summary.unexplained_cents, subText: "100% reconciled to the cent", iconKind: "check", tone: "mint" })
            ),
            h(
              "div",
              { className: "neo-card" },
              h("div", { className: "card-head" }, h("h2", null, "Tiered Remediation Action Plan")),
              h("div", { className: "table-wrap" },
                h("table", { className: "neo-table" },
                  h("thead", null, h("tr", null, h("th", null, "Root Cause"), h("th", null, "Amount"), h("th", null, "Customers"), h("th", null, "Customer Charge?"), h("th", null, "Approved Remediation Action"))),
                  h("tbody", null,
                    causes.map(c => {
                      const meta = CAUSE_ICONS[c.cause_key] || { fg: "#D7F5A8" };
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
                        h("td", { className: "mono", style: { color: c.cause_key === "DOUBLE_REFUND" ? "#F0AD48" : "#4BE3AC" } }, chargeLabel),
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
