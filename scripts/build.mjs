// Copies site/ to dist/ and injects config + public env into each page.
// Public env (safe to ship to the browser): SUPABASE_URL, TURNSTILE_SITE_KEY.
// The deploy workflow (.github/workflows/pages.yml) runs `npm run build` with these set.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, cpSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { fetchRefsWithRetry } from "./refs-check.mjs";
import vm from "node:vm";
import { KNOWN_CITIES, jsonInline } from "./cities.mjs";
import { withChrome } from "./chrome.mjs";
import { ROOT_PAGES, orgSchema, sitemapUrls, sitemapXml, withCanonical } from "./seo.mjs";
import { cityPath, publicCard } from "../supabase/functions/directory/listing.mjs";

const root = new URL("..", import.meta.url).pathname;
const cfg = JSON.parse(readFileSync(join(root, "config/stack.json"), "utf8"));
const pub = {
  supabaseUrl: (process.env.SUPABASE_URL || "").replace(/\/$/, ""),
  turnstileSiteKey: process.env.TURNSTILE_SITE_KEY || "",
  siteUrl: (process.env.SITE_URL || cfg.siteUrl || "").replace(/\/$/, ""),
};
if (!pub.supabaseUrl) console.warn("build: SUPABASE_URL is not set; the form will not submit.");
if (!pub.turnstileSiteKey) console.warn("build: TURNSTILE_SITE_KEY is not set; bot check is off.");

const out = join(root, "dist");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(root, "site"), out, { recursive: true });


// ---- Ad and analytics tags (Meta Pixel, Google Analytics, TikTok Pixel) ----
// Two separate sets of IDs. Only pages on the lists below get a snippet; every other page gets nothing.
// Meta and TikTok read the whole address, so they only load when every part of the link is on the OK list below: ad, share
// and promo code tags. Anything else (sign-in tokens, order ids, Brevo's _se tag with an email in it) keeps them off.
// full: the Subduction set stays off T.O.F.T.U. pages. ev: the page can send view, checkout and purchase (value only).
const TAGS = {
  subduction: { full: true, ev: true, meta: "2127463657899244", ga: "G-X6VM4P4QXW", tt: "DC4UH0RC77U703IGPCMG" },
  toftu: { full: false, ev: true, meta: "1459347406264279", ga: "G-1062B0ZQEK", tt: "DC4UIFRC77U0A5LSPRQG" },
};
const STEP_PAGES = ["show.html", "tickets.html"];
const TAG_PAGES = { "index.html": "subduction", "artists.html": "subduction", "fees.html": "subduction", "privacy.html": "subduction",
  "terms.html": "subduction", "show.html": "subduction", "t.html": "subduction", "tickets.html": "toftu",
  "promoter.html": "subduction", "shows.html": "subduction", "a.html": "subduction", "demo.html": "subduction" };
