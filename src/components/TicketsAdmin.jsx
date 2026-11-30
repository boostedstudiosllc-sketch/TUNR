import { useEffect, useState } from "react";
import { muted, label, field, bigButton } from "./Sheet.jsx";
import LoadError from "./LoadError.jsx";
import { loadTicketStats, saveTicketSettings } from "../lib/tickets.js";
import { exactMoney } from "../lib/ticketRules.js";

// Settings → Admin → Tickets (145): what's sold, TUNR's fees, and the fee.
export default function TicketsAdmin({ onToast }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);

  function load() {
    setError("");
    return loadTicketStats()
      .then((x) => {
        setD(x);
        setForm({ fixed: String(x.settings.fee_fixed_cents / 100), percent: String(x.settings.fee_percent), max: String(x.settings.max_per_order), open: x.settings.open });
      })
      .catch((e) => setError(e.message));
  }
  useEffect(() => {
    load();
  }, []);

  async function save(next = form) {
    setBusy(true);
    try {
      await saveTicketSettings({ fee_fixed_cents: Math.round(Number(next.fixed) * 100), fee_percent: Number(next.percent), max_per_order: Math.floor(Number(next.max)), open: next.open });
      onToast("Saved");
      await load();
    } catch (e) {
      onToast(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div style={muted}>Hosts sell tickets to one-off meets and shows. Money goes to the host's own Stripe account; TUNR keeps the fee buyers pay on top. Cancelled or removed meets are refunded in full by the daily job.</div>
      <LoadError message={error} onRetry={load} />
      {!d && !error && <div style={{ ...muted, marginTop: 10 }}>Loading…</div>}
      {d && form && (
        <>
          <div style={{ ...card, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, fontFamily: "'Barlow', sans-serif", fontSize: 14 }}>
            <div>
              <b>{Number(d.tickets_sold || 0).toLocaleString("en-US")}</b> tickets sold
            </div>
            <div>
              <b>{Number(d.hosts_linked || 0).toLocaleString("en-US")}</b> hosts with payouts
            </div>
            <div>
              <b>{exactMoney(d.sales_cents)}</b> to hosts
            </div>
            <div>
              <b>{exactMoney(d.fees_cents)}</b> TUNR fees
            </div>
            <div>
              <b>{exactMoney(d.fees_30d_cents)}</b> fees, 30 days
            </div>
            <div>
              <b>{Number(d.refunded_orders || 0).toLocaleString("en-US")}</b> refunded orders
            </div>
          </div>
          <div style={{ ...muted, fontSize: 12 }}>Stripe's card fee comes out of TUNR's fee.</div>
          <div style={card}>
            <div style={{ display: "flex", gap: 8 }}>
              <div style={{ flex: 1 }}>
                <div style={label}>FEE PER TICKET ($)</div>
                <input style={field} inputMode="decimal" value={form.fixed} onChange={(e) => setForm({ ...form, fixed: e.target.value.replace(/[^0-9.]/g, "") })} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={label}>+ % OF PRICE</div>
                <input style={field} inputMode="decimal" value={form.percent} onChange={(e) => setForm({ ...form, percent: e.target.value.replace(/[^0-9.]/g, "") })} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={label}>MAX A PERSON</div>
                <input style={field} inputMode="numeric" value={form.max} onChange={(e) => setForm({ ...form, max: e.target.value.replace(/\D/g, "") })} />
              </div>
            </div>
            <button disabled={busy} onClick={() => save()} style={bigButton}>
              SAVE
            </button>
            <button disabled={busy} onClick={() => save({ ...form, open: !form.open })} style={{ ...bigButton, background: "var(--n-1a1a1a)", border: "1px solid var(--n-2a2a2a)", color: "var(--n-cccccc)" }}>
              {form.open ? "PAUSE ALL TICKET SALES" : "TURN TICKET SALES BACK ON"}
            </button>
          </div>
          <div style={{ ...label, marginTop: 12 }}>MEETS WITH SALES</div>
          {d.events.length === 0 && <div style={muted}>None yet.</div>}
          {d.events.map((e) => (
            <div key={e.id} style={{ ...muted, color: "var(--n-cccccc)", padding: "6px 0", borderBottom: "1px solid var(--n-222222)" }}>
              <b>{e.title}</b> · {new Date(e.start_at).toLocaleDateString("en-US", { timeZone: "America/New_York" })} · {e.sold || 0} sold · {exactMoney(e.sales_cents)} to host · {exactMoney(e.fees_cents)} fees{e.cancelled ? " · cancelled" : ""}
            </div>
          ))}
        </>
      )}
    </div>
  );
}

const card = { background: "var(--n-141414)", border: "1px solid var(--n-222222)", borderRadius: 12, padding: "12px 14px", marginTop: 12 };
