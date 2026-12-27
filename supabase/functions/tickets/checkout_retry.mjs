// Safe retry of an unpaid T.O.F.T.U. checkout. Ownership is an HMAC resume token
// for one order + Stripe session. Email and IP never prove a checkout is "mine".
// No schema change: the token is derived from STRIPE_SECRET_KEY, already on this function.

export const RESUME_PREFIX = "toftu-checkout-resume:v1:";
export const REPLACE_PREFIX = "replaced:";
export const REPLACING_PREFIX = "replacing:";
export const REPLACE_STALE_MS = 45_000;
export const MAX_RESUME = 32;
export const MAX_CHAIN = 8;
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
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const s = typeof item.s === "string" ? item.s.trim() : "";
    const t = typeof item.t === "string" ? item.t.trim().toLowerCase() : "";
    if (!SESSION_RE.test(s) || !/^[0-9a-f]{64}$/.test(t)) continue;
    if (out.some((x) => x.s === s)) continue;
    out.push({ s, t });
  }
  return out;
}

/** @returns {Promise<string | null>} */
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
  const pi = piStatus(session);
  return !!(pi && (pi.status === "succeeded" || pi.status === "requires_capture"));
}

// requires_action / requires_confirmation are not "processing": the session is still open
// and can be expired so the buyer can retry after backing out of bank authentication.
export function sessionIsProcessing(order, session) {
  if (sessionIsPaid(order, session)) return false;
  if (!session) return false;
  const pi = piStatus(session);
  if (pi && pi.status === "processing") return true;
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

async function readSession(order, deps) {
  if (!order || !order.stripe_session_id) return { session: null, error: false };
  try {
    const session = await hydrateSession(await deps.getSession(order.stripe_session_id), deps);
    return { session, error: !session };
  } catch {
    return { session: null, error: true };
  }
}

// Follow replaced: pointers. Detect paid/processing anywhere on the chain.
// Reuse a still-open replacement. Allow a new checkout only after earlier sessions cannot be paid.
async function followReplacementChain(startOrder, eventId, secret, deps) {
  let order = startOrder;
  const seen = new Set([startOrder.id]);
  for (let i = 0; i < MAX_CHAIN; i++) {
    const nextId = replacementId(order);
    if (!nextId) return { kind: "continue" };
    if (seen.has(nextId)) return { kind: "continue" };
    seen.add(nextId);
    const next = await deps.getOrderById(nextId);
    if (!next || next.event_id !== eventId) return { kind: "continue" };

    if (next.status === "paid" || next.status === "comp") {
      return { kind: "paid", session_id: next.stripe_session_id || startOrder.stripe_session_id };
    }
    // A refunded order can still look paid in Stripe. Skip that session and keep following replacements.
    if (next.status === "refunded") {
      if (replacementId(next)) { order = next; continue; }
      return { kind: "continue" };
    }
    if (next.status === "pending" && !next.stripe_session_id) return { kind: "busy" };

    if (next.stripe_session_id) {
      const { session, error } = await readSession(next, deps);
      if (error || !session) return { kind: "busy" };
      if (sessionIsPaid(next, session)) return { kind: "paid", session_id: next.stripe_session_id };
      if (sessionIsProcessing(next, session)) return { kind: "processing", session_id: next.stripe_session_id };
      if (session.status === "complete") {
        return { kind: session.payment_status === "paid" ? "paid" : "processing", session_id: next.stripe_session_id };
      }
      if (next.status === "pending" && session.status === "open" && session.client_secret) {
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
      if (session.status === "open") {
        const expired = await expireOpenSession(next.stripe_session_id, deps);
        if (expired.kind === "paid") return { kind: "paid", session_id: next.stripe_session_id };
        if (expired.kind === "processing") return { kind: "processing", session_id: next.stripe_session_id };
        if (expired.kind !== "expired") return { kind: "busy" };
      } else if (session.status !== "expired") {
        return { kind: "busy" };
      }
      if (next.status === "pending") {
        await deps.releaseHold(next.id, replacingStamp());
      }
    }

    if (replacementId(next)) { order = next; continue; }
    return { kind: "continue" };
  }
  return { kind: "continue" };
}

async function sessionsLeadingToPaid(owned, paidSessionId, eventId, deps) {
  const drop = new Set();
  if (paidSessionId) drop.add(paidSessionId);
  for (const order of owned) {
    if (!order.stripe_session_id) continue;
    if (order.stripe_session_id === paidSessionId) {
      drop.add(order.stripe_session_id);
      continue;
    }
    const path = [order.stripe_session_id];
    let cur = order;
    const seen = new Set([order.id]);
    let reached = order.status === "paid" || order.status === "comp";
    for (let i = 0; i < MAX_CHAIN && !reached; i++) {
      const nextId = replacementId(cur);
      if (!nextId || seen.has(nextId)) break;
      seen.add(nextId);
      const next = await deps.getOrderById(nextId);
      if (!next || next.event_id !== eventId) break;
      if (next.stripe_session_id) path.push(next.stripe_session_id);
      if (next.stripe_session_id === paidSessionId || next.status === "paid" || next.status === "comp") reached = true;
      cur = next;
    }
    if (reached) path.forEach((id) => drop.add(id));
  }
  return [...drop];
}

async function paidSettle(owned, sessionId, eventId, deps, claimed = []) {
  return {
    kind: "paid",
    session_id: sessionId,
    claimed,
    drop_sessions: await sessionsLeadingToPaid(owned, sessionId, eventId, deps),
  };
}

async function chainLeadsToSession(order, sessionId, eventId, deps) {
  if (!order || !sessionId) return false;
  if (order.stripe_session_id === sessionId) return true;
  let cur = order;
  const seen = new Set([order.id]);
  for (let i = 0; i < MAX_CHAIN; i++) {
    const nextId = replacementId(cur);
    if (!nextId || seen.has(nextId)) return false;
    seen.add(nextId);
    const next = await deps.getOrderById(nextId);
    if (!next || next.event_id !== eventId) return false;
    if (next.stripe_session_id === sessionId) return true;
    cur = next;
  }
  return false;
}

// Expire one owned unpaid checkout and any later open replacement, except the checkout being reused.
async function expireOtherOwned(order, reuseSessionId, eventId, secret, deps, now, claimed) {
  if (await chainLeadsToSession(order, reuseSessionId, eventId, deps)) return { kind: "keep" };
  if (order.status === "refunded") return { kind: "keep" };

  let cur = order;
  const seen = new Set();
  for (let i = 0; i < MAX_CHAIN; i++) {
    if (!cur || seen.has(cur.id)) break;
    seen.add(cur.id);
    if (cur.status === "paid" || cur.status === "comp") return { kind: "paid", session_id: cur.stripe_session_id };
    if (cur.status === "refunded") {
      const nextId = replacementId(cur);
      if (!nextId) return { kind: "keep" };
      cur = await deps.getOrderById(nextId);
      continue;
    }
    if (cur.stripe_session_id && cur.stripe_session_id !== reuseSessionId && (cur.status === "pending" || cur.status === "expired")) {
      const { session, error } = await readSession(cur, deps);
      if (error || !session) return { kind: "fallback" };
      if (sessionIsPaid(cur, session)) return { kind: "paid", session_id: cur.stripe_session_id };
      if (sessionIsProcessing(cur, session)) return { kind: "processing", session_id: cur.stripe_session_id };
      if (session.status === "open") {
        const expired = await expireOpenSession(cur.stripe_session_id, deps);
        if (expired.kind === "paid") return { kind: "paid", session_id: cur.stripe_session_id };
        if (expired.kind === "processing") return { kind: "processing", session_id: cur.stripe_session_id };
        if (expired.kind !== "expired") return { kind: "fallback" };
      } else if (session.status !== "expired" && session.status !== "complete") {
        return { kind: "fallback" };
      }
      if (cur.status === "pending") {
        const stamp = replacingStamp(now);
        const released = await deps.releaseHold(cur.id, stamp);
        if (released) claimed.push({ id: cur.id, stamp });
        else {
          const latest = await deps.getOrderById(cur.id);
          if (latest && (latest.status === "paid" || latest.status === "comp")) return { kind: "paid", session_id: latest.stripe_session_id };
          if (latest && latest.status === "pending") return { kind: "fallback" };
        }
      }
    }
    const nextId = replacementId(cur);
    if (!nextId) return { kind: "done" };
    const next = await deps.getOrderById(nextId);
    if (!next || next.event_id !== eventId) return { kind: "done" };
    cur = next;
  }
  return { kind: "done" };
}

async function settleExpiredOwned(order, eventId, secret, deps, now) {
  const followed = await followReplacementChain(order, eventId, secret, deps);
  if (followed.kind !== "continue") return followed;

  const started = replacingAt(order);
  if (started == null) return { kind: "continue" };
  if (now - started < REPLACE_STALE_MS) return { kind: "busy" };

  const stamp = replacingStamp(now);
  const taken = await deps.takeOverReplace(order.id, order.stripe_payment_intent, stamp);
  return taken ? { kind: "claimed", id: order.id, stamp } : { kind: "busy" };
}

/**
 * @typedef {{ id: string, stamp: string }} Claim
 * @typedef {{ kind: "continue", claimed: Claim[], drop_sessions?: string[] }
 *   | { kind: "fallback", claimed: Claim[] }
 *   | { kind: "busy", claimed: Claim[] }
 *   | { kind: "paid", session_id: string | null, claimed: Claim[], drop_sessions?: string[] }
 *   | { kind: "processing", session_id: string | null, claimed: Claim[] }
 *   | { kind: "reuse", client_secret: string, session_id: string, resume: string, order_id: string, claimed: Claim[], drop_sessions?: string[] }
 * } SettleResult
 */

/**
 * @param {{ tokens: unknown, eventId: string, secret: string, deps: Record<string, Function>, now?: number }} args
 * @returns {Promise<SettleResult>}
 */
export async function settleOwnedCheckouts({ tokens, eventId, secret, deps, now = Date.now() }) {
  if (Array.isArray(tokens) && tokens.length > MAX_RESUME) return { kind: "fallback", claimed: [] };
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
      return paidSettle(owned, order.stripe_session_id, eventId, deps);
    }
    // Refunded orders stay refunded even though Stripe still reports the session as paid.
    if (order.status !== "refunded" && order.stripe_session_id) {
      const { session, error } = await readSession(order, deps);
      if (!error && session) {
        if (sessionIsPaid(order, session)) return paidSettle(owned, order.stripe_session_id, eventId, deps);
        if (sessionIsProcessing(order, session)) return { kind: "processing", session_id: order.stripe_session_id, claimed: [] };
      }
    }
    const followed = await followReplacementChain(order, eventId, secret, deps);
    if (followed.kind === "paid") return paidSettle(owned, followed.session_id, eventId, deps);
    if (followed.kind === "processing" || followed.kind === "busy") {
      return { ...followed, claimed: [] };
    }
  }

  let reuse = null;
  for (const order of owned) {
    const followed = await followReplacementChain(order, eventId, secret, deps);
    if (followed.kind === "paid") return paidSettle(owned, followed.session_id, eventId, deps);
    if (followed.kind === "processing" || followed.kind === "busy") return { ...followed, claimed: [] };
    if (followed.kind === "reuse" && (!reuse || followed.session_id > reuse.session_id)) reuse = followed;
  }
  if (reuse) {
    const claimed = [];
    for (const order of owned) {
      const other = await expireOtherOwned(order, reuse.session_id, eventId, secret, deps, now, claimed);
      if (other.kind === "paid") return paidSettle(owned, other.session_id, eventId, deps, claimed);
      if (other.kind === "processing") return { kind: "processing", session_id: other.session_id, claimed };
      if (other.kind === "fallback") return { kind: "fallback", claimed };
    }
    const drop_sessions = [];
    for (const o of owned) {
      if (!o.stripe_session_id || o.stripe_session_id === reuse.session_id) continue;
      if (await chainLeadsToSession(o, reuse.session_id, eventId, deps)) { drop_sessions.push(o.stripe_session_id); continue; }
      const live = await deps.getOrderBySession(o.stripe_session_id);
      if (live && live.status === "pending") continue;
      drop_sessions.push(o.stripe_session_id);
    }
    return { ...reuse, claimed, drop_sessions };
  }

  const claimed = [];
  for (const order of owned) {
    if (order.status === "refunded") continue;
    if (order.status === "expired") {
      const settled = await settleExpiredOwned(order, eventId, secret, deps, now);
      if (settled.kind === "claimed") { claimed.push({ id: settled.id, stamp: settled.stamp }); continue; }
      if (settled.kind === "paid") return paidSettle(owned, settled.session_id, eventId, deps, claimed);
      if (settled.kind !== "continue") return { ...settled, claimed };
      continue;
    }
    if (order.status !== "pending") continue;
    if (!order.stripe_session_id) return { kind: "fallback", claimed };

    let session;
    try { session = await hydrateSession(await deps.getSession(order.stripe_session_id), deps); }
    catch { return { kind: "fallback", claimed }; }
    if (!session) return { kind: "fallback", claimed };

    if (sessionIsPaid(order, session)) return paidSettle(owned, order.stripe_session_id, eventId, deps, claimed);
    if (sessionIsProcessing(order, session)) return { kind: "processing", session_id: order.stripe_session_id, claimed };

    const expired = session.status === "expired"
      ? { kind: "expired", session }
      : await expireOpenSession(order.stripe_session_id, deps);
    if (expired.kind === "paid") return paidSettle(owned, order.stripe_session_id, eventId, deps, claimed);
    if (expired.kind === "processing") return { kind: "processing", session_id: order.stripe_session_id, claimed };
    if (expired.kind !== "expired") return { kind: "fallback", claimed };

    const stamp = replacingStamp(now);
    const released = await deps.releaseHold(order.id, stamp);
    if (released) claimed.push({ id: order.id, stamp });
    else {
      const latest = await deps.getOrderById(order.id);
      if (!latest) return { kind: "fallback", claimed };
      if (latest.status === "paid" || latest.status === "comp") {
        return paidSettle(owned, latest.stripe_session_id, eventId, deps, claimed);
      }
      if (latest.status === "pending") return { kind: "fallback", claimed };
      // Webhook may have marked the order expired before releaseHold. That is not a conflict.
      const settled = await settleExpiredOwned(latest, eventId, secret, deps, now);
      if (settled.kind === "claimed") { claimed.push({ id: settled.id, stamp: settled.stamp }); continue; }
      if (settled.kind === "paid") return paidSettle(owned, settled.session_id, eventId, deps, claimed);
      if (settled.kind !== "continue") return { ...settled, claimed };
      continue;
    }
  }

  const drop_sessions = [];
  for (const c of claimed) {
    const order = await deps.getOrderById(c.id);
    if (order && order.stripe_session_id) drop_sessions.push(order.stripe_session_id);
  }
  for (const order of owned) {
    if (!order.stripe_session_id || drop_sessions.includes(order.stripe_session_id)) continue;
    if (order.status === "expired" || order.status === "refunded") drop_sessions.push(order.stripe_session_id);
  }
  return { kind: "continue", claimed, drop_sessions };
}

/** @param {Claim[]} claimed */
export async function noteReplacements(claimed, newOrderId, deps) {
  if (!claimed || !claimed.length || !ORDER_RE.test(newOrderId)) return;
  for (const c of claimed) await deps.markReplaced(c.id, newOrderId, c.stamp);
}

/** @param {Claim[]} claimed */
export async function clearOwnClaims(claimed, deps) {
  if (!claimed || !claimed.length || !deps.clearOwnMarker) return;
  for (const c of claimed) await deps.clearOwnMarker(c.id, c.stamp);
}
