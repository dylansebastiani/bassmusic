// Up to three reminder emails after an unpaid ticket checkout: 24 hours after, 72 hours after, and in the last
// 48 hours before the show (the exact rules are dueStage in logic.mjs), never between midnight and 10 AM Central. A database timer calls this every 10 minutes.
// It only reads orders, tickets, shows and members. Its own table, cart_reminders, is claimed before each send,
// so nobody gets the same reminder twice, even if two runs overlap.
//   POST ?a=run      (x-runner-secret)  send whatever is due. Does nothing until settings.cart_reminders_on is true
//   POST ?a=preview  (x-runner-secret)  list the orders that are due. Sends and saves nothing
//   GET/POST ?a=stop&t=token            the "Stop these reminders" link (POST is the inbox app's one-click button)
// Env: BREVO_API_KEY, FROM_EMAIL, CART_REMINDER_LOOKBACK_DAYS (how old a checkout can be for the first email, default 14), CART_REMINDER_MIN_CREATED_AT (optional ISO date).
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { sameSecret } from "../_shared/secret.ts";
import { BOTH_NIGHTS_ART, MAX_ATTEMPTS, SITE, TOKEN_RE, brevoBody, firstName, norm, pickArt, renderReminder, runReminders } from "./logic.mjs";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const FN = Deno.env.get("SUPABASE_URL") + "/functions/v1/cart-reminder";
const ADDRESS = "802 South Morris Avenue, Bloomington, IL 61701";

type Item = { type_id: string; qty: number; name?: string };
type Order = { id: string; event_id: string; email: string; name: string | null; items: Item[] };
type TypeRow = { id: string; name: string; on_sale: boolean; night_ids: string[]; tiers: { qty: number }[] };
type Night = { id: string; starts_at: string | null; flyer_url: string | null };
type Show = { name: string; slug: string; open: boolean; nights: Night[]; flyer: (items: Item[]) => string | null };

// A failed read stops that order instead of guessing, so a database hiccup never emails the wrong person.
function must<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}
const setting = async (key: string) => must(await db.from("settings").select("value").eq("key", key).maybeSingle())?.value ?? null;

async function stop(t: string) {
  if (!TOKEN_RE.test(t)) return false;
  const r = await db.from("cart_reminders").update({ stopped_at: new Date().toISOString() }).eq("stop_token", t).select("id");
  return !r.error && !!r.data?.length;
}

