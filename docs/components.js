/* Obsidian Glass Components: KPI Cards, Smooth Orange/Pink Line Chart, Insights & Editor Drawer */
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
        const p = Math.min(1, (now - t0) / 340);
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

  function ObsidianKpiCard({ title, amountCents, subText, badgeText, iconKind, tone = "neutral" }) {
    return h(
      "div",
      { className: `kpi-card ${tone !== "neutral" ? `accent-${tone}` : ""}`.trim() },
      h(
        "div",
        { className: "kpi-card-top" },
        h("span", { className: "kpi-card-label" }, title),
        h("span", { className: "kpi-icon-badge" }, h(KpiIcon, { kind: iconKind }))
      ),
      h("div", { className: "kpi-card-value" }, h(AnimatedCounter, { value: amountCents, isUsdCents: true })),
      h(
        "div",
        { className: "kpi-card-foot" },
        h("span", null, subText),
        badgeText && h("span", { className: `trend-pill ${tone === "orange" ? "orange" : tone === "green" ? "green" : ""}` }, badgeText)
      )
    );
  }

  function smoothPath(points) {
    if (!points.length) return "";
    if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
    let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i];
      const p1 = points[i + 1];
      const cx = ((p0.x + p1.x) / 2).toFixed(1);
      d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
    }
    return d;
  }

  function SmoothAnalyticsChart({ causes, onInspectCause }) {
    const [chartTab, setChartTab] = useState("line"); // line | bars
    const [hoverIdx, setHoverIdx] = useState(null);

    // Derive chart points directly from the 4 real causes in SQLite/mirror
    const ordered = causes.slice().sort((a, b) => a.cause_number - b.cause_number);
    let runningCents = 0;
    const series = ordered.map(c => {
      runningCents += c.amount_cents;
      return {
        key: c.cause_key,
        label: c.title.replace("Oct 31 ", "").replace("Stale ", ""),
        amountCents: c.amount_cents,
        cumulativeCents: runningCents,
        txCount: c.tx_count,
        sharePct: c.share_pct,
      };
    });

    const W = 560;
    const H = 210;
    const padL = 48;
    const padR = 48;
    const padT = 18;
    const padB = 30;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxCents = Math.max(4200000, runningCents); // $42K scale covers cumulative $41,212.87 cleanly

    const causePts = series.map((s, idx) => ({
      x: padL + (series.length <= 1 ? plotW / 2 : (idx / (series.length - 1)) * plotW),
      y: padT + plotH - (s.amountCents / maxCents) * plotH,
      ...s,
    }));
    const cumPts = series.map((s, idx) => ({
      x: padL + (series.length <= 1 ? plotW / 2 : (idx / (series.length - 1)) * plotW),
      y: padT + plotH - (s.cumulativeCents / maxCents) * plotH,
      ...s,
    }));

    const causeD = smoothPath(causePts);
    const cumD = smoothPath(cumPts);
    const cumArea = cumPts.length
      ? `${cumD} L ${cumPts[cumPts.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${cumPts[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : "";

    const activePoint = hoverIdx !== null ? series[hoverIdx] : null;
    const yLabels = ["$42K", "$28K", "$14K", "$0"];

    return h(
      "div",
      { className: "glass-card" },
      h(
        "div",
        { className: "card-head" },
        h(
          "div",
          null,
          h("h2", null, "Discrepancy Performance Analytics"),
          h("div", { className: "card-sub" }, "Root-cause attribution & cumulative reconciliation curve")
        ),
        h(
          "div",
          { className: "inline-row" },
          h("span", { className: "trend-pill orange" }, "● Cause Gap ($)"),
          h("span", { className: "trend-pill pink" }, "● Cumulative ($)"),
          h(
            "div",
            { className: "seg-group" },
            h("button", { className: `seg-btn ${chartTab === "line" ? "active" : ""}`, onClick: () => setChartTab("line") }, "Line"),
            h("button", { className: `seg-btn ${chartTab === "bars" ? "active" : ""}`, onClick: () => setChartTab("bars") }, "Bars")
          )
        )
      ),
      chartTab === "line"
        ? h(
            "div",
            { className: "chart-surface" },
            activePoint && h(
              "div",
              { className: "chart-tooltip mono" },
              h("div", { style: { fontWeight: 700, color: "#FFFFFF", marginBottom: "3px" } }, activePoint.label),
              h("div", { style: { color: "#FF7138" } }, `Cause: ${fmtUsd(activePoint.amountCents)} (${activePoint.sharePct}%)`),
              h("div", { style: { color: "#E879B0" } }, `Cumulative: ${fmtUsd(activePoint.cumulativeCents)} · ${activePoint.txCount} tx`)
            ),
            h(
              "svg",
              { className: "line-svg", viewBox: `0 0 ${W} ${H}` },
              h(
                "defs",
                null,
                h("linearGradient", { id: "pinkAreaGrad", x1: "0", y1: "0", x2: "0", y2: "1" },
                  h("stop", { offset: "0%", stopColor: "#E879B0", stopOpacity: "0.26" }),
                  h("stop", { offset: "100%", stopColor: "#E879B0", stopOpacity: "0.0" })
                )
              ),
              yLabels.map((lbl, idx) => {
                const y = padT + (idx / (yLabels.length - 1)) * plotH;
                return h("g", { key: lbl },
                  h("line", { x1: padL, y1: y, x2: W - padR, y2: y, stroke: "rgba(255,255,255,0.06)", strokeDasharray: "3 4" }),
                  h("text", { x: padL - 8, y: y + 4, textAnchor: "end", fill: "#7A7A7A", fontSize: "10", className: "mono" }, lbl)
                );
              }),
              cumArea && h("path", { d: cumArea, fill: "url(#pinkAreaGrad)" }),
              h("path", { d: cumD, className: "line-path", stroke: "#E879B0" }),
              h("path", { d: causeD, className: "line-path", stroke: "#FF7138" }),
              causePts.map((pt, idx) =>
                h("g", {
                  key: pt.key,
                  style: { cursor: "pointer" },
                  onMouseEnter: () => setHoverIdx(idx),
                  onMouseLeave: () => setHoverIdx(null),
                  onClick: () => onInspectCause(pt.key),
                },
                  h("circle", { cx: pt.x, cy: pt.y, r: 18, fill: "transparent" }),
                  h("circle", { cx: cumPts[idx].x, cy: cumPts[idx].y, r: hoverIdx === idx ? 5.5 : 4, fill: "#E879B0", stroke: "#171717", strokeWidth: 1.8 }),
                  h("circle", { cx: pt.x, cy: pt.y, r: hoverIdx === idx ? 6 : 4.5, fill: "#FF7138", stroke: "#171717", strokeWidth: 1.8 }),
                  h("text", { x: pt.x, y: H - 6, textAnchor: "middle", fill: hoverIdx === idx ? "#FFFFFF" : "#8A8A8A", fontSize: "10.5" }, pt.label)
                )
              )
            )
          )
        : h(
            "div",
            { className: "chart-surface", style: { display: "flex", flexDirection: "column", gap: "12px", padding: "16px" } },
            ordered.map(c => {
              const pctW = Math.min(100, (c.amount_cents / 1800000) * 100);
              const color = c.cause_key === "DOUBLE_REFUND" ? "#FF7138" : c.cause_key === "BLIND_RETRY_CRASH" ? "#E879B0" : c.cause_key === "UTC_CUTOFF" ? "#35C98A" : "#C4B5FD";
              return h(
                "div",
                { key: c.cause_key, style: { cursor: "pointer" }, onClick: () => onInspectCause(c.cause_key) },
                h("div", { className: "inline-row", style: { justifyContent: "space-between", fontSize: "0.78rem", marginBottom: "5px" } },
                  h("span", { style: { fontWeight: 600 } }, `${c.title} (${c.tx_count} tx)`),
                  h("span", { className: "mono", style: { color } }, `${fmtUsd(c.amount_cents)} · ${c.share_pct}%`)
                ),
                h("div", { style: { height: "8px", borderRadius: "999px", background: "rgba(255,255,255,0.07)", overflow: "hidden" } },
                  h("div", { style: { width: `${pctW.toFixed(1)}%`, height: "100%", background: color, borderRadius: "999px" } })
                )
              );
            })
          )
    );
  }

  function InsightsRecommendationsCard({ summary, causes, onRunReconcile, onOpenPlan }) {
    const cashPct = ((summary.true_cash_loss_cents / Math.max(1, summary.total_gap_cents)) * 100).toFixed(2);
    const acctPct = ((summary.accounting_timing_cents / Math.max(1, summary.total_gap_cents)) * 100).toFixed(2);
    const dupCustomers = (causes.find(c => c.cause_key === "DOUBLE_REFUND") || {}).unique_customers || 0;

    return h(
      "div",
      { className: "glass-card", style: { display: "flex", flexDirection: "column", justifyContent: "space-between" } },
      h(
        "div",
        null,
        h("div", { className: "card-head" },
          h("div", null, h("h2", null, "Insights & Recommendations"), h("div", { className: "card-sub" }, "Verified variance split & action priorities")),
          h("span", { className: "trend-pill green" }, "100% Attributed")
        ),
        h("div", { className: "split-bar" },
          h("div", { style: { width: `${cashPct}%`, background: "#FF7138" } }),
          h("div", { style: { width: `${acctPct}%`, background: "#E879B0" } })
        ),
        h("div", { className: "insight-row" },
          h("div", null, h("div", { style: { fontSize: "0.82rem", fontWeight: 600, color: "#FF7138" } }, "True Cash Paid Twice"), h("div", { className: "card-sub" }, `${fmtInt(dupCustomers)} customers · ${cashPct}% · Outreach review`)),
          h("span", { className: "mono", style: { fontWeight: 700, color: "#FF7138" } }, fmtUsd(summary.true_cash_loss_cents))
        ),
        h("div", { className: "insight-row" },
          h("div", null, h("div", { style: { fontSize: "0.82rem", fontWeight: 600, color: "#E879B0" } }, "Missing Ledger + FX + Cutoff"), h("div", { className: "card-sub" }, `Safe backfill & reclass · ${acctPct}%`)),
          h("span", { className: "mono", style: { fontWeight: 700, color: "#E879B0" } }, fmtUsd(summary.accounting_timing_cents))
        ),
        h("div", { className: "insight-row", style: { marginBottom: 0 } },
          h("div", null, h("div", { style: { fontSize: "0.82rem", fontWeight: 600, color: "#35C98A" } }, "Recommended Priority"), h("div", { className: "card-sub" }, "Halt blind debiting; backfill 14 missing ledger rows first")),
          h("span", { className: "trend-pill green" }, "Safe")
        )
      ),
      h(
        "div",
        { className: "inline-row", style: { marginTop: "14px" } },
        h("button", { className: "action-btn primary", style: { flex: 1 }, onClick: onRunReconcile }, "Run Reconciliation"),
        h("button", { className: "action-btn", onClick: onOpenPlan }, "Remediation Plan")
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
        { className: "drawer-panel", role: "dialog", "aria-label": "Flagged Transaction Details" },
        h(
          "div",
          { className: "card-head" },
          h("div", null, h("h2", null, tx.tx_id), h("div", { className: "card-sub mono" }, `${tx.classification} · ${fmtUsd(tx.discrepancy_cents)}`)),
          h("button", { className: "action-btn sm", onClick: onClose }, "Close")
        ),
        h("div", { className: "card-sub mono" }, `Order: ${tx.order_id} · Settled: ${tx.settled_at}`),
        h("div", { className: "card-sub mono" }, `Cause: ${tx.cause_key} / ${tx.sub_cause}`),
        h("div", { className: "card-sub mono" }, `Provider: ${tx.provider_status} · Ledger: ${tx.ledger_status} · Closed: ${tx.closed_month}`),
        h(
          "form",
          { onSubmit: handleSubmit, style: { borderTop: "1px solid var(--border-glass)", paddingTop: "14px" } },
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
          h("button", { type: "submit", className: "action-btn primary", disabled: saving }, saving ? "Saving…" : "Save Changes")
        )
      )
    );
  }

  window.NexgileComponents = {
    fmtUsd,
    fmtInt,
    AnimatedCounter,
    ObsidianKpiCard,
    SmoothAnalyticsChart,
    InsightsRecommendationsCard,
    TransactionEditDrawer,
  };
})();
