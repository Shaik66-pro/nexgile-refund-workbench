/* Bar Graphs, 3D Tilt Cards, Counters & Transaction Editor Components for NEXGILE Audit Workspace */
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

  function TiltCard({ children, className = "", accent = "" }) {
    const ref = useRef(null);

    function handleMove(e) {
      const el = ref.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;
      const rx = (0.5 - py) * 5;
      const ry = (px - 0.5) * 6;
      el.style.transform = `perspective(1050px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateZ(2px)`;
      el.style.setProperty("--mx", `${(px * 100).toFixed(1)}%`);
      el.style.setProperty("--my", `${(py * 100).toFixed(1)}%`);
    }

    function handleLeave() {
      const el = ref.current;
      if (!el) return;
      el.style.transform = "perspective(1050px) rotateX(0deg) rotateY(0deg) translateZ(0px)";
    }

    return h(
      "div",
      {
        ref,
        className: `tilt-card ${accent ? `accent-${accent}` : ""} ${className}`.trim(),
        onMouseMove: handleMove,
        onMouseLeave: handleLeave,
      },
      children
    );
  }

  function MagneticButton({ children, className = "", onClick, type = "button", disabled = false, title = "" }) {
    const ref = useRef(null);

    function handleMove(e) {
      const el = ref.current;
      if (!el || disabled) return;
      const rect = el.getBoundingClientRect();
      const dx = (e.clientX - (rect.left + rect.width / 2)) * 0.12;
      const dy = (e.clientY - (rect.top + rect.height / 2)) * 0.16;
      el.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
    }

    function handleLeave() {
      const el = ref.current;
      if (!el) return;
      el.style.transform = "translate3d(0, 0, 0)";
    }

    return h(
      "button",
      {
        ref,
        type,
        disabled,
        title,
        className: `mag-btn ${className}`.trim(),
        onClick,
        onMouseMove: handleMove,
        onMouseLeave: handleLeave,
      },
      children
    );
  }

  function AnimatedCounter({ value, isUsdCents = false }) {
    const target = Number(value || 0);
    const [display, setDisplay] = useState(target);
    const prevRef = useRef(target);

    useEffect(() => {
      const start = prevRef.current;
      const delta = target - start;
      if (delta === 0) return;
      let rafId = 0;
      const startedAt = performance.now();
      const duration = 340;

      function tick(now) {
        const p = Math.min(1, (now - startedAt) / duration);
        const eased = 1 - Math.pow(1 - p, 3);
        setDisplay(Math.round(start + delta * eased));
        if (p < 1) rafId = requestAnimationFrame(tick);
        else prevRef.current = target;
      }
      rafId = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(rafId);
    }, [target]);

    return h("span", { className: "mono" }, isUsdCents ? fmtUsd(display) : fmtInt(display));
  }

  const CAUSE_COLORS = {
    DOUBLE_REFUND: "#FA6175",
    BLIND_RETRY_CRASH: "#F0AD48",
    STALE_FX: "#C6A66B",
    UTC_CUTOFF: "#00E6A0",
  };

  function DiscrepancyBarGraph({ causes, onInspectCause, onOpenDetails }) {
    const [hovered, setHovered] = useState(null);
    const axisMaxCents = 1800000; // $18k scale matching $0k $5k $9k $14k $18k
    const ticks = ["$0k", "$5k", "$9k", "$14k", "$18k"];

    return h(
      TiltCard,
      { accent: "gold" },
      h(
        "div",
        { className: "section-header" },
        h(
          "div",
          null,
          h("h2", null, "Discrepancy Breakdown by Root Cause"),
          h("div", { className: "section-sub" }, "Click any bar to inspect its flagged transactions in SQLite")
        ),
        h(MagneticButton, { className: "btn-sm btn-gold", onClick: onOpenDetails }, "Details")
      ),
      h(
        "div",
        { className: "bar-chart-wrap" },
        causes.map(c => {
          const pctWidth = Math.min(100, (c.amount_cents / axisMaxCents) * 100);
          const color = CAUSE_COLORS[c.cause_key] || "#00E6A0";
          const isHov = hovered === c.cause_key;
          return h(
            "div",
            {
              key: c.cause_key,
              className: `bar-row ${isHov ? "hovered" : ""}`,
              role: "button",
              tabIndex: 0,
              onClick: () => onInspectCause(c.cause_key),
              onKeyDown: e => { if (e.key === "Enter" || e.key === " ") onInspectCause(c.cause_key); },
              onMouseEnter: () => setHovered(c.cause_key),
              onMouseLeave: () => setHovered(null),
            },
            h(
              "div",
              { className: "bar-label-col" },
              h("span", { className: "bar-title" }, c.title),
              h("span", { className: "bar-sub mono" }, `${fmtInt(c.tx_count)} tx · ${fmtInt(c.unique_customers)} cust`)
            ),
            h(
              "div",
              { className: "bar-track" },
              h("div", {
                className: "bar-fill",
                style: {
                  width: `${pctWidth.toFixed(2)}%`,
                  background: `linear-gradient(90deg, ${color}CC, ${color})`,
                  boxShadow: `0 0 18px ${color}44`,
                },
              })
            ),
            h("div", { className: "bar-value mono", style: { color } }, fmtUsd(c.amount_cents))
          );
        }),
        h(
          "div",
          { className: "bar-axis mono" },
          h("span", { className: "bar-axis-spacer" }),
          h(
            "div",
            { className: "bar-axis-ticks" },
            ticks.map(t => h("span", { key: t }, t))
          ),
          h("span", { className: "bar-axis-end" })
        )
      )
    );
  }

  function ShareBarGraph({ causes, onInspectCause }) {
    return h(
      TiltCard,
      { accent: "mint" },
      h(
        "div",
        { className: "section-header" },
        h(
          "div",
          null,
          h("h2", null, "Share of $41,212.87 Gap"),
          h("div", { className: "section-sub" }, "Exact proportional attribution across the 4 root causes")
        ),
        h("span", { className: "pill pill-mint mono" }, "100.00% Explained")
      ),
      h(
        "div",
        { className: "share-stack" },
        causes.map(c => {
          const color = CAUSE_COLORS[c.cause_key] || "#00E6A0";
          return h("div", {
            key: c.cause_key,
            className: "share-segment",
            title: `${c.title}: ${c.share_pct}% (${fmtUsd(c.amount_cents)})`,
            style: { width: `${c.share_pct}%`, background: color },
            onClick: () => onInspectCause(c.cause_key),
          });
        })
      ),
      h(
        "div",
        { className: "share-bars-list" },
        causes.map(c => {
          const color = CAUSE_COLORS[c.cause_key] || "#00E6A0";
          return h(
            "div",
            {
              key: c.cause_key,
              className: "share-bar-item",
              role: "button",
              tabIndex: 0,
              onClick: () => onInspectCause(c.cause_key),
              onKeyDown: e => { if (e.key === "Enter" || e.key === " ") onInspectCause(c.cause_key); },
            },
            h(
              "div",
              { className: "share-bar-head" },
              h("span", null, h("span", { className: "legend-swatch", style: { background: color } }), c.title),
              h("span", { className: "mono", style: { color } }, `${c.share_pct}% · ${fmtUsd(c.amount_cents)}`)
            ),
            h(
              "div",
              { className: "share-mini-track" },
              h("div", { className: "share-mini-fill", style: { width: `${c.share_pct}%`, background: color } })
            )
          );
        })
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
          { className: "section-header" },
          h("div", null, h("h2", null, tx.tx_id), h("div", { className: "section-sub mono" }, `${tx.classification} · ${fmtUsd(tx.discrepancy_cents)}`)),
          h(MagneticButton, { className: "btn-sm", onClick: onClose }, "Close (Esc)")
        ),
        h(
          "div",
          { className: "timeline" },
          h("div", { className: "timeline-step" }, h("strong", null, "Order & Settlement"), h("div", { className: "section-sub mono" }, `Order ${tx.order_id} · Settled ${tx.settled_at}`)),
          h("div", { className: "timeline-step warn" }, h("strong", null, "Root Cause Attribution"), h("div", { className: "section-sub mono" }, `${tx.cause_key} / ${tx.sub_cause}`)),
          h("div", { className: "timeline-step bad" }, h("strong", null, "Provider vs. Ledger Status"), h("div", { className: "section-sub mono" }, `Provider: ${tx.provider_status} | Ledger: ${tx.ledger_status} | Closed: ${tx.closed_month}`)),
          h("div", { className: "timeline-step" }, h("strong", null, "FX Basis"), h("div", { className: "section-sub mono" }, `Currency ${tx.currency} · Applied ${tx.fx_applied} vs Expected ${tx.fx_expected}`))
        ),
        h(
          "form",
          { onSubmit: handleSubmit, style: { borderTop: "1px solid var(--border)", paddingTop: "14px" } },
          h("h3", { style: { margin: "0 0 10px", fontSize: "0.9rem", color: "#C6A66B" } }, "Update Customer / Remediation Status in SQLite"),
          h(
            "div",
            { className: "form-grid" },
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
            h("div", { className: "full-span" }, h(MagneticButton, { type: "submit", className: "btn-gold", disabled: saving }, saving ? "Updating SQLite…" : "Save Changes"))
          )
        )
      )
    );
  }

  window.NexgileComponents = {
    fmtUsd,
    fmtInt,
    CAUSE_COLORS,
    TiltCard,
    MagneticButton,
    AnimatedCounter,
    DiscrepancyBarGraph,
    ShareBarGraph,
    TransactionEditDrawer,
  };
})();
