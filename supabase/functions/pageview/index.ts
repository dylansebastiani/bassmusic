import { db } from "../_shared/db.ts";
import { json, preflight, clean, ipHash } from "../_shared/util.ts";

// No PII. Source is the campaign, then the referring site, then "direct", so a view is never blank.
function safeRef(v: string | null): string | null {
  if (!v || !/^https?:\/\//i.test(v)) return null;
  try { const u = new URL(v); return (u.origin + u.pathname).slice(0, 200); } catch { return null; }
}
// Rough region from the visitor's own time zone setting. Never from the IP.
const US: Record<string, string> = { "America/Chicago": "Central US", "America/New_York": "Eastern US", "America/Denver": "Mountain US", "America/Phoenix": "Mountain US",
  "America/Los_Angeles": "Pacific US", "America/Anchorage": "Alaska", "Pacific/Honolulu": "Hawaii", "America/Detroit": "Eastern US", "America/Indiana/Indianapolis": "Eastern US",
  "America/Kentucky/Louisville": "Eastern US", "America/Boise": "Mountain US", "America/Menominee": "Central US" };
function region(tz: string | null): string | null {
  if (!tz || !/^[A-Za-z_]+\/[A-Za-z_\/-]+$/.test(tz) || tz.length > 40) return null;
  if (US[tz]) return US[tz];
  if (tz.startsWith("America/Indiana/") || tz.startsWith("America/Kentucky/")) return "Eastern US";
  if (tz.startsWith("America/North_Dakota/")) return "Central US";
  return tz.split("/").pop()!.replace(/_/g, " ");
}
Deno.serve(async (req) => {
  const pf = preflight(req); if (pf) return pf;
  let b: Record<string, unknown> = {};
  try { b = await req.json(); } catch { /* beacons can arrive as text */ }
  const path = clean(b.path, 80);
  if (path && /^\/[a-z0-9\-/]*$/i.test(path)) {
    const utm_source = clean(b.utm_source, 80), utm_medium = clean(b.utm_medium, 80), utm_campaign = clean(b.utm_campaign, 80);
    const referrer = safeRef(clean(b.referrer, 300));
    const host = referrer ? new URL(referrer).hostname.replace(/^www\./, "") : "";
    const source = (clean(b.source, 80) || utm_source || host || "direct").slice(0, 80);
    // One anonymous code per visitor per day: the hashed IP plus browser plus date, hashed again and cut short.
    const today = new Date().toISOString().slice(0, 10);
    const visitor = (await ipHash(req, "pv|" + today + "|" + (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").slice(-24) + "|" + (req.headers.get("user-agent") || "").slice(0, 200))).slice(0, 16);
    const row = { path, source, utm_source, utm_medium, utm_campaign, referrer, event_slug: clean(b.event_slug, 80), variant: clean(b.variant, 1), visitor, region: region(clean(b.tz, 40)) };
    let { error } = await db.from("page_views").insert(row);
    // Before the visitor columns exist, keep logging the view without them.
    if (error) ({ error } = await db.from("page_views").insert({ path, source, utm_source, utm_medium, utm_campaign, referrer, event_slug: row.event_slug, variant: row.variant }));
    // The extra columns arrive with the migration. Until then, keep the view on the columns this table already has.
    if (error) await db.from("page_views").insert({ path, source: source.slice(0, 20), event_slug: row.event_slug, variant: row.variant });
  }
  return json({ ok: true });
});
