// Abandoned-checkout reminder rules, with a fake database and a fake Brevo.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { BANNED, BOTH_NIGHTS_ART, brevoBody, calmName, dueStage, firstStart, tooEarly, isTestEmail, pickArt, renderReminder, runReminders, ticketWords } from "../supabase/functions/cart-reminder/logic.mjs";

const NOW = Date.parse("2026-12-28T18:00:00Z"), ago = (h) => new Date(NOW - h * 3600_000).toISOString();
const TYPES = { t1: { name: "Sat Jan 9" }, t2: { name: "Test ticket" }, t3: { name: "Guest list" }, t4: { name: "2-Day Pass" } };
let n = 0;
const order = (o = {}) => ({ id: "o" + ++n, event_id: "e1", status: "expired", email: "Fan@Mail.com", name: "Sam Fan", items: [{ type_id: "t1", qty: 1 }], total_cents: 2915, comp_list: null, created_at: ago(30), ...o });

const NIGHTS = [{ id: "n1", starts_at: ago(-240) }, { id: "n2", starts_at: ago(-264) }];
function world(orders, o = {}) {
  const w = { sent: [], rows: [], orders, now: NOW };
  const find = (e, m, s) => w.rows.find((r) => r.e === e && r.m === m && r.stage === s), at = () => new Date(w.now).toISOString();
  w.deps = {
    listOrders: async () => w.orders, types: async () => TYPES,
    event: async () => ({ name: "Show", slug: "show", open: true, nights: NIGHTS, ...o.event }),
    available: async () => !w.soldOut, alreadyBought: async () => w.bought ?? o.bought ?? false,
    blocked: async () => { if (o.blocked === "error") throw new Error("db down"); return o.blocked ?? false; },
    history: async (e, m) => w.rows.filter((r) => r.e === e && r.m === m),
    claim: async (e, m, stage) => {
      const r = find(e, m, stage);
      if (r && r.status !== "failed") return null;
      if (r) Object.assign(r, { status: "sending", attempts: r.attempts + 1, updated_at: at() }); else w.rows.push({ e, m, stage, status: "sending", attempts: 1, updated_at: at() });
      return "tok";
    },
    finish: async (e, m, stage, s) => { if (o.finishThrows) throw new Error("db down"); Object.assign(find(e, m, stage), { status: s === "unknown" ? "sending" : s, updated_at: at() }); },
    release: async (e, m, stage) => { w.rows = w.rows.filter((r) => r !== find(e, m, stage)); },
    send: async (x, _e, _t, _k, stage) => { w.sent.push(x.email.toLowerCase()); (w.log ||= []).push([stage, (w.now - NOW) / 3600_000]); return o.send ? o.send(x) : { ok: true }; },
  };
  w.soldOut = o.available === false;
  return w;
}
const run = (w, o = {}) => runReminders(w.deps, { now: w.now, ...o });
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
for (const o of [{ bought: true }, { blocked: true }, { blocked: "error" }, { event: { nights: [{ id: "n1", starts_at: ago(1) }] } }, { event: { nights: [] } }, { event: { open: false } }, { available: false }]) assert.equal(await sends([order()], o), 0, JSON.stringify(o));
{ // each reminder once, also across runs and overlapping runs
  const w = world([order(), order({ email: "fan@mail.com", created_at: ago(40) }), order({ event_id: "e2" })]);
  await Promise.all([run(w), run(w)]); await run(w);
  assert.equal(w.sent.length, 2);
}
{ // preview lists and touches nothing
  const w = world([order()]), r = await run(w, { dryRun: true });
  assert.deepEqual([r.due, w.sent.length, w.rows.length], [[{ order: w.orders[0].id, stage: "day1" }], 0, 0]);
}
{ // a refused send is recorded and the rest still go
  const w = world([order({ email: "a@x.com" }), order({ email: "b@x.com" })], { send: (x) => x.email === "a@x.com" ? { ok: false, error: "boom" } : { ok: true } });
  const r = await run(w);
  assert.deepEqual([r.sent, r.failed, ...w.rows.map((x) => x.status)], [1, 1, "failed", "sent"]);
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
  assert.equal((await run(w)).stopped, true); assert.deepEqual([w.sent.length, w.rows.length], [1, 0]);
  full = false; assert.equal((await run(w)).sent, 2);
}
// The timeline, stepping 10 minutes at a time until the show is over. startsIn and age are in hours.
async function timeline({ age = 0, startsIn, at = () => {}, orders }) {
  const w = world(orders || [order({ created_at: ago(age) })], { event: { nights: [{ id: "n1", starts_at: ago(-startsIn) }] } });
  for (let h = 0; h <= startsIn + 30; h += 1 / 6) { w.now = NOW + h * 3600_000; at(w, h); await run(w); }
  return (w.log || []).map(([s, h]) => [s, Math.round(h)]);
}
assert.deepEqual(await timeline({ startsIn: 300 }), [["day1", 24], ["day3", 72], ["last", 262]], "24h, 72h, 48h before (that one falls at midnight, so it waits for 10 AM)");
assert.deepEqual(await timeline({ startsIn: 300, age: 200 }), [["day1", 0], ["day3", 48], ["last", 262]], "already old when switched on: spaced out, not all at once");
assert.deepEqual(await timeline({ startsIn: 100 }), [["day1", 24], ["last", 52]], "no room for the middle one");
assert.deepEqual(await timeline({ startsIn: 73 }), [["day1", 24], ["last", 48]], "always a day apart");
assert.deepEqual(await timeline({ startsIn: 40 }), [["last", 24]], "a late checkout gets one email");
assert.deepEqual(await timeline({ startsIn: 20 }), [], "too close to the show");
assert.deepEqual(await timeline({ startsIn: 300, at: (w, h) => { w.bought = h > 30; } }), [["day1", 24]], "bought after the first");
assert.deepEqual(await timeline({ startsIn: 300, at: (w, h) => { w.soldOut = h > 80; } }), [["day1", 24], ["day3", 72]], "sold out before the last");
assert.deepEqual(await timeline({ startsIn: 300, at: (w, h) => { w.soldOut = h > 20 && h < 80; } }), [["day1", 80], ["day3", 128], ["last", 262]], "back on sale");
// Nothing between midnight and 10 AM Central, winter or summer. NOW is noon Central.
assert.deepEqual(["2026-12-30T05:59:00Z", "2026-12-30T06:00:00Z", "2026-12-30T15:59:59Z", "2026-12-30T16:00:00Z", "2026-07-01T14:59:00Z", "2026-07-01T15:00:00Z"].map((t) => tooEarly(Date.parse(t))), [false, true, true, false, true, false]);
{ // left at 5:54 AM: due at 5:54 the next morning, sent at 10
  const w = world([order({ created_at: "2026-12-29T11:54:39Z" })]), at = [];
  for (let t = Date.parse("2026-12-30T11:00:00Z"); t < Date.parse("2026-12-30T20:00:00Z"); t += 600_000) { w.now = t; if ((await run(w)).sent) at.push(new Date(t).toISOString()); }
  assert.deepEqual(at, ["2026-12-30T16:00:00.000Z"]);
  w.now = Date.parse("2027-01-01T12:00:00Z"); assert.equal((await run(w, { dryRun: true })).due.length, 0, "the next one is 48 hours after 10 AM");
}
// A checkout too old for the first email still gets the one before the show
assert.equal(dueStage({ createdAt: ago(30 * 24), startsAt: ago(-40), now: NOW }), "last");
assert.equal(dueStage({ createdAt: ago(30 * 24), startsAt: ago(-400), now: NOW }), null);
{ // a failed one is tried 3 times, an hour apart, and never doubles up
  const r = (o) => dueStage({ createdAt: ago(30), startsAt: ago(-400), now: NOW, rows: [{ stage: "day1", status: "failed", attempts: 1, updated_at: ago(0.5), ...o }] });
  assert.deepEqual([r({}), r({ updated_at: ago(1.1) }), r({ updated_at: ago(1.1), attempts: 3 }), r({ status: "sending", updated_at: ago(5) })], [null, "day1", null, null]);
}
{ // each buyer counts down to the night they picked, a pass to its first night
  const T = { f: { night_ids: ["n1"] }, s: { night_ids: ["n2"] }, p: { night_ids: ["n2", "n1"] } }, at = (t) => firstStart([{ type_id: t }], T, NIGHTS);
  assert.deepEqual([at("f"), at("s"), at("p"), firstStart([], T, [])], [NIGHTS[0].starts_at, NIGHTS[1].starts_at, NIGHTS[0].starts_at, null]);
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
for (const stage of ["day1", "day3", "last"]) for (const name of ["Sam Fan", null]) for (const qty of [1, 2]) {
  const stopUrl = "https://x.co/f?a=stop&t=1", m = renderReminder({ name, eventName: "Bass <Night>", items: [{ type_id: "t1", qty }], types: TYPES, eventUrl: "https://subduction.art/show", stopUrl, address: "1 Main St", stage });
  const seen = m.html.replace(/<head>[\s\S]*<\/head>/, "").replace(/<[^>]*>/g, " ").replace(/&(lt|gt|amp|quot|nbsp|#39);/g, "");
  for (const re of BANNED) for (const s of [m.subject, m.text.replaceAll(stopUrl, ""), seen]) assert.ok(!re.test(s), `${re} in: ${s}`);
  for (const s of [m.html, m.text]) assert.ok(s.includes("https://subduction.art/show") && s.includes("1 Main St") && s.includes("Stop these reminders"));
  assert.ok(!/reply/i.test(m.text + seen) && m.text.includes("email hello@subduction.art") && m.html.includes("mailto:hello@subduction.art"), "noreply sender: point to a real address");
  assert.ok(m.html.includes("Bass &lt;Night&gt;") && !m.html.includes("<Night>") && m.text.startsWith(name ? "Hey Sam," : "Hey,"));
  const b = brevoBody(m, { from: "a@b.c", to: "f@x.co", name: "", stopUrl });
  assert.ok(!/dylan/i.test(JSON.stringify(b)), "no personal name anywhere in the email");
  assert.ok(b.headers["List-Unsubscribe"].startsWith(`<${stopUrl}>`) && b.headers["List-Unsubscribe-Post"]);
}
console.log("cart-reminder tests passed");