async function run(dryRun: boolean) {
  const now = Date.now();
  const lookbackDays = Math.max(1, Number(Deno.env.get("CART_REMINDER_LOOKBACK_DAYS")) || 14);
  const address = String((await setting("mailing_address")) || ADDRESS);
  const shows = new Map<string, Show | null>();
  let types: Record<string, TypeRow> = {};

  return await runReminders({
    // Every unpaid checkout for a show that still has a night to come, page by page.
    listOrders: async () => {
      const ahead = must(await db.from("ticket_nights").select("event_id").gt("starts_at", new Date(now).toISOString())) || [];
      const ids = [...new Set(ahead.map((n) => n.event_id))], all = [];
      for (let from = 0; ids.length; from += 500) {
        const page = must(await db.from("ticket_orders").select("id,event_id,status,email,name,items,total_cents,comp_list,created_at")
          .in("event_id", ids).in("status", ["expired", "pending"]).not("email", "is", null).order("created_at").order("id").range(from, from + 499)) || [];
        all.push(...page);
        if (page.length < 500) break;
      }
      return all;
    },
    types: async () => {
      const rows = must(await db.from("ticket_types").select("id,name,on_sale,night_ids,tiers")) as TypeRow[];
      return types = Object.fromEntries(rows.map((t) => [t.id, t]));
    },
    event: async (id: string) => {
      if (shows.has(id)) return shows.get(id);
      const ev = must(await db.from("events").select("name,slug,sales_open,review_status,poster_url,share_url").eq("id", id).maybeSingle());
      const nights = must(await db.from("ticket_nights").select("id,starts_at,flyer_url").eq("event_id", id).order("sort")) || [];
      const show: Show | null = ev?.slug ? {
        name: ev.name, slug: ev.slug, open: !!ev.sales_open && ev.review_status === "approved",
        nights,
        flyer: (items) => pickArt(items, types, nights, BOTH_NIGHTS_ART[ev.slug as keyof typeof BOTH_NIGHTS_ART] || ev.share_url || ev.poster_url),
      } : null;
      shows.set(id, show);
      return show;
    },
    // True while at least one ticket they picked can still be bought. Same counts the show page uses.
    available: async (items: Item[]) => {
      for (const it of items) {
        const t = types[it.type_id];
        if (!t?.on_sale) continue;
        const capped = must(await db.rpc("capped_quote", { p_type: t.id })) as { sold_out: boolean } | null;
        if (capped) { if (!capped.sold_out) return true; continue; }
        const taken = Number(must(await db.rpc("ticket_type_taken", { p_type: t.id }))) || 0;
        if (taken < (t.tiers || []).reduce((s, x) => s + x.qty, 0)) return true;
      }
      return false;
    },
    alreadyBought: async (eventId: string, email: string) => {
      const like = email.replace(/[%_\\]/g, "\\$&");
      const o = must(await db.from("ticket_orders").select("id").eq("event_id", eventId).ilike("email", like).in("status", ["paid", "comp", "refunded"]).limit(1));
      const t = must(await db.from("tickets").select("id").eq("event_id", eventId).ilike("email", like).eq("status", "valid").limit(1));
      return !!(o?.length || t?.length);
    },
    blocked: async (email: string) => {
      const m = must(await db.from("subscribers").select("status").ilike("email", email.replace(/[%_\\]/g, "\\$&")).neq("status", "active").limit(1));
      const s = must(await db.from("cart_reminders").select("id").eq("email_lower", email).not("stopped_at", "is", null).limit(1));
      return !!(m?.length || s?.length);
    },
    history: async (eventId: string, email: string) =>
      must(await db.from("cart_reminders").select("stage,status,attempts,updated_at").eq("event_id", eventId).eq("email_lower", email)) || [],
    // The insert wins once. A failed row is taken over by matching its exact try number, so two runs can't both get it.
    claim: async (eventId: string, email: string, stage: string, orderId: string) => {
      const ins = await db.from("cart_reminders").insert({ event_id: eventId, email_lower: email, stage, order_id: orderId }).select("stop_token");
      if (!ins.error) return ins.data?.[0]?.stop_token ?? null;
      if (ins.error.code !== "23505") throw new Error(ins.error.message);
      const old = must(await db.from("cart_reminders").select("id,attempts").eq("event_id", eventId).eq("email_lower", email).eq("stage", stage).eq("status", "failed").maybeSingle());
      if (!old || old.attempts >= MAX_ATTEMPTS) return null;
      const up = must(await db.from("cart_reminders").update({ status: "sending", order_id: orderId, attempts: old.attempts + 1, updated_at: new Date().toISOString() })
        .eq("id", old.id).eq("status", "failed").eq("attempts", old.attempts).select("stop_token"));
      return up?.[0]?.stop_token ?? null;
    },
    // "unknown" (Brevo never answered) stays marked as sending and is never retried, since the email may have gone out.
    finish: async (eventId: string, email: string, stage: string, result: "sent" | "failed" | "unknown", error: string | null) => {
      const at = new Date().toISOString();
      must(await db.from("cart_reminders").update({ status: result === "unknown" ? "sending" : result, sent_at: result === "sent" ? at : null, last_error: error, updated_at: at })
        .eq("event_id", eventId).eq("email_lower", email).eq("stage", stage));
    },
    release: async (eventId: string, email: string, stage: string) => {
      must(await db.from("cart_reminders").delete().eq("event_id", eventId).eq("email_lower", email).eq("stage", stage).eq("status", "sending"));
    },
    send: async (o: Order, ev: Show, all: Record<string, TypeRow>, token: string, stage: string) => {
      const key = Deno.env.get("BREVO_API_KEY");
      if (!key) return { ok: false, error: "BREVO_API_KEY not set", rateLimited: true };
      const stopUrl = `${FN}?a=stop&t=${token}`;
      const mail = renderReminder({ name: o.name, eventName: ev.name, items: o.items, types: all, eventUrl: `${SITE}/${ev.slug}`, stopUrl, flyerUrl: ev.flyer(o.items), address, stage });
      const r = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST", headers: { "api-key": key, "Content-Type": "application/json", Accept: "application/json" }, signal: AbortSignal.timeout(20_000),
        body: JSON.stringify(brevoBody(mail, { from: Deno.env.get("FROM_EMAIL") || "hello@subduction.art", to: norm(o.email), name: firstName(o.name), stopUrl })),
      });
      if (r.ok) return { ok: true };
      return { ok: false, error: `Brevo ${r.status}: ${(await r.text().catch(() => "")).slice(0, 250)}`, rateLimited: r.status === 429 || r.status === 402 };
    },
  }, { now, lookbackDays, minCreatedAt: Deno.env.get("CART_REMINDER_MIN_CREATED_AT") || null, dryRun });
}

Deno.serve(async (req) => {
  const u = new URL(req.url), a = u.searchParams.get("a") || "";
  if (a === "stop" && (req.method === "GET" || req.method === "POST")) {
    const ok = await stop(u.searchParams.get("t") || "");
    // Edge functions can't serve HTML pages, so the link lands on the site.
    return req.method === "POST" ? json({ ok }, ok ? 200 : 404) : Response.redirect(`${SITE}/unsubscribed.html${ok ? "" : "?ok=0"}`, 302);
  }
  if (req.method !== "POST" || (a !== "run" && a !== "preview")) return json({ error: "Not found" }, 404);
  try {
    if (!sameSecret(req.headers.get("x-runner-secret"), await setting("runner_secret"))) return json({ error: "Not allowed" }, 401);
    if (a === "run" && (await setting("cart_reminders_on")) !== true) return json({ off: true });
    return json(await run(a === "preview"));
  } catch (e) {
    console.error("cart-reminder", String((e as Error).message || e));
    return json({ error: "Run failed" }, 500);
  }
});
