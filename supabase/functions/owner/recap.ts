// Show recap: every useful number from one show, for the promoter. Aggregates only (no names, emails or phones).
//   GET  ?a=recap&e=slug        staff (x-admin-token)
//   GET  ?a=recap&t=token       the promoter's private link from the recap email. The token is the event id plus an
//                               HMAC of it keyed with a server-only secret, so it can't be guessed or changed.
//   POST {a:"recap-send", e}    staff: email the promoter that private link (not for the original account)
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.4";
import { brevo } from "../_shared/email/brevo.ts";
import { CONFIG, SITE_URL } from "../_shared/config.ts";

const TZ = "America/Chicago";
const SRC: Record<string, string> = { ig: "Instagram", tt: "TikTok", fb: "Facebook", show: "At a show", ref: "Friend link", dm: "DM", direct: "Direct", qr: "QR sticker", guestlist: "Guest list", ticket: "Bought a ticket", sc: "SoundCloud", go: "Artist links", artist: "Artist links" };
// Page view sources are a short code, a utm_source or a referring host. Fold them into names a promoter knows.
function srcName(v: string | null): string {
  const s = String(v || "direct").toLowerCase();
  if (SRC[s]) return SRC[s];
  if (/instagram|^ig\b/.test(s)) return "Instagram";
  if (/tiktok/.test(s)) return "TikTok";
  if (/facebook|fb\.|^fb/.test(s)) return "Facebook";
  if (/google/.test(s)) return "Google";
  if (/snapchat/.test(s)) return "Snapchat";
  if (/twitter|^x\.com|t\.co/.test(s)) return "X";
  if (/subduction/.test(s)) return "Subduction";
  return "Other";
}
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

async function hmac(text: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || ""), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("recap:" + text)));
  return btoa(String.fromCharCode(...sig)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "").slice(0, 32);
}
export async function recapToken(eventId: string) { return `${eventId}.${await hmac(eventId)}`; }
export async function eventFromToken(t: string): Promise<string | null> {
  const m = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{32})$/.exec(t || "");
  if (!m) return null;
  const want = await hmac(m[1]);
  let diff = 0; for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ m[2].charCodeAt(i);
  return diff === 0 ? m[1] : null;
}
const localDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
const localHM = (iso: string) => { const p = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso)); return [+(p.find((x) => x.type === "hour")!.value), +(p.find((x) => x.type === "minute")!.value)]; };

