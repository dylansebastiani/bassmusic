// Search helpers for the build: which built pages Google should index, the sitemap, the canonical
// link on the main pages and the Organization block on the homepage. Pure functions, tested in seo.test.mjs.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// Top-level pages worth indexing, with the address people and links already use.
export const ROOT_PAGES = {
  "index.html": "/",
  "fees.html": "/fees.html",
  "artists.html": "/artists.html",
  "demo.html": "/demo.html",
  "privacy.html": "/privacy.html",
  "terms.html": "/terms.html",
};
// Folders whose index pages never go in the sitemap: hand-offs, staff tools, short links, the /shows copy.
const SKIP_DIRS = new Set(["go", "assets", "t", "shows-send", "artists", "promoter", "account", "login", "signin", "review"]);

// A built page belongs in search only if it isn't marked noindex, isn't a redirect and isn't an empty city page.
export function indexable(html) {
  if (/<meta name="robots" content="[^"]*noindex/i.test(html)) return false;
  if (/<meta http-equiv="refresh"/i.test(html)) return false;
  if (/Nothing <em>up yet\.<\/em>/.test(html)) return false;
  return true;
}

// Every address that goes in the sitemap, from what the build actually wrote.
export function sitemapUrls(out, siteUrl) {
  const urls = [];
  for (const [file, path] of Object.entries(ROOT_PAGES)) {
    try { if (indexable(readFileSync(join(out, file), "utf8"))) urls.push(siteUrl + path); } catch { /* page not built */ }
  }
  urls.push(siteUrl + "/shows");
  const walk = (dir, rel, depth) => {
    for (const name of readdirSync(dir).sort()) {
      const p = join(dir, name);
      if (!statSync(p).isDirectory()) continue;
      const r = rel ? `${rel}/${name}` : name;
      if (SKIP_DIRS.has(name) || /^zz-/.test(name)) continue; // zz- = test shows
      let html = null;
      try { html = readFileSync(join(p, "index.html"), "utf8"); } catch { /* folder without a page */ }
      // /shows/index.html is the same page as /shows, already listed.
      if (html && r !== "shows" && indexable(html)) urls.push(`${siteUrl}/${r}${r === "underground" ? "/" : ""}`);
      if (depth === 0 && (name === "a" || name === "shows")) walk(p, r, 1);
    }
  };
  walk(out, "", 0);
  return [...new Set(urls)];
}

export function sitemapXml(urls, lastmod) {
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls.map((u) => `  <url><loc>${esc(u)}</loc><lastmod>${lastmod}</lastmod></url>`).join("\n") + "\n</urlset>\n";
}

// One canonical link per main page, so /fees and /fees.html count as one page.
export function withCanonical(html, url) {
  if (html.includes('rel="canonical"')) return html;
  return html.replace(/<title>/, `<link rel="canonical" href="${url}">\n<title>`);
}

// Who Subduction is, for Google's knowledge panel and the site name shown in results.
export function orgSchema(siteUrl) {
  const data = [
    { "@context": "https://schema.org", "@type": "Organization", name: "Subduction", url: siteUrl + "/", logo: siteUrl + "/assets/logo.png",
      description: "Ticketing for dubstep, riddim and bass music promoters. Custom show pages, QR tickets and a door app. Buyers pay $1.50 a ticket plus card processing." },
    { "@context": "https://schema.org", "@type": "WebSite", name: "Subduction", url: siteUrl + "/" },
  ];
  return `<script type="application/ld+json" id="org-schema">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
}
