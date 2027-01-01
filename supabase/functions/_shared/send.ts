// Shared by the webhook and door functions: turn an order into the branded ticket email and send it.
import { db } from "./db.ts";
import { SITE_URL, CONFIG } from "./config.ts";
import { brevo as provider } from "./email/brevo.ts";   // <- swap provider here
import { renderTicketEmail, renderLocationEmail } from "./ticket_email.ts";
import { claimedTickets, friendTicketsOn } from "./friend.ts";
import { renderTicketPdf, type PdfTicket } from "./ticket_pdf.ts";
import { addressHeld } from "../checkout/reveal.mjs";
import { staffJob } from "./staff.mjs";
import { renderStaffEmail } from "./staff_email.ts";
import { renderStaffPdf } from "./staff_pdf.ts";

export const FN_URL = (Deno.env.get("SUPABASE_URL") || "https://hxfuelulxsituzcgsvhg.supabase.co") + "/functions/v1";
export const TICKET_PAGE = (token: string) => `${SITE_URL}/ticket.html?t=${token}`;
export const QR_URL = (token: string) => `${FN_URL}/tickets?a=qr&t=${token}`;

export const doorsText = (starts: string | null, ends: string | null) => {
  if (!starts) return null;
  const t = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }).replace(":00", "");
  return "Doors " + t(starts) + (ends ? " – " + t(ends) : "");
};

// "Fri Jan 1 at 12 PM" (Chicago time): when a held-back secret address drops.
export const revealLabel = (iso: string | null | undefined) => {
  if (!iso) return null;
  const d = new Date(iso), o = { timeZone: "America/Chicago" } as const;
  const day = d.toLocaleDateString("en-US", { ...o, weekday: "short", month: "short", day: "numeric" }).replace(",", "");
  return day + " at " + d.toLocaleTimeString("en-US", { ...o, hour: "numeric", minute: "2-digit" }).replace(":00", "");
};
// Until the reveal time passes, the address stays off tickets and emails (events.address is empty then).
export const heldBack = (ev: { address: string | null; location_secret?: boolean; address_reveal_at?: string | null }) =>
  !ev.address && !!ev.location_secret && !!ev.address_reveal_at ? revealLabel(ev.address_reveal_at) : null;
// Artists get the address right away, with a note that it stays secret until the reveal.
type Ev = { address: string | null; venue: string | null; location_secret?: boolean; address_reveal_at?: string | null; address_full?: string | null; venue_full?: string | null };
export function artistLocation(ev: Ev) {
  const until = heldBack(ev);
  return until && ev.address_full
    ? { address: ev.address_full, venue: ev.venue_full || ev.venue, revealText: null, secretUntil: until }
    : { address: ev.address, venue: ev.venue, revealText: until, secretUntil: null };
}

