// Which links let Meta and TikTok load. Ad, share and promo tags do. Anything that could carry a person's details doesn't.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
function visit(html, path, search, referrer = "") {
  const code = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((c) => c.includes("window.Trk={}"));
  assert.ok(code, "tag snippet not found");
  const el = () => ({ parentNode: { insertBefore() {} } });
  const w = { location: { pathname: path, search, hash: "", origin: "https://subduction.art", href: "https://subduction.art" + path + search }, localStorage: { getItem: () => null }, URLSearchParams, Date,
    document: { referrer, title: "t", createElement: el, getElementsByTagName: () => [el()], head: { appendChild() {} } } };
  w.window = w; vm.runInNewContext(code, w); w.Trk.view();
  const google = w.dataLayer.map((a) => [...a]);
  return { ads: !!w.fbq && w.fbq.queue.some((a) => a[1] === "ViewContent") && !!w.ttq, google: google.some((a) => a[1] === "view_item"), page: google.find((a) => a[1] === "page_view")[2].page_location };
}
for (const [f, path] of [["dist/underground/index.html", "/underground/"], ["dist/show.html", "/some-show/"]]) {
  const h = read(f);
  for (const ok of ["", "?ref=flyerfri", "?code=BASS10", "?igsh=MzRlODBiNWFlZA==", "?utm_source=ig&utm_id=120210&fbclid=IwAR0_aem_x", "?campaign_id=1&adset_id=2&ad_id=3", "?mibextid=wwXIfr", "?gad_source=1&gbraid=0AAAA"])
    assert.deepEqual([visit(h, path, ok).ads, visit(h, path, ok).google], [true, true], f + " " + ok);
  for (const no of ["?s=cs_test_1", "?t=11111111-2222-4333-8444-555555555555", "?_se=bWVAeC5jb20=", "?email=me@x.com", "?code=me@x.com", "?token=abc", "?whatever=1"]) {
    const v = visit(h, path, no);
    assert.equal(v.ads, false, f + " must stay off for " + no);
    assert.equal(v.page.includes("?"), false, "Google gets a clean address for " + no);
  }
}
// Pages whose links can carry a key (promoter invite, test ticket, stop-alerts): with one in the address, nothing loads, Google included.
const silent = (html, path, search, hash = "") => {
  const code = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((c) => c.includes("window.Trk={}"));
  assert.ok(code, "tag snippet not found on " + path);
  let loaded = 0;
  const el = () => ({ parentNode: { insertBefore() { loaded++; } } });
  const w = { location: { pathname: path, search, hash, origin: "https://subduction.art", href: "https://subduction.art" + path + search + hash }, localStorage: { getItem: () => null }, URLSearchParams, Date,
    document: { referrer: "", title: "t", createElement: el, getElementsByTagName: () => [el()], head: { appendChild() { loaded++; } } } };
  w.window = w; vm.runInNewContext(code, w);
  return loaded === 0 && !(w.dataLayer || []).length;
};
for (const [f, path, search, hash] of [["promoter.html", "/promoter.html", "", "#invite=ab-12.34"], ["demo.html", "/demo.html", "?t=0123456789abcdef0123456789abcdef&k=aa11", ""], ["shows.html", "/shows", "?unalert=abc", ""]]) {
  const h = read("dist/" + f);
  assert.equal(silent(h, path, search, hash), true, f + " must load nothing with a key in the link");
  assert.equal(silent(h, path, "?utm_source=ig", ""), false, f + " counts an ad visit");
}
assert.match(read("dist/a.html"), /window\.Trk=\{\}/, "artist pages carry the tags");
for (const f of ["me.html", "collection.html", "admin.html", "people.html", "door.html"]) assert.doesNotMatch(read("dist/" + f), /window\.Trk=\{\}/, f + " stays free of ad tags");
console.log("pixel links ok");
