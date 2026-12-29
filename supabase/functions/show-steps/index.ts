// Counts how far visitors get on a show page (site/assets/steps.js sends one small message per step).
// Write only: it always answers ok, and it never touches orders, tickets or checkout.
import { db } from "../_shared/db.ts";
import { json, preflight, ipHash } from "../_shared/util.ts";
import { cleanStep, isBot } from "./logic.mjs";

const known = new Map<string, number>(); // shows we've confirmed exist, remembered for 10 minutes
async function realShow(slug: string) {
  if ((known.get(slug) || 0) > Date.now()) return true;
  const { data } = await db.from("events").select("id").eq("slug", slug).maybeSingle();
  if (data) known.set(slug, Date.now() + 600_000);
  return !!data;
}
let salt: string | null = null;
async function tooMany(req: Request) {
  if (!salt) { const { data } = await db.from("settings").select("value").eq("key", "ip_salt").maybeSingle(); salt = typeof data?.value === "string" ? data.value : null; }
  if (!salt) return true;
  const { data: n } = await db.rpc("bump_rate_limit", { p_ip_hash: await ipHash(req, salt + "|steps") });
  return Number(n) > 120;
}

Deno.serve(async (req) => {
  const pf = preflight(req); if (pf) return pf;
  try {
    const text = await req.text();
    const row = text.length < 1000 && !isBot(req.headers.get("user-agent")) ? cleanStep(JSON.parse(text)) : null;
    if (row && !(await tooMany(req)) && (await realShow(row.event_slug))) {
      const { error } = await db.from("show_steps").upsert(row, { onConflict: "event_slug,visit,step,detail", ignoreDuplicates: true });
      if (error) console.error("show-steps", error.message);
    }
  } catch { /* a broken message is just not counted */ }
  return json({ ok: true });
});
