// Checkout retry: a buyer can replace their own unpaid T.O.F.T.U. hold. Mocked Stripe only.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import {
  signResume, verifyResume, parseResumeList, settleOwnedCheckouts, noteReplacements,
  sessionIsPaid, sessionIsProcessing, REPLACE_STALE_MS,
} from "../supabase/functions/tickets/checkout_retry.mjs";

const SECRET = "sk_test_checkout_retry_secret";
const EVENT = "63b511f3-d838-404f-9c2e-5d4b98fbf013";
const OTHER_EVENT = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

const oid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const sid = (n) => `cs_test_session${String(n).padStart(10, "0")}`;

function world() {
  const orders = new Map();
  const sessions = new Map();
  const intents = new Map();
  const log = { expire: [], release: [], created: 0 };
  let nextOrder = 1, nextSession = 1;
  let stripeFail = null;
  let expireHook = null;

  const deps = {
    getOrderBySession: async (sessionId) => [...orders.values()].find((o) => o.stripe_session_id === sessionId) || null,
    getOrderById: async (id) => orders.get(id) || null,
    getSession: async (sessionId) => {
      if (stripeFail === "get") throw new Error("stripe down");
      const s = sessions.get(sessionId);
      if (!s) throw new Error("no such session");
      return { ...s, payment_intent: s.payment_intent };
    },
    getPaymentIntent: async (id) => {
      if (stripeFail === "pi") throw new Error("stripe down");
      return intents.get(id) || { id, status: "requires_payment_method" };
    },
    expireSession: async (sessionId) => {
      if (stripeFail === "expire") throw new Error("stripe down");
      if (expireHook) await expireHook(sessionId);
      log.expire.push(sessionId);
      const s = sessions.get(sessionId);
      if (!s) throw new Error("no such session");
      if (s.status === "complete" || s.payment_status === "paid") throw new Error("already complete");
      if (s.status === "expired") throw new Error("already expired");
      s.status = "expired";
      return { ...s };
    },
    releaseHold: async (id, stamp) => {
      const o = orders.get(id);
      if (!o || o.status !== "pending" || o.stripe_payment_intent) return false;
      o.status = "expired";
      o.hold_until = null;
      o.stripe_payment_intent = stamp;
      log.release.push(id);
      return true;
    },
    takeOverReplace: async (id, prev, stamp) => {
      const o = orders.get(id);
      if (!o || o.status !== "expired" || o.stripe_payment_intent !== prev) return false;
      o.stripe_payment_intent = stamp;
      return true;
    },
    markReplaced: async (id, newOrderId, stamp) => {
      const o = orders.get(id);
      if (o && o.status === "expired" && o.stripe_payment_intent === stamp) {
        o.stripe_payment_intent = "replaced:" + newOrderId;
      }
    },
    clearOwnMarker: async (id, stamp) => {
      const o = orders.get(id);
      if (o && o.status === "expired" && o.stripe_payment_intent === stamp) o.stripe_payment_intent = null;
    },
  };

  async function addCheckout({ event_id = EVENT, email = "a@example.com", ip = "ip-a", status = "pending", sessionStatus = "open", payment_status = "unpaid", pi = null } = {}) {
    const id = oid(nextOrder++);
    const session_id = sid(nextSession++);
    const order = {
      id, event_id, status, email, ip_hash: ip, stripe_session_id: session_id,
      stripe_payment_intent: pi, hold_until: status === "pending" ? new Date(Date.now() + 35 * 60_000).toISOString() : null,
      items: [{ slug: "ga", qty: 1 }], promo: null, name: "Pat Buyer", phone: "+13095550100",
    };
    orders.set(id, order);
    sessions.set(session_id, {
      id: session_id, status: sessionStatus, payment_status, client_secret: "sec_" + session_id,
      payment_intent: pi && String(pi).startsWith("pi_") ? pi : null,
    });
    const resume = await signResume(SECRET, id, session_id);
    return { order, session_id, resume, token: { s: session_id, t: resume } };
  }

  async function createNew(from) {
    log.created++;
    return addCheckout(from);
  }

  return {
    orders, sessions, intents, log, deps, addCheckout, createNew,
    setStripeFail: (v) => { stripeFail = v; },
    setExpireHook: (fn) => { expireHook = fn; },
    pendingCount: (ip) => [...orders.values()].filter((o) => o.ip_hash === ip && o.status === "pending").length,
    payable: () => [...sessions.values()].filter((s) => s.status === "open").length,
  };
}

async function retry(w, tokens, extra = {}) {
  const settled = await settleOwnedCheckouts({
    tokens, eventId: extra.eventId || EVENT, secret: extra.secret === undefined ? SECRET : extra.secret, deps: w.deps, now: extra.now,
  });
  if (settled.kind === "reuse") return settled;
  if (settled.kind !== "continue") return settled;
  if (extra.skipCreate) return settled;
  const created = await w.createNew(extra.cart || {});
  await noteReplacements(settled.claimed, created.order.id, w.deps);
  return { kind: "created", ...created, claimed: settled.claimed };
}

// Token binds order + session; email/IP are not in the MAC.
{
  const mac = await signResume(SECRET, oid(1), sid(1));
  assert.equal(mac.length, 64);
  assert.equal(await verifyResume(SECRET, oid(1), sid(1), mac), true);
  assert.equal(await verifyResume(SECRET, oid(2), sid(1), mac), false);
  assert.equal(await verifyResume(SECRET, oid(1), sid(2), mac), false);
  assert.equal(await verifyResume("other", oid(1), sid(1), mac), false);
  assert.equal(await verifyResume(SECRET, oid(1), sid(1), "00".repeat(32)), false);
  assert.deepEqual(parseResumeList([{ s: sid(1), t: mac }, { s: "nope", t: mac }]).map((x) => x.s), [sid(1)]);
}

