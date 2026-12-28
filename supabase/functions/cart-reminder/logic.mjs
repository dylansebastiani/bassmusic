// Pure rules and the email for the abandoned-checkout reminder. No network and no database in here, so the
// tests can run every rule with fakes. index.ts supplies the real database and Brevo.
export const DAY_MS = 24 * 3600 * 1000;
export const MAX_ATTEMPTS = 3;
export const RETRY_AFTER_MS = 3600 * 1000;
export const SITE = "https://subduction.art";
export const REPLY_TO = "hello@subduction.art";
export const TOKEN_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export const norm = (e) => String(e || "").trim().toLowerCase();
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Dylan's own addresses (plus-tags included) and anything @example.com are tests, never real buyers.
export function isTestEmail(email) {
  const [user, host] = norm(email).split("@");
  if (!user || !host || host === "example.com") return true;
  return host === "gmail.com" && ["dylansebastiani", "dylansebastiani12"].includes(user.split("+")[0].replace(/\./g, ""));
}
// An order that is a test, a guest list entry, or too small to be a real purchase.
export function isTestOrder(order, types = {}) {
  if (isTestEmail(order.email) || order.comp_list || (order.total_cents ?? 0) <= 200) return true;
  return (order.items || []).some((it) => /test ticket|guest list/i.test(`${types[it.type_id]?.name || ""} ${it.name || ""}`));
}

export function inWindow(order, now, { lookbackDays = 14, minCreatedAt = null } = {}) {
  const age = now - new Date(order.created_at).getTime();
  if (!(age >= DAY_MS && age <= lookbackDays * DAY_MS)) return false;
  return !(minCreatedAt && new Date(order.created_at) < new Date(minCreatedAt));
}

export const firstName = (name) => {
  const f = String(name || "").trim().split(/\s+/)[0] || "";
  return f.includes("@") ? "" : f;
};
// "THIS ONE IS FOR THE UNDERGROUND" reads as shouting inside a sentence. A one-word name is left alone.
export const calmName = (n) => {
  const s = String(n || "").trim();
  return /\s/.test(s) && s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s(&/-])([a-z])/g, (_, a, b) => a + b.toUpperCase()) : s;
};
// "a Sat Jan 9 ticket", "2 Sat Jan 9 tickets", "a 2-Day Pass and 2 Fri Jan 8 tickets"
export function ticketWords(items, types = {}) {
  const parts = [];
  let count = 0, only = "";
  for (const it of items || []) {
    const n = types[it.type_id]?.name || it.name, q = Number(it.qty) || 0;
    if (!n || q < 1) continue;
    const noun = /(pass|ticket)$/i.test(n) ? n : n + " ticket";
    count += q; only = noun;
    parts.push(q === 1 ? `${/^(8|11|18|[aeio])/i.test(noun) ? "an" : "a"} ${noun}` : `${q} ${noun}${/pass$/i.test(noun) ? "es" : "s"}`);
  }
  const list = parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts.at(-1) : parts[0] || "tickets";
  return { list, one: count === 1, short: count === 1 ? only : "tickets" };
}

// The picture on top. One night: that night's flyer. More than one night: the whole show's art, never one day's flyer.
// nights: [{id, flyer_url}], showArt: art that covers every night, if the show has any.
export function pickArt(items, types, nights, showArt) {
  const ids = new Set((items || []).flatMap((it) => types[it.type_id]?.night_ids || []));
  const picked = nights.filter((n) => ids.has(n.id));
  return picked.length === 1 ? picked[0].flyer_url || showArt || null : showArt || null;
}
export const BOTH_NIGHTS_ART = { underground: SITE + "/assets/email/toftu-both-nights.jpg" };

// Words the email must never contain (the site's voice rules).
export const BANNED = [/—/, /–/, /;/, /\?/, /follow(ing)?[- ]?up/i];

const F = "font-family:Arial,Helvetica,sans-serif";
const BIG = "font-family:Impact,'Arial Narrow',sans-serif;font-weight:bold;text-transform:uppercase";

