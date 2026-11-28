// Artist pages (/a/<name>): the rules for who gets a live page, plus guards that keep the function read-only.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { slugify, freeSlug, onLineup, isSecret, publicBookings, trackBookings, showCard, showFlyer, TOFTU_ID, TOFTU_FLYER, upcoming, pickProfile, publicLinks, ticketLink, SLUG_RE } from "../supabase/functions/artist-page/page.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

// Slugs
assert.equal(slugify("PATCHES."), "patches");
assert.equal(slugify("Treegaud b2b Waylo"), "treegaud-b2b-waylo");
assert.equal(slugify("Dr. Lee"), "dr-lee");
assert.equal(slugify("Señor Bass"), "senor-bass");
assert.equal(slugify("!!!"), "artist");
assert.ok(SLUG_RE.test(slugify("x".repeat(90))));
assert.equal(freeSlug("ekim", ["ekim", "ekim-2"]), "ekim-3");
assert.equal(freeSlug("ekim", ["other"]), "ekim");

// Lineup match is whole words, never part of a word, never a TBA slot
const lineup = [{ name: "TREEGAUD B2B WAYLO" }, { name: "EKIM x B3RMUDA" }, { name: "Special Guest", tba: true }];
assert.equal(onLineup("Treegaud", lineup), true);
assert.equal(onLineup("Tree", lineup), false);
assert.equal(onLineup("b3rmuda", lineup), true);
assert.equal(onLineup("Special Guest", lineup), false);
assert.equal(isSecret("Big Name", [{ lineup_full: [{ name: "BIG NAME", secret: true }] }]), true);

// Who gets a public page
const pub = { review_status: "approved", is_public: true, is_active: true, page_published_at: "2026-11-01", slug: "fault-line" };
const events = { ok: { id: "ok", ...pub }, draft: { id: "draft", ...pub, review_status: "submitted" },
  private: { id: "private", ...pub, is_public: false }, inactive: { id: "inactive", ...pub, is_active: false },
  unpublished: { id: "unpublished", ...pub, page_published_at: null }, slugtoftu: { id: "slugtoftu", ...pub, slug: "underground" },
  // T.O.F.T.U. is a legacy show: no published page, not in the directory. It still lists for its lineup acts.
  [TOFTU_ID]: { id: TOFTU_ID, slug: "underground", name: "T.O.F.T.U.", city: "Peoria, IL", review_status: "approved", is_public: false, is_active: true, page_published_at: null,
    company_id: "co", location_secret: "Hangovers, 123 Secret St", poster_url: "https://x.supabase.co/storage/v1/object/sign/flyer.jpg?token=abc", share_url: "https://subduction.art/toftu.jpg", hub_image: null } };
