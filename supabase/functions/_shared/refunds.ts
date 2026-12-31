// The database and email side of refund_rules.mjs, shared by stripe-webhook and refund-check.
import { db } from "./db.ts";
import { SITE_URL } from "./config.ts";
import { brevo } from "./email/brevo.ts";
import { refundAlert } from "./refund_rules.mjs";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COLS = "id,event_id,status,email,name,subtotal_cents,discount_cents,total_cents,stripe_payment_intent";
function must<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

// deno-lint-ignore no-explicit-any
type Info = { key: string; kind: string; action: string; amount: number; order: any };

export const refundDeps = {
  byPayment: async (pi: string) => must(await db.from("ticket_orders").select(COLS).eq("stripe_payment_intent", pi).is("stripe_account_id", null).maybeSingle()),
  byId: async (id: string) => must(await db.from("ticket_orders").select(COLS).eq("id", id).is("stripe_account_id", null).maybeSingle()),
  voidTickets: async (id: string) => (must(await db.from("tickets").update({ status: "void" }).eq("order_id", id).neq("status", "void").select("id")) || []).length,
  markRefunded: async (id: string) => { must(await db.from("ticket_orders").update({ status: "refunded" }).eq("id", id).select("id")); },
  // refund_log keeps staff from getting the same alert twice. Until its table exists, every alert just sends.
  seen: async (key: string) => { const r = await db.from("refund_log").select("key").eq("key", key).maybeSingle(); return !r.error && !!r.data; },
  remember: async (i: Info) => { must(await db.from("refund_log").upsert({ key: i.key, order_id: i.order.id, kind: i.kind, action: i.action, amount_cents: i.amount }, { onConflict: "key" }).select("key")); },
  alert: async (i: Info) => {
    const [st, ev, tix] = await Promise.all([
      db.from("settings").select("value").eq("key", "admin_emails").maybeSingle(),
      db.from("events").select("name").eq("id", i.order.event_id).maybeSingle(),
      db.from("tickets").select("code").eq("order_id", i.order.id).order("created_at"),
    ]);
    const to = ((Array.isArray(st.data?.value) ? st.data!.value : []) as string[]).map((e) => String(e).toLowerCase().trim()).filter((e) => EMAIL_RE.test(e));
    const m = refundAlert(i, ev.data?.name || "Show", (tix.data || []).map((t: { code: string }) => t.code), SITE_URL);
    let sent = 0;
    for (const email of to) {
      const r = await brevo.send({ to: { email }, ...m, tags: ["refund-alert"], fromName: "Subduction staff" });
      if (r.ok) sent++; else console.error("refund alert not sent", i.key, r.status);
    }
    return sent > 0;
  },
};
