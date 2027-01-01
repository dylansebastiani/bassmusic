// Fast sanity checks run before every push. Build, then make sure every page
// parses, carries its config, stays under the festival weight budget and never
// leaks a server-side secret into the browser bundle.
import { execSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

const root = new URL("..", import.meta.url).pathname;
execSync("node scripts/build.mjs", { cwd: root, stdio: "inherit", env: { ...process.env, SUPABASE_URL: process.env.SUPABASE_URL || "https://example.supabase.co" } });
execSync("node scripts/catalog.mjs --check", { cwd: root, stdio: "inherit" });
execSync("node scripts/verify-artist-pass.mjs", { cwd: root, stdio: "inherit" });
const dist = join(root, "dist");
let bad = 0;
const fail = (m) => { console.error("FAIL", m); bad++; };

for (const f of readdirSync(dist).filter((x) => x.endsWith(".html"))) {
  const html = readFileSync(join(dist, f), "utf8");
  const kb = statSync(join(dist, f)).size / 1024;
  if (kb > 150) fail(`${f} is ${kb.toFixed(0)}KB (limit 150KB)`);
  if (html.includes("<!--CONFIG-->")) fail(`${f}: config was not injected`);
  if (/service_role|SERVICE_ROLE|BREVO_API_KEY|TURNSTILE_SECRET|IP_SALT/.test(html)) fail(`${f}: server secret name appears in page`);
  for (const m of html.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/g)) {
    try { new vm.Script(m[1]); } catch (e) { fail(`${f}: script does not parse: ${e.message}`); }
  }
  if (!/<label[\s>]/.test(html) && /<input/.test(html)) fail(`${f}: inputs without <label>`);
  // Pages with a sign-in or member-typed content carry a Content-Security-Policy (GitHub Pages can't send the header).
  if (/^(a|admin|bonus|collection|in|link|me|people|promoter|recap|shows|shows-review|shows-send|studio|tickets|ticket|friend|door|pass|show|artist|demo)\.html$/.test(f) && !/http-equiv="Content-Security-Policy"/.test(html)) fail(`${f}: missing Content-Security-Policy meta`);
  if (/^(admin|me|people|promoter|recap|shows-review|studio)\.html$/.test(f) && !html.includes("window.top!==window.self")) fail(`${f}: missing the no-frame guard`);
}
// The functions must never ship a secret literal either.
for (const dir of readdirSync(join(root, "supabase/functions"))) {
  const p = join(root, "supabase/functions", dir);
  if (!statSync(p).isDirectory()) continue;
  for (const f of readdirSync(p).filter((x) => x.endsWith(".ts"))) {
    const src = readFileSync(join(p, f), "utf8");
    if (/xkeysib-[a-z0-9]{10,}/i.test(src)) fail(`${dir}/${f}: looks like a Brevo key is hard-coded`);
    if (/eyJ[A-Za-z0-9_-]{30,}\./.test(src)) fail(`${dir}/${f}: looks like a JWT is hard-coded`);
  }
}
execSync("node scripts/artist-waitlist.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/directory.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/seo.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/submit.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/shows-fast.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/signin-code.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/staff-tickets.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/staff-tap-signin.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/show-alerts.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/fan-cards.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/referrals.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/session-trust.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/promoter-signin.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/promoter-setup.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/street-links.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/security-hardening.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/toftu-adjacent.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/reveal.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/fees.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/crowd-access.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/sales-access.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/show-stats.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/music-links.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/event-schema.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/show-wide.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/promoter-home.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/address.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/site-nav.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/homepage-clean.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/artists-copy.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/people-links.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/promoter-start.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/sample-show.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/page-art.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/artist-page.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/checkout-retry.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/friend-tickets.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/refunds.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/cart-reminder.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/show-steps.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/pixel-links.test.mjs", { cwd: root, stdio: "inherit" });
execSync("node scripts/fan-levels.test.mjs", { cwd: root, stdio: "inherit" });
if (bad) { console.error(`${bad} problem(s)`); process.exit(1); }
console.log("check passed");
