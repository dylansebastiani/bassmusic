// Staff morning summary and the staff activity log.
//   POST {a:"digest"} with x-runner-secret   the database timer calls this once a morning. One email to each staff
//                                           address: what sold yesterday, what's coming up, what needs a person.
//   POST {a:"activity"} (staff)             the last 200 staff changes, who made them and when
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.4";
import { brevo } from "../_shared/email/brevo.ts";
import { CONFIG, SITE_URL } from "../_shared/config.ts";

const TZ = "America/Chicago";
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const usd = (c: number) => "$" + Math.round(c / 100).toLocaleString("en-US");
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function sameSecret(db: SupabaseClient, got: string | null): Promise<boolean> {
  const { data } = await db.from("settings").select("value").eq("key", "runner_secret").maybeSingle();
  const want = typeof data?.value === "string" ? data.value : "";
  if (!want || !got || got.length !== want.length) return false;
  let d = 0; for (let i = 0; i < want.length; i++) d |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return d === 0;
}

export async function digest(db: SupabaseClient) {
  const now = Date.now(), dayAgo = new Date(now - 864e5).toISOString();
  const [{ data: st }, { data: orders }, { data: events }] = await Promise.all([
    db.from("settings").select("value").eq("key", "admin_emails").maybeSingle(),
    db.from("ticket_orders").select("id,event_id,total_cents,subtotal_cents,discount_cents").eq("status", "paid").is("comp_list", null).gte("paid_at", dayAgo).limit(5000),
    db.from("events").select("id,slug,name,starts_at,ends_at").gte("starts_at", new Date(now - 6 * 3600e3).toISOString()).order("starts_at").limit(8),
  ]);
  const to = ((Array.isArray(st?.value) ? st!.value : []) as string[]).map((e) => String(e).toLowerCase().trim()).filter((e) => EMAIL_RE.test(e));
  if (!to.length) return { sent: 0 };
  const ids = (orders || []).map((o) => o.id);
  let tix = 0; const perEv: Record<string, number> = {};
  for (let i = 0; i < ids.length; i += 200) {
    const { data: t } = await db.from("tickets").select("order_id").in("order_id", ids.slice(i, i + 200)).eq("is_comp", false);
    for (const r of t || []) { tix++; const o = (orders || []).find((x) => x.id === r.order_id); if (o) perEv[o.event_id] = (perEv[o.event_id] || 0) + 1; }
  }
  const gross = (orders || []).reduce((s, o) => s + (o.total_cents || 0), 0);
  const soft = async (q: PromiseLike<{ count: number | null }>) => { try { return (await q).count ?? 0; } catch { return 0; } };
  const [shows, listings, leads, failed, noStripe] = await Promise.all([
    soft(db.from("events").select("id", { count: "exact", head: true }).eq("review_status", "submitted")),
    soft(db.from("directory_listings").select("id", { count: "exact", head: true }).eq("status", "pending")),
    soft(db.from("demo_leads").select("email", { count: "exact", head: true }).gte("created_at", dayAgo)),
    soft(db.from("email_queue").select("id", { count: "exact", head: true }).eq("status", "failed").gte("created_at", dayAgo)),
    soft(db.from("companies").select("id", { count: "exact", head: true }).eq("legacy_stripe", false).eq("stripe_charges_enabled", false).neq("status", "suspended")),
  ]);
  // Buyers who hit a real problem on a show page since yesterday (not a typo in the form). Two or more people, so one bad signal is quiet.
  let stuck = 0;
  try {
    const { data } = await db.from("show_steps").select("visit").eq("step", "error").in("detail", ["connection", "load", "other"]).gte("created_at", dayAgo).limit(1000);
    stuck = new Set((data || []).map((r) => r.visit)).size;
  } catch { /* table not there yet */ }
  const needs = [
    stuck > 1 && `${stuck} people hit an error on a show page`,
    shows && `${shows} promoter show${shows === 1 ? "" : "s"} waiting for a yes`,
    listings && `${listings} listing${listings === 1 ? "" : "s"} waiting for a yes`,
    leads && `${leads} new promoter lead${leads === 1 ? "" : "s"}`,
    failed && `${failed} email${failed === 1 ? "" : "s"} didn't send`,
    noStripe && `${noStripe} promoter${noStripe === 1 ? "" : "s"} without Stripe`,
  ].filter(Boolean) as string[];
  const up = (events || []).map((e) => {
    const d = new Date(e.starts_at!), days = Math.ceil((d.getTime() - now) / 864e5);
    return { name: e.name, when: days <= 0 ? "Tonight" : days === 1 ? "Tomorrow" : `In ${days} days`, sold: perEv[e.id] || 0 };
  });
  const date = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "long", month: "long", day: "numeric" }).format(new Date());
  const F = "font-family:Arial,Helvetica,sans-serif";
  const row = (a: string, b: string) => `<tr><td style="${F};font-size:15px;color:#F4F1EE;padding:9px 0;border-bottom:1px solid #2A2627">${a}</td><td align="right" style="${F};font-size:15px;color:#F4F1EE;padding:9px 0;border-bottom:1px solid #2A2627">${b}</td></tr>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>Morning summary</title></head>
<body style="margin:0;background:#000000"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#000000"><tr><td align="center" style="padding:26px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
<tr><td style="${F};font-size:14px;font-weight:bold;letter-spacing:.08em;color:#F4F1EE;padding-bottom:18px">SUBDUCTION<span style="color:#B6FF00">/</span> <span style="color:#9A9490;font-weight:normal;letter-spacing:0">${esc(date)}</span></td></tr>
<tr><td style="${F};font-size:44px;line-height:1;font-weight:bold;color:#B6FF00">${tix}</td></tr>
<tr><td style="${F};font-size:15px;color:#CFC9C5;padding:6px 0 18px">tickets sold in the last 24 hours · ${usd(gross)}</td></tr>
${up.length ? `<tr><td style="${F};font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#9A9490;padding:10px 0 4px">Coming up</td></tr><tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${up.map((u) => row(esc(u.name) + ` <span style="color:#9A9490">${esc(u.when)}</span>`, `+${u.sold}`)).join("")}</table></td></tr>` : ""}
<tr><td style="${F};font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#9A9490;padding:22px 0 4px">Needs you</td></tr>
<tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${needs.length ? needs.map((n) => row(esc(n), "")).join("") : row("Nothing. All clear.", "")}</table></td></tr>
<tr><td style="padding:24px 0"><a href="${SITE_URL}/admin.html" style="display:inline-block;background:#B6FF00;color:#000000;${F};font-size:15px;font-weight:bold;text-decoration:none;padding:13px 22px">Open staff</a></td></tr>
<tr><td style="${F};font-size:12px;color:#6f6a67;border-top:1px solid #2A2627;padding-top:14px">Sent to the staff list every morning. ${esc(String(CONFIG.mailingAddress || ""))}</td></tr>
</table></td></tr></table></body></html>`;
  const text = [`Subduction · ${date}`, "", `${tix} tickets sold in the last 24 hours · ${usd(gross)}`, "", ...(up.length ? ["Coming up", ...up.map((u) => `${u.name} (${u.when}): +${u.sold}`), ""] : []),
    "Needs you", ...(needs.length ? needs : ["Nothing. All clear."]), "", `Open staff: ${SITE_URL}/admin.html`].join("\n");
  let sent = 0;
  for (const email of to) {
    const r = await brevo.send({ to: { email }, subject: `${tix} sold yesterday${needs.length ? ` · ${needs.length} thing${needs.length === 1 ? "" : "s"} need you` : ""}`, html, text, tags: ["staff-digest"], fromName: "Subduction staff" });
    if (r.ok) sent++;
  }
  return { sent };
}

