// The signed-out /promoter.html start screen: pitch and an honest fee line, then the email form, then the 4 steps.
// Fails if the fee line or steps leave the built start screen, if the form drops below the steps, or if the fee stops matching fees.js.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const fail = (m) => { console.error("promoter start test failed: " + m); process.exit(1); };

const js = readFileSync(join(dist, "assets/promoter.js"), "utf8");
const a = js.indexOf("function signin()"), b = js.indexOf("function home()", a);
if (a < 0 || b < 0) fail("signin() not found in dist/assets/promoter.js");
const s = js.slice(a, b);
const at = (needle) => { const i = s.indexOf(needle); if (i < 0) fail("start screen is missing " + needle); return i; };

const form = at("<form id=f1");
const fee = at("$1.50 a ticket, paid by the buyer");
at("Plus card processing.");
at("href=fees.html");
at("You keep your full ticket price.");
const pitch = at("<p class=pitch>");
const steps = at("<ol class=hows>");
for (const l of ["Sign up", "Upload your kit", "Go live", "Get paid"]) at("<b>" + l + "</b>");
if (/pv-page|class=preview/.test(s)) fail("the sample screens live on the homepage only");
for (const [n, i] of [["pitch", pitch], ["fee line", fee]]) if (i > form) fail(n + " must sit above the email form");
if (steps < form) fail("the steps must sit below the email form, so the form is on the first screen");
if (/noindex/.test(readFileSync(join(dist, "promoter.html"), "utf8"))) fail("Google should be able to list the Sell tickets page");
// Sign-in stays the same: honeypot, Turnstile on focus, same endpoint action.
at("hp_field"); at('loadTurnstile, { once: true }'); at('a: "open"');

const ctx = {}; vm.createContext(ctx);
vm.runInContext(readFileSync(join(root, "site/assets/fees.js"), "utf8") + ";this.F=SubductionFees;", ctx);
if (ctx.F.feeCents(2500) !== 261) fail("feeCents(2500) should be 261");
if (ctx.F.checkoutTotal(2500, 1) !== 2761) fail("checkoutTotal(2500, 1) should be 2761");
if (!/PLATFORM = 150/.test(readFileSync(join(root, "site/assets/fees.js"), "utf8"))) fail("fees.js flat fee is no longer $1.50, update the start screen fee line");

console.log("promoter start ok: pitch and fee line above the form, steps below it, sign-in untouched");
