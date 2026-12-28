// Pure rules for the abandoned-checkout reminder. No network and no database in here, so the tests
// can run every rule with fakes. index.ts supplies the real database and Brevo.
export const DAY_MS = 24 * 3600 * 1000;
export const MAX_ATTEMPTS = 3;
export const RETRY_AFTER_MS = 3600 * 1000;
export const BLOCKED_EMAILS = ["setup-check@example.com", "dylan.sebastiani@gmail.com", "dylansebastiani12@gmail.com"];
export const SITE = "https://subduction.art";
export const MAILING = "802 South Morris Avenue, Bloomington, IL 61701";
export const REPLY_TO = "dylan@subduction.art";

export const norm = (e) => String(e || "").trim().toLowerCase();
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// An order that is a test, a guest list entry, or too small to be a real purchase.
export function isTestOrder(order, typeNames = {}) {
  if (BLOCKED_EMAILS.includes(norm(order.email))) return true;
  if ((order.total_cents ?? 0) <= 200) return true;
  if (order.comp_list) return true;
  for (const it of order.items || []) {
    const n = String(typeNames[it.type_id] || it.name || "");
    if (/test ticket|guest list/i.test(n)) return true;
  }
  return false;
}

// When the 24 hours start: the end of the hold if there is one, else the order time.
export const expiredAt = (o) => new Date(o.hold_until || o.created_at).getTime();

export function inWindow(order, now, { lookbackDays = 14, minCreatedAt = null } = {}) {
  const created = new Date(order.created_at).getTime();
  if (now - expiredAt(order) < DAY_MS) return false;
  if (now - created < DAY_MS) return false;
  if (now - created > lookbackDays * DAY_MS) return false;
  if (minCreatedAt && created < new Date(minCreatedAt).getTime()) return false;
  return true;
}

export const firstName = (name) => {
  const f = String(name || "").trim().split(/\s+/)[0] || "";
  return f && !f.includes("@") ? f : "";
};

// Words the email must never contain (Dylan's voice rules).
export const BANNED = [/—/, /–/, /;/, /\?/, /follow(ing)?[- ]?up/i];

export function ticketLine(order, typeNames = {}) {
  const names = [];
  for (const it of order.items || []) {
    const n = typeNames[it.type_id] || it.name;
    if (n) names.push((it.qty > 1 ? it.qty + " x " : "") + n);
  }
  return names.join(", ");
}

export function renderReminder({ name, eventName, ticket, eventUrl, unsubscribeUrl, unsubscribeText }) {
  const hi = firstName(name) ? `Hi ${firstName(name)},` : "Hi,";
  const grab = ticket ? `You started getting ${ticket} for ${eventName} and the checkout timed out before it finished.` : `You started getting tickets for ${eventName} and the checkout timed out before it finished.`;
  const lines = [hi, grab, "Nothing was charged. If you still want to come, your spot is one tap away.", "If you hit any trouble, just reply to this email and I will sort it out.", "Dylan"];
  const subject = `Still want to come to ${eventName}`;
  const text = [lines[0], "", lines[1], lines[2], "", eventUrl, "", lines[3], "", lines[4], "", "Subduction, " + MAILING, unsubscribeText + (unsubscribeUrl ? " " + unsubscribeUrl : "")].join("\n");
  const p = (s) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#E8DFF2">${esc(s)}</p>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="color-scheme" content="dark"><title>${esc(subject)}</title></head>
<body bgcolor="#000000" style="margin:0;padding:0;background:#000000;background-image:linear-gradient(#000000,#000000)">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#000000" style="background:#000000"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%">
<tr><td style="padding:0 0 24px;font-family:'Archivo Black','Arial Black',Arial,sans-serif;font-size:20px;letter-spacing:3px;color:#F2C14E">SUBDUCTION</td></tr>
<tr><td bgcolor="#0D0716" style="background:#0D0716;border:1px solid #2D1052;border-radius:12px;padding:28px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif">
${p(lines[0])}${p(lines[1])}${p(lines[2])}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr><td bgcolor="#FF5A1F" style="background:#FF5A1F;border-radius:8px"><a href="${esc(eventUrl)}" style="display:inline-block;padding:14px 26px;font-family:Arial,sans-serif;font-size:16px;font-weight:bold;color:#000000;text-decoration:none">Get my ticket</a></td></tr></table>
${p(lines[3])}${p(lines[4])}
</td></tr>
<tr><td style="padding:20px 4px 0;font-family:Arial,sans-serif;font-size:12px;line-height:1.6;color:#B5A1C8">Subduction, ${esc(MAILING)}<br>${esc(unsubscribeText)}${unsubscribeUrl ? ` <a href="${esc(unsubscribeUrl)}" style="color:#B5A1C8">Unsubscribe</a>` : ""}</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html, text };
}

// One pass. deps (all async): listOrders, typeNames, event(eventId) -> {name,slug,upcoming}, alreadyBought(eventId, email),
// subscriber(email) -> {unsubscribed, unsubscribe_token}|null, claim(eventId, email, orderId) -> bool, finish(eventId, email, ok, error),
// send(msg) -> {ok, error, rateLimited}. Never throws for one bad order.
export async function runReminders(deps, { now = Date.now(), lookbackDays = 14, minCreatedAt = null, limit = 25, unsubscribeBase = null } = {}) {
  const out = { sent: 0, failed: 0, skipped: 0, stopped: false };
  const orders = (await deps.listOrders()).filter((o) => o.status === "expired" && o.email);
  const seen = new Set();
  const typeNames = await deps.typeNames();
  let tried = 0;
  for (const o of orders.sort((a, b) => expiredAt(a) - expiredAt(b))) {
    if (tried >= limit) break;
    const email = norm(o.email), key = o.event_id + "|" + email;
    if (seen.has(key)) { out.skipped++; continue; }
    seen.add(key);
    try {
      if (!inWindow(o, now, { lookbackDays, minCreatedAt }) || isTestOrder(o, typeNames)) { out.skipped++; continue; }
      const ev = await deps.event(o.event_id);
      if (!ev || !ev.upcoming) { out.skipped++; continue; }
      const sub = await deps.subscriber(email);
      if (sub?.unsubscribed) { out.skipped++; continue; }
      if (await deps.alreadyBought(o.event_id, email)) { out.skipped++; continue; }
      if (!(await deps.claim(o.event_id, email, o.id))) { out.skipped++; continue; }
      tried++;
      const mail = renderReminder({
        name: o.name, eventName: ev.name, ticket: ticketLine(o, typeNames), eventUrl: `${SITE}/${ev.slug}`,
        unsubscribeUrl: sub?.unsubscribe_token && unsubscribeBase ? `${unsubscribeBase}/unsubscribe?u=${sub.unsubscribe_token}` : null,
        unsubscribeText: sub?.unsubscribe_token ? "You can stop these anytime." : "To stop emails like this, reply with the word stop.",
      });
      const r = await deps.send({ to: { email, name: firstName(o.name) || undefined }, ...mail, hasUnsubscribeLink: !!sub?.unsubscribe_token, unsubscribeToken: sub?.unsubscribe_token || null });
      if (r?.ok) { await deps.finish(o.event_id, email, true, null); out.sent++; }
      else {
        await deps.finish(o.event_id, email, false, String(r?.error || "send failed").slice(0, 300)); out.failed++;
        if (r?.rateLimited) { out.stopped = true; break; }
      }
    } catch (e) {
      out.failed++;
      try { await deps.finish(o.event_id, email, false, String(e?.message || e).slice(0, 300)); } catch { /* keep going */ }
    }
  }
  return out;
}
