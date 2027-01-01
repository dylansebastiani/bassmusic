// Staff tickets ride on the existing free-ticket action in the door function, told apart by their list name.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const js = read("site/assets/admin.js"), door = read("supabase/functions/door/index.ts");

const src = js.match(/var STAFF = .*\n\s+function asStaff.*\n/)[0];
const asStaff = new Function(src + "return asStaff;")();
const as = (kind, list) => { const g = asStaff({ kind, list }); return [g.kind, g.job]; };
assert.deepEqual(as("guest", "Staff"), ["staff", ""]);
assert.deepEqual(as("guest", "Staff: Bar"), ["staff", "Bar"]);
assert.deepEqual(as("guest", "Staffordshire crew"), ["guest", undefined]);   // a promoter's own list stays a guest list
assert.deepEqual(as("guest", null), ["guest", undefined]);
assert.deepEqual(as("paid", "Staff"), ["paid", undefined]);

// Staff tickets must stay free comps (never counted against the 150 a night) and keep the list name.
assert.match(door, /comp_list: list, created_by: admin!\.id/);
assert.match(door, /ticket_issue", \{ p_order: o\.id, p_status: "comp" \}/);
console.log("staff-tickets: ok");
