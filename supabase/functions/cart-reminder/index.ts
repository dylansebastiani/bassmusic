// One reminder email, 24 hours after an unpaid ticket checkout expires. A database timer calls this every
// 10 minutes. It only reads ticket_orders, tickets, events, ticket_nights and subscribers. Its own table,
// cart_reminders, is claimed before each send so one person gets at most one email per show, even if two runs overlap.
//   POST ?a=run   (x-runner-secret)   send whatever is due
// Env: BREVO_API_KEY, CART_REMINDER_LOOKBACK_DAYS (default 14), CART_REMINDER_MIN_CREATED_AT (optional ISO date).
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { sameSecret } from "../_shared/secret.ts";
import { MAX_ATTEMPTS, REPLY_TO, RETRY_AFTER_MS, norm, runReminders } from "./logic.mjs";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const FN = (Deno.env.get("SUPABASE_URL") || "https://hxfuelulxsituzcgsvhg.supabase.co") + "/functions/v1";

async function brevoSend(m: { to: { email: string; name?: string }; subject: string; html: string; text: string; unsubscribeToken: string | null }) {
  const key = Deno.env.get("BREVO_API_KEY");
  if (!key) return { ok: false, error: "BREVO_API_KEY not set", rateLimited: true };
  const unsub = [m.unsubscribeToken ? `<${FN}/unsubscribe?u=${m.unsubscribeToken}>` : null, `<mailto:${REPLY_TO}?subject=unsubscribe>`].filter(Boolean).join(", ");
  try {
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST", headers: { "api-key": key, "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({
        sender: { name: "Subduction", email: "noreply@subduction.art" }, replyTo: { email: REPLY_TO },
        to: [{ email: m.to.email, name: m.to.name || undefined }], subject: m.subject, htmlContent: m.html, textContent: m.text,
        headers: { "List-Unsubscribe": unsub, ...(m.unsubscribeToken ? { "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : {}) }, tags: ["cart-reminder"],
      }),
    });
    if (r.ok) return { ok: true };
    return { ok: false, error: `Brevo ${r.status}: ${(await r.text().catch(() => "")).slice(0, 250)}`, rateLimited: r.status === 429 || r.status === 402 };
  } catch (e) { return { ok: false, error: "Brevo unreachable: " + String((e as Error).message || e), rateLimited: false }; }
}

Deno.serve(async (req) => {
  const secret = ((await db.from("settings").select("value").eq("key", "runner_secret").maybeSingle()).data?.value ?? null) as string | null;
  if (!sameSecret(req.headers.get("x-runner-secret"), secret)) return json({ error: "Not allowed" }, 401);
  const lookbackDays = Math.max(1, Number(Deno.env.get("CART_REMINDER_LOOKBACK_DAYS")) || 14);
  const minCreatedAt = Deno.env.get("CART_REMINDER_MIN_CREATED_AT") || null;
  const now = Date.now();
  const since = new Date(now - lookbackDays * 86400000).toISOString();
  const evCache = new Map<string, unknown>();

  const result = await runReminders({
    listOrders: async () => {
      const { data, error } = await db.from("ticket_orders").select("id,event_id,status,email,name,items,total_cents,comp_list,hold_until,created_at")
        .eq("status", "expired").not("email", "is", null).gte("created_at", since).lte("created_at", new Date(now - 86400000).toISOString()).order("created_at").limit(300);
      if (error) throw new Error(error.message);
      return data || [];
    },
    typeNames: async () => {
      const { data } = await db.from("ticket_types").select("id,name");
      return Object.fromEntries((data || []).map((t) => [t.id, t.name]));
    },
    event: async (id: string) => {
      if (evCache.has(id)) return evCache.get(id);
      const [{ data: ev }, { data: nights }] = await Promise.all([
        db.from("events").select("name,slug").eq("id", id).maybeSingle(),
        db.from("ticket_nights").select("starts_at,ends_at").eq("event_id", id),
      ]);
      // A night with no time is treated as not upcoming, so nothing goes out for a show with no date.
      const upcoming = (nights || []).some((n) => new Date(n.ends_at || n.starts_at || 0).getTime() > now);
      const v = ev?.slug ? { name: ev.name, slug: ev.slug, upcoming } : null;
      evCache.set(id, v); return v;
    },
    alreadyBought: async (eventId: string, email: string) => {
      const [o, t] = await Promise.all([
        db.from("ticket_orders").select("id").eq("event_id", eventId).ilike("email", email.replace(/[%_\\]/g, "\\$&")).in("status", ["paid", "comp"]).limit(1),
        db.from("tickets").select("id").eq("event_id", eventId).ilike("email", email.replace(/[%_\\]/g, "\\$&")).eq("status", "valid").limit(1),
      ]);
      // If we can't tell, assume they bought. A missed reminder is better than a wrong one.
      if (o.error || t.error) return true;
      return !!(o.data?.length || t.data?.length);
    },
    subscriber: async (email: string) => {
      const { data } = await db.from("subscribers").select("status,unsubscribe_token").eq("email", email).maybeSingle();
      if (!data) return null;
      return { unsubscribed: data.status !== "active", unsubscribe_token: data.unsubscribe_token as string | null };
    },
    // Insert wins once. A failed row can be taken again after an hour, up to MAX_ATTEMPTS. A row stuck in
    // "sending" is never retried, because we can't know whether the email went out.
    claim: async (eventId: string, email: string, orderId: string) => {
      const ins = await db.from("cart_reminders").insert({ event_id: eventId, email_lower: email, order_id: orderId }).select("id");
      if (!ins.error) return !!ins.data?.length;
      if (ins.error.code !== "23505") throw new Error(ins.error.message);
      const old = new Date(now - RETRY_AFTER_MS).toISOString();
      const up = await db.from("cart_reminders").update({ status: "sending", order_id: orderId, updated_at: new Date().toISOString() })
        .eq("event_id", eventId).eq("email_lower", email).eq("status", "failed").lt("attempts", MAX_ATTEMPTS).lt("updated_at", old).select("id,attempts");
      if (!up.data?.length) return false;
      await db.from("cart_reminders").update({ attempts: up.data[0].attempts + 1 }).eq("id", up.data[0].id);
      return true;
    },
    finish: async (eventId: string, email: string, ok: boolean, error: string | null) => {
      await db.from("cart_reminders").update({ status: ok ? "sent" : "failed", sent_at: ok ? new Date().toISOString() : null, last_error: error, updated_at: new Date().toISOString() })
        .eq("event_id", eventId).eq("email_lower", norm(email));
    },
    send: brevoSend,
  }, { now, lookbackDays, minCreatedAt, unsubscribeBase: FN });
  return json(result);
});
