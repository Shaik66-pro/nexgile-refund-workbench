/* Browser-side simulation engine mirroring the Python/SQLite backend for static GitHub Pages */
(() => {
  const FX = { USD: 1.0, EUR: 1.085, GBP: 1.272 };
  const FX_INT = { USD: 10000, EUR: 10850, GBP: 12720 };

  function toCents(amount) {
    const num = Number(amount);
    if (!Number.isFinite(num)) return NaN;
    return Math.round(num * 100);
  }

  function convertToUsdCents(cents, currency) {
    const code = String(currency || "USD").toUpperCase();
    const rateInt = FX_INT[code];
    if (!rateInt) throw new Error(`Unsupported currency: ${currency}`);
    return {
      usd_cents: Math.round((cents * rateInt) / 10000),
      rate_str: FX[code].toFixed(4),
    };
  }

  function nowIso() {
    return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  }

  function createBrowserSimulator() {
    const sim = {
      requests: [],
      queue: [],
      ledger_entries: [],
      provider_settlements: [],
      provider_charges: {},
      worker_events: [],
      seq: 1,
    };

    function seedBaseline(includeBuggyBaseline = true) {
      sim.requests = [];
      sim.queue = [];
      sim.ledger_entries = [];
      sim.provider_settlements = [];
      sim.provider_charges = {};
      sim.worker_events = [];
      sim.seq = 1;
      if (!includeBuggyBaseline) return getState();

      const ts = nowIso();
      sim.requests = [
        { id: "REF-SYN-001", order_id: "ORD-SYN-901", customer_id: "CUST-101", amount_cents: 12000, currency: "USD", idempotency_key: "idem-syn-001", reason: "Damaged item", fault_mode: "normal", communication_status: "RESOLVED", status: "SUCCEEDED", provider_tx_id: "PTX-SYN-1001", attempt_count: 1, created_at: ts, updated_at: ts },
        { id: "REF-SYN-002", order_id: "ORD-SYN-902", customer_id: "CUST-102", amount_cents: 8550, currency: "EUR", idempotency_key: "idem-syn-002", reason: "Size mismatch", fault_mode: "normal", communication_status: "RESOLVED", status: "SUCCEEDED", provider_tx_id: "PTX-SYN-1002", attempt_count: 1, created_at: ts, updated_at: ts },
        { id: "REF-SYN-003", order_id: "ORD-SYN-903", customer_id: "CUST-103", amount_cents: 25000, currency: "USD", idempotency_key: "idem-syn-003", reason: "Cancelled order", fault_mode: "timeout_after_charge", communication_status: "PENDING", status: "SUCCEEDED", provider_tx_id: "PTX-SYN-1003A", attempt_count: 2, created_at: ts, updated_at: ts },
        { id: "REF-SYN-004", order_id: "ORD-SYN-904", customer_id: "CUST-104", amount_cents: 14000, currency: "GBP", idempotency_key: "idem-syn-004", reason: "Late delivery", fault_mode: "crash_after_charge", communication_status: "PENDING", status: "FAILED", provider_tx_id: null, attempt_count: 1, created_at: ts, updated_at: ts },
      ];
      const eurUsd = convertToUsdCents(8550, "EUR").usd_cents;
      const gbpUsd = convertToUsdCents(14000, "GBP").usd_cents;

      sim.ledger_entries = [
        { entry_id: "LED-SYN-001", refund_id: "REF-SYN-001", customer_id: "CUST-101", provider_tx_id: "PTX-SYN-1001", amount_cents: 12000, currency: "USD", usd_amount_cents: 12000, fx_rate: "1.0000", recorded_at: ts },
        { entry_id: "LED-SYN-002", refund_id: "REF-SYN-002", customer_id: "CUST-102", provider_tx_id: "PTX-SYN-1002", amount_cents: 8550, currency: "EUR", usd_amount_cents: eurUsd, fx_rate: "1.0850", recorded_at: ts },
        { entry_id: "LED-SYN-003", refund_id: "REF-SYN-003", customer_id: "CUST-103", provider_tx_id: "PTX-SYN-1003A", amount_cents: 25000, currency: "USD", usd_amount_cents: 25000, fx_rate: "1.0000", recorded_at: ts },
      ];
      sim.provider_settlements = [
        { settlement_id: "STL-SYN-001", provider_tx_id: "PTX-SYN-1001", refund_id: "REF-SYN-001", customer_id: "CUST-101", amount_cents: 12000, currency: "USD", usd_amount_cents: 12000, settled_at: ts, source: "synthetic_seed" },
        { settlement_id: "STL-SYN-002", provider_tx_id: "PTX-SYN-1002", refund_id: "REF-SYN-002", customer_id: "CUST-102", amount_cents: 8550, currency: "EUR", usd_amount_cents: eurUsd, settled_at: ts, source: "synthetic_seed" },
        { settlement_id: "STL-SYN-003", provider_tx_id: "PTX-SYN-1003A", refund_id: "REF-SYN-003", customer_id: "CUST-103", amount_cents: 25000, currency: "USD", usd_amount_cents: 25000, settled_at: ts, source: "synthetic_seed" },
        { settlement_id: "STL-SYN-004", provider_tx_id: "PTX-SYN-1003B", refund_id: "REF-SYN-003", customer_id: "CUST-103", amount_cents: 25000, currency: "USD", usd_amount_cents: 25000, settled_at: ts, source: "synthetic_seed" },
        { settlement_id: "STL-SYN-005", provider_tx_id: "PTX-SYN-1004", refund_id: "REF-SYN-004", customer_id: "CUST-104", amount_cents: 14000, currency: "GBP", usd_amount_cents: gbpUsd, settled_at: ts, source: "synthetic_seed" },
      ];
      sim.worker_events = [
        { event_id: 2, worker_id: "worker-2", refund_id: "REF-SYN-004", event_type: "WORKER_CRASH", detail: "Synthetic baseline: worker crashed after provider charge PTX-SYN-1004 before ledger write", created_at: ts },
        { event_id: 1, worker_id: "worker-1", refund_id: "REF-SYN-003", event_type: "PROVIDER_TIMEOUT", detail: "Synthetic baseline: timeout after PTX-SYN-1003A; legacy retry created PTX-SYN-1003B", created_at: ts },
      ];
      return getState();
    }

    function reconcile() {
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
          const detail = hasOtherLedger
            ? `Duplicate provider payout ${s.provider_tx_id} for refund ${s.refund_id} not in ledger`
            : `Provider settlement ${s.provider_tx_id} (${s.settlement_id}) missing from internal ledger`;
          discrepancies.push({
            cause,
            provider_tx_id: s.provider_tx_id,
            refund_id: s.refund_id,
            customer_id: s.customer_id,
            amount_cents: s.amount_cents,
            currency: s.currency,
            usd_amount_cents: s.usd_amount_cents,
            detail,
          });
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
        customers: Array.from(b.customers).sort(),
        evidence: b.evidence,
      }));
      const explained = breakdown.reduce((a, b) => a + b.usd_amount_cents, 0);

      return {
        synthetic_disclaimer: "Synthetic test workbench data — not Nexgile production or October close records.",
        provider_tx_count: sim.provider_settlements.length,
        ledger_entry_count: sim.ledger_entries.length,
        provider_total_usd_cents: providerTotal,
        provider_total_usd: (providerTotal / 100).toFixed(2),
        ledger_total_usd_cents: ledgerTotal,
        ledger_total_usd: (ledgerTotal / 100).toFixed(2),
        discrepancy_usd_cents: diff,
        discrepancy_usd: (diff / 100).toFixed(2),
        explained_usd_cents: explained,
        explained_usd: (explained / 100).toFixed(2),
        unexplained_remainder_usd_cents: diff - explained,
        unexplained_remainder_usd: ((diff - explained) / 100).toFixed(2),
        reconciled_clean: diff === 0,
        breakdown,
        discrepancies,
      };
    }

    function submitRefund(payload) {
      const safeMode = Boolean(payload.safe_mode);
      const orderId = String(payload.order_id || "").trim();
      const customerId = String(payload.customer_id || "").trim();
      const idemKey = String(payload.idempotency_key || "").trim();
      const currency = String(payload.currency || "USD").trim().toUpperCase();
      const reason = String(payload.reason || "Customer refund").trim().slice(0, 200);
      const faultMode = String(payload.fault_mode || "normal").trim();
      const amountCents = toCents(payload.amount);

      if (!orderId || !customerId || !idemKey || !(amountCents > 0) || !FX[currency]) {
        throw new Error("Validation failed: order_id, customer_id, valid currency, idempotency_key, and positive amount are required.");
      }

      if (safeMode) {
        const existing = sim.requests.find(r => r.idempotency_key === idemKey);
        if (existing) {
          if (
            existing.order_id !== orderId ||
            existing.customer_id !== customerId ||
            existing.amount_cents !== amountCents ||
            existing.currency !== currency
          ) {
            throw new Error(`409 Conflict: Idempotency key '${idemKey}' is already bound to ${existing.customer_id} / ${existing.order_id}. Generate a new key for updated customer details or edit the existing record.`);
          }
          return { deduplicated: true, refund: existing, state: getState() };
        }
      }

      const id = `REF-SIM-${String(sim.seq++).padStart(4, "0")}`;
      const workerId = `worker-${((sim.seq - 1) % 4) + 1}`;
      const ts = nowIso();
      const reqObj = {
        id,
        order_id: orderId,
        customer_id: customerId,
        amount_cents: amountCents,
        currency,
        idempotency_key: safeMode ? idemKey : `${idemKey}#${Math.random().toString(16).slice(2, 6)}`,
        reason,
        fault_mode: faultMode,
        communication_status: "PENDING",
        status: "QUEUED",
        provider_tx_id: null,
        attempt_count: 0,
        created_at: ts,
        updated_at: ts,
      };
      sim.requests.unshift(reqObj);
      sim.queue.unshift({ queue_id: sim.seq, refund_id: id, status: "DONE", claimed_by: workerId });

      const { usd_cents, rate_str } = convertToUsdCents(amountCents, currency);
      const maxAttempts = 2;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        reqObj.attempt_count = attempt;
        if (faultMode === "force_fail") {
          reqObj.status = "FAILED";
          sim.worker_events.unshift({ event_id: sim.worker_events.length + 1, worker_id: workerId, refund_id: id, event_type: "PROVIDER_DECLINED", detail: "Simulated provider decline", created_at: ts });
          return { deduplicated: false, refund: reqObj, state: getState() };
        }
        if (faultMode === "transient_fail" && attempt === 1) {
          sim.worker_events.unshift({ event_id: sim.worker_events.length + 1, worker_id: workerId, refund_id: id, event_type: "RETRYABLE_ERROR", detail: "attempt=1 Simulated 503", created_at: ts });
          continue;
        }

        let ptx;
        if (safeMode && sim.provider_charges[idemKey]) {
          ptx = sim.provider_charges[idemKey];
          sim.worker_events.unshift({ event_id: sim.worker_events.length + 1, worker_id: workerId, refund_id: id, event_type: "IDEMPOTENT_RECOVERY", detail: `Recovered existing ${ptx}`, created_at: ts });
        } else {
          ptx = `PTX-SIM-${Math.random().toString(16).slice(2, 10).toUpperCase()}`;
          if (safeMode) sim.provider_charges[idemKey] = ptx;
          sim.provider_settlements.unshift({
            settlement_id: `STL-${Math.random().toString(16).slice(2, 8).toUpperCase()}`,
            provider_tx_id: ptx,
            refund_id: id,
            customer_id: customerId,
            amount_cents: amountCents,
            currency,
            usd_amount_cents: usd_cents,
            settled_at: ts,
            source: "browser_sim",
          });
        }

        if (faultMode === "timeout_after_charge" && attempt === 1) {
          sim.worker_events.unshift({ event_id: sim.worker_events.length + 1, worker_id: workerId, refund_id: id, event_type: "RETRYABLE_ERROR", detail: `Provider committed ${ptx} then timed out`, created_at: ts });
          continue;
        }

        if (faultMode === "crash_after_charge" && !safeMode) {
          reqObj.status = "FAILED";
          sim.worker_events.unshift({ event_id: sim.worker_events.length + 1, worker_id: workerId, refund_id: id, event_type: "WORKER_CRASH_SIMULATED", detail: `Crashed after ${ptx} before ledger write`, created_at: ts });
          return { deduplicated: false, refund: reqObj, state: getState() };
        }

        sim.ledger_entries.unshift({
          entry_id: `LED-${Math.random().toString(16).slice(2, 8).toUpperCase()}`,
          refund_id: id,
          customer_id: customerId,
          provider_tx_id: ptx,
          amount_cents: amountCents,
          currency,
          usd_amount_cents: usd_cents,
          fx_rate: rate_str,
          recorded_at: ts,
        });
        reqObj.status = "SUCCEEDED";
        reqObj.provider_tx_id = ptx;
        sim.worker_events.unshift({ event_id: sim.worker_events.length + 1, worker_id: workerId, refund_id: id, event_type: "LEDGER_RECORDED", detail: `Recorded ${ptx} on attempt ${attempt}`, created_at: ts });
        return { deduplicated: false, refund: reqObj, state: getState() };
      }
      return { deduplicated: false, refund: reqObj, state: getState() };
    }

    function updateCustomer(refundId, patch) {
      const req = sim.requests.find(r => r.id === refundId);
      if (!req) throw new Error(`Refund ${refundId} not found`);
      const nextCust = String(patch.customer_id ?? req.customer_id).trim();
      const nextOrder = String(patch.order_id ?? req.order_id).trim();
      const nextReason = String(patch.reason ?? req.reason).trim();
      const nextComm = String(patch.communication_status ?? req.communication_status ?? "PENDING").toUpperCase();
      if (!nextCust || !nextOrder) throw new Error("customer_id and order_id cannot be empty");

      req.customer_id = nextCust;
      req.order_id = nextOrder;
      req.reason = nextReason;
      req.communication_status = nextComm;
      req.updated_at = nowIso();

      for (const l of sim.ledger_entries) if (l.refund_id === refundId) l.customer_id = nextCust;
      for (const s of sim.provider_settlements) if (s.refund_id === refundId) s.customer_id = nextCust;
      sim.worker_events.unshift({
        event_id: sim.worker_events.length + 1,
        worker_id: "operator",
        refund_id: refundId,
        event_type: "CUSTOMER_UPDATED",
        detail: `Updated customer=${nextCust}, order=${nextOrder}, comm=${nextComm}`,
        created_at: nowIso(),
      });
      return { updated: true, refund: req, state: getState() };
    }

    function recoverPayout(refundId, providerTxId) {
      const stl = sim.provider_settlements.find(s => s.refund_id === refundId && s.provider_tx_id === providerTxId);
      if (!stl) throw new Error(`Settlement ${providerTxId} not found`);
      if (!sim.ledger_entries.some(l => l.provider_tx_id === providerTxId)) {
        const { usd_cents, rate_str } = convertToUsdCents(stl.amount_cents, stl.currency);
        sim.ledger_entries.unshift({
          entry_id: `LED-${Math.random().toString(16).slice(2, 8).toUpperCase()}`,
          refund_id: refundId,
          customer_id: stl.customer_id,
          provider_tx_id: providerTxId,
          amount_cents: stl.amount_cents,
          currency: stl.currency,
          usd_amount_cents: usd_cents,
          fx_rate: rate_str,
          recorded_at: nowIso(),
        });
      }
      const req = sim.requests.find(r => r.id === refundId);
      if (req) {
        req.status = "SUCCEEDED";
        req.provider_tx_id = providerTxId;
        req.updated_at = nowIso();
      }
      sim.worker_events.unshift({
        event_id: sim.worker_events.length + 1,
        worker_id: "recovery-engine",
        refund_id: refundId,
        event_type: "LEDGER_RECOVERED",
        detail: `Backfilled missing ledger entry for ${providerTxId}`,
        created_at: nowIso(),
      });
      return { recovered: true, state: getState() };
    }

    function getState() {
      return {
        mode: "browser_simulation",
        fx_rates: { USD: "1.0000", EUR: "1.0850", GBP: "1.2720" },
        requests: [...sim.requests],
        queue: [...sim.queue],
        ledger_entries: [...sim.ledger_entries],
        provider_settlements: [...sim.provider_settlements],
        worker_events: [...sim.worker_events],
        reconciliation: reconcile(),
      };
    }

    return { seedBaseline, submitRefund, updateCustomer, recoverPayout, getState };
  }

  window.NexgileSimEngine = { createBrowserSimulator, toCents };
})();
