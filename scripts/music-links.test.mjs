// Track links on Show music: what gets stored, what gets refused, and that the save is owner-only and hands-off safe.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanMusicLinks, musicKind } from "../supabase/functions/_shared/music_links.mjs";

assert.deepEqual(cleanMusicLinks("soundcloud.com/crew/track  https://drive.google.com/drive/folders/abc#x").links, ["https://soundcloud.com/crew/track", "https://drive.google.com/drive/folders/abc"]);
assert.deepEqual(cleanMusicLinks(["http://www.dropbox.com/s/1/a.wav?dl=0", "http://www.dropbox.com/s/1/a.wav?dl=0"]).links, ["https://www.dropbox.com/s/1/a.wav?dl=0"], "http becomes https, repeats drop out");
for (const bad of ["javascript:alert(1)", "not a link", "https://user:pw@host.com/x", "https://host.com/?to=me@example.com", "ftp://host.com/a", "https://localhost/a"]) assert.ok(cleanMusicLinks([bad]).error, bad + " is refused");
assert.ok(cleanMusicLinks(Array.from({ length: 11 }, (_, i) => "https://soundcloud.com/a/" + i)).error, "more than 10 is refused");
assert.ok(cleanMusicLinks(["https://a.com/" + "x".repeat(300)]).error);
assert.deepEqual(cleanMusicLinks("").links, []);
assert.equal(musicKind("https://on.soundcloud.com/abc"), "soundcloud"); assert.equal(musicKind("https://drive.google.com/x"), "drive");
assert.equal(musicKind("https://notsoundcloud.com.evil.io/x"), "link"); assert.equal(musicKind("https://example.com"), "link");

const fn = readFileSync(new URL("../supabase/functions/promoter/index.ts", import.meta.url), "utf8");
const blk = fn.slice(fn.indexOf('if (a === "music-links")'), fn.indexOf('if (a === "kit-save")'));
assert.ok(blk.length > 50 && /canManage\(st, companyId\)/.test(blk) && /handsOffShow\(/.test(blk) && /UNDERGROUND_EVENT_ID/.test(blk), "music links: owner only, never T.O.F.T.U.");
assert.ok(/cleanMusicLinks\(/.test(blk) && !/fetch\(/.test(blk), "music links are cleaned and never fetched");
assert.ok(/music_links = show\.kit\.music_links/.test(fn), "saving the flyer kit keeps the track links");
console.log("music-links ok");