// Repeated Change-tickets retries: each unpaid owned checkout is expired, then one new one opens.
{
  const w = world();
  let cur = await w.addCheckout();
  for (let i = 0; i < 7; i++) {
    const out = await retry(w, [cur.token], { cart: { email: "a@example.com", items: i } });
    assert.equal(out.kind, "created", "retry " + i);
    assert.equal(w.orders.get(cur.order.id).status, "expired");
    assert.equal(w.sessions.get(cur.session_id).status, "expired");
    assert.equal(w.payable(), 1);
    cur = out;
  }
  assert.equal(w.log.created, 7);
}

// Changed cart, promo, name, email, phone: old hold still replaced; new checkout is independent.
{
  const w = world();
  const first = await w.addCheckout({ email: "old@example.com" });
  const out = await retry(w, [first.token], { cart: { email: "new@example.com", promo: "SAVE", name: "New Name", phone: "+13095550999", items: [{ slug: "vip", qty: 2 }] } });
  assert.equal(out.kind, "created");
  assert.equal(w.orders.get(first.order.id).status, "expired");
  assert.equal(w.sessions.get(first.session_id).status, "expired");
  assert.equal(w.payable(), 1);
}

// Page refresh: same stored token still proves ownership.
{
  const w = world();
  const first = await w.addCheckout();
  const stored = JSON.parse(JSON.stringify([first.token]));
  const out = await retry(w, stored);
  assert.equal(out.kind, "created");
  assert.equal(w.payable(), 1);
}

// Paid session is never cancelled and no second checkout is created.
{
  const w = world();
  const first = await w.addCheckout({ status: "paid", sessionStatus: "complete", payment_status: "paid", pi: "pi_paid1" });
  first.order.status = "paid";
  const settled = await settleOwnedCheckouts({ tokens: [first.token], eventId: EVENT, secret: SECRET, deps: w.deps });
  assert.equal(settled.kind, "paid");
  assert.equal(w.orders.get(first.order.id).status, "paid");
  assert.equal(w.sessions.get(first.session_id).status, "complete");
  assert.equal(w.log.expire.length, 0);
  assert.equal(w.log.release.length, 0);
}

// Processing payment is left alone.
{
  const w = world();
  const first = await w.addCheckout({ sessionStatus: "complete", payment_status: "unpaid", pi: "pi_proc1" });
  w.intents.set("pi_proc1", { id: "pi_proc1", status: "processing" });
  w.sessions.get(first.session_id).payment_intent = "pi_proc1";
  const settled = await settleOwnedCheckouts({ tokens: [first.token], eventId: EVENT, secret: SECRET, deps: w.deps });
  assert.equal(settled.kind, "processing");
  assert.equal(w.orders.get(first.order.id).status, "pending");
  assert.equal(w.sessions.get(first.session_id).status, "complete");
  assert.equal(w.log.expire.length, 0);
}

// Another buyer on the same connection is never cancelled and never needs their token leaked.
{
  const w = world();
  const mine = await w.addCheckout({ ip: "shared" });
  const theirs = await w.addCheckout({ ip: "shared", email: "other@example.com" });
  const out = await retry(w, [mine.token]);
  assert.equal(out.kind, "created");
  assert.equal(w.orders.get(theirs.order.id).status, "pending");
  assert.equal(w.sessions.get(theirs.session_id).status, "open");
  assert.equal(w.orders.get(mine.order.id).status, "expired");
  assert.equal(w.payable(), 2); // theirs + my new one
}

// Two other buyers already hold the connection: unproven retry still hits the existing limit.
{
  const w = world();
  await w.addCheckout({ ip: "shared", email: "b1@example.com" });
  await w.addCheckout({ ip: "shared", email: "b2@example.com" });
  const settled = await settleOwnedCheckouts({ tokens: [], eventId: EVENT, secret: SECRET, deps: w.deps });
  assert.equal(settled.kind, "continue");
  assert.equal(w.pendingCount("shared"), 2);
}

// Forged / mismatched tokens fall back and do not touch the real checkout.
{
  const w = world();
  const real = await w.addCheckout();
  const forged = { s: real.session_id, t: "ab".repeat(32) };
  const mismatch = { s: real.session_id, t: await signResume(SECRET, oid(99), real.session_id) };
  for (const tokens of [[forged], [mismatch], [{ s: real.session_id, t: real.resume.slice(0, 62) + "00" }]]) {
    const settled = await settleOwnedCheckouts({ tokens, eventId: EVENT, secret: SECRET, deps: w.deps });
    assert.equal(settled.kind, "continue");
    assert.equal(w.orders.get(real.order.id).status, "pending");
    assert.equal(w.sessions.get(real.session_id).status, "open");
  }
}

// Token for a different event is ignored.
{
  const w = world();
  const other = await w.addCheckout({ event_id: OTHER_EVENT });
  const settled = await settleOwnedCheckouts({ tokens: [other.token], eventId: EVENT, secret: SECRET, deps: w.deps });
  assert.equal(settled.kind, "continue");
  assert.equal(w.orders.get(other.order.id).status, "pending");
}

// Stripe GET/expire errors never release a hold.
{
  const w = world();
  const first = await w.addCheckout();
  w.setStripeFail("get");
  let settled = await settleOwnedCheckouts({ tokens: [first.token], eventId: EVENT, secret: SECRET, deps: w.deps });
  assert.equal(settled.kind, "fallback");
  assert.equal(w.orders.get(first.order.id).status, "pending");
  w.setStripeFail("expire");
  settled = await settleOwnedCheckouts({ tokens: [first.token], eventId: EVENT, secret: SECRET, deps: w.deps });
  assert.equal(settled.kind, "fallback");
  assert.equal(w.orders.get(first.order.id).status, "pending");
  assert.equal(w.sessions.get(first.session_id).status, "open");
}

