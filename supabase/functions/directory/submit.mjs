// Pure rules for the show submit flow (/shows-send). No database, no mail, no Deno APIs.
// The directory function and scripts/submit.test.mjs both import this file.
import { MIDWEST, STATE_NAME, cleanText, dateOk, listingPlace, normTicketUrl } from "./listing.mjs";

export const SOUNDS = ["Dubstep", "Riddim", "DnB", "Bass house", "Warehouse", "Halftime", "Other"];
export const AGES = { all: "All ages", "18": "18+", "21": "21+" };
export const LINK_DAYS = 7;
export const SESSION_HOURS = 2;
export const TOKEN_RE = /^[0-9a-f]{64}$/;

// ---------- tokens ----------
export const isToken = (t) => typeof t === "string" && TOKEN_RE.test(t);

export function newToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32))).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function hashToken(t) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(t)));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function expiry(kind, now) {
  const ms = kind === "link" ? LINK_DAYS * 86400000 : SESSION_HOURS * 3600000;
  return new Date(now.getTime() + ms);
}

// "ok", "expired", "used" or "missing". A row is only ever looked up by the hash of the token.
export function linkState(row, now) {
  if (!row) return "missing";
  const exp = new Date(row.expires_at).getTime();
  if (!Number.isFinite(exp) || exp <= now.getTime()) return "expired";
  if (row.kind === "link" && row.used_at) return "used";
  return "ok";
}

// store.find(hash) -> row | null.  store.markUsed(id, iso) -> true only for the one caller that wins.
// A magic link works once. The session it opens is short and lives in the browser tab only.
export async function redeemLink(store, token, now) {
  if (!isToken(token)) return { ok: false, reason: "missing" };
  const row = await store.find(await hashToken(token));
  if (!row || row.kind !== "link") return { ok: false, reason: "missing" };
  const state = linkState(row, now);
  if (state !== "ok") return { ok: false, reason: state };
  if (!(await store.markUsed(row.id, now.toISOString()))) return { ok: false, reason: "used" };
  return { ok: true, listing_id: row.listing_id };
}

export async function sessionFor(store, token, now) {
  if (!isToken(token)) return null;
  const row = await store.find(await hashToken(token));
  if (!row || row.kind !== "session" || linkState(row, now) !== "ok") return null;
  return row.listing_id;
}

// ---------- fields ----------
export function parseSounds(raw) {
  let list = raw;
  if (typeof raw === "string") {
    try { const j = JSON.parse(raw); list = Array.isArray(j) ? j : raw.split(","); } catch { list = raw.split(","); }
  }
  const out = [];
  for (const s of Array.isArray(list) ? list : []) {
    const hit = SOUNDS.find((x) => x.toLowerCase() === cleanText(s, 20).toLowerCase());
    if (hit && !out.includes(hit)) out.push(hit);
  }
  return out.slice(0, 3);
}

export function cleanHandle(raw) {
  const h = cleanText(raw, 60).replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/^@/, "").replace(/\/.*$/, "");
  return /^[A-Za-z0-9._]{1,30}$/.test(h) ? h : "";
}

export function parseAge(raw) {
  const v = cleanText(raw, 12).toLowerCase().replace("+", "").replace(/\s/g, "");
  return v === "all" || v === "allages" ? "all" : v === "18" ? "18" : v === "21" ? "21" : null;
}

const chicagoParts = (d) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
};

// "2027-01-09T21:30" typed in Chicago time -> a UTC ISO string, or "" when it is not a real time.
export function chicagoLocalToIso(raw) {
  const s = cleanText(raw, 16);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!m) return "";
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  for (const off of [5, 6]) {
    const guess = new Date(Date.UTC(y, mo - 1, d, h + off, mi));
    if (!Number.isNaN(guess.getTime()) && chicagoParts(guess) === s) return guess.toISOString();
  }
  return "";
}