const nightsByEvent = {
  // "Secret Act" is on the published lineup too, so only the secret rule keeps it off.
  ok: [{ lineup: [{ name: "DJ One" }, { name: "Hidden Kid" }, { name: "Secret Act" }], lineup_full: [{ name: "Secret Act", secret: true }] }],
  draft: [{ lineup: [{ name: "DJ One" }] }], private: [{ lineup: [{ name: "DJ One" }] }], inactive: [{ lineup: [{ name: "DJ One" }] }],
  unpublished: [{ lineup: [{ name: "DJ One" }] }], slugtoftu: [{ lineup: [{ name: "DJ One" }] }],
  [TOFTU_ID]: [{ label: "Fri Jan 8", starts_at: "2027-01-09T02:00:00Z", lineup: [{ name: "DJ One" }, { name: "Big Guest" }], lineup_full: [{ name: "Big Guest", secret: true }] },
    { label: "Sat Jan 9", starts_at: "2027-01-10T02:00:00Z", lineup: [{ name: "DJ One" }] }],
};
const inv = (o) => ({ id: o.name + o.event_id, claimed_at: "2026-11-01", revoked_at: null, profile_hidden: false, ...o });
const got = (list) => publicBookings({ invites: list, events, nightsByEvent }).map((i) => i.id);
assert.deepEqual(got([inv({ name: "DJ One", event_id: "ok" })]), ["DJ Oneok"]);
assert.deepEqual(got([inv({ name: "DJ One", event_id: "draft" })]), [], "unapproved show stays off");
assert.deepEqual(got([inv({ name: "Secret Act", event_id: "ok" })]), [], "secret act stays off even when it is on the published lineup");
assert.deepEqual(got([inv({ name: "DJ One", event_id: "private" })]), [], "private show stays off");
assert.deepEqual(got([inv({ name: "DJ One", event_id: "inactive" })]), [], "inactive show stays off");
assert.deepEqual(got([inv({ name: "DJ One", event_id: "unpublished" })]), [], "show without a published page stays off");
// T.O.F.T.U.: lineup acts list it, secret acts and acts not on its lineup don't.
assert.deepEqual(got([inv({ name: "DJ One", event_id: TOFTU_ID })]), ["DJ One" + TOFTU_ID], "T.O.F.T.U. lineup act lists it");
assert.deepEqual(got([inv({ name: "DJ One", event_id: "slugtoftu" })]), ["DJ Oneslugtoftu"], "T.O.F.T.U. by slug lists too");
assert.deepEqual(got([inv({ name: "Big Guest", event_id: TOFTU_ID })]), [], "T.O.F.T.U. secret act stays off");
assert.deepEqual(got([inv({ name: "Nobody", event_id: TOFTU_ID })]), [], "not on the T.O.F.T.U. lineup stays off");
// T.O.F.T.U. card: only name, city, dates, its public share image and /underground/. No location, signed URL or /go/ link, even with a sell ref.
{
  const b = inv({ name: "DJ One", event_id: TOFTU_ID, sell_ref: "djone" });
  const card = showCard("https://s", events[TOFTU_ID], nightsByEvent[TOFTU_ID], b, true);
  assert.deepEqual(card, { name: "T.O.F.T.U.", city: "Peoria, IL", when: "2027-01-09T02:00:00Z", nights: ["Fri Jan 8", "Sat Jan 9"], image: TOFTU_FLYER, url: "https://s/underground/" });
  // The share image is the public one /underground already uses, never a signed URL.
  assert.match(read("site/tickets.html"), new RegExp('og:image" content="' + TOFTU_FLYER.replace(/[.]/g, "\\.") + '"'));
  assert.match(TOFTU_FLYER, /\/object\/public\//);
  assert.equal(showFlyer(events[TOFTU_ID]), TOFTU_FLYER);
  const txt = JSON.stringify(card);
  assert.doesNotMatch(txt, /\/go\/|token=|sign\/|Secret St|Hangovers|location/);
  // A lineup act's own T.O.F.T.U. tracks play. A secret act never reaches trackBookings, so its tracks never do.
  const pubs = publicBookings({ invites: [b, inv({ name: "Big Guest", event_id: TOFTU_ID })], events, nightsByEvent });
  assert.deepEqual(trackBookings(pubs, events).map((x) => x.name), ["DJ One"]);
  // A normal show keeps its own flyer and the artist's /go/ link.
  assert.equal(showCard("https://s", { ...events.ok, name: "F", poster_url: "https://cdn/f.jpg" }, nightsByEvent.ok, inv({ name: "DJ One", event_id: "ok", sell_ref: "djone" }), false).url, "https://s/go/djone");
  assert.equal(showCard("https://s", { ...events.ok, name: "F", poster_url: "https://cdn/f'x.jpg" }, [], null, false).image, null, "unsafe flyer URL dropped");
}
assert.deepEqual(got([inv({ name: "Not Announced", event_id: "ok" })]), [], "not on the published lineup stays off");
assert.deepEqual(got([inv({ name: "Hidden Kid", event_id: "ok", profile_hidden: true })]), [], "hidden profile stays off");
assert.deepEqual(got([inv({ name: "DJ One", event_id: "ok", claimed_at: null })]), [], "unclaimed pass stays off");
assert.deepEqual(got([inv({ name: "DJ One", event_id: "ok", revoked_at: "2026-11-02" })]), [], "revoked booking stays off");

// Upcoming window: until 12 hours after the last night starts
const now = Date.parse("2027-01-10T10:00:00Z");
assert.equal(upcoming([{ starts_at: "2027-01-09T23:00:00Z" }], now), true);
assert.equal(upcoming([{ starts_at: "2027-01-08T23:00:00Z" }], now), false);

// Profile choice, links, ticket link
assert.equal(pickProfile({ bio: "acct" }, [{ bio: "pass", photo_path: "p" }]).bio, "acct");
assert.equal(pickProfile({}, [{ bio: "a" }, { bio: "b", photo_path: "p" }]).bio, "b");
assert.deepEqual(publicLinks({ instagram: "https://instagram.com/x", website: "javascript:alert(1)", tiktok: "@x" }), { instagram: "https://instagram.com/x" });
assert.equal(ticketLink("https://s", { slug: "fault-line" }, "djone", false), "https://s/go/djone");
assert.equal(ticketLink("https://s", { slug: "old-show" }, null, true), "https://s/tickets.html?e=old-show");
assert.equal(ticketLink("https://s", { slug: "fault-line" }, null, false), "https://s/fault-line");

// The public function only reads: no writes, no shared imports, and never selects contact or rider fields into answers.
const fn = read("supabase/functions/artist-page/index.ts").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
assert.doesNotMatch(fn, /\.(insert|update|upsert|delete|remove)\(/);
assert.doesNotMatch(fn, /_shared/);
assert.doesNotMatch(fn, /rider|phone|full_name|token/);
// artist-page is deployed by hand after 0061, so it stays off the automatic deploy list.
assert.doesNotMatch(read(".github/workflows/functions.yml"), /artist-page/);
// The function never reads T.O.F.T.U.'s location, and builds every show card through showCard.
assert.doesNotMatch(fn, /location|address|door_pin|sell_ref\)/);
assert.match(fn, /trackBookings\(/);
assert.match(fn, /showCard\(/);
// T.O.F.T.U. lineup artists get a page address too (Dylan, Nov 28). Going live still needs publicBookings.
assert.doesNotMatch(read("supabase/functions/account/index.ts"), /TOFTU_ID/);
assert.match(read("supabase/functions/account/index.ts"), /const live = !!pg && !pg\.hidden && publicBookings\(/);
const sql = read("supabase/migrations/0061_artist_pages.sql");
assert.doesNotMatch(sql, /63b511f3-d838-404f-9c2e-5d4b98fbf013/);
assert.match(sql, /revoke all on table public\.artist_pages from anon, authenticated, public/);
// The artist home only writes the page address, never bookings, tracks or the pass.
const acct = read("supabase/functions/account/index.ts");
const home = acct.slice(acct.indexOf("async function artistHome"), acct.indexOf("// ---- the home page ----"));
assert.match(home, /from\("artist_pages"\)\.insert/);
assert.doesNotMatch(home.replace(/from\("artist_pages"\)\.insert/, ""), /\.(insert|update|upsert|delete|remove)\(/);
// Pass page and the functions behind it are untouched by this feature.
assert.doesNotMatch(read("site/assets/artist.js"), /artist-page/);
assert.doesNotMatch(read("site/assets/a.js"), /innerHTML\s*=\s*a\.(bio|name)/);
// The build snapshot keeps titles and covers only: never a stream link or the audio itself.
{
  const b = read("scripts/build.mjs"); const snap = b.slice(b.indexOf("async function artistSnapshot"), b.indexOf("async function trackPages"));
  assert.ok(snap.length > 100, "snapshot function present");
  assert.doesNotMatch(snap.slice(snap.indexOf("tracks: (a.tracks")), /audio_url/);
  assert.doesNotMatch(snap, /\.wav|\.mp3|audio_url\)/);
}
console.log("artist-page tests passed");

// MP3 copies: only lossless uploads, redone when the file is swapped, named by track id next to the original.
{
  const { needsCopy, copyPath } = await import("./transcode.mjs");
  const t = { id: "abc", path: "e1/inv/x.wav", stream_of: null };
  if (!needsCopy(t) || needsCopy({ ...t, stream_of: t.path }) || !needsCopy({ ...t, stream_of: "e1/inv/old.wav" }) || needsCopy({ ...t, path: "e1/a.mp3" })) throw new Error("transcode: needsCopy rules");
  if (copyPath(t) !== "e1/inv/stream-abc.mp3") throw new Error("transcode: copy path");
  const src = (await import("node:fs")).readFileSync(new URL("./transcode.mjs", import.meta.url), "utf8");
  if (/method:\s*"DELETE"|\/remove/.test(src)) throw new Error("transcode must never delete uploads");
  const ap = (await import("node:fs")).readFileSync(new URL("../supabase/functions/artist-page/index.ts", import.meta.url), "utf8");
  if (!/stream_of === t\.path/.test(ap)) throw new Error("artist-page must only play an MP3 made from the current file");
  console.log("track mp3 checks passed");
}

// Artist home: booked artists edit their own profile and photo; the per-show artist link unlocks nothing by itself.
{
  const fs = await import("node:fs");
  const acc = fs.readFileSync(new URL("../supabase/functions/account/index.ts", import.meta.url), "utf8");
  const gate = acc.slice(acc.indexOf("async function canEditProfile"), acc.indexOf("async function who"));
  if (!/me\.limited/.test(gate) || !/claimed_at/.test(gate) || !/revoked_at/.test(gate)) throw new Error("profile edits need an email sign-in and a claimed, live pass");
  if (!/"\^p\/" \+ me\.id \+/.test(acc)) throw new Error("home photo paths must be pinned to the signed-in person");
  const sn = acc.slice(acc.indexOf('"show_name"'), acc.indexOf('"show_name"') + 500);
  if (!/json\(\{ name: ev\.name \}\)/.test(sn) || /select\("[^"]*(email|token|location|address)/.test(sn)) throw new Error("show_name returns the name only");
  const mejs = fs.readFileSync(new URL("../site/assets/me.js", import.meta.url), "utf8");
  if (!/#artist\(\?:=\(\[a-z0-9-\]\{1,80\}\)\)\?\$/.test(mejs)) throw new Error("me.js must handle #artist=<show>");
  console.log("artist link checks passed");
}
