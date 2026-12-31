// What happens to an order's tickets when money goes back. Plain rules, no database or network, so
// scripts/refunds.test.mjs can check every case. Used by stripe-webhook (live) and refund-check (safety net).

// The ticket price without the card fee. A refund that keeps only the fee still counts as a full refund.
export const faceCents = (o) => Math.max(0, (o.subtotal_cents || 0) - (o.discount_cents || 0));

// "cancel" = every ticket on the order stops working. "alert" = tickets stay, staff are told. "none" = nothing to do.
export function refundAction(charge, order) {
  const back = charge.amount_refunded || 0;
  if (charge.refunded) return "cancel";
  if (back <= 0) return "none";
  const face = faceCents(order);
  return face > 0 && back >= face ? "cancel" : "alert";
}

// A real chargeback cancels the tickets. A bank's question (warning_*), or a dispute that is already over, only
// tells staff. A won dispute never turns tickets back on by itself, since those spots may have been sold again.
export function disputeAction(d) {
  const s = String(d.status || "");
  if (s === "lost" || s === "needs_response" || s === "under_review") return "cancel";
  return "alert";
}

const idOf = (x) => (x && typeof x === "object" ? x.id : x) || null;

// deps: byPayment(pi), byId(id), voidTickets(orderId), markRefunded(orderId), seen(key), remember(row), alert(info)
// Any database problem throws, so Stripe is told to try again instead of the refund being lost.
async function findOrder(pi, metaOrderId, deps) {
  if (pi) { const o = await deps.byPayment(pi); if (o) return o; }
  if (!metaOrderId) return null;
  // Only when the order has no payment saved yet. If it was paid by a different charge, the refund is for a
  // double payment and the tickets are still paid for.
  const o = await deps.byId(metaOrderId);
  return o && !o.stripe_payment_intent ? o : null;
}

async function apply({ key, kind, action, order, amount, dryRun, deps }) {
  const info = { key, kind, action, amount, order, already: order.status === "refunded" };
  if (dryRun || action === "none") return info;
  if (action === "cancel") {
    // Tickets first: if the second write fails, the door is already safe and Stripe's retry finishes the job.
    info.tickets = await deps.voidTickets(order.id);
    if (info.already) return info;
    await deps.markRefunded(order.id);
  } else if ((info.already && kind === "refund") || await deps.seen(key)) return info;
  // The tickets are settled by now. A mail problem is logged, never sent back to Stripe as a failure.
  try { info.alerted = await deps.alert(info); } catch (e) { console.error("refund alert failed", key, e?.message); }
  if (action === "cancel" || info.alerted) { try { await deps.remember(info); } catch (e) { console.error("refund log failed", key, e?.message); } }
  return info;
}

export async function handleRefund(charge, deps, dryRun = false) {
  const order = await findOrder(idOf(charge.payment_intent), charge.metadata?.order_id, deps);
  if (!order) return null;
  const amount = charge.amount_refunded || 0;
  return await apply({ key: `refund:${charge.id}:${amount}`, kind: "refund", action: refundAction(charge, order), order, amount, dryRun, deps });
}

export async function handleDispute(d, deps, dryRun = false) {
  const order = await findOrder(idOf(d.payment_intent), null, deps);
  if (!order) return null;
  return await apply({ key: `dispute:${d.id}:${d.status}`, kind: "dispute", status: d.status, action: disputeAction(d), order, amount: d.amount || 0, dryRun, deps });
}

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const usd = (c) => "$" + ((c || 0) / 100).toFixed(2);

// The staff email: who, how much, and what the site did about it.
export function refundAlert(i, eventName, codes, siteUrl) {
  const who = i.order.name || i.order.email || "A buyer", cancel = i.action === "cancel", refund = i.kind === "refund";
  const n = codes.length, list = codes.join(", ");
  const head = cancel ? "Tickets cancelled" : refund ? "Part of an order was refunded" : "A payment dispute needs a look";
  const did = cancel
    ? `${who} ${refund ? "was refunded" : "disputed the payment with their bank"}. ${n === 1 ? "Their ticket no longer works" : "Their tickets no longer work"} at the door and the ${n === 1 ? "spot is" : "spots are"} back on sale.`
    : refund ? `${who} got part of their money back. ${n === 1 ? "Their ticket still works" : "Their tickets still work"}, because the refund doesn't cover the whole order.`
      : `${who}'s bank has a dispute update on this payment. The site changed nothing. Check it in Stripe.`;
  const rows = [["Name", i.order.name || "None"], ["Email", i.order.email || "None"], ["Show", eventName], [refund ? "Refunded" : "Disputed", usd(i.amount)], ["Paid", usd(i.order.total_cents)], [n === 1 ? "Ticket" : "Tickets", list || "None"]];
  const F = "font-family:Arial,Helvetica,sans-serif";
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>${esc(head)}</title></head>
<body style="margin:0;background:#000000"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#000000"><tr><td align="center" style="padding:26px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
<tr><td colspan="2" style="${F};font-size:14px;font-weight:bold;letter-spacing:.08em;color:#F4F1EE;padding-bottom:18px">SUBDUCTION<span style="color:#B6FF00">/</span></td></tr>
<tr><td colspan="2" style="${F};font-size:30px;line-height:1.1;font-weight:bold;color:#F4F1EE">${esc(head)}</td></tr>
<tr><td colspan="2" style="${F};font-size:15px;line-height:1.5;color:#CFC9C5;padding:10px 0 18px">${esc(did)}</td></tr>
${rows.map(([a, b]) => `<tr><td style="${F};font-size:15px;color:#9A9490;padding:9px 12px 9px 0;border-bottom:1px solid #2A2627">${esc(a)}</td><td align="right" style="${F};font-size:15px;color:#F4F1EE;padding:9px 0;border-bottom:1px solid #2A2627">${esc(b)}</td></tr>`).join("\n")}
<tr><td colspan="2" style="padding:24px 0"><a href="${esc(siteUrl)}/admin.html" style="display:inline-block;background:#B6FF00;color:#000000;${F};font-size:15px;font-weight:bold;text-decoration:none;padding:13px 22px">Open staff</a></td></tr>
</table></td></tr></table></body></html>`;
  return { subject: `${head}: ${who}`, html, text: [head, "", did, "", ...rows.map(([a, b]) => `${a}: ${b}`), "", `Open staff: ${siteUrl}/admin.html`].join("\n") };
}
