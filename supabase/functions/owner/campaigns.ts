// Email campaigns from the Staff page: write once, pick who gets it, send a test to yourself, then send.
// Mail goes one person at a time through the Brevo provider, with that person's own unsubscribe link,
// List-Unsubscribe headers and the mailing address. Only active members are ever picked, and they are
// re-checked on every batch, so someone who unsubscribes halfway through is skipped.
// The browser calls campaign-send over and over; each call sends the next BATCH people and says how far it got.
//   POST {a:"campaign-list"}                                   the last 30 campaigns
//   POST {a:"campaign-count", audience}                        how many people that audience is right now
//   POST {a:"campaign-test", subject, body, button_label?, button_url?}   one copy to the signed-in staff member
//   POST {a:"campaign-start", subject, body, button_label?, button_url?, audience}   save it, nothing sent yet
//   POST {a:"campaign-send", id}                               send the next batch
//   POST {a:"campaign-stop", id}                               stop sending
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.4";
import { brevo } from "../_shared/email/brevo.ts";
import { CONFIG, SITE_URL } from "../_shared/config.ts";
import { unsubUrl, type Member } from "../_shared/templates.ts";

const TOFTU = "63b511f3-d838-404f-9c2e-5d4b98fbf013";
const BATCH = 30;
const COLS = "id,email,first_name,access_token,unsubscribe_token,referral_code,confirmed_referrals,status,zip";
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
type Aud = { kind: "all" } | { kind: "show"; show: string } | { kind: "zip"; zip: string };
type Msg = { subject: string; body: string; button_label: string | null; button_url: string | null };
type Admin = { id: string; email: string };

export function cleanAudience(v: unknown): Aud | null {
  const a = (v || {}) as Record<string, unknown>;
  if (a.kind === "all") return { kind: "all" };
  if (a.kind === "show" && typeof a.show === "string" && /^[a-z0-9-]{1,80}$/.test(a.show) && a.show !== "underground") return { kind: "show", show: a.show };
  if (a.kind === "zip" && typeof a.zip === "string" && /^\d{3,5}$/.test(a.zip.trim())) return { kind: "zip", zip: a.zip.trim() };
  return null;
}
function cleanMsg(b: Record<string, unknown>): Msg | string {
  const one = (v: unknown, n: number) => String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, n);
  const subject = one(b.subject, 140).replace(/\s+/g, " "), body = one(b.body, 5000);
  const label = one(b.button_label, 40).replace(/\s+/g, " ") || null, url = one(b.button_url, 500) || null;
  if (subject.length < 2) return "Add a subject.";
  if (body.length < 10) return "Write the message, at least a sentence.";
  if ((label && !url) || (url && !label)) return "A button needs both words and a link.";
  if (url) { try { const u = new URL(url); if (u.protocol !== "https:") return "The button link has to start with https://"; } catch { return "That button link doesn't look right."; } }
  return { subject, body, button_label: label, button_url: url };
}
function address(): string { const a = String(CONFIG.mailingAddress || "").trim(); return !a || /TBD/i.test(a) ? "" : a; }

