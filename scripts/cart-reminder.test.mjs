// Abandoned-checkout reminder rules, with fake database and fake Brevo. Nothing is sent.
import assert from "node:assert/strict";
import { runReminders, renderReminder, BANNED, DAY_MS } from "../supabase/functions/cart-reminder/logic.mjs";

const NOW = Date.parse("2026-12-28T12:00:00Z");
const ago = (h) => new Date(NOW - h * 3600000).toISOString();
const order = (o = {}) => ({ id: "o" + Math.random(), event_id: "e1", status: "expired", email: "Fan@Mail.com", name: "Sam Fan", items: [{ type_id: "t1", qty: 2 }], total_cents: 5600, comp_list: null, hold_until: ago(30), created_at: ago(31), ...o });

function world({ orders = [order()], bought = false, sub = null, upcoming = true, sendResult = { ok: true } } = {}) {
  const sent = [], claims = new Map(), finished = [];
  const deps = {
    listOrders: async () => orders, typeNames: async () => ({ t1: "Friday ticket", t2: "Test ticket", t3: "Guest list" }),
    event: async () => ({ name: "T.O.F.T.U.", slug: "underground", upcoming }),
    alreadyBought: async () => bought, subscriber: async () => sub,
    claim: async (e, m) => { const k = e + m; if (claims.has(k)) return false; claims.set(k, 1); return true; },
    finish: async (e, m, ok, err) => finished.push({ ok, err }),
    send: async (m) => { sent.push(m); return typeof sendResult === "function" ? sendResult(m) : sendResult; },
  };
  return { deps, sent, finished };
}
const run = (w, o = {}) => runReminders(w.deps, { now: NOW, ...o });

{ // 24 hour delay
  let w = world({ orders: [order({ hold_until: ago(23), created_at: ago(24.5) })] });
  assert.equal((await run(w)).sent, 0);
  w = world({ orders: [order({ hold_until: ago(25), created_at: ago(26) })] });
  assert.equal((await run(w)).sent, 1);
  assert.equal(w.sent[0].to.email, "fan@mail.com");
}
{ // lookback and min-created cutoff
  assert.equal((await run(world({ orders: [order({ hold_until: null, created_at: ago(15 * 24) })] }))).sent, 0);
  assert.equal((await run(world({ orders: [order()] }), { minCreatedAt: ago(1) })).sent, 0);
  assert.equal((await run(world({ orders: [order({ hold_until: null, created_at: ago(20 * 24) })] }), { lookbackDays: 30 })).sent, 1);
}
{ // paid, comp, valid ticket
  const w = world({ bought: true }); assert.equal((await run(w)).sent, 0); assert.equal(w.sent.length, 0);
}
{ // test, internal, null, small, wrong status
  for (const o of [order({ email: "dylan.sebastiani@gmail.com" }), order({ email: "setup-check@example.com" }), order({ email: "dylansebastiani12@gmail.com" }),
    order({ items: [{ type_id: "t2", qty: 1 }] }), order({ items: [{ type_id: "t3", qty: 1 }] }), order({ total_cents: 200 }), order({ email: null }), order({ status: "paid" }), order({ comp_list: "Artist" })]) {
    const w = world({ orders: [o] }); await run(w); assert.equal(w.sent.length, 0);
  }
}
{ const w = world({ upcoming: false }); await run(w); assert.equal(w.sent.length, 0); } // past show
{ const w = world({ sub: { unsubscribed: true } }); await run(w); assert.equal(w.sent.length, 0); } // unsubscribed
{ // dedupe: same person twice in one run, and again on a second run
  const w = world({ orders: [order(), order({ email: "fan@mail.com" })] });
  assert.equal((await run(w)).sent, 1); assert.equal((await run(w)).sent, 0); assert.equal(w.sent.length, 1);
}
{ // Brevo error: recorded as failed, batch continues, never marked sent
  const w = world({ orders: [order({ email: "a@x.com" }), order({ email: "b@x.com" })], sendResult: (m) => m.to.email === "a@x.com" ? { ok: false, error: "boom" } : { ok: true } });
  const r = await run(w); assert.deepEqual([r.sent, r.failed], [1, 1]);
  assert.equal(w.finished[0].ok, false); assert.equal(w.finished[0].err, "boom");
  const t = world({ sendResult: () => { throw new Error("network"); } }); assert.equal((await run(t)).failed, 1);
  const rl = world({ orders: [order({ email: "a@x.com" }), order({ email: "b@x.com" })], sendResult: { ok: false, error: "limit", rateLimited: true } });
  const rr = await run(rl); assert.equal(rr.stopped, true); assert.equal(rl.sent.length, 1);
}
{ // copy rules
  for (const name of ["Sam Fan", null]) {
    const m = renderReminder({ name, eventName: "T.O.F.T.U.", ticket: "2 x Friday ticket", eventUrl: "https://subduction.art/underground", unsubscribeUrl: null, unsubscribeText: "To stop emails like this, reply with the word stop." });
    for (const re of BANNED) { assert.ok(!re.test(m.text), "text " + re); assert.ok(!re.test(m.subject), "subject " + re); }
    assert.ok(m.html.includes("https://subduction.art/underground") && m.text.includes("2 x Friday ticket") && /reply/i.test(m.text) && m.text.includes("Bloomington"));
    if (name) assert.ok(m.text.startsWith("Hi Sam,"));
  }
}
assert.equal(DAY_MS, 86400000);
console.log("cart-reminder tests passed");
