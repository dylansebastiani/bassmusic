/* QR landing: /t?c=CODE[&e=show]. A remembered phone unlocks with no typing; anyone else gives an email and is in. */
(function () {
  var S = window.Stack, $ = function (id) { return document.getElementById(id); };
  var c = (S.q.get("c") || window.__QR || "").trim();
  var d = (S.q.get("d") || "").trim();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(d)) return artistTrack(d);
  if (!c) { location.replace("/"); return; }
  S.pageview("/t");
  function paint(title, eyebrow, sub, art) {
    $("title").textContent = title; $("title").classList.remove("sk");
    $("eyebrow").textContent = eyebrow; $("sub").textContent = sub;
    if (art) { $("cover").src = art; $("cover").classList.remove("blank"); }
    $("cover").hidden = !art;
  }
  function loading(t) { $("status").innerHTML = '<span class="t-spin" aria-hidden="true"></span>' + t + "..."; }
  function retry() {
    $("status").innerHTML = 'Couldn\'t reach us. <button type="button" class="hint" id="retry">Try again</button>';
    $("retry").addEventListener("click", function () { location.reload(); });
  }
  function noSignal(t) { paint("No signal", "", t, null); }
  function toCollection(slug) { location.replace("/collection.html" + (slug ? "?new=" + encodeURIComponent(slug) : "")); }
  function showForm(meta) {
    $("status").textContent = "";
    $("join").hidden = false;
    window.Join.mount($("join"), { track: c, cta: "Unlock this track", hint: "Free. Already in? Same email, no code needed: it goes straight into your collection.", onDone: function (r) { toCollection(r.track && r.track.slug || meta && meta.slug); } });
  }
  function dead() {
    $("title").classList.remove("sk"); $("title").textContent = "This code isn't active"; $("sub").innerHTML = 'Check the QR code, or <a href="/" style="color:var(--hot)">start from the homepage</a>.';
    $("eyebrow").hidden = true;
  }
  // Signed-in phones add the track right away, in parallel with the cover lookup, so nobody waits on two calls.
  var t0 = S.token();
  if (t0) {
    loading("Adding it to your collection");
    S.api("track", { c: c, t: t0, e: S.attr.e || null }).then(function (r) { toCollection(r.slug); })
      .catch(function (err) {
        if (err.status === 404) { S.forget(); return meta.then(showForm, function () {}); }
        retry();
      });
  }
  var meta = S.get("track", { c: c, e: S.attr.e || null }).then(function (m) {
    paint(m.title, m.artist || "Unreleased", "Unreleased. Unlock it into your collection.", m.artwork_url);
    if (!t0) showForm(m);
    return m;
  }, function (err) { if (err.status === 404) dead(); else if (!t0) noSignal("Check your connection and scan again."); throw err; });
  meta.catch(function () {});

  // An artist's free download (/t?d=TRACK): the same steps as every track. Email first (a remembered phone
  // skips it), then it goes into their collection, which asks first name / phone / ZIP once and has the download.
  function artistTrack(id) {
    S.pageview("/t");
    var added = false;
    $("eyebrow").textContent = "Free download";
    function go() {
      if (!S.token()) { $("status").textContent = ""; $("join").hidden = false; return window.Join.mount($("join"), { cta: "Unlock this track", hint: "Free. Already in? Same email, no code needed: it goes straight into your collection.", onDone: function () { $("join").hidden = true; go(); } }); }
      loading("Adding it to your collection");
      S.api("playlist", { a: "member-dl", id: id, t: S.token() }).then(function (r) { added = true; toCollection(r.slug); })
        .catch(function (err) {
          if (err.status === 401) { S.forget(); return go(); }
          if (err.status === 404) return off();
          $("status").textContent = err.message || "Couldn't reach us. Try again.";
        });
    }
    function off() { paint("Not a free download", "", "", null); $("sub").innerHTML = 'The artist turned downloads off for this one. <a href="/" style="color:var(--hot)">Back to the homepage</a>.'; $("eyebrow").hidden = true; $("join").hidden = true; $("status").textContent = ""; }
    // Start right away (a signed-in phone is added while the cover loads) and fill the title in when it lands.
    go();
    S.get("playlist", { a: "meta", id: id }).then(function (m) {
      if (!added) paint(m.title, m.artist || "Free download", "Free download. Unlock it into your collection.", m.artwork_url);
    }).catch(function (err) {
      if (err.status === 404) off();
      else if (!S.token()) noSignal("Check your connection and try again.");
    });
  }
})();
