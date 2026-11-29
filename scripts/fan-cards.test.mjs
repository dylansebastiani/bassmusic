// Fan show cards (site/assets/fan.js) on My account and My collection.
// Fails if the countdown says the wrong thing, if the calendar file leaks more than public facts,
// or if My account / My collection stop loading the cards.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
const box = { module: { exports: {} }, Intl, Date, Math, String, Number };
vm.runInNewContext(read("../site/assets/fan.js"), box);
const Fan = box.module.exports;

const at = (iso) => Date.parse(iso);
const show = (when, ends) => ({ show: "Fault Line", when, ends: ends || when, city: "Peoria, IL", nights: ["Fri Jan 8"], starts: [when], link: "https://subduction.art/fault-line", secret: true });
// Days count by the Chicago calendar, not 24-hour blocks.
assert.equal(Fan.countdown(show("2027-01-09T03:00:00Z"), at("2026-11-28T18:00:00Z")).big, "41");
assert.equal(Fan.countdown(show("2026-11-30T03:00:00Z"), at("2026-11-28T18:00:00Z")).big, "Tomorrow");
assert.match(Fan.countdown(show("2026-11-29T03:00:00Z"), at("2026-11-28T20:00:00Z")).big, /^7h 0m$/);
assert.equal(Fan.countdown(show("2026-11-29T03:00:00Z", "2026-11-29T03:00:00Z"), at("2026-11-29T05:00:00Z")).big, "On now");

const ics = Fan.ics(show("2027-01-09T03:00:00Z"));
assert.match(ics, /SUMMARY:Fault Line/);
assert.match(ics, /LOCATION:Secret location\\, Peoria\\, IL/);
assert.match(ics, /TRIGGER:-P1D/);
assert.doesNotMatch(ics, /venue|address|token/i);

for (const [page, js] of [["../site/me.html", "fan.js"], ["../site/collection.html", "fan.js"]]) {
  const html = read(page);
  assert.ok(html.includes("assets/" + js) && html.includes("assets/fan.css"), page + " loads the fan cards");
}
assert.match(read("../site/assets/me.js"), /Fan\.draw\(\$\("fanShows"\)/);
assert.match(read("../site/assets/collection.js"), /Fan\.draw\(\$\("fanTop"\)/);
// The account function only adds public show facts to the fan's tickets. Never the venue or address.
const acct = read("../supabase/functions/account/index.ts");
const fanEv = acct.match(/db\.from\("events"\)\.select\("([^"]+)"\)\.in\("id", eventIds\)/)[1];
assert.doesNotMatch(fanEv, /venue|address/);
console.log("fan cards ok");
// The vault: big player, artwork grid, unreleased vs downloads filter, and the wall still gates play and download.
const colJs = read("../site/assets/collection.js");
assert.ok(read("../site/collection.html").includes("assets/vault.css"), "collection loads the vault styles");
for (const bit of ['id="vGrid"', 'data-f="free"', "nowCard(", 'class="btn dl v-dl"', "wallForm()"]) assert.ok(colJs.includes(bit), "vault keeps " + bit);
assert.ok(/open \? player\(k\)/.test(colJs), "no player until the track is unlocked");
console.log("vault ok");

// Artist free tracks play the small MP3 copy (only when it was made from this exact file); Download stays the original WAV.
const colFn = read("../supabase/functions/collection/index.ts");
assert.ok(/stream_path && p\.stream_of === p\.path \? p\.stream_path : p\.path/.test(colFn), "play uses the matching MP3 copy");
assert.ok(colFn.includes("pSign(showRows.map((r) => playOf(r.p)))") && colFn.includes("audio_url: pAudio.get(playOf(p))"), "audio links come from the MP3");
assert.ok(colFn.includes('createSignedUrl(p.path, 600, { download: name })') && colFn.includes("download_url: pDl.get(p.path)"), "download stays the original file");
// Loading states: the track page never waits on two calls, and the player says it's loading.
const tJs = read("../site/assets/t.js");
assert.ok(!read("../site/t.html").includes("One sec"), "no 'One sec' on the track page");
assert.ok(/go\(\);\s*\n\s*S\.get\("playlist"/.test(tJs), "artist track starts before the cover lookup");
assert.ok(colJs.includes('"waiting"') && colJs.includes('classList.add("loading")'), "player shows a loading state");
console.log("fast play ok");