// Pages whose links can carry a sign-in or ticket key (promoter invite, test ticket, stop-alerts link): with one in the address, no tag loads at all.
const STRICT_TAG_PAGES = new Set(["promoter.html", "shows.html", "a.html", "demo.html"]);
function trackingSnippet(kind, strict) {
  const P = TAGS[kind];
  if (!P) return "";
  const cfg = JSON.stringify({ m: P.meta, g: P.ga, t: P.tt });
  const src = String.raw`(function(){
var P=__CFG__,FULL=__FULL__,EV=__EV__,T=window.Trk={};
try{if(localStorage.getItem("stack_admin"))return}catch(e){}
var q=new URLSearchParams(location.search),first=location.pathname.split("/")[1]||"";
if(q.get("preview")==="1"||q.get("test")==="1")return;
if(FULL&&(first==="underground"||q.get("e")==="underground"))return;
var OK={e:1,ref:1,src:1,utm_source:1,utm_medium:1,utm_campaign:1,utm_content:1,utm_term:1,fbclid:1,gclid:1,ttclid:1};
"code utm_id utm_source_platform utm_creative_format utm_marketing_tactic igsh igshid mibextid campaign_id adset_id ad_id gbraid wbraid gad_source gad_campaignid srsltid msclkid twclid ScCid".split(" ").forEach(function(k){OK[k]=1});
function bad(k,v){return !OK[k]||/@|cs_/i.test(v)}
function isClean(){q=new URLSearchParams(location.search);var ok=true;q.forEach(function(v,k){if(bad(k,v))ok=false});
if(/[=@]/.test(location.hash))ok=false;
var r=document.referrer;if(r.indexOf(location.origin)===0){var rh=r.split("#");if(rh[1]&&/[=@]/.test(rh[1]))ok=false;new URLSearchParams(rh[0].split("?")[1]||"").forEach(function(v,k){if(bad(k,v))ok=false})}return ok}
function cleanUrl(){var u=new URLSearchParams();q.forEach(function(v,k){if(!bad(k,v))u.append(k,v)});var s=u.toString();return location.origin+location.pathname+(s?"?"+s:"")}
var ref=document.referrer;if(ref.indexOf(location.origin)===0)ref=location.origin+ref.slice(location.origin.length).split(/[?#]/)[0];
var slug=(first&&!/\./.test(first)?first:q.get("e")||"").replace(/[^a-z0-9-]/gi,"").toLowerCase()||"show";
var gOn=false,pOn=false;
__STRICT__window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}
gtag("js",new Date());
gtag("config",P.g,{send_page_view:false,allow_ad_personalization_signals:false});
gtag("event","page_view",{page_location:cleanUrl(),page_referrer:ref,page_title:document.title});
var gs=document.createElement("script");gs.async=true;gs.src="https://www.googletagmanager.com/gtag/js?id="+P.g;document.head.appendChild(gs);gOn=true;
T.pix=function(){
if(pOn||!isClean())return;pOn=true;
!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version="2.0";n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,"script","https://connect.facebook.net/en_US/fbevents.js");
fbq("set","autoConfig",false,P.m);fbq("init",P.m);fbq("track","PageView");
!function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie"];ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e};ttq.load=function(e,n){var r="https://analytics.tiktok.com/i18n/pixel/events.js";ttq._i=ttq._i||{};ttq._i[e]=[];ttq._i[e]._u=r;ttq._t=ttq._t||{};ttq._t[e]=+new Date;ttq._o=ttq._o||{};ttq._o[e]=n||{};var s=d.createElement("script");s.type="text/javascript";s.async=!0;s.src=r+"?sdkid="+e+"&lib="+t;var x=d.getElementsByTagName("script")[0];x.parentNode.insertBefore(s,x)};ttq.load(P.t);ttq.page()}(window,document,"ttq");
};
T.pix();
if(EV){
T.view=function(){if(!pOn){gtag("event","view_item",{items:[{item_id:slug,item_name:slug}]});return}
fbq("track","ViewContent",{content_type:"product",content_ids:[slug],content_name:slug});
ttq.track("ViewContent",{content_type:"product",content_id:slug,content_name:slug});
gtag("event","view_item",{items:[{item_id:slug,item_name:slug}]})};
T.checkout=function(){if(pOn){fbq("track","InitiateCheckout",{content_type:"product",content_ids:[slug]});ttq.track("InitiateCheckout",{content_type:"product",content_id:slug})}
gtag("event","begin_checkout",{items:[{item_id:slug,item_name:slug}]})};
T.purchase=function(cents){var v=Math.round(Number(cents)||0)/100;
if(pOn){fbq("track","Purchase",{value:v,currency:"USD"});ttq.track("CompletePayment",{value:v,currency:"USD"})}
gtag("event","purchase",{value:v,currency:"USD"})};
}
})();`.replace("__STRICT__", strict ? "if(!isClean())return;\n" : "").replace("__CFG__", cfg).replace("__FULL__", String(P.full)).replace("__EV__", String(!!P.ev));
  return `<script>${src}</script>`;
}

const TAG_SCRIPT = "https://connect.facebook.net https://www.googletagmanager.com https://analytics.tiktok.com";
const TAG_IMG = "https://www.facebook.com https://www.google-analytics.com https://www.googletagmanager.com https://analytics.tiktok.com";
const TAG_CONNECT = "https://www.facebook.com https://connect.facebook.net https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://analytics.tiktok.com";
// GitHub Pages can't send security headers (it ignores _headers below), so pages that hold a sign-in or render
// member-typed content carry the same policy as a <meta> tag instead. Pages with ad tags are left as they are for now,
// and T.O.F.T.U.'s pages (tickets, ticket, door, pass) already carry their own policy and are never changed here.
const CSP = `default-src 'self'; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com https://js.stripe.com ${TAG_SCRIPT}; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob: https://*.supabase.co ${TAG_IMG}; media-src 'self' blob: https://*.supabase.co; connect-src 'self' ${pub.supabaseUrl || "https://*.supabase.co"} https://api.stripe.com ${TAG_CONNECT}; frame-src 'self' https://challenges.cloudflare.com https://js.stripe.com https://*.stripe.com; form-action 'self'; object-src 'none'`;
const META_CSP_PAGES = /^(a|admin|bonus|collection|in|link|me|people|promoter|recap|shows|shows-review|shows-send|studio)\.html$/;
// Staff and account pages refuse to show inside another site's frame (clickjacking). A real header would do this,
// but GitHub Pages can't send one, and a <meta> policy can't set frame-ancestors.
const NO_FRAME_PAGES = /^(admin|me|people|promoter|recap|shows-review|studio)\.html$/;
const NO_FRAME = '<script>if(window.top!==window.self){document.documentElement.style.display="none";try{window.top.location.replace(location.href)}catch(e){}}</script>';
function securityTags(f, html) {
  if (!META_CSP_PAGES.test(f) || /http-equiv="Content-Security-Policy"/i.test(html)) return html;
  const tags = `\n<meta http-equiv="Content-Security-Policy" content="${CSP}; base-uri 'self'">` + (NO_FRAME_PAGES.test(f) ? "\n" + NO_FRAME : "");
  // Right after the charset tag, so the policy covers every script on the page and the charset stays in the first 1KB.
  return html.replace(/<meta charset="utf-8">/i, (m) => m + tags);
}
const inject = `<script>window.STACK=${jsonInline({ ...cfg, ...pub })};</script>`;
const PLAYER = '<script src="/assets/player.js" defer></script>';
const rawT = readFileSync(join(out, "t.html"), "utf8");
for (const f of readdirSync(out)) {
  if (!f.endsWith(".html")) continue;
  const p = join(out, f);
  // The music bar rides along on every public page. Staff pages (door, admin, people) stay quiet.
  // The homepage is promoter-first, so it stays quiet too, except for fans arriving from a show QR or friend link.
  const bar = /^(a|door|admin|studio|promoter|demo|pass|people|fees|artists|shows-review|shows-send)\.html$/.test(f) ? ""
    : f === "index.html" ? '<script>if(/[?&](e|r|src)=/.test(location.search)){var s=document.createElement("script");s.src="/assets/player.js";s.defer=true;document.head.appendChild(s);}</script>'
    : PLAYER;
  // Every script and stylesheet link gets ?v=<content hash>, so a page and its code always update together
  // (otherwise a phone can pair a fresh page with a cached old script and the form breaks).
  // Shared public header and footer (issue #71): only pages that carry the markers get them.
  const html = securityTags(f, withChrome(readFileSync(p, "utf8"), cfg)).replace("<!--CONFIG-->", () => inject + bar + trackingSnippet(TAG_PAGES[f], STRICT_TAG_PAGES.has(f)))
    // Step counting on show pages (Dylan OK'd T.O.F.T.U. too, Dec 28). Added to the built copies only, after the page's own scripts.
    .replace("</body>", () => (STEP_PAGES.includes(f) ? '<script src="assets/steps.js" defer></script>\n' : "") + "</body>")
    .replace(/(src|href)="(\/?assets\/[^"?#]+\.(?:js|css))"/g, (m, attr, path) => {
      try { return `${attr}="${path}?v=${createHash("sha256").update(readFileSync(join(out, path.replace(/^\//, "")))).digest("hex").slice(0, 10)}"`; }
      catch { return m; }
    });
  writeFileSync(p, html);
}
// /underground/ is the event page itself (not a redirect), so link previews in iMessage,
// Instagram and Facebook read its cover image and title. <base> keeps its asset paths working.
mkdirSync(join(out, "underground"), { recursive: true });
writeFileSync(join(out, "underground", "index.html"),
  readFileSync(join(out, "tickets.html"), "utf8").replace("<head>", '<head>\n<base href="/">'));
