// Safe retry of an unpaid T.O.F.T.U. checkout. Ownership is an HMAC resume token
// for one order + Stripe session. Email and IP never prove a checkout is "mine".
// No schema change: the token is derived from STRIPE_SECRET_KEY, already on this function.

export const RESUME_PREFIX = "toftu-checkout-resume:v1:";
export const REPLACE_PREFIX = "replaced:";
export const REPLACING_PREFIX = "replacing:";
export const REPLACE_STALE_MS = 45_000;
export const MAX_RESUME = 4;
export const SESSION_RE = /^cs_(test|live)_[A-Za-z0-9]{10,200}$/;
export const ORDER_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PAID_MSG = "Your payment went through. Check your email for tickets.";
const PROCESSING_MSG = "Your payment is processing. Tickets will be emailed when it clears.";
const BUSY_MSG = "Checkout is restarting. Try again.";

export function paidMessage() { return PAID_MSG; }
export function processingMessage() { return PROCESSING_MSG; }
export function busyMessage() { return BUSY_MSG; }

export function parseResumeList(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw.slice(0, MAX_RESUME)) {
    if (!item || typeof item !== "object") continue;
    const s = typeof item.s === "string" ? item.s.trim() : "";
    const t = typeof item.t === "string" ? item.t.trim().toLowerCase() : "";
    if (!SESSION_RE.test(s) || !/^[0-9a-f]{64}$/.test(t)) continue;
    if (out.some((x) => x.s === s)) continue;
    out.push({ s, t });
  }
  return out;
}

