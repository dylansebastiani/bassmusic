// Step counting on show pages: only known steps get through, nothing personal, and the held T.O.F.T.U. files stay as they were.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { cleanStep, isBot } from "../supabase/functions/show-steps/logic.mjs";
const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const v = "11111111-2222-4333-8444-555555555555";
assert.deepEqual(cleanStep({ slug: "underground", visit: v, step: "pick", detail: "pass", device: "phone", source: "instagram", ref: "flyerfri" }),
  { event_slug: "underground", visit: v, step: "pick", detail: "pass", device: "phone", source: "instagram", ref: "flyerfri" });
assert.equal(cleanStep({ slug: "a", visit: v, step: "drop table" }), null);
assert.equal(cleanStep({ slug: "a", visit: "me@x.com", step: "view" }), null);
assert.equal(cleanStep({ slug: "a", visit: v, step: "error", detail: "me@x.com said no" }), null);
assert.equal(cleanStep({ slug: "a", visit: v, step: "view", detail: "me@x.com", source: "me@x.com" }).source, null);
assert.equal(cleanStep({ slug: "a", visit: v, step: "view", detail: "me@x.com" }).detail, "");
assert.equal(cleanStep(null), null);
assert.equal(isBot("facebookexternalhit/1.1"), true);
assert.equal(isBot("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Instagram 350.0"), false);

// The counter loads last, on the built show pages only. The T.O.F.T.U. source page doesn't carry it.
assert.equal(read("site/tickets.html").includes("steps.js"), false);
for (const f of ["dist/tickets.html", "dist/show.html", "dist/underground/index.html"]) {
  const h = read(f); assert.equal(h.split("assets/steps.js").length, 2, f);
  assert.ok(h.indexOf("assets/steps.js") > h.search(/assets\/(tickets|show)\.js/), f);
}
assert.equal(read("dist/ticket.html").includes("steps.js"), false);
assert.equal(read("dist/index.html").includes("steps.js"), false);

// Staff view: no leak is called on a handful of visits, and the worst step wins once there are enough.
const ctx = { window: {} }; vm.runInNewContext(read("site/assets/staff-stats.js"), ctx);
const leak = ctx.window.StaffStats.biggestLeak;
assert.equal(leak({ opened: 49, tickets: 5, picked: 1, form: 1, pay: 1, paid: 0 }), null);
assert.equal(leak({ opened: 200, tickets: 150, picked: 40, form: 35, pay: 30, paid: 25 }).key, "picked");
assert.equal(leak({ opened: 60, tickets: 50, picked: 40, form: 10, pay: 2, paid: 0 }).key, "form"); // 2 people is too few to blame payment
console.log("show steps ok");