// Inline the public tickets GET so nights and prices paint instantly; the page refreshes from the live GET.
// A failure here never fails the build; the page just ships without #evt-data.
try {
  if (!pub.supabaseUrl) throw new Error("no SUPABASE_URL");
  const r = await fetch(`${pub.supabaseUrl}/functions/v1/tickets?e=underground`, { signal: AbortSignal.timeout(15000) });
  const j = await r.json();
  if (!r.ok || !j || !j.event || !j.nights || !j.types) throw new Error("bad response");
  const snap = { event: j.event, nights: j.nights, types: j.types, stripe_key: j.stripe_key };
  const tag = `<script id="evt-data" type="application/json">${JSON.stringify(snap).replace(/</g, "\\u003c")}</script>`;
  const ugPath = join(out, "underground", "index.html"), ugHtml = readFileSync(ugPath, "utf8");
  const at = ugHtml.indexOf('<script src="assets/tickets.js'); // must sit before the script that reads it
  if (at < 0) throw new Error("tickets.js tag not found");
  writeFileSync(ugPath, ugHtml.slice(0, at) + tag + "\n" + ugHtml.slice(at));
} catch (e) { console.warn("build: /underground/ ships without inlined tickets:", e.message); }
// Search: the T.O.F.T.U. page lives at two addresses (/underground/ and /tickets.html), so both built copies
// name /underground/ as the one to index. Its Event block (issue #68) gets the "@context" Google needs to read
// it, plus the organizer. Built copies only. The source page and its script are never edited.
const TOFTU_URL = "https://subduction.art/underground/";
for (const p of [join(out, "underground", "index.html"), join(out, "tickets.html")]) writeFileSync(p, underSeo(readFileSync(p, "utf8")));
function underSeo(html) {
  const canon = `<link rel="canonical" href="${TOFTU_URL}">`;
  if (!html.includes('rel="canonical"')) html = html.replace("<title>", canon + "\n<title>");
  return html.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/, (m, body) => {
    let nights;
    try { nights = JSON.parse(body); } catch { console.warn("build: T.O.F.T.U. Event block unreadable, left as is"); return m; }
    const list = (Array.isArray(nights) ? nights : [nights]).map((n) => ({
      "@context": "https://schema.org", ...n,
      organizer: n.organizer || { "@type": "Organization", name: "T.O.F.T.U.", url: TOFTU_URL },
    }));
    return `<script type="application/ld+json">${JSON.stringify(list).replace(/</g, "\\u003c")}</script>`;
  });
}
// Any address that isn't a file falls back to the show page, which reads the show from the address:
// subduction.art/<slug> works the moment a show is published, before the next rebuild gives it its own page below.
// An artist page made since the last build (/a/<name>) hands off to the artist page, which puts the address back.
const A_FALLBACK = '<script>(function(){var m=location.pathname.match(/^\\/a\\/([a-z0-9-]{1,60})\\/?$/i);if(m){document.documentElement.style.display="none";location.replace("/a.html?n="+m[1].toLowerCase()+location.hash)}})()</script>';
writeFileSync(join(out, "404.html"), readFileSync(join(out, "show.html"), "utf8").replace("<head>", '<head>\n<base href="/">\n' + A_FALLBACK));
// GitHub Pages ignores _redirects, so these folder addresses get a tiny stub that hands off to the real page,
// keeping any ?query and #hash. A show named after one of these folders is skipped by the slug-clash check in showPages().
const stubs = [["artists", "/artists.html"], ["promoter", "/promoter.html"], ["account", "/me.html"], ["login", "/me.html"], ["signin", "/me.html"], ["shows-send", "/shows-send.html"]];
for (const [dir, to] of stubs) {
  mkdirSync(join(out, dir), { recursive: true });
  writeFileSync(join(out, dir, "index.html"), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0;url=${to}"><script>location.replace(${jsonInline(to)} + location.search + location.hash);</script></head>
<body style="background:#050505;color:#F4F1EE;font:16px Arial,sans-serif;text-align:center;padding:40px"><a href="${to}" style="color:#F4F1EE">Continue</a></body></html>`);
}
// Pretty routes and the short links used in emails (/c/<token>, /u/<token>).
const fn = pub.supabaseUrl + "/functions/v1";
writeFileSync(join(out, "_redirects"), [
  "/in /in.html 200",
  "/bonus /bonus.html 200",
  "/collection /collection.html 200",
  "/t /t.html 200",
  "/admin /admin.html 200",
  "/privacy /privacy.html 200",
  "/tickets /tickets.html 200",
  "/show /show.html 200",
  "/studio /studio.html 200",
  "/promoter /promoter.html 200",
  "/ticket /ticket.html 200",
  "/friend /friend.html 200",
  "/door /door.html 200",
  "/shows/review /shows-review.html 200",
  "/shows-send /shows-send.html 200",
  "/shows-send/ /shows-send 301",
  "/shows /shows.html 200",
  "/shows/ /shows.html 200",
  "/fees /fees.html 200",
  `/c/:token ${fn}/confirm?t=:token 302`,
  `/u/:token ${fn}/unsubscribe?u=:token 302`,
  "",
].join("\n"));
writeFileSync(join(out, "_headers"), [
  "/*",
  "  X-Content-Type-Options: nosniff",
  "  X-Frame-Options: DENY",
  "  Referrer-Policy: strict-origin-when-cross-origin",
  "  Permissions-Policy: camera=(self), microphone=(), geolocation=()",
  `  Content-Security-Policy: ${CSP}; base-uri 'none'`,
  "",
].join("\n"));
// One page per live track at /t/<CODE>/: the same sticker page, with the song, the artist and
// the cover in the preview tags, so a pasted link shows what it is. The list comes from the
// backend at build time; if it can't be reached the build still succeeds without these pages.
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
// Width and height from a JPEG's own header, so the preview tags tell the truth.
function jpegSize(buf) {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const m = buf[i + 1], len = buf.readUInt16BE(i + 2);
    if ((m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf)) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
    i += 2 + len;
  }
  return null;
}
// Event markup in the built page. T.O.F.T.U. stays out through Jan 9, 2027 Chicago time, and its
// /underground/ file is still the original tickets page written above.
const TOFTU_SCHEMA_AFTER = Date.parse("2027-01-10T00:00:00-06:00");
function eventSchemaTag(s) {
  if (!s || !s.schema) return "";
  const held = Date.now() < TOFTU_SCHEMA_AFTER && (s.slug === "underground" || s.id === "63b511f3-d838-404f-9c2e-5d4b98fbf013");
  if (held) return "";
  const json = JSON.stringify(s.schema).replace(/</g, "\\u003c");
  return `\n<script type="application/ld+json" id="event-schema">${json}</script>`;
}
// Every approved, published promoter show gets its own page at /<slug>/ (a real page, so link previews
// in iMessage, Instagram and Facebook show the show's own name and image). The list already leaves out
// anything that isn't approved; the check below is a second lock on the title and share image.
async function showPages() {
  if (!pub.supabaseUrl || /example\.supabase\.co/.test(pub.supabaseUrl)) return;
  let shows = [];
  try { shows = (await (await fetch(`${fn}/shows`, { signal: AbortSignal.timeout(15000) })).json()).shows || []; }
  catch (e) { console.warn("build: could not fetch the show list, short links fall back to the 404 page:", e.message); return; }
  // The page's own generic title and description are dropped, so each built page prints exactly one of each.
  const base = readFileSync(join(out, "show.html"), "utf8").replace("<head>", '<head>\n<base href="/">')
    .replace(/<meta name="description"[^>]*>\s*/, "").replace(/<title>[^<]*<\/title>\s*/, "");
  const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  let n = 0;
  for (const s of shows) {
    if (!/^[a-z0-9-]{1,80}$/.test(s.slug || "")) continue;
    if (s.slug === "underground" || s.id === "63b511f3-d838-404f-9c2e-5d4b98fbf013") continue;
    if (s.review_status && s.review_status !== "approved") { console.warn(`build: show "${s.slug}" is not approved, skipped`); continue; }
    // Never let a show's name shadow a real page or folder of the site.
    if (existsSync(join(out, s.slug)) || existsSync(join(out, s.slug + ".html"))) { console.warn(`build: show "${s.slug}" clashes with a site page, skipped`); continue; }
    const image = s.image || s.share_url || s.poster_url || `${pub.siteUrl}/assets/og.jpg`;
    // A show with a secret location never puts its written description in a public preview.
    const desc = ((s.location_secret !== false ? "" : s.description) || `Tickets for ${s.name || "this show"}.`).slice(0, 200);
    const tags = `<title>${esc(s.name)} tickets</title>\n<link rel="canonical" href="${pub.siteUrl}/${s.slug}">\n<meta name="description" content="${esc(desc)}">\n<meta property="og:title" content="${esc(s.name)}">\n<meta property="og:description" content="${esc(desc)}">\n<meta property="og:url" content="${pub.siteUrl}/${s.slug}">\n<meta property="og:image" content="${esc(image)}">\n<meta name="twitter:card" content="summary_large_image">\n<meta name="twitter:title" content="${esc(s.name)}">\n<meta name="twitter:description" content="${esc(desc)}">\n<meta name="twitter:image" content="${esc(image)}">` +
      eventSchemaTag(s);
    mkdirSync(join(out, s.slug), { recursive: true });
    writeFileSync(join(out, s.slug, "index.html"), base.replace('<meta property="og:type" content="website">', '<meta property="og:type" content="website">\n' + tags));
    n++;
  }
  console.log(`built ${n} show page(s)`);
}
// Artist and flyer/poster short links (subduction.art/go/<tag>) get a tiny real page that hands off to the tap counter, which
// then forwards to the show with ?ref=<tag>. Links made between builds still work through the 404 page.
async function goPages() {
  if (!pub.supabaseUrl || /example\.supabase\.co/.test(pub.supabaseUrl)) return;
  // The pages build and the functions deploy start from the same push and can land in either order. If the function is
  // still the old one (or mid-deploy), the list comes back short, empty or not at all. In CI, wait and ask again a few
  // times before giving up; the held functions are never touched. Locally one try is enough.
  const tries = process.env.CI ? Number(process.env.BUILD_REFS_TRIES || 6) : 1, waitMs = Number(process.env.BUILD_REFS_WAIT_MS || 20000);
  // Live /go/ links must never 404. In CI a missing key or an empty list fails the build instead of quietly building zero pages.
  const { refs, problem, lastErr } = await fetchRefsWithRetry({
    getBody: async () => { const b = await (await fetch(`${fn}/artist-sales?a=refs`, { headers: process.env.BUILD_REFS_KEY ? { "x-build-key": process.env.BUILD_REFS_KEY } : {}, signal: AbortSignal.timeout(15000) })).json(); return b; },
    ci: !!process.env.CI, hasKey: !!process.env.BUILD_REFS_KEY, tries, waitMs, warn: (m) => console.warn(m),
  });
  if (lastErr) {
    if (process.env.CI) throw new Error(`build: could not fetch artist links (${lastErr.message}); refusing to ship without /go/ pages`);
    console.warn("build: could not fetch artist links, /go/ falls back to the 404 page:", lastErr.message); return;
  }
  if (problem) throw new Error(`build: ${problem}`);
  let n = 0;
  for (const r of refs) {
    if (!/^[a-z0-9]{1,24}$/.test(r)) continue;
    const to = `${fn}/artist-sales?go=${r}`;
    // Crawlers stop at this page and never reach the function, so copy the function's own preview tags
    // (real show title, description, image, og:url = the go link) into it. Asking with a robot name
    // gets the preview and counts no tap. If it can't be reached the page keeps the generic tags.
    let tags = `<title>Get tickets</title><meta property="og:title" content="Get tickets"><meta property="og:image" content="${pub.siteUrl}/assets/og.jpg">`;
    try {
      const html = await (await fetch(to, { headers: { "user-agent": "Applebot/0.1 (build preview)" }, redirect: "manual", signal: AbortSignal.timeout(15000) })).text();
      const metas = [...html.matchAll(/<meta property="(?:og|twitter):[a-z:_]+" content="[^"<>]*">/g)].map((m) => m[0]);
      const title = /<title>([^<]*)<\/title>/.exec(html);
      if (title && metas.some((m) => m.includes('property="og:title"')) && metas.some((m) => m.includes(`property="og:url" content="${pub.siteUrl}/go/${r}"`)))
        tags = `<title>${title[1]}</title>\n${metas.join("\n")}`;
      else console.warn(`build: no preview from the function for /go/${r}, using generic tags`);
    } catch (e) { console.warn(`build: preview for /go/${r} unavailable, using generic tags:`, e.message); }
    mkdirSync(join(out, "go", r), { recursive: true });
    writeFileSync(join(out, "go", r, "index.html"), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">${tags}
<meta http-equiv="refresh" content="0;url=${to}"><script>location.replace(${jsonInline(to)});</script></head>
<body style="background:#050505;color:#fff;font:16px Arial,sans-serif;text-align:center;padding:40px"><a href="${to}" style="color:#F2C14E">Get tickets</a></body></html>`);
    n++;
  }
  console.log(`built ${n} artist link page(s)`);
}
// Artist pages (subduction.art/a/<name>) get a real page each, with the artist's name and photo in link previews.
// Pages made between builds still work through the 404 page. The folder always exists, so no show can take the name.
async function artistPages() {
  mkdirSync(join(out, "a"), { recursive: true });
  writeFileSync(join(out, "a", "index.html"), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="0;url=/artists"><script>location.replace("/artists");</script></head><body></body></html>`);
  if (!pub.supabaseUrl || /example\.supabase\.co/.test(pub.supabaseUrl)) return;
  let pages = [];
  try { pages = (await (await fetch(`${fn}/artist-page?a=list`, { signal: AbortSignal.timeout(15000) })).json()).pages || []; }
  catch (e) { console.warn("build: could not fetch artist pages, /a/ falls back to the 404 page:", e.message); return; }
  const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const base = readFileSync(join(out, "a.html"), "utf8").replace(/(href|src)="assets\//g, '$1="/assets/')
    .replace("</head>", `<link rel="preconnect" href="${pub.supabaseUrl}" crossorigin>\n</head>`);
  let n = 0;
  for (const p of pages) {
    if (!/^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/.test(p.slug || "") || !p.name) continue;
    const title = `${p.name} on Subduction`, desc = `Music, free downloads and shows from ${p.name}.`;
    const image = /^https:\/\/[^"<>\s]+$/.test(p.photo_url || "") ? p.photo_url : `${pub.siteUrl}/assets/og.jpg`;
    const html = base
      .replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${esc(title)}">\n<meta property="og:url" content="${pub.siteUrl}/a/${p.slug}/">`)
      .replace(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${esc(desc)}">`)
      .replace(/<meta property="og:image" content="[^"]*">/, `<meta property="og:image" content="${esc(image)}">`)
      .replace(/<meta name="twitter:title" content="[^"]*">/, `<meta name="twitter:title" content="${esc(title)}">`)
      .replace(/<meta name="twitter:description" content="[^"]*">/, `<meta name="twitter:description" content="${esc(desc)}">`)
      .replace(/<meta name="twitter:image" content="[^"]*">/, `<meta name="twitter:image" content="${esc(image)}">`)
      .replace(/<title>[^<]*<\/title>/, `<title>${esc(p.name)} · Subduction</title>\n<link rel="canonical" href="${pub.siteUrl}/a/${p.slug}/">`)
      .replace("<script src=", `<script>window.__ARTIST=${jsonInline(p.slug)};</script><script src=`);
    mkdirSync(join(out, "a", p.slug), { recursive: true });
    // Snapshot the page into the HTML so it draws instantly, before the function answers (the live answer still
    // replaces it, and brings the 1-hour stream links). Photos and covers are resized here once, so a phone gets
    // a ~100KB webp instead of a multi-MB original.
    const snap = await artistSnapshot(p.slug).catch((e) => { console.warn(`build: no snapshot for /a/${p.slug}:`, e.message); return null; });
    writeFileSync(join(out, "a", p.slug, "index.html"), snap ? html.replace("<script src=", `<script>window.__ARTIST_SNAP=${jsonInline(snap)};</script><script src=`) : html);
    n++;
  }
  console.log(`built ${n} artist page(s)`);
}
// One artist's page data for the snapshot, with the photo and track covers saved as small local webp files.
// Unreleased audio is never copied: the snapshot keeps no stream links at all.
async function artistSnapshot(slug) {
  const r = await fetch(`${fn}/artist-page?s=${encodeURIComponent(slug)}`, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const a = await r.json();
  const sharp = (await import("sharp")).default;
  const dir = join(out, "a", slug);
  const shrink = async (url, file, width) => {
    if (!/^https:\/\/[^\s"'()<>\\]+$/.test(url || "")) return null;
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    await sharp(buf).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 74 }).toFile(join(dir, file));
    return `/a/${slug}/${file}`;
  };
  const photo = await shrink(a.photo_url, "photo.webp", 900).catch(() => null);
  const art = {};
  for (const t of a.tracks || []) {
    if (!t.art_key || !/^[a-z0-9-]{1,64}$/i.test(t.art_key) || art[t.art_key]) continue;
    const local = await shrink(t.artwork_url, `cover-${t.art_key}.webp`, 480).catch(() => null);
    if (local) art[t.art_key] = local;
  }
  const flyers = {};
  let i = 0;
  for (const s of a.shows || []) {
    if (!s.image || flyers[s.image]) continue;
    const local = await shrink(s.image, `flyer-${i++}.webp`, 900).catch(() => null);
    if (local) flyers[s.image] = local;
  }
  return { slug: a.slug, url: a.url, name: a.name, genre: a.genre, hometown: a.hometown, bio: a.bio, links: a.links,
    photo_url: photo || a.photo_url, shows: (a.shows || []).map((s) => ({ ...s, image: flyers[s.image] || s.image })),
    // Track titles and covers only, so the music row has its shape right away. Stream links come from the live answer.
    tracks: (a.tracks || []).map((t) => ({ title: t.title, artist: t.artist, art_key: t.art_key || null, dl: t.dl || null })), art, flyers };
}
async function trackPages() {
  if (!pub.supabaseUrl || /example\.supabase\.co/.test(pub.supabaseUrl)) return;
  let tracks = [];
  try {
    const r = await fetch(`${fn}/track?list=1`, { signal: AbortSignal.timeout(15000) });
    tracks = (await r.json()).tracks || [];
  } catch (e) { console.warn("build: could not fetch the track list, no per-track preview pages:", e.message); return; }
  const base = rawT
    .replace(/(href|src)="assets\//g, '$1="/assets/').replace('href="privacy.html"', 'href="/privacy"');
  mkdirSync(join(out, "assets/drops"), { recursive: true });
  let n = 0;
  for (const t of tracks) {
    if (!/^[A-Z0-9]{6,12}$/.test(t.code || "")) continue;
    let image = `${pub.siteUrl}/assets/og-track.jpg`, w = 1200, h = 630;
    if (t.artwork_url) {
      try {
        let buf = Buffer.from(await (await fetch(t.artwork_url, { signal: AbortSignal.timeout(20000) })).arrayBuffer());
        // Re-encode to a plain 1200px baseline JPEG: every crawler reads that, whatever the upload was.
        try { const sharp = (await import("sharp")).default; buf = await sharp(buf).rotate().resize(1200, 1200, { fit: "cover" }).jpeg({ quality: 86, progressive: false }).toBuffer(); }
        catch (e) { console.warn("build: sharp unavailable, using the cover as uploaded:", e.message); }
        // The file name carries a fingerprint, so a new cover is a new link and never a stale cached one.
        const tag = createHash("sha1").update(buf).digest("hex").slice(0, 8);
        writeFileSync(join(out, "assets/drops", `share-${t.code}-${tag}.jpg`), buf);
        image = `${pub.siteUrl}/assets/drops/share-${t.code}-${tag}.jpg`; [w, h] = jpegSize(buf) || [0, 0];
      } catch (e) { console.warn("build: cover for", t.code, "skipped:", e.message); }
    }
    const title = `${t.title}${t.artist ? " by " + t.artist : ""}`;
    const desc = "An unreleased track from Subduction. Drop your email and it goes straight into your collection. Free.";
    let html = base.replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${esc(title)}">`)
      .replace(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${esc(desc)}">`)
      .replace(/<meta property="og:image" content="[^"]*">/, `<meta property="og:image" content="${esc(image)}">`)
      .replace(/<meta property="og:image:width" content="[^"]*"><meta property="og:image:height" content="[^"]*">/, w && h ? `<meta property="og:image:width" content="${w}"><meta property="og:image:height" content="${h}">` : "")
      .replace(/<meta name="twitter:title" content="[^"]*">/, `<meta name="twitter:title" content="${esc(title)}">`)
      .replace(/<meta name="twitter:description" content="[^"]*">/, `<meta name="twitter:description" content="${esc(desc)}">`)
      .replace(/<meta name="twitter:image" content="[^"]*">/, `<meta name="twitter:image" content="${esc(image)}">`)
      .replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
      .replace("<!--CONFIG-->", `<script>window.__QR=${jsonInline(t.code)};</script>` + inject + PLAYER + trackingSnippet("subduction"));
    mkdirSync(join(out, "t", t.code), { recursive: true });
    writeFileSync(join(out, "t", t.code, "index.html"), html);
    n++;
  }
  console.log("built", n, "track preview pages");
}
// One page per known city plus every city that has a show, so /shows/peoria-il and /shows/chicago-il
// each return 200 with their own title and description. A city with no shows gets the empty state
// in the page itself (the browser fills in the live list). Any other slug falls through to the 404 page.
const DIR_STATE = { IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", MI: "Michigan", MN: "Minnesota", MO: "Missouri", NE: "Nebraska", ND: "North Dakota", OH: "Ohio", SD: "South Dakota", WI: "Wisconsin" };
async function directoryPages() {
  let shows = null;
  if (pub.supabaseUrl && !/example\.supabase\.co/.test(pub.supabaseUrl)) {
    try { shows = (await (await fetch(`${fn}/directory`, { signal: AbortSignal.timeout(15000) })).json()).shows || []; }
    catch (e) { console.warn("build: could not fetch the show directory, city pages ship without the empty state:", e.message); }
  }
  // Public directory fields only (publicCard is an allowlist: no address, and venue or lineup only on outside listings), written into the
  // page so the list paints with no wait. The browser still fetches the live list after first paint.
  const safe = (shows || []).map(publicCard);
  const dataTag = shows ? `<script>window.__SHOWS_DATA=${jsonInline(safe)};window.__SHOWS_BUILT=${jsonInline(Date.now())};</script>\n` : "";
  const SHOWS_TAG = /(<script src="\/assets\/shows\.js[^"]*"[^>]*><\/script>)/;
  const preload = (list) => {
    const f = list.find((s) => s.source === "subduction" && /^(https:\/\/|\/)[^\s"<>]+$/.test(s.flyer || ""));
    return f ? `<link rel="preload" as="image" href="${esc(f.flyer)}" fetchpriority="high">\n` : "";
  };
  const withData = (html, list) => html
    .replace('<link rel="stylesheet" href="/assets/fonts.css', () => preload(list) + '<link rel="stylesheet" href="/assets/fonts.css')
    .replace(SHOWS_TAG, (m) => dataTag + m);
  writeFileSync(join(out, "shows.html"), withData(readFileSync(join(out, "shows.html"), "utf8"), safe));
  const baseHtml = readFileSync(join(out, "shows.html"), "utf8");
  const cities = new Map();
  for (const [city, state] of KNOWN_CITIES) cities.set(cityPath(city, state), { city, state, n: 0 });
  for (const s of shows || []) {
    if (!/^[a-z0-9-]{1,48}$/.test(s.path || "") || s.path === "review") continue;
    const c = cities.get(s.path) || { city: s.city, state: s.state, n: 0 };
    c.n++;
    cities.set(s.path, c);
  }
  const withShows = [...cities.entries()].filter(([, c]) => c.n > 0).sort((a, b) => b[1].n - a[1].n);
  let n = 0;
  for (const [path, c] of cities) {
    const where = [c.city, DIR_STATE[c.state] || c.state].filter(Boolean).join(", ");
    const title = `Dubstep shows in ${where}`;
    const desc = `Upcoming dubstep and riddim shows in ${where}. Flyers, dates and tickets in one list.`;
    const ogTitle = `${c.city}${c.state ? ", " + c.state : ""} dubstep shows`;
    const pageUrl = `${pub.siteUrl}/shows/${path}/`;
    let list = '<p class="loading">Loading.</p>';
    if (shows && c.n === 0) {
      const links = withShows.map(([p, o]) => `<a class="chip" href="/shows/${p}">${esc(o.city)}, ${esc(o.state)} <b>${o.n}</b></a>`).join("");
      list = `<div class="quiet"><span class="laser" aria-hidden="true"></span><p class="disp">Nothing <em>up yet.</em></p><p>No shows listed in ${esc(c.city)} right now.</p><div class="actions"><a class="btn" href="/shows">See every show</a></div>${links ? `<p class="fine">Cities with shows</p><nav class="chips" aria-label="Cities with shows">${links}</nav>` : ""}</div>`;
    }
    let html = baseHtml
      .replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
      .replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${esc(ogTitle)}">`)
      .replace(/<meta name="twitter:title" content="[^"]*">/, `<meta name="twitter:title" content="${esc(ogTitle)}">`)
      .replace('<p class="kick" id="kick">Midwest</p>', `<p class="kick" id="kick">${esc(where)}</p>`)
      .replace('<h1 class="disp" id="title">Bass <em>shows.</em></h1>', `<h1 class="disp" id="title">${esc(c.city)} <em>shows.</em></h1>`)
      .replaceAll("Upcoming dubstep and riddim shows across the Midwest, by city and date.", esc(desc))
      .replace("Dubstep shows across the Midwest. Tickets here,", `Dubstep shows in ${esc(c.city)}. Tickets here,`)
      .replaceAll("https://subduction.art/shows", pageUrl)
      .replace(/<div id="list" class="wall">[\s\S]*?<!--LIST--><\/div>/, () => `<div id="list" class="wall">${list}</div>`)
      .replace(SHOWS_TAG, `<script>window.__SHOWS_CITY=${jsonInline(path)};window.__SHOWS_CITY_NAME=${jsonInline(`${c.city}, ${c.state}`)};</script>\n$1`);
    html = html.replace(preload(safe), preload(safe.filter((s) => s.path === path)));
    if (!html.includes("<base ")) html = html.replace("<head>", '<head>\n<base href="/">');
    if (html.includes("${")) throw new Error(`build: city page ${path} contains a literal "\${"`);
    mkdirSync(join(out, "shows", path), { recursive: true });
    writeFileSync(join(out, "shows", path, "index.html"), html);
    n++;
  }
  console.log(`built ${n} city page(s)`);
}
await trackPages();
await artistPages();
await showPages();
await goPages();
await directoryPages();
// Trailing-slash and review links need real files: GitHub Pages ignores _redirects.
mkdirSync(join(out, "shows", "review"), { recursive: true });
writeFileSync(join(out, "shows", "index.html"), readFileSync(join(out, "shows.html"), "utf8").replace("<head>", '<head>\n<base href="/">'));
if (existsSync(join(out, "shows-review.html"))) writeFileSync(join(out, "shows", "review", "index.html"), readFileSync(join(out, "shows-review.html"), "utf8").replace("<head>", '<head>\n<base href="/">'));
// Search: canonical links on the main pages, who Subduction is on the homepage, and a sitemap
// listing every page the build actually wrote (shows, city pages with shows, artist pages).
{
  const site = pub.siteUrl || "https://subduction.art";
  for (const [file, path] of Object.entries(ROOT_PAGES)) {
    const p = join(out, file);
    if (!existsSync(p)) continue;
    let html = withCanonical(readFileSync(p, "utf8"), site + path);
    if (file === "index.html" && !html.includes('id="org-schema"')) html = html.replace("</head>", orgSchema(site) + "\n</head>");
    writeFileSync(p, html);
  }
  const urls = sitemapUrls(out, site);
  writeFileSync(join(out, "sitemap.xml"), sitemapXml(urls, new Date().toISOString().slice(0, 10)));
  console.log(`sitemap: ${urls.length} page(s)`);
}
console.log("built dist/ with", Object.keys(cfg).length, "config keys");
// City list for the show alerts box on /shows (assets/alerts.js): [path, "City, ST"] for every known city.
writeFileSync(join(out, "assets", "cities.json"), JSON.stringify(KNOWN_CITIES.map(([c, s]) => [cityPath(c, s), `${c}, ${s}`])));
