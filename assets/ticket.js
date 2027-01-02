/* One ticket: the QR code for the door, and which nights it's been used. */
(function () {
  var C = window.STACK || {}, FN = (C.supabaseUrl || "") + "/functions/v1/tickets", FR = (C.supabaseUrl || "") + "/functions/v1/friend";
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var t = (new URLSearchParams(location.search).get("t") || "").toLowerCase();
  var TOFTU_ID = "63b511f3-d838-404f-9c2e-5d4b98fbf013";
  if (!/^[0-9a-f]{48}$/.test(t)) { $("msg").textContent = "This ticket link isn't complete. Open it again from your email."; return; }
  function isToftu(ev) { return !ev || ev.slug === "underground" || ev.id === TOFTU_ID; }
  function drawPromoter(d) {
    var k = d.ticket, ev = d.event;
    document.title = (k.type || "Ticket") + " · " + ev.name;
    document.body.classList.remove("toftu");
    document.body.classList.add("pro-ticket");
    document.querySelectorAll(".toftu").forEach(function (el) { el.classList.remove("toftu"); });
    var brand = document.querySelector(".brand");
    if (brand) brand.innerHTML = '<p class="byline">' + esc(d.by || "") + "</p>";
    var h1 = document.querySelector("h1");
    if (h1) { h1.className = "show-name"; h1.textContent = ev.name; }
    $("kind").textContent = k.artist ? "Artist pass" : k.comp ? "Guest list" : "Ticket";
    if (k.staff != null) {   // staff passes only: the green STAFF slab
      document.body.classList.add("staffpass"); $("kind").textContent = "Staff pass";
      $("card").insertAdjacentHTML("afterbegin", '<div class="spband"><b>Staff</b><span>' + esc(k.staff || "Crew") + '</span></div><div class="spstripe" aria-hidden="true"></div>');
    }
    $("ewhere").innerHTML = (ev.address ? esc(ev.venue || "") + (ev.venue ? "<br>" : "") + '<a href="https://maps.google.com/?q=' + encodeURIComponent(ev.address) + '" target="_blank" rel="noopener">' + esc(ev.address) + "</a>" : esc([ev.venue, ev.city].filter(Boolean).join(" · "))) + (ev.age ? "<br>" + esc(ev.age) + " · bring ID" : "");
    $("ttype").textContent = k.type || "Ticket";
    $("tname").textContent = k.name || "";
    $("qr").src = (C.supabaseUrl || "") + "/functions/v1/checkout?a=qr&t=" + t;
    $("pdf").hidden = true;
    $("tcode").textContent = k.status === "valid" ? k.code : "VOID";
    if (k.status !== "valid") $("card").classList.add("void");
    $("rows").innerHTML = (d.nights || []).map(function (n) {
      return '<div class="row"><span>' + esc(n.label) + (n.starts_at ? " · doors " + time(n.starts_at) : "") + "</span>" +
        (n.used_at ? '<b class="used">In at ' + time(n.used_at) + "</b>" : "<b>Not used yet</b>") + "</div>";
    }).join("");
    $("msg").hidden = true; $("tk").hidden = false;
  }
  var time = function (iso) { return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }); };
  function pull(url) {
    return fetch(url).then(function (r) { return r.json().then(function (j) { if (!r.ok) { var e = new Error(j.error || "Not found"); e.status = r.status; throw e; } return j; }); });
  }
  pull(FN + "?a=ticket&t=" + t).catch(function (e) {
    if (!e || e.status !== 404) throw e;
    return pull((C.supabaseUrl || "") + "/functions/v1/checkout?a=ticket&t=" + t);
  }).then(function (d) {
    if (!isToftu(d.event)) return drawPromoter(d);
    var k = d.ticket, ev = d.event;
    document.title = (k.type || "Ticket") + " · " + ev.name;
    $("kind").textContent = k.artist ? "Artist pass · All access" : k.comp ? "Guest list" : "Ticket";
    if (k.artist) { document.body.classList.add("artistpass"); $("card").classList.add("ta"); var wm = document.querySelector(".brand .wm"); if (wm) wm.src = "assets/toftu/wordmark-gold.webp"; }
    if (k.staff != null) {   // staff passes only: the green STAFF slab
      document.body.classList.add("staffpass"); $("kind").textContent = "Staff pass";
      $("card").insertAdjacentHTML("afterbegin", '<div class="spband"><b>Staff</b><span>' + esc(k.staff || "Crew") + '</span></div><div class="spstripe" aria-hidden="true"></div>');
    }
    $("ename").textContent = ev.name;
    $("ewhere").innerHTML = (ev.address ? '<span class="loclabel">The secret location</span><b>' + esc(ev.venue || "") + '</b><br><a href="https://maps.google.com/?q=' + encodeURIComponent(ev.address) + '" target="_blank" rel="noopener">' + esc(ev.address) + "</a>" + (ev.secret_until ? '<br><span class="loclabel">Secret until ' + esc(ev.secret_until) + ". Don't share it.</span>" : "") : esc(ev.venue || "") + (ev.reveal ? '<br><span class="loclabel">Location drops ' + esc(ev.reveal) + "</span>" : "")) +
      (ev.age ? '<br><span class="agepill">' + esc(ev.age) + " · bring ID</span>" : "");
    $("ttype").textContent = k.type || "Ticket";
    $("tname").textContent = k.name || "";
    $("qr").src = FN + "?a=qr&t=" + t;
    $("pdf").href = FN + "?a=pdf&t=" + t;
    if (k.status !== "valid") $("pdf").hidden = true;
    $("tcode").textContent = k.code;
    if (k.status !== "valid") { $("card").classList.add("void"); $("tcode").textContent = "VOID"; }
    $("rows").innerHTML = d.nights.map(function (n) {
      return '<div class="row"><span>' + esc(n.label) + (n.starts_at ? " · doors " + time(n.starts_at) : "") + "</span>" +
        (n.used_at ? '<b class="used">In at ' + time(n.used_at) + "</b>" : "<b>Not used yet</b>") + "</div>";
    }).join("");
    if (k.status === "valid" && !k.comp && !k.artist) give();
    // Night colors: look up where this ticket's nights sit in the show (first night orange, second violet).
    fetch(FN + "?e=" + encodeURIComponent(ev.slug)).then(function (r) { return r.json(); }).then(function (pub) {
      var idx = d.nights.map(function (n) { return (pub.nights || []).findIndex(function (x) { return x.label === n.label; }); }).filter(function (i) { return i >= 0; });
      if (!idx.length || k.artist || k.staff != null) return;   // the artist pass stays all gold
      var card = $("card"), pass = idx.length > 1;
      card.classList.add(pass ? "tp" : idx[0] % 2 ? "t2" : "t1");
      $("ttype").insertAdjacentHTML("afterbegin", idx.map(function (i) { return '<img class="teye" src="assets/toftu/eye-' + (i % 2 ? "sat" : "fri") + '.webp" alt="">'; }).join(""));
    }).catch(function () {});
    $("msg").hidden = true; $("tk").hidden = false;
  }).catch(function () {
    $("msg").textContent = "Couldn't find that ticket. Open it again from your email.";
    // An old link to a ticket that a friend has claimed says where it went.
    pull(FR + "?a=state&t=" + t).then(function (s) {
      if (s.sent_to) $("msg").textContent = "You sent this ticket to " + s.sent_to + ". They have their own QR code now, so this one no longer works.";
    }).catch(function () {});
  });

  // Send to a friend. Separate from everything above: if it can't load, the ticket shows exactly as it always has.
  function give() {
    var box = $("give");
    if (!box) return;
    function post(body) {
      body.t = t;
      return fetch(FR, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
        .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || "Something went wrong."); return j; }); });
    }
    function say(m) { var el = $("gmsg"); if (el) el.textContent = m; }
    function closed() {
      box.innerHTML = '<button class="btn ghost" id="gstart" type="button">Send to a friend</button><p class="msg" id="gmsg" role="status"></p>';
      $("gstart").onclick = function () {
        var b = this; b.disabled = true; say("");
        post({ a: "start" }).then(function (r) { open(r.link); }).catch(function (e) { b.disabled = false; say(e.message); });
      };
    }
    function open(link, note) {
      var words = "I got you a ticket to T.O.F.T.U. Add your name and your QR code comes right up: ";
      box.innerHTML = '<h2>Send to a friend</h2><p>They open the link, add their name and email, and get their own QR code. Until they do, this one still works.</p>' +
        '<button class="btn" id="gshare" type="button">' + (navigator.share ? "Text the link" : "Copy the link") + "</button>" +
        '<form class="buy" id="gform" novalidate><label for="gto">Or email it to them</label><input id="gto" type="email" inputmode="email" autocomplete="off" maxlength="254" placeholder="friend@email.com"><button class="btn ghost" id="gmail" type="submit">Email the link</button></form>' +
        '<p class="msg" id="gmsg" role="status"></p><button class="back" id="gback" type="button">Take the link back</button>';
      say(note || "");
      $("gshare").onclick = function () {
        function copy() {
          if (!navigator.clipboard) return say(link);
          navigator.clipboard.writeText(link).then(function () { say("Link copied. Paste it in a text to your friend."); }, function () { say(link); });
        }
        if (!navigator.share) return copy();
        navigator.share({ text: words + link }).catch(function (e) { if (!e || e.name !== "AbortError") copy(); });
      };
      $("gform").onsubmit = function (e) {
        e.preventDefault();
        var to = $("gto").value.trim(), b = $("gmail");
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(to)) { say("Check your friend's email address."); $("gto").focus(); return; }
        b.disabled = true; say("Sending...");
        post({ a: "email", to: to }).then(function () { say("Sent to " + to + "."); $("gto").value = ""; }).catch(function (x) { say(x.message); }).then(function () { b.disabled = false; });
      };
      $("gback").onclick = function () {
        post({ a: "cancel" }).then(closed).catch(function (e) { say(e.message); });
      };
    }
    pull(FR + "?a=state&t=" + t).then(function (s) {
      if (!s.can) return;
      if (s.link) open(s.link, "Your friend hasn't claimed this one yet."); else closed();
      box.hidden = false;
      // The ticket email's "send it to them" link lands right here.
      if (new URLSearchParams(location.search).get("send")) { if (!s.link) $("gstart").click(); box.scrollIntoView({ block: "center" }); }
    }).catch(function () {});
  }
})();
