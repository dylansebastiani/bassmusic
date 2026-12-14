// Locks the search pass: which built pages go in the sitemap, canonical links and the homepage Organization block.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { indexable, orgSchema, sitemapUrls, sitemapXml, withCanonical } from "./seo.mjs";

assert.equal(indexable("<title>x</title>"), true);
assert.equal(indexable('<meta name="robots" content="noindex">'), false);
assert.equal(indexable('<meta http-equiv="refresh" content="0;url=/">'), false);
assert.equal(indexable('<p class="disp">Nothing <em>up yet.</em></p>'), false);

const out = mkdtempSync(join(tmpdir(), "seo-"));
const page = (rel, html) => { mkdirSync(join(out, rel), { recursive: true }); writeFileSync(join(out, rel, "index.html"), html); };
writeFileSync(join(out, "index.html"), "<title>Home</title>");
writeFileSync(join(out, "fees.html"), "<title>Fees</title>");
page("underground", "<title>T</title>");
page("bass-night", "<title>Show</title>");
page("zz-lane-test", "<title>Test</title>");
page("go/abc", '<meta name="robots" content="noindex">');
page("artists", '<meta http-equiv="refresh" content="0">');
page("a", '<meta name="robots" content="noindex">');
page("a/dj-one", "<title>DJ One</title>");
page("shows", "<title>Shows</title>");
page("shows/peoria-il", "<title>Peoria</title>");
page("shows/fargo-nd", "Nothing <em>up yet.</em>");
page("shows/review", "<title>Review</title>");
const urls = sitemapUrls(out, "https://x.test");
rmSync(out, { recursive: true, force: true });
assert.deepEqual(urls.sort(), [
  "https://x.test/", "https://x.test/a/dj-one/", "https://x.test/bass-night/", "https://x.test/fees.html",
  "https://x.test/shows", "https://x.test/shows/peoria-il/", "https://x.test/underground/",
].sort());

const xml = sitemapXml(["https://x.test/a&b"], "2026-11-29");
assert.match(xml, /<loc>https:\/\/x\.test\/a&amp;b<\/loc><lastmod>2026-11-29<\/lastmod>/);
assert.equal(withCanonical("<title>a</title>", "https://x.test/"), '<link rel="canonical" href="https://x.test/">\n<title>a</title>');
assert.equal(withCanonical('<link rel="canonical" href="y"><title>a</title>', "z"), '<link rel="canonical" href="y"><title>a</title>');
const org = JSON.parse(orgSchema("https://x.test").replace(/^<script[^>]*>|<\/script>$/g, ""));
assert.equal(org[0]["@type"], "Organization");
assert.equal(org[0]["@context"], "https://schema.org");
assert.doesNotMatch(org[0].description, /label/i);

// Copy rules on the new search copy: no em dashes, no semicolons.
for (const f of ["site/index.html", "site/shows.html", "site/fees.html", "site/artists.html"]) {
  const head = readFileSync(new URL("../" + f, import.meta.url), "utf8").split("</head>")[0];
  for (const m of head.matchAll(/<(?:title>([^<]*)<\/title|meta (?:name|property)="(?:description|og:title|og:description)" content="([^"]*)")/g)) {
    const t = m[1] || m[2];
    assert.doesNotMatch(t, /—|;/, `${f}: ${t}`);
  }
}
console.log("seo checks passed");
