// Abandoned-checkout reminder rules, with a fake database and a fake Brevo.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { BANNED, BOTH_NIGHTS_ART, brevoBody, calmName, isTestEmail, pickArt, renderReminder, runReminders, ticketWords } from "../supabase/functions/cart-reminder/logic.mjs";

const NOW = Date.parse("2026-12-28T18:00:00Z"), ago = (h) => new Date(NOW - h * 3600_000).toISOString();
const TYPES = { t1: { name: "Sat Jan 9" }, t2: { name: "Test ticket" }, t3: { name: "Guest list" }, t4: { name: "2-Day Pass" } };
let n = 0;
const order = (o = {}) => ({ id: "o" + ++n, event_id: "e1", status: "expired", email: "Fan@Mail.com", name: "Sam Fan", items: [{ type_id: "t1", qty: 1 }], total_cents: 2915, comp_list: null, created_at: ago(30), ...o });

function world(orders, o = {}) {
  const w = { sent: [], rows: new Map(), orders };
  const k = (e, m) => e + "|" + m;
  w.deps = {
    listOrders: async () => w.orders, types: async () => TYPES,
    event: async () => ({ name: "Show", slug: "show", open: true, upcoming: true, ...o.event }),
    available: async () => o.available ?? true, alreadyBought: async () => o.bought ?? false,
    blocked: async () => { if (o.blocked === "error") throw new Error("db down"); return o.blocked ?? false; },
    reminded: async (e, m) => ["sent", "unknown", "sending"].includes(w.rows.get(k(e, m))),
    claim: async (e, m) => { if (["sent", "unknown", "sending"].includes(w.rows.get(k(e, m)))) return null; w.rows.set(k(e, m), "sending"); return "tok"; },
    finish: async (e, m, s) => { if (o.finishThrows) throw new Error("db down"); w.rows.set(k(e, m), s); },
    release: async (e, m) => { w.rows.delete(k(e, m)); },
    send: async (x) => { w.sent.push(x.email.toLowerCase()); return o.send ? o.send(x) : { ok: true }; },
  };
  return w;
}
const run = (w, o = {}) => runReminders(w.deps, { now: NOW, ...o });
const sends = async (orders, o, r) => { const w = world(orders, o); await run(w, r); return w.sent.length; };

// 24 hour wait, 14 day window, start date
assert.equal(await sends([order({ created_at: ago(23.9) })]), 0);
assert.equal(await sends([order({ created_at: ago(24.1) })]), 1);
assert.equal(await sends([order({ created_at: ago(15 * 24) })]), 0);
assert.equal(await sends([order({ created_at: ago(15 * 24) })], {}, { lookbackDays: 30 }), 1);
assert.equal(await sends([order()], {}, { minCreatedAt: ago(1) }), 0);
// The newest try is what counts
assert.equal(await sends([order(), order({ created_at: ago(2) })]), 0, "came back 2 hours ago: wait");
assert.equal(await sends([order(), order({ status: "pending", created_at: ago(0.1) })]), 0, "checking out right now");
assert.equal(await sends([order({ created_at: ago(20 * 24) }), order({ email: "fan@mail.com" })]), 1, "an old try doesn't hide a newer one");
// Tests and guest list
for (const o of [{ email: "dylan.sebastiani+x@gmail.com" }, { email: "dylansebastiani12@gmail.com" }, { email: "setup-check@example.com" }, { email: null },
  { items: [{ type_id: "t2", qty: 1 }] }, { items: [{ type_id: "t3", qty: 1 }] }, { total_cents: 200 }, { comp_list: "Artist" }]) assert.equal(await sends([order(o)]), 0, JSON.stringify(o));
