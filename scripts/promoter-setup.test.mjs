// Show setup boxes: one price works, prices can be removed, the city is "City, ST", secret addresses stay private.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const js = readFileSync(new URL("../site/assets/promoter.js", import.meta.url), "utf8");
const fn = readFileSync(new URL("../supabase/functions/promoter/index.ts", import.meta.url), "utf8");
assert.match(js, /tiers: \[\{ name: "General", price: "", qty: "" \}\] \}; \}\);/, "a new ticket starts with one price");
assert.match(js, /data-rmp=/, "a price can be removed");
assert.match(js, /tt\.tiers\.unshift\(\{ name: "Early bird"/, "a second price goes on top as Early bird");
assert.match(js, /Each price needs a dollar amount and how many/, "a half-filled price is flagged, not silently dropped");
assert.match(js, /fetch\("\/assets\/cities\.json"\)/, "city list comes from the city pages");
assert.match(fn, /return no\("Add the city and state, like Peoria, IL\."\)/, "server requires City, ST");
assert.match(fn, /venue_full: secret \? clean\(s\.secret_venue, 120\) : null, address_full: secret \? clean\(s\.secret_address, 200\) : null/, "secret address goes to the private columns");
assert.match(fn, /canManage\(st, s\.company_id\) && s\.location_secret \? \{ secret_venue/, "private address only comes back to people who can change the show");
assert.doesNotMatch(js.slice(js.indexOf("function startDraft"), js.indexOf("function question")), /kit\.secret/, "secret address never lives in the kit");
console.log("promoter-setup checks passed");
