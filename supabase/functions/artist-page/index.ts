// Artist pages: subduction.art/a/<name>. Public and read-only.
// One page per artist (per email), built from what they already have on their artist pass: profile, tracks,
// free downloads, and upcoming shows with their own sell link. It never writes anything, and never touches
// checkout, tickets, ticket emails, passes, the door or Stripe. Self-contained (no shared imports) so a deploy
// can't disturb the ticketing functions.
//   GET ?s=<slug>     one page: name, photo, sound, hometown, bio, links, tracks (1-hour stream links), shows with flyers
//   GET ?a=list       every live page (slug, name, photo) so the site build can give each a real address
// A page is live only when the artist is on the published lineup of an approved show, didn't hide their profile,
// and isn't marked secret. Their rider, legal name, email and phone are never read into the answer.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { SLUG_RE, publicBookings, trackBookings, showCard, pickProfile, publicLinks, upcoming } from "./page.mjs";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const SITE = (Deno.env.get("SITE_URL") || "https://subduction.art").replace(/\/$/, "");
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
const json = (body: unknown, status = 200, cache = "public, max-age=300") =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": cache, ...CORS } });
const lc = (s: unknown) => String(s || "").trim().toLowerCase();
const photoUrl = (path: string | null | undefined) => (path ? db.storage.from("artist-photos").getPublicUrl(path).data.publicUrl : null);
const INV_COLS = "id,event_id,email,name,claimed_at,revoked_at,profile_hidden,photo_path,bio,hometown,genre,links,sell_ref,created_at";

type Inv = Record<string, any>;
// Everything the rules need about a set of bookings, in four queries.
async function context(invites: Inv[]) {
  const evIds = [...new Set(invites.map((i) => i.event_id).filter(Boolean))];
  if (!evIds.length) return { events: {}, nightsByEvent: {}, legacy: new Set<string>() };
  const [{ data: evs }, { data: ns }] = await Promise.all([
    db.from("events").select("id,slug,name,city,review_status,is_public,is_active,page_published_at,company_id,poster_url,share_url,hub_image").in("id", evIds),
    db.from("ticket_nights").select("event_id,label,starts_at,sort,lineup,lineup_full").in("event_id", evIds).order("sort"),
  ]);
  const events: Record<string, any> = {}; (evs || []).forEach((e) => { events[e.id] = e; });
  const nightsByEvent: Record<string, any[]> = {}; (ns || []).forEach((n) => { (nightsByEvent[n.event_id] ||= []).push(n); });
  const coIds = [...new Set((evs || []).map((e) => e.company_id).filter(Boolean))];
  const legacy = new Set<string>();
  if (coIds.length) ((await db.from("companies").select("id,legacy_stripe").in("id", coIds)).data || []).forEach((c) => { if (c.legacy_stripe) legacy.add(c.id); });
  return { events, nightsByEvent, legacy };
}
async function accountProfile(email: string) {
  const { data: sub } = await db.from("subscribers").select("id").ilike("email", email.replace(/[\\%_]/g, "\\$&")).limit(1).maybeSingle();
  if (!sub) return null;
  return (await db.from("artist_profiles").select("name,bio,hometown,genre,links,photo_path").eq("subscriber_id", sub.id).maybeSingle()).data;
}

