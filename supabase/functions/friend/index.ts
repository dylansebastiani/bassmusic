// Send to a friend: a buyer hands an extra ticket to someone else, who claims it with a name and email.
// The rules live in the database (migration 0068), so two taps at once, or a tap and a door scan, can't both win.
//   GET  ?a=state&t=ticket    for the ticket page: can this one be handed over, is a link already out, or where did it go
//   POST {a:"start", t}       open (or get back) the claim link
//   POST {a:"email", t, to}   email that link to the friend
//   POST {a:"cancel", t}      take the link back, while nobody has claimed it
//   GET  ?a=claim&k=link      what the friend sees before claiming
//   POST {a:"claim", k, name, email}   the ticket becomes theirs: new QR code, and the old one stops working
//   POST ?a=run (x-runner-secret)      retry ticket emails, and send the address once it drops
// Checkout, payments and the door scanner aren't involved.
import { db, setting } from "../_shared/db.ts";
import { json, err, preflight, EMAIL_RE, clean, ipHash, sha256 } from "../_shared/util.ts";
import { SITE_URL, CONFIG } from "../_shared/config.ts";
import { brevo } from "../_shared/email/brevo.ts";
import { sameSecret } from "../_shared/client_ip.mjs";
import { renderTicketEmail, renderLocationEmail } from "../_shared/ticket_email.ts";
import { ticketsPdf, b64, doorsText, heldBack, leadFor, TICKET_PAGE, QR_URL } from "../_shared/send.ts";
import { renderInvite } from "./invite.mjs";

const TOKEN = /^[0-9a-f]{48}$/, NOSTORE = { "Cache-Control": "no-store" };
const CLAIM_PAGE = (link: string) => `${SITE_URL}/friend.html?k=${link}`;
const first = (s: unknown) => String(s ?? "").trim().split(/\s+/)[0] || null;
const WHY: Record<string, string> = {
  gone: "That link doesn't work anymore. Ask your friend to send it again.",
  off: "Sending tickets is paused right now. The original QR code still works at the door.",
  not_yours: "This ticket can't be sent.", claimed: "This ticket has already been claimed.",
  used: "This ticket was already scanned at the door, so it can't be sent.",
  over: "This show is over.", last: "Keep one ticket for yourself. This is the last one on your order.",
  same: "That's the email the tickets were bought with. Use your own.",
};
const FROM = () => Deno.env.get("TICKETS_FROM_NAME") || "T.O.F.T.U. Tickets";
const eventUrl = (slug: string) => `${SITE_URL}/${slug === "underground" ? "underground/" : "tickets.html?e=" + slug}`;

async function info(ticketId: string) {
  const { data: t } = await db.from("tickets").select("id,code,token,holder_name,type_id,order_id,event_id,status").eq("id", ticketId).maybeSingle();
  if (!t) return null;
  const [{ data: o }, { data: ev }, { data: ty }, { data: ns }] = await Promise.all([
    db.from("ticket_orders").select("name").eq("id", t.order_id).single(),
    db.from("events").select("slug,name,venue,address,age,location_secret,address_reveal_at").eq("id", t.event_id).single(),
    db.from("ticket_types").select("name,night_ids").eq("id", t.type_id).single(),
    db.from("ticket_nights").select("id,label,starts_at,ends_at").eq("event_id", t.event_id).order("sort"),
  ]);
  if (!o || !ev || !ty) return null;
  const nights = ns || [], mine = nights.filter((n) => (ty.night_ids || []).includes(n.id));
  return { t, ev, ty, nights, mine, from: first(o.name), labels: mine.map((n) => n.label).join(" + ") };
}