async function all<T>(q: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>, cap = 20000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < cap; from += 1000) {
    const { data, error } = await q(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function buildRecap(db: SupabaseClient, eventId: string) {
  const { data: ev } = await db.from("events").select("id,slug,name,starts_at,ends_at,venue,city,location_secret,company_id").eq("id", eventId).maybeSingle();
  if (!ev) return null;
  const { data: co } = ev.company_id ? await db.from("companies").select("id,name,contact_email,legacy_stripe").eq("id", ev.company_id).maybeSingle() : { data: null };
  const [{ data: types }, { data: nights }, { data: promos }, { data: invites }, { data: links }] = await Promise.all([
    db.from("ticket_types").select("id,slug,name,tiers,sort").eq("event_id", ev.id).order("sort"),
    db.from("ticket_nights").select("id,label,sort").eq("event_id", ev.id).order("sort"),
    db.from("promo_codes").select("id,code,label").eq("event_id", ev.id),
    db.from("artist_invites").select("id,name,sell_ref,sell_promo_id").eq("event_id", ev.id),
    db.from("track_links").select("tag,label").eq("event_id", ev.id),
  ]);
  type O = { id: string; status: string; email: string | null; subtotal_cents: number; discount_cents: number; total_cents: number; promo_id: string | null; ref: string | null; comp_list: string | null; artist_invite_id: string | null; paid_at: string | null; created_at: string };
  type Tk = { id: string; order_id: string; type_id: string; tier: string | null; is_comp: boolean; status: string };
  const [orders, tickets] = await Promise.all([
    all<O>((f, t) => db.from("ticket_orders").select("id,status,email,subtotal_cents,discount_cents,total_cents,promo_id,ref,comp_list,artist_invite_id,paid_at,created_at").eq("event_id", ev.id).in("status", ["paid", "refunded", "comp"]).order("created_at").range(f, t)),
    all<Tk>((f, t) => db.from("tickets").select("id,order_id,type_id,tier,is_comp,status").eq("event_id", ev.id).order("id").range(f, t), 50000),
  ]);
  const typeOf = new Map((types || []).map((t) => [t.id, t]));
  const isTest = (id: string) => typeOf.get(id)?.slug === "test";
  const valid = tickets.filter((t) => t.status === "valid" && !isTest(t.type_id));
  const perOrder: Record<string, number> = {};
  for (const t of valid) perOrder[t.order_id] = (perOrder[t.order_id] || 0) + 1;
  const paid = orders.filter((o) => o.status === "paid" && !o.comp_list && !o.artist_invite_id);
  const refunded = orders.filter((o) => o.status === "refunded");
  const face = (o: O) => (o.subtotal_cents || 0) - (o.discount_cents || 0);

  // Money and tickets
  const soldTix = valid.filter((t) => !t.is_comp);
  const sales = {
    tickets: soldTix.length, orders: paid.length,
    face_cents: paid.reduce((s, o) => s + face(o), 0), paid_cents: paid.reduce((s, o) => s + (o.total_cents || 0), 0),
    discount_cents: paid.reduce((s, o) => s + (o.discount_cents || 0), 0),
    refunds: refunded.length, refund_cents: refunded.reduce((s, o) => s + face(o), 0),
  };
  const byType = (types || []).filter((t) => t.slug !== "test" && t.slug !== "artist").map((t) => {
    const tiers = (Array.isArray(t.tiers) ? t.tiers : []) as { name: string; price_cents: number; qty: number }[];
    const mine = soldTix.filter((x) => x.type_id === t.id);
    return { name: t.name, sold: mine.length, cap: tiers.reduce((s, r) => s + (r.qty || 0), 0),
      tiers: tiers.map((r) => ({ name: r.name, price_cents: r.price_cents, qty: r.qty, sold: mine.filter((x) => x.tier === r.name).length })) };
  }).filter((t) => t.sold || t.cap);

  // Tickets per day, every day from the first sale to the show (empty days count as 0)
  const counts: Record<string, number> = {};
  for (const o of paid) { const k = localDay(o.paid_at || o.created_at); counts[k] = (counts[k] || 0) + (perOrder[o.id] || 0); }
  const keys = Object.keys(counts).sort(), byDay: { d: string; n: number }[] = [];
  if (keys.length) {
    const end = ev.starts_at ? [keys[keys.length - 1], localDay(ev.starts_at)].sort()[1] : keys[keys.length - 1];
    for (let d = new Date(keys[0] + "T12:00:00Z"); d.toISOString().slice(0, 10) <= end && byDay.length < 400; d = new Date(d.getTime() + 864e5)) {
      const k = d.toISOString().slice(0, 10); byDay.push({ d: k, n: counts[k] || 0 });
    }
  }

  // The door: who came, and when (first scan per ticket, in half hours, show time zone)
  const nightIds = (nights || []).map((n) => n.id);
  const scans = nightIds.length ? await all<{ ticket_id: string; scanned_at: string }>((f, t) => db.from("ticket_scans").select("ticket_id,scanned_at").in("night_id", nightIds).order("scanned_at").range(f, t), 50000) : [];
  const validIds = new Set(valid.map((t) => t.id)), first = new Map<string, string>();
  for (const s of scans) if (validIds.has(s.ticket_id) && !first.has(s.ticket_id)) first.set(s.ticket_id, s.scanned_at);
  // Bins run from noon to noon so a show that goes past midnight stays in order.
  const bins: Record<number, number> = {};
  for (const at of first.values()) { const [h, m] = localHM(at); const k = ((h + 12) % 24) * 2 + (m >= 30 ? 1 : 0); bins[k] = (bins[k] || 0) + 1; }
  const bk = Object.keys(bins).map(Number).sort((a, b) => a - b);
  const arrivals: { t: string; n: number }[] = [];
  if (bk.length) for (let k = bk[0]; k <= bk[bk.length - 1]; k++) { const h = (Math.floor(k / 2) + 12) % 24; arrivals.push({ t: String(h).padStart(2, "0") + ":" + (k % 2 ? "30" : "00"), n: bins[k] || 0 }); }
  const orderOf = new Map(orders.map((o) => [o.id, o]));
  const comps = { guest: 0, artist_pass: 0, artist_guest: 0 };
  for (const t of valid) {
    if (typeOf.get(t.type_id)?.slug === "artist") comps.artist_pass++;
    else if (t.is_comp && orderOf.get(t.order_id)?.artist_invite_id) comps.artist_guest++;
    else if (t.is_comp) comps.guest++;
  }

  // Who sold it: artist code or link, then promo codes, then flyer links, then the rest
  const credit: Record<string, { label: string; kind: string; tickets: number; revenue_cents: number }> = {};
  const add = (key: string, label: string, kind: string, o: O) => { const c = (credit[key] ||= { label, kind, tickets: 0, revenue_cents: 0 }); c.tickets += perOrder[o.id] || 0; c.revenue_cents += face(o); };
  for (const o of paid) {
    const ref = (o.ref || "").toLowerCase();
    const art = (invites || []).find((v) => v.sell_promo_id && o.promo_id === v.sell_promo_id) || (invites || []).find((v) => v.sell_ref && ref && ref === String(v.sell_ref).toLowerCase());
    if (art) { add("a" + art.id, art.name, "artist", o); continue; }
    const pr = o.promo_id ? (promos || []).find((p) => p.id === o.promo_id) : null;
    if (pr) { add("p" + pr.id, "Code " + pr.code, "code", o); continue; }
    const tl = ref ? (links || []).find((l) => String(l.tag || "").toLowerCase() === ref) : null;
    if (tl) { add("l" + tl.tag, tl.label || tl.tag, "link", o); continue; }
    add("direct", "Direct", "direct", o);
  }
  const creditList = Object.values(credit).filter((c) => c.tickets).sort((a, b) => (a.kind === "direct" ? 1 : 0) - (b.kind === "direct" ? 1 : 0) || b.tickets - a.tickets).slice(0, 9);

  // Page visits by source
  const views = await all<{ source: string | null }>((f, t) => db.from("page_views").select("source").eq("event_slug", ev.slug).range(f, t), 100000);
  const vs: Record<string, number> = {};
  for (const v of views) { const k = srcName(v.source); vs[k] = (vs[k] || 0) + 1; }
  const sources = Object.entries(vs).sort((a, b) => b[1] - a[1]).map(([label, n]) => ({ label, n }));
  const top = sources.slice(0, 5), rest = sources.slice(5).reduce((s, x) => s + x.n, 0);
  if (rest) top.push({ label: "Other", n: rest });

  // The crowd: ZIP codes and how buyers first found Subduction, new vs repeat, who joined at this show
  const emails = [...new Set(paid.map((o) => String(o.email || "").toLowerCase()).filter(Boolean))];
  const subs: { email: string; zip: string | null; source: string | null }[] = [];
  for (let i = 0; i < emails.length; i += 150) {
    const { data } = await db.from("subscribers").select("email,zip,source").in("email", emails.slice(i, i + 150));
    subs.push(...((data || []) as typeof subs));
  }
  const zc: Record<string, number> = {}, sc: Record<string, number> = {};
  for (const s of subs) {
    const z = String(s.zip || "").trim().slice(0, 5); if (/^\d{5}$/.test(z)) zc[z] = (zc[z] || 0) + 1;
    const k = srcName(s.source); sc[k] = (sc[k] || 0) + 1;
  }
  let repeat = 0;
  for (let i = 0; i < emails.length; i += 150) {
    const { data } = await db.from("ticket_orders").select("email").in("email", emails.slice(i, i + 150)).eq("status", "paid").neq("event_id", ev.id).lt("created_at", ev.starts_at || new Date().toISOString());
    repeat += new Set((data || []).map((r) => String(r.email).toLowerCase())).size;
  }
  const { count: joined } = await db.from("subscribers").select("id", { count: "exact", head: true }).eq("event_id", ev.id);
  const tops = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([label, n]) => ({ label, n }));

  return {
    show: { name: ev.name, slug: ev.slug, starts_at: ev.starts_at, venue: ev.location_secret ? null : ev.venue, city: ev.city, promoter: co?.name || "Subduction", nights: (nights || []).map((n) => ({ label: n.label })) },
    sales, by_type: byType, by_day: byDay,
    door: { tickets: valid.length, came: first.size, arrivals },
    comps, credit: creditList,
    traffic: { visits: views.length, sources: top },
    audience: { buyers: emails.length, repeat, new_people: Math.max(0, emails.length - repeat), joined_list: joined || 0, zips: tops(zc), found: tops(sc) },
    can_mail: !!(co && !co.legacy_stripe && co.contact_email),
  };
}

export async function sendRecap(db: SupabaseClient, slug: string, admin: { id: string; email: string }) {
  const { data: ev } = await db.from("events").select("id,slug,name,company_id,starts_at").eq("slug", slug).maybeSingle();
  if (!ev || !ev.company_id) return { error: "That show isn't here.", status: 404 };
  const { data: co } = await db.from("companies").select("name,contact_email,legacy_stripe").eq("id", ev.company_id).maybeSingle();
  if (!co || co.legacy_stripe || !co.contact_email) return { error: "This show has no promoter email to send to.", status: 409 };
  const hour = new Date(Date.now() - 3600e3).toISOString();
  const { count } = await db.from("engagement_events").select("id", { count: "exact", head: true }).eq("type", "staff:recap").eq("meta->>slug", slug).gte("created_at", hour);
  if ((count ?? 0) > 0) return { error: "The recap went to them in the last hour.", status: 429 };
  const link = `${SITE_URL}/recap.html#t=${await recapToken(ev.id)}`;
  const addr = String(CONFIG.mailingAddress || "").trim(), name = String(ev.name || "Your show");
  const F = "font-family:Arial,Helvetica,sans-serif";
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>${esc(name)} recap</title></head>
<body style="margin:0;background:#000000"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#000000"><tr><td align="center" style="padding:28px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
<tr><td style="${F};font-size:14px;font-weight:bold;letter-spacing:.08em;color:#F4F1EE;padding-bottom:22px">SUBDUCTION<span style="color:#B6FF00">/</span></td></tr>
<tr><td style="${F};font-size:28px;line-height:1.15;font-weight:bold;color:#F4F1EE">Your ${esc(name)} recap is ready</td></tr>
<tr><td style="${F};font-size:15px;line-height:1.6;color:#CFC9C5;padding-top:12px">Every number from the night: sales over time, each price step, who came and when, which artists and codes sold, where visits came from, and what to try next time.</td></tr>
<tr><td style="padding:24px 0"><a href="${esc(link)}" style="display:inline-block;background:#B6FF00;color:#000000;${F};font-size:16px;font-weight:bold;text-decoration:none;padding:15px 24px">Open your recap</a></td></tr>
<tr><td style="${F};font-size:13px;line-height:1.6;color:#9A9490">Open it, then save it as a PDF to keep or share. The link is private to you.</td></tr>
<tr><td style="${F};font-size:12px;line-height:1.6;color:#6f6a67;padding-top:26px;border-top:1px solid #2A2627">${esc(addr)}</td></tr>
</table></td></tr></table></body></html>`;
  const text = `Your ${name} recap is ready.\n\nEvery number from the night, in one place.\n\nOpen your recap: ${link}\n\nOpen it, then save it as a PDF to keep or share. The link is private to you.\n\n${addr}`;
  const r = await brevo.send({ to: { email: co.contact_email }, subject: `Your ${name} recap`, html, text, tags: ["show-recap"], fromName: "Subduction" });
  await db.from("engagement_events").insert({ subscriber_id: admin.id, type: "staff:recap", meta: { slug, to: co.contact_email, ok: r.ok, by: admin.email } });
  if (!r.ok) return { error: "Brevo didn't send it. Try again in a minute.", status: 502 };
  return { to: co.contact_email };
}
