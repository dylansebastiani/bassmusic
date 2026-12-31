// Refunds and disputes: whose tickets stop working, who only triggers an alert, and the "all sales are final" box.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { disputeAction, handleDispute, handleRefund, refundAction, refundAlert } from "../supabase/functions/_shared/refund_rules.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const order = { subtotal_cents: 5000, discount_cents: 1000, total_cents: 4150 };
assert.equal(refundAction({ refunded: true, amount_refunded: 4150 }, order), "cancel");
assert.equal(refundAction({ refunded: false, amount_refunded: 4000 }, order), "cancel", "only the card fee was kept");
assert.equal(refundAction({ refunded: false, amount_refunded: 3999 }, order), "alert");
assert.equal(refundAction({ refunded: false, amount_refunded: 0 }, order), "none");
assert.equal(refundAction({ refunded: false, amount_refunded: 1 }, { subtotal_cents: 0, discount_cents: 0 }), "alert");
for (const s of ["needs_response", "under_review", "lost"]) assert.equal(disputeAction({ status: s }), "cancel");
for (const s of ["warning_needs_response", "warning_under_review", "warning_closed", "won"]) assert.equal(disputeAction({ status: s }), "alert");

function world(o = {}) {
  const w = { order: { id: "o1", status: "paid", stripe_payment_intent: "pi_1", name: "Pat Buyer", email: "pat@example.com", ...order, ...o }, valid: 2, alerts: [], log: new Set(), calls: [] };
  w.deps = {
    byPayment: async (pi) => (w.order.stripe_payment_intent === pi ? { ...w.order } : null),
    byId: async (id) => (id === w.order.id ? { ...w.order } : null),
    voidTickets: async () => { w.calls.push("void"); const n = w.valid; w.valid = 0; return n; },
    markRefunded: async () => { w.calls.push("order"); if (w.breakOrder) { w.breakOrder = false; throw new Error("db down"); } w.order.status = "refunded"; },
    seen: async (k) => w.log.has(k), remember: async (i) => { w.log.add(i.key); },
    alert: async (i) => { if (w.breakMail) throw new Error("mail down"); w.alerts.push(i.action); return true; },
  };
  return w;
}
const charge = (o = {}) => ({ id: "ch_1", payment_intent: "pi_1", metadata: { order_id: "o1" }, refunded: true, amount_refunded: 4150, ...o });
const quiet = async (fn) => { const e = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = e; } };

{ // Full refund: tickets off first, then the order, one alert. The same message again changes and sends nothing.
  const w = world();
  await handleRefund(charge(), w.deps);
  assert.deepEqual([w.calls, w.valid, w.order.status, w.alerts], [["void", "order"], 0, "refunded", ["cancel"]]);
  await handleRefund(charge(), w.deps);
  assert.deepEqual(w.alerts, ["cancel"]);
}
{ // Partial refund: tickets keep working, one alert however often it is seen. A second, bigger refund cancels.
  const w = world();
  await handleRefund(charge({ refunded: false, amount_refunded: 2000 }), w.deps);
  await handleRefund(charge({ refunded: false, amount_refunded: 2000 }), w.deps);
  assert.deepEqual([w.valid, w.order.status, w.alerts], [2, "paid", ["alert"]]);
  await handleRefund(charge({ refunded: false, amount_refunded: 4000 }), w.deps);
  assert.deepEqual([w.valid, w.order.status, w.alerts], [0, "refunded", ["alert", "cancel"]]);
}
{ // The database fails halfway: Stripe hears about it, and its retry finishes the job.
  const w = world(); w.breakOrder = true;
  await assert.rejects(() => handleRefund(charge(), w.deps), /db down/);
  assert.equal(w.valid, 0);
  await handleRefund(charge(), w.deps);
  assert.deepEqual([w.order.status, w.alerts], ["refunded", ["cancel"]]);
}
{ // A broken mail server never stops a cancel.
  const w = world(); w.breakMail = true;
  await quiet(() => handleRefund(charge(), w.deps));
  assert.deepEqual([w.valid, w.order.status], [0, "refunded"]);
}
{ // Preview touches nothing.
  const w = world();
  assert.equal((await handleRefund(charge(), w.deps, true)).action, "cancel");
  assert.deepEqual([w.valid, w.order.status, w.alerts, w.calls], [2, "paid", [], []]);
}
{ // Paid twice, one payment refunded: the order's own payment still stands, so the tickets do too.
  const w = world();
  assert.equal(await handleRefund(charge({ payment_intent: "pi_other" }), w.deps), null);
  assert.equal(w.valid, 2);
  const missing = world({ stripe_payment_intent: null });   // payment id never saved: the order id on the charge finds it
  assert.equal((await handleRefund(charge(), missing.deps)).action, "cancel");
}
{ // Chargeback cancels. A bank's question doesn't. Winning tells staff and doesn't turn tickets back on.
  const w = world(), d = (status) => ({ id: "dp_1", payment_intent: "pi_1", amount: 4150, status });
  await handleDispute(d("warning_needs_response"), w.deps);
  assert.deepEqual([w.valid, w.alerts], [2, ["alert"]]);
  await handleDispute(d("needs_response"), w.deps);
  assert.deepEqual([w.valid, w.order.status, w.alerts], [0, "refunded", ["alert", "cancel"]]);
  await handleDispute(d("won"), w.deps);
  assert.deepEqual([w.valid, w.alerts], [0, ["alert", "cancel", "alert"]]);
}
{ // The staff email names the buyer and escapes what they typed.
  const m = refundAlert({ kind: "refund", action: "cancel", amount: 4150, order: { ...order, name: "<b>Pat</b>", email: "pat@example.com" } }, "Show", ["ABCD1234"], "https://subduction.art");
  assert.match(m.text, /Their ticket no longer works at the door/);
  assert.match(m.text, /ABCD1234/);
  assert.equal(m.html.includes("<b>Pat</b>"), false);
  assert.equal(/[—;]/.test(m.text), false);
}

// Wiring
const hook = read("supabase/functions/stripe-webhook/index.ts"), tickets = read("supabase/functions/tickets/index.ts");
assert.match(hook, /handleRefund\(obj, refundDeps\)/);
assert.match(hook, /new Response\("retry", \{ status: 500 \}\)/);
assert.match(tickets, /b\.final === true/);
assert.equal(tickets.match(/\.\.\.finalSale/g).length, 2);
assert.match(read("supabase/functions/refund-check/index.ts"), /refund_check_on"\)\) !== "true"/);
const sql = read("supabase/migrations/0067_refund_check.sql");
assert.match(sql, /refund_log enable row level security/);
assert.equal(/create policy/i.test(sql), false);
assert.match(read("site/tickets.html"), /<input type="checkbox" id="bfinal" required>/);   // never checked by default
const js = read("site/assets/tickets.js");
assert.match(js, /\$\("bfinal"\) && !\$\("bfinal"\)\.checked/);
assert.match(js, /final: !!/);
assert.equal(/finalSale: ev\.slug === "underground"/.test(read("supabase/functions/_shared/send.ts")), true);
console.log("refunds ok");
