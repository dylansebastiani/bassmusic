/* Counts how far a visit gets on a show page: opened, saw tickets, picked, started the form, payment, bought.
   It only watches the page. It never changes it, and if anything here fails the page carries on as normal.
   Sends a made-up code for this tab and the step name. Never a name, email, phone or what someone typed. */
(function () {
  try {
    var C = window.STACK || {}, q = new URLSearchParams(location.search);
    if (!C.supabaseUrl || q.get("preview") === "1" || q.get("test") === "1") return;
    try { if (localStorage.getItem("stack_admin")) return; } catch (e) {}
    var slug = String(window.__SHOW_SLUG != null ? window.__SHOW_SLUG : (q.get("e") || "underground")).replace(/[^a-z0-9-]/gi, "").toLowerCase();
    if (!slug) return;
    var KEY = "stack_steps_" + slug, me = null;
    try { me = JSON.parse(sessionStorage.getItem(KEY) || "null"); } catch (e) {}
    if (!me || !me.v || !me.sent) me = { v: uuid(), sent: {} };
    var ST = window.Stack || {}, src = "direct";
    try { src = ST.source ? ST.source() : "direct"; } catch (e) {}
    var ref = q.get("ref") || (ST.attr && ST.attr.ref) || null;

    function uuid() {
      if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
      return "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, function () { return Math.floor(Math.random() * 16).toString(16); });
    }
    function send(step, detail) {
      try {
        var k = step + (detail ? ":" + detail : ""); if (me.sent[k]) return;
        me.sent[k] = 1;
        try { sessionStorage.setItem(KEY, JSON.stringify(me)); } catch (e) {}
        var b = JSON.stringify({ slug: slug, visit: me.v, step: step, detail: detail || "", device: Math.min(screen.width, innerWidth) < 760 ? "phone" : "desktop", source: src, ref: ref });
        var url = C.supabaseUrl + "/functions/v1/show-steps";
        if (navigator.sendBeacon) navigator.sendBeacon(url, new Blob([b], { type: "text/plain" }));
        else fetch(url, { method: "POST", headers: { "Content-Type": "text/plain" }, body: b, keepalive: true }).catch(function () {});
      } catch (e) {}
    }
    function why(t) {
      if (/^holding|^tickets held|draft preview/i.test(t)) return null;
      return /full name/i.test(t) ? "name" : /check your email/i.test(t) ? "email" : /phone/i.test(t) ? "phone" : /^max /i.test(t) ? "max" :
        /sold out|\bleft\b/i.test(t) ? "soldout" : /connection|fetch|network|load failed/i.test(t) ? "connection" : "other";
    }
    var $ = function (id) { return document.getElementById(id); }, watched = null, timer = 0;
    function look() {
      timer = 0;
      try {
        var types = $("types");
        if (types && types !== watched && types.children.length && window.IntersectionObserver) {
          watched = types;
          new IntersectionObserver(function (es, o) { if (es.some(function (x) { return x.isIntersecting; })) { send("tickets"); o.disconnect(); } }, { threshold: 0.15 }).observe(types);
        }
        var pay = $("payWrap"); if (pay && !pay.hidden) send("pay");
        var done = $("done"), h = done && !done.hidden && done.querySelector("h2");
        if (h && (done.querySelector(".tlinks") || /you.re in/i.test(h.textContent))) send("paid");
        var m = $("bmsg"), t = m && m.textContent.trim(), c = t && why(t); if (c) send("error", c);
        var page = $("page"); if (page && /Couldn.t load\. Refresh/.test(page.textContent)) send("error", "load");
      } catch (e) {}
    }
    // Back from paying with a new tab: that isn't a new visitor opening the page.
    if (!/^cs_/.test(q.get("s") || "")) send("view");
    document.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest('#types button[data-d="1"]'); if (b) send("pick", b.getAttribute("data-s"));
    }, true);
    document.addEventListener("focusin", function (e) { if (e.target && /^b(name|email|phone)$/.test(e.target.id)) send("form"); });
    document.addEventListener("submit", function (e) { if (e.target && e.target.id === "buy") send("submit"); }, true);
    var root = $("page");
    if (root && window.MutationObserver) new MutationObserver(function () { if (!timer) timer = setTimeout(look, 150); })
      .observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"], characterData: true });
    look();
  } catch (e) {}
})();
