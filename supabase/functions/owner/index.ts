// Owner's People page: one read-only view of everyone in the system, with where they came from and whose they are.
// Self-contained on purpose (no shared imports) so deploying it can never disturb the ticketing functions.
// Same staff sign-in as the Staff page: the x-admin-token header, re-checked against the staff list on every call.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { referralAdminRows } from "../_shared/referrals.ts";
import { brevo } from "../_shared/email/brevo.ts";
import { CONFIG } from "../_shared/config.ts";
import { campaigns } from "./campaigns.ts";
import { buildRecap, eventFromToken, sendRecap } from "./recap.ts";
import { activity, digest, sameSecret } from "./digest.ts";
import { staffEmail } from "./mail.ts";
import { DID, fanProfiles } from "./fans.mjs";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = {
  "Access-Control-Allow-Origin": Deno.env.get("SITE_URL") || "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, x-admin-token",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS } });

async function sha256(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function requireAdmin(req: Request) {
  const token = (req.headers.get("x-admin-token") || "").trim();
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  const { data: s } = await db.from("admin_sessions").select("subscriber_id,expires_at,created_at").eq("token_hash", await sha256(token)).maybeSingle();
  if (!s || new Date(s.expires_at).getTime() < Date.now()) return null;
  // Mirrors _shared/session_trust.mjs: member-key sessions (24h, from fan email links) are never staff.
  const made = new Date(s.created_at).getTime(), ends = new Date(s.expires_at).getTime();
  if (!(made > 0) || !(ends > 0) || ends - made <= 2 * 86400000) return null;
  const [{ data: m }, { data: st }] = await Promise.all([
    db.from("subscribers").select("id,email,status").eq("id", s.subscriber_id).maybeSingle(),
    db.from("settings").select("value").eq("key", "admin_emails").maybeSingle(),
  ]);
  const list = (Array.isArray(st?.value) ? st!.value : []) as string[];
  if (!m || m.status === "deleted" || !list.map((e) => String(e).toLowerCase()).includes(String(m.email).toLowerCase())) return null;
  return { id: m.id as string, email: m.email as string };
}

// ---------- Staff actions: one-tap email, mark contacted, notes ----------
// Every action is logged to engagement_events (type staff:*) with the staff member as subscriber_id.
// Email goes out one at a time through Brevo as a plain personal note from Dylan, never in bulk.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SEND_KINDS = ["nudge_stripe", "invite", "pitch", "custom"];
const LOG_KINDS = ["contacted", "note", "stop"];
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

// The database hands back at most 1,000 rows at a time, so the lists that grow with every fan are read page by page.
async function every<T>(q: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>, cap = 100000) {
  const data: T[] = [];
  for (let from = 0; from < cap; from += 1000) {
    const r = await q(from, from + 999);
    if (r.error) return { data: null, error: r.error };
    data.push(...(r.data ?? []));
    if ((r.data ?? []).length < 1000) break;
  }
  return { data, error: null };
}

// Only people already in the system can be emailed from here.
async function knownContact(email: string) {
  const checks = await Promise.all([
    db.from("companies").select("id").ilike("contact_email", email).limit(1),
    db.from("demo_leads").select("email").ilike("email", email).limit(1),
    db.from("artist_waitlist").select("email").ilike("email", email).limit(1),
    db.from("artist_invites").select("id").ilike("email", email).limit(1),
    db.from("ticket_orders").select("id").ilike("email", email).limit(1),
    db.from("subscribers").select("id").ilike("email", email).limit(1),
  ]);
  return checks.some((r) => (r.data ?? []).length > 0);
}
async function stopped(email: string) {
  const [{ data: sub }, { data: stop }] = await Promise.all([
    db.from("subscribers").select("status").ilike("email", email).limit(1).maybeSingle(),
    db.from("engagement_events").select("id").eq("type", "staff:stop").eq("meta->>to", email).limit(1),
  ]);
  return sub?.status === "unsubscribed" || (stop ?? []).length > 0;
}

async function post(req: Request, admin: { id: string; email: string }) {
  const b = await req.json().catch(() => ({})) as Record<string, unknown>;
  if (typeof b.a === "string" && b.a.startsWith("campaign-")) return campaigns(db, b, admin, json);
  if (b.a === "activity") return json({ rows: await activity(db) });
  if (b.a === "recap-send") { const r = await sendRecap(db, String(b.e || ""), admin); return "error" in r ? json({ error: r.error }, r.status) : json(r); }
  const to = String(b.to || "").trim().toLowerCase();
  if (!EMAIL_RE.test(to) || to.length > 254) return json({ error: "That email doesn't look right." }, 400);

  if (b.a === "log") {
    const kind = String(b.kind || "");
    if (!LOG_KINDS.includes(kind)) return json({ error: "Unknown action." }, 400);
    const text = String(b.text || "").trim().slice(0, 1000);
    if (kind === "note" && !text) return json({ error: "Write a note first." }, 400);
    const { error } = await db.from("engagement_events").insert({ subscriber_id: admin.id, type: "staff:" + kind, meta: { to, text: text || null, by: admin.email } });
    if (error) { console.error("owner log", error.message); return json({ error: "Couldn't save. Try again." }, 500); }
    return json({ ok: true });
  }

  if (b.a === "send") {
    const kind = String(b.kind || "custom");
    const subject = String(b.subject || "").trim().replace(/[\r\n]+/g, " ");
    const body = String(b.body || "").trim();
    const name = String(b.name || "").trim().slice(0, 80) || null;
    if (!SEND_KINDS.includes(kind)) return json({ error: "Unknown email." }, 400);
    if (subject.length < 2 || subject.length > 140) return json({ error: "Subject needs 2 to 140 characters." }, 400);
    if (body.length < 10 || body.length > 4000) return json({ error: "Message needs 10 to 4000 characters." }, 400);
    if (!(await knownContact(to))) return json({ error: "Only people already in Subduction can be emailed from here." }, 400);
    if (await stopped(to)) return json({ error: "They asked not to get email. Not sent." }, 409);
    // Limits: 20 an hour per staff member, and one email per person every 10 minutes.
    const hour = new Date(Date.now() - 3600e3).toISOString(), ten = new Date(Date.now() - 600e3).toISOString();
    const [{ count: mine }, { count: theirs }] = await Promise.all([
      db.from("engagement_events").select("id", { count: "exact", head: true }).eq("type", "staff:email").eq("subscriber_id", admin.id).gte("created_at", hour),
      db.from("engagement_events").select("id", { count: "exact", head: true }).eq("type", "staff:email").eq("meta->>to", to).gte("created_at", ten),
    ]);
    if ((mine ?? 0) >= 20) return json({ error: "That's 20 emails this hour. Try again later." }, 429);
    if ((theirs ?? 0) > 0) return json({ error: "They got an email from here in the last 10 minutes." }, 429);

    const addr = String(CONFIG.mailingAddress || "").trim();
    const from = Deno.env.get("FROM_EMAIL") || String(CONFIG.fromEmail || "");
    const unsub = `mailto:${from}?subject=unsubscribe`;
    const { html, text } = staffEmail({ kind, subject, body, unsub, addr: addr && !/TBD/i.test(addr) ? addr : "" });
    const res = await brevo.send({
      to: { email: to, name }, subject, html, text, tags: ["staff-" + kind], fromName: String(CONFIG.fromName || "Dylan @ Subduction"),
      headers: { "List-Unsubscribe": `<${unsub}>` },
    });
    await db.from("engagement_events").insert({ subscriber_id: admin.id, type: "staff:email",
      meta: { to, kind, subject, ok: res.ok, error: res.ok ? null : res.error.slice(0, 200), by: admin.email } });
    if (!res.ok) { console.error("owner send", res.status, res.error); return json({ error: "Brevo didn't send it. Try again in a minute." }, 502); }
    return json({ ok: true });
  }
  return json({ error: "Unknown action." }, 400);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "GET" && req.method !== "POST") return json({ error: "GET or POST only" }, 405);
  const u = new URL(req.url);
  // The morning summary: called by the database timer with the runner secret, never by a browser.
  if (req.method === "POST" && req.headers.get("x-runner-secret")) {
    if (!(await sameSecret(db, req.headers.get("x-runner-secret")))) return json({ error: "Not allowed" }, 401);
    return json(await digest(db));
  }
  // The promoter's private recap link works without a staff sign-in. Everything else needs one.
  if (req.method === "GET" && u.searchParams.get("a") === "recap" && u.searchParams.get("t")) {
    const id = await eventFromToken(u.searchParams.get("t") || "");
    if (!id) return json({ error: "That link doesn't work. Ask for a new one." }, 404);
    const r = await buildRecap(db, id).catch((e) => { console.error("owner recap", (e as Error).message); return null; });
    if (!r) return json({ error: "Couldn't load the recap." }, 500);
    return json({ ...r, can_mail: false });
  }
  const admin = await requireAdmin(req);
  if (!admin) return json({ error: "Sign in again." }, 401);
  if (req.method === "POST") return post(req, admin);
  if (u.searchParams.get("a") === "recap") {
    const { data: ev } = await db.from("events").select("id").eq("slug", u.searchParams.get("e") || "").maybeSingle();
    if (!ev) return json({ error: "That show isn't here." }, 404);
    const r = await buildRecap(db, ev.id).catch((e) => { console.error("owner recap", (e as Error).message); return null; });
    return r ? json(r) : json({ error: "Couldn't load the recap." }, 500);
  }

  const [subs, orders, tix, invites, cos, staff, events, wait, demo, types, promos] = await Promise.all([
    every((f, t) => db.from("subscribers").select("id,email,first_name,phone,zip,source,event_id,referred_by,utm_source,utm_campaign,status,email_confirmed_at,sms_consent,crm_role,created_at").neq("status", "deleted").order("created_at", { ascending: false }).order("id").range(f, t)),
    every((f, t) => db.from("ticket_orders").select("id,event_id,company_id,status,email,name,phone,total_cents,platform_fee_cents,comp_list,ref,promo_id,artist_invite_id,created_at,paid_at").in("status", ["paid", "comp"]).order("created_at", { ascending: false }).order("id").range(f, t)),
    every((f, t) => db.from("tickets").select("id,order_id,type_id,status,is_comp").order("id").range(f, t)),
    db.from("artist_invites").select("id,event_id,name,full_name,email,phone,guest_spots,claimed_at,revoked_at,created_at").order("created_at", { ascending: false }).limit(5000),
    db.from("companies").select("id,slug,name,status,contact_email,stripe_charges_enabled,legacy_stripe,platform_fee_cents,created_at").order("created_at", { ascending: false }).limit(1000),
    db.from("company_staff").select("company_id,subscriber_id,role").limit(5000),
    db.from("events").select("id,slug,name,company_id,starts_at,ends_at,city").limit(2000),
    db.from("artist_waitlist").select("email,artist_name,full_name,phone,created_at").order("created_at", { ascending: false }).limit(10000),
    db.from("demo_leads").select("email,full_name,crew,phone,emailed_at,opened_at,scanned_at,created_at").order("created_at", { ascending: false }).limit(10000),
    db.from("ticket_types").select("id,event_id,slug,name,tiers,sort").limit(5000),
    db.from("promo_codes").select("id,code,label").limit(5000),
  ]);
  const bad = [subs, orders, tix, invites, cos, staff, events, wait, demo, types, promos].find((r) => r.error);
  if (bad) { console.error("owner", bad.error!.message); return json({ error: "Couldn't load. Try again." }, 500); }

  const ev = new Map((events.data ?? []).map((e) => [e.id, e]));
  const co = new Map((cos.data ?? []).map((c) => [c.id, c]));
  const sub = new Map((subs.data ?? []).map((s) => [s.id, s]));
  const showName = (id: string | null) => (id && ev.get(id)?.name) || null;
  const ownerOf = (eventId: string | null, companyId?: string | null) => {
    const c = co.get((companyId || (eventId && ev.get(eventId)?.company_id) || "") as string);
    return c ? c.name : null;
  };
  const SRC: Record<string, string> = { ig: "Instagram", tt: "TikTok", fb: "Facebook", show: "At a show", ref: "Friend link", dm: "DM", direct: "Homepage", qr: "QR sticker", guestlist: "Guest list", ticket: "Bought a ticket" };
  const count: Record<string, number> = {};
  for (const t of tix.data ?? []) count[t.order_id] = (count[t.order_id] || 0) + 1;

  // Fan levels and the count toward 1,000. Soft: if a read fails, the lists still load without levels.
  let fan: ReturnType<typeof fanProfiles> | null = null;
  try {
    const [scans, acts, adm] = await Promise.all([
      every((f, t) => db.from("ticket_scans").select("ticket_id,scanned_at").order("id").range(f, t)),
      every((f, t) => db.from("engagement_events").select("subscriber_id,type,created_at").in("type", DID).order("id").range(f, t)),
      db.from("settings").select("value").eq("key", "admin_emails").maybeSingle(),
    ]);
    if (scans.error || acts.error || adm.error) throw new Error((scans.error || acts.error || adm.error)!.message);
    fan = fanProfiles({ subs: subs.data ?? [], orders: orders.data ?? [], tickets: tix.data ?? [], types: types.data ?? [], events: events.data ?? [], scans: scans.data ?? [], acts: acts.data ?? [],
      invites: invites.data ?? [], waitlist: wait.data ?? [], staff: staff.data ?? [], companies: cos.data ?? [], admins: Array.isArray(adm.data?.value) ? adm.data!.value : [] });
  } catch (e) { console.error("owner fans", (e as Error).message); }

  const fans = (subs.data ?? []).map((s) => ({
    ...(fan?.profiles.get(s.id) ?? {}),
    name: s.first_name, email: s.email, phone: s.phone, zip: s.zip,
    from: [SRC[s.source as string] || (s.source ? s.source : "Homepage"), s.referred_by && sub.get(s.referred_by) ? "invited by " + sub.get(s.referred_by)!.email : null, s.utm_campaign ? "campaign " + s.utm_campaign : null].filter(Boolean).join(" · "),
    show: showName(s.event_id), belongs_to: ownerOf(s.event_id) || "Subduction",
    status: s.status === "active" ? (s.email_confirmed_at ? "Confirmed" : "Joined") : "Unsubscribed", when: s.created_at,
  }));
  const buyers = (orders.data ?? []).map((o) => ({
    name: o.name, email: o.email, phone: o.phone,
    kind: o.artist_invite_id ? "Artist pass" : o.status === "comp" ? "Guest list" : "Bought",
    from: [o.status === "comp" && o.comp_list ? "list: " + o.comp_list : null, o.ref ? "link: " + o.ref : null].filter(Boolean).join(" · ") || (o.status === "paid" ? "Checkout" : ""),
    show: showName(o.event_id), slug: (ev.get(o.event_id)?.slug as string) || null, belongs_to: ownerOf(o.event_id, o.company_id) || "Subduction",
    tickets: count[o.id] || 0, paid: o.status === "paid" ? (o.total_cents ?? 0) / 100 : 0, fee: o.status === "paid" ? (o.platform_fee_cents ?? 0) / 100 : 0,
    when: o.paid_at || o.created_at,
  }));
  const shows: Record<string, number> = {}; for (const e of events.data ?? []) if (e.company_id) shows[e.company_id] = (shows[e.company_id] || 0) + 1;
  const sold: Record<string, number> = {}; for (const b of orders.data ?? []) { const c = (b.company_id || ev.get(b.event_id)?.company_id) as string | undefined; if (c && b.status === "paid") sold[c] = (sold[c] || 0) + (count[b.id] || 0); }
  const money: Record<string, { gross: number; fees: number }> = {};
  for (const b of orders.data ?? []) {
    const c = (b.company_id || ev.get(b.event_id)?.company_id) as string | undefined;
    if (!c || b.status !== "paid") continue;
    money[c] = money[c] || { gross: 0, fees: 0 };
    money[c].gross += (b.total_cents ?? 0) / 100; money[c].fees += (b.platform_fee_cents ?? 0) / 100;
  }
  const promoters = (cos.data ?? []).map((c) => ({
    name: c.name, email: c.contact_email,
    people: (staff.data ?? []).filter((s) => s.company_id === c.id).map((s) => (sub.get(s.subscriber_id)?.email || "?") + " (" + s.role + ")").join(", "),
    status: c.status, payouts: c.legacy_stripe ? "Original Stripe account" : c.stripe_charges_enabled ? "Own Stripe connected" : "Stripe not connected yet",
    shows: shows[c.id] || 0, tickets_sold: sold[c.id] || 0, gross: money[c.id]?.gross || 0, fees: money[c.id]?.fees || 0,
    stripe: c.legacy_stripe ? "legacy" : c.stripe_charges_enabled ? "on" : "off",
    // One link per show (a show's address is its own name, not the crew's).
    link: (events.data ?? []).filter((e) => e.company_id === c.id).map((e) => "subduction.art/" + e.slug).join(", "), when: c.created_at,
  }));
  const artists = (invites.data ?? []).map((i) => ({
    name: i.name, full_name: i.full_name, email: i.email, phone: i.phone,
    show: showName(i.event_id), slug: (ev.get(i.event_id)?.slug as string) || null, belongs_to: ownerOf(i.event_id) || "Subduction", guest_spots: i.guest_spots,
    status: i.revoked_at ? "Revoked" : i.claimed_at ? "Claimed pass" : "Invited", when: i.created_at,
  }));
  const waitlist = (wait.data ?? []).map((w) => ({ name: w.artist_name, full_name: w.full_name, email: w.email, phone: w.phone, from: "Artist waitlist page", when: w.created_at }));

  // Promoters who took the test ticket demo: sales leads. "Status" is how far they got.
  const leads = (demo.data ?? []).map((d) => ({ name: d.crew, full_name: d.full_name, email: d.email, phone: d.phone, from: "Demo page",
    status: d.scanned_at ? "Finished the demo" : d.opened_at ? "Opened the ticket" : d.emailed_at ? "Got the ticket" : "Signed up", when: d.created_at }));

  // Read-only here. Marking a row paid happens in the promoter dashboard and sends no money.
  const referrals = (await referralAdminRows()) || [];

  // Shows: one record per show for its workspace. Sales by day, ticket types against capacity, where sales came from.
  const promo = new Map((promos.data ?? []).map((p) => [p.id, p.code as string]));
  const day = (iso: string) => iso.slice(0, 10);
  const showList = (events.data ?? []).map((e) => {
    const os = (orders.data ?? []).filter((o) => o.event_id === e.id);
    const paidOs = os.filter((o) => o.status === "paid");
    const byDay: Record<string, number> = {};
    for (const o of paidOs) { const k = day(o.paid_at || o.created_at); byDay[k] = (byDay[k] || 0) + (count[o.id] || 0); }
    const from: Record<string, number> = {};
    for (const o of paidOs) {
      const k = o.promo_id && promo.get(o.promo_id) ? "Code " + promo.get(o.promo_id) : o.ref ? "Link " + o.ref : "Direct";
      from[k] = (from[k] || 0) + (count[o.id] || 0);
    }
    const tt = (types.data ?? []).filter((t) => t.event_id === e.id && t.slug !== "test")
      .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0))
      .map((t) => {
        const cap = (Array.isArray(t.tiers) ? t.tiers : []).reduce((s: number, r: { qty?: number }) => s + (Number(r?.qty) || 0), 0);
        const mine = (tix.data ?? []).filter((x) => x.type_id === t.id && x.status === "valid");
        return { name: t.name, sold: mine.filter((x) => !x.is_comp).length, comps: mine.filter((x) => x.is_comp).length, cap };
      }).filter((t) => t.sold || t.comps || t.cap);
    return {
      name: e.name, slug: e.slug, city: e.city, starts_at: e.starts_at, ends_at: e.ends_at, belongs_to: ownerOf(e.id) || "Subduction",
      link: "subduction.art/" + e.slug,
      tickets: paidOs.reduce((s, o) => s + (count[o.id] || 0), 0),
      guest_list: os.filter((o) => o.status === "comp" && !o.artist_invite_id).reduce((s, o) => s + (count[o.id] || 0), 0),
      artist_passes: os.filter((o) => o.artist_invite_id).length,
      orders: paidOs.length,
      gross: paidOs.reduce((s, o) => s + (o.total_cents ?? 0), 0) / 100,
      fees: paidOs.reduce((s, o) => s + (o.platform_fee_cents ?? 0), 0) / 100,
      by_day: Object.keys(byDay).sort().map((d) => ({ d, n: byDay[d] })),
      from: Object.entries(from).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([label, n]) => ({ label, n })),
      types: tt, when: e.starts_at,
    };
  }).sort((a, b) => new Date(b.starts_at || 0).getTime() - new Date(a.starts_at || 0).getTime());

  // Today: the money, the upcoming shows and the short list of things that need a person.
  // Extra counts are soft: if one fails, that line is left out and the page still loads.
  const since = (days: number) => Date.now() - days * 864e5;
  const paid = (orders.data ?? []).filter((o) => o.status === "paid");
  const sum = (rows: typeof paid, days: number, k: "total_cents" | "platform_fee_cents") =>
    rows.filter((o) => new Date(o.paid_at || o.created_at).getTime() >= since(days)).reduce((s, o) => s + (o[k] ?? 0), 0) / 100;
  const tixIn = (rows: typeof paid, days: number) =>
    rows.filter((o) => new Date(o.paid_at || o.created_at).getTime() >= since(days)).reduce((s, o) => s + (count[o.id] || 0), 0);
  const upcoming = (events.data ?? [])
    .filter((e) => e.starts_at && new Date(e.ends_at || e.starts_at).getTime() > Date.now())
    .sort((a, b) => new Date(a.starts_at!).getTime() - new Date(b.starts_at!).getTime())
    .slice(0, 8)
    .map((e) => {
      const mine = paid.filter((o) => o.event_id === e.id);
      return { name: e.name, slug: e.slug, city: e.city, starts_at: e.starts_at, belongs_to: ownerOf(e.id) || "Subduction",
        tickets: mine.reduce((s, o) => s + (count[o.id] || 0), 0), last7: tixIn(mine, 7),
        gross: mine.reduce((s, o) => s + (o.total_cents ?? 0), 0) / 100, fees: mine.reduce((s, o) => s + (o.platform_fee_cents ?? 0), 0) / 100 };
    });
  const soft = async (q: PromiseLike<{ count: number | null; error: unknown }>) => { try { const r = await q; return r.error ? null : (r.count ?? 0); } catch { return null; } };
  const [listings, failedEmails, stuckEmails] = await Promise.all([
    soft(db.from("directory_listings").select("id", { count: "exact", head: true }).eq("status", "pending")),
    soft(db.from("email_queue").select("id", { count: "exact", head: true }).eq("status", "failed").gte("created_at", new Date(since(7)).toISOString())),
    soft(db.from("email_queue").select("id", { count: "exact", head: true }).eq("status", "pending").lt("send_after", new Date(Date.now() - 3600e3).toISOString())),
  ]);
  // Emails that failed or got stuck, newest first, with who and why. Read-only.
  let emails: { key: string; status: string; error: string | null; email: string | null; name: string | null; attempts: number; when: string }[] = [];
  try {
    const { data: rows } = await db.from("email_queue").select("subscriber_id,template_key,status,last_error,attempts,send_after,created_at")
      .or(`and(status.eq.failed,created_at.gte.${new Date(since(14)).toISOString()}),and(status.eq.pending,send_after.lt.${new Date(Date.now() - 3600e3).toISOString()})`)
      .order("created_at", { ascending: false }).limit(300);
    emails = (rows ?? []).map((r) => {
      const m = sub.get(r.subscriber_id);
      return { key: r.template_key, status: r.status === "failed" ? "Failed" : "Stuck", error: r.last_error ? String(r.last_error).slice(0, 200) : null,
        email: m?.email ?? null, name: m?.first_name ?? null, attempts: r.attempts ?? 0, when: r.created_at };
    });
  } catch (e) { console.error("owner emails", (e as Error).message); }

  const today = {
    money: [7, 30].map((days) => ({ days, gross: sum(paid, days, "total_cents"), fees: sum(paid, days, "platform_fee_cents"), tickets: tixIn(paid, days) })),
    upcoming,
    counts: {
      leads_finished: leads.filter((l) => l.status === "Finished the demo" && new Date(l.when).getTime() >= since(30)).length,
      leads_new: leads.filter((l) => new Date(l.when).getTime() >= since(7)).length,
      waitlist_new: waitlist.filter((w) => new Date(w.when).getTime() >= since(7)).length,
      fans_new: fans.filter((f) => new Date(f.when).getTime() >= since(7)).length,
      promoters_no_stripe: promoters.filter((p) => p.status !== "suspended" && p.payouts === "Stripe not connected yet").length,
      promoters_no_show: promoters.filter((p) => p.status !== "suspended" && !p.shows).length,
      listings_waiting: listings,
      emails_failed: failedEmails,
      emails_stuck: stuckEmails,
      referrals_owed: referrals.filter((r) => r.status === "Pending").length,
    },
  };

  // Analytics: what Subduction earns (the per-ticket fee), over time and by show, promoter and artist link.
  const dayKey = (o: { paid_at: string | null; created_at: string }) => (o.paid_at || o.created_at).slice(0, 10);
  const days: Record<string, { fees: number; tickets: number; gross: number }> = {};
  for (let i = 89; i >= 0; i--) days[new Date(Date.now() - i * 864e5).toISOString().slice(0, 10)] = { fees: 0, tickets: 0, gross: 0 };
  for (const o of paid) { const d = days[dayKey(o)]; if (d) { d.fees += (o.platform_fee_cents ?? 0) / 100; d.tickets += count[o.id] || 0; d.gross += (o.total_cents ?? 0) / 100; } }
  const credit: Record<string, { tickets: number; fees: number }> = {};
  for (const o of paid) { if (!o.ref) continue; const c = (credit[o.ref] = credit[o.ref] || { tickets: 0, fees: 0 }); c.tickets += count[o.id] || 0; c.fees += (o.platform_fee_cents ?? 0) / 100; }
  const weeks: Record<string, number> = {};
  for (let i = 11; i >= 0; i--) weeks[new Date(Date.now() - i * 7 * 864e5).toISOString().slice(0, 10)] = 0;
  const wk = Object.keys(weeks);
  for (const f of fans) { const back = Math.floor((Date.now() - new Date(f.when).getTime()) / (7 * 864e5)); if (back >= 0 && back < 12) weeks[wk[11 - back]]++; }
  const srcCount: Record<string, number> = {};
  for (const f of fans) { if (new Date(f.when).getTime() < since(90)) continue; const k = String(f.from || "Homepage").split(" · ")[0]; srcCount[k] = (srcCount[k] || 0) + 1; }
  // Website traffic from our own page-view log (no personal data in it). Staff pages are left out.
  const trafficDays: Record<string, number> = {};
  for (let i = 29; i >= 0; i--) trafficDays[new Date(Date.now() - i * 864e5).toISOString().slice(0, 10)] = 0;
  const pages: Record<string, number> = {}, refs: Record<string, number> = {}, camps: Record<string, number> = {};
  let views30 = 0, views7 = 0, visitors30 = 0, visitors7 = 0;
  const seen = new Set<string>(), regions: Record<string, number> = {}, visitorDays: Record<string, number> = {};
  for (const d of Object.keys(trafficDays)) visitorDays[d] = 0;
  try {
    let { data: pv, error: pvErr } = await db.from("page_views").select("path,source,utm_campaign,created_at,visitor,region").gte("created_at", new Date(since(30)).toISOString())
      .order("created_at", { ascending: false }).limit(50000);
    // Before the visitor columns exist, read without them.
    if (pvErr) ({ data: pv } = await db.from("page_views").select("path,source,utm_campaign,created_at").gte("created_at", new Date(since(30)).toISOString())
      .order("created_at", { ascending: false }).limit(50000) as unknown as { data: typeof pv; error: null });
    for (const v of (pv ?? []) as { path: string; source: string; utm_campaign: string | null; created_at: string; visitor?: string | null; region?: string | null }[]) {
      const path = String(v.path || "/");
      if (/^\/(admin|people|studio|shows-review|door)/.test(path)) continue;
      views30++; if (new Date(v.created_at).getTime() >= since(7)) views7++;
      const d = v.created_at.slice(0, 10); if (d in trafficDays) trafficDays[d]++;
      pages[path] = (pages[path] || 0) + 1;
      const src = String(v.source || "direct"); refs[src] = (refs[src] || 0) + 1;
      if (v.utm_campaign) camps[v.utm_campaign] = (camps[v.utm_campaign] || 0) + 1;
      if (v.visitor) {
        const key = d + v.visitor;
        if (!seen.has(key)) { seen.add(key); visitors30++; if (new Date(v.created_at).getTime() >= since(7)) visitors7++; if (d in visitorDays) visitorDays[d]++; if (v.region) regions[v.region] = (regions[v.region] || 0) + 1; }
      }
    }
  } catch (e) { console.error("owner traffic", (e as Error).message); }
  // How far visits get on each show page. Null until the 0066 table exists, and the Analytics block stays hidden.
  let steps: Record<string, unknown>[] | null = null;
  try {
    const { data, error } = await db.rpc("show_step_counts", { p_days: 30 });
    if (!error) steps = ((data ?? []) as { event_slug: string }[]).slice(0, 8).map((r) => ({ ...r, name: (events.data ?? []).find((e) => e.slug === r.event_slug)?.name || r.event_slug }));
  } catch (e) { console.error("owner steps", (e as Error).message); }
  const topOf = (o: Record<string, number>, n: number) => Object.entries(o).sort((x, y) => y[1] - x[1]).slice(0, n).map(([label, n]) => ({ label, n }));
  const artistNames = new Set((invites.data ?? []).filter((i) => !i.revoked_at).map((i) => String(i.name || "").trim().toLowerCase()).filter(Boolean));
  const analytics = {
    totals: { fees: paid.reduce((t, o) => t + (o.platform_fee_cents ?? 0), 0) / 100, gross: paid.reduce((t, o) => t + (o.total_cents ?? 0), 0) / 100,
      tickets: paid.reduce((t, o) => t + (count[o.id] || 0), 0), orders: paid.length, members: fans.filter((f) => f.status !== "Unsubscribed").length,
      promoters: promoters.filter((p) => p.status !== "suspended").length, shows: showList.length,
      shows_upcoming: (events.data ?? []).filter((e) => e.starts_at && new Date(e.ends_at || e.starts_at).getTime() > Date.now()).length, artists: artistNames.size, waitlist: waitlist.length, leads: leads.length },
    traffic: { views30, views7, visitors30, visitors7, visitors_by_day: Object.entries(visitorDays).map(([d, n]) => ({ d, n })), regions: topOf(regions, 8), by_day: Object.entries(trafficDays).map(([d, n]) => ({ d, n })), pages: topOf(pages, 8), sources: topOf(refs, 8), campaigns: topOf(camps, 6),
      joined30: fans.filter((f) => new Date(f.when).getTime() >= since(30)).length },
    steps,
    loyalty: fan?.loyalty ?? null,
    by_day: Object.entries(days).map(([d, v]) => ({ d, ...v })),
    members_by_week: wk.map((d) => ({ d, n: weeks[d] })),
    member_sources: Object.entries(srcCount).sort((x, y) => y[1] - x[1]).slice(0, 6).map(([label, n]) => ({ label, n })),
    top_shows: showList.filter((x) => x.tickets).sort((x, y) => y.fees - x.fees || y.tickets - x.tickets).slice(0, 8).map((x) => ({ name: x.name, slug: x.slug, fees: x.fees, tickets: x.tickets, starts_at: x.starts_at, belongs_to: x.belongs_to })),
    top_promoters: promoters.filter((p) => p.tickets_sold).sort((x, y) => y.fees - x.fees || y.tickets_sold - x.tickets_sold).slice(0, 6).map((p) => ({ name: p.name, fees: p.fees, tickets: p.tickets_sold, shows: p.shows })),
    top_links: Object.entries(credit).sort((x, y) => y[1].tickets - x[1].tickets).slice(0, 8).map(([ref, v]) => ({ ref, ...v })),
  };

  // Staff activity per person (emails sent, contacted, notes, stop), newest first.
  const { data: acts } = await db.from("engagement_events").select("type,meta,created_at")
    .in("type", ["staff:email", "staff:contacted", "staff:note", "staff:stop"]).order("created_at", { ascending: false }).limit(3000);
  const activity: Record<string, { type: string; text: string | null; when: string; by: string | null; ok?: boolean }[]> = {};
  for (const a of acts ?? []) {
    const m = (a.meta || {}) as Record<string, unknown>; const to = String(m.to || "");
    if (!to) continue;
    (activity[to] = activity[to] || []).push({ type: a.type.slice(6), text: (m.subject || m.text || null) as string | null, when: a.created_at, by: (m.by || null) as string | null, ok: m.ok as boolean | undefined });
  }

  await db.from("engagement_events").insert({ subscriber_id: admin.id, type: "admin:people_view", meta: {} });
  return json({ today, analytics, activity, emails, shows: showList, fans, buyers, promoters, artists, waitlist, leads, referrals });
});