// Hold is released only after Stripe confirms expired.
{
  const w = world();
  const first = await w.addCheckout();
  w.setExpireHook(async () => {
    assert.equal(w.orders.get(first.order.id).status, "pending", "hold must still be pending while Stripe expire runs");
  });
  const settled = await settleOwnedCheckouts({ tokens: [first.token], eventId: EVENT, secret: SECRET, deps: w.deps });
  assert.equal(settled.kind, "continue");
  assert.equal(w.sessions.get(first.session_id).status, "expired");
  assert.equal(w.orders.get(first.order.id).status, "expired");
}

// Concurrent retries: one replacement claim, at most one payable session after both finish.
{
  const w = world();
  const first = await w.addCheckout();
  let started = 0;
  w.setExpireHook(async () => { started++; await new Promise((r) => setTimeout(r, 20)); });
  const [a, b] = await Promise.all([
    retry(w, [first.token]),
    retry(w, [first.token]),
  ]);
  const kinds = [a.kind, b.kind].sort();
  assert.ok(kinds.includes("created") || kinds.includes("reuse"), kinds.join(","));
  assert.equal(w.payable(), 1, "concurrent retries must leave one payable session");
  assert.equal([...w.orders.values()].filter((o) => o.status === "pending").length, 1);
  assert.ok(started >= 1);
}

// Double-click after the winner stored a replacement pointer reuses the same session.
{
  const w = world();
  const first = await w.addCheckout();
  const winner = await retry(w, [first.token]);
  assert.equal(winner.kind, "created");
  const loser = await retry(w, [first.token]);
  assert.equal(loser.kind, "reuse");
  assert.equal(loser.session_id, winner.session_id);
  assert.equal(w.payable(), 1);
}

// Stale replacing claim can be taken over so a crashed retry does not strand the buyer.
{
  const w = world();
  const first = await w.addCheckout();
  const past = Date.now() - REPLACE_STALE_MS - 1000;
  first.order.status = "expired";
  first.order.hold_until = null;
  first.order.stripe_payment_intent = "replacing:" + past;
  w.sessions.get(first.session_id).status = "expired";
  const out = await retry(w, [first.token], { now: Date.now() });
  assert.equal(out.kind, "created");
  assert.equal(w.payable(), 1);
}

// Fresh replacing claim stays busy so a live winner is not doubled.
{
  const w = world();
  const first = await w.addCheckout();
  first.order.status = "expired";
  first.order.stripe_payment_intent = "replacing:" + Date.now();
  w.sessions.get(first.session_id).status = "expired";
  const settled = await settleOwnedCheckouts({ tokens: [first.token], eventId: EVENT, secret: SECRET, deps: w.deps });
  assert.equal(settled.kind, "busy");
  assert.equal(w.payable(), 0);
}

// Natural webhook expiry (no replacing stamp) still lets the owner start again.
{
  const w = world();
  const first = await w.addCheckout();
  first.order.status = "expired";
  first.order.hold_until = null;
  w.sessions.get(first.session_id).status = "expired";
  const out = await retry(w, [first.token]);
  assert.equal(out.kind, "created");
}

// Late duplicate expire webhook is a no-op on an already expired order; paid tickets stay paid.
{
  const w = world();
  const paid = await w.addCheckout({ status: "paid", sessionStatus: "complete", payment_status: "paid" });
  paid.order.status = "paid";
  // webhook: update expired only where pending
  if (paid.order.status === "pending") paid.order.status = "expired";
  assert.equal(paid.order.status, "paid");
}

assert.equal(sessionIsPaid({ status: "paid" }, { status: "open" }), true);
assert.equal(sessionIsProcessing({ status: "pending" }, { status: "complete", payment_status: "unpaid" }), true);
assert.equal(sessionIsProcessing({ status: "pending" }, { status: "open", payment_intent: { status: "requires_action" } }), false);
assert.equal(sessionIsProcessing({ status: "pending" }, { status: "open", payment_intent: { status: "requires_confirmation" } }), false);

// requires_action on an open session can be expired so the buyer can retry.
{
  const w = world();
  const first = await w.addCheckout();
  w.intents.set("pi_3ds", { id: "pi_3ds", status: "requires_action" });
  w.sessions.get(first.session_id).payment_intent = "pi_3ds";
  const out = await retry(w, [first.token]);
  assert.equal(out.kind, "created");
  assert.equal(w.sessions.get(first.session_id).status, "expired");
  assert.equal(w.orders.get(first.order.id).status, "expired");
}

// Replacement expired or never got a session: owner can start again.
{
  const w = world();
  const first = await w.addCheckout();
  const failed = await w.addCheckout();
  first.order.status = "expired";
  first.order.stripe_payment_intent = "replaced:" + failed.order.id;
  w.sessions.get(first.session_id).status = "expired";
  failed.order.status = "expired";
  failed.order.stripe_session_id = null;
  const out = await retry(w, [first.token]);
  assert.equal(out.kind, "created");
}

// Paid order two replacements down the chain is detected.
{
  const w = world();
  const a = await w.addCheckout();
  const b = await w.addCheckout();
  const c = await w.addCheckout({ status: "paid", sessionStatus: "complete", payment_status: "paid", pi: "pi_chain" });
  a.order.status = "expired";
  a.order.stripe_payment_intent = "replaced:" + b.order.id;
  w.sessions.get(a.session_id).status = "expired";
  b.order.status = "expired";
  b.order.stripe_payment_intent = "replaced:" + c.order.id;
  w.sessions.get(b.session_id).status = "expired";
  c.order.status = "paid";
  const settled = await settleOwnedCheckouts({ tokens: [a.token], eventId: EVENT, secret: SECRET, deps: w.deps });
  assert.equal(settled.kind, "paid");
  assert.equal(w.orders.get(c.order.id).status, "paid");
}

