/* Visual Components matched to reference UI: Donut KPI Ring, Vertical Grouped Bar Chart, Vault Card & Editor Drawer */
(() => {
  const { createElement: h, useEffect, useRef, useState } = React;

  function fmtUsd(cents) {
    const num = Number(cents || 0);
    const sign = num < 0 ? "-" : "";
    return `${sign}$${(Math.abs(num) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function fmtInt(n) {
    return Number(n || 0).toLocaleString("en-US");
  }

  function AnimatedCounter({ value, isUsdCents = false }) {
    const target = Number(value || 0);
    const [display, setDisplay] = useState(target);
    const prevRef = useRef(target);

    useEffect(() => {
      const start = prevRef.current;
      const delta = target - start;
      if (delta === 0) return;
      let raf = 0;
      const t0 = performance.now();
      function tick(now) {
        const p = Math.min(1, (now - t0) / 140);
        const eased = 1 - Math.pow(1 - p, 3);
        setDisplay(Math.round(start + delta * eased));
        if (p < 1) raf = requestAnimationFrame(tick);
        else prevRef.current = target;
      }
      raf = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(raf);
    }, [target]);

    return h("span", { className: "mono" }, isUsdCents ? fmtUsd(display) : fmtInt(display));
  }

  function KpiIcon({ kind }) {
    const common = { width: 15, height: 15, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" };
    if (kind === "bank") {
      return h("svg", common, h("path", { d: "M3 10h18" }), h("path", { d: "M5 10v8" }), h("path", { d: "M9 10v8" }), h("path", { d: "M15 10v8" }), h("path", { d: "M19 10v8" }), h("path", { d: "M3 20h18" }), h("path", { d: "M12 3l9 5H3l9-5z" }));
    }
    if (kind === "ledger") {
      return h("svg", common, h("path", { d: "M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21V5.5z" }), h("path", { d: "M9 8h6" }), h("path", { d: "M9 12h4" }));
    }
    if (kind === "alert") {
      return h("svg", common, h("path", { d: "M10.3 3.9L1.8 18.5A2 2 0 0 0 3.5 21.5h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" }), h("path", { d: "M12 9v5" }), h("circle", { cx: 12, cy: 17.2, r: 0.7, fill: "currentColor" }));
    }
    return h("svg", common, h("circle", { cx: 12, cy: 12, r: 9 }), h("path", { d: "M8.5 12.5l2.5 2.5 4.8-5.2" }));
  }

  function ExecutiveKpiCard({ title, amountCents, subText, iconKind, tone = "neutral" }) {
    return h(
      "div",
      { className: `kpi-stat-card ${tone !== "neutral" ? `tone-${tone}` : ""}`.trim() },
      h(
        "div",
        { className: "kpi-stat-head" },
        h("span", { className: "kpi-stat-label" }, title),
        h("span", { className: "kpi-icon-box" }, h(KpiIcon, { kind: iconKind }))
      ),
      h("div", { className: "kpi-stat-value" }, h(AnimatedCounter, { value: amountCents, isUsdCents: true })),
      h("div", { className: "kpi-stat-sub" }, subText)
    );
  }

  const CAUSE_SHORT = {
    DOUBLE_REFUND: "Double",
    BLIND_RETRY_CRASH: "Retries",
    STALE_FX: "Stale FX",
    UTC_CUTOFF: "Cutoff",
  };

  function VerticalGroupedBarChart({ causes, onInspectCause }) {
    const [mode, setMode] = useState("causes"); // causes | subbreakdown
    const maxCents = 1800000; // $18K top scale
    const yTicks = ["$18K", "$13.5K", "$9K", "$4.5K", "$0K"];

    const totalGap = Math.max(1, causes.reduce((acc, c) => acc + c.amount_cents, 0));
    const subGroups = [];
    for (const c of causes) {
      let subs = [];
      try { if (c.sub_breakdown_json) subs = JSON.parse(c.sub_breakdown_json); } catch (_) {}
      if (subs.length > 0) {
        for (const s of subs) {
          subGroups.push({
            key: c.cause_key,
            label: s.label.includes("Timeout") ? "Timeouts" : "Crashes",
            primaryCents: s.amount_cents,
            secondaryPct: Number(((s.amount_cents / totalGap) * 100).toFixed(2)),
            tooltip: `${s.label}: ${fmtUsd(s.amount_cents)} (${s.tx_count} tx)`,
          });
        }
      } else {
        subGroups.push({
          key: c.cause_key,
          label: CAUSE_SHORT[c.cause_key] || c.title,
          primaryCents: c.amount_cents,
          secondaryPct: c.share_pct,
          tooltip: `${c.title}: ${fmtUsd(c.amount_cents)} (${fmtInt(c.tx_count)} tx)`,
        });
      }
    }

    const groups = mode === "causes"
      ? causes.map(c => ({
          key: c.cause_key,
          label: CAUSE_SHORT[c.cause_key] || c.title,
          primaryCents: c.amount_cents,
          secondaryPct: c.share_pct,
          tooltip: `${c.title}: ${fmtUsd(c.amount_cents)} (${c.share_pct}%)`,
        }))
      : subGroups;

    return h(
      "div",
      { className: "neo-card" },
      h(
        "div",
        { className: "card-head" },
        h(
          "div",
          { className: "legend-row" },
          h("span", { className: "legend-item" }, h("span", { className: "legend-dot", style: { background: "#D7F5A8" } }), "Discrepancy ($)"),
          h("span", { className: "legend-item" }, h("span", { className: "legend-dot", style: { background: "#5CCDF2" } }), "Gap Share (%)")
        ),
        h(
          "select",
          { className: "filter-select", value: mode, onChange: e => setMode(e.target.value), "aria-label": "Chart grouping" },
          h("option", { value: "causes" }, "By Root Cause (4)"),
          h("option", { value: "subbreakdown" }, "By Sub-Cause (5)")
        )
      ),
      h(
        "div",
        { className: "vchart-wrap" },
        h(
          "div",
          { className: "vchart-plot" },
          h(
            "div",
            { className: "vchart-gridlines" },
            yTicks.map(t => h("div", { key: t, className: "vchart-gridline" }))
          ),
          groups.map(g => {
            const hPrimary = Math.max(4, Math.min(100, (g.primaryCents / maxCents) * 100));
            const hShare = Math.max(4, Math.min(100, g.secondaryPct * 2));
            return h(
              "div",
              {
                key: g.label,
                className: "vchart-group",
                title: g.tooltip,
                role: "button",
                tabIndex: 0,
                onClick: () => onInspectCause(g.key),
                onKeyDown: e => { if (e.key === "Enter" || e.key === " ") onInspectCause(g.key); },
              },
              h(
                "div",
                { className: "vchart-bars" },
                h("div", { className: "vchart-track" }, h("div", { className: "vchart-bar lime", style: { height: `${hPrimary.toFixed(1)}%` } })),
                h("div", { className: "vchart-track" }, h("div", { className: "vchart-bar cyan", style: { height: `${hShare.toFixed(1)}%` } }))
              ),
              h("span", { className: "vchart-xlabel" }, g.label)
            );
          })
        ),
        h(
          "div",
          { className: "vchart-yaxis mono" },
          yTicks.map(t => h("span", { key: t }, t))
        )
      )
    );
  }

  function CashVsAccountingCard({ summary, causes, onRunReconcile, onOpenPlan }) {
    const cashPct = ((summary.true_cash_loss_cents / Math.max(1, summary.total_gap_cents)) * 100).toFixed(2);
    const acctPct = ((summary.accounting_timing_cents / Math.max(1, summary.total_gap_cents)) * 100).toFixed(2);
    const dupCustomers = (causes.find(c => c.cause_key === "DOUBLE_REFUND") || {}).unique_customers || 0;

    return h(
      "div",
      { className: "neo-card" },
      h(
        "div",
        { className: "card-head", style: { marginBottom: "8px" } },
        h("div", null, h("h2", null, "Gap Impact Split"), h("div", { className: "asset-sub" }, `Only ${fmtUsd(summary.true_cash_loss_cents)} left twice; ${fmtUsd(summary.accounting_timing_cents)} is missing ledger, stale FX, and UTC cutoff shift.`)),
        h(
          "div",
          { className: "inline-row" },
          h("button", { className: "btn-pill lime", onClick: onRunReconcile }, "Run Reconciliation"),
          h("button", { className: "btn-pill", onClick: onOpenPlan }, "Remediation Plan")
        )
      ),
      h("div", { className: "split-bar-track" },
        h("div", { className: "split-bar-cash", style: { width: `${cashPct}%` } }),
        h("div", { className: "split-bar-acct", style: { width: `${acctPct}%` } })
      ),
      h("div", { className: "split-banner-metrics" },
        h("div", { className: "split-stat-item" },
          h("div", null, h("div", { style: { fontWeight: 600, color: "#F25C69" } }, "True Cash Paid Twice"), h("div", { className: "asset-sub" }, `${fmtInt(dupCustomers)} unique customers · ${cashPct}%`)),
          h("span", { className: "mono", style: { fontWeight: 700, color: "#F25C69" } }, fmtUsd(summary.true_cash_loss_cents))
        ),
        h("div", { className: "split-stat-item" },
          h("div", null, h("div", { style: { fontWeight: 600, color: "#4BE3AC" } }, "Missing Ledger + FX + Cutoff"), h("div", { className: "asset-sub" }, `Accounting & timing · ${acctPct}%`)),
          h("span", { className: "mono", style: { fontWeight: 700, color: "#4BE3AC" } }, fmtUsd(summary.accounting_timing_cents))
        )
      )
    );
  }

  function TransactionEditDrawer({ tx, onClose, onSave }) {
    const [cust, setCust] = useState(tx ? tx.customer_id : "");
    const [rem, setRem] = useState(tx ? tx.remediation_status : "PENDING_REVIEW");
    const [saving, setSaving] = useState(false);

    useEffect(() => {
      if (tx) {
        setCust(tx.customer_id);
        setRem(tx.remediation_status);
      }
    }, [tx?.tx_id, tx?.customer_id, tx?.remediation_status]);

    useEffect(() => {
      function onKey(e) { if (e.key === "Escape") onClose(); }
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }, [onClose]);

    if (!tx) return null;

    async function handleSubmit(e) {
      e.preventDefault();
      setSaving(true);
      try {
        await onSave(tx.tx_id, { customer_id: cust, remediation_status: rem });
        onClose();
      } finally {
        setSaving(false);
      }
    }

    return h(
      "div",
      { className: "drawer-backdrop", onClick: e => { if (e.target === e.currentTarget) onClose(); } },
      h(
        "aside",
        { className: "drawer-panel", role: "dialog", "aria-label": "Flagged Transaction Audit" },
        h(
          "div",
          { className: "card-head" },
          h("div", null, h("h2", null, tx.tx_id), h("div", { className: "asset-sub mono" }, `${tx.classification} · ${fmtUsd(tx.discrepancy_cents)}`)),
          h("button", { className: "btn-pill", onClick: onClose }, "Close")
        ),
        h("div", { className: "asset-sub mono" }, `Order: ${tx.order_id} · Settled: ${tx.settled_at}`),
        h("div", { className: "asset-sub mono" }, `Cause: ${tx.cause_key} / ${tx.sub_cause}`),
        h("div", { className: "asset-sub mono" }, `Provider: ${tx.provider_status} · Ledger: ${tx.ledger_status} · Closed: ${tx.closed_month}`),
        h(
          "form",
          { onSubmit: handleSubmit, style: { borderTop: "1px solid var(--border-subtle)", paddingTop: "14px" } },
          h("label", { className: "field" }, "Customer ID", h("input", { value: cust, onChange: e => setCust(e.target.value), required: true })),
          h("label", { className: "field" }, "Remediation Status",
            h("select", { value: rem, onChange: e => setRem(e.target.value) },
              h("option", { value: "REQUIRES_FINANCE_REVIEW" }, "REQUIRES_FINANCE_REVIEW"),
              h("option", { value: "SAFE_TO_BACKFILL" }, "SAFE_TO_BACKFILL"),
              h("option", { value: "ACCOUNTING_REVALUE" }, "ACCOUNTING_REVALUE"),
              h("option", { value: "RECLASSIFY_TO_OCT" }, "RECLASSIFY_TO_OCT"),
              h("option", { value: "CONTACTED" }, "CONTACTED"),
              h("option", { value: "RESOLVED" }, "RESOLVED")
            )
          ),
          h("button", { type: "submit", className: "btn-pill lime", disabled: saving }, saving ? "Saving…" : "Save Changes")
        )
      )
    );
  }

  window.NexgileComponents = {
    fmtUsd,
    fmtInt,
    AnimatedCounter,
    ExecutiveKpiCard,
    VerticalGroupedBarChart,
    CashVsAccountingCard,
    TransactionEditDrawer,
  };
})();