export async function signResume(secret, orderId, sessionId) {
  if (!secret || !ORDER_RE.test(orderId) || !SESSION_RE.test(sessionId)) return null;
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const mac = await crypto.subtle.sign(
    "HMAC", key, new TextEncoder().encode(RESUME_PREFIX + orderId + ":" + sessionId),
  );
  return Array.from(new Uint8Array(mac)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function timingSafeEq(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function verifyResume(secret, orderId, sessionId, token) {
  const want = await signResume(secret, orderId, sessionId);
  return !!(want && token && timingSafeEq(want, String(token).toLowerCase()));
}

function piStatus(session) {
  const pi = session && session.payment_intent;
  if (!pi) return null;
  if (typeof pi === "string") return { id: pi, status: null };
  return { id: pi.id || null, status: pi.status || null };
}

// Paid, complete, or still settling: never expire, never open a second payable session.
export function sessionIsPaid(order, session) {
  if (order && (order.status === "paid" || order.status === "comp")) return true;
  if (!session) return false;
  if (session.payment_status === "paid") return true;
  if (session.status === "complete" && session.payment_status === "paid") return true;
  const pi = piStatus(session);
  return !!(pi && (pi.status === "succeeded" || pi.status === "requires_capture"));
}

export function sessionIsProcessing(order, session) {
  if (sessionIsPaid(order, session)) return false;
  if (!session) return false;
  const pi = piStatus(session);
  if (pi && (pi.status === "processing" || pi.status === "requires_action" || pi.status === "requires_confirmation")) return true;
  return session.status === "complete" && session.payment_status !== "paid";
}

export function replacementId(order) {
  const v = order && order.stripe_payment_intent;
  if (typeof v !== "string" || !v.startsWith(REPLACE_PREFIX)) return null;
  const id = v.slice(REPLACE_PREFIX.length);
  return ORDER_RE.test(id) ? id : null;
}

export function replacingAt(order) {
  const v = order && order.stripe_payment_intent;
  if (typeof v !== "string" || !v.startsWith(REPLACING_PREFIX)) return null;
  const n = Number(v.slice(REPLACING_PREFIX.length));
  return Number.isFinite(n) ? n : null;
}

export function replacingStamp(now = Date.now()) {
  return REPLACING_PREFIX + String(now);
}

async function loadOwned(token, secret, eventId, deps) {
  const order = await deps.getOrderBySession(token.s);
  if (!order || order.event_id !== eventId) return null;
  if (order.stripe_session_id !== token.s) return null;
  if (!(await verifyResume(secret, order.id, token.s, token.t))) return null;
  return order;
}

async function hydrateSession(session, deps) {
  if (!session) return session;
  const pi = piStatus(session);
  if (pi && pi.id && !pi.status && deps.getPaymentIntent) {
    const full = await deps.getPaymentIntent(pi.id);
    return { ...session, payment_intent: full };
  }
  return session;
}

async function confirmExpired(sessionId, deps) {
  let session;
  try { session = await deps.getSession(sessionId); }
  catch { return { ok: false, session: null }; }
  if (!session) return { ok: false, session: null };
  if (session.status === "expired") return { ok: true, session };
  return { ok: false, session };
}

async function expireOpenSession(sessionId, deps) {
  let session;
  try { session = await hydrateSession(await deps.getSession(sessionId), deps); }
  catch { return { kind: "stripe_error" }; }
  if (!session) return { kind: "stripe_error" };

  if (sessionIsPaid(null, session) || sessionIsProcessing(null, session)) {
    return { kind: sessionIsPaid(null, session) ? "paid" : "processing", session };
  }
  if (session.status === "expired") return { kind: "expired", session };
  if (session.status === "complete") return { kind: session.payment_status === "paid" ? "paid" : "processing", session };
  if (session.status !== "open" || session.payment_status === "paid") return { kind: "stripe_error", session };

  try { await deps.expireSession(sessionId); }
  catch {
    // Expire can lose a race with payment or with a parallel retry. Re-read; never guess.
    try { session = await hydrateSession(await deps.getSession(sessionId), deps); }
    catch { return { kind: "stripe_error" }; }
    if (!session) return { kind: "stripe_error" };
    if (sessionIsPaid(null, session)) return { kind: "paid", session };
    if (sessionIsProcessing(null, session)) return { kind: "processing", session };
    if (session.status !== "expired") return { kind: "stripe_error", session };
    return { kind: "expired", session };
  }

  const confirmed = await confirmExpired(sessionId, deps);
  if (!confirmed.ok) {
    const again = confirmed.session ? await hydrateSession(confirmed.session, deps) : null;
    if (again && sessionIsPaid(null, again)) return { kind: "paid", session: again };
    if (again && sessionIsProcessing(null, again)) return { kind: "processing", session: again };
    return { kind: "stripe_error", session: again };
  }
  return { kind: "expired", session: confirmed.session };
}

async function reuseReplacement(oldOrder, eventId, secret, deps) {
  const nextId = replacementId(oldOrder);
  if (!nextId) return { kind: "continue" };
  const next = await deps.getOrderById(nextId);
  if (!next || next.event_id !== eventId) return { kind: "continue" };
  if (next.status === "paid" || next.status === "comp") {
    return { kind: "paid", session_id: next.stripe_session_id || oldOrder.stripe_session_id };
  }
  if (next.status !== "pending" || !next.stripe_session_id) return { kind: "busy" };

  let session;
  try { session = await hydrateSession(await deps.getSession(next.stripe_session_id), deps); }
  catch { return { kind: "busy" }; }
  if (!session) return { kind: "busy" };
  if (sessionIsPaid(next, session)) return { kind: "paid", session_id: next.stripe_session_id };
  if (sessionIsProcessing(next, session)) return { kind: "processing", session_id: next.stripe_session_id };
  if (session.status === "expired") return { kind: "continue" };
  if (session.status !== "open" || !session.client_secret) return { kind: "busy" };

  const resume = await signResume(secret, next.id, next.stripe_session_id);
  if (!resume) return { kind: "busy" };
  return {
    kind: "reuse",
    client_secret: session.client_secret,
    session_id: next.stripe_session_id,
    resume,
    order_id: next.id,
  };
}

async function settleExpiredOwned(order, eventId, secret, deps, now) {
  const reused = await reuseReplacement(order, eventId, secret, deps);
  if (reused.kind !== "continue") return reused;

  const started = replacingAt(order);
  if (started == null) return { kind: "continue" };
  if (now - started < REPLACE_STALE_MS) return { kind: "busy" };

  // Previous retry died after claiming. This proven owner may take the claim over.
  const taken = await deps.takeOverReplace(order.id, order.stripe_payment_intent, replacingStamp(now));
  return taken ? { kind: "claimed", id: order.id } : { kind: "busy" };
}

// Prove ownership, then expire + confirm + release each unpaid owned checkout.
// Returns continue (caller may open a new hold), reuse, paid, processing, busy, or fallback.
export async function settleOwnedCheckouts({ tokens, eventId, secret, deps, now = Date.now() }) {
  const list = parseResumeList(tokens);
  if (!secret || !list.length) return { kind: "continue", claimed: [] };

  const owned = [];
  for (const token of list) {
    const order = await loadOwned(token, secret, eventId, deps);
    if (order) owned.push(order);
  }
  if (!owned.length) return { kind: "continue", claimed: [] };

  for (const order of owned) {
    if (order.status === "paid" || order.status === "comp") {
      return { kind: "paid", session_id: order.stripe_session_id, claimed: [] };
    }
  }

  const claimed = [];
  for (const order of owned) {
    if (order.status === "refunded") continue;
    if (order.status === "expired") {
      const settled = await settleExpiredOwned(order, eventId, secret, deps, now);
      if (settled.kind === "claimed") { claimed.push(settled.id); continue; }
      if (settled.kind !== "continue") return { ...settled, claimed };
      continue;
    }
    if (order.status !== "pending") continue;
    if (!order.stripe_session_id) return { kind: "fallback", claimed };

    let session;
    try { session = await hydrateSession(await deps.getSession(order.stripe_session_id), deps); }
    catch { return { kind: "fallback", claimed }; }
    if (!session) return { kind: "fallback", claimed };

    if (sessionIsPaid(order, session)) return { kind: "paid", session_id: order.stripe_session_id, claimed };
    if (sessionIsProcessing(order, session)) return { kind: "processing", session_id: order.stripe_session_id, claimed };

    const expired = session.status === "expired"
      ? { kind: "expired", session }
      : await expireOpenSession(order.stripe_session_id, deps);
    if (expired.kind === "paid") return { kind: "paid", session_id: order.stripe_session_id, claimed };
    if (expired.kind === "processing") return { kind: "processing", session_id: order.stripe_session_id, claimed };
    if (expired.kind !== "expired") return { kind: "fallback", claimed };

    // Inventory stays held until Stripe has confirmed the old session cannot be paid.
    const stamp = replacingStamp(now);
    const released = await deps.releaseHold(order.id, stamp);
    if (released) claimed.push(order.id);
    else {
      const latest = await deps.getOrderById(order.id);
      if (!latest) return { kind: "fallback", claimed };
      if (latest.status === "paid" || latest.status === "comp") {
        return { kind: "paid", session_id: latest.stripe_session_id, claimed };
      }
      if (latest.status === "pending") return { kind: "fallback", claimed };
      const settled = await settleExpiredOwned(latest, eventId, secret, deps, now);
      if (settled.kind === "claimed") { claimed.push(settled.id); continue; }
      if (settled.kind !== "continue") return { ...settled, claimed };
      return { kind: "busy", claimed };
    }
  }

  return { kind: "continue", claimed };
}

export async function noteReplacements(claimed, newOrderId, deps) {
  if (!claimed || !claimed.length || !ORDER_RE.test(newOrderId)) return;
  for (const id of claimed) await deps.markReplaced(id, newOrderId);
}
