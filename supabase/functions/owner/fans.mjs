// Fan levels, worked out from what we already record. Nothing is stored: every visit to Staff works it out fresh.
//   Loyal   two shows in 12 months, or bought a ticket in 12 months and brought a friend who joined or bought
//   Buyer   bought a ticket, ever
//   Active  played, unlocked, downloaded or opened something, or was scanned at the door, in the last 90 days
//   New     joined, nothing else yet
// A bought ticket counts as a show once the show has started. A guest list spot counts only if it was scanned.
// Artists, promoters and staff get their role instead of a level, and never count toward the goal.
export const GOAL = 1000;
export const LEVELS = ["Loyal", "Buyer", "Active", "New"];
export const DID = ["track_unlock", "track_start", "track_30s", "download", "show_track_download", "email_open", "event_checkin"];
const DAY = 864e5;
const low = (v) => String(v ?? "").trim().toLowerCase();
const at = (v) => { const t = v ? new Date(v).getTime() : NaN; return Number.isFinite(t) ? t : null; };
// Our own test shows and test tickets never make anyone a fan.
export const isTestShow = (slug) => /^(zz-|test(ing)?(-|$))/.test(low(slug));

/** @param {{ subs?: any[], orders?: any[], tickets?: any[], types?: any[], events?: any[], scans?: any[], acts?: any[], invites?: any[], waitlist?: any[], staff?: any[], companies?: any[], admins?: any[], now?: number }} input */
export function fanProfiles({ subs = [], orders = [], tickets = [], types = [], events = [], scans = [], acts = [], invites = [], waitlist = [], staff = [], companies = [], admins = [], now = Date.now() }) {
  const year = now - 365 * DAY, recent = now - 90 * DAY;
  const ev = new Map(events.map((e) => [e.id, e])), sub = new Map(subs.map((s) => [s.id, s]));
  // Test tickets and an artist's own pass never count. A guest an artist put on the list does, once scanned.
  const skipType = new Set(types.filter((t) => t.slug === "test" || t.slug === "artist").map((t) => t.id));
  const passType = new Set(types.filter((t) => t.slug === "pass").map((t) => t.id));
  const scanned = new Map(); for (const s of scans) { const t = at(s.scanned_at); if (t && t > (scanned.get(s.ticket_id) || 0)) scanned.set(s.ticket_id, t); }
  const byOrder = new Map(); for (const t of tickets) if (t.status === "valid" && !skipType.has(t.type_id)) byOrder.set(t.order_id, [...(byOrder.get(t.order_id) || []), t]);
  const mine = new Map(); for (const o of orders) { const k = low(o.email); if (k) mine.set(k, [...(mine.get(k) || []), o]); }
  const did = new Map(); for (const a of acts) if (DID.includes(a.type) && a.subscriber_id) did.set(a.subscriber_id, [...(did.get(a.subscriber_id) || []), a]);

  const set = (rows, k) => new Set(rows.map((r) => low(r[k])).filter(Boolean));
  const plain = (e) => low(e).replace(/\+[^@]*@/, "@");   // our own test sign-ups use a +tag on a staff address
  const adminSet = new Set(admins.map(plain)), artistSet = new Set([...set(invites.filter((i) => !i.revoked_at), "email"), ...set(waitlist, "email")]);
  const crew = new Set(staff.map((s) => s.subscriber_id)), promoterSet = set(companies, "contact_email");
  const roleOf = (s) => adminSet.has(plain(s.email)) ? "Staff"
    : crew.has(s.id) || promoterSet.has(low(s.email)) || s.crm_role === "Promoter" || /^promoter/.test(low(s.source)) ? "Promoter"
    : artistSet.has(low(s.email)) || low(s.source) === "artist" ? "Artist" : null;

  const base = new Map();
  for (const s of subs) {
    const p = { role: roleOf(s), tickets: 0, spent: 0, boughtAt: null, pass: false, early: null, links: new Set(), shows: new Map(), last: null };
    const seen = (t) => { if (t && t <= now && t > (p.last || 0)) p.last = t; };
    for (const o of mine.get(low(s.email)) || []) {
      const e = ev.get(o.event_id), ts = byOrder.get(o.id) || [];
      if (!e || isTestShow(e.slug) || !ts.length) continue;
      const start = at(e.starts_at), scan = Math.max(0, ...ts.map((t) => scanned.get(t.id) || 0)) || null;
      if (o.status === "paid") {
        const when = at(o.paid_at || o.created_at);
        p.tickets += ts.length; p.spent += (o.total_cents ?? 0) / 100; if (when && when > (p.boughtAt || 0)) p.boughtAt = when;
        if (ts.some((t) => passType.has(t.type_id))) p.pass = true;
        if (o.ref) p.links.add(o.ref);
        if (start && when && start >= when) p.early = Math.max(p.early ?? 0, Math.round((start - when) / DAY));
        seen(when);
        if (start && start <= now) p.shows.set(e.id, Math.max(p.shows.get(e.id) || 0, start));
      }
      if (scan) { p.scan = Math.max(p.scan || 0, scan); p.shows.set(e.id, Math.max(p.shows.get(e.id) || 0, start && start <= now ? start : scan)); seen(scan); }
    }
    for (const a of did.get(s.id) || []) seen(at(a.created_at));
    base.set(s.id, p);
  }
  // A friend counts once they confirm their email or buy, never on signup, and never if they are an artist, a promoter or staff.
  const friends = new Map();
  for (const s of subs) {
    const r = s.referred_by, me = base.get(s.id);
    if (!r || r === s.id || !sub.has(r) || me.role || !(s.email_confirmed_at || me.boughtAt)) continue;
    friends.set(r, (friends.get(r) || 0) + 1);
  }

  const profiles = new Map(), counts = { Loyal: 0, Buyer: 0, Active: 0, New: 0 };
  for (const s of subs) {
    const p = base.get(s.id), music = (did.get(s.id) || []);
    const shows12 = [...p.shows.values()].filter((t) => t >= year).length, pals = friends.get(s.id) || 0;
    const n = (types) => music.filter((a) => types.includes(a.type)).length;
    let level, why;
    if (p.role) { level = p.role; why = "Kept out of the fan count"; }
    else if (shows12 >= 2) { level = "Loyal"; why = shows12 + " shows in 12 months"; }
    else if (p.boughtAt && p.boughtAt >= year && pals) { level = "Loyal"; why = "Bought a ticket and brought " + (pals === 1 ? "a friend" : pals + " friends"); }
    else if (p.boughtAt) { level = "Buyer"; why = "One more show, or one friend, makes them loyal"; }
    else if (p.scan >= recent || music.some((a) => at(a.created_at) >= recent)) { level = "Active"; why = p.scan >= recent ? "Came on the guest list in the last 90 days" : "Used the music in the last 90 days"; }
    else { level = "New"; why = "Joined, nothing else yet"; }
    if (music.length && level === "Active" && why.startsWith("Used") && !music.some((a) => a.type !== "email_open" && at(a.created_at) >= recent)) why = "Opened an email in the last 90 days";
    // People who unsubscribed keep their level but leave the count, because we can't reach them.
    if (!p.role && s.status === "active") counts[level]++;
    profiles.set(s.id, { level, why, tickets_bought: p.tickets, spent: Math.round(p.spent * 100) / 100, shows_total: p.shows.size, friends: pals, two_day: p.pass,
      days_early: p.early, links: [...p.links].join(", "), unlocked: n(["track_unlock"]), downloaded: n(["download", "show_track_download"]), texts: !!s.sms_consent, last_active: p.last ? new Date(p.last).toISOString() : null });
  }
  return { profiles, loyalty: { goal: GOAL, total: LEVELS.reduce((t, k) => t + counts[k], 0), ...counts } };
}