assert.equal(isTestEmail("sam@gmail.com"), false);
// Bought, stopped, past, closed, sold out
for (const o of [{ bought: true }, { blocked: true }, { blocked: "error" }, { event: { upcoming: false } }, { event: { open: false } }, { available: false }]) assert.equal(await sends([order()], o), 0, JSON.stringify(o));
{ // one email per person per show, also across runs and overlapping runs
  const w = world([order(), order({ email: "fan@mail.com", created_at: ago(40) }), order({ event_id: "e2" })]);
  await Promise.all([run(w), run(w)]); await run(w);
  assert.equal(w.sent.length, 2);
}
{ // preview lists and touches nothing
  const w = world([order()]), r = await run(w, { dryRun: true });
  assert.deepEqual([r.due, w.sent.length, w.rows.size], [[w.orders[0].id], 0, 0]);
}
{ // a refused send is recorded and the rest still go
  const w = world([order({ email: "a@x.com" }), order({ email: "b@x.com" })], { send: (x) => x.email === "a@x.com" ? { ok: false, error: "boom" } : { ok: true } });
  const r = await run(w);
  assert.deepEqual([r.sent, r.failed, w.rows.get("e1|a@x.com"), w.rows.get("e1|b@x.com")], [1, 1, "failed", "sent"]);
}
{ // no answer from Brevo: it may have gone out, so never again
  const w = world([order()], { send: () => { throw new Error("timeout"); } });
  await run(w); await run(w); assert.equal(w.sent.length, 1);
}
{ // sent, but saving that failed: still never again
  const w = world([order()], { finishThrows: true });
  await run(w); await run(w); assert.equal(w.sent.length, 1);
}
{ // out of sends for today: stop, give the claim back, go out later
  let full = true;
  const w = world([order({ email: "a@x.com" }), order({ email: "b@x.com" })], { send: () => full ? { ok: false, rateLimited: true } : { ok: true } });
  assert.equal((await run(w)).stopped, true); assert.deepEqual([w.sent.length, w.rows.size], [1, 0]);
  full = false; assert.equal((await run(w)).sent, 2);
}
{ // one night gets its flyer, a pass or two single nights get the whole show's art
  const T = { f: { night_ids: ["n1"] }, s: { night_ids: ["n2"] }, p: { night_ids: ["n1", "n2"] } }, N = [{ id: "n1", flyer_url: "fri" }, { id: "n2", flyer_url: "sat" }];
  const art = (...t) => pickArt(t.map((type_id) => ({ type_id, qty: 1 })), T, N, "both");
  assert.deepEqual([art("f"), art("s"), art("p"), art("f", "s"), pickArt([{ type_id: "p" }], T, N, null)], ["fri", "sat", "both", "both", null]);
  for (const u of Object.values(BOTH_NIGHTS_ART)) assert.ok(existsSync(new URL("../site" + new URL(u).pathname, import.meta.url)), u);
}
// Wording
assert.equal(ticketWords([{ type_id: "t1", qty: 1 }], TYPES).list, "a Sat Jan 9 ticket");
assert.equal(ticketWords([{ type_id: "t4", qty: 2 }, { type_id: "t1", qty: 1 }], TYPES).list, "2 2-Day Passes and a Sat Jan 9 ticket");
assert.equal(ticketWords([{ name: "GA", qty: 3 }]).list, "3 GA tickets");
assert.equal(calmName("THIS ONE IS FOR THE UNDERGROUND"), "This One Is For The Underground");
assert.equal(calmName("T.O.F.T.U."), "T.O.F.T.U.");
for (const name of ["Sam Fan", null]) for (const qty of [1, 2]) {
  const stopUrl = "https://x.co/f?a=stop&t=1", m = renderReminder({ name, eventName: "Bass <Night>", items: [{ type_id: "t1", qty }], types: TYPES, eventUrl: "https://subduction.art/show", stopUrl, address: "1 Main St" });
  const seen = m.html.replace(/<head>[\s\S]*<\/head>/, "").replace(/<[^>]*>/g, " ").replace(/&(lt|gt|amp|quot|nbsp|#39);/g, "");
  for (const re of BANNED) for (const s of [m.subject, m.text.replaceAll(stopUrl, ""), seen]) assert.ok(!re.test(s), `${re} in: ${s}`);
  for (const s of [m.html, m.text]) assert.ok(s.includes("https://subduction.art/show") && s.includes("1 Main St") && s.includes("Stop these reminders"));
  assert.ok(m.html.includes("Bass &lt;Night&gt;") && !m.html.includes("<Night>") && m.text.startsWith(name ? "Hey Sam," : "Hey,"));
  const b = brevoBody(m, { from: "a@b.c", to: "f@x.co", name: "", stopUrl });
  assert.ok(!/dylan/i.test(JSON.stringify(b)), "no personal name anywhere in the email");
  assert.ok(b.headers["List-Unsubscribe"].startsWith(`<${stopUrl}>`) && b.headers["List-Unsubscribe-Post"]);
}
console.log("cart-reminder tests passed");
