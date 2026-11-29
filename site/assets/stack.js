/* Shared helpers for the member pages (t, collection). Same behaviour as the inline block on / and /in. */
window.Stack = (function () {
  var C = window.STACK || {};
  var FN = (C.supabaseUrl || "") + "/functions/v1";
  var q = new URLSearchParams(location.search);
  var MKEY = "stack_member";

  // Attribution travels with the visitor across pages and survives a reload.
  // pref is a promoter referral code. It rides along with the visit. It is not a ticket link.
  // ref is a street-team code for a show. It rides along with the visit, same as the other campaign fields.
  var KEYS = ["src", "e", "r", "utm_source", "utm_medium", "utm_campaign", "pref", "ref"];
  var attr = {};
  try { attr = JSON.parse(sessionStorage.getItem("stack_attr") || "{}"); } catch (e) {}
  KEYS.forEach(function (k) { if (q.get(k)) attr[k] = q.get(k).slice(0, 80); });
  // Remember the first outside site that sent them here. Later pages on our site keep that.
  if (!attr.referrer && document.referrer) {
    try {
      var ref = new URL(document.referrer), here = location.hostname.replace(/^www\./, ""), host = ref.hostname.replace(/^www\./, "");
      if (host && host !== here) { attr.ref_host = host.slice(0, 80); attr.referrer = (ref.origin + ref.pathname).slice(0, 200); }
    } catch (e) {}
  }
  try { sessionStorage.setItem("stack_attr", JSON.stringify(attr)); } catch (e) {}
  function source() {
    var s = String(attr.utm_source || attr.src || attr.ref_host || "direct").trim();
    return (s || "direct").slice(0, 20);
  }

  function variant() {
    var m = document.cookie.match(/(?:^|; )stack_v=([AB])/);
    if (m) return m[1];
    var v = Math.random() < 0.5 ? "A" : "B";
    document.cookie = "stack_v=" + v + "; max-age=31536000; path=/; SameSite=Lax";
    return v;
  }
  function parse(r) {
    return r.json().then(function (j) {
      if (!r.ok) throw Object.assign(new Error(j.error || "request failed"), { status: r.status, body: j });
      return j;
    });
  }
  function api(name, body) {
    return fetch(FN + "/" + name, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}), keepalive: true }).then(parse);
  }
  function get(name, params) {
    var u = new URL(FN + "/" + name);
    Object.keys(params || {}).forEach(function (k) { if (params[k] != null) u.searchParams.set(k, params[k]); });
    return fetch(u).then(parse);
  }
  function pageview(path) {
    try {
      var b = JSON.stringify({ path: path, source: source(), utm_source: attr.utm_source || null, utm_medium: attr.utm_medium || null, utm_campaign: attr.utm_campaign || null, referrer: attr.referrer || null, event_slug: attr.e || null, variant: variant(), tz: (function () { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch (x) { return null; } })() });
      if (navigator.sendBeacon) navigator.sendBeacon(FN + "/pageview", new Blob([b], { type: "text/plain" }));
      else api("pageview", JSON.parse(b)).catch(function () {});
    } catch (e) {}
  }

  // The member key lives on the phone. It never goes in the address bar.
  var UUID = /^[0-9a-f-]{36}$/i;
  function token() {
    var t = q.get("t");
    if (t && UUID.test(t)) {
      remember(t);
      try { var u = new URL(location.href); u.searchParams.delete("t"); u.searchParams.delete("rejoin"); history.replaceState(null, "", u.pathname + u.search + u.hash); } catch (e) {}
      return t;
    }
    try { t = localStorage.getItem(MKEY); } catch (e) { t = null; }
    return t && UUID.test(t) ? t : null;
  }
  function remember(t) { try { localStorage.setItem(MKEY, t); } catch (e) {} }
  function forget() { try { localStorage.removeItem(MKEY); } catch (e) {} }

  // Signups that failed to send (no signal) wait here and retry. prep() gets a fresh bot pass onto each one.
  var PENDING = "stack_pending";
  function pendingList() { try { return JSON.parse(localStorage.getItem(PENDING) || "[]"); } catch (e) { return []; } }
  function savePending(p) { var l = pendingList(); l.push(p); try { localStorage.setItem(PENDING, JSON.stringify(l.slice(-20))); } catch (e) {} }
  function flushPending(prep) {
    var l = pendingList(); if (!l.length) return Promise.resolve(null);
    var keep = [], ok = null;
    return l.reduce(function (p, item) {
      return p.then(function () { return Promise.resolve(prep ? prep(item) : item); })
        .then(function (body) { return api("subscribe", body).then(function (r) { ok = r; }); })
        .catch(function (e) { if (!e.status || e.status >= 500 || e.status === 429 || e.status === 403) keep.push(item); });
    }, Promise.resolve()).then(function () { try { localStorage.setItem(PENDING, JSON.stringify(keep)); } catch (e) {} return ok; });
  }

  function fill(s, map) { return String(s || "").replace(/\{\{(\w+)\}\}/g, function (_, k) { return map[k] != null ? map[k] : ""; }); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  // Only ever link out to web addresses.
  function safeUrl(u) { return /^https?:\/\//i.test(u || "") ? u : null; }
  function fmtDate(s, withTime) {
    try { return new Date(s).toLocaleString(undefined, withTime ? { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" } : { month: "short", day: "numeric", year: "numeric" }); } catch (e) { return ""; }
  }
  return { C: C, q: q, attr: attr, source: source, variant: variant, api: api, get: get, pageview: pageview, token: token, remember: remember, forget: forget, pendingList: pendingList, savePending: savePending, flushPending: flushPending, fill: fill, esc: esc, safeUrl: safeUrl, fmtDate: fmtDate };
})();