export function render(m: Msg, who: Member) {
  const addr = address(), unsub = unsubUrl(who);
  const paras = m.body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const F = "Arial,Helvetica,sans-serif";
  const btn = m.button_url ? `<tr><td style="padding:8px 0 30px"><a href="${esc(m.button_url)}" style="display:inline-block;background:#B6FF00;color:#000000;font:bold 16px ${F};text-decoration:none;padding:15px 26px">${esc(m.button_label)}</a></td></tr>` : "";
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>${esc(m.subject)}</title></head>
<body style="margin:0;padding:0;background:#000000" bgcolor="#000000"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#000000"><tr><td align="center" style="padding:32px 16px 40px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;color:#F4F1EE;font:16px/1.6 ${F}">
<tr><td style="padding-bottom:26px;font:bold 14px ${F};letter-spacing:.08em;color:#F4F1EE">SUBDUCTION<span style="color:#B6FF00">/</span></td></tr>
<tr><td style="padding-bottom:10px;font:bold 26px/1.2 ${F};color:#F4F1EE">${esc(m.subject)}</td></tr>
<tr><td style="padding-bottom:14px">${paras.map((p) => `<p style="margin:0 0 16px;color:#F4F1EE">${esc(p).replace(/\n/g, "<br>")}</p>`).join("")}</td></tr>
${btn}
<tr><td style="padding-top:28px;border-top:1px solid #2A2627;font-size:12px;line-height:1.7;color:#9A9490">You're getting this because you joined Subduction or bought a ticket on it.<br><a href="${unsub}" style="color:#CFC9C5">Unsubscribe</a>${addr ? ` · Subduction · ${esc(addr)}` : ""}</td></tr>
</table></td></tr></table></body></html>`;
  const text = `${m.subject}\n\n${paras.join("\n\n")}${m.button_url ? `\n\n${m.button_label}: ${m.button_url}` : ""}\n\n--\nYou're getting this because you joined Subduction or bought a ticket on it.\nUnsubscribe: ${unsub}\n${addr ? "Subduction · " + addr : ""}`;
  return { html, text };
}
function sendOne(m: Msg, who: Member, tag: string) {
  const r = render(m, who);
  return brevo.send({
    to: { email: who.email, name: who.first_name }, subject: m.subject, html: r.html, text: r.text, tags: [tag], fromName: "Subduction",
    headers: {
      "List-Unsubscribe": `<${unsubUrl(who)}>, <mailto:${Deno.env.get("FROM_EMAIL") || "unsubscribe@" + new URL(SITE_URL).hostname}?subject=unsubscribe>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  });
}

// Everyone the audience covers right now, as active member ids in id order. Staff "stop" flags are left out too.
async function people(db: SupabaseClient, aud: Aud, after: string | null, limit: number): Promise<(Member & { status: string })[]> {
  let ids: string[] | null = null;
  if (aud.kind === "show") {
    const { data: ev } = await db.from("events").select("id,slug").eq("slug", aud.show).maybeSingle();
    if (!ev || ev.id === TOFTU || ev.slug === "underground") return [];
    const emails = new Set<string>();
    for (let from = 0; from <= 20000; from += 1000) {
      const { data, error } = await db.from("ticket_orders").select("email").eq("event_id", ev.id).eq("status", "paid").not("email", "is", null).range(from, from + 999);
      if (error) throw new Error(error.message);
      for (const r of data || []) { const e = String(r.email || "").trim().toLowerCase(); if (e) emails.add(e); }
      if (!data || data.length < 1000) break;
    }
    ids = [];
    const list = [...emails];
    for (let i = 0; i < list.length; i += 100) {
      const { data } = await db.from("subscribers").select("id").in("email", list.slice(i, i + 100)).eq("status", "active");
      for (const r of data || []) ids.push(r.id);
    }
    if (!ids.length) return [];
  }
  // Staff "stop" flags are few: load them once.
  const { data: stops } = await db.from("engagement_events").select("meta").eq("type", "staff:stop").limit(5000);
  const stop = new Set((stops || []).map((s) => String((s.meta as Record<string, unknown>)?.to || "").toLowerCase()));
  const out: (Member & { status: string })[] = [];
  let cursor = after;
  const left = ids ? ids.filter((x) => !after || x > after).sort() : null;
  while (out.length < limit) {
    const page = left ? 200 : 1000;
    let q = db.from("subscribers").select(COLS).eq("status", "active").not("unsubscribe_token", "is", null).order("id").limit(page);
    if (left) { const chunk = left.splice(0, 200); if (!chunk.length) break; q = q.in("id", chunk); }
    else if (cursor) q = q.gt("id", cursor);
    if (aud.kind === "zip") q = q.like("zip", aud.zip + "%");
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    for (const m of data || []) { if (out.length >= limit) break; if (!stop.has(String(m.email).toLowerCase())) out.push(m as Member & { status: string }); }
    if (!left) { if (!data || data.length < page) break; cursor = data[data.length - 1].id; }
  }
  return out;
}
async function countAll(db: SupabaseClient, aud: Aud): Promise<number> {
  return (await people(db, aud, null, 20000)).length;
}

export async function campaigns(db: SupabaseClient, b: Record<string, unknown>, admin: Admin, json: (x: unknown, s?: number) => Response): Promise<Response> {
  const a = String(b.a);
  if (a === "campaign-list") {
    const { data } = await db.from("staff_campaigns").select("id,created_at,subject,audience,total,sent,failed,status,finished_at").order("created_at", { ascending: false }).limit(30);
    return json({ campaigns: data || [] });
  }
  if (a === "campaign-count") {
    const aud = cleanAudience(b.audience); if (!aud) return json({ error: "Pick who gets it." }, 400);
    try { return json({ count: await countAll(db, aud) }); } catch (e) { console.error("owner campaign count", (e as Error).message); return json({ error: "Couldn't count. Try again." }, 500); }
  }
  if (a === "campaign-test") {
    const m = cleanMsg(b); if (typeof m === "string") return json({ error: m }, 400);
    const { data: me } = await db.from("subscribers").select(COLS).eq("id", admin.id).maybeSingle();
    if (!me) return json({ error: "Couldn't find your member row." }, 400);
    const r = await sendOne({ ...m, subject: "Test: " + m.subject }, me as Member, "campaign-test");
    if (!r.ok) return json({ error: "Brevo didn't send the test. Try again in a minute." }, 502);
    return json({ sent_to: admin.email });
  }
  if (a === "campaign-start") {
    const m = cleanMsg(b); if (typeof m === "string") return json({ error: m }, 400);
    const aud = cleanAudience(b.audience); if (!aud) return json({ error: "Pick who gets it." }, 400);
    if (!address()) return json({ error: "Email can't go out without a mailing address in the settings." }, 409);
    // The same subject twice in a day is almost always a double tap.
    const day = new Date(Date.now() - 20 * 3600e3).toISOString();
    const { data: dup } = await db.from("staff_campaigns").select("id").eq("subject", m.subject).neq("status", "cancelled").gte("created_at", day).limit(1);
    if (dup && dup.length) return json({ error: "An email with this subject already went out today." }, 409);
    let total = 0;
    try { total = await countAll(db, aud); } catch (e) { console.error("owner campaign start", (e as Error).message); return json({ error: "Couldn't count. Try again." }, 500); }
    if (!total) return json({ error: "Nobody to send to." }, 409);
    const { data, error } = await db.from("staff_campaigns").insert({ sent_by: admin.id, ...m, audience: aud, total }).select("id,total").single();
    if (error || !data) { console.error("owner campaign insert", error?.message); return json({ error: "Couldn't save the email. Try again." }, 500); }
    await db.from("engagement_events").insert({ subscriber_id: admin.id, type: "staff:campaign", meta: { id: data.id, subject: m.subject, audience: aud, total, by: admin.email } });
    return json({ id: data.id, total: data.total });
  }
  const id = String(b.id || "");
  if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: "Pick an email." }, 400);
  const { data: c } = await db.from("staff_campaigns").select("*").eq("id", id).maybeSingle();
  if (!c) return json({ error: "That email isn't here." }, 404);
  const progress = (row: Record<string, unknown>) => ({ id, total: row.total, sent: row.sent, failed: row.failed, status: row.status });

  if (a === "campaign-stop") {
    await db.from("staff_campaigns").update({ status: "cancelled", finished_at: new Date().toISOString() }).eq("id", id).in("status", ["sending", "paused"]);
    return json({ ...progress(c), status: c.status === "sent" ? "sent" : "cancelled" });
  }
  if (a === "campaign-send") {
    if (c.status === "paused") { await db.from("staff_campaigns").update({ status: "sending" }).eq("id", id).eq("status", "paused"); c.status = "sending"; }
    if (c.status !== "sending") return json(progress(c));
    const aud = cleanAudience(c.audience)!;
    let batch: Member[];
    try { batch = await people(db, aud, c.last_id, BATCH); } catch (e) { console.error("owner campaign batch", (e as Error).message); return json({ error: "Couldn't load the next people. Press Continue." }, 500); }
    if (!batch.length) {
      await db.from("staff_campaigns").update({ status: "sent", finished_at: new Date().toISOString() }).eq("id", id).eq("status", "sending");
      return json({ ...progress(c), status: "sent" });
    }
    const { data: got } = await db.rpc("staff_campaign_claim", { p_id: id, p_from: c.last_id, p_to: batch[batch.length - 1].id });
    if (!got) { const { data: now } = await db.from("staff_campaigns").select("*").eq("id", id).single(); return json(progress(now || c)); }
    const msg: Msg = { subject: c.subject, body: c.body, button_label: c.button_label, button_url: c.button_url };
    let sent = 0, failed = 0, paused = false, lastDone: string | null = c.last_id;
    for (const who of batch) {
      const r = await sendOne(msg, who, "campaign");
      if (r.ok) sent++;
      else if (r.rateLimited) { paused = true; break; }
      else failed++;
      lastDone = who.id;
    }
    await db.rpc("staff_campaign_tally", { p_id: id, p_sent: sent, p_failed: failed });
    // Brevo said slow down: put the unsent people back and pause. Continue picks up from the last one sent.
    if (paused) await db.from("staff_campaigns").update({ status: "paused", last_id: lastDone }).eq("id", id).eq("last_id", batch[batch.length - 1].id);
    const { data: now } = await db.from("staff_campaigns").select("*").eq("id", id).single();
    return json(progress(now || c));
  }
  return json({ error: "Unknown action." }, 400);
}