// Names and links that pose as T.O.F.T.U., the underground night, or a Subduction ticket page are refused.
// The boundaries are letter/digit lookarounds, not \b, so "TOFTU2027" still counts but "stoftu" does not.
export const IMPERSONATION_RE = /(?<![a-z0-9])t[\W_]*o[\W_]*f[\W_]*t[\W_]*u(?![a-z])|under[\W_]*ground/i;
// Look-alike Cyrillic and Greek letters fold to Latin, and a zero stands in for the letter o.
const LOOKALIKE = {
  "\u0430": "a", "\u0435": "e", "\u043e": "o", "\u0440": "p", "\u0441": "c", "\u0445": "x", "\u0443": "y", "\u0456": "i",
  "\u0455": "s", "\u0458": "j", "\u0501": "d", "\u0442": "t", "\u03bf": "o", "\u03c4": "t", "\u03c5": "u", "\u03b1": "a",
};
export const foldLookalikes = (s) =>
  String(s || "").normalize("NFKC").toLowerCase().replace(/[\u0370-\u03ff\u0400-\u052f]/g, (c) => LOOKALIKE[c] || c).replace(/0/g, "o");
export const impersonates = (name) => IMPERSONATION_RE.test(foldLookalikes(name));

// One person, one address: Gmail ignores dots and +tags (and googlemail.com is gmail.com); other hosts ignore +tags.
export function canonicalEmail(raw) {
  const e = String(raw || "").trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at < 1) return e;
  let local = e.slice(0, at).split("+")[0], host = e.slice(at + 1);
  if (host === "gmail.com" || host === "googlemail.com") { host = "gmail.com"; local = local.replace(/\./g, ""); }
  return local + "@" + host;
}
// An ilike pattern that finds every stored spelling of that person, to be narrowed with canonicalEmail.
export function emailPattern(raw) {
  const esc = (v) => v.replace(/[\\%_]/g, "\\$&");
  const c = canonicalEmail(raw), at = c.lastIndexOf("@");
  if (at < 1) return esc(c);
  const local = c.slice(0, at), host = c.slice(at + 1);
  const gmail = host === "gmail.com";
  // Escape each character on its own, so a Gmail pattern never splits an escape from the character it escapes.
  const body = gmail ? [...local].map(esc).join("%") : esc(local);
  return body + "%@" + (gmail ? "%mail.com" : esc(host));
}
// Neutral reply for a ticket link that is already listed, so the form can't be used to look shows up.
export const NEUTRAL_SUBMIT = { ok: true, neutral: true, message: "We'll email you if anything's needed." };

export function subductionLink(url) {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/\.+$/, "");
    return host === "subduction.art" || host.endsWith(".subduction.art");
  } catch { return false; }
}

// Edit-link mail goes only to an address known NOT to be on an artist pass. A failed lookup (null) sends nothing.
export const mayMailLink = (artistFlag) => artistFlag === false;
export const LINK_MAIL_CAP = 6;
export const linkCapReached = (count) => (Number(count) || 0) >= LINK_MAIL_CAP;

// A secret-location show never borrows its main flyer for the public card. Only a separate public flyer is used.
export function publicFlyerPath(row) {
  return row.venue_secret ? row.public_flyer_path || "" : row.public_flyer_path || row.flyer_path || "";
}

const yes = (v) => ["1", "true", "on", "yes"].includes(cleanText(v, 8).toLowerCase());

// Everything a submitter types goes through here. Returns { error } or { data }.
export function readShow(f, today) {
  const name = cleanText(f.name, 120);
  const when = cleanText(f.date, 10);
  const venue = cleanText(f.venue, 120);
  const place = listingPlace(f.city, f.state);
  const ticket = normTicketUrl(f.ticket_url);
  if (!name) return { error: "Add the show name." };
  if (impersonates(name)) return { error: "That name can't be used here. Use your own show's name." };
  if (!dateOk(when, today)) return { error: "Add a date that is today or later." };
  if (!place.city) return { error: "Add the city." };
  if (!MIDWEST.includes(place.state)) return { error: "Pick a Midwest state." };
  if (!venue) return { error: "Add the venue." };
  if (!ticket) return { error: "Add a ticket link that starts with https." };
  if (subductionLink(ticket)) return { error: "Subduction shows are listed already. Add your own ticket link." };
  const secret = yes(f.venue_secret);
  const reveal = secret ? chicagoLocalToIso(f.secret_reveal) : "";
  if (secret && cleanText(f.secret_reveal, 16) && !reveal) return { error: "That reveal time doesn't look right." };
  const src = cleanText(f.source, 8);
  return {
    data: {
      name, show_date: when, venue, city: place.city, state: place.state, ticket_url: ticket,
      price: cleanText(f.price, 60) || null,
      lineup: cleanText(f.lineup, 600) || null,
      sounds: parseSounds(f.sounds),
      artist_socials: cleanText(f.artist_socials, 300) || null,
      promoter_ig: cleanHandle(f.promoter_ig) || null,
      age: parseAge(f.age),
      venue_secret: secret,
      secret_reveal_at: reveal || null,
      source: ["link", "flyer", "manual"].includes(src) ? src : "manual",
    },
  };
}