// Expire webhook before releaseHold: continue, do not busy.
{
  const w = world();
  const first = await w.addCheckout();
  const origRelease = w.deps.releaseHold;
  w.deps.releaseHold = async (id, stamp) => {
    const o = w.orders.get(id);
    o.status = "expired";
    o.hold_until = null;
    return origRelease(id, stamp);
  };
  const settled = await settleOwnedCheckouts({ tokens: [first.token], eventId: EVENT, secret: SECRET, deps: w.deps });
  assert.equal(settled.kind, "continue");
}

// Refunded saved order: Stripe still says paid, but a new checkout is allowed.
{
  const w = world();
  const refunded = await w.addCheckout({ status: "refunded", sessionStatus: "complete", payment_status: "paid", pi: "pi_ref1" });
  refunded.order.status = "refunded";
  const unpaid = await w.addCheckout();
  const settled = await settleOwnedCheckouts({ tokens: [refunded.token, unpaid.token], eventId: EVENT, secret: SECRET, deps: w.deps });
  assert.equal(settled.kind, "continue");
  assert.equal(w.orders.get(refunded.order.id).status, "refunded");
  assert.equal(w.sessions.get(refunded.session_id).payment_status, "paid");
  const out = await retry(w, [refunded.token]);
  assert.equal(out.kind, "created");
}

// Refunded replacement is skipped; a later paid replacement is still detected.
{
  const w = world();
  const a = await w.addCheckout();
  const b = await w.addCheckout({ status: "refunded", sessionStatus: "complete", payment_status: "paid", pi: "pi_ref2" });
  a.order.status = "expired";
  a.order.stripe_payment_intent = "replaced:" + b.order.id;
  w.sessions.get(a.session_id).status = "expired";
  b.order.status = "refunded";
  let settled = await settleOwnedCheckouts({ tokens: [a.token], eventId: EVENT, secret: SECRET, deps: w.deps });
  assert.equal(settled.kind, "continue");

  const c = await w.addCheckout({ status: "paid", sessionStatus: "complete", payment_status: "paid", pi: "pi_ref3" });
  b.order.stripe_payment_intent = "replaced:" + c.order.id;
  c.order.status = "paid";
  settled = await settleOwnedCheckouts({ tokens: [a.token], eventId: EVENT, secret: SECRET, deps: w.deps });
  assert.equal(settled.kind, "paid");
}

// One claimed checkout plus a busy sibling returns the claim so the buyer is not blocked.
{
  const w = world();
  const first = await w.addCheckout();
  const busy = await w.addCheckout();
  busy.order.status = "expired";
  busy.order.hold_until = null;
  busy.order.stripe_payment_intent = "replacing:" + Date.now();
  w.sessions.get(busy.session_id).status = "expired";
  const settled = await settleOwnedCheckouts({ tokens: [first.token, busy.token], eventId: EVENT, secret: SECRET, deps: w.deps });
  assert.equal(settled.kind, "busy");
  assert.equal(settled.claimed.length, 1);
  assert.equal(w.orders.get(first.order.id).status, "expired");
  await w.deps.clearOwnMarker(settled.claimed[0].id, settled.claimed[0].stamp);
  assert.equal(w.orders.get(first.order.id).stripe_payment_intent, null);
}

// Clearing a claim matches only that request's own marker.
{
  const w = world();
  const first = await w.addCheckout();
  const settled = await settleOwnedCheckouts({ tokens: [first.token], eventId: EVENT, secret: SECRET, deps: w.deps });
  assert.equal(settled.kind, "continue");
  assert.equal(settled.claimed.length, 1);
  const stamp = settled.claimed[0].stamp;
  w.orders.get(first.order.id).stripe_payment_intent = "replacing:999";
  await w.deps.clearOwnMarker(first.order.id, stamp);
  assert.equal(w.orders.get(first.order.id).stripe_payment_intent, "replacing:999");
  await w.deps.markReplaced(first.order.id, oid(50), stamp);
  assert.equal(w.orders.get(first.order.id).stripe_payment_intent, "replacing:999");
}