// Signed by Subduction on every show, never by a person (Dylan, Dec 28 2026).
export function renderReminder({ name, eventName, items, types, eventUrl, stopUrl, flyerUrl, address }) {
  const t = ticketWords(items, types), show = calmName(eventName);
  const subject = t.one ? `Your ${t.short} isn't locked in yet` : "Your tickets aren't locked in yet";
  const hi = firstName(name) ? `Hey ${firstName(name)},` : "Hey,";
  const what = `You picked out ${t.list} for ${show}, but the checkout never finished. Nothing was charged and nothing is on hold.`;
  const go = !t.one ? "Get my tickets" : /pass$/i.test(t.short) ? "Get my pass" : "Get my ticket";
  const still = "If you still want in, you can grab it here.".replace("it", t.one ? "it" : "them");
  const help = `If something went wrong at checkout, just reply to this email and we'll sort it out.`;
  const why = "You got this one reminder because you started a ticket checkout on subduction.art.";
  const foot = "Subduction" + (address ? ", " + address : "");
  const text = [hi, "", what, "", still, eventUrl, "", help, "", "Subduction", "", "--", why, "Stop these reminders: " + stopUrl, foot].join("\n");
  const p = (s, pad = "14px 24px 0") => `<tr><td align="center" style="padding:${pad};${F};font-size:16px;line-height:1.6;color:#cfc9c5">${esc(s)}</td></tr>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${esc(subject)}</title></head>
<body bgcolor="#000000" style="margin:0;padding:0;background:#000000">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#000000">Nothing was charged. You can still grab ${t.one ? "it" : "them"}.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#000000" style="background:#000000"><tr><td align="center" style="padding:28px 0 36px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px">
<tr><td align="center" style="padding:0 24px 22px"><img src="${SITE}/assets/mail-logo.png" width="40" height="40" alt="Subduction" style="display:block;border:0"></td></tr>
${/^https:\/\//.test(flyerUrl || "") ? `<tr><td align="center" style="padding:0 24px 26px"><a href="${esc(eventUrl)}"><img src="${esc(flyerUrl)}" width="300" alt="${esc(show)} flyer" style="display:block;width:100%;max-width:300px;height:auto;border:0"></a></td></tr>` : ""}
<tr><td align="center" style="padding:0 24px 8px;${BIG};font-size:36px;line-height:1.08;color:#f4f1ee">Your ${esc(t.short)} ${t.one ? "isn't" : "aren't"} <span style="color:#b6ff00">locked in&nbsp;yet</span></td></tr>
${p(hi)}${p(what)}${p(still)}
<tr><td style="padding:24px 24px 10px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="#b6ff00" style="background:#b6ff00"><a href="${esc(eventUrl)}" style="display:block;padding:17px 12px;${F};font-size:17px;font-weight:bold;color:#000000;text-decoration:none">${go}</a></td></tr></table></td></tr>
${p(help)}${p("Subduction", "14px 24px 30px")}
<tr><td align="center" style="padding:20px 24px 0;border-top:1px solid #2a2627;${F};font-size:12px;line-height:1.7;color:#9a9490">${esc(why)}<br><a href="${esc(stopUrl)}" style="color:#f4f1ee">Stop these reminders</a><br>${esc(foot)}</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html, text };
}

// What goes to Brevo's /smtp/email.
export function brevoBody(mail, { from, to, name, stopUrl }) {
  return {
    sender: { name: "Subduction", email: from }, replyTo: { email: REPLY_TO },
    to: [{ email: to, name: name || undefined }], subject: mail.subject, htmlContent: mail.html, textContent: mail.text,
    headers: { "List-Unsubscribe": `<${stopUrl}>, <mailto:${REPLY_TO}?subject=stop>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    tags: ["cart-reminder"],
  };
}

// One pass. deps, all async:
//   listOrders() expired and still-open orders | types() -> {id: {name, on_sale, night_ids}}
//   event(id) -> {name, slug, open, upcoming, flyer(items)} | null | available(items) -> any of them still for sale
//   blocked(email) unsubscribed or asked us to stop | alreadyBought(eventId, email) | reminded(eventId, email)
//   claim(eventId, email, orderId) -> stop token, or null if someone else has it
//   finish(eventId, email, "sent" | "failed" | "unknown", error) | release(eventId, email)
//   send(order, event, types, token) -> {ok, error, rateLimited, unknown}
// dryRun lists who is due and changes nothing. One bad order never stops the rest.
/** @param {any} deps @param {{now?: number, lookbackDays?: number, minCreatedAt?: string | null, limit?: number, dryRun?: boolean}} [opts] */
export async function runReminders(deps, { now = Date.now(), lookbackDays = 14, minCreatedAt = null, limit = 25, dryRun = false } = {}) {
  /** @type {{sent: number, failed: number, skipped: number, stopped: boolean, due: string[]}} */
  const out = { sent: 0, failed: 0, skipped: 0, stopped: false, due: [] };
  const types = await deps.types();
  // Only someone's newest try at a show counts, so a person who came back an hour ago is left alone for now.
  const latest = new Map();
  for (const o of await deps.listOrders()) {
    if (!o.email || isTestOrder(o, types)) continue;
    const key = o.event_id + "|" + norm(o.email), had = latest.get(key);
    if (!had || new Date(o.created_at) > new Date(had.created_at)) latest.set(key, o);
  }
  let tried = 0;
  for (const o of [...latest.values()].sort((a, b) => new Date(a.created_at) - new Date(b.created_at))) {
    if (tried >= limit) break;
    const email = norm(o.email);
    try {
      const ev = o.status === "expired" && inWindow(o, now, { lookbackDays, minCreatedAt }) ? await deps.event(o.event_id) : null;
      if (!ev?.open || !ev.upcoming || await deps.reminded(o.event_id, email) || await deps.blocked(email)
        || await deps.alreadyBought(o.event_id, email) || !(await deps.available(o.items || []))) { out.skipped++; continue; }
      if (dryRun) { out.due.push(o.id); continue; }
      const token = await deps.claim(o.event_id, email, o.id);
      if (!token) { out.skipped++; continue; }
      tried++;
      let r;
      try { r = await deps.send(o, ev, types, token); } catch (e) { r = { ok: false, unknown: true, error: String(e?.message || e) }; }
      if (r.ok) { out.sent++; await deps.finish(o.event_id, email, "sent", null); continue; }
      out.failed++;
      // Brevo is out of sends for now: nothing went out, so give the claim back and try on a later run.
      if (r.rateLimited) { await deps.release(o.event_id, email); out.stopped = true; break; }
      await deps.finish(o.event_id, email, r.unknown ? "unknown" : "failed", String(r.error || "send failed").slice(0, 300));
    } catch (e) { out.failed++; console.error("cart-reminder", o.id, String(e?.message || e)); }
  }
  return out;
}
