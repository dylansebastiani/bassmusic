// Pure rules for artist pages (subduction.art/a/<name>), shared by the function and the tests.
// No database calls in here, so every rule can be checked with plain node.

export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;

// "PATCHES." -> "patches", "Treegaud b2b Waylo" -> "treegaud-b2b-waylo". Never empty.
export function slugify(name) {
  const s = String(name || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 56).replace(/-+$/g, "");
  return s || "artist";
}
// First free slug: base, base-2, base-3 ... given the slugs already taken.
export function freeSlug(base, taken) {
  const t = new Set([...taken].map((x) => String(x).toLowerCase()));
  if (!t.has(base)) return base;
  for (let n = 2; n < 1000; n++) if (!t.has(`${base}-${n}`)) return `${base}-${n}`;
  return `${base}-${Date.now().toString(36)}`;
}

const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
// Is this act on the night's public lineup? Whole-word match, so "EKIM" is on "EKIM x B3RMUDA"
// and on "Treegaud b2b Waylo" only "Treegaud" or "Waylo" match, never "Tree".
export function onLineup(name, lineup) {
  const n = norm(name);
  if (!n) return false;
  return (Array.isArray(lineup) ? lineup : []).some((x) => {
    if (!x || x.tba) return false;
    return (" " + norm(x.name) + " ").includes(" " + n + " ");
  });
}
// Acts a promoter marked secret in the lineup draft. They never get a public page from that show.
export function isSecret(name, nights) {
  const n = norm(name);
  return (nights || []).some((night) => (Array.isArray(night.lineup_full) ? night.lineup_full : []).some((a) => a && a.secret && norm(a.name) === n));
}
// T.O.F.T.U. shows on an artist page only as a plain listing (name, city, dates, its public share image and the
// /underground/ link) and only for acts on its public lineup. Never its location, /go/ links or buyer/pass data.
// The act's own uploaded tracks do play (see trackBookings).
export const TOFTU_ID = "63b511f3-d838-404f-9c2e-5d4b98fbf013";
// T.O.F.T.U.'s public share image: the same file /underground and the shows directory already show.
export const TOFTU_FLYER = "https://hxfuelulxsituzcgsvhg.supabase.co/storage/v1/object/public/media/underground/share.jpg";
export const isToftu = (ev) => !!ev && (ev.slug === "underground" || ev.id === TOFTU_ID);
export const isToftuBooking = (i, events) => !!i && (i.event_id === TOFTU_ID || isToftu(events[i.event_id]));
// Is the show public the same way the shows directory treats it: approved, public, active, page published.
export const showIsPublic = (ev) => !!ev && ev.review_status === "approved" && ev.is_public === true && ev.is_active === true && !!ev.page_published_at && !isToftu(ev);
// Which of an artist's bookings may show on their public page. All of these must hold:
// claimed, not revoked, the artist didn't hide their profile, the show is public (approved, public, active,
// published) or is T.O.F.T.U., the act is on that show's published lineup, and the act is not marked secret.
export function publicBookings({ invites, events, nightsByEvent }) {
  return (invites || []).filter((i) => {
    if (!i || i.revoked_at || !i.claimed_at || i.profile_hidden) return false;
    const ev = events[i.event_id];
    if (!ev) return false;
    if (!isToftuBooking(i, events) && !showIsPublic(ev)) return false;
    const nights = nightsByEvent[i.event_id] || [];
    if (isSecret(i.name, nights)) return false;
    return nights.some((n) => onLineup(i.name, n.lineup));
  });
}
// Bookings whose pass tracks may play on the page: every public booking, T.O.F.T.U. included (Dylan, Nov 28).
// Secret acts and acts off the lineup never get here, so their tracks never play.
export const trackBookings = (bookings, _events) => (bookings || []).slice();
const SAFE_IMG = /^https:\/\/[^\s"'()<>\\]+$/;
// One show card. T.O.F.T.U. gets only its name, city, dates, its public share image and /underground/: no /go/ link.
export function showCard(site, ev, nights, booking, legacy) {
  const base = { name: ev.name, city: ev.city || null, when: nights[0]?.starts_at || null, nights: nights.map((n) => n.label) };
  if (isToftu(ev) || booking?.event_id === TOFTU_ID) return { ...base, image: TOFTU_FLYER, url: `${site}/underground/` };
  return { ...base, image: showFlyer(ev), url: ticketLink(site, ev, booking?.sell_ref, legacy) };
}
// Upcoming = the last night started less than 12 hours ago (same window the fan cards use).
export function upcoming(nights, now = Date.now()) {
  const n = (nights || []).filter((x) => x && x.starts_at).sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at)));
  if (!n.length) return false;
  return Date.parse(n[n.length - 1].starts_at) + 12 * 3600e3 > now;
}
// The profile shown on the page: their one account profile when they have it, else the fullest booking profile.
export function pickProfile(account, bookings) {
  const filled = (p) => p && (p.photo_path || p.bio || p.hometown || p.genre || Object.keys(p.links || {}).length);
  if (filled(account)) return account;
  const best = (bookings || []).slice().sort((a, b) => score(b) - score(a))[0];
  return best || account || null;
  function score(p) { return (p.photo_path ? 4 : 0) + (p.bio ? 3 : 0) + (p.genre ? 1 : 0) + (p.hometown ? 1 : 0) + Object.keys(p.links || {}).length; }
}
const LINK_KEYS = ["instagram", "soundcloud", "spotify", "tiktok", "youtube", "website"];
// Only https links that were saved cleaned (the pass page and account page already turn handles into links).
export function publicLinks(raw) {
  const out = {};
  for (const k of LINK_KEYS) { const v = String((raw || {})[k] || ""); if (/^https:\/\/[^\s"'()<>\\]+$/.test(v) && v.length <= 300) out[k] = v; }
  return out;
}
// Where the ticket button goes: the artist's own short link when they have one (so the sale is credited to them).
// The show's own public flyer (T.O.F.T.U.: its public share image). Plain https only.
export const showFlyer = (ev) => isToftu(ev) ? TOFTU_FLYER : [ev?.poster_url, ev?.share_url, ev?.hub_image].find((x) => typeof x === "string" && SAFE_IMG.test(x)) || null;
export function ticketLink(site, ev, sellRef, legacy) {
  if (sellRef && /^[a-z0-9]{1,24}$/.test(sellRef)) return `${site}/go/${sellRef}`;
  if (legacy) return `${site}/tickets.html?e=${ev.slug}`;
  return `${site}/${ev.slug}`;
}