// The friend's own ticket email, in the show's ticket design, with just their ticket on it. Claimed in the row first, so
// two runs at once can't send it twice; let go again if the send fails.
async function sendFriendTicket(ticketId: string) {
  const { data: f } = await db.from("friend_tickets").update({ emailed_at: new Date().toISOString() }).eq("ticket_id", ticketId).not("claimed_at", "is", null).is("emailed_at", null).select("name,email").maybeSingle();
  if (!f?.email) return false;
  let ok = false;
  try {
    const x = await info(ticketId);
    if (x && x.t.status === "valid") {
      const { t, ev, ty, nights, mine } = x, one = mine.length === 1 ? mine[0] : null;
      const r = renderTicketEmail({
        comp: false, friendOf: x.from || "A friend", buyerName: f.name, eventName: ev.name, venue: ev.venue, address: ev.address, age: ev.age, revealText: heldBack(ev),
        nights: nights.map((n) => ({ label: n.label, doors: doorsText(n.starts_at, n.ends_at) })),
        tickets: [{ typeName: ty.name, nightIdx: mine.map((n) => nights.indexOf(n)), nightLabels: one ? (doorsText(one.starts_at, one.ends_at) || one.label) : x.labels,
          holder: t.holder_name, code: t.code, ticketUrl: TICKET_PAGE(t.token), qrUrl: QR_URL(t.token) }],
        subtotalCents: 0, discountCents: 0, feeCents: 0, totalCents: 0,
        contactEmail: CONFIG.contactEmail, mailingAddress: CONFIG.mailingAddress, siteUrl: SITE_URL, eventUrl: eventUrl(ev.slug),
      });
      let attachments: { name: string; content: string }[] | undefined;
      try { const pdf = await ticketsPdf(t.order_id, t.token); if (pdf) attachments = [{ name: `TOFTU-ticket-${t.code}.pdf`, content: b64(pdf) }]; }
      catch (e) { console.error("friend pdf failed", ticketId, (e as Error).message); }
      const s = await brevo.send({ to: { email: f.email, name: f.name }, subject: r.subject, html: r.html, text: r.text, tags: ["tickets"], attachments, fromName: FROM() });
      ok = s.ok;
      if (!s.ok) console.error("friend ticket email failed", ticketId, s.status, s.error);
      else if (ev.address) await db.from("friend_tickets").update({ location_sent_at: new Date().toISOString() }).eq("ticket_id", ticketId);
    }
  } catch (e) { console.error("friend ticket email failed", ticketId, (e as Error).message); }
  if (!ok) await db.from("friend_tickets").update({ emailed_at: null }).eq("ticket_id", ticketId);
  return ok;
}
async function sendFriendLocation(ticketId: string) {
  const { data: f } = await db.from("friend_tickets").update({ location_sent_at: new Date().toISOString() }).eq("ticket_id", ticketId).is("location_sent_at", null).select("name,email").maybeSingle();
  if (!f?.email) return false;
  let ok = false;
  try {
    const x = await info(ticketId);
    if (x?.ev.address && x.t.status === "valid") {
      const { data: n } = await db.from("events").select("reveal_note").eq("id", x.t.event_id).maybeSingle();
      const r = renderLocationEmail({ buyerName: f.name, eventName: x.ev.name, venue: x.ev.venue, address: x.ev.address, age: x.ev.age,
        nights: x.nights.map((n) => ({ label: n.label, doors: doorsText(n.starts_at, n.ends_at) })), contactEmail: CONFIG.contactEmail, siteUrl: SITE_URL,
        eventUrl: eventUrl(x.ev.slug), lead: leadFor(x.nights[0]?.starts_at), note: (n as { reveal_note?: string | null } | null)?.reveal_note || null });
      const s = await brevo.send({ to: { email: f.email, name: f.name }, subject: r.subject, html: r.html, text: r.text, tags: ["location"], fromName: FROM() });
      ok = s.ok;
      if (!s.ok) console.error("friend location email failed", ticketId, s.status, s.error);
    }
  } catch (e) { console.error("friend location email failed", ticketId, (e as Error).message); }
  if (!ok) await db.from("friend_tickets").update({ location_sent_at: null }).eq("ticket_id", ticketId);
  return ok;
}

