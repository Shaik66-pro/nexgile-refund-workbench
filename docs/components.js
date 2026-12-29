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
        const p = Math.min(1, (now - t0) / 360);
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

  function DonutKpiCard({ title, amountCents, subText, badgeText, badgeKind = "mint", pct = 97, ringColor = "#D7F5A8" }) {
    const r = 30;
    const c = 2 * Math.PI * r;
    const offset = c * (1 - Math.max(0, Math.min(100, pct)) / 100);

    return h(
      "div",
      { className: "neo-card kpi-donut-card" },
      h(
        "div",
        { className: "kpi-meta-col" },
        h("div", { className: "kpi-title" }, title),
        h("div", { className: "kpi-figure" }, h(AnimatedCounter, { value: amountCents, isUsdCents: true })),
        h(
          "div",
          { className: "kpi-sub-row" },
          h("span", { className: "mono" }, subText),
          h("span", { className: `pill pill-${badgeKind}` }, badgeText)
        )
      ),
      h(
        "div",
        { className: "donut-wrap" },
        h(
          "svg",
          { className: "donut-svg", viewBox: "0 0 78 78" },
          h("circle", { cx: 39, cy: 39, r, fill: "none", stroke: "rgba(255,255,255,0.08)", strokeWidth: 8 }),
          h("circle", {
            cx: 39,
            cy: 39,
            r,
            fill: "none",
            stroke: ringColor,
            strokeWidth: 8,
            strokeLinecap: "round",
            strokeDasharray: c,
            strokeDashoffset: offset,
            style: { transition: "stroke-dashoffset 450ms ease", filter: `drop-shadow(0 0 6px ${ringColor}66)` },
          })
        ),
        h("span", { className: "donut-label mono" }, `${pct}%`)
      )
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
    const maxCents = 800000; // $8K top scale
    const yTicks = ["$8K", "$6K", "$4K", "$2K", "$0K"];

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

  function SafetyVaultCard({ summary, onRunReconcile, onOpenSafety }) {
    return h(
      "div",
      { className: "neo-card vault-card" },
      h(
        "div",
        { className: "vault-top" },
        h("div", { className: "rail-logo", style: { width: 34, height: 34 } }, h("div", { className: "rail-logo-inner" }, "NX")),
        h("button", { className: "circle-action-btn", onClick: onRunReconcile, title: "Run Live Reconciliation" }, "+")
      ),
      h(
        "div",
        null,
        h("div", { className: "vault-label" }, "Wrongly At Risk (clawback.py Blocked)"),
        h("div", { className: "vault-amount" }, h(AnimatedCounter, { value: summary.wrongly_at_risk_cents, isUsdCents: true }))
      ),
      h(
        "div",
        { className: "vault-bottom" },
        h("span", { className: "mono", style: { cursor: "pointer" }, onClick: onOpenSafety }, `*****  *****  ${fmtInt(summary.false_positives_count)} FP`),
        h("div", { className: "dual-rings", title: "clawback.py blocked (read-only)", onClick: onOpenSafety, style: { cursor: "pointer" } }, h("span"), h("span"))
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
    DonutKpiCard,
    VerticalGroupedBarChart,
    SafetyVaultCard,
    TransactionEditDrawer,
  };
})();
