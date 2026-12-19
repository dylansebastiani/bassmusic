// Fills in the T.O.F.T.U. Event blocks on the BUILT /underground/ and /tickets.html copies with what
// Google asks for: performers, and offers with price, currency, availability and on-sale date.
// Everything comes from the same public tickets snapshot the build already inlines as #evt-data,
// so it matches the page. The site rebuilds every 6 hours, so a tier change shows within 6 hours.
// The source page (site/tickets.html) and its script are never edited. No venue is named.

// Tickets were on sale by Nov 21, 2026 (first paid order that day).
export const TOFTU_ON_SALE = "2026-11-21T12:00:00-06:00";
export const TOFTU_URL = "https://subduction.art/underground/";

// Same all-in formula as the page and checkout: price plus the card fee, nothing else.
export function toftuAllInCents(c) {
  const p = Number(c) || 0;
  return p > 0 ? Math.ceil((p + 30) / (1 - 0.029)) : 0;
}

function sameTime(a, b) {
  const x = Date.parse(a), y = Date.parse(b);
  return Number.isFinite(x) && x === y;
}

function nightFor(ld, i, nights) {
  return nights.find((n) => n && sameTime(ld.startDate, n.starts_at)) || nights[i] || null;
}

function performers(night) {
  const out = [];
  for (const a of Array.isArray(night && night.lineup) ? night.lineup : []) {
    if (!a || a.secret) continue;
    const name = String(a.name || "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (name && !out.some((p) => p.name === name)) out.push({ "@type": "PerformingGroup", name });
  }
  return out;
}

function offers(night, snap) {
  const salesOpen = !!(snap.event && snap.event.sales_open);
  const out = [];
  for (const t of Array.isArray(snap.types) ? snap.types : []) {
    if (!t || t.on_sale === false || !t.tier) continue;
    if (!Array.isArray(t.night_ids) || !t.night_ids.includes(night.id)) continue;
    const cents = toftuAllInCents(t.tier.price_cents);
    if (!cents) continue;
    out.push({
      "@type": "Offer",
      name: String(t.name || "Ticket").slice(0, 120),
      price: (cents / 100).toFixed(2),
      priceCurrency: "USD",
      availability: t.sold_out ? "https://schema.org/SoldOut" : salesOpen ? "https://schema.org/InStock" : "https://schema.org/PreOrder",
      validFrom: TOFTU_ON_SALE,
      url: TOFTU_URL,
    });
  }
  return out;
}

// list: the page's Event blocks (one per night). snap: { event, nights, types } from the tickets GET, or null.
// Without a snapshot the blocks keep their plain offer (url only) so nothing wrong is ever printed.
export function toftuEvents(list, snap) {
  const nights = snap && Array.isArray(snap.nights) ? snap.nights : [];
  return list.map((ld, i) => {
    const ev = {
      "@context": "https://schema.org", ...ld,
      organizer: ld.organizer || { "@type": "Organization", name: "T.O.F.T.U.", url: TOFTU_URL },
    };
    const night = nightFor(ld, i, nights);
    if (!night) return ev;
    const acts = performers(night);
    if (acts.length) ev.performer = acts;
    const o = offers(night, snap);
    if (o.length) ev.offers = o.length === 1 ? o[0] : o;
    return ev;
  });
}
