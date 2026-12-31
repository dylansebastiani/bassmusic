// Safety net for refunds: asks Stripe directly which payments were refunded or disputed and applies the same rules
// as stripe-webhook, so a refunded ticket stops working even if Stripe never sent the site a message about it.
//   POST ?a=preview  (x-runner-secret)  list what it found and what it would do. Changes and sends nothing
//   POST ?a=run      (x-runner-secret)  do it. Does nothing until settings.refund_check_on is true
import { db } from "../_shared/db.ts";
import { stripe } from "../_shared/tickets.ts";
import { sameSecret } from "../_shared/secret.ts";
import { refundDeps } from "../_shared/refunds.ts";
import { handleDispute, handleRefund } from "../_shared/refund_rules.mjs";

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const DAYS = 90;
const setting = async (key: string) => {
  const { data, error } = await db.from("settings").select("value").eq("key", key).maybeSingle();
  if (error) throw new Error(error.message);
  return data?.value ?? null;
};

// deno-lint-ignore no-explicit-any
async function all(path: string): Promise<any[]> {
  // deno-lint-ignore no-explicit-any
  const out: any[] = [], since = Math.floor(Date.now() / 1000) - DAYS * 86400;
  for (let after = "", more = true; more;) {
    const page = await stripe(`${path}?limit=100&created[gte]=${since}${path === "refunds" ? "&expand[]=data.charge" : ""}${after ? "&starting_after=" + after : ""}`, undefined, "GET");
    out.push(...page.data);
    more = !!page.has_more && page.data.length > 0;
    after = page.data.at(-1)?.id || "";
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const secret = await setting("runner_secret");
    if (!sameSecret(req.headers.get("x-runner-secret"), typeof secret === "string" ? secret : null)) return json({ error: "Not allowed" }, 401);
    const a = new URL(req.url).searchParams.get("a");
    if (a !== "run" && a !== "preview") return json({ error: "Bad request" }, 400);
    const dry = a === "preview";
    if (!dry && String(await setting("refund_check_on")) !== "true") return json({ off: true });

    const refunds = await all("refunds"), disputes = await all("disputes");
    // Several refunds can sit on one charge. The charge already carries the running total, so look at each once.
    const charges = new Map(refunds.filter((r) => r.charge?.id).map((r) => [r.charge.id, r.charge]));
    const found = [];
    let failed = 0;
    const each = async (fn: () => Promise<Record<string, unknown> | null>) => {
      try { const i = await fn(); if (i) found.push(i); } catch (e) { failed++; console.error("refund-check", (e as Error).message); }
    };
    for (const c of charges.values()) await each(() => handleRefund(c, refundDeps, dry));
    for (const d of disputes) await each(() => handleDispute(d, refundDeps, dry));
    return json({ dry, refunds: charges.size, disputes: disputes.length, failed, found }, failed ? 500 : 200);
  } catch (e) {
    console.error("refund-check", (e as Error).message);
    return json({ error: "Refund check failed" }, 500);
  }
});