// ---------- ticket-link parsing ----------
const HOSTS = { "posh.vip": "Posh", "eventbrite.com": "Eventbrite", "dice.fm": "DICE", "ra.co": "RA" };

// Only these sites are ever fetched. Anything else gets typed in by hand.
export function ticketSite(raw) {
  const url = normTicketUrl(raw);
  if (!url) return "";
  const host = new URL(url).hostname.toLowerCase();
  for (const d of Object.keys(HOSTS)) if (host === d || host.endsWith("." + d)) return HOSTS[d];
  return "";
}

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function unent(s) {
  return String(s ?? "").replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") {
      const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x10ffff ? String.fromCodePoint(n) : "";
    }
    return ENT[e.toLowerCase()] ?? m;
  });
}

function metaTags(html) {
  const out = {};
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const key = (tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i) || [])[1];
    const val = (tag.match(/\bcontent\s*=\s*"([^"]*)"/i) || tag.match(/\bcontent\s*=\s*'([^']*)'/i) || [])[1];
    if (key && val != null && !(key.toLowerCase() in out)) out[key.toLowerCase()] = unent(val);
  }
  return out;
}

function eventNodes(html) {
  const found = [];
  const walk = (n) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    const t = [].concat(n["@type"] || []).join(" ");
    if (/Event/i.test(t)) found.push(n);
    if (n["@graph"]) walk(n["@graph"]);
  };
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { walk(JSON.parse(m[1])); } catch { /* a broken block is skipped */ }
  }
  return found;
}

function stateCode(raw) {
  const s = cleanText(raw, 40);
  if (/^[A-Za-z]{2}$/.test(s)) return s.toUpperCase();
  const hit = Object.entries(STATE_NAME).find(([, n]) => n.toLowerCase() === s.toLowerCase());
  return hit ? hit[0] : "";
}

const first = (v) => (Array.isArray(v) ? v[0] : v);

// Page titles often stack the venue and date after the show name: "Show | Venue | Sat, Dec 5, 2026 | Venue".
// Keep only the show name.
export function titleName(raw) {
  const parts = String(raw || "").split(/\s+[|\u2022]\s+/).map((x) => x.trim()).filter(Boolean);
  return parts[0] || "";
}

