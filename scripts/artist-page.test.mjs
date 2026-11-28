// Artist pages (/a/<name>): the rules for who gets a live page, plus guards that keep the function read-only.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { slugify, freeSlug, onLineup, isSecret, publicBookings, TOFTU_ID, upcoming, pickProfile, publicLinks, ticketLink, SLUG_RE } from "../supabase/functions/artist-page/page.mjs";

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
  [TOFTU_ID]: { id: TOFTU_ID, ...pub, slug: "t-o-f-t-u" } };
const nightsByEvent = {
  // "Secret Act" is on the published lineup too, so only the secret rule keeps it off.
  ok: [{ lineup: [{ name: "DJ One" }, { name: "Hidden Kid" }, { name: "Secret Act" }], lineup_full: [{ name: "Secret Act", secret: true }] }],
  draft: [{ lineup: [{ name: "DJ One" }] }], private: [{ lineup: [{ name: "DJ One" }] }], inactive: [{ lineup: [{ name: "DJ One" }] }],
  unpublished: [{ lineup: [{ name: "DJ One" }] }], slugtoftu: [{ lineup: [{ name: "DJ One" }] }], [TOFTU_ID]: [{ lineup: [{ name: "DJ One" }] }],
};
const inv = (o) => ({ id: o.name + o.event_id, claimed_at: "2026-11-01", revoked_at: null, profile_hidden: false, ...o });
const got = (list) => publicBookings({ invites: list, events, nightsByEvent }).map((i) => i.id);
assert.deepEqual(got([inv({ name: "DJ One", event_id: "ok" })]), ["DJ Oneok"]);
assert.deepEqual(got([inv({ name: "DJ One", event_id: "draft" })]), [], "unapproved show stays off");
assert.deepEqual(got([inv({ name: "Secret Act", event_id: "ok" })]), [], "secret act stays off even when it is on the published lineup");
assert.deepEqual(got([inv({ name: "DJ One", event_id: "private" })]), [], "private show stays off");
assert.deepEqual(got([inv({ name: "DJ One", event_id: "inactive" })]), [], "inactive show stays off");
assert.deepEqual(got([inv({ name: "DJ One", event_id: "unpublished" })]), [], "show without a published page stays off");
assert.deepEqual(got([inv({ name: "DJ One", event_id: TOFTU_ID })]), [], "T.O.F.T.U. (by id) stays off");
assert.deepEqual(got([inv({ name: "DJ One", event_id: "slugtoftu" })]), [], "T.O.F.T.U. (by slug underground) stays off");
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
// T.O.F.T.U. is never read into a page, and no page address is made from a T.O.F.T.U. pass alone.
assert.match(fn, /TOFTU_ID/);
assert.doesNotMatch(read("supabase/functions/artist-page/page.mjs"), /\/underground\//);
const sql = read("supabase/migrations/0061_artist_pages.sql");
assert.match(sql, /63b511f3-d838-404f-9c2e-5d4b98fbf013/);
assert.match(sql, /revoke all on table public\.artist_pages from anon, authenticated, public/);
// The artist home only writes the page address, never bookings, tracks or the pass.
const acct = read("supabase/functions/account/index.ts");
const home = acct.slice(acct.indexOf("async function artistHome"), acct.indexOf("// ---- the home page ----"));
assert.match(home, /from\("artist_pages"\)\.insert/);
assert.doesNotMatch(home.replace(/from\("artist_pages"\)\.insert/, ""), /\.(insert|update|upsert|delete|remove)\(/);
// Pass page and the functions behind it are untouched by this feature.
assert.doesNotMatch(read("site/assets/artist.js"), /artist-page/);
assert.doesNotMatch(read("site/assets/a.js"), /innerHTML\s*=\s*a\.(bio|name)/);
console.log("artist-page tests passed");
