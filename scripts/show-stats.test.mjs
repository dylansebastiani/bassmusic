// Per-show analytics for promoters: the maths, and the rule that only the crew's owner can read it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { showStats } from "../supabase/functions/_shared/show_stats.mjs";

const now = "2027-03-10T18:00:00Z";
const r = showStats({ now,
  tickets: [{ order_id: "o1", unit_cents: 2500, type_id: "ga" }, { order_id: "o1", unit_cents: 2500, type_id: "ga" }, { order_id: "o2", unit_cents: 4000, type_id: "vip" }, { order_id: "gone", unit_cents: 9900, type_id: "ga" }],
  orders: [{ id: "o1", paid_at: "2027-03-10T15:00:00Z", ref: "MARA", promo_id: "p1" }, { id: "o2", paid_at: "2027-03-01T15:00:00Z", ref: null, promo_id: null }],
  views: [{ created_at: now, source: "instagram", visitor: "a", region: "Central US" }, { created_at: now, source: "instagram", visitor: "a", region: "Central US" }, { created_at: now, source: "direct", visitor: "b", region: null }],
  scanned: 1, names: { types: { ga: "General Admission", vip: "VIP" }, links: { mara: "Mara" }, promos: { p1: "EARLY" } } });
assert.equal(r.tickets, 3, "tickets on unpaid orders are left out");
assert.equal(r.face_cents, 9000);
assert.equal(r.orders, 2); assert.equal(r.per_order, 1.5);
assert.equal(r.today, 2); assert.equal(r.week, 2, "an order 9 days back is outside the last 7 days");
assert.equal(r.visits, 3); assert.equal(r.visitors, 2); assert.equal(r.buy_rate, 100);
assert.deepEqual(r.from, [["Mara", 2], ["Your ticket link", 1]]);
assert.deepEqual(r.promos, [["EARLY", 2]]);
assert.deepEqual(r.sources[0], ["instagram", 2]);
assert.equal(r.days.length, 14); assert.deepEqual(r.days[13].slice(1), [2, 5000, 3]);
assert.equal(showStats({ now }).buy_rate, null, "no visits means no buy rate, not a made-up one");

const fn = readFileSync(new URL("../supabase/functions/promoter/index.ts", import.meta.url), "utf8");
const blk = fn.slice(fn.indexOf('if (a === "stats")'), fn.indexOf('if (a === "start")'));
assert.ok(/canSeeSalesInPromoter\(canManage\(st, show\.company_id\)\)/.test(blk), "stats are for the crew's owner only");
assert.ok(/handsOff\(show, co\)/.test(blk), "stats never read T.O.F.T.U. or other hands-off shows");
assert.ok(!/\b(email|holder_name)\b/.test(blk), "stats never select buyer names or emails");
assert.ok(!/\.(insert|update|upsert|delete)\(/.test(blk), "stats are read-only");
console.log("show-stats ok");
