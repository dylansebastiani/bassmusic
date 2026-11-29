// Read-only numbers for one promoter show, for the crew's owner. Pure maths here so it can be tested without a database.
// Paid orders only (no comps, no test or artist tickets), page visits from page_views, check-ins from ticket_scans.
// No buyer names, emails or IPs leave this file. Days are Central time, the same clock the show setup uses.
const TZ = "America/Chicago";
export const dayOf = (iso) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ });
const top = (map, n) => Object.entries(map).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n);

// tickets: [{order_id, unit_cents, type_id}] already filtered to real paid tickets. orders: [{id, paid_at, ref, promo_id}].
// views: [{created_at, source, visitor, region}]. names: {types:{id:name}, links:{code:label}, promos:{id:code}}.
export function showStats({ tickets = [], orders = [], views = [], scanned = 0, names = {}, now = new Date().toISOString(), days = 14, capped = false }) {
  const ord = new Map(orders.map((o) => [o.id, o]));
  const list = [];
  for (let i = days - 1; i >= 0; i--) list.push(dayOf(new Date(new Date(now).getTime() - i * 864e5).toISOString()));
  const byDay = Object.fromEntries(list.map((d) => [d, { tickets: 0, cents: 0, visits: 0 }]));
  const today = list[list.length - 1], week = new Set(list.slice(-7));
  const types = {}, from = {}, promos = {}, perOrder = {};
  let count = 0, cents = 0, tToday = 0, tWeek = 0, cWeek = 0;
  for (const t of tickets) {
    const o = ord.get(t.order_id); if (!o) continue;
    const c = Math.max(0, Math.round(Number(t.unit_cents) || 0)), d = dayOf(o.paid_at || now);
    count++; cents += c; perOrder[o.id] = (perOrder[o.id] || 0) + 1;
    if (byDay[d]) { byDay[d].tickets++; byDay[d].cents += c; }
    if (d === today) tToday++;
    if (week.has(d)) { tWeek++; cWeek += c; }
    const tn = (names.types || {})[t.type_id] || "Tickets"; types[tn] = (types[tn] || 0) + 1;
    const ref = String(o.ref || "").toLowerCase();
    const src = ref ? ((names.links || {})[ref] || ref) : "Your ticket link"; from[src] = (from[src] || 0) + 1;
    const pc = o.promo_id && (names.promos || {})[o.promo_id]; if (pc) promos[pc] = (promos[pc] || 0) + 1;
  }
  const seen = new Set(), sources = {}, regions = {}; let vWeek = 0;
  for (const v of views) {
    const d = dayOf(v.created_at); if (byDay[d]) byDay[d].visits++;
    if (week.has(d)) vWeek++;
    seen.add(v.visitor || "v" + seen.size);
    const s = String(v.source || "direct").toLowerCase(); sources[s] = (sources[s] || 0) + 1;
    if (v.region) regions[v.region] = (regions[v.region] || 0) + 1;
  }
  const nOrders = Object.keys(perOrder).length, visitors = seen.size;
  return {
    tickets: count, face_cents: cents, orders: nOrders, per_order: nOrders ? Math.round(count / nOrders * 10) / 10 : 0,
    today: tToday, week: tWeek, week_cents: cWeek, checked_in: Math.min(scanned, count),
    visits: views.length, visitors, week_visits: vWeek, capped,
    // Buyers out of every 100 visitors. Empty until there are visits, and never above 100.
    buy_rate: visitors ? Math.min(100, Math.round(nOrders / visitors * 1000) / 10) : null,
    days: list.map((d) => [d, byDay[d].tickets, byDay[d].cents, byDay[d].visits]),
    types: top(types, 6), from: top(from, 6), promos: top(promos, 5), sources: top(sources, 5), regions: top(regions, 5),
  };
}
