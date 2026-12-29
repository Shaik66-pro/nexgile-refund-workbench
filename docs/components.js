/* Signature 3D & interactive React components for NEXGILE APEX */
(() => {
  const { createElement: h, useEffect, useRef, useState } = React;

  function fmtUsd(cents) {
    const num = Number(cents || 0);
    const sign = num < 0 ? "-" : "";
    return `${sign}$${(Math.abs(num) / 100).toFixed(2)}`;
  }

  function TiltCard({ children, className = "", accent = "" }) {
    const ref = useRef(null);

    function handleMove(e) {
      const el = ref.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;
      const rx = (0.5 - py) * 7;
      const ry = (px - 0.5) * 8;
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
      const dx = (e.clientX - (rect.left + rect.width / 2)) * 0.14;
      const dy = (e.clientY - (rect.top + rect.height / 2)) * 0.18;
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
      const duration = 380;

      function tick(now) {
        const progress = Math.min(1, (now - startedAt) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        const nextVal = Math.round(start + delta * eased);
        setDisplay(nextVal);
        if (progress < 1) {
          rafId = requestAnimationFrame(tick);
        } else {
          prevRef.current = target;
        }
      }
      rafId = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(rafId);
    }, [target]);

    return h("span", { className: "mono" }, isUsdCents ? fmtUsd(display) : String(display));
  }

  function ApexFinancialCore({ state }) {
    const canvasRef = useRef(null);
    const recon = state.reconciliation;
    const isClean = recon.reconciled_clean;
    const txCount = Math.max(1, recon.provider_tx_count);
    const anomalyCount = recon.discrepancies.length;

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      let raf = 0;
      let angle = 0;

      const particleCount = Math.min(34, 10 + txCount * 3);
      const particles = Array.from({ length: particleCount }, (_, idx) => ({
        t: (idx / particleCount),
        speed: 0.0022 + (idx % 4) * 0.0005,
        lane: (idx % 4) - 1.5,
        anomaly: idx < anomalyCount * 2,
      }));

      function draw() {
        const dpr = window.devicePixelRatio || 1;
        const w = canvas.clientWidth;
        const ht = canvas.clientHeight;
        if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(ht * dpr)) {
          canvas.width = Math.floor(w * dpr);
          canvas.height = Math.floor(ht * dpr);
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, ht);

        const leftX = w * 0.16;
        const midX = w * 0.5;
        const rightX = w * 0.84;
        const cy = ht * 0.52;

        // Subtle perspective grid
        ctx.strokeStyle = "rgba(198, 166, 107, 0.07)";
        ctx.lineWidth = 1;
        for (let i = -3; i <= 3; i++) {
          ctx.beginPath();
          ctx.moveTo(0, cy + i * 26);
          ctx.lineTo(w, cy + i * 26);
          ctx.stroke();
        }

        // Curved conduits between Provider Vault -> Core -> Ledger Vault
        for (let lane = -1.5; lane <= 1.5; lane += 1) {
          ctx.beginPath();
          ctx.moveTo(leftX, cy + lane * 14);
          ctx.bezierCurveTo(w * 0.34, cy + lane * 36, w * 0.66, cy + lane * 36, rightX, cy + lane * 14);
          ctx.strokeStyle = "rgba(0, 230, 160, 0.18)";
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }

        // Particles along Bezier conduits
        for (const p of particles) {
          p.t = (p.t + p.speed) % 1;
          const u = 1 - p.t;
          const y0 = cy + p.lane * 14;
          const y1 = cy + p.lane * 36;
          const px = u * u * u * leftX + 3 * u * u * p.t * (w * 0.34) + 3 * u * p.t * p.t * (w * 0.66) + p.t * p.t * p.t * rightX;
          const py = u * u * u * y0 + 3 * u * u * p.t * y1 + 3 * u * p.t * p.t * y1 + p.t * p.t * p.t * y0;

          ctx.beginPath();
          ctx.arc(px, py, p.anomaly ? 3.4 : 2.6, 0, Math.PI * 2);
          ctx.fillStyle = p.anomaly ? "#FA6175" : "#00E6A0";
          ctx.shadowColor = p.anomaly ? "#FA6175" : "#00E6A0";
          ctx.shadowBlur = 10;
          ctx.fill();
          ctx.shadowBlur = 0;
        }

        // 3D Orbital Core Ring at center
        angle += 0.015;
        ctx.save();
        ctx.translate(midX, cy);
        for (let ring = 0; ring < 3; ring++) {
          ctx.save();
          ctx.rotate(angle * (ring % 2 === 0 ? 1 : -0.7) + ring * 0.8);
          ctx.scale(1, 0.42);
          ctx.beginPath();
          ctx.arc(0, 0, 44 + ring * 12, 0, Math.PI * 2);
          ctx.strokeStyle = !isClean && ring === 2 ? "rgba(250, 97, 117, 0.65)" : ring === 1 ? "rgba(198, 166, 107, 0.6)" : "rgba(0, 230, 160, 0.55)";
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.restore();
        }
        ctx.beginPath();
        ctx.arc(0, 0, 16, 0, Math.PI * 2);
        ctx.fillStyle = isClean ? "rgba(0, 230, 160, 0.25)" : "rgba(250, 97, 117, 0.25)";
        ctx.fill();
        ctx.strokeStyle = isClean ? "#00E6A0" : "#FA6175";
        ctx.stroke();
        ctx.restore();

        // Vault nodes
        [
          { x: leftX, label: "PROVIDER", sub: fmtUsd(recon.provider_total_usd_cents), color: "#C6A66B" },
          { x: rightX, label: "LEDGER", sub: fmtUsd(recon.ledger_total_usd_cents), color: isClean ? "#00E6A0" : "#F0AD48" },
        ].forEach(node => {
          ctx.beginPath();
          ctx.arc(node.x, cy, 24, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(17, 26, 34, 0.92)";
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = node.color;
          ctx.stroke();

          ctx.fillStyle = "#F3F5F7";
          ctx.font = "600 10px Inter, sans-serif";
          ctx.textAlign = "center";
          ctx.fillText(node.label, node.x, cy - 34);
          ctx.fillStyle = node.color;
          ctx.font = "600 11px JetBrains Mono, monospace";
          ctx.fillText(node.sub, node.x, cy + 40);
        });

        raf = requestAnimationFrame(draw);
      }

      raf = requestAnimationFrame(draw);
      return () => cancelAnimationFrame(raf);
    }, [isClean, txCount, anomalyCount, recon.provider_total_usd_cents, recon.ledger_total_usd_cents]);

    return h(
      TiltCard,
      { accent: isClean ? "mint" : "coral" },
      h(
        "div",
        { className: "section-header" },
        h("div", null, h("h2", null, "APEX FINANCIAL CORE"), h("div", { className: "section-sub" }, "Live 3D settlement-to-ledger telemetry conduit")),
        h("span", { className: `pill ${isClean ? "pill-mint" : "pill-coral"}` }, h("span", { className: "dot" }), isClean ? "Balanced Flow" : `${anomalyCount} Variance Signal(s)`)
      ),
      h(
        "div",
        { className: "core-canvas-wrap" },
        h("canvas", { ref: canvasRef, className: "core-canvas" }),
        h(
          "div",
          { className: "core-hud" },
          h("div", { className: "core-hud-row mono" }, h("span", null, `SETTLEMENTS: ${recon.provider_tx_count}`), h("span", null, `LEDGER ROWS: ${recon.ledger_entry_count}`)),
          h("div", { className: "core-hud-row mono" }, h("span", null, `DELTA: ${fmtUsd(recon.discrepancy_usd_cents)}`), h("span", null, `UNEXPLAINED: ${fmtUsd(recon.unexplained_remainder_usd_cents)}`))
        )
      )
    );
  }

  function IntegrityMatrix({ state, onSelectRefund }) {
    const ledgerByRef = {};
    for (const l of state.ledger_entries) {
      (ledgerByRef[l.refund_id] ||= []).push(l);
    }
    const stlByRef = {};
    for (const s of state.provider_settlements) {
      if (s.refund_id) (stlByRef[s.refund_id] ||= []).push(s);
    }

    const cells = state.requests.map(req => {
      const stls = stlByRef[req.id] || [];
      const leds = ledgerByRef[req.id] || [];
      let kind = "matched";
      let label = "MATCHED";
      if (stls.length > leds.length && leds.length >= 1) {
        kind = "duplicate";
        label = `DUPLICATE (${stls.length}v${leds.length})`;
      } else if (stls.length > 0 && leds.length === 0) {
        kind = "unrecorded";
        label = "MISSING LEDGER";
      } else if (stls.length === 0 && leds.length === 0) {
        kind = "failed";
        label = req.status;
      }
      return { req, stls, leds, kind, label };
    });

    return h(
      TiltCard,
      { accent: "gold" },
      h(
        "div",
        { className: "section-header" },
        h("div", null, h("h2", null, "INTEGRITY MATRIX"), h("div", { className: "section-sub" }, "Click any refund cell to inspect its live Transaction Trace or edit customer details")),
        h("span", { className: "pill pill-gold mono" }, `${cells.length} Refunds Tracked`)
      ),
      cells.length === 0
        ? h("div", { className: "section-sub" }, "No transactions in current workspace. Submit a refund or load the synthetic baseline.")
        : h(
            "div",
            { className: "matrix-grid" },
            cells.map(({ req, stls, leds, kind, label }) =>
              h(
                "div",
                {
                  key: req.id,
                  className: `matrix-cell ${kind}`,
                  role: "button",
                  tabIndex: 0,
                  onClick: () => onSelectRefund(req.id),
                  onKeyDown: e => { if (e.key === "Enter" || e.key === " ") onSelectRefund(req.id); },
                },
                h("div", { className: "mono", style: { fontSize: "0.75rem", color: "#C6A66B" } }, req.id),
                h("div", { style: { fontWeight: 600, fontSize: "0.84rem", margin: "3px 0" } }, req.customer_id),
                h("div", { className: "mono", style: { fontSize: "0.78rem" } }, `${(req.amount_cents / 100).toFixed(2)} ${req.currency}`),
                h("div", { className: "mono", style: { fontSize: "0.7rem", marginTop: "6px", color: kind === "duplicate" ? "#FA6175" : kind === "unrecorded" ? "#F0AD48" : kind === "matched" ? "#00E6A0" : "#8B9BB0" } }, `${label} · P:${stls.length} L:${leds.length}`)
              )
            )
          )
    );
  }

  function TransactionTraceDrawer({ refundId, state, onClose, onUpdateCustomer, onRecoverPayout }) {
    const req = state.requests.find(r => r.id === refundId);
    const [cust, setCust] = useState(req ? req.customer_id : "");
    const [order, setOrder] = useState(req ? req.order_id : "");
    const [reason, setReason] = useState(req ? req.reason : "");
    const [comm, setComm] = useState(req ? (req.communication_status || "PENDING") : "PENDING");
    const [saving, setSaving] = useState(false);

    useEffect(() => {
      if (req) {
        setCust(req.customer_id);
        setOrder(req.order_id);
        setReason(req.reason || "");
        setComm(req.communication_status || "PENDING");
      }
    }, [refundId, req?.customer_id, req?.order_id, req?.reason, req?.communication_status]);

    useEffect(() => {
      function onKey(e) { if (e.key === "Escape") onClose(); }
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }, [onClose]);

    if (!req) return null;

    const settlements = state.provider_settlements.filter(s => s.refund_id === req.id);
    const ledgers = state.ledger_entries.filter(l => l.refund_id === req.id);
    const events = state.worker_events.filter(e => e.refund_id === req.id).slice().reverse();
    const unrecorded = settlements.filter(s => !ledgers.some(l => l.provider_tx_id === s.provider_tx_id));

    async function handleSave(e) {
      e.preventDefault();
      setSaving(true);
      try {
        await onUpdateCustomer(req.id, {
          customer_id: cust,
          order_id: order,
          reason,
          communication_status: comm,
        });
      } finally {
        setSaving(false);
      }
    }

    return h(
      "div",
      { className: "drawer-backdrop", onClick: e => { if (e.target === e.currentTarget) onClose(); } },
      h(
        "aside",
        { className: "drawer-panel", role: "dialog", "aria-label": "Transaction Trace" },
        h(
          "div",
          { className: "section-header" },
          h("div", null, h("h2", null, "TRANSACTION TRACE"), h("div", { className: "section-sub mono" }, `${req.id} · ${(req.amount_cents / 100).toFixed(2)} ${req.currency}`)),
          h(MagneticButton, { className: "btn-sm", onClick: onClose }, "Close (Esc)")
        ),
        h(
          "div",
          { className: "timeline" },
          h("div", { className: "timeline-step" }, h("strong", null, "1. Checkout API Accepted"), h("div", { className: "section-sub mono" }, `Order ${req.order_id} · Customer ${req.customer_id} · Key ${req.idempotency_key}`)),
          events.map(ev =>
            h(
              "div",
              { key: ev.event_id, className: `timeline-step ${ev.event_type.includes("CRASH") || ev.event_type.includes("DECLINED") ? "bad" : ev.event_type.includes("TIMEOUT") || ev.event_type.includes("RETRY") ? "warn" : ""}` },
              h("strong", { className: "mono", style: { fontSize: "0.8rem" } }, `${ev.worker_id} · ${ev.event_type}`),
              h("div", { className: "section-sub" }, ev.detail)
            )
          ),
          h(
            "div",
            { className: `timeline-step ${settlements.length > 1 ? "bad" : settlements.length === 0 ? "warn" : ""}` },
            h("strong", null, `Provider Settlements (${settlements.length})`),
            settlements.length === 0
              ? h("div", { className: "section-sub" }, "No settlement emitted")
              : settlements.map(s => h("div", { key: s.settlement_id, className: "section-sub mono" }, `${s.provider_tx_id} · ${fmtUsd(s.usd_amount_cents)} (${s.settled_at})`))
          ),
          h(
            "div",
            { className: `timeline-step ${ledgers.length === 0 && settlements.length > 0 ? "bad" : ""}` },
            h("strong", null, `Ledger Entries (${ledgers.length})`),
            ledgers.length === 0
              ? h("div", { className: "section-sub" }, "No ledger entry recorded")
              : ledgers.map(l => h("div", { key: l.entry_id, className: "section-sub mono" }, `${l.entry_id} · ${l.provider_tx_id} · ${fmtUsd(l.usd_amount_cents)}`))
          )
        ),
        unrecorded.length === 1 && ledgers.length === 0
          ? h(
              MagneticButton,
              {
                className: "btn-mint",
                onClick: () => onRecoverPayout(req.id, unrecorded[0].provider_tx_id),
              },
              `Backfill Missing Ledger Entry (${unrecorded[0].provider_tx_id})`
            )
          : null,
        h(
          "form",
          { onSubmit: handleSave, style: { borderTop: "1px solid var(--border)", paddingTop: "14px" } },
          h("h3", { style: { margin: "0 0 10px", fontSize: "0.9rem", color: "#C6A66B" } }, "Edit Customer & Order Details (Live Sync)"),
          h(
            "div",
            { className: "form-grid" },
            h("label", { className: "field" }, "Customer ID", h("input", { value: cust, onChange: e => setCust(e.target.value), required: true })),
            h("label", { className: "field" }, "Order ID", h("input", { value: order, onChange: e => setOrder(e.target.value), required: true })),
            h("label", { className: "field" }, "Communication Status",
              h("select", { value: comm, onChange: e => setComm(e.target.value) },
                h("option", { value: "PENDING" }, "PENDING"),
                h("option", { value: "NOTIFIED" }, "NOTIFIED"),
                h("option", { value: "RESOLVED" }, "RESOLVED"),
                h("option", { value: "DISPUTED" }, "DISPUTED")
              )
            ),
            h("label", { className: "field" }, "Refund Reason", h("input", { value: reason, onChange: e => setReason(e.target.value) })),
            h("div", { className: "full-span" }, h(MagneticButton, { type: "submit", className: "btn-gold", disabled: saving }, saving ? "Saving…" : "Update Customer Details Everywhere"))
          )
        )
      )
    );
  }

  window.NexgileComponents = {
    fmtUsd,
    TiltCard,
    MagneticButton,
    AnimatedCounter,
    ApexFinancialCore,
    IntegrityMatrix,
    TransactionTraceDrawer,
  };
})();