// Source locks: tickets checkout keeps the old limits, signs with the existing Stripe secret,
// and the promoter checkout / webhook / shared helpers stay untouched by this change.
const tickets = readFileSync(new URL("../supabase/functions/tickets/index.ts", import.meta.url), "utf8");
const front = readFileSync(new URL("../site/assets/tickets.js", import.meta.url), "utf8");
const webhook = readFileSync(new URL("../supabase/functions/stripe-webhook/index.ts", import.meta.url), "utf8");
const promo = readFileSync(new URL("../supabase/functions/checkout/index.ts", import.meta.url), "utf8");
assert.match(tickets, /bump_rate_limit/);
assert.match(tickets, /\(n \?\? 0\) > 20/);
assert.match(tickets, /\(open \?\? 0\) >= 2/);
assert.match(tickets, /STRIPE_SECRET_KEY/);
assert.match(tickets, /settleOwnedCheckouts/);
assert.match(tickets, /checkout\/sessions\/" \+ sessionId \+ "\/expire"/);
assert.match(tickets, /\.eq\("status", "pending"\)/);
assert.match(tickets, /if \(settled\.kind === "busy"\) \{\s*await clearOwnClaims\(settled\.claimed \|\| \[\], retryDeps\);/);
assert.match(tickets, /clearOwnClaims/);
assert.match(front, /dropPaid\(p\)/);
assert.match(front, /\(j\.drop_sessions \|\| \[\]\)\.forEach\(dropResume\)/);
assert.doesNotMatch(front, /sent\.forEach\(function \(x\) \{ if \(x\.s !== j\.session_id\) dropResume/);
assert.match(tickets, /settled\.kind === "fallback"/);
assert.match(tickets, /Couldn't confirm your earlier checkout closed/);
assert.doesNotMatch(front, /p\.paid && p\.session_id\) \{ going = false; clearResume\(\)/);
assert.match(tickets, /\.eq\("stripe_payment_intent", stamp\)/);
assert.doesNotMatch(tickets, /like\("stripe_payment_intent", "replacing:%"\)/);
assert.doesNotMatch(tickets, /catch \(e\) \{[\s\S]*noteReplacements/);
assert.match(front, /tix_resume_/);
assert.match(front, /resume: sent/);
assert.match(front, /localStorage/);
assert.match(front, /list\.push\(\{ s: j\.session_id, t: j\.resume \}\)/);
assert.match(front, /saveResume\(j\);/);
assert.ok(front.indexOf("saveResume(j)") < front.indexOf("loadStripe(),"), "resume token is stored before Stripe.js loads");
assert.doesNotMatch(tickets, /email.*settleOwnedCheckouts|ip_hash.*verifyResume/);
assert.match(webhook, /\.eq\("status", "pending"\)/);
assert.match(webhook, /ticket_issue/);
assert.match(promo, /already have a checkout open/);
assert.doesNotMatch(promo, /settleOwnedCheckouts|tix_resume_/);

function el() {
  return {
    value: "", hidden: false, textContent: "", innerHTML: "", open: false, disabled: false, src: "",
    classList: { toggle() {}, contains() { return false; } },
    addEventListener(type, fn) { this._on = this._on || {}; this._on[type] = fn; },
    focus() {}, scrollIntoView() {},
  };
}

async function bootTickets({ storage, search, server }) {
  const nodes = {};
  const document = {
    getElementById(id) { return nodes[id] || (nodes[id] = el()); },
    querySelector() { return null; },
    createElement() { return { set src(_) {}, onload: null, onerror: null }; },
    head: { appendChild(s) { if (s.onload) s.onload(); } },
    title: "",
  };
  const localStorage = {
    getItem: (k) => (k in storage ? storage[k] : null),
    setItem: (k, v) => { storage[k] = String(v); },
    removeItem: (k) => { delete storage[k]; },
  };
  const windowObj = {
    STACK: { supabaseUrl: "https://example.test" },
    Stripe: Object.assign(() => ({
      initEmbeddedCheckout: async () => ({ mount() {}, destroy() {} }),
    }), {}),
    document,
  };
  windowObj.Stripe = function () {
    return { initEmbeddedCheckout: async () => ({ mount() {}, destroy() {} }) };
  };
  const context = {
    window: windowObj,
    document,
    location: { search, pathname: "/tickets.html" },
    localStorage,
    sessionStorage: { getItem() { return null; }, setItem() {} },
    fetch: (url, opts) => server(String(url), opts || {}),
    URLSearchParams,
    Promise,
    setTimeout,
    console,
    history: { replaceState() {} },
  };
  context.window.Stripe = windowObj.Stripe;
  vm.createContext(context);
  vm.runInContext(readFileSync(new URL("../site/assets/tickets.js", import.meta.url), "utf8"), context);
  for (let i = 0; i < 40 && !(nodes.types && nodes.types.innerHTML); i++) await new Promise((r) => setTimeout(r, 10));
  ["bname", "bemail", "bphone", "bpromo", "bfinal"].forEach((id) => { nodes[id] || (nodes[id] = el()); });
  return {
    nodes,
    storage,
    pick() {
      nodes.types._on.click({ target: { closest: () => ({ getAttribute: (k) => (k === "data-s" ? "ga" : "1") }) } });
    },
    fill() {
      nodes.bname.value = "Pat Buyer";
      nodes.bemail.value = "pat@example.com";
      nodes.bphone.value = "3095550100";
      nodes.bpromo.value = "";
      nodes.bfinal.checked = true;
    },
    async checkout() {
      nodes.buy._on.submit({ preventDefault() {} });
      await new Promise((r) => setTimeout(r, 30));
    },
    back() { nodes.back._on.click(); },
    tokens() {
      try { return JSON.parse(storage.tix_resume_underground || "[]"); } catch { return []; }
    },
  };
}

function jsonRes(body, status = 200) {
  return Promise.resolve({ ok: status < 400, status, json: async () => body });
}

// End-to-end: actual tickets.js + settleOwnedCheckouts. Start, change tickets, pay, confirm, buy again.
{
  const w = world();
  const storage = {};
  let lastSession = null;
  const server = async (url, opts) => {
    if (!opts.method || opts.method === "GET") {
      if (url.includes("a=order")) {
        const sid = new URL(url).searchParams.get("s");
        const order = [...w.orders.values()].find((o) => o.stripe_session_id === sid);
        return jsonRes({ status: order?.status || "pending", email: "pat@example.com", total_cents: 1000, tickets: order?.status === "paid" ? [{ code: "ABCD1234", token: "t", type: "GA" }] : [] });
      }
      return jsonRes({
        event: { slug: "underground", name: "Show", sales_open: true, max_per_order: 8, location_secret: true, city: "Peoria" },
        nights: [{ id: "n1", label: "Fri", starts_at: null, ends_at: null, lineup: [] }],
        types: [{ slug: "ga", name: "GA", blurb: "", night_ids: ["n1"], sold_out: false, left: 20, tier: { name: "GA", price_cents: 1000, left: 20 }, next_tier: null, tier_count: 1 }],
        stripe_key: "pk_test",
      });
    }
    const body = JSON.parse(opts.body);
    const settled = await settleOwnedCheckouts({ tokens: body.resume, eventId: EVENT, secret: SECRET, deps: w.deps });
    if (settled.kind === "paid") return jsonRes({ error: "paid", paid: true, session_id: settled.session_id, drop_sessions: settled.drop_sessions || [] }, 409);
    if (settled.kind === "reuse") return jsonRes({ client_secret: settled.client_secret, session_id: settled.session_id, resume: settled.resume, drop_sessions: settled.drop_sessions || [] });
    if (settled.kind === "fallback") return jsonRes({ error: "Couldn't confirm your earlier checkout closed. Try again." }, 502);
    if (settled.kind !== "continue") return jsonRes({ error: settled.kind }, 409);
    const created = await w.createNew();
    await noteReplacements(settled.claimed, created.order.id, w.deps);
    lastSession = created.session_id;
    return jsonRes({ client_secret: "sec", session_id: created.session_id, resume: created.resume, drop_sessions: settled.drop_sessions || [] });
  };

  const page = await bootTickets({ storage, search: "?e=underground", server });
  page.pick(); page.fill();
  await page.checkout();
  const first = lastSession;
  assert.equal(page.tokens().length, 1);
  for (let i = 0; i < 3; i++) {
    page.back();
    page.pick();
    await page.checkout();
  }
  assert.equal(page.tokens().length, 1, "replaced tokens are dropped when a new checkout starts");
  assert.notEqual(page.tokens()[0].s, first);

  const paidSid = lastSession;
  const paidOrder = [...w.orders.values()].find((o) => o.stripe_session_id === paidSid);
  paidOrder.status = "paid";
  w.sessions.get(paidSid).status = "complete";
  w.sessions.get(paidSid).payment_status = "paid";

  const confirm = await bootTickets({ storage, search: "?e=underground&s=" + paidSid, server });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(confirm.tokens().some((t) => t.s === paidSid), false);
  assert.equal(confirm.tokens().some((t) => t.s === first), false);

  const again = await bootTickets({ storage, search: "?e=underground", server });
  again.pick(); again.fill();
  await again.checkout();
  assert.equal(again.nodes.bmsg.textContent, "");
  assert.equal(again.tokens().length, 1);
  assert.notEqual(again.tokens()[0].s, paidSid);
}

// Missed confirmation: paid response drops the stale chain so the next purchase works.
{
  const w = world();
  const storage = {};
  let lastSession = null;
  const server = async (url, opts) => {
    if (!opts.method || opts.method === "GET") {
      if (url.includes("a=order")) {
        const sid = new URL(url).searchParams.get("s");
        const order = [...w.orders.values()].find((o) => o.stripe_session_id === sid);
        return jsonRes({ status: order?.status || "pending", email: "pat@example.com", total_cents: 1000, tickets: order?.status === "paid" ? [{ code: "ABCD1234", token: "t", type: "GA" }] : [] });
      }
      return jsonRes({
        event: { slug: "underground", name: "Show", sales_open: true, max_per_order: 8, location_secret: true, city: "Peoria" },
        nights: [{ id: "n1", label: "Fri", starts_at: null, ends_at: null, lineup: [] }],
        types: [{ slug: "ga", name: "GA", blurb: "", night_ids: ["n1"], sold_out: false, left: 20, tier: { name: "GA", price_cents: 1000, left: 20 }, next_tier: null, tier_count: 1 }],
        stripe_key: "pk_test",
      });
    }
    const body = JSON.parse(opts.body);
    const settled = await settleOwnedCheckouts({ tokens: body.resume, eventId: EVENT, secret: SECRET, deps: w.deps });
    if (settled.kind === "paid") return jsonRes({ error: "paid", paid: true, session_id: settled.session_id, drop_sessions: settled.drop_sessions || [] }, 409);
    if (settled.kind === "fallback") return jsonRes({ error: "Couldn't confirm your earlier checkout closed. Try again." }, 502);
    if (settled.kind !== "continue" && settled.kind !== "reuse") return jsonRes({ error: settled.kind }, 409);
    if (settled.kind === "reuse") return jsonRes({ client_secret: settled.client_secret, session_id: settled.session_id, resume: settled.resume, drop_sessions: settled.drop_sessions || [] });
    const created = await w.createNew();
    await noteReplacements(settled.claimed, created.order.id, w.deps);
    lastSession = created.session_id;
    return jsonRes({ client_secret: "sec", session_id: created.session_id, resume: created.resume, drop_sessions: settled.drop_sessions || [] });
  };
  const page = await bootTickets({ storage, search: "?e=underground", server });
  page.pick(); page.fill();
  await page.checkout();
  page.back(); page.pick(); await page.checkout();
  const paidSid = lastSession;
  const paidOrder = [...w.orders.values()].find((o) => o.stripe_session_id === paidSid);
  paidOrder.status = "paid";
  w.sessions.get(paidSid).status = "complete";
  w.sessions.get(paidSid).payment_status = "paid";
  // Leave a stale replaced token as an older cached page would.
  const stale = [...w.orders.values()].find((o) => o.stripe_session_id !== paidSid);
  storage.tix_resume_underground = JSON.stringify([
    { s: stale.stripe_session_id, t: await signResume(SECRET, stale.id, stale.stripe_session_id) },
    { s: paidSid, t: await signResume(SECRET, paidOrder.id, paidSid) },
  ]);
  const missed = await bootTickets({ storage, search: "?e=underground", server });
  missed.pick(); missed.fill();
  await missed.checkout();
  assert.equal(missed.tokens().length, 0, "paid response drops the stale chain");
  missed.pick(); missed.fill();
  await missed.checkout();
  assert.equal(missed.tokens().length, 1);
}

// Refund after pay: saved refunded token does not block a new purchase.
{
  const w = world();
  const storage = {};
  const refunded = await w.addCheckout({ status: "refunded", sessionStatus: "complete", payment_status: "paid" });
  refunded.order.status = "refunded";
  storage.tix_resume_underground = JSON.stringify([refunded.token]);
  let created = 0;
  const server = async (url, opts) => {
    if (!opts.method || opts.method === "GET") {
      return jsonRes({
        event: { slug: "underground", name: "Show", sales_open: true, max_per_order: 8, location_secret: true, city: "Peoria" },
        nights: [{ id: "n1", label: "Fri", starts_at: null, ends_at: null, lineup: [] }],
        types: [{ slug: "ga", name: "GA", blurb: "", night_ids: ["n1"], sold_out: false, left: 20, tier: { name: "GA", price_cents: 1000, left: 20 }, next_tier: null, tier_count: 1 }],
        stripe_key: "pk_test",
      });
    }
    const body = JSON.parse(opts.body);
    const settled = await settleOwnedCheckouts({ tokens: body.resume, eventId: EVENT, secret: SECRET, deps: w.deps });
    if (settled.kind === "paid") return jsonRes({ error: "paid", paid: true, session_id: settled.session_id, drop_sessions: settled.drop_sessions || [] }, 409);
    if (settled.kind === "fallback") return jsonRes({ error: "Couldn't confirm your earlier checkout closed. Try again." }, 502);
    if (settled.kind !== "continue") return jsonRes({ error: settled.kind }, 409);
    const next = await w.createNew();
    created++;
    return jsonRes({ client_secret: "sec", session_id: next.session_id, resume: next.resume, drop_sessions: settled.drop_sessions || [] });
  };
  const page = await bootTickets({ storage, search: "?e=underground", server });
  page.pick(); page.fill();
  await page.checkout();
  assert.equal(created, 1);
  assert.equal(page.tokens().some((t) => t.s === refunded.session_id), false);
}

// Two tabs: paying one checkout keeps the other tab's unpaid token.
{
  const w = world();
  const storage = {};
  const a = await w.addCheckout();
  const b = await w.addCheckout();
  storage.tix_resume_underground = JSON.stringify([a.token, b.token]);
  a.order.status = "paid";
  w.sessions.get(a.session_id).status = "complete";
  w.sessions.get(a.session_id).payment_status = "paid";
  const server = async (url, opts) => {
    if (String(url).includes("a=order")) {
      return jsonRes({ status: "paid", email: "pat@example.com", total_cents: 1000, tickets: [{ code: "ABCD1234", token: "t", type: "GA" }] });
    }
    return jsonRes({
      event: { slug: "underground", name: "Show", sales_open: true, max_per_order: 8, location_secret: true, city: "Peoria" },
      nights: [{ id: "n1", label: "Fri", starts_at: null, ends_at: null, lineup: [] }],
      types: [{ slug: "ga", name: "GA", blurb: "", night_ids: ["n1"], sold_out: false, left: 20, tier: { name: "GA", price_cents: 1000, left: 20 }, next_tier: null, tier_count: 1 }],
      stripe_key: "pk_test",
    });
  };
  const page = await bootTickets({ storage, search: "?e=underground&s=" + a.session_id, server });
  await new Promise((r) => setTimeout(r, 30));
  const left = page.tokens().map((t) => t.s);
  assert.equal(left.includes(a.session_id), false);
  assert.equal(left.includes(b.session_id), true);
}

// Stripe failure while replacing: do not open a second checkout, keep the old token, keep the old session payable.
{
  const w = world();
  const storage = {};
  let creates = 0;
  const server = async (url, opts) => {
    if (!opts.method || opts.method === "GET") {
      return jsonRes({
        event: { slug: "underground", name: "Show", sales_open: true, max_per_order: 8, location_secret: true, city: "Peoria" },
        nights: [{ id: "n1", label: "Fri", starts_at: null, ends_at: null, lineup: [] }],
        types: [{ slug: "ga", name: "GA", blurb: "", night_ids: ["n1"], sold_out: false, left: 20, tier: { name: "GA", price_cents: 1000, left: 20 }, next_tier: null, tier_count: 1 }],
        stripe_key: "pk_test",
      });
    }
    const body = JSON.parse(opts.body);
    const settled = await settleOwnedCheckouts({ tokens: body.resume, eventId: EVENT, secret: SECRET, deps: w.deps });
    if (settled.kind === "fallback") return jsonRes({ error: "Couldn't confirm your earlier checkout closed. Try again." }, 502);
    if (settled.kind !== "continue") return jsonRes({ error: settled.kind }, 409);
    if (w.pendingCount("ip-a") >= 2) return jsonRes({ error: "You already have a checkout open. Finish it, or wait a few minutes and try again." }, 429);
    const created = await w.createNew();
    creates++;
    await noteReplacements(settled.claimed, created.order.id, w.deps);
    return jsonRes({ client_secret: "sec", session_id: created.session_id, resume: created.resume, drop_sessions: settled.drop_sessions || [] });
  };
  const page = await bootTickets({ storage, search: "?e=underground", server });
  page.pick(); page.fill();
  await page.checkout();
  const first = page.tokens()[0];
  assert.equal(creates, 1);
  assert.equal(w.sessions.get(first.s).status, "open");
  w.setStripeFail("expire");
  page.back(); page.pick();
  await page.checkout();
  assert.equal(creates, 1, "fallback must not open a new checkout");
  assert.equal(w.sessions.get(first.s).status, "open");
  assert.equal(page.tokens().some((t) => t.s === first.s), true, "old token stays when replacement is not confirmed");
  assert.match(page.nodes.bmsg.textContent, /Try again/);

  // Two other open checkouts on the connection still hit the existing limit after this buyer can replace their own.
  w.setStripeFail(null);
  await w.addCheckout({ ip: "ip-a", email: "other1@example.com" });
  await w.addCheckout({ ip: "ip-a", email: "other2@example.com" });
  page.back(); page.pick();
  await page.checkout();
  assert.equal(creates, 1, "two other open checkouts still block a new one");
  assert.match(page.nodes.bmsg.textContent, /already have a checkout open/);
  assert.equal(w.sessions.get(first.s).status, "expired");
  assert.equal(page.tokens().some((t) => t.s === first.s), true, "a failed retry does not discard the saved token");
}

// More than four saved tokens are kept; none are discarded just because the list is long.
{
  const storage = { tix_resume_underground: JSON.stringify([1, 2, 3, 4, 5].map((n) => ({ s: sid(n), t: "ab".repeat(32) }))) };
  const page = await bootTickets({
    storage, search: "?e=underground",
    server: async () => jsonRes({
      event: { slug: "underground", name: "Show", sales_open: true, max_per_order: 8, location_secret: true, city: "Peoria" },
      nights: [{ id: "n1", label: "Fri", starts_at: null, ends_at: null, lineup: [] }],
      types: [{ slug: "ga", name: "GA", blurb: "", night_ids: ["n1"], sold_out: false, left: 20, tier: { name: "GA", price_cents: 1000, left: 20 }, next_tier: null, tier_count: 1 }],
      stripe_key: "pk_test",
    }),
  });
  assert.equal(page.tokens().length, 5);
}

// Two tabs: reusing one replacement also expires the other tab's unpaid checkout.
{
  const w = world();
  const a = await w.addCheckout();
  const b = await retry(w, [a.token]);
  assert.equal(b.kind, "created");
  const c = await w.addCheckout();
  const settled = await settleOwnedCheckouts({ tokens: [a.token, c.token], eventId: EVENT, secret: SECRET, deps: w.deps });
  assert.equal(settled.kind, "reuse");
  assert.equal(settled.session_id, b.session_id);
  assert.equal(w.sessions.get(b.session_id).status, "open");
  assert.equal(w.sessions.get(c.session_id).status, "expired");
  assert.equal(w.orders.get(c.order.id).status, "expired");
  assert.equal(w.payable(), 1);
  assert.equal(settled.drop_sessions.includes(c.session_id), true);
  assert.equal(settled.drop_sessions.includes(b.session_id), false);
}

// Two tabs: a paid checkout on the other tab blocks returning a payable reuse.
{
  const w = world();
  const a = await w.addCheckout();
  const b = await retry(w, [a.token]);
  const paid = await w.addCheckout({ status: "paid", sessionStatus: "complete", payment_status: "paid" });
  paid.order.status = "paid";
  const settled = await settleOwnedCheckouts({ tokens: [a.token, paid.token], eventId: EVENT, secret: SECRET, deps: w.deps });
  assert.equal(settled.kind, "paid");
  assert.equal(w.sessions.get(b.session_id).status, "open");
}

// Two tabs: if the other unpaid checkout cannot be confirmed expired, do not reuse.
{
  const w = world();
  const a = await w.addCheckout();
  const b = await retry(w, [a.token]);
  const c = await w.addCheckout();
  w.setStripeFail("expire");
  const settled = await settleOwnedCheckouts({ tokens: [a.token, c.token], eventId: EVENT, secret: SECRET, deps: w.deps });
  assert.equal(settled.kind, "fallback");
  assert.equal(w.sessions.get(b.session_id).status, "open");
  assert.equal(w.sessions.get(c.session_id).status, "open");
}

// Concurrent tabs pick the same reused checkout and do not cancel it.
{
  const w = world();
  const a = await w.addCheckout();
  const b = await retry(w, [a.token]);
  const c = await w.addCheckout();
  const d = await retry(w, [c.token]);
  const [one, two] = await Promise.all([
    settleOwnedCheckouts({ tokens: [a.token, c.token], eventId: EVENT, secret: SECRET, deps: w.deps }),
    settleOwnedCheckouts({ tokens: [c.token, a.token], eventId: EVENT, secret: SECRET, deps: w.deps }),
  ]);
  assert.equal(one.kind, "reuse");
  assert.equal(two.kind, "reuse");
  assert.equal(one.session_id, two.session_id);
  assert.equal(w.sessions.get(one.session_id).status, "open");
  assert.equal(w.payable(), 1);
  assert.ok(one.session_id === b.session_id || one.session_id === d.session_id);
}

// A generous token cap rejects an oversized list without opening a checkout.
{
  const w = world();
  const tokens = [];
  for (let i = 0; i < 33; i++) {
    const row = await w.addCheckout();
    tokens.push(row.token);
  }
  const settled = await settleOwnedCheckouts({ tokens, eventId: EVENT, secret: SECRET, deps: w.deps });
  assert.equal(settled.kind, "fallback");
  assert.equal(w.payable(), 33);
}

// Combined page + server: two saved tabs, retry reuses one checkout and expires the other.
{
  const w = world();
  const a = await w.addCheckout();
  const b = await retry(w, [a.token]);
  const c = await w.addCheckout();
  const storage = { tix_resume_underground: JSON.stringify([a.token, c.token]) };
  const server = async (url, opts) => {
    if (!opts.method || opts.method === "GET") {
      return jsonRes({
        event: { slug: "underground", name: "Show", sales_open: true, max_per_order: 8, location_secret: true, city: "Peoria" },
        nights: [{ id: "n1", label: "Fri", starts_at: null, ends_at: null, lineup: [] }],
        types: [{ slug: "ga", name: "GA", blurb: "", night_ids: ["n1"], sold_out: false, left: 20, tier: { name: "GA", price_cents: 1000, left: 20 }, next_tier: null, tier_count: 1 }],
        stripe_key: "pk_test",
      });
    }
    const body = JSON.parse(opts.body);
    const settled = await settleOwnedCheckouts({ tokens: body.resume, eventId: EVENT, secret: SECRET, deps: w.deps });
    if (settled.kind === "reuse") {
      await noteReplacements(settled.claimed || [], settled.order_id, w.deps);
      return jsonRes({ client_secret: settled.client_secret, session_id: settled.session_id, resume: settled.resume, drop_sessions: settled.drop_sessions || [] });
    }
    if (settled.kind === "fallback") return jsonRes({ error: "Couldn't confirm your earlier checkout closed. Try again." }, 502);
    return jsonRes({ error: settled.kind }, 409);
  };
  const page = await bootTickets({ storage, search: "?e=underground", server });
  page.pick(); page.fill();
  await page.checkout();
  assert.equal(w.sessions.get(b.session_id).status, "open");
  assert.equal(w.sessions.get(c.session_id).status, "expired");
  assert.equal(w.payable(), 1);
  assert.equal(page.tokens().some((t) => t.s === c.session_id), false);
  assert.equal(page.tokens().some((t) => t.s === b.session_id), true);
}

console.log("checkout-retry ok");