Deno.serve(async (req) => {
  const pf = preflight(req); if (pf) return pf;
  const u = new URL(req.url), a = u.searchParams.get("a") || "";

  if (req.method === "POST" && a === "run") {
    const secret = await setting<string>("runner_secret", "");
    if (!secret || !sameSecret(req.headers.get("x-runner-secret") || "", secret)) return err("Not allowed", 401);
    const { data: due, error } = await db.rpc("friend_mail_due");
    if (error) return err(error.message, 500);
    let sent = 0, failed = 0;
    for (const f of (due || []) as { ticket_id: string; emailed_at: string | null }[]) {
      // A late ticket email already carries the address, so nobody gets both.
      (await (f.emailed_at ? sendFriendLocation(f.ticket_id) : sendFriendTicket(f.ticket_id))) ? sent++ : failed++;
    }
    return json({ sent, failed });
  }

  if (req.method === "GET" && a === "state") {
    const t = u.searchParams.get("t") || "";
    if (!TOKEN.test(t)) return err("Not found", 404);
    const { data: tk } = await db.from("tickets").select("id").eq("token", t).maybeSingle();
    if (!tk) {
      // The buyer's old link to a ticket a friend has claimed.
      const { data: f } = await db.from("friend_tickets").select("name").eq("old_token_hash", await sha256(t)).maybeSingle();
      return f ? json({ sent_to: first(f.name) }, 200, NOSTORE) : err("Not found", 404);
    }
    const [{ data: why }, { data: f }] = await Promise.all([
      db.rpc("friend_ticket_block", { p_ticket: tk.id }),
      db.from("friend_tickets").select("link,claimed_at").eq("ticket_id", tk.id).maybeSingle(),
    ]);
    // The new holder's own page asks this too: "claimed" just means no send option for them.
    return json({ can: !why, link: !why && f ? CLAIM_PAGE(f.link) : null }, 200, NOSTORE);
  }

  if (req.method === "GET" && a === "claim") {
    const k = u.searchParams.get("k") || "";
    if (!TOKEN.test(k)) return err(WHY.gone, 404);
    const { data: f } = await db.from("friend_tickets").select("ticket_id,claimed_at").eq("link", k).maybeSingle();
    if (!f) return err(WHY.gone, 404);
    if (f.claimed_at) return json({ claimed: true }, 200, NOSTORE);
    const { data: why } = await db.rpc("friend_ticket_block", { p_ticket: f.ticket_id });
    if (why) return err(WHY[why] || WHY.gone, 409);
    const x = await info(f.ticket_id);
    if (!x) return err(WHY.gone, 404);
    return json({ from: x.from, event: { slug: x.ev.slug, name: x.ev.name, age: x.ev.age }, type: x.ty.name, nights: x.mine.map((n) => ({ label: n.label, starts_at: n.starts_at })) }, 200, NOSTORE);
  }

  if (req.method !== "POST") return err("Not found", 404);
  let b: Record<string, unknown>; try { b = await req.json(); } catch { return err("Bad request"); }
  const { data: n } = await db.rpc("bump_rate_limit", { p_ip_hash: await ipHash(req, (await setting("ip_salt", "unset")) + "|friend") });
  if ((n ?? 0) > 20) return err("Too many tries. Wait a minute and try again.", 429);

  if (b.a === "claim") {
    const k = String(b.k || ""), name = (clean(b.name, 80) || "").replace(/\s+/g, " "), email = (clean(b.email, 254) || "").toLowerCase();
    if (!TOKEN.test(k)) return err(WHY.gone, 404);
    if (name.split(" ").length < 2) return err("Enter your full name (first and last).");
    if (!EMAIL_RE.test(email)) return err("Enter the email your ticket should go to.");
    const { data: r, error } = await db.rpc("friend_claim", { p_link: k, p_name: name, p_email: email });
    if (error || !r) { console.error("friend claim failed", error?.message); return err("Couldn't claim it. Try again.", 500); }
    if (r.error === "again") {
      // Same person tapping twice. Their ticket goes to their inbox, never back to whoever holds this link.
      const { data: f } = await db.from("friend_tickets").select("emailed_at").eq("ticket_id", r.ticket_id).maybeSingle();
      if (f && !f.emailed_at) await sendFriendTicket(r.ticket_id);
      return json({ again: true }, 200, NOSTORE);
    }
    if (r.error) return err(WHY[r.error] || WHY.gone, 409);
    const emailed = await sendFriendTicket(r.ticket_id);
    return json({ token: r.token, emailed }, 200, NOSTORE);
  }

  const t = String(b.t || "").toLowerCase();
  if (!TOKEN.test(t)) return err("Not found", 404);

  if (b.a === "cancel") {
    const { data: tk } = await db.from("tickets").select("id").eq("token", t).maybeSingle();
    if (!tk) return err("Too late, your friend already claimed it.", 409);
    const { data: gone, error } = await db.from("friend_tickets").delete().eq("ticket_id", tk.id).is("claimed_at", null).select("ticket_id");
    if (error) return err("Couldn't take it back. Try again.", 500);
    return json({ cancelled: !!gone?.length }, 200, NOSTORE);
  }

  if (b.a !== "start" && b.a !== "email") return err("Bad request");
  const to = (clean(b.to, 254) || "").toLowerCase();
  if (b.a === "email" && !EMAIL_RE.test(to)) return err("Check your friend's email address.");
  const { data: r, error } = await db.rpc("friend_start", { p_token: t });
  if (error || !r) { console.error("friend start failed", error?.message); return err("Couldn't make the link. Try again.", 500); }
  if (r.error) return err(WHY[r.error] || WHY.gone, 409);
  const url = CLAIM_PAGE(r.link);
  if (b.a === "start") return json({ link: url }, 200, NOSTORE);

  // Each ticket can email its link 3 times, so this can't be used to mail strangers.
  const { data: f } = await db.from("friend_tickets").select("ticket_id,invites").eq("link", r.link).maybeSingle();
  if (!f) return err(WHY.gone, 409);
  if (f.invites >= 3) return err("We've emailed this link 3 times already. Text it to them instead.", 429);
  const { data: got } = await db.from("friend_tickets").update({ invites: f.invites + 1 }).eq("ticket_id", f.ticket_id).eq("invites", f.invites).select("ticket_id").maybeSingle();
  const x = got ? await info(f.ticket_id) : null;
  if (!x) return err("Try that again.", 409);
  const m = renderInvite({ from: x.from, eventName: x.ev.name, typeName: x.ty.name, nights: x.labels, url, siteUrl: SITE_URL, contactEmail: CONFIG.contactEmail, mailingAddress: CONFIG.mailingAddress });
  const s = await brevo.send({ to: { email: to }, ...m, tags: ["friend-invite"], fromName: FROM() });
  if (!s.ok) { console.error("friend invite failed", s.status, s.error); return err("That email didn't go through. Text the link instead.", 502); }
  return json({ link: url, emailed: true }, 200, NOSTORE);
});
