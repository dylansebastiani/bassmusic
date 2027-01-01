// My account: sign in once, see whatever you are here (fan, artist, promoter). Same saved sign-in as the
// promoter and staff apps ("stack_admin"), so the promoter app opens already signed in.
(function () {
  var C = window.STACK || {}, FN = (C.supabaseUrl || "") + "/functions/v1/account";
  if (window.Stack) Stack.pageview("/me");
  var KEY = "stack_admin", tok = ""; try { tok = localStorage.getItem(KEY) || ""; } catch (e) {}
  // From "Sign in to open your ticket": a sticker or member-key session can't open tickets, so start a real email sign-in.
  var FRESH = /[?&]signin=1\b/.test(location.search);
  if (FRESH) { tok = ""; try { localStorage.removeItem(KEY); history.replaceState(null, "", location.pathname); } catch (e) {} }
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var usd = function (c) { return "$" + ((c || 0) / 100).toLocaleString(undefined, { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 }); };
  var me = null, tab = "";
  // The promoter's one artist link per show (/me.html#artist=<show>): sign in, land on the Artist tab.
  // Only the email on a booking ever sees a pass or tracks, so the link itself unlocks nothing.
  var artistLink = location.hash.match(/^#artist(?:=([a-z0-9-]{1,80}))?$/);
  if (artistLink) {
    tab = "artist"; try { localStorage.setItem("me_tab", "artist"); history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
    (function () {
      var lead = document.querySelector("#signin .lead"), kick = $("skick"), head = $("shead"), say = function (n) {
        if (lead) lead.textContent = "Use the email your promoter has for you. Your pass, your profile and your tracks are inside.";
        if (kick) kick.textContent = (n ? n + " / " : "") + "Artists";
      };
      if (head) head.innerHTML = "<span>Your</span> <span>artist</span> <em>home</em>";
      say("");
      if (artistLink[1]) fetch(FN + "?a=show_name&e=" + encodeURIComponent(artistLink[1])).then(function (r) { return r.ok ? r.json() : {}; }).then(function (j) { if (j && j.name) say(j.name); }).catch(function () {});
    })();
  }

  function api(q, body) {
    var o = { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json" } };
    if (tok) o.headers["x-admin-token"] = tok;
    if (body) o.body = JSON.stringify(body);
    return fetch(FN + (q || ""), o).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401) { signOut(); throw new Error("Sign in again."); }
        if (!r.ok) throw new Error(j.error || "Something went wrong. Try again.");
        return j;
      });
    });
  }
  function saveMember(r) { if (r && /^[0-9a-f-]{36}$/i.test(r.member || "")) { try { localStorage.setItem("stack_member", r.member); } catch (e) {} } }
  function signOut() { tok = ""; try { localStorage.removeItem(KEY); } catch (e) {} show("signin"); }
  function show(which) {
    if (which !== "home") document.body.classList.remove("ah");
    document.body.classList.toggle("si", which === "signin");
    $("signin").hidden = which !== "signin"; $("home").hidden = which !== "home"; $("signout").hidden = which !== "home";
    if (which === "signin") $("msg").textContent = "";
  }

  // ---- sign in ----
  $("sf").addEventListener("submit", function (e) {
    e.preventDefault();
    var email = $("semail").value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) { $("smsg").textContent = "Check your email address."; return; }
    $("sgo").disabled = true; $("smsg").textContent = "Sending...";
    tsPass(12000).then(function () { return api("", { a: "signin", email: email, turnstile: tsToken }); }).then(function () {
      $("smsg").innerHTML = "A sign-in email is on its way to <b>" + esc(email) + "</b>. Tap the button in it, or type its code below.";
      sentTo = email; $("cf").hidden = false; $("ccode").focus();
    }).catch(function (err) { $("smsg").textContent = err.message; }).then(function () {
      tsToken = null; if (tsId !== null) turnstile.reset(tsId);
      $("sgo").disabled = false;
    });
  });
  // Bot check (Cloudflare Turnstile), loaded when someone starts typing their email. Same pattern as the home page.
  var tsLoaded = false, tsToken = null, tsId = null, tsWaiters = [];
  function tsGot(t) { tsToken = t; var w = tsWaiters; tsWaiters = []; w.forEach(function (f) { f(); }); }
  function loadTurnstile() {
    if (tsLoaded || !C.turnstileSiteKey) return; tsLoaded = true;
    window.__tsOnload = function () {
      tsId = turnstile.render("#ts", { sitekey: C.turnstileSiteKey, action: "signup", appearance: "interaction-only", "refresh-expired": "auto",
        callback: tsGot, "expired-callback": function () { tsToken = null; }, "error-callback": function () { tsToken = null; } });
    };
    var s = document.createElement("script"); s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?onload=__tsOnload&render=explicit"; s.async = true; document.head.appendChild(s);
  }
  function tsPass(ms) {
    if (!C.turnstileSiteKey || tsToken) return Promise.resolve();
    loadTurnstile();
    return new Promise(function (res) { tsWaiters.push(res); setTimeout(res, ms); });
  }
  $("semail").addEventListener("focus", loadTurnstile, { once: true });
  var sentTo = "";
  $("cf").addEventListener("submit", function (e) {
    e.preventDefault();
    var code = $("ccode").value.replace(/\D/g, "");
    if (code.length !== 6) { $("smsg").textContent = "The code is 6 digits."; return; }
    $("cgo").disabled = true; $("smsg").textContent = "Checking...";
    api("", { a: "code", email: sentTo || $("semail").value.trim(), code: code }).then(function (r) {
      tok = r.token; try { localStorage.setItem(KEY, tok); } catch (err) {} saveMember(r); $("cf").hidden = true; $("smsg").textContent = ""; load();
    }).catch(function (err) { $("smsg").textContent = err.message; }).then(function () { $("cgo").disabled = false; });
  });
  $("signout").addEventListener("click", function () { try { localStorage.removeItem("stack_member"); } catch (e) {} signOut(); });

  // ---- home ----
  function load() {
    $("msg").textContent = "Loading...";
    api("?a=me").then(function (d) {
      me = d; $("msg").textContent = ""; show("home");
      $("hi").innerHTML = "Hey" + (d.name ? " <em>" + esc(d.name) + "</em>" : "");
      $("who").textContent = d.email;
      // Only the roles you have get a tab. The ones you don't have are offered at the bottom of the fan tab.
      if (openHub) tab = "crew";
      if (!tab) { try { tab = localStorage.getItem("me_tab") || ""; } catch (e) {} }
      if (!/^(fan|artist|crew)$/.test(tab)) tab = d.crews.length || d.staff ? "crew" : d.artist.length || d.profile ? "artist" : "fan";
      var tabs = [["fan", "Fan"], ["artist", "Artist"], ["crew", "Promoter"]].filter(function (t) {
        return t[0] === "fan" || t[0] === tab || (t[0] === "artist" ? !!(d.profile || d.artist.length) : !!(d.crews.length || d.staff));
      });
      $("tabs").hidden = tabs.length < 2;
      $("tabs").innerHTML = tabs.map(function (t) { return '<button type="button" role="tab" data-tab="' + t[0] + '" aria-selected="' + (t[0] === tab) + '">' + esc(t[1]) + "</button>"; }).join("");
      draw();
      // From the promoter app's "Door and guest list" button: open that show's hub straight away.
      if (openHub && tab === "crew") {
        hub = openHub; openHub = ""; hubData = null; drawHub(); window.scrollTo(0, 0);
        api("?a=crew&e=" + encodeURIComponent(hub)).then(function (r) { hubData = r; if (hub && tab === "crew") drawHub(); }).catch(function (err) { $("msg").textContent = err.message; });
      }
    }).catch(function (err) { if (tok) $("msg").textContent = err.message; });
  }
  $("tabs").addEventListener("click", function (e) { var b = e.target.closest("[data-tab]"); if (!b) return; tab = b.getAttribute("data-tab"); hub = ""; try { localStorage.setItem("me_tab", tab); } catch (err) {} load(); });

  var LINKS = [["instagram", "Instagram"], ["soundcloud", "SoundCloud"], ["spotify", "Spotify"], ["tiktok", "TikTok"], ["youtube", "YouTube"], ["website", "Website"]];
  var editing = false;
  function profileForm(p) {
    p = p || { links: {} };
    return '<form class="pform pz-form" id="pform" novalidate><h3>' + (me.profile ? "Edit your artist profile" : "Create your artist profile") + '</h3>' +
      '<div class="sub">One profile for every show you play. It shows on your page and on every pass you hold.</div>' +
      (me.profile ? '<div class="pph"><span class="pph-i"' + (p.photo ? ' style="background-image:url(\'' + esc(String(p.photo).replace(/'/g, "%27")) + '\')"' : "") + '></span><div><div class="pz-words"><button type="button" data-photo>' + (p.photo ? "Change photo" : "Add a photo") + '</button></div><p class="msg" id="phmsg" role="status"></p></div><input type="file" id="phfile" accept="image/*" hidden></div>' : "") +
      '<label for="pname">Artist name</label><input id="pname" maxlength="60" value="' + esc(p.name || "") + '">' +
      '<label for="pgenre">Sound</label><input id="pgenre" maxlength="60" placeholder="e.g. riddim, dubstep, wave" value="' + esc(p.genre || "") + '">' +
      '<label for="phome">Hometown</label><input id="phome" maxlength="60" placeholder="e.g. Peoria, IL" value="' + esc(p.hometown || "") + '">' +
      '<label for="pbio">Bio</label><textarea id="pbio" maxlength="400" rows="3">' + esc(p.bio || "") + "</textarea>" +
      LINKS.map(function (l) { return '<label for="pl-' + l[0] + '">' + l[1] + '</label><input id="pl-' + l[0] + '" maxlength="300" value="' + esc((p.links || {})[l[0]] || "") + '">'; }).join("") +
      '<button class="pz-go" type="submit">Save profile</button>' + (me.profile ? '<div class="pz-words"><button type="button" class="m" data-cancel>Cancel</button></div>' : "") +
      '<p class="msg" id="pmsg" role="status"></p></form>';
  }

  // ---- artist home, poster look (assets/poster.css): art up top with their name, then each show as a poster,
  // their music, fans, and one line to edit the profile. No boxes. ----
  var lastWordHot = function (s) { var w = String(s || "").trim().split(/\s+/); if (w.length < 2) return '<span class="pz-fit hot">' + esc(w[0] || "") + "</span>"; var l = w.pop(); return '<span class="pz-fit">' + esc(w.join(" ")) + '</span><span class="pz-fit hot">' + esc(l) + "</span>"; };
  function artistHero(d) {
    var p = d.profile || {}, a0 = (d.artist || [])[0] || {}, pg = d.artist_page;
    var name = p.name || a0.name || "Your artist home";
    var tag = [p.hometown, p.genre].filter(Boolean).join(" / ");
    var h = '<div class="pz-bleed ah-hero"' + (p.photo ? ' style="background-image:url(\'' + esc(String(p.photo).replace(/'/g, "%27")) + '\')"' : "") + '><div class="pz-over"><div>' +
      (tag ? '<p class="pz-tag">' + esc(tag) + "</p>" : "") + '<h2 class="ah-name" data-fit>' + lastWordHot(name) + "</h2></div></div></div>";
    h += '<div class="ah-act">';
    if (pg && pg.live) {
      h += '<button type="button" class="pz-go" data-share-page="' + esc(pg.url) + '">Share my page</button>' +
        '<div class="pz-words"><button type="button" data-copy="' + esc(pg.url) + '">Copy link</button><a href="' + esc(pg.url) + '" target="_blank" rel="noopener">Open</a>' +
        (d.artist_preview ? '<button type="button" class="m" data-edit>Edit</button>' : "") + "</div>";
    } else if (pg) h += '<p class="pz-body">Your page goes live once you\'re on a published lineup. Until then it stays private.</p>';
    if (p.bio) h += '<p class="pz-body ah-bio">' + esc(p.bio) + "</p>";
    return h + "</div>";
  }
  var bgUrl = function (u) { return u ? ' style="background-image:url(\'' + esc(String(u).replace(/'/g, "%27")) + '\')"' : ""; };
  var dayOf = function (iso) { return iso ? new Date(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/Chicago" }) : ""; };
  var bigDay = function (iso) { return iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Chicago" }) : ""; };
  var weekDay = function (iso) { return iso ? new Date(iso).toLocaleDateString("en-US", { weekday: "short", timeZone: "America/Chicago" }) : ""; };
  // Each show they're booked on is a poster: the date huge, the whole flyer edge to edge, the name huge, then the pass.
  function artistShows(d) {
    var list = (d.artist || []).filter(function (a) { return !a.ends || Date.parse(a.ends) + 12 * 3600e3 > Date.now(); });
    if (!list.length) return "";
    return '<section class="ah-shows"><span class="pz-label">' + (list.length === 1 ? "Your show" : "Your shows") + "</span>" + list.map(function (a) {
      // The flyer whole, at its own shape. No flyer: laser art with the name.
      var art = a.image ? '<a class="ash-f pic" href="' + esc(a.link || "#") + '"><img src="' + esc(a.image) + '" alt="' + esc(a.show) + ' flyer" decoding="async"></a>'
        : '<a class="ash-f none" href="' + esc(a.link || "#") + '" aria-label="' + esc(a.show) + '"></a>';
      return '<article class="ash">' + (a.when ? '<div data-fit><span class="pz-fit">' + esc(bigDay(a.when)) + "</span></div>" : "") + art +
        '<div data-fit class="ash-n"><span class="pz-fit">' + esc(a.show) + "</span></div>" +
        '<p class="pz-tag ash-t">' + esc([weekDay(a.when), a.city, "as " + a.name].filter(Boolean).join(" / ")) + (a.code ? " / code " + esc(a.code) : "") + "</p>" +
        (a.sell_link || a.sold ? '<div class="pz-num ash-s"><b>' + (a.sold || 0) + "</b><span>" + (a.sold === 1 ? "Ticket<br>sold" : "Tickets<br>sold") + "</span></div>" : "") +
        '<div class="pz-words ash-b">' + (a.url ? '<a href="' + esc(a.url) + '">' + (a.claimed ? "Artist pass" : "Get my artist pass") + "</a>" : "") +
          // Tracks for this show are added on its pass. The link scrolls straight to the tracks card there.
          (a.url && a.claimed ? '<a href="' + esc(a.url) + '#:~:text=Your%20tracks">Add tracks</a>' : "") +
          (a.sell_link ? '<button type="button" data-copy="' + esc(a.sell_link) + '">Sell link</button>' : "") + "</div>" +
        (a.url ? "" : '<p class="pz-body ash-x">Sign in with your email to open your pass.</p>') + "</article>";
    }).join("") + "</section>";
  }
  // Other shows near the ones they play (same state), from the public show directory. Filled in after the page draws.
  var nearbyCache = null;
  function nearbyStates(d) {
    var st = {};
    (d.artist || []).concat(d.profile ? [{ city: d.profile.hometown }] : []).forEach(function (a) { var m = String(a.city || "").match(/,\s*([A-Za-z]{2})\b/); if (m) st[m[1].toUpperCase()] = 1; });
    return st;
  }
  function drawNearby() {
    var el = document.getElementById("nearby"); if (!el || !nearbyCache) return;
    var st = nearbyStates(me), mine = {};
    (me.artist || []).forEach(function (a) { mine[String(a.show).toLowerCase()] = 1; });
    var near = nearbyCache.filter(function (c) { return c && !mine[String(c.name).toLowerCase()] && (!Object.keys(st).length || st[String(c.state || "").toUpperCase()]); }).slice(0, 12);
    if (!near.length) { el.innerHTML = ""; return; }
    el.innerHTML = '<div class="arh"><h2>Shows near you</h2><a href="/shows">See all</a></div><div class="arail">' + near.map(function (c) {
      var href = /^\/[a-z0-9-]/.test(c.url || "") || /^https:\/\//.test(c.url || "") ? c.url : "/shows";
      return '<a class="anb" href="' + esc(href) + '"' + (/^https:/.test(href) ? ' target="_blank" rel="noopener"' : "") + '><span class="anb-f' + (c.flyer ? " fit" : " none") + '"' + (c.flyer ? ' style="--g:url(\'' + esc(String(c.flyer).replace(/'/g, "%27")) + '\')"' : "") + ">" +
        (c.flyer ? '<img src="' + esc(c.flyer) + '" alt="" loading="lazy" decoding="async">' : "<b>" + esc(c.name) + "</b>") + "</span><b>" + esc(c.name) + "</b><small>" + esc([c.when, [c.city, c.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ")) + "</small></a>";
    }).join("") + "</div>";
  }
  function loadNearby() {
    if (nearbyCache) return drawNearby();
    fetch((C.supabaseUrl || "") + "/functions/v1/directory").then(function (r) { return r.ok ? r.json() : {}; }).then(function (j) {
      nearbyCache = Array.isArray(j && j.shows) ? j.shows : []; drawNearby();
    }).catch(function () {});
  }
  // Their music in one swipe row of big covers: tap Copy link to share a track.
  function artistTracks(d) {
    var t = d.artist_tracks || []; if (!t.length) return "";
    var dash = (d.artist || []).filter(function (a) { return a.url && a.claimed; })[0];
    return '<section class="ah-music"><span class="pz-label">Your music</span><div class="pz-rail">' + t.map(function (x) {
      return '<div class="att"><div class="att-c' + (x.art_url ? "" : " none") + '"' + bgUrl(x.art_url) + "></div>" +
        "<b>" + esc(x.title) + '</b><span class="pz-label">' + (x.free ? "Free download" : "Stream only") + "</span>" +
        (x.link ? '<div class="pz-words"><button type="button" data-copy="' + esc(x.link) + '">Copy link</button></div>' : "") + "</div>";
    }).join("") + "</div>" +
      (dash ? '<p class="pz-body atg-n">Add or swap tracks on <a href="' + esc(dash.url) + '">your artist pass</a>. Every free download adds that fan to your list.</p>' : "") + "</section>";
  }
  function artistFans(d) {
    var f = d.artist_fans; if (!f || !(d.artist_tracks || []).length) return "";
    var people = {}; f.forEach(function (r) { people[(r.email || r.name || "").toLowerCase()] = r; });
    var n = Object.keys(people).length, names = Object.keys(people).slice(0, 3).map(function (k) { return people[k].name || people[k].email; });
    return '<section class="ah-fans"><div class="pz-num"><b>' + n + "</b><span>" + (n === 1 ? "Fan" : "Fans") + '</span></div><p class="pz-body">' +
      (n ? f.length + (f.length === 1 ? " download" : " downloads") + " across your shows" + (names.length ? ". Latest: " + names.map(esc).join(", ") : "") : "Everyone who grabs a free track shows up here with name, email, phone and ZIP.") + "</p>" +
      (n ? '<div class="pz-words"><button type="button" data-fans-csv>Download list</button></div>' : "") + "</section>";
  }
  function fansCsv() {
    var rows = me.artist_fans || [], cols = ["name", "email", "phone", "zip", "track_title", "created_at"];
    var q = function (v) { v = String(v == null ? "" : v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
    var csv = ["Name,Email,Phone,ZIP,Track,Date"].concat(rows.map(function (r) { return cols.map(function (c) { return q(r[c]); }).join(","); })).join("\n");
    var a = document.createElement("a"), name = ((me.profile && me.profile.name) || (me.artist[0] && me.artist[0].name) || "fans").replace(/[^\w -]+/g, "");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = name + " - fans.csv";
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  document.addEventListener("click", function (e) {
    if (e.target.closest && e.target.closest("[data-fans-csv]")) return fansCsv();
    var sp = e.target.closest && e.target.closest("[data-share-page]"); if (!sp) return;
    var url = sp.getAttribute("data-share-page");
    if (navigator.share) navigator.share({ title: "My artist page", url: url }).catch(function () {});
    else { var c = document.querySelector('.ah-act [data-copy]'); if (c) c.click(); }
  });
  // Poster type: each .pz-fit line is sized to fill its [data-fit] column. Too long to stay big: it wraps instead.
  function fitType() {
    document.querySelectorAll("[data-fit]").forEach(function (box) {
      var w = box.clientWidth; if (!w) return;
      box.querySelectorAll(".pz-fit").forEach(function (el) {
        el.style.whiteSpace = ""; el.style.width = ""; el.style.fontSize = "100px";
        var px = 100 * w / (el.getBoundingClientRect().width || w);
        el.style.lineHeight = "";
        if (px < 40) { el.style.whiteSpace = "normal"; el.style.width = "auto"; el.style.lineHeight = ".95"; px = 40; }
        el.style.fontSize = Math.min(px, 180) + "px";
      });
    });
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitType);
  window.addEventListener("resize", function () { clearTimeout(fitType.t); fitType.t = setTimeout(fitType, 120); });
  // Promoter home, in the 3D look: the next show as a poster up top, its count, one green button, then everything else in one glass panel.
  function crewHome(d) {
    var groups = [], byName = {}, all = [];
    d.crews.forEach(function (c) {
      var k = String(c.name || "").toLowerCase();
      if (!byName[k]) { byName[k] = { name: c.name, owner: false, promo: null, shows: [] }; groups.push(byName[k]); }
      var g = byName[k]; if (c.role === "owner") g.owner = true;
      if (c.kind === "promoter") g.promo = c;
      g.shows = g.shows.concat(c.shows || []);
    });
    groups.forEach(function (g) { g.shows.forEach(function (sh) { all.push({ sh: sh, g: g }); }); });
    var promo = groups.filter(function (g) { return g.promo; })[0], h = "";
    if (!all.length && !d.staff) {
      if (promo) return '<div class="ui-sec ph-empty"><p class="ui-k">' + esc(promo.name) + '</p><h2 class="ui-title">No shows <span class="hot">yet</span></h2>' +
        '<p class="ui-note">Answer five questions. Your page is ready to sell.</p><a class="ui-go" href="promoter.html#show/new/1">Add a show</a></div>';
      return '<div class="ui-sec ph-empty"><p class="ui-k">Throw a show?</p><h2 class="ui-title">Sell your <span class="hot">tickets</span></h2>' +
        '<p class="ui-note">Your own Stripe and a custom page for every show. Your buyers pay the fee, so you keep your full ticket price.</p>' +
        '<a class="ui-go" href="promoter.html">Open a promoter account</a><div class="ui-alt"><a href="' + esc(d.demo) + '">Try a test ticket first</a></div></div>';
    }
    // Next show: the newest one on sale, else the newest one.
    var next = all.filter(function (x) { return x.sh.on_sale; })[0] || all[0];
    if (next) {
      var sh = next.sh, g = next.g;
      h += '<div class="ui-sec"><div class="ui-hero ph-hero"' + bgUrl(sh.image) + '><div class="ui-over"><div>' +
        '<p class="ui-k">' + esc(g.name) + "</p><h2 class=\"ui-title\">" + esc(sh.name) + "</h2>" +
        '<p class="ui-meta">' + esc(sh.nights.join(" + ")) + '</p><p class="ui-meta" style="margin-top:6px"><span class="ui-live' + (sh.on_sale ? '">On sale' : ' off">Not on sale yet') + "</span></p></div></div></div>" +
        '<div class="ui-stat"><b>' + (sh.sold || 0) + "</b><span>" + (sh.sold === 1 ? "ticket sold" : "tickets sold") + "</span></div>" +
        (sh.cap ? '<p class="ui-note">' + sh.cap + " spots a night</p>" : "") +
        (sh.sales && sh.sales.count ? '<p class="ui-note ph-save">' + StackSavings.line(sh.sales) + "</p>" : "") +
        '<button type="button" class="ui-go" data-hub="' + esc(sh.slug) + '">Open my show</button>' +
        '<div class="ui-alt"><button type="button" data-copy="' + esc(sh.link) + '">Copy ticket link</button><a href="' + esc(sh.link) + '" target="_blank" rel="noopener">View my page</a>' + (g.promo ? '<a href="promoter.html">Sales and numbers</a>' : "") + "</div></div>";
    }
    var rows = "";
    all.forEach(function (x) {
      if (x === next) return;
      rows += '<button type="button" data-hub="' + esc(x.sh.slug) + '"><span><b>' + esc(x.sh.name) + "</b><small>" + esc(x.sh.nights.join(" + ")) +
        " · " + (x.sh.on_sale ? (x.sh.sold || 0) + " sold" : "Not on sale yet") + "</small></span><i>&rarr;</i></button>";
    });
    groups.forEach(function (g) {
      var p = g.promo; if (!p) return;
      if (!p.stripe_ready && p.role === "owner") rows = '<a class="warn" href="promoter.html"><span><b>Connect Stripe</b><small>Do it before your next show goes on sale, so ticket money goes straight to your bank.</small></span><i>&rarr;</i></a>' + rows;
      rows += '<a href="promoter.html#show/new/1"><span><b>Add a show</b><small>Answer five questions. Your page is ready to sell.</small></span><i>&rarr;</i></a>';
      if (g.shows.length) rows += '<a href="promoter.html#crowd/"><span><b>Message my crowd</b><small>Email everyone who bought. You review it before it sends.</small></span><i>&rarr;</i></a>';
    });
    // The apps go first so they are one tap from the top of the list, not buried under every show.
    var apps = (promo || d.staff ? '<a href="promoter.html"><span><b>Promoter app</b><small>' + (promo ? "Sales, numbers, street team, music and every tool." : "Every promoter crew, their shows and numbers.") + '</small></span><i>&rarr;</i></a>' : "") +
      (d.staff ? '<a href="admin.html"><span><b>Staff app</b><small>Every show, every crew.</small></span><i>&rarr;</i></a>' : "");
    rows = apps + rows;
    if (rows) h += '<div class="ui-sec"><span class="ui-lab">' + (all.length > 1 ? "Your other shows and tools" : "More") + '</span><div class="ui-glass">' + rows + "</div></div>";
    if (promo && promo.promo.stripe_ready) h += '<p class="ui-sec ui-note ph-stripe">' + StackSavings.stripeNote() + "</p>";
    return h;
  }
  function draw() {
    var d = me, h = "";
    if (tab === "fan") {
      // Next show up top (flyer, countdown, tickets), then other upcoming shows, then stubs from past shows (assets/fan.js).
      var soon = d.tickets.filter(function (s) { return !s.past; }).length;
      // No show coming up: the laser art, one line, one button. Never a bare line of text.
      if (!soon) h += '<div class="fn-hero"><img src="assets/art/fans-burst.webp" srcset="assets/art/fans-burst.webp 960w, assets/art/fans-burst-2x.webp 1920w" sizes="100vw" width="1920" height="800" alt="" decoding="async"></div>' +
        '<div class="ui-sec fan-none"><p class="ui-k">' + (d.tickets.length ? "Nothing coming up" : "No tickets yet") + '</p><h2 class="ui-title">Find your next <span class="hot">show</span></h2>' +
        '<p class="ui-note">Tickets you buy with this email land here with a countdown.</p><a class="ui-go" href="/shows">Find a show</a></div>';
      h += d.tickets.length && window.Fan ? '<div id="fanShows" class="ui-sec' + (soon ? "" : " past-only") + '"></div>' : "";
      h += '<div class="ui-sec"><span class="ui-lab">Your music</span><a class="fn-music" href="' + esc(d.music) + '"><img src="assets/art/fans-burst.webp" srcset="assets/art/fans-burst.webp 960w, assets/art/fans-burst-2x.webp 1920w" sizes="(min-width:900px) 560px, 100vw" width="960" height="400" alt="" loading="lazy">' +
        '<span><b>My collection</b><small>Every track you\'ve unlocked, to play or download.</small></span><i>Open &rarr;</i></a></div>';
      var inv = "";
      if (!d.profile && !d.artist.length) inv += '<button type="button" data-gotab="artist"><span><b>Play shows?</b><small>' + (d.artist_preview ? "Make a free artist profile." : "Artist profiles are coming soon. Join the list.") + "</small></span><i>&rarr;</i></button>";
      if (!d.crews.length && !d.staff) inv += '<button type="button" data-gotab="crew"><span><b>Throw a show?</b><small>Sell tickets with your own Stripe. Your buyers pay the fee.</small></span><i>&rarr;</i></button>';
      if (inv) h += '<div class="ui-sec"><span class="ui-lab">Not yet</span><div class="ui-glass">' + inv + "</div></div>";
    }
    if (tab === "artist") {
      // Their art and name, then each show as a poster, shows nearby, their music, fans, and one line to edit the profile.
      var home = d.profile || d.artist.length;
      if (home) h += artistHero(d) + artistShows(d) + '<div id="nearby"></div>' + artistTracks(d) + artistFans(d);
      if (editing) h += profileForm(d.profile);
      else if (d.profile && d.artist_preview) h += '<button type="button" class="ah-edit" data-edit><span class="pz-label">Name, photo, sound, links</span><span data-fit><span class="pz-fit">Edit profile &rarr;</span></span></button>';
      if (!d.profile && !d.artist.length && !editing) {
        h += d.artist_preview
          ? '<div class="mcard"><h3>Play shows?</h3><div class="sub">Make one artist profile. Every promoter who books you gets it already filled in, and your shows, passes and sell links all live here.</div><button type="button" class="mbtn" data-edit>Create artist profile</button></div>'
          : '<div class="mcard"><h3>Artist profiles are coming soon</h3><div class="sub">One profile for every show you play, with your passes, guest lists and sell links in one place. Join the list and we\'ll tell you the day it opens.</div><a class="mbtn" href="' + esc(d.waitlist) + '">Join the artist list</a></div>';
      }
    }
    if (tab === "crew") {
      if (hub) { drawHub(); return; }
      h += crewHome(d);
    }
    $("panes").innerHTML = h;
    document.body.classList.toggle("fn", tab === "fan");
    document.body.classList.toggle("ah", tab === "artist" && !!(d.profile || d.artist.length));
    document.body.classList.toggle("ph", tab === "crew" && !hub && !!document.querySelector(".ph-hero"));
    fitType();
    if (tab === "artist") {
      // Wide flyers get a wider card so nothing is cropped.
      document.querySelectorAll(".ash-f.pic img").forEach(function (img) {
        var fit = function () { if (img.naturalWidth > img.naturalHeight * 1.15) img.closest(".ash").classList.add("wide"); img.parentNode.classList.add("in"); };
        if (img.complete && img.naturalWidth) fit(); else img.addEventListener("load", fit);
        img.addEventListener("error", function () { img.parentNode.classList.add("in"); });
      });
      if ($("nearby")) loadNearby();
    }
    if (tab === "fan" && $("fanShows")) window.Fan.draw($("fanShows"), d.tickets, { signin: "/me.html?signin=1" });
  }

  // Profile: edit, cancel, save. Copy buttons for sell links.
  document.addEventListener("click", function (e) {
    if (!e.target.closest) return;
    var gt = e.target.closest("[data-gotab]");
    if (gt) { tab = gt.getAttribute("data-gotab"); hub = ""; try { localStorage.setItem("me_tab", tab); } catch (err) {} load(); window.scrollTo(0, 0); return; }
    if (e.target.closest("[data-edit]")) { editing = true; draw(); return; }
    if (e.target.closest("[data-cancel]")) { editing = false; draw(); return; }
    var c = e.target.closest("[data-copy]");
    if (c) {
      var t = c.getAttribute("data-copy"), was = c.textContent, done = function () { c.textContent = "Copied"; setTimeout(function () { c.textContent = was; }, 1800); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, function () { window.prompt("Copy this:", t); }); else window.prompt("Copy this:", t);
    }
  });
  document.addEventListener("input", function (e) {
    if (!e.target.hasAttribute || !e.target.hasAttribute("data-findbox")) return;
    var q = e.target.value.trim().toLowerCase();
    document.querySelectorAll(".prow").forEach(function (row) { row.hidden = !!q && row.getAttribute("data-find").indexOf(q) < 0; });
    if (q) document.querySelectorAll("details.buyers").forEach(function (d) { d.open = true; });
  });
  // Press photo: shrink it on the phone (long side 1600px), upload, save. The server copies it onto every pass.
  function shrink(file) {
    return new Promise(function (ok, no) {
      var img = new Image(), u = URL.createObjectURL(file);
      img.onload = function () {
        var k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement("canvas");
        c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
        c.toBlob(function (b) { b ? ok(b) : no(new Error("Couldn't read that photo. Try a JPG or PNG.")); }, "image/jpeg", 0.86);
      };
      img.onerror = function () { URL.revokeObjectURL(u); no(new Error("Couldn't read that photo. Try a JPG or PNG.")); };
      img.src = u;
    });
  }
  document.addEventListener("click", function (e) { if (e.target.closest && e.target.closest("[data-photo]") && $("phfile")) $("phfile").click(); });
  document.addEventListener("change", function (e) {
    if (e.target.id !== "phfile" || !e.target.files || !e.target.files[0]) return;
    var f = e.target.files[0], m = $("phmsg"), btn = document.querySelector("[data-photo]");
    if (btn) btn.disabled = true; m.textContent = "Uploading...";
    shrink(f).then(function (blob) {
      return api("", { a: "photo-url", ext: "jpg" }).then(function (r) {
        return fetch(r.upload_url, { method: "PUT", headers: { "Content-Type": r.content_type }, body: blob }).then(function (x) { if (!x.ok) throw new Error("Upload failed. Try again."); return r.path; });
      });
    }).then(function (path) { return api("", { a: "photo", path: path }); })
      .then(function () { m.textContent = "Photo saved."; return api("?a=me"); })
      .then(function (d) { me = d; var i = document.querySelector(".pph-i"); if (i && d.profile && d.profile.photo) i.style.backgroundImage = "url('" + String(d.profile.photo).replace(/'/g, "%27") + "')"; if (btn) { btn.disabled = false; btn.textContent = "Change photo"; } })
      .catch(function (err) { m.textContent = err.message; if (btn) btn.disabled = false; });
  });
  document.addEventListener("submit", function (e) {
    if (e.target.id !== "pform") return;
    e.preventDefault();
    var links = {}; LINKS.forEach(function (l) { links[l[0]] = $("pl-" + l[0]).value.trim(); });
    $("pmsg").textContent = "Saving...";
    api("", { a: "profile", name: $("pname").value.trim(), genre: $("pgenre").value.trim(), hometown: $("phome").value.trim(), bio: $("pbio").value.trim(), links: links })
      .then(function () { editing = false; load(); }).catch(function (err) { $("pmsg").textContent = err.message; });
  });

  // ---- the show hub: one show, in its own colors ----
  var hub = "", hubData = null;
  var openHub = ((location.hash.match(/^#show=([a-z0-9-]{1,80})$/) || [])[1]) || "";
  if (openHub) { try { history.replaceState(null, "", location.pathname); } catch (e) {} }
  function initials(n) { return String(n || "?").replace(/[^A-Za-z0-9 ]/g, "").split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w[0]; }).join("").toUpperCase() || "?"; }
  function phoneFmt(v) { var m = String(v || "").match(/^\+1(\d{3})(\d{3})(\d{4})$/); return m ? "(" + m[1] + ") " + m[2] + "-" + m[3] : v; }
  function personRow(p, tag) {
    return '<div class="prow" data-find="' + esc(((p.stage || "") + " " + p.name + " " + p.email + " " + p.phone + " " + (p.list || "")).toLowerCase()) + '">' +
      '<span class="pin' + (p.checked_in ? " in" : "") + '" title="' + (p.checked_in ? "Checked in" : "Not checked in") + '"></span>' +
      '<span class="pinfo"><b>' + esc(p.stage || p.name || "No name") + "</b>" + (p.stage && p.name && p.stage !== p.name ? '<span class="preal">' + esc(p.name) + (p.checked_in ? ", checked in" : "") + "</span>" : "") +
      (tag && p.list ? '<i class="ptag">' + esc(/^(Guest of |Staff(:|$))/.test(p.list) ? p.list : p.list + "'s list") + "</i>" : "") +
      (p.stage ? "" : "<span>" + esc(p.what) + (p.checked_in ? ", checked in" : "") + "</span>") +
      '<span class="pcontact">' + [p.phone ? '<a href="tel:' + esc(p.phone) + '">' + esc(phoneFmt(p.phone)) + "</a>" : "", p.email ? '<a href="mailto:' + esc(p.email) + '">' + esc(p.email) + "</a>" : ""].filter(Boolean).join(" ") + "</span></span>" +
      (p.order_id && hubData && hubData.can_add_guests ? '<button type="button" class="prm" data-rm="' + esc(p.order_id) + '" data-rmname="' + esc(p.name) + '">Remove</button>' : "") + "</div>";
  }
  // ---- lineup + set times (draft only; staff publish it) ----
  var lu = null, luDirty = false;
  function luState() { if (!lu && hubData && hubData.lineup) lu = JSON.parse(JSON.stringify(hubData.lineup)); return lu || []; }
  function lineupHtml() {
    var L = luState(), live = L.some(function (n) { return n.public; });
    return '<h3>Lineup and set times</h3><p class="lnote">' + (live
        ? "The lineup is public. Changes you save here are a draft: they go live when Subduction publishes again."
        : "Private draft. Nobody sees this until Subduction publishes the lineup.") + "</p>" +
      L.map(function (n, ni) {
        return '<div class="lnight"><h4 class="gh">' + esc(n.label) + "</h4>" +
          (n.acts.length ? "" : '<p class="mempty">No sets yet.</p>') +
          n.acts.map(function (a, ai) {
            return '<div class="lrow"><input class="ltime" data-ln="' + ni + '" data-la="' + ai + '" data-lf="note" value="' + esc(a.note || "") + '" maxlength="40" placeholder="11–12" aria-label="Set time">' +
              '<input class="lname" data-ln="' + ni + '" data-la="' + ai + '" data-lf="name" value="' + esc(a.name) + '" maxlength="80" placeholder="Artist" aria-label="Artist">' +
              '<span class="lbtns"><button type="button" data-lmv="-1" data-ln="' + ni + '" data-la="' + ai + '" aria-label="Move up"' + (ai ? "" : " disabled") + ">↑</button>" +
              '<button type="button" data-lmv="1" data-ln="' + ni + '" data-la="' + ai + '" aria-label="Move down"' + (ai < n.acts.length - 1 ? "" : " disabled") + ">↓</button>" +
              '<button type="button" data-ldel data-ln="' + ni + '" data-la="' + ai + '" aria-label="Remove this set">✕</button></span></div>';
          }).join("") +
          '<button type="button" class="ladd" data-ladd="' + ni + '">Add a set</button></div>';
      }).join("") +
      '<button type="button" class="mbtn lsave" data-lsave' + (luDirty ? "" : " disabled") + ">Save draft</button>" +
      '<p class="msg" id="lmsg" role="status">' + (luDirty ? "Unsaved changes." : "") + "</p>";
  }
  function luRedraw(focusSel) {
    var sec = $("lsec"); if (!sec) return;
    sec.innerHTML = lineupHtml();
    if (focusSel) { var f = sec.querySelector(focusSel); if (f) f.focus(); }
  }
  document.addEventListener("input", function (e) {
    var el = e.target; if (!el.hasAttribute || !el.hasAttribute("data-lf")) return;
    luState()[+el.getAttribute("data-ln")].acts[+el.getAttribute("data-la")][el.getAttribute("data-lf")] = el.value;
    if (!luDirty) { luDirty = true; var b = document.querySelector("[data-lsave]"); if (b) b.disabled = false; $("lmsg").textContent = "Unsaved changes."; }
  });
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-lmv],[data-ldel],[data-ladd],[data-lsave]"); if (!t) return;
    var L = luState();
    if (t.hasAttribute("data-ladd")) {
      var ni = +t.getAttribute("data-ladd"); L[ni].acts.push({ name: "", note: "" }); luDirty = true;
      return luRedraw('[data-ln="' + ni + '"][data-la="' + (L[ni].acts.length - 1) + '"][data-lf="note"]');
    }
    if (t.hasAttribute("data-lsave")) {
      t.disabled = true; $("lmsg").textContent = "Saving...";
      var body = { a: "lineup", e: hub, nights: L.map(function (n) { return { id: n.id, acts: n.acts.filter(function (x) { return (x.name || "").trim(); }) }; }) };
      return fetch(FN, { method: "POST", headers: { "Content-Type": "application/json", "x-admin-token": tok }, body: JSON.stringify(body) })
        .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || "Couldn't save. Try again."); }); })
        .then(function () { return api("?a=crew&e=" + encodeURIComponent(hub)); })
        .then(function (r) { hubData = r; lu = null; luDirty = false; luRedraw(); $("lmsg").textContent = "Draft saved. It stays private until Subduction publishes."; })
        .catch(function (err) { t.disabled = false; $("lmsg").textContent = err.message; });
    }
    var n = +t.getAttribute("data-ln"), i = +t.getAttribute("data-la"), acts = L[n].acts;
    if (t.hasAttribute("data-ldel")) acts.splice(i, 1);
    else { var j = i + (+t.getAttribute("data-lmv")); if (j < 0 || j >= acts.length) return; var x = acts[i]; acts[i] = acts[j]; acts[j] = x; }
    luDirty = true; luRedraw();
  });
  // ---- door app: open it, set the PIN, send it to the door crew ----
  var newPin = "";
  function doorHtml(r) {
    var d = r.door, link = d.link.replace(/^https?:\/\//, "");
    return '<section class="hs" id="dsec"><h3>Door app</h3>' +
      '<p class="lnote">Your door crew scans tickets and finds people by name with this. It\'s for this show only.</p>' +
      '<div class="dgrid"><button type="button" class="mbtn dopen" data-dooropen>Open the door app</button>' +
      '<button type="button" class="obtn" data-doorsend>Send to your door crew</button></div>' +
      '<div class="sfield dlink"><span>' + esc(link) + '</span><button type="button" data-copy="' + esc(d.link) + '">Copy</button></div>' +
      '<form id="pinform" class="pinrow" novalidate><label for="dpin">' + (d.has_pin ? "Door PIN is set. Change it:" : "Set a door PIN so your crew can sign in:") + "</label>" +
      '<span class="pinin"><input id="dpin" inputmode="numeric" autocomplete="off" maxlength="8" placeholder="4 to 8 numbers" value="' + esc(newPin) + '">' +
      '<button class="obtn" type="submit">' + (d.has_pin ? "Change PIN" : "Set PIN") + "</button></span>" +
      (d.has_pin ? '<span class="pinhelp">Changing it stops the old PIN from working. Phones already signed in stay in.</span>' : "") +
      '<p class="msg" id="dmsg" role="status"></p></form></section>';
  }
  function crewPost(body) {
    body.e = hub;
    return fetch(FN, { method: "POST", headers: { "Content-Type": "application/json", "x-admin-token": tok }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || "Something went wrong. Try again."); return j; }); });
  }
  document.addEventListener("submit", function (e) {
    if (e.target.id !== "pinform") return;
    e.preventDefault();
    var pin = $("dpin").value.replace(/\D/g, ""), m = $("dmsg");
    if (pin.length < 4) { m.textContent = "Use 4 to 8 numbers."; return; }
    if (hubData.door.has_pin && !window.confirm("Change the door PIN to " + pin + "? The old PIN stops working.")) return;
    m.textContent = "Saving...";
    crewPost({ a: "door_pin", pin: pin }).then(function () {
      newPin = pin; hubData.door.has_pin = true;
      var sec = $("dsec"); sec.outerHTML = doorHtml(hubData);
      $("dmsg").textContent = "Door PIN set to " + pin + ". Send it to your door crew with the link.";
    }).catch(function (err) { m.textContent = err.message; });
  });
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-dooropen],[data-doorsend],[data-doorlist],[data-doorcsv]"); if (!t || !hubData) return;
    if (t.hasAttribute("data-dooropen")) {
      t.disabled = true; t.textContent = "Opening...";
      return crewPost({ a: "door_open" }).then(function (j) {
        try { localStorage.setItem("stack_door_" + hub, j.token); } catch (x) {}
        location.href = hubData.door.link.replace(/^https?:\/\/[^/]+/, "");
      }).catch(function (err) { t.disabled = false; t.textContent = "Open the door app"; window.alert(err.message); });
    }
    if (t.hasAttribute("data-doorsend")) {
      var msg = "Door app for " + hubData.show + ": " + hubData.door.link + (newPin ? "\nPIN: " + newPin : hubData.door.has_pin ? "\nI'll send you the PIN." : "");
      if (navigator.share) return navigator.share({ title: "Door app", text: msg }).catch(function () {});
      return copyText(msg).then(function () { t.textContent = "Copied. Paste it in a text"; setTimeout(function () { t.textContent = "Send to your door crew"; }, 2500); });
    }
    var rows = doorRows(hubData);
    if (t.hasAttribute("data-doorcsv")) return downloadCsv(rows);
    openDoorList(rows);
  });
  function copyText(txt) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(txt);
    var ta = document.createElement("textarea"); ta.value = txt; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } catch (x) {} document.body.removeChild(ta); return Promise.resolve();
  }
  // Everyone who can get in, one row per night they're good for, A to Z.
  function doorRows(r) {
    var out = [];
    var add = function (list, kind) {
      list.forEach(function (p) {
        var label = kind === "Artist" ? "Artist" : kind === "Guest" ? (/^(Guest of |Staff(:|$))/.test(p.list || "") ? p.list : (p.list ? p.list + "'s list" : "Guest list")) : p.what || "Ticket";
        (p.nights && p.nights.length ? p.nights : r.nights).forEach(function (n) {
          out.push({ night: n, name: p.name || "", stage: p.stage || "", kind: kind, label: label, phone: p.phone || "", email: p.email || "", count: p.tickets || 1, in: p.checked_in || 0 });
        });
      });
    };
    add(r.artist_people || [], "Artist"); add(r.guests || [], "Guest"); add(r.buyers || [], "Ticket");
    var order = r.nights || [];
    return out.sort(function (a, b) { return order.indexOf(a.night) - order.indexOf(b.night) || (a.stage || a.name).localeCompare(b.stage || b.name); });
  }
  function downloadCsv(rows) {
    var q = function (v) { v = String(v == null ? "" : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var lines = [["Night", "Name", "Artist name", "Type", "Tickets", "Phone", "Email", "Checked in"].join(",")].concat(rows.map(function (x) {
      return [x.night, x.name, x.stage, x.label, x.count, phoneFmt(x.phone), x.email, x.in ? "Yes" : ""].map(q).join(",");
    }));
    var blob = new Blob([lines.join("\n")], { type: "text/csv" }), a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = (hubData.slug || "show") + "-door-list.csv"; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function openDoorList(rows) {
    var byNight = {}; rows.forEach(function (x) { (byNight[x.night] = byNight[x.night] || []).push(x); });
    var html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Door list: ' + esc(hubData.show) + "</title><style>" +
      "body{font:14px/1.35 -apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#111;margin:24px;max-width:820px}" +
      "h1{font-size:20px;margin:0 0 4px}p.s{margin:0 0 16px;color:#555}h2{font-size:16px;margin:22px 0 6px;padding-bottom:4px;border-bottom:2px solid #111}" +
      "table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:7px 6px;border-bottom:1px solid #ddd;vertical-align:top}th{font-size:12px;color:#555;font-weight:600}" +
      "td.b{width:22px}td.b span{display:inline-block;width:14px;height:14px;border:1.5px solid #111;border-radius:2px}td.b span.on{background:#111}" +
      "small{display:block;color:#666}.t{white-space:nowrap}button{font:inherit;padding:8px 14px;margin:0 0 12px;cursor:pointer}" +
      "@media print{button{display:none}body{margin:0}h2{break-after:avoid}tr{break-inside:avoid}}</style></head><body>" +
      '<button onclick="print()">Print</button><h1>' + esc(hubData.show) + '</h1><p class="s">Door list, ' + rows.length + " entries. Printed " + new Date().toLocaleString() + ". Filled box = already checked in.</p>" +
      Object.keys(byNight).map(function (n) {
        var list = byNight[n];
        return "<h2>" + esc(n) + " (" + list.reduce(function (a, x) { return a + x.count; }, 0) + ")</h2><table><thead><tr><th></th><th>Name</th><th>Type</th><th>Phone</th></tr></thead><tbody>" +
          list.map(function (x) {
            return '<tr><td class="b"><span' + (x.in ? ' class="on"' : "") + "></span></td><td><b>" + esc(x.stage || x.name) + "</b>" + (x.stage && x.name && x.stage !== x.name ? "<small>" + esc(x.name) + "</small>" : "") +
              "</td><td>" + esc(x.label) + (x.count > 1 ? " ×" + x.count : "") + '</td><td class="t">' + esc(phoneFmt(x.phone)) + "</td></tr>";
          }).join("") + "</tbody></table>";
      }).join("") + "</body></html>";
    var w = window.open("", "_blank");
    if (!w) { window.alert("Allow pop-ups for this site to open the door list."); return; }
    w.document.open(); w.document.write(html); w.document.close();
  }
  document.addEventListener("click", function (e) {
    var j = e.target.closest && e.target.closest("[data-jump]"); if (!j) return;
    var el = $(j.getAttribute("data-jump")); if (!el) return;
    e.preventDefault();
    var y = el.getBoundingClientRect().top + window.pageYOffset - 60;
    window.scrollTo({ top: y, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  });
  function artistForm() {
    return '<details class="gadd"' + (aOpen ? " open" : "") + '><summary class="mbtn">Add an artist</summary><form id="aform" class="cform" novalidate>' +
      '<p class="mnow">Their artist pass is emailed right away, with their own guest spots and sell link. Adding them here doesn\'t put them on the public lineup.</p>' +
      '<label for="aname">Artist name</label><input id="aname" autocomplete="off" maxlength="80" placeholder="How it shows on the lineup">' +
      '<label for="afull">Their full name</label><input id="afull" autocomplete="off" maxlength="80" placeholder="First and last">' +
      '<label for="aphone">Phone</label><input id="aphone" type="tel" inputmode="tel" autocomplete="off" maxlength="20" placeholder="(309) 555-0123">' +
      '<label for="aemail">Email</label><input id="aemail" type="email" inputmode="email" autocomplete="off" maxlength="254" placeholder="Where their pass goes">' +
      '<label for="aspots">Guest spots</label><input id="aspots" type="number" inputmode="numeric" min="0" max="10" value="2">' +
      '<details class="aduo"><summary>Duo or group? Add the second person</summary>' +
      '<p class="mnow">They get their own pass and link to the same artist page: one profile, one guest list (the spots above are shared), one set of tracks.</p>' +
      '<label for="a2full">Their full name</label><input id="a2full" autocomplete="off" maxlength="80" placeholder="First and last">' +
      '<label for="a2phone">Phone</label><input id="a2phone" type="tel" inputmode="tel" autocomplete="off" maxlength="20" placeholder="(309) 555-0123">' +
      '<label for="a2email">Email</label><input id="a2email" type="email" inputmode="email" autocomplete="off" maxlength="254" placeholder="Where their pass goes"></details>' +
      '<button class="mbtn" type="submit" id="ago">Add and send pass</button><p class="msg" id="amsg" role="status"></p></form></details>';
  }
  var aOpen = false;
  function artistFn(a, body) {
    body.a = a; body.e = hub;
    return fetch((C.supabaseUrl || "") + "/functions/v1/artist", { method: "POST", headers: { "Content-Type": "application/json", "x-admin-token": tok }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || "Something went wrong. Try again."); return j; }); });
  }
  document.addEventListener("submit", function (e) {
    if (e.target.id !== "aform") return;
    e.preventDefault();
    var name = $("aname").value.trim(), full = $("afull").value.trim(), phone = $("aphone").value.trim(), email = $("aemail").value.trim(), spots = $("aspots").value;
    var m = $("amsg");
    if (!name) { m.textContent = "Add the artist name, how it shows on the lineup."; return; }
    if (full.split(/\s+/).length < 2) { m.textContent = "Enter their full name (first and last)."; return; }
    if (phone.replace(/\D/g, "").length < 10) { m.textContent = "Enter a phone number we can reach them at."; return; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) { m.textContent = "Enter the email their pass should go to."; return; }
    $("ago").disabled = true; m.textContent = "Adding...";
    var f2 = $("a2full").value.trim(), p2 = $("a2phone").value.trim(), e2 = $("a2email").value.trim(), member = null;
    if (f2 || p2 || e2) {
      if (f2.split(/\s+/).length < 2) { m.textContent = "Second person: enter their full name (first and last)."; return; }
      if (p2.replace(/\D/g, "").length < 10) { m.textContent = "Second person: enter a phone number."; return; }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(e2)) { m.textContent = "Second person: enter the email their pass should go to."; return; }
      member = { full_name: f2, phone: p2, email: e2 };
    }
    artistFn("crew_create", { name: name, full_name: full, phone: phone, email: email, spots: spots, member: member }).then(function (j) {
      aOpen = true;
      return api("?a=crew&e=" + encodeURIComponent(hub)).then(function (r) { hubData = r; drawHub();
        $("amsg").textContent = name + " is on the show." + (j.pass_sent ? " Their pass is on its way to " + email + "." : " The pass email didn't send; I can resend it.") +
          (j.member_error ? " " + j.member_error + " Add them with Add a member." : j.member_pass_sent ? " " + f2 + "'s pass is on its way to " + e2 + "." : member ? " " + f2 + "'s pass email didn't send." : ""); });
    }).catch(function (err) { m.textContent = err.message; $("ago").disabled = false; });
  });
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-off]");
    if (!b) return;
    if (!window.confirm("Take " + b.getAttribute("data-offname") + " off this show? Their artist pass and their guests' tickets will stop working.")) return;
    b.disabled = true; b.textContent = "Taking off...";
    artistFn("crew_revoke", { id: b.getAttribute("data-off") }).then(function () { return reloadHub(); })
      .catch(function (err) { b.disabled = false; b.textContent = "Take off show"; window.alert(err.message); });
  });
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-madd],[data-mrm]"); if (!t) return;
    if (t.hasAttribute("data-mrm")) {
      if (!window.confirm("Take " + t.getAttribute("data-mname") + " off this act? Their artist pass will stop working.")) return;
      t.disabled = true;
      return artistFn("crew_member_remove", { id: t.getAttribute("data-act"), member_id: t.getAttribute("data-mrm") }).then(function () { return reloadHub(); })
        .catch(function (err) { t.disabled = false; window.alert(err.message); });
    }
    var row = t.closest(".arow"), open = row.nextElementSibling && row.nextElementSibling.classList.contains("mform");
    document.querySelectorAll(".mform").forEach(function (x) { x.remove(); });
    if (open) return;
    var id = t.getAttribute("data-madd"), act = t.getAttribute("data-act-name");
    row.insertAdjacentHTML("afterend", '<form class="cform mform" data-act="' + esc(id) + '" novalidate><p class="mnow">Add someone else who performs as ' + esc(act) +
      '. They get their own pass and link to the same artist page: one profile, one shared guest list, one set of tracks.</p>' +
      '<label>Their full name<input name="full" autocomplete="off" maxlength="80" placeholder="First and last"></label>' +
      '<label>Phone<input name="phone" type="tel" inputmode="tel" autocomplete="off" maxlength="20" placeholder="(309) 555-0123"></label>' +
      '<label>Email<input name="email" type="email" inputmode="email" autocomplete="off" maxlength="254" placeholder="Where their pass goes"></label>' +
      '<button class="mbtn" type="submit">Add and send pass</button><p class="msg" role="status"></p></form>');
    row.nextElementSibling.querySelector("input").focus();
  });
  document.addEventListener("submit", function (e) {
    var f = e.target; if (!f.classList || !f.classList.contains("mform")) return;
    e.preventDefault();
    var full = f.full.value.trim(), phone = f.phone.value.trim(), email = f.email.value.trim(), m = f.querySelector(".msg");
    if (full.split(/\s+/).length < 2) { m.textContent = "Enter their full name (first and last)."; return; }
    if (phone.replace(/\D/g, "").length < 10) { m.textContent = "Enter a phone number we can reach them at."; return; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) { m.textContent = "Enter the email their pass should go to."; return; }
    f.querySelector("button").disabled = true; m.textContent = "Adding...";
    artistFn("crew_member_add", { id: f.getAttribute("data-act"), full_name: full, phone: phone, email: email }).then(function (j) {
      return reloadHub().then(function () { window.alert(full + " is on the pass." + (j.pass_sent ? " Their pass is on its way to " + email + "." : " The pass email didn't send.")); });
    }).catch(function (err) { m.textContent = err.message; f.querySelector("button").disabled = false; });
  });
  function guestForm() {
    return '<details class="gadd"' + (gOpen ? " open" : "") + '><summary class="mbtn">Add a guest</summary><form id="gform" class="cform" novalidate>' +
      '<p class="mnow">They get a free 2-day ticket by email right away. It doesn\'t use any of the ' + "150 spots." + "</p>" +
      '<label for="gname">Full name</label><input id="gname" autocomplete="off" maxlength="80" placeholder="First and last">' +
      '<label for="gphone">Phone</label><input id="gphone" type="tel" inputmode="tel" autocomplete="off" maxlength="20" placeholder="(309) 555-0123">' +
      '<label for="gemail">Email</label><input id="gemail" type="email" inputmode="email" autocomplete="off" maxlength="254" placeholder="Where their ticket goes">' +
      '<label for="glist">Whose list</label><input id="glist" maxlength="40" value="' + esc(gList || (me && me.name) || "") + '">' +
      '<button class="mbtn" type="submit" id="ggo">Add and send ticket</button><p class="msg" id="gmsg" role="status"></p></form></details>';
  }
  var gOpen = false, gList = "", DOOR = (C.supabaseUrl || "") + "/functions/v1/door";
  function door(a, body) {
    return fetch(DOOR + "?a=" + a + "&e=" + encodeURIComponent(hub), { method: "POST", headers: { "Content-Type": "application/json", "x-admin-token": tok }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || "Something went wrong. Try again."); return j; }); });
  }
  function reloadHub(msg) {
    return api("?a=crew&e=" + encodeURIComponent(hub)).then(function (r) { hubData = r; drawHub(); if (msg && $("gmsg")) $("gmsg").textContent = msg; });
  }
  document.addEventListener("submit", function (e) {
    if (e.target.id !== "gform") return;
    e.preventDefault();
    var name = $("gname").value.trim(), phone = $("gphone").value.trim(), email = $("gemail").value.trim();
    gList = $("glist").value.trim();
    if (name.split(/\s+/).length < 2) { $("gmsg").textContent = "Enter their full name (first and last)."; return; }
    if (phone.replace(/\D/g, "").length < 10) { $("gmsg").textContent = "Enter a phone number we can reach them at."; return; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) { $("gmsg").textContent = "Enter the email their ticket should go to."; return; }
    $("ggo").disabled = true; $("gmsg").textContent = "Adding...";
    door("crew_add", { name: name, phone: phone, email: email, list: gList }).then(function (j) {
      gOpen = true;
      return reloadHub(name + " is on the list." + (j.emailed ? " Their ticket is on its way to " + email + "." : " The ticket email didn't send; it's still on the door list."));
    }).catch(function (err) { $("gmsg").textContent = err.message; $("ggo").disabled = false; });
  });
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-rm]");
    if (!b) return;
    if (!window.confirm("Take " + b.getAttribute("data-rmname") + " off the guest list? Their ticket will stop working at the door.")) return;
    b.disabled = true; b.textContent = "Removing...";
    door("crew_remove", { order_id: b.getAttribute("data-rm") }).then(function () { return reloadHub(); })
      .catch(function (err) { b.disabled = false; b.textContent = "Remove"; window.alert(err.message); });
  });
  function guestList(r) {
    var art = r.artist_people || [], g = r.guests || [], b = r.buyers || [];
    var sum = function (l, k) { return l.reduce(function (a, p) { return a + p[k]; }, 0); };
    var at = sum(art, "tickets"), gt = sum(g, "tickets");
    return '<section class="hs" id="hwho"><h3>Who\'s coming</h3><p class="lede small"><b>' + at + "</b> " + (at === 1 ? "artist" : "artists") + ", <b>" + gt + "</b> " + (gt === 1 ? "guest" : "guests") + ", <b>" + sum(b, "tickets") + "</b> sold." + (function (n) { return n ? " <b>" + n + "</b> checked in." : ""; })(sum(art, "checked_in") + sum(g, "checked_in") + sum(b, "checked_in")) + "</p>" +
      '<div class="dlbtns"><button type="button" class="obtn" data-doorlist>Door list</button><button type="button" class="obtn" data-doorcsv>Download spreadsheet</button></div>' +
      (art.length + g.length + b.length > 6 ? '<input class="find" type="search" placeholder="Find someone by name, email or phone" aria-label="Find someone" data-findbox>' : "") +
      '<h4 class="gh">Artists (' + at + ")</h4>" + (art.length ? art.map(function (p) { return personRow(p, false); }).join("") : '<p class="mempty">No artist passes yet.</p>') +
      '<h4 class="gh">Guest list (' + gt + ")</h4>" + (g.length ? g.map(function (p) { return personRow(p, true); }).join("") : '<p class="mempty">Nobody on the guest list yet.</p>') +
      (r.can_add_guests ? guestForm() : "") +
      '<details class="buyers"' + (b.length && b.length <= 8 ? " open" : "") + '><summary>Ticket buyers (' + sum(b, "tickets") + ")</summary>" +
      (b.length ? b.map(function (p) { return personRow(p, false); }).join("") : '<p class="mempty">No tickets sold yet.</p>') + "</details></section>";
  }
  function drawHub() {
    var r = hubData, P = $("panes");
    document.body.classList.remove("ph");
    if (!r) { P.innerHTML = '<p class="mempty">Loading the show...</p>'; return; }
    var qr = FN + "?a=qr&e=" + encodeURIComponent(r.slug);
    var max = Math.max.apply(null, r.last7.map(function (x) { return x.tickets; }).concat([1]));
    var week = r.last7.reduce(function (a, x) { return a + x.tickets; }, 0);
    var todo = r.checks.filter(function (c) { return !c.ok; });
    var nm = r.night_meters || [];
    // One bar per night. Only sold tickets fill it; artists and guests are noted but never take a spot.
    var meter = nm.map(function (n) {
      var pct = n.cap ? Math.min(100, Math.round(100 * n.sold / n.cap)) : 0;
      var why = n.parts.length ? "Sold: " + n.parts.map(function (p) { return esc(p.name) + " (" + p.sold + ")"; }).join(", ") : "Nothing sold yet";
      return '<div class="mtr"><div class="mtop"><b>' + esc(n.label) + "</b><span>" + n.sold + (n.cap ? " of " + n.cap + " sold" : " sold") + "</span></div>" +
        '<div class="mbar"><span class="seg" style="flex:1"><i style="width:' + pct + '%"></i></span></div>' +
        '<div class="mnow">' + (n.cap ? Math.max(0, n.cap - n.sold) + " spots left. " : "") + why + ".</div></div>";
    }).join("");
    // What each ticket costs right now, from its price ladder.
    var prices = (r.now_prices || []).map(function (t) {
      return "<li><b>" + esc(t.name) + "</b><span>" + (t.sold_out ? "Sold out" : usd(t.price_cents) + (t.tier && t.tier !== t.name ? " (" + esc(t.tier) + ")" : "") + ", " + (t.tier === t.name ? t.left + " left, price follows both nights" : t.left_at_price + " left at this price")) + "</span></li>";
    }).join("");
    // Show checklist: open and near the top when something's missing, folded into one line when it's all done.
    var checkList = '<ul class="checks">' + r.checks.slice().sort(function (a, b) { return a.ok - b.ok; }).map(function (c) { return '<li class="' + (c.ok ? "ok" : "no") + '">' + esc(c.label) + "</li>"; }).join("") + "</ul>";
    var checksHtml = todo.length
      ? '<section class="hs"><h3>' + todo.length + (todo.length === 1 ? " thing to fix before the show" : " things to fix before the show") + "</h3>" + checkList + "</section>"
      : '<section class="hs"><details class="allset"><summary>Show checklist: all ' + r.checks.length + " done</summary>" + checkList + "</details></section>";
    var lede = "<b>" + r.sold + "</b> " + (r.sold === 1 ? "ticket" : "tickets") + " sold for <b>" + usd(r.money_cents) + "</b>. " +
      "<b>" + r.artist_passes + "</b> " + (r.artist_passes === 1 ? "artist" : "artists") + " and <b>" + r.guest_count + "</b> " + (r.guest_count === 1 ? "guest" : "guests") + " on top of that" + (r.checked_in ? ", <b>" + r.checked_in + "</b> checked in" : "") + ".";
    P.innerHTML = '<div class="hub" style="--m:' + esc(r.colors.main) + ';--a:' + esc(r.colors.accent) + ';--d:' + esc(r.colors.deep) + '">' +
      '<button type="button" class="hback" data-back>All shows</button>' +
      '<header class="hhero"' + (r.image ? ' style="background-image:url(\'' + esc(r.image) + '\')"' : "") + '><div class="hcap">' +
        '<span class="state' + (r.on_sale ? " live" : "") + '">' + (r.on_sale ? "On sale" : "Not on sale yet") + "</span>" +
        "<h2>" + esc(r.show) + "</h2><p>" + esc(r.nights.join(" + ")) + "<br>" + esc([r.venue, r.city].filter(Boolean).join(", ")) + (r.age ? ", " + esc(r.age) : "") + "</p></div></header>" +
      '<nav class="hnav" aria-label="Jump to">' + [["hnum", "Numbers"], ["hshare", "Share"], r.door ? ["dsec", "Door"] : null, ["hart", "Artists"], r.lineup && r.lineup.length ? ["lsec", "Lineup"] : null, ["hwho", "Who's coming"]]
        .filter(Boolean).map(function (x) { return '<a href="#' + x[0] + '" data-jump="' + x[0] + '">' + x[1] + "</a>"; }).join("") + "</nav>" +
      '<section class="hs" id="hnum"><p class="lede">' + lede + "</p>" + meter +
        (prices ? '<h3 class="sub">Prices right now</h3><ul class="prices">' + prices + "</ul>" : "") +
        ((r.artist_passes || r.guest_count) ? '<p class="mnow">Artists and guests get in free and don\'t use any of the ' + (nm[0] && nm[0].cap ? nm[0].cap : "") + " spots.</p>" : "") +
        (r.tests ? '<p class="mnow">Test tickets are left out of every number here (' + r.tests + ").</p>" : "") + "</section>" +
      (todo.length ? checksHtml : "") +
      '<section class="hs" id="hshare"><h3>Share the show</h3><div class="share"><div class="sfield"><span>' + esc(r.link.replace(/^https?:\/\//, "")) + '</span><button type="button" data-copy="' + esc(r.link) + '">Copy</button></div>' +
        '<a class="qrbox" href="' + esc(qr) + '" target="_blank" rel="noopener" title="Open the QR code to save it"><img src="' + esc(qr) + '" alt="QR code for the show link" width="76" height="76"></a></div>' +
        '<a class="tlink" href="' + esc(r.link) + '" target="_blank" rel="noopener">Open the show page</a></section>' +
      (r.door ? doorHtml(r) : "") +
      (todo.length ? "" : checksHtml) +
      '<section class="hs" id="hart"><h3>Artists</h3>' + (r.artists.length ? r.artists.map(function (a) {
          return '<div class="arow">' + (a.photo ? '<img class="av" src="' + esc(a.photo) + '" alt="" loading="lazy">' : '<span class="av">' + esc(initials(a.name)) + "</span>") + '<span class="ainfo"><b>' + esc(a.name) + "</b><span>" + (a.claimed ? "Has their pass" : "Hasn't claimed their pass") + (a.taps ? ", " + a.taps + " link taps" : "") + "</span>" +
            ((a.members || []).length ? '<span class="amem">Also on this pass: ' + a.members.map(function (m) {
              return esc(m.name) + (a.id ? ' <button type="button" class="amx" data-mrm="' + esc(m.id) + '" data-act="' + esc(a.id) + '" data-mname="' + esc(m.name) + '" aria-label="Remove ' + esc(m.name) + '">Remove</button>' : "");
            }).join(", ") + "</span>" : "") +
            (a.id ? '<span class="alinks"><button type="button" class="aoff" data-madd="' + esc(a.id) + '" data-act-name="' + esc(a.name) + '">Add a member</button>' +
              '<button type="button" class="aoff" data-off="' + esc(a.id) + '" data-offname="' + esc(a.name) + '">Take off show</button></span>' : "") + "</span>" +
            '<span class="asold"><b>' + a.tickets + "</b>sold</span>" + (a.link ? '<button type="button" class="acopy" data-copy="' + esc(a.link) + '" aria-label="Copy ' + esc(a.name) + '\'s sell link">Copy link</button>' : "") + "</div>";
        }).join("") : '<p class="mempty">No artists yet.</p>') +
        (r.can_add_guests ? artistForm() : "") + "</section>" +
      (r.lineup && r.lineup.length ? '<section class="hs" id="lsec">' + lineupHtml() + "</section>" : "") +
      guestList(r) +
      '<section class="hs two"><div><h3>This week</h3><p class="lede small"><b>' + week + "</b> " + (week === 1 ? "ticket" : "tickets") + " in the last 7 days</p>" +
        '<div class="bars">' + r.last7.map(function (x) { return '<i style="height:' + Math.max(4, Math.round(100 * x.tickets / max)) + '%" title="' + x.tickets + '"></i>'; }).join("") + "</div>" +
        '<div class="barl">' + r.last7.map(function (x) { return "<span>" + new Date(x.day + "T12:00:00").toLocaleDateString("en-US", { weekday: "narrow" }) + "</span>"; }).join("") + "</div></div>" +
        '<div><h3>Playlist</h3><p class="lede small">' + (r.playlist.artist_tracks + r.playlist.tracks
          ? "<b>" + (r.playlist.artist_tracks + r.playlist.tracks) + "</b> " + (r.playlist.artist_tracks + r.playlist.tracks === 1 ? "track" : "tracks") + " playing on the show page" + (r.playlist.mode === "subduction" ? ", plus Subduction picks" : "")
          : "Subduction picks are playing on the show page. Artists can add their own tracks from their pass.") + "</p></div></section>" +
      "</div>";
  }
  document.addEventListener("click", function (e) {
    if (!e.target.closest) return;
    var b = e.target.closest("[data-hub]");
    if (b) {
      hub = b.getAttribute("data-hub"); hubData = null; lu = null; luDirty = false; drawHub(); window.scrollTo(0, 0);
      api("?a=crew&e=" + encodeURIComponent(hub)).then(function (r) { hubData = r; if (hub && tab === "crew") drawHub(); })
        .catch(function (err) { $("panes").innerHTML = '<p class="mempty">' + esc(err.message) + "</p>"; });
      return;
    }
    if (e.target.closest("[data-back]")) { hub = ""; hubData = null; draw(); }
  });

  // ---- arriving from the email button ----
  var invite = (location.hash.match(/^#invite=([0-9a-f-]+\.[0-9a-f]+)$/) || [])[1];
  if (invite) {
    history.replaceState(null, "", location.pathname);
    $("msg").textContent = "Signing you in...";
    api("", { a: "redeem", invite: invite }).then(function (r) { tok = r.token; try { localStorage.setItem(KEY, tok); } catch (e) {} saveMember(r); load(); })
      .catch(function (err) { show("signin"); $("smsg").textContent = err.message; });
  } else if (tok) load();
  else {
    var mk = ""; try { mk = localStorage.getItem("stack_member") || ""; } catch (e) {}
    if (/^[0-9a-f-]{36}$/i.test(mk) && !FRESH) {
      $("msg").textContent = "Signing you in...";
      api("", { a: "member", key: mk }).then(function (r) { tok = r.token; try { localStorage.setItem(KEY, tok); } catch (e) {} load(); })
        .catch(function () { $("msg").textContent = ""; show("signin"); });
    } else show("signin");
  }
})();