export const orderRef = (id: string) => "TOFTU-" + id.replace(/-/g, "").slice(0, 4).toUpperCase();
export function b64(bytes: Uint8Array) {
  let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// ---- staff passes: their own email and PDF, for any show. Nothing else goes through here. ----
type StaffOrder = { id: string; event_id: string; status: string; comp_list: string | null; artist_invite_id: string | null; email: string; name: string | null };
async function staffPass(o: Pick<StaffOrder, "id" | "event_id" | "status" | "comp_list" | "artist_invite_id">) {
  const [{ data: ev }, { data: t }, { data: types }, { data: nights }] = await Promise.all([
    db.from("events").select("slug,name,venue,address,age,location_secret,address_reveal_at").eq("id", o.event_id).single(),
    db.from("tickets").select("code,token,type_id,holder_name").eq("order_id", o.id).eq("status", "valid").limit(1).maybeSingle(),
    db.from("ticket_types").select("id,name,night_ids").eq("event_id", o.event_id),
    db.from("ticket_nights").select("id,label,starts_at,ends_at").eq("event_id", o.event_id).order("sort"),
  ]);
  if (!ev || !t) return null;
  const ty = types?.find((x) => x.id === t.type_id);
  // Same rule as the checkout's ticket page: a secret address stays off until its reveal time, even if it's filled in.
  const held = addressHeld(ev), until = held ? revealLabel(ev.address_reveal_at) : null;
  return { job: staffJob(o) || "", name: t.holder_name, eventName: ev.name, toftu: ev.slug === "underground", typeName: ty?.name || "Ticket",
    nights: (nights || []).filter((n) => (ty?.night_ids || []).includes(n.id)).map((n) => ({ label: n.label, doors: doorsText(n.starts_at, n.ends_at) })),
    venue: held && ev.slug !== "underground" ? null : ev.venue, address: held ? null : ev.address, revealText: until, age: ev.age,
    code: t.code, token: t.token, ticketUrl: TICKET_PAGE(t.token), siteUrl: SITE_URL };
}
async function sendStaffPass(o: StaffOrder) {
  const s = await staffPass(o);
  if (!s) return false;
  const r = renderStaffEmail({ ...s, qrUrl: QR_URL(s.token), contactEmail: CONFIG.contactEmail, mailingAddress: CONFIG.mailingAddress });
  let attachments: { name: string; content: string }[] | undefined;
  try { attachments = [{ name: `staff-pass-${s.code}.pdf`, content: b64(await renderStaffPdf(s)) }]; }
  catch (e) { console.error("staff pdf failed", o.id, (e as Error).message); }
  const res = await provider.send({ to: { email: o.email, name: o.name }, subject: r.subject, html: r.html, text: r.text, tags: ["tickets"], attachments,
    fromName: s.toftu ? Deno.env.get("TICKETS_FROM_NAME") || "T.O.F.T.U. Tickets" : s.eventName });
  if (res.ok) await db.from("ticket_orders").update({ emailed_at: new Date().toISOString() }).eq("id", o.id);
  else console.error("staff email failed", o.id, res.error);
  return res.ok;
}

// PDF tickets for any set of tickets from one order (the email attaches all of them; the ticket page asks for one).
export async function ticketsPdf(orderId: string, onlyToken?: string) {
  const { data: o } = await db.from("ticket_orders").select("id,event_id,status,comp_list,artist_invite_id").eq("id", orderId).maybeSingle();
  if (!o) return null;
  if (staffJob(o) !== null) { const s = await staffPass(o); return s && (!onlyToken || s.token === onlyToken) ? await renderStaffPdf(s) : null; }
  const [{ data: ev }, { data: tix }, { data: types }, { data: nights }, gone] = await Promise.all([
    db.from("events").select("name,venue,address,age,location_secret,address_reveal_at,address_full,venue_full").eq("id", o.event_id).single(),
    db.from("tickets").select("id,code,token,type_id,holder_name,tier,is_comp").eq("order_id", o.id).eq("status", "valid").order("created_at"),
    db.from("ticket_types").select("id,slug,name,night_ids").eq("event_id", o.event_id),
    db.from("ticket_nights").select("id,label,starts_at,ends_at").eq("event_id", o.event_id).order("sort"),
    onlyToken ? new Set<string>() : claimedTickets([o.id]),   // the buyer's PDF leaves out tickets a friend has claimed
  ]);
  if (!ev || !tix?.length) return null;
  const ns = nights || [];
  const list = onlyToken ? tix.filter((t) => t.token === onlyToken) : tix.filter((t) => !gone.has(t.id));
  if (!list.length) return null;
  const tickets: PdfTicket[] = list.map((t) => {
    const ty = types?.find((x) => x.id === t.type_id);
    const idx = (ty?.night_ids || []).map((id: string) => ns.findIndex((n) => n.id === id)).filter((i: number) => i >= 0);
    const one = idx.length === 1 ? ns[idx[0]] : null;
    return { typeName: ty?.name || "Ticket", nightIdx: idx, nightLabels: idx.map((i: number) => ns[i].label).join(" + "),
      doors: one ? doorsText(one.starts_at, one.ends_at) : (ns[0] ? doorsText(ns[0].starts_at, ns[0].ends_at) + " both nights" : null),
      holder: t.holder_name, code: t.code, tier: t.tier, ticketUrl: TICKET_PAGE(t.token), comp: t.is_comp, artist: ty?.slug === "artist" };
  });
  // A PDF of nothing but artist passes carries the address early; any other ticket waits for the reveal.
  const loc = tickets.every((t) => t.artist) ? artistLocation(ev) : { address: ev.address, venue: ev.venue, revealText: heldBack(ev), secretUntil: null };
  return await renderTicketPdf({ eventName: ev.name, age: ev.age, orderRef: orderRef(o.id), tickets, siteUrl: SITE_URL, ...loc });
}

export async function sendTickets(orderId: string) {
  const { data: o } = await db.from("ticket_orders").select("id,event_id,email,name,status,subtotal_cents,discount_cents,fee_cents,total_cents,emailed_at,artist_invite_id,comp_list").eq("id", orderId).maybeSingle();
  if (!o || !o.email || o.emailed_at) return false;
  if (staffJob(o) !== null) return await sendStaffPass(o as StaffOrder);
  // An artist's own pass carries the link to their private guest-list page.
  // It greets them by their artist name, not their legal name.
  let artistUrl: string | null = null, greet = o.name;
  if (o.artist_invite_id) {
    const { data: inv } = await db.from("artist_invites").select("token,order_id,name").eq("id", o.artist_invite_id).maybeSingle();
    if (inv && inv.order_id === o.id) { artistUrl = `${SITE_URL}/artist.html?k=${inv.token}`; greet = inv.name; }
    else if (inv) {
      // A member of a duo/group: their own link to the same act page.
      const { data: m } = await db.from("artist_members").select("token").eq("order_id", o.id).is("revoked_at", null).maybeSingle();
      if (m) { artistUrl = `${SITE_URL}/artist.html?k=${m.token}`; greet = inv.name; }
    }
  }
  const [{ data: ev }, { data: all }, { data: types }, { data: nights }, gone] = await Promise.all([
    db.from("events").select("slug,name,venue,address,age,location_secret,address_reveal_at,address_full,venue_full").eq("id", o.event_id).single(),
    db.from("tickets").select("id,code,token,type_id,holder_name").eq("order_id", o.id).eq("status", "valid").order("created_at"),
    db.from("ticket_types").select("id,slug,name,night_ids").eq("event_id", o.event_id),
    db.from("ticket_nights").select("id,label,starts_at,ends_at").eq("event_id", o.event_id).order("sort"),
    claimedTickets([o.id]),
  ]);
  // A resend to the buyer never carries a ticket that a friend has claimed.
  const tix = (all || []).filter((t) => !gone.has(t.id));
  if (!ev || !tix.length) return false;
  // Every ticket after the first can be handed to a friend, on shows where that is switched on.
  const extras = o.status === "paid" && tix.length > 1 && await friendTicketsOn(ev.slug);
  const ns = nights || [];
  // Only an artist's own pass gets the address early.
  const loc = artistUrl ? artistLocation(ev) : { address: ev.address, venue: ev.venue, revealText: heldBack(ev), secretUntil: null };
  const r = renderTicketEmail({
    comp: o.status === "comp", finalSale: ev.slug === "underground", buyerName: greet, eventName: ev.name, age: ev.age, ...loc,
    nights: ns.map((n) => ({ label: n.label, doors: doorsText(n.starts_at, n.ends_at) })),
    tickets: tix.map((t, i) => {
      const ty = types?.find((x) => x.id === t.type_id);
      const idx = (ty?.night_ids || []).map((id: string) => ns.findIndex((n) => n.id === id)).filter((i: number) => i >= 0);
      const one = idx.length === 1 ? ns[idx[0]] : null;
      return { typeName: ty?.name || "Ticket", nightIdx: idx,
        nightLabels: one ? (doorsText(one.starts_at, one.ends_at) || one.label) : idx.map((i: number) => ns[i].label).join(" + "),
        holder: t.holder_name, code: t.code, ticketUrl: TICKET_PAGE(t.token), qrUrl: QR_URL(t.token), artist: ty?.slug === "artist",
        sendUrl: extras && i > 0 ? TICKET_PAGE(t.token) + "&send=1" : null };
    }),
    subtotalCents: o.subtotal_cents, discountCents: o.discount_cents, feeCents: o.fee_cents, totalCents: o.total_cents,
    contactEmail: CONFIG.contactEmail, mailingAddress: CONFIG.mailingAddress, siteUrl: SITE_URL, eventUrl: `${SITE_URL}/${ev.slug === "underground" ? "underground/" : "tickets.html?e=" + ev.slug}`, artistUrl,
  });
  // The PDF rides along when it builds; if it doesn't, the email still goes (the QR codes are in it either way).
  let attachments: { name: string; content: string }[] | undefined;
  try { const pdf = await ticketsPdf(o.id); if (pdf) attachments = [{ name: `${orderRef(o.id)}-tickets.pdf`, content: b64(pdf) }]; }
  catch (e) { console.error("ticket pdf failed", o.id, (e as Error).message); }
  const res = await provider.send({
    to: { email: o.email, name: o.name }, subject: r.subject, html: r.html, text: r.text, tags: ["tickets"], attachments,
    fromName: Deno.env.get("TICKETS_FROM_NAME") || "T.O.F.T.U. Tickets",
  });
  if (res.ok) await db.from("ticket_orders").update({ emailed_at: new Date().toISOString() }).eq("id", o.id);
  else console.error("ticket email failed", o.id, res.error);
  return res.ok;
}


// Reveal day: one email per order with the address, sent once (ticket_orders.location_sent_at).
// "Tonight", "Tomorrow night", "One week out", "3 days out": how far the first night is from now (Chicago days).
export const leadFor = (starts?: string | null) => {
  if (!starts) return null;
  const day = (d: Date) => new Date(d.toLocaleDateString("en-US", { timeZone: "America/Chicago" })).getTime();
  const n = Math.round((day(new Date(starts)) - day(new Date())) / 86400000);
  return n <= 0 ? "Tonight" : n === 1 ? "Tomorrow night" : n === 7 ? "One week out" : n + " days out";
};
export async function sendLocation(orderId: string) {
  const { data: o } = await db.from("ticket_orders").select("id,event_id,email,name,status,location_sent_at").eq("id", orderId).maybeSingle();
  if (!o || !o.email || o.location_sent_at || !["paid", "comp"].includes(o.status)) return false;
  const [{ data: ev }, { data: nights }, { count }] = await Promise.all([
    db.from("events").select("slug,name,venue,address,age,reveal_note").eq("id", o.event_id).single(),
    db.from("ticket_nights").select("label,starts_at,ends_at").eq("event_id", o.event_id).order("sort"),
    db.from("tickets").select("id", { count: "exact", head: true }).eq("order_id", o.id).eq("status", "valid"),
  ]);
  if (!ev?.address || !count) return false;
  const r = renderLocationEmail({
    buyerName: o.name, eventName: ev.name, venue: ev.venue, address: ev.address, age: ev.age,
    nights: (nights || []).map((n) => ({ label: n.label, doors: doorsText(n.starts_at, n.ends_at) })),
    contactEmail: CONFIG.contactEmail, siteUrl: SITE_URL,
    eventUrl: `${SITE_URL}/${ev.slug === "underground" ? "underground/" : "tickets.html?e=" + ev.slug}`,
    lead: leadFor(nights?.[0]?.starts_at), note: (ev as { reveal_note?: string | null }).reveal_note || null,
  });
  const res = await provider.send({ to: { email: o.email, name: o.name }, subject: r.subject, html: r.html, text: r.text, tags: ["location"],
    fromName: Deno.env.get("TICKETS_FROM_NAME") || "T.O.F.T.U. Tickets" });
  if (res.ok) await db.from("ticket_orders").update({ location_sent_at: new Date().toISOString() }).eq("id", o.id);
  else console.error("location email failed", o.id, res.error);
  return res.ok;
}