async function page(slug: string) {
  const { data: pg } = await db.from("artist_pages").select("email,slug,hidden").eq("slug", slug).maybeSingle();
  if (!pg || pg.hidden) return null;
  const email = lc(pg.email);
  const { data: invites } = await db.from("artist_invites").select(INV_COLS).ilike("email", email.replace(/[\\%_]/g, "\\$&")).order("created_at", { ascending: false });
  // The booking rules and the account profile don't depend on each other, so fetch them together.
  const [ctx, acct] = await Promise.all([context(invites || []), accountProfile(email)]);
  const bookings: Inv[] = publicBookings({ invites: invites || [], ...ctx });
  if (!bookings.length) return null;
  const prof = pickProfile(acct, bookings) || {};
  const name = (acct?.name || bookings[0].name || "").trim();

  // Their tracks across every public booking (T.O.F.T.U. included, never secret acts), newest first. Stream links last an hour (same as the show pages).
  const trackIds = (trackBookings(bookings, ctx.events) as Inv[]).map((b) => b.id);
  const { data: tr } = trackIds.length ? await db.from("playlist_tracks").select("id,path,stream_path,stream_of,title,artist,free_download,art_path,created_at")
    .in("invite_id", trackIds).order("created_at", { ascending: false }).limit(40) : { data: [] as any[] };
  // Play the small MP3 copy when it was made from the current file (see 0062), else the original upload.
  const rows = (tr || []).map((t) => ({ ...t, play: t.stream_path && t.stream_of === t.path ? t.stream_path : t.path }));
  const [{ data: sAudio }, { data: sArt }] = await Promise.all([
    rows.length ? db.storage.from("playlists").createSignedUrls(rows.map((t) => t.play), 3600) : Promise.resolve({ data: [] as any[] }),
    rows.some((t) => t.art_path) ? db.storage.from("playlists").createSignedUrls(rows.map((t) => t.art_path).filter(Boolean), 3600) : Promise.resolve({ data: [] as any[] }),
  ]);
  const audio = new Map((sAudio || []).filter((x: any) => x.path && x.signedUrl).map((x: any) => [x.path, x.signedUrl]));
  const art = new Map((sArt || []).filter((x: any) => x.path && x.signedUrl).map((x: any) => [x.path, x.signedUrl]));
  const tracks = rows.filter((t) => audio.has(t.play)).map((t) => ({
    title: t.title, artist: t.artist || name, audio_url: audio.get(t.play), artwork_url: (t.art_path && art.get(t.art_path)) || null,
    // A stable name for the cover (its random file name), so the site build can keep a small copy of it.
    art_key: t.art_path ? String(t.art_path).split("/").pop()!.replace(/\.[a-z0-9]+$/i, "") : null,
    dl: t.free_download ? t.id : null,
  }));

  // Upcoming shows they're on, soonest first, each with their own ticket link (T.O.F.T.U.: name, city, dates, /underground/ only).
  const shows = bookings.filter((b) => upcoming(ctx.nightsByEvent[b.event_id])).map((b) => {
    const ev = (ctx.events as any)[b.event_id], nights = (ctx.nightsByEvent as any)[b.event_id] || [];
    return showCard(SITE, ev, nights, b, ctx.legacy.has(ev.company_id));
  }).sort((a, b) => String(a.when).localeCompare(String(b.when))).slice(0, 12);

  return { slug: pg.slug, url: `${SITE}/a/${pg.slug}`, name, photo_url: photoUrl(prof.photo_path), genre: prof.genre || null, hometown: prof.hometown || null,
    bio: prof.bio ? String(prof.bio).slice(0, 1200) : null, links: publicLinks(prof.links), tracks, shows };
}

async function list() {
  const { data: pages } = await db.from("artist_pages").select("email,slug").eq("hidden", false).limit(2000);
  if (!(pages || []).length) return [];
  const { data: invites } = await db.from("artist_invites").select(INV_COLS).is("revoked_at", null).not("claimed_at", "is", null).limit(5000);
  const ctx = await context(invites || []);
  const byEmail: Record<string, Inv[]> = {};
  for (const i of invites || []) (byEmail[lc(i.email)] ||= []).push(i);
  const out: { slug: string; name: string; photo_url: string | null }[] = [];
  for (const p of pages || []) {
    const b: Inv[] = publicBookings({ invites: byEmail[lc(p.email)] || [], ...ctx });
    if (!b.length) continue;
    const prof = pickProfile(null, b);
    out.push({ slug: p.slug, name: b[0].name, photo_url: photoUrl(prof?.photo_path) });
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "GET") return json({ error: "Not found" }, 404, "no-store");
  const u = new URL(req.url);
  try {
    if (u.searchParams.get("a") === "list") return json({ pages: await list() });
    const slug = lc(u.searchParams.get("s"));
    if (!SLUG_RE.test(slug)) return json({ error: "Not found" }, 404);
    const p = await page(slug);
    return p ? json(p) : json({ error: "Not found" }, 404, "public, max-age=60");
  } catch (e) {
    console.error("artist-page", (e as Error).message);
    return json({ error: "Something went wrong. Try again." }, 500, "no-store");
  }
});