const LABEL: Record<string, string> = {
  "admin:lineup_save": "Saved the lineup", "admin:lineup_publish": "Changed lineup visibility", "admin:comp": "Added to the guest list", "admin:void": "Took someone off the list",
  "admin:promo": "Saved a promo code", "admin:settings": "Changed show settings", "admin:page_publish": "Published a page", "admin:show_approve": "Approved a promoter show",
  "admin:show_send_back": "Sent a show back", "admin:tickets_edit": "Edited tickets and prices", "admin:event": "Saved show details", "admin:event_toggle": "Switched a show on or off",
  "admin:media": "Changed an image", "admin:track": "Added a track", "admin:track_update": "Changed a track", "admin:admin_add": "Added staff", "admin:admin_remove": "Removed staff",
  "staff:email": "Emailed someone", "staff:contacted": "Marked contacted", "staff:note": "Wrote a note", "staff:stop": "Marked no email", "staff:campaign": "Sent an email campaign", "staff:recap": "Sent a show recap",
};
export async function activity(db: SupabaseClient) {
  const { data: rows } = await db.from("engagement_events").select("subscriber_id,type,meta,created_at").or("type.like.admin:%,type.like.staff:%")
    .neq("type", "admin:people_view").order("created_at", { ascending: false }).limit(200);
  const ids = [...new Set((rows || []).map((r) => r.subscriber_id).filter(Boolean))];
  const { data: who } = ids.length ? await db.from("subscribers").select("id,email").in("id", ids) : { data: [] };
  const em = new Map((who || []).map((w) => [w.id, w.email]));
  return (rows || []).map((r) => {
    const m = (r.meta || {}) as Record<string, unknown>;
    const what = [m.slug || m.event || m.show, m.code, m.subject, m.to && r.type.startsWith("staff:") ? m.to : null, m.email].filter(Boolean).map(String).join(" · ").slice(0, 160);
    return { by: em.get(r.subscriber_id) || "Staff", did: LABEL[r.type] || r.type.replace(/^(admin|staff):/, "").replace(/_/g, " "), what, when: r.created_at };
  });
}