// html + page url -> { fields, from }. Never throws. A page with nothing usable gives empty fields.
// `from` says where each prefilled value came from, shown next to the field.
export function parseEvent(html, pageUrl) {
  const site = ticketSite(pageUrl) || "ticket page";
  const fields = {};
  const from = {};
  const put = (k, v, src) => {
    const t = cleanText(unent(v), k === "lineup" ? 600 : 120);
    if (t && !fields[k]) { fields[k] = t; from[k] = src; }
  };
  try {
    const src = String(html || "").slice(0, 600000);
    const ev = eventNodes(src)[0];
    if (ev) {
      const label = site + " page";
      put("name", ev.name, label);
      const start = cleanText(ev.startDate, 40);
      if (/^\d{4}-\d{2}-\d{2}/.test(start)) { fields.date = start.slice(0, 10); from.date = label; }
      const loc = first(ev.location);
      if (loc && typeof loc === "object") {
        put("venue", loc.name, label);
        const a = loc.address;
        if (a && typeof a === "object") {
          put("city", a.addressLocality, label);
          const st = stateCode(a.addressRegion);
          if (st) { fields.state = st; from.state = label; }
        }
      }
      const people = [].concat(ev.performer || []).map((p) => (typeof p === "string" ? p : p && p.name)).filter(Boolean);
      if (people.length) put("lineup", people.join(", "), label);
      const offer = first(ev.offers);
      if (offer && typeof offer === "object") {
        const p = offer.lowPrice ?? offer.price;
        if (p !== undefined && p !== "" && !Number.isNaN(Number(p))) {
          const cur = cleanText(offer.priceCurrency, 3).toUpperCase();
          put("price", (offer.lowPrice !== undefined ? "From " : "") + (cur === "USD" || !cur ? "$" : cur + " ") + Number(p), label);
        }
      }
      const img = first(ev.image);
      const imgUrl = typeof img === "string" ? img : img && img.url;
      if (typeof imgUrl === "string" && /^https:\/\//.test(imgUrl)) fields.flyer_url = imgUrl.slice(0, 400);
    }
    const meta = metaTags(src);
    const title = (src.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1];
    put("name", titleName(meta["og:title"] || meta["twitter:title"] || title), site + " page title");
    if (!fields.flyer_url && /^https:\/\//.test(meta["og:image"] || "")) fields.flyer_url = meta["og:image"].slice(0, 400);
  } catch { /* fall through with whatever was found */ }
  if (fields.flyer_url) from.flyer_url = site + " page";
  return { fields, from, site };
}

// Hook for reading text off an uploaded flyer. Needs OCR, which is a paid service, so it is off for now.
// When one is chosen, return { name, date, venue, lineup } from here and the check step will prefill and label it.
export function flyerHints(_bytes) { return {}; }

// ---------- views ----------
// What Dylan sees. The only place besides the owner's own page that carries venue and lineup.
export function reviewExtras(row) {
  return {
    status: row.status,
    was_live: !!row.was_live,
    lineup: row.lineup || "",
    price: row.price || "",
    sounds: row.sounds || [],
    artist_socials: row.artist_socials || "",
    promoter_ig: row.promoter_ig || "",
    age: row.age ? AGES[row.age] : "",
    secret_reveal_at: row.secret_reveal_at || "",
    source: row.source || "",
  };
}

// The owner's own page, behind their edit session. Promo kit is locked until Dylan approves.
export function ownerView(row, flyerUrl, siteUrl, cityPathFn) {
  const live = row.status === "approved";
  const stage = row.status === "approved" ? "live" : row.status === "rejected" ? "rejected" : "review";
  return {
    id: row.id,
    stage,
    was_live: !!row.was_live,
    name: row.name, date: String(row.show_date || "").slice(0, 10), venue: row.venue || "", city: row.city, state: row.state,
    ticket_url: row.ticket_url, price: row.price || "", lineup: row.lineup || "", sounds: row.sounds || [],
    artist_socials: row.artist_socials || "", promoter_ig: row.promoter_ig || "", age: row.age || "",
    venue_secret: !!row.venue_secret, secret_reveal_at: row.secret_reveal_at || "",
    flyer: flyerUrl(row.flyer_path), public_flyer: flyerUrl(row.public_flyer_path),
    kit: live
      ? { locked: false, share_url: siteUrl + "/shows/" + cityPathFn(row.city, row.state), story_flyer: flyerUrl(row.flyer_path) }
      : { locked: true },
  };
}

// ---------- mail ----------
// The signature and mailing address are added by the sender, so they are never missing.
// html carries ADDR_SLOT where the sender puts the mailing address.
export const ADDR_SLOT = "<!--ADDR-->";
const escH = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const FF = "font-family:Arial,Helvetica,sans-serif";
function htmlMail({ title, intro, steps, button, after, edit, footer }) {
  const p = (t, extra = "") => `<tr><td style="padding:14px 28px 0;${FF};font-size:16px;line-height:1.55;color:#f4f1ee;${extra}">${t}</td></tr>`;
  const list = (steps || []).map((t, i) => `<tr><td style="padding:10px 28px 0;${FF};font-size:16px;line-height:1.5;color:#f4f1ee"><span style="color:#b6ff00;font-weight:bold">${i + 1}.</span>&nbsp; ${escH(t)}</td></tr>`).join("");
  const btn = button ? `<tr><td style="padding:24px 28px 0"><a href="${escH(button.url)}" style="display:inline-block;background:#b6ff00;color:#000;${FF};font-size:16px;font-weight:bold;text-decoration:none;padding:15px 26px">${escH(button.label)}</a></td></tr>` : "";
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>${escH(title)}</title></head>
<body style="margin:0;background:#000"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#000"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#000">
<tr><td style="padding:8px 28px 0;font-family:Impact,'Arial Narrow',sans-serif;font-size:18px;letter-spacing:2px;text-transform:uppercase;color:#f4f1ee">Subduction</td></tr>
<tr><td style="padding:22px 28px 0;${FF};font-size:26px;line-height:1.2;font-weight:bold;color:#f4f1ee">${escH(title)}</td></tr>
${(intro || []).map((t) => p(escH(t))).join("")}${list}${btn}${edit ? p(`Need a change? <a href="${escH(edit)}" style="color:#f4f1ee">Edit your listing</a>. The link opens once and works for ${LINK_DAYS} days.`, "font-size:14px;color:#9a9490") : ""}${(after || []).map((t) => p(escH(t), "font-size:14px;color:#9a9490")).join("")}
<tr><td style="padding:28px 28px 8px;${FF};font-size:12px;line-height:1.6;color:#9a9490">${escH(footer)}${ADDR_SLOT}</td></tr>
</table></td></tr></table></body></html>`;
}
const showLine = (name, when, place) => [name, [when, place].filter(Boolean).join(" in ")].filter(Boolean).join(", ");
const FOOT = "You get this because you listed a show on Subduction. To stop these, reply with the word stop.";

// Sent right after someone lists a show: we got it, what happens next, and their edit link.
export function linkMail({ name, when, place, url }) {
  const title = "We got your show";
  const intro = ["Thanks for listing " + showLine(name, when, place) + "."];
  const steps = ["We take a quick look.", "It goes up free on subduction.art/shows with your flyer and ticket link.", "We email you the minute it's live."];
  const after = ["Need to fix something before then? Use the button. It opens once and stops working after " + LINK_DAYS + " days. You can get a new one any time at " + url.replace(/\?.*$/, "") + "."];
  const text = [title, "", ...intro, "", "What happens next", ...steps.map((t, i) => i + 1 + ". " + t), "", "Edit your listing:", url, "", ...after, "", FOOT].join("\n");
  return { subject: "We got your show. Here's what's next", text, html: htmlMail({ title, intro, steps, button: { label: "Edit your listing", url }, after, footer: FOOT }), fromName: "Subduction", tag: "directory-link" };
}

// Sent when a listing goes live: where it is, how to share it, and a fresh edit link.
export function liveMail({ name, when, place, showsUrl, editUrl }) {
  const title = "Your show is live";
  const intro = [showLine(name, when, place) + " is up on Subduction now, with your flyer and ticket link.", "Share it in your story or link in bio. Fans on show alerts for your city get an email about it."];
  const after = ["See it here: " + showsUrl, ...(editUrl ? ["Need a change? Edit it here (opens once, works for " + LINK_DAYS + " days): " + editUrl, "A change to a live show gets a quick look before it updates."] : [])];
  const text = [title, "", ...intro, "", "See your show:", showsUrl, "", ...after.slice(1), "", FOOT].join("\n");
  return { subject: "Your show is live on Subduction", text, html: htmlMail({ title, intro, button: { label: "See your show", url: showsUrl }, edit: editUrl, after: editUrl ? after.slice(2) : [], footer: FOOT }), fromName: "Subduction", tag: "directory-live" };
}

export function newLinkMail({ shows, base }) {
  const lines = ["Here are your links to edit your shows on Subduction:", ""];
  for (const s of shows) lines.push(s.name + "\n" + base + "?k=" + s.token + "\n");
  lines.push("Each opens once and stops working after " + LINK_DAYS + " days.", "", "You get this because someone asked for a link for this email. If it wasn't you, ignore it. To stop these, reply with the word stop.");
  return { subject: "Your Subduction edit link", text: lines.join("\n"), fromName: "Subduction", tag: "directory-link" };
}

export const UNSUB_HEADER = "<mailto:hello@subduction.art?subject=stop>";
