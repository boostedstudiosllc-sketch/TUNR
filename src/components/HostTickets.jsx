import { useEffect, useState } from "react";
import Sheet, { sheetTitle, muted, label, field, bigButton, quietButton } from "./Sheet.jsx";
import LoadError from "./LoadError.jsx";
import TicketGate from "./TicketGate.jsx";
import { loadEventTickets, loadHostSales, saveTicketType, loadPayoutAccount, setUpPayouts, openPayoutDashboard, refundOrder } from "../lib/tickets.js";
import { exactMoney, money, payoutLine, ticketError } from "../lib/ticketRules.js";

const NEW = { id: null, name: "", price: "", capacity: "", description: "", active: true };

// A host's ticket desk for one meet (145): payouts, what's on sale, sales,
// refunds, and the gate.
export default function HostTickets({ event, onClose, onToast }) {
  const [tickets, setTickets] = useState(null);
  const [sales, setSales] = useState(null);
  const [payout, setPayout] = useState(null);
  const [error, setError] = useState("");
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState("");
  const [gate, setGate] = useState(false);

  function load() {
    setError("");
    return Promise.all([loadEventTickets(event.id), loadHostSales(event.id), loadPayoutAccount()])
      .then(([t, s, p]) => (setTickets(t), setSales(s), setPayout(p)))
      .catch((e) => setError(e.message));
  }
  useEffect(() => {
    load();
  }, [event.id]);

  async function act(key, fn, done) {
    setBusy(key);
    try {
      await fn();
      if (done) onToast(done);
      await load();
    } catch (e) {
      onToast(e.message);
    } finally {
      setBusy("");
    }
  }
  const save = () =>
    act(
      "save",
      async () => {
        if (edit.price !== "" && !(Number(edit.price) >= 0)) throw new Error(ticketError("bad_price"));
        await saveTicketType(event.id, edit);
        setEdit(null);
      },
      "Ticket saved"
    );
  const refund = (o) => {
    const what = o.ticket_cents > 0 ? `Refund ${exactMoney(o.ticket_cents)} to @${o.buyer || "the buyer"}? It comes out of your Stripe balance; TUNR's fee isn't refunded.` : `Cancel @${o.buyer || "the buyer"}'s free ticket${o.qty > 1 ? "s" : ""}?`;
    if (window.confirm(what)) act(o.id, () => refundOrder(o.id), "Refunded. They've been told.");
  };

  const types = tickets?.types || [];
  const statsFor = (id) => (sales?.types || []).find((x) => x.id === id) || {};
  return (
    <Sheet onClose={onClose} label="Tickets" zIndex={320}>
      <div style={sheetTitle}>🎟️ TICKETS</div>
      <div style={{ ...muted, marginTop: -6, marginBottom: 10 }}>{event.title}</div>
      <LoadError message={error} onRetry={load} />
      {!tickets && !error && <div style={muted}>Loading…</div>}
      {tickets && (
        <>
          <div style={box}>
            <div style={{ ...muted, color: "var(--n-cccccc)" }}>{payoutLine(payout)}</div>
            {!payout?.charges_enabled ? (
              <button disabled={busy === "payouts"} onClick={() => act("payouts", setUpPayouts)} style={{ ...bigButton, marginTop: 8 }}>
                {busy === "payouts" ? "OPENING STRIPE…" : payout?.linked ? "FINISH PAYOUT SETUP" : "SET UP PAYOUTS"}
              </button>
            ) : (
              <button disabled={busy === "dash"} onClick={() => act("dash", openPayoutDashboard)} style={{ ...quietButton, marginTop: 8 }}>
                MY STRIPE PAYOUTS
              </button>
            )}
            <div style={{ ...muted, fontSize: 11.5, marginTop: 6 }}>Free tickets don't need payouts. Buyers pay TUNR's fee on top of your price, so you get your full ticket price.</div>
          </div>

          {sales && (
            <div style={{ ...box, display: "flex", justifyContent: "space-around", textAlign: "center" }}>
              <div>
                <div style={big}>{(sales.types || []).reduce((n, t) => n + Number(t.sold || 0), 0).toLocaleString("en-US")}</div>
                <div style={muted}>sold</div>
              </div>
              <div>
                <div style={big}>{(sales.types || []).reduce((n, t) => n + Number(t.checked_in || 0), 0).toLocaleString("en-US")}</div>
                <div style={muted}>in</div>
              </div>
              <div>
                <div style={big}>{exactMoney(sales.gross_cents)}</div>
                <div style={muted}>yours</div>
              </div>
            </div>
          )}
          <button onClick={() => setGate(true)} style={{ ...bigButton, marginTop: 0, background: "#16A34A", border: "none" }}>
            📷 OPEN THE GATE (SCAN TICKETS)
          </button>

          <div style={{ ...label, marginTop: 16 }}>WHAT YOU'RE SELLING</div>
          {types.map((t) => {
            const st = statsFor(t.id);
            return (
              <div key={t.id} style={{ ...box, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 900, fontSize: 15 }}>
                    {t.name} · {money(t.price_cents)} {!t.active && <span style={{ ...muted, fontSize: 12 }}>(hidden)</span>}
                  </div>
                  <div style={{ ...muted, fontSize: 12 }}>
                    {st.sold || 0} sold{t.capacity ? ` of ${t.capacity}` : ""} · {st.checked_in || 0} in
                  </div>
                </div>
                <button onClick={() => setEdit({ id: t.id, name: t.name, price: String(t.price_cents / 100), capacity: t.capacity ?? "", description: t.description || "", active: t.active, sales_end: t.sales_end, sold: Number(st.sold || 0) })} style={small}>
                  EDIT
                </button>
              </div>
            );
          })}
          {!edit && types.length < 8 && (
            <button onClick={() => setEdit({ ...NEW })} style={{ ...quietButton, marginTop: 6 }}>
              + ADD A TICKET
            </button>
          )}
          {edit && (
            <div style={box}>
              <div style={label}>NAME</div>
              <input style={field} maxLength={40} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="Show car, Spectator, VIP…" />
              <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                <div style={{ flex: 1 }}>
                  <div style={label}>PRICE ($, 0 = FREE)</div>
                  <input style={field} inputMode="decimal" disabled={edit.sold > 0} value={edit.price} onChange={(e) => setEdit({ ...edit, price: e.target.value.replace(/[^0-9.]/g, "") })} placeholder="25" />
                  {edit.sold > 0 && <div style={{ ...muted, fontSize: 11.5 }}>Locked: people have bought it.</div>}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={label}>HOW MANY (BLANK = NO LIMIT)</div>
                  <input style={field} inputMode="numeric" value={edit.capacity} onChange={(e) => setEdit({ ...edit, capacity: e.target.value.replace(/\D/g, "") })} placeholder="60" />
                </div>
              </div>
              <div style={{ ...label, marginTop: 8 }}>DESCRIPTION (OPTIONAL)</div>
              <input style={field} maxLength={140} value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} placeholder="Includes a spot in the show lot and a dash plaque" />
              {Number(edit.price) > 0 && <div style={{ ...muted, fontSize: 12 }}>Buyers pay ${Number(edit.price).toFixed(2)} + TUNR's fee. You get ${Number(edit.price).toFixed(2)} a ticket (Stripe pays it out to your bank).</div>}
              <label style={{ ...muted, display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
                <input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> On sale (untick to hide it)
              </label>
              <div style={{ display: "flex", gap: 8 }}>
                <button disabled={busy === "save"} onClick={save} style={bigButton}>
                  {busy === "save" ? "SAVING…" : "SAVE"}
                </button>
                <button onClick={() => setEdit(null)} style={quietButton}>
                  CANCEL
                </button>
              </div>
            </div>
          )}

          {sales?.orders?.length > 0 && (
            <>
              <div style={{ ...label, marginTop: 16 }}>ORDERS</div>
              {sales.orders.map((o) => (
                <div key={o.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "8px 0", borderBottom: "1px solid var(--n-222222)" }}>
                  <div style={{ ...muted, color: "var(--n-cccccc)" }}>
                    @{o.buyer || "deleted account"} · {o.qty}× {o.type} · {money(o.ticket_cents)}
                    {o.status === "refunded" && <span style={{ color: "var(--a-f87171)" }}> · refunded</span>}
                  </div>
                  {o.status === "paid" && (
                    <button disabled={busy === o.id} onClick={() => refund(o)} style={small}>
                      {o.ticket_cents > 0 ? "REFUND" : "CANCEL"}
                    </button>
                  )}
                </div>
              ))}
            </>
          )}
          <div style={{ ...muted, fontSize: 11.5, marginTop: 12 }}>
            Cancelling the meet refunds every buyer in full within a day, automatically. You're responsible for the event, honoring tickets, and any taxes on ticket sales (Terms of Service).
          </div>
        </>
      )}
      {gate && <TicketGate eventId={event.id} eventTitle={event.title} onClose={() => (setGate(false), load())} />}
    </Sheet>
  );
}

const box = { background: "var(--n-141414)", border: "1px solid var(--n-222222)", borderRadius: 12, padding: "12px 14px", marginBottom: 10 };
const big = { fontSize: 22, fontWeight: 900 };
const small = { ...quietButton, width: "auto", marginTop: 0, padding: "6px 10px", fontSize: 12 };
