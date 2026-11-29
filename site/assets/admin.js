/* Staff page. Sign in with an emailed code; the session token lives on this device for 30 days.
   Shows: lineup, sales, guest list, codes, images, details. Ticket actions reuse the door
   function (it accepts the same staff token); everything else goes to the admin function. */
(function () {
  var S = window.Stack, Staff = window.Staff, C = S.C, $ = function (id) { return document.getElementById(id); }, esc = S.esc;
  var BASE = (C.supabaseUrl || "") + "/functions/v1/";
  var FN = BASE + "admin", DOOR = BASE + "door";
  var AKEY = "stack_admin", tok = null;
  try { tok = localStorage.getItem(AKEY); } catch (e) {}
  var TABS = ["shows", "requests", "more", "email", "activity", "tracks", "numbers", "staff"], data = null, cur = null, curTab = "lineup", members = [];
  var usd = function (c) { c = c || 0; return "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 }); };
  var num = function (n) { return (n || 0).toLocaleString(); };

  function req(url, body, raw) {
    var o = { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json" } };
    if (tok) o.headers["x-admin-token"] = tok;
    if (body) o.body = JSON.stringify(body);
    return fetch(url, o).then(function (r) {
      if (raw) return r;
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401) signedOut();
        if (!r.ok) throw Object.assign(new Error(j.error || "Something went wrong. Try again."), { status: r.status });
        return j;
      });
    });
  }
  function call(a, body, raw) { return req(FN + "?a=" + a, body, raw); }
  // Show data is fetched once and reused for 30 seconds, so switching tabs is instant.
  // Any change (a POST) clears it, so the next tab shows fresh numbers.
  var pre = {};
  function cached(key, fn) {
    var hit = pre[key];
    if (hit && Date.now() - hit.t < 30000) return hit.p;
    var p = fn(); pre[key] = { t: Date.now(), p: p };
    p.catch(function () { delete pre[key]; });
    return p;
  }
  function door(a, body, params) {
    var qs = "?e=" + encodeURIComponent(cur.event.slug) + "&a=" + a + Object.keys(params || {}).map(function (k) { return "&" + k + "=" + encodeURIComponent(params[k]); }).join("");
    if (body) { pre = {}; return req(DOOR + qs, body); }
    return cached(qs, function () { return req(DOOR + qs); });
  }
  function say(id, t) { $(id).textContent = t || ""; }
  function signedOut() { tok = null; try { localStorage.removeItem(AKEY); } catch (e) {} $("app").hidden = true; $("login").hidden = false; say("lmsg", "Signed out. Sign in again."); }
  // Every screen has its own address (#shows, #show/slug/tab, #requests, #more, #email ...), so the phone's back
  // button, refresh and bookmarks all land where you were. nav() changes the address, route() draws it.
  function show(name) {
    TABS.forEach(function (n) { $("p-" + n).hidden = n !== name; });
    if (name === "requests") { fitName("rqTitle"); window.StaffShows.list($("rqList")).then(loadNeeds); }
    if (name === "email") window.StaffMore.email($("emailBox"));
    if (name === "activity") window.StaffMore.activity();
    if (name === "staff") loadStaff();
    scrollTo(0, 0);
  }
  var routing = false;
  function nav(hash) {
    var target = location.pathname + (hash || "");
    if (location.pathname + location.hash !== target) { try { history.pushState(null, "", target); } catch (e) { location.hash = hash || ""; return; } }
    route();
  }
  function route() {
    if (!data) return;
    var h = (location.hash || "").slice(1), m = /^show\/([a-z0-9-]+)(?:\/([a-z]+))?$/.exec(h);
    routing = true;
    try {
      if (m) {
        show("shows");
        if (cur && cur.event.slug === m[1] && !$("showView").hidden) { if (m[2] && m[2] !== curTab) seg(m[2]); }
        else openShow(m[1], false, m[2] || null);
      } else if (h === "shows") { show("shows"); from = "list"; cur = null; $("showView").hidden = true; $("tonight").hidden = true; $("showList").hidden = false; }
      else if (h !== "shows" && TABS.indexOf(h) >= 0) show(h);
      else { show("shows"); from = "tonight"; cur = null; $("showView").hidden = true; $("showList").hidden = true; $("tonight").hidden = false; tonight(tn); }
    } finally { routing = false; }
    if (window.Staff) window.Staff.mark();
  }
  // A link to #more fires both popstate and hashchange. Draw once.
  var lastRoute = { h: null, t: 0 };
  function onNav() { if (lastRoute.h === location.hash && Date.now() - lastRoute.t < 400) return; lastRoute = { h: location.hash, t: Date.now() }; route(); }
  addEventListener("popstate", onNav);
  addEventListener("hashchange", onNav);
  function goHome() { nav(""); }
  // "Give them a pass" from the waitlist: open that show's Artists tab with the name filled in.
  window.StaffMore.onPass(function (slug, name) {
    from = "tonight";
    openShow(slug, false, "artists").then(function () { if (!cur) return; openArtistForm(); $("aname").value = name; });
  });
  $("signout").addEventListener("click", function () { try { localStorage.removeItem(AKEY); } catch (e) {} location.reload(); });

  // ---------- sign in ----------
  var email = "";
  $("lf").addEventListener("submit", function (e) {
    e.preventDefault(); email = $("aemail").value.trim(); say("lmsg", "Sending...");
    call("login", { email: email }).then(function (r) { $("cf").hidden = false; say("lmsg", r.note || "Code sent. Check your email (and spam)."); $("acode").focus(); })
      .catch(function (err) { say("lmsg", err.message); });
  });
  $("cf").addEventListener("submit", function (e) {
    e.preventDefault(); say("lmsg", "Checking...");
    call("verify", { email: email, code: $("acode").value }).then(function (r) { tok = r.token; try { localStorage.setItem(AKEY, tok); localStorage.setItem("stack_admin_email", r.email || email); } catch (x) {} boot(); })
      .catch(function (err) { say("lmsg", err.message); });
  });

  // ================= SHOWS: the list =================
  function fmt(s) { return s ? S.fmtDate(s, true) : ""; }
  function paintShows(d) {
    var evs = d.events.slice().sort(function (a, b) { return new Date(b.starts_at || 0) - new Date(a.starts_at || 0); });
    var now = new Date(), up = [], past = [];
    evs.forEach(function (e) { (e.starts_at && new Date(e.ends_at || e.starts_at) > now ? up : past).push(e); });
    up.reverse();
    function r(e) {
      var line = [e.starts_at ? fmt(e.starts_at) : "", e.city, e.is_active || past.indexOf(e) >= 0 ? "" : "Not on member page"].filter(Boolean).join(" · ");
      return '<button type="button" data-open="' + esc(e.slug) + '"><span><b>' + esc(e.name) + "</b><small>" + esc(line) + "</small></span><i>→</i></button>";
    }
    $("shows").innerHTML = (up.length ? '<p class="ui-lab">Coming up</p><div class="ui-glass">' + up.map(r).join("") + "</div>" : '<p class="ui-note">Nothing coming up. Add one below.</p>') +
      (past.length ? '<p class="ui-lab">Past</p><div class="ui-glass">' + past.map(r).join("") + "</div>" : "");
  }
  $("shows").addEventListener("click", function (e) { var b = e.target.closest("[data-open]"); if (b) { from = "list"; nav("#show/" + b.getAttribute("data-open")); } });

  // ================= HOME: the staff front page =================
  // The next show that sells tickets (its flyer behind the name), the numbers, one big Add a guest button,
  // what just sold, what needs you, and the five sections. Same show, sales and door-list data as the show tabs;
  // the Needs you counts come from the owner function.
  var tn = null, needs = null, promoWaiting = 0;
  function soon() {
    var now = new Date();
    return (data.events || []).filter(function (e) { return e.starts_at && new Date(e.ends_at || e.starts_at) > now; })
      .sort(function (a, b) { return new Date(a.starts_at) - new Date(b.starts_at); });
  }
  function doorGet(slug, a) { var qs = "?e=" + encodeURIComponent(slug) + "&a=" + a; return cached(qs, function () { return req(DOOR + qs); }); }
  function ago(t) {
    var m = Math.max(0, Math.round((Date.now() - new Date(t)) / 60000));
    return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " hr ago" : new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }
  function inDays(t) { var d = Math.ceil((new Date(t) - Date.now()) / 864e5); return d <= 0 ? "tonight" : d === 1 ? "tomorrow" : "in " + d + " days"; }
  function row(go, title, line, arrow) {
    var tag = /^(https?:|\/|[a-z-]+\.html)/.test(go) ? 'a href="' + esc(go) + '"' : 'button type="button" data-go="' + esc(go) + '"';
    return "<" + tag + "><span><b>" + esc(title) + "</b>" + (line ? "<small>" + esc(line) + "</small>" : "") + '</span><i aria-hidden="true">' + (arrow || "→") + "</i></" + tag.split(" ")[0] + ">";
  }
  // Needs you: each count opens right here with the people behind it and what to do (email, call, pass, mark).
  function needRow(kind, title, sub) {
    return '<button type="button" data-need="' + kind + '"><span><b>' + esc(title) + "</b>" + (sub ? "<small>" + esc(sub) + "</small>" : "") + '</span><i aria-hidden="true">▾</i></button><div class="nd-box" data-for="' + kind + '" hidden></div>';
  }
  function needsBox() {
    var c = needs; if (!c) return "";
    var out = [];
    if (promoWaiting) out.push(row("requests", promoWaiting + (promoWaiting === 1 ? " promoter show waits" : " promoter shows wait") + " for a yes", "Approve or send back"));
    if (c.listings_waiting) out.push(row("shows-review.html", c.listings_waiting + (c.listings_waiting === 1 ? " listing waits" : " listings wait") + " for a yes", "Approve or turn down"));
    if (c.leads_new) out.push(needRow("leads", c.leads_new + (c.leads_new === 1 ? " new promoter lead" : " new promoter leads"), "Took the demo this week. Pitch them here."));
    if (c.promoters_no_stripe) out.push(needRow("no_stripe", c.promoters_no_stripe + (c.promoters_no_stripe === 1 ? " promoter without Stripe" : " promoters without Stripe"), "They can't get paid yet. Send a reminder."));
    if (c.waitlist_new) out.push(needRow("waitlist", c.waitlist_new + " new on the artist waitlist", "Joined this week. Email them or give them a pass."));
    var em = (c.emails_failed || 0) + (c.emails_stuck || 0);
    if (em) out.push(needRow("emails", em + (em === 1 ? " email didn't send" : " emails didn't send"), "Who it was for and why"));
    if (c.referrals_owed) out.push(needRow("referrals", c.referrals_owed + " referral rewards owed", "Who earned them"));
    return out.length ? '<p class="ui-lab">Needs you</p><div class="ui-glass nd">' + out.join("") + "</div>" : "";
  }
  function loadNeeds() {
    var paint = function () { var b = $("tnNeeds"); if (b) b.innerHTML = needsBox(); };
    req(BASE + "owner").then(function (d) { needs = (d.today && d.today.counts) || null; window.StaffMore.setOwner(d); paint(); }).catch(function () {});
    window.StaffShows.count().then(function (n) { promoWaiting = n; if (!needs) needs = {}; paint(); }).catch(function () {});
  }
  function tonight(slug, skip) {
    var el = $("tonight"), up = soon();
    if (!up.length) {
      tn = null;
      el.innerHTML = '<div id="tnNeeds">' + needsBox() + '</div><p class="ui-k">No shows coming up</p><h1 class="ui-title">Staff</h1>' +
        '<button type="button" class="ui-go" data-go="add">Add a show</button>';
      return;
    }
    var e = up.filter(function (x) { return x.slug === slug; })[0] || up[0]; tn = e.slug;
    var opts = up.map(function (x) {
      return '<option value="' + esc(x.slug) + '"' + (x.slug === tn ? " selected" : "") + ">" + esc(x.name) + " · " + esc(S.fmtDate(x.starts_at)) + "</option>";
    }).join("") + '<option value="__all">All shows</option><option value="__add">Add a show</option>';
    var meta = [S.fmtDate(e.starts_at), e.venue, e.city].filter(Boolean).join(" · ");
    el.innerHTML = '<div id="tnNeeds">' + needsBox() + '</div><div style="position:relative;padding-top:18px"><p class="ui-k" id="tnKick">' + esc(inDays(e.starts_at)) + "</p>" +
      '<h1 class="ui-title" id="tnName" style="overflow-wrap:normal;word-break:normal;hyphens:none;margin-top:6px">' + esc(e.name) + "</h1>" +
      '<p class="ui-meta">' + esc(meta) + "</p>" +
      '<p class="ui-k" style="color:var(--hot);margin-top:8px">' + (up.length > 1 ? "Switch show (" + up.length + " coming up) ▾" : "Shows ▾") + "</p>" +
      '<select id="tnSel" aria-label="Pick a show" style="position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;font-size:16px">' + opts + "</select></div>" +
      '<div class="tn-body"><p class="ui-note">Loading...</p></div>';
    fitName();
    call("show&e=" + encodeURIComponent(tn)).then(function (d) {
      if (tn !== e.slug) return;
      if (!d.ticketed && (!slug || skip) && (skip || 0) < 3 && up.indexOf(e) < up.length - 1) { tonight(up[up.indexOf(e) + 1].slug, (skip || 0) + 1); return; }
      if (!d.ticketed) {
        el.querySelector(".tn-body").innerHTML = '<p class="ui-note">No tickets on this one. It shows on the members page.</p><p class="ui-lab">This show</p>' +
          '<div class="ui-glass">' + row("page", "The Page", "Details, address and page music") + "</div>";
        return;
      }
      return Promise.all([doorGet(tn, "sales"), doorGet(tn, "guests").catch(function () { return { guests: [] }; })]).then(function (r) {
        if (tn !== e.slug) return;
        var s = r[0], g = r[1].guests || [];
        var sold = s.by_type.reduce(function (a, t) { return a + t.sold; }, 0), comps = s.by_type.reduce(function (a, t) { return a + t.comps; }, 0);
        var mid = new Date(); mid.setHours(0, 0, 0, 0);
        var todayRows = s.recent.filter(function (o) { return new Date(o.paid_at) >= mid; });
        var today = todayRows.reduce(function (a, o) { return a + (o.qty || 1); }, 0) + (todayRows.length === s.recent.length && s.recent.length >= 50 ? "+" : "");
        var nights = (d.nights || []).map(function (n) {
          var have = g.filter(function (x) { return x.nights.some(function (y) { return y.label === n.label; }); });
          var inn = have.filter(function (x) { return x.nights.some(function (y) { return y.label === n.label && y.in; }); }).length;
          return '<div class="ui-meter"><b>' + esc(String(n.label).split(" ")[0].slice(0, 3)) + '</b><span><i style="width:' + (have.length ? Math.round(100 * inn / have.length) : 0) + '%"></i></span><em>' + inn + " of " + have.length + " in</em></div>";
        }).join("");
        var feed = s.recent.slice(0, 3).map(function (o) {
          return '<div class="ui-row"><span><b>' + esc(o.name || "Someone") + "</b><small>" + o.qty + (o.qty === 1 ? " ticket" : " tickets") + (o.promo ? " · code " + esc(o.promo) : "") + "</small></span><span><b>" + usd(o.total_cents) + "</b><small>" + esc(ago(o.paid_at)) + "</small></span></div>";
        }).join("");
        $("tnKick").innerHTML = '<span class="ui-live' + (s.sales_open ? "" : " off") + '">' + (s.sales_open ? "On sale" : "Sales off") + "</span> · " + esc(inDays(e.starts_at));
        el.querySelector(".tn-body").innerHTML =
          '<div class="ui-nums" style="gap:0;justify-content:space-between;margin-top:18px">' +
          [[num(sold), "Sold"], [usd(s.gross_cents), "Gross"], [num(comps), "Guest list"], [today, "Today"]].map(function (x) {
            return '<div style="flex:1;min-width:0"><b style="font-size:clamp(22px,6.4vw,34px)">' + x[0] + "</b><span>" + x[1] + "</span></div>";
          }).join("") + "</div>" +
          nights +
          '<div class="pair"><button type="button" class="ui-go" data-go="guest">Add a guest</button><button type="button" class="ui-go alt" data-go="artist-add">Add an artist</button></div>' +
          '<nav class="ui-alt"><button type="button" data-go="find">Find someone</button>' +
          '<button type="button" data-go="sales-toggle" data-open="' + (s.sales_open ? "1" : "0") + '">' + (s.sales_open ? "Turn sales off" : "Turn sales on") + "</button>" +
          (d.event.page_url ? '<a href="' + esc(d.event.page_url) + '" target="_blank" rel="noopener">Ticket page ↗</a>' : "") + "</nav>" +
          '<p class="ui-lab">Just sold</p><div class="ui-glass">' + (feed || '<div class="ui-row"><span><small>No orders yet.</small></span></div>') +
          row("sales", "All sales", "Ticket types, tiers, every order") + "</div>" +
          '<p class="ui-lab">This show</p><div class="ui-glass">' + row("guests", "Door List", num(g.length) + " names. Search, resend, remove.") +
          row("artists", "Artists", "Passes, their guests and who's selling") + row("page", "The Page", "Lineup, flyers, music, details") + "</div>";
      });
    }).catch(function (err) { if (tn === e.slug) el.querySelector(".tn-body").innerHTML = '<p class="ui-note">' + esc(err.message) + "</p>"; });
  }
  function fitName(id) {
    var h = $(id || "tnName"); if (!h || !h.offsetParent) return;
    var w = h.parentNode.clientWidth || 340, words = h.textContent.split(/\s+/), size = 72;
    var probe = document.createElement("span"); probe.style.cssText = "position:absolute;visibility:hidden;white-space:nowrap;font:inherit;text-transform:uppercase";
    h.appendChild(probe);
    for (; size > 26; size -= 2) {
      h.style.fontSize = size + "px";
      var widest = 0; words.forEach(function (x) { probe.textContent = x; widest = Math.max(widest, probe.offsetWidth); });
      if (widest <= w && h.offsetHeight <= size * 0.9 * 2 + 6) break;
    }
    probe.remove();
  }
  addEventListener("resize", function () { fitName(); fitName("rqTitle"); });
  $("tonight").addEventListener("change", function (ev) {
    if (ev.target.id !== "tnSel") return;
    var v = ev.target.value;
    if (v === "__all" || v === "__add") { ev.target.value = tn; var b = document.createElement("button"); b.setAttribute("data-go", v === "__add" ? "add" : "all"); $("tonight").appendChild(b); b.click(); b.remove(); return; }
    tonight(v);
  });
  $("tonight").addEventListener("click", function (ev) {
    var t = ev.target.closest("[data-tn]"); if (t) { tonight(t.getAttribute("data-tn")); return; }
    var nd = ev.target.closest("[data-need]");
    if (nd) {
      var box = nd.nextElementSibling; box.hidden = !box.hidden; nd.querySelector("i").textContent = box.hidden ? "▾" : "▴";
      if (!box.hidden) window.StaffMore.need(nd.getAttribute("data-need"), null, box);
      return;
    }
    if (ev.target.closest(".nd-box")) return;
    var b = ev.target.closest("[data-go]"); if (!b) return;
    var go = b.getAttribute("data-go");
    if (go === "all" || go === "add") { nav("#shows"); if (go === "add") { $("addShow").open = true; $("addShow").scrollIntoView(); } return; }
    if (TABS.indexOf(go) >= 0) { nav("#" + go); return; }
    if (go === "sales-toggle") {
      var open = b.getAttribute("data-open") !== "1";
      if (!Staff.sure(b, open ? "Sales turn on now. The page starts selling right away." : "Sales turn off now. Nobody can buy until you turn them back on.")) return;
      b.disabled = true; pre = {};
      req(DOOR + "?e=" + encodeURIComponent(tn) + "&a=settings", { sales_open: open }).then(function () { pre = {}; tonight(tn); }).catch(function (err) { b.disabled = false; Staff.toast(err.message); });
      return;
    }
    from = "tonight";
    var want = go === "guest" || go === "find" ? "guests" : go === "artist-add" ? "artists" : go;
    openShow(tn, false, want).then(function () {
      if (!cur) return;
      if (go === "guest") { $("gf").hidden = false; $("gadd").textContent = "Close"; $("gname").focus(); }
      if (go === "artist-add") openArtistForm();
      if (go === "find") $("gsearch").focus();
    });
  });

  // ================= SHOWS: one show =================
  var SEGS = [["sales", "Sales"], ["guests", "Door List"], ["artists", "Artists"], ["lineup", "Lineup"], ["codes", "Codes"], ["images", "Images"], ["playlist", "Playlist"], ["details", "Details"]];
  // Four tabs on top. "The page" opens a short list of everything that shapes the public page.
  var PAGE = { lineup: ["Lineup and set times", "Who plays, in what order, secret acts"], images: ["Flyers and link preview", "What people see on the page and in texts"],
    codes: ["Promo codes", "A code per promoter or post, to see who sells"], details: ["Show details", "Name, venue, address, times, members page"], playlist: ["Page music", "What the music bar plays"] };
  var from = "list";
  function openShow(slug, keepTab, want) {
    if (!routing) { try { history.pushState(null, "", location.pathname + "#show/" + slug + (want ? "/" + want : "")); } catch (e) {} if (window.Staff) window.Staff.mark("shows"); }
    $("tonight").hidden = true; $("showList").hidden = true; $("showView").hidden = false; scrollTo(0, 0);
    $("svName").textContent = "Loading..."; $("svWhen").textContent = ""; $("svLinks").innerHTML = ""; $("seg").innerHTML = "";
    SEGS.forEach(function (s) { $("sv-" + s[0]).hidden = true; }); $("sv-page").hidden = true; $("back").textContent = "Back";
    return call("show&e=" + encodeURIComponent(slug)).then(function (d) {
      cur = d; cur.base = (data.events || []).filter(function (x) { return x.slug === slug; })[0] || {};
      $("svName").textContent = d.event.name;
      $("svWhen").innerHTML = esc([fmt(d.event.starts_at), d.event.city].filter(Boolean).join(" · ")) + (d.ticketed ? '<br><span class="ui-live' + (d.event.sales_open ? "" : " off") + '">' + (d.event.sales_open ? "On sale" : "Sales off") + "</span> · Lineup " + (d.lineup_public ? "public" : "hidden") : "");
      $("svActs").hidden = !d.ticketed;
      $("svLinks").innerHTML = d.ticketed ? '<a href="' + esc(d.event.page_url) + '" target="_blank" rel="noopener">Ticket page ↗</a><a href="door.html?e=' + esc(slug) + '" target="_blank" rel="noopener">Door app ↗</a>' : "";
      var top = d.ticketed ? [["sales", "Sales"], ["guests", "Door List"], ["artists", "Artists"], ["page", "The Page"]] : [["page", "The Page"]];
      $("seg").innerHTML = top.length > 1 ? top.map(function (s) { return '<button type="button" role="tab" data-seg="' + s[0] + '">' + s[1] + "</button>"; }).join("") : "";
      var pick = want || (keepTab && curTab);
      var ok = pick && (top.some(function (s) { return s[0] === pick; }) || (PAGE[pick] && (d.ticketed || pick === "details" || pick === "playlist")));
      seg(ok ? pick : top[0][0]);
      // Load the other tabs in the background so they open instantly.
      if (d.ticketed) { door("sales").catch(function () {}); door("guests").catch(function () {}); artGet().catch(function () {}); }
    }).catch(function (err) { $("svName").textContent = err.message; });
  }
  // One back button: inside a page section it goes up to The Page (or Sales for codes), otherwise back to the list.
  $("back").addEventListener("click", function () { if (PAGE[curTab]) { seg(curTab === "codes" ? "sales" : "page"); scrollTo(0, 0); return; } nav(from === "list" ? "#shows" : ""); });
  $("seg").addEventListener("click", function (e) { var b = e.target.closest("[data-seg]"); if (b) seg(b.getAttribute("data-seg")); });
  $("pageRows").addEventListener("click", function (e) { var b = e.target.closest("[data-go]"); if (b) seg(b.getAttribute("data-go")); });
  $("toCodes").addEventListener("click", function () { seg("codes"); scrollTo(0, 0); });
  function seg(name) {
    curTab = name;
    if (cur) { try { history.replaceState(null, "", location.pathname + "#show/" + cur.event.slug + "/" + name); } catch (e) {} }
    var inPage = name === "page" || !!PAGE[name];
    SEGS.forEach(function (s) { $("sv-" + s[0]).hidden = s[0] !== name; });
    if (name === "codes") inPage = false;
    $("sv-page").hidden = name !== "page"; $("back").textContent = PAGE[name] ? (name === "codes" ? "Sales" : "The Page") : "Back";
    [].forEach.call($("seg").children, function (b) { var k = b.getAttribute("data-seg"); b.setAttribute("aria-selected", k === name || (k === "page" && inPage) || (k === "sales" && name === "codes") ? "true" : "false"); });
    if (name === "page") {
      var keys = cur.ticketed ? ["lineup", "images", "playlist", "details"] : ["details", "playlist"];
      $("pageRows").innerHTML = keys.map(function (k) { return row(k, PAGE[k][0], PAGE[k][1]); }).join("") +
        (cur.ticketed ? row("studio.html?e=" + encodeURIComponent(cur.event.slug), "Page studio", "Design the whole ticket page and publish it") : "");
      return;
    }
    ({ lineup: drawLineup, sales: sales, guests: guests, artists: artists, playlist: playlist, codes: codes, images: drawImages, details: drawDetails })[name]();
  }
  // Add an artist from anywhere on a show: jump to Artists with the pass form open and the cursor in the name.
  // The lineup box on Add an artist: ticked when the lineup is still hidden, so a surprise headliner never goes public by accident.
  function artLineupBox() {
    var ns = cur.nights || [], pub = !!cur.lineup_public;
    if ($("alu").getAttribute("data-show") !== cur.event.slug) {
      $("alu").checked = !pub; $("alu").setAttribute("data-show", cur.event.slug);
      $("aluSel").innerHTML = ns.map(function (n) { return '<option value="' + esc(n.id) + '">' + esc(n.label) + "</option>"; }).join("") + (ns.length > 1 ? '<option value="all">Every night</option>' : "");
    }
    $("aluNight").hidden = !$("alu").checked || ns.length < 2;
    $("aluNote").textContent = !ns.length ? "This show has no nights set up, so the lineup can't take them yet." : pub ? "The lineup is public, so ticking this shows them on the page right away." : "The lineup is hidden, so they stay off the page until you reveal it.";
    $("alu").disabled = !ns.length;
  }
  $("alu").addEventListener("change", artLineupBox);
  $("addArtist").addEventListener("toggle", function () { if ($("addArtist").open && cur) artLineupBox(); });
  function addToLineup(name) {
    if (!$("alu").checked || !(cur.nights || []).length) return Promise.resolve(null);
    var want = (cur.nights.length < 2) ? cur.nights[0].id : $("aluSel").value, low = name.toLowerCase();
    var nights = cur.nights.map(function (n) {
      var acts = n.acts.slice();
      if ((want === "all" || want === n.id) && !acts.some(function (a) { return (a.name || "").toLowerCase() === low; })) acts.push({ name: name, note: "", secret: false });
      return { id: n.id, acts: acts };
    });
    return call("lineup-save", { e: cur.event.slug, nights: nights, hide_set_times: !!cur.hide_set_times }).then(function () {
      nights.forEach(function (x) { var n = cur.nights.filter(function (y) { return y.id === x.id; })[0]; if (n) n.acts = x.acts; });
      return cur.lineup_public ? " On the lineup now, and the page shows it." : " On the lineup, still hidden from the public.";
    }).catch(function (err) { return " Not added to the lineup: " + err.message; });
  }
  function openArtistForm() {
    if (curTab !== "artists") seg("artists");
    artLineupBox();
    $("addArtist").open = true; $("aname").focus(); $("addArtist").scrollIntoView({ block: "start", behavior: "smooth" });
  }
  $("svActs").addEventListener("click", function (e) {
    var b = e.target.closest("[data-act]"); if (!b) return;
    if (b.getAttribute("data-act") === "artist") return openArtistForm();
    seg("guests"); $("gf").hidden = false; $("gadd").textContent = "Close"; $("gname").focus(); $("gf").scrollIntoView({ block: "start", behavior: "smooth" });
  });
  function refreshShow() { return openShow(cur.event.slug, true); }

  // ---------- lineup + set times ----------
  var NIGHTC = ["fri", "sat"];
  function actRow(a) {
    return '<div class="act"><input type="text" class="an" value="' + esc(a.name || "") + '" placeholder="Artist" maxlength="80" aria-label="Artist">' +
      '<input type="text" class="at" value="' + esc(a.note || "") + '" placeholder="Set time" maxlength="40" aria-label="Set time">' +
      '<label class="asec" title="Secret: kept off the public page; one \'Headliner TBA\' line shows instead"><input type="checkbox" class="as"' + (a.secret ? " checked" : "") + '> Secret</label>' +
      '<span class="ab"><button type="button" data-mv="-1" aria-label="Move up">▲</button><button type="button" data-mv="1" aria-label="Move down">▼</button><button type="button" data-rm aria-label="Remove">✕</button></span></div>';
  }
  function drawLineup() {
    var pub = cur.lineup_public;
    $("luState").className = "banner " + (pub ? "on" : "");
    $("luState").innerHTML = pub
      ? "<div><b>Lineup is public.</b> The ticket page and flyers show it. Saving changes here updates the page right away.</div><button type=\"button\" class=\"ui-sm\" id=\"luToggle\">Hide lineup</button>"
      : "<div><b>Lineup is hidden.</b> The ticket page says \"Lineup coming soon\". Edit it here, then reveal it when you're ready.</div><button type=\"button\" class=\"ui-go\" id=\"luToggle\">Reveal lineup</button>";
    var secretAny = cur.nights.some(function (n) { return n.acts.some(function (a) { return a.secret; }); });
    $("luOpts").innerHTML = '<label class="luopt"><input type="checkbox" id="luHideTimes"' + (cur.hide_set_times ? " checked" : "") + '> Hide set times on the public page</label>' +
      '<p class="mono luhint">Tick <b>Secret</b> on an act to keep it off the public page. One "Headliner TBA" line shows in its place, and the flyers stay hidden until nothing is secret.' + (secretAny ? " " + "Secret now: " + cur.nights.map(function (n) { return n.acts.filter(function (a) { return a.secret; }).map(function (a) { return esc(a.name); }).join(", "); }).filter(Boolean).join(" · ") + "." : "") + "</p>";
    $("luNights").innerHTML = cur.nights.map(function (n, i) {
      return '<div class="night ' + NIGHTC[i % 2] + '" data-night="' + esc(n.id) + '"><div class="nh"><span class="disp">' + esc(n.label) + '</span><span class="mono">Top of the bill first</span></div>' +
        '<div class="acts">' + (n.acts.length ? n.acts.map(actRow).join("") : "") + "</div>" +
        '<button type="button" class="add1" data-add>+ Add artist</button></div>';
    }).join("") || '<div class="empty">This show has no nights set up.</div>';
    say("luMsg", "");
    // Who on the lineup already has an Artist Pass for this show, and who still needs one.
    if (cur.ticketed) artGet().then(function (d) {
      var have = {}; (d.artists || []).forEach(function (a) { if (!a.revoked) have[(a.name || "").toLowerCase()] = 1; });
      [].forEach.call($("luNights").querySelectorAll(".act"), function (r) {
        var nm = r.querySelector(".an").value.trim(); if (!nm || r.querySelector(".apass")) return;
        r.insertAdjacentHTML("beforeend", have[nm.toLowerCase()] ? '<span class="apass">Has a pass</span>' : '<button type="button" class="apass no" data-givepass="' + esc(nm) + '">Give a pass</button>');
      });
    }).catch(function () {});
  }
  $("luNights").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    if (b.hasAttribute("data-givepass")) { openArtistForm(); $("aname").value = b.getAttribute("data-givepass"); $("alu").checked = false; artLineupBox(); return; }
    var night = b.closest(".night"), row = b.closest(".act");
    if (b.hasAttribute("data-add")) { var box = night.querySelector(".acts"); box.insertAdjacentHTML("beforeend", actRow({})); box.lastChild.querySelector(".an").focus(); }
    else if (b.hasAttribute("data-rm")) row.remove();
    else if (b.getAttribute("data-mv") === "-1" && row.previousElementSibling) row.parentNode.insertBefore(row, row.previousElementSibling);
    else if (b.getAttribute("data-mv") === "1" && row.nextElementSibling) row.parentNode.insertBefore(row.nextElementSibling, row);
    say("luMsg", "Unsaved changes");
  });
  $("luNights").addEventListener("input", function () { say("luMsg", "Unsaved changes"); });
  $("luOpts").addEventListener("change", function () { say("luMsg", "Unsaved changes"); });
  function collectLineup() {
    return [].map.call($("luNights").querySelectorAll(".night"), function (n) {
      return { id: n.getAttribute("data-night"), acts: [].map.call(n.querySelectorAll(".act"), function (r) { return { name: r.querySelector(".an").value.trim(), note: r.querySelector(".at").value.trim(), secret: r.querySelector(".as").checked }; }).filter(function (a) { return a.name; }) };
    });
  }
  function saveLineup() {
    say("luMsg", "Saving..."); $("luSave").disabled = true;
    return call("lineup-save", { e: cur.event.slug, nights: collectLineup(), hide_set_times: $("luHideTimes").checked }).then(function () {
      cur.hide_set_times = $("luHideTimes").checked;
      $("luSave").disabled = false; say("luMsg", cur.lineup_public ? "Saved. The ticket page is updated." : "Saved. Still hidden from the public.");
      cur.nights.forEach(function (n) { var c = collectLineup().filter(function (x) { return x.id === n.id; })[0]; if (c) n.acts = c.acts; });
    }).catch(function (err) { $("luSave").disabled = false; say("luMsg", err.message); throw err; });
  }
  $("luSave").addEventListener("click", function () { saveLineup().catch(function () {}); });
  $("luState").addEventListener("click", function (e) {
    if (!e.target.closest("#luToggle")) return;
    var pub = !cur.lineup_public;
    var sec = collectLineup().some(function (n) { return n.acts.some(function (a) { return a.secret; }); }), hide = $("luHideTimes").checked;
    if (!Staff.sure(e.target.closest("#luToggle"), pub ? "Reveal the lineup? The ticket page shows it right away." + (sec ? " Secret acts stay hidden (one \"Headliner TBA\" line instead) and the flyers stay off." : " The flyers show too.") + (hide ? " Set times stay hidden." : "") : "Hide the lineup? The ticket page goes back to \"Lineup coming soon\".")) return;
    saveLineup().then(function () { return call("lineup-publish", { e: cur.event.slug, public: pub }); })
      .then(function () { return refreshShow(); }).then(function () { say("luMsg", pub ? "Lineup is live." : "Lineup hidden."); }).catch(function (err) { say("luMsg", err.message); });
  });

  // ---------- sales ----------
  var lastSales = null;
  function sales() {
    $("sstats").innerHTML = '<p class="ui-note">Loading...</p>';
    return door("sales").then(function (d) {
      lastSales = d;
      var sold = d.by_type.reduce(function (s, t) { return s + t.sold; }, 0), comps = d.by_type.reduce(function (s, t) { return s + t.comps; }, 0);
      $("sstats").innerHTML = '<div class="ui-stat"><b>' + usd(d.gross_cents) + "</b><span>gross</span></div>" +
        '<div class="ui-nums"><div><b>' + num(sold) + "</b><span>Tickets sold</span></div><div><b>" + num(comps) + "</b><span>Guest list</span></div><div><b>" + num(d.orders) + "</b><span>Orders</span></div></div>" +
        (d.refunded ? '<p class="ui-note">' + num(d.refunded) + (d.refunded === 1 ? " order was refunded. It isn't counted above." : " orders were refunded. They aren't counted above.") + "</p>" : "");
      wrapUp(sold, comps);
      $("stypes").innerHTML = d.by_type.filter(function (t) { return t.tiers.length && (!/test/i.test(t.name) || t.sold); }).map(function (t) {
        var tot = t.tiers.reduce(function (s, r) { return s + r.qty; }, 0);
        var now = t.now && t.now.tier ? "Now " + esc(t.now.tier.name) + " at " + usd(t.now.tier.price_cents) + ", " + t.now.tier.left + " left" : t.now && t.now.sold_out ? "Sold out" : "";
        return '<div class="ui-row"><span><b>' + esc(t.name) + "</b><small>" + t.sold + " of " + tot + " sold" + (t.comps ? " · " + t.comps + " guest list" : "") + (now ? " · " + now : "") + "</small>" +
          "<small>" + t.tiers.map(function (r) { return esc(r.name) + " " + usd(r.price_cents) + " " + (r.sold >= r.qty ? "sold out" : r.sold + "/" + r.qty); }).join(" · ") + "</small></span></div>";
      }).join("") || '<div class="ui-row"><span><small>No ticket types yet.</small></span></div>';
      $("tkBox").hidden = !cur.ticketed;
      if ($("tkEd").getAttribute("data-for") !== cur.event.slug) { $("tkBox").open = false; $("tkEd").innerHTML = ""; $("tkEd").removeAttribute("data-for"); }
      $("salesState").textContent = d.sales_open ? "Ticket sales are on." : "Ticket sales are off.";
      $("salesBtn").textContent = d.sales_open ? "Turn off" : "Turn on";
      $("salesBtn").setAttribute("data-open", d.sales_open ? "1" : "0");
      $("otable").innerHTML = d.recent.length ? d.recent.map(function (o) {
        return '<div class="ui-row"><span><b>' + esc(o.name) + "</b><small>" + o.qty + (o.qty === 1 ? " ticket" : " tickets") + (o.promo ? " · code " + esc(o.promo) : "") + " · " +
          new Date(o.paid_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + "</small></span><span><b>" + usd(o.total_cents) + "</b></span></div>";
      }).join("") : '<div class="ui-row"><span><small>No orders yet.</small></span></div>';
      return d;
    }).catch(function (err) { $("sstats").innerHTML = '<p class="ui-note">' + esc(err.message) + "</p>"; });
  }
  // After the show: what happened, the recap to send the promoter, the buyer list, and an email to the buyers.
  function wrapUp(sold, comps) {
    var w = $("wrap"), ev = cur.event, over = new Date(ev.ends_at || ev.starts_at).getTime() + 6 * 3600e3 < Date.now();
    w.hidden = !over; if (!over) { w.innerHTML = ""; return; }
    w.innerHTML = '<p class="ui-lab">The show is over</p><div class="ui-glass" id="wrapBox"><div class="ui-row"><span><small>Counting who came...</small></span></div></div>';
    door("guests").then(function (d) {
      GL = d.guests;
      var all = d.guests.filter(function (g) { return g.kind !== "artist"; }), came = all.filter(function (g) { return g.nights.some(function (x) { return x.in; }); }).length;
      var slug = encodeURIComponent(ev.slug), ug = ev.slug === "underground";
      $("wrapBox").innerHTML = '<div class="ui-row"><span><b>' + num(came) + " of " + num(all.length) + " came</b><small>" + num(all.length - came) + (all.length - came === 1 ? " ticket wasn't scanned" : " tickets weren't scanned") + " · " + num(sold) + " sold · " + num(comps) + " guest list</small></span></div>" +
        '<a href="recap.html?e=' + slug + '"><span><b>Open the recap</b><small>Every number on five pages. Save it as a PDF or email it to the promoter.</small></span><i aria-hidden="true">→</i></a>' +
        '<button type="button" id="wrapCsv"><span><b>Download the buyer list</b><small>Names, emails, phones, ticket and who came, as a spreadsheet</small></span><i aria-hidden="true">↓</i></button>' +
        (ug ? "" : '<button type="button" id="wrapMail"><span><b>Email this show\'s buyers</b><small>Thank them, share photos, point them at the next one</small></span><i aria-hidden="true">→</i></button>');
    }).catch(function (err) { $("wrapBox").innerHTML = '<div class="ui-row"><span><small>' + esc(err.message) + "</small></span></div>"; });
  }
  $("wrap").addEventListener("click", function (e) {
    if (e.target.closest("#wrapMail")) { window.StaffMore.preset(cur.event.slug); nav("#email"); return; }
    if (!e.target.closest("#wrapCsv")) return;
    var q = function (v) { v = String(v == null ? "" : v); if (/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
    var lines = [["Name", "Name on ID", "Email", "Phone", "Ticket", "Kind", "Guest of", "Came"].map(q).join(",")].concat((GL || []).map(function (g) {
      return [g.name, g.real_name, g.email, g.phone, g.type, KLABEL[g.kind], g.kind === "artist" ? "" : g.list, g.nights.filter(function (x) { return x.in; }).map(function (x) { return x.label; }).join(" + ") || "No"].map(q).join(",");
    }));
    var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" })); a.download = cur.event.slug + "-buyers.csv";
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  });
  $("tkBox").addEventListener("toggle", function () { if ($("tkBox").open && cur) { $("tkEd").setAttribute("data-for", cur.event.slug); window.StaffShows.tickets($("tkEd"), cur.event.slug); } });
  window.StaffShows.onSaved = function (slug) { if (cur && cur.event.slug === slug && curTab === "sales") { pre = {}; sales(); } };
  $("salesBtn").addEventListener("click", function () {
    var open = $("salesBtn").getAttribute("data-open") !== "1";
    if (!Staff.sure($("salesBtn"), open ? "Sales turn on now. The page starts selling right away." : "Sales turn off now. Nobody can buy until you turn them back on.")) return;
    door("settings", { sales_open: open }).then(sales).catch(function (err) { Staff.toast(err.message); });
  });

  // ---------- guest list ----------
  function guests() {
    // Guest list: the 2-Day Pass first (the default), then each single night. Never the hidden test ticket.
    var gt = cur.types.filter(function (t) { return t.slug !== "test" && t.slug !== "artist"; }).sort(function (a, b) { return (b.night_ids || []).length - (a.night_ids || []).length; });
    if (!$("gtype").options.length || $("gtype").getAttribute("data-show") !== cur.event.slug) {
      var nn = (cur.nights || []).length;
      $("gtype").innerHTML = gt.map(function (t) { var k = (t.night_ids || []).length; return '<option value="' + esc(t.slug) + '" data-name="' + esc(t.name) + '">' + esc(t.name) + (k > 1 ? (k === 2 ? " (both nights)" : " (all nights)") : nn > 1 ? " only" : "") + "</option>"; }).join("");
      $("gtype").setAttribute("data-show", cur.event.slug);
    }
    $("guests").innerHTML = '<div class="ui-row"><span><small>Loading...</small></span></div>';
    door("guests").then(function (d) { GL = d.guests; drawList(); })
      .catch(function (err) { $("guests").innerHTML = '<div class="empty">' + esc(err.message) + "</div>"; });
  }
  // The door list: everyone with a ticket. Filter by group, search, see who's checked in each night.
  var GL = [], GF = "all";
  var KINDS = [["all", "Everyone"], ["paid", "Bought"], ["guest", "Guest list"], ["artist", "Artists"], ["artist_guest", "Artist guests"]];
  var KLABEL = { paid: "Bought", guest: "Guest list", artist: "Artist", artist_guest: "Artist guest" };
  function drawList() {
    var n = function (k) { return k === "all" ? GL.length : GL.filter(function (g) { return g.kind === k; }).length; };
    $("gtotal").textContent = GL.length;
    $("gfilter").innerHTML = KINDS.filter(function (k) { return k[0] === "all" || n(k[0]); }).map(function (k) {
      return '<button type="button" role="tab" data-k="' + k[0] + '" aria-selected="' + (GF === k[0]) + '">' + k[1] + " " + n(k[0]) + "</button>";
    }).join("");
    var q = $("gsearch").value.trim().toLowerCase();
    var rows = GL.filter(function (g) { return (GF === "all" || g.kind === GF) && (!q || [g.name, g.real_name, g.email, g.code, g.list].join(" ").toLowerCase().indexOf(q) >= 0); });
    var inside = rows.filter(function (g) { return g.nights.some(function (x) { return x.in; }); }).length;
    say("gcount", rows.length ? rows.length + " shown" + (inside ? " · " + inside + " checked in" : "") : "");
    $("guests").innerHTML = rows.length ? rows.map(function (g) {
      var nights = g.nights.map(function (x) { return esc(x.label.split(" ")[0]) + (x.in ? " ✓ in" : ""); }).join(" · ");
      var open = openPerson === g.ticket_id;
      return '<button type="button" class="gp' + (open ? " on" : "") + '" data-person="' + esc(g.ticket_id) + '"><span><b>' + esc(g.name || "No name") + "</b>" +
        "<small>" + KLABEL[g.kind] + " · " + esc(g.type || "") + (g.list && g.kind !== "artist" ? " · " + esc(g.list) + "'s list" : "") + "</small>" +
        (nights ? "<small>" + nights + "</small>" : "") + '</span><i aria-hidden="true">' + (open ? "▴" : "▾") + "</i></button>" + (open ? sheet(g) : "");
    }).join("") : '<div class="ui-row"><span><small>' + (GL.length ? "No one matches." : "No one yet.") + "</small></span></div>";
  }
  // Tap a name: everything about that ticket and what you can do with it, right there in the list.
  var openPerson = null;
  function sheet(g) {
    var nightsBtns = g.nights.map(function (x) {
      var n = (cur.nights || []).filter(function (y) { return y.label === x.label; })[0]; if (!n) return "";
      return '<button type="button" class="ui-sm' + (x.in ? "" : " hot") + '" data-' + (x.in ? "undo" : "checkin") + '="' + esc(g.ticket_id) + '" data-night="' + esc(n.id) + '">' +
        (x.in ? "Undo check-in" : "Check in") + (g.nights.length > 1 ? " · " + esc(x.label.split(" ")[0]) : "") + "</button>";
    }).join("");
    return '<div class="gsheet">' +
      '<div class="kv2"><span>Ticket code</span><b>' + esc(g.code) + "</b></div>" +
      (g.real_name ? '<div class="kv2"><span>Name on their ID</span><b>' + esc(g.real_name) + "</b></div>" : "") +
      (g.email ? '<div class="kv2"><span>Email</span><b>' + esc(g.email) + "</b></div>" : "") +
      (g.phone ? '<div class="kv2"><span>Phone</span><b>' + esc(g.phone) + "</b></div>" : "") +
      '<div class="kv2"><span>Ticket</span><b>' + esc(g.type || "") + " · " + KLABEL[g.kind] + "</b></div>" +
      '<div class="gacts">' + nightsBtns +
      (g.email ? '<button type="button" class="ui-sm" data-resend="' + esc(g.ticket_id) + '">Resend ticket</button>' : "") +
      (g.phone ? '<a class="ui-sm" href="tel:' + esc(String(g.phone).replace(/[^\d+]/g, "")) + '">Call</a>' : "") +
      (g.comp && g.kind !== "artist" ? '<button type="button" class="ui-sm danger" data-void="' + esc(g.ticket_id) + '">Take off the list</button>' : "") + "</div>" +
      (g.kind === "artist" ? '<p class="ui-note">Artist passes are changed on the Artists tab.</p>' : "") +
      '<p class="ui-note">Wrong email or name? Changing those from here comes after January 9. Until then, add them again with the right details and take this one off.</p></div>';
  }
  $("gfilter").addEventListener("click", function (e) { var b = e.target.closest("[data-k]"); if (b) { GF = b.getAttribute("data-k"); drawList(); } });
  $("gsearch").addEventListener("input", drawList);
  $("gadd").addEventListener("click", function () { var f = $("gf"); f.hidden = !f.hidden; $("gadd").textContent = f.hidden ? "Add to guest list" : "Close"; if (!f.hidden) $("gname").focus(); });
  // Same checks as checkout: full name, a real email (with a nudge for common typos), a reachable phone.
  var FIX = { "gmial.com": "gmail.com", "gmal.com": "gmail.com", "gmai.com": "gmail.com", "gamil.com": "gmail.com", "gmail.co": "gmail.com", "gmail.con": "gmail.com", "yaho.com": "yahoo.com", "yahoo.con": "yahoo.com", "hotmial.com": "hotmail.com", "iclod.com": "icloud.com", "icloud.con": "icloud.com", "outlok.com": "outlook.com" };
  function checkEmail() {
    var v = $("gemail").value.trim().toLowerCase(), h = $("gemailh"), dom = v.split("@")[1] || "";
    if (!v) { h.textContent = ""; return false; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(v)) { h.textContent = "That email doesn't look complete."; h.className = "hint bad"; return false; }
    if (FIX[dom]) { h.innerHTML = 'Did you mean <button type="button" class="ui-sm" id="gfix">' + esc(v.split("@")[0] + "@" + FIX[dom]) + "</button>?"; h.className = "hint"; return true; }
    h.textContent = ""; return true;
  }
  function checkPhone() {
    var d = $("gphone").value.replace(/\D/g, ""), h = $("gphoneh");
    if (d.length === 10) $("gphone").value = "(" + d.slice(0, 3) + ") " + d.slice(3, 6) + "-" + d.slice(6);
    var ok = d.length === 10 || (d.length === 11 && d[0] === "1") || (d.length >= 11 && d.length <= 15);
    h.textContent = d && !ok ? "Enter a 10-digit phone number." : ""; h.className = "hint bad"; return ok;
  }
  $("gemail").addEventListener("blur", checkEmail); $("gphone").addEventListener("blur", checkPhone);
  $("gemailh").addEventListener("click", function (e) { var b = e.target.closest("#gfix"); if (b) { $("gemail").value = b.textContent; checkEmail(); } });
  $("gf").addEventListener("submit", function (e) {
    e.preventDefault();
    var name = $("gname").value.trim().replace(/\s+/g, " ");
    if (name.split(" ").length < 2) return say("gmsg", "Enter their full name (first and last).");
    if (!checkEmail()) return say("gmsg", "Enter the email their ticket should go to.");
    if (!checkPhone()) return say("gmsg", "Enter a phone number we can reach them at.");
    say("gmsg", "Sending..."); $("ggo").disabled = true;
    door("comp", { strict: true, type: $("gtype").value, list: $("glist").value.trim() || null, people: [{ name: name, email: $("gemail").value.trim().toLowerCase(), phone: $("gphone").value }] }).then(function (r) {
      $("ggo").disabled = false;
      say("gmsg", r.emailed ? "Sent. " + name + " has a " + $("gtype").options[$("gtype").selectedIndex].getAttribute("data-name") + " ticket in their email (tell them to check spam)." : "Added, but the email didn't go out. Use Resend below.");
      $("gname").value = ""; $("gemail").value = ""; $("gphone").value = ""; guests();
    }).catch(function (err) { $("ggo").disabled = false; say("gmsg", err.message); });
  });
  $("guests").addEventListener("click", function (e) {
    var pb = e.target.closest("[data-person]");
    if (pb) { var id = pb.getAttribute("data-person"); openPerson = openPerson === id ? null : id; drawList(); return; }
    var ci = e.target.closest("[data-checkin]"), un = e.target.closest("[data-undo]");
    if (ci || un) {
      var bt = ci || un; bt.disabled = true;
      door(ci ? "checkin" : "undo", { ticket_id: bt.getAttribute(ci ? "data-checkin" : "data-undo"), night: bt.getAttribute("data-night") }).then(function (r) {
        if (ci && r.result && r.result !== "ok") Staff.toast(r.result === "used" ? "Already checked in." : r.result === "wrong_night" ? "That ticket is for " + (r.good_for || "another night") + "." : "That ticket isn't valid.");
        else Staff.toast(ci ? "Checked in." : "Check-in undone.");
        guests();
      }).catch(function (err) { bt.disabled = false; Staff.toast(err.message); });
      return;
    }
    var v = e.target.closest("[data-void]"), r = e.target.closest("[data-resend]");
    if (v) { if (!Staff.sure(v, "Their ticket stops working right away.")) return; door("void", { ticket_id: v.getAttribute("data-void") }).then(guests).catch(function (err) { say("gmsg", err.message); }); }
    if (r) { r.disabled = true; door("resend", { ticket_id: r.getAttribute("data-resend") }).then(function (x) { r.textContent = x.sent ? "Sent ✓" : "Failed"; }).catch(function (err) { r.disabled = false; say("gmsg", err.message); }); }
  });

  // ---------- artists ----------
  var ART = BASE + "artist";
  function artGet() { var u = ART + "?a=list&e=" + encodeURIComponent(cur.event.slug); return cached(u, function () { return req(u); }); }
  // What the artist filled in: public profile (on the lineup) and their private notes for you.
  function aprofile(a) {
    var p = a.profile || {}, links = Object.keys(p.links || {});
    var has = p.photo_url || p.bio || p.hometown || p.genre || links.length;
    if (!has && !p.rider) return "";
    return '<div class="aprof">' + (p.photo_url ? '<img src="' + esc(p.photo_url) + '" alt="">' : "") + "<div>" +
      (has ? '<div class="mono asub">' + (p.hidden ? "Profile hidden from the lineup" : "Profile live on the lineup") + ([p.hometown, p.genre].filter(Boolean).length ? " · " + [p.hometown, p.genre].filter(Boolean).map(esc).join(" · ") : "") + "</div>" : "") +
      (p.bio ? '<p class="abio">' + esc(p.bio) + "</p>" : "") +
      (links.length ? '<div class="alinks">' + links.map(function (k) { return '<a href="' + esc(p.links[k]) + '" target="_blank" rel="noopener nofollow">' + esc(k) + " ↗</a>"; }).join("") + "</div>" : "") +
      (p.rider ? '<div class="arider"><b>Their notes for you</b>' + esc(p.rider) + "</div>" : "") +
      (has && !a.revoked ? '<button type="button" class="ui-sm" data-hide="' + esc(a.id) + '" data-h="' + (p.hidden ? "" : "1") + '">' + (p.hidden ? "Show on lineup" : "Hide from lineup") + "</button>" : "") +
      "</div></div>";
  }
  // Fans who downloaded artists' tracks at this show, grouped by artist for the cards below.
  var DLS = {};
  function dlCsv(rows, name) {
    var cols = ["name", "email", "phone", "zip", "track_title", "created_at"], head = ["Name", "Email", "Phone", "ZIP", "Track", "Downloaded"];
    var q = function (v) { v = v == null ? "" : String(v); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var blob = new Blob([[head.join(",")].concat(rows.map(function (x) { return cols.map(function (c) { return q(x[c]); }).join(","); })).join("\n")], { type: "text/csv" });
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = String(name).replace(/[^\w -]+/g, "") + " - fans.csv";
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  document.addEventListener("submit", function (e) {
    var f = e.target.closest && e.target.closest("[data-ms]"); if (!f) return;
    e.preventDefault();
    var n = parseInt(f.querySelector("input").value, 10) || 0, b = f.querySelector("button");
    b.disabled = true;
    req(BASE + "artist-sales?a=milestone", { e: cur.event.slug, n: n }).then(function () { artists(); }).catch(function (err) { b.disabled = false; Staff.toast(err.message); });
  });
  // Tracked links for flyers, posters, handbills: scans and ticket sales for each one.
  function trackBox(d) {
    if (!d) return "";
    var L = d.links || [];
    return '<div class="acard2 tlinks2">' +
      '<div class="mono asub">Each one counts every scan, then sends people to the show. Sales through it are credited to it.</div>' +
      L.map(function (l) {
        return '<div class="asell"><b>' + esc(l.label) + "</b> · " + num(l.taps) + (l.taps === 1 ? " scan" : " scans") + " (" + num(l.people) + " people) · <b>" +
          num(l.tickets) + (l.tickets === 1 ? " ticket" : " tickets") + "</b>" + (l.tickets ? " · " + usd(l.revenue_cents) : "") +
          (l.people ? " · " + Math.round(100 * l.orders / l.people) + "% bought" : "") +
          '<div class="mono asub">' + esc(l.link.replace(/^https?:\/\//, "")) + ' · <button type="button" class="ui-sm" data-copy="' + esc(l.link) + '">Copy link</button> <a class="ui-sm" href="' + esc(l.qr) + '" target="_blank" rel="noopener">QR code ↗</a></div></div>';
      }).join("") +
      '<form class="msform" data-tlnew><label for="tlname">New link</label><input id="tlname" type="text" maxlength="60" placeholder="e.g. Handbills, Poster at the record store"><button type="submit" class="ui-sm">Make link</button></form></div>';
  }
  document.addEventListener("submit", function (e) {
    var f = e.target.closest && e.target.closest("[data-tlnew]"); if (!f) return;
    e.preventDefault();
    var v = f.querySelector("input").value.trim(), b = f.querySelector("button"); if (!v) return;
    b.disabled = true;
    req(BASE + "artist-sales?a=link", { e: cur.event.slug, label: v }).then(function () { artists(); }).catch(function (err) { b.disabled = false; Staff.toast(err.message); });
  });
  function artists() {
    $("artists").innerHTML = '<div class="empty">Loading...</div>';
    var dl = req(BASE + "playlist?a=downloads&e=" + encodeURIComponent(cur.event.slug)).then(function (d) {
      DLS = {}; (d.downloads || []).forEach(function (x) { (DLS[x.invite_id] = DLS[x.invite_id] || []).push(x); });
    }).catch(function () { DLS = {}; });
    // Who's selling: tickets credited to each artist's personal link or code (read-only, from paid orders).
    var SOLD = {}, SOLDSUM = null;
    var sold = req(BASE + "artist-sales?a=staff&e=" + encodeURIComponent(cur.event.slug)).then(function (d) {
      (d.artists || []).forEach(function (x) { SOLD[x.id] = x; }); SOLDSUM = d;
    }).catch(function () {});
    Promise.all([artGet(), dl, sold]).then(function (x) { return x[0]; }).then(function (d) {
      if (SOLDSUM && d.artists.length) d.artists.sort(function (p, q) { return ((SOLD[q.id] || {}).tickets || 0) - ((SOLD[p.id] || {}).tickets || 0); });
      $("artists").innerHTML = (SOLDSUM && d.artists.length ? '<div class="mono asub sellsum">Artists sold <b>' + num(SOLDSUM.credited_tickets) + "</b> of " + num(SOLDSUM.all_tickets) + " paid tickets so far</div>" +
        (SOLDSUM.can_set_milestone ? '<form class="msform" data-ms><label for="msn">Star artists at</label><input id="msn" type="number" min="1" max="9999" inputmode="numeric" value="' + (SOLDSUM.milestone || "") + '" placeholder="e.g. 10"><span>tickets</span><button type="submit" class="ui-sm">Save</button><small>Only you see this. Artists never do.</small></form>' : "") : "") +
        (d.artists.length ? d.artists.map(function (a) {
        var status = a.revoked ? '<span class="chip alt">cancelled</span>' : a.claimed ? '<span class="chip gold">pass sent</span>' : '<span class="chip alt">link not used yet</span>';
        return '<div class="acard2' + (a.revoked ? " off" : "") + '"><div class="ah"><b>' + esc(a.name) + "</b>" + status + "</div>" +
          (a.full_name || a.email || a.phone ? '<div class="mono asub">' + [a.full_name, a.email, a.phone].filter(Boolean).map(esc).join(" · ") + "</div>" : "") +
          ((a.members || []).map(function (m) {
            return '<div class="mono asub">+ ' + esc(m.full_name) + " · " + esc(m.email) + ' <button type="button" class="ui-sm" data-copy="' + esc(m.link) + '">Copy their link</button>' +
              (a.revoked ? "" : ' <button type="button" class="ui-sm danger" data-mrm="' + esc(m.id) + '" data-act="' + esc(a.id) + '" data-name="' + esc(m.full_name) + '">Remove</button>') + "</div>";
          }).join("")) +
          '<div class="mono asub">' + a.guests.length + " of " + a.spots + " guest spots used" + ((a.members || []).length ? " (shared)" : "") + "</div>" +
          (a.guests.length ? '<div class="aguests">' + a.guests.map(function (g) { return "<span>" + esc(g.name) + "</span>"; }).join("") + "</div>" : "") +
          aprofile(a) +
          (SOLD[a.id] ? '<div class="asell">' + (SOLD[a.id].milestone_hit ? '<span class="star" title="Hit your milestone">★ Milestone</span> ' : "") +
            "<b>" + num(SOLD[a.id].tickets) + (SOLD[a.id].tickets === 1 ? " ticket" : " tickets") + " sold</b>" +
            (SOLD[a.id].tickets ? " · " + usd(SOLD[a.id].revenue_cents) + " · " + SOLD[a.id].by_link + " by link, " + SOLD[a.id].by_code + " by code" : "") +
            '<div class="mono asub">' + num(SOLD[a.id].clicks) + " link taps (" + num(SOLD[a.id].people) + " people)" +
            (SOLD[a.id].people ? " · " + Math.round(100 * SOLD[a.id].orders / SOLD[a.id].people) + "% bought" : "") + "</div>" +
            '<div class="mono asub">' + esc(SOLD[a.id].link.replace(/^https?:\/\//, "")) + " · code " + esc(SOLD[a.id].code) + ' · <button type="button" class="ui-sm" data-copy="' + esc(SOLD[a.id].link) + '">Copy sell link</button></div></div>' : "") +
          (DLS[a.id] && DLS[a.id].length ? '<div class="mono asub">' + DLS[a.id].length + " track download" + (DLS[a.id].length === 1 ? "" : "s") + ' · <button type="button" class="ui-sm" data-fans="' + esc(a.id) + '" data-name="' + esc(a.name) + '">Download fan list</button></div>' : "") +
          (a.revoked ? "" : '<div class="atools"><button type="button" class="ui-sm" data-copy="' + esc(a.link) + '">Copy pass link</button>' +
            '<a class="ui-sm" href="' + esc(a.link) + '" target="_blank" rel="noopener">Open their page ↗</a></div>' +
            '<details class="aedit"><summary>Edit</summary><div class="atools"><span class="spin"><button type="button" class="ui-sm" data-spots="' + esc(a.id) + '" data-n="' + Math.max(0, a.spots - 1) + '" aria-label="Fewer spots">−</button><span>' + a.spots + ' spots</span><button type="button" class="ui-sm" data-spots="' + esc(a.id) + '" data-n="' + (a.spots + 1) + '" aria-label="More spots">+</button></span>' +
            '<button type="button" class="ui-sm" data-madd="' + esc(a.id) + '" data-name="' + esc(a.name) + '">Add a member</button>' +
            '<button type="button" class="ui-sm danger" data-revoke="' + esc(a.id) + '" data-name="' + esc(a.name) + '">Cancel artist</button></div></details>') + "</div>";
      }).join("") : '<div class="empty">No artists on this show yet.</div>') + (SOLDSUM ? '<p class="ui-lab">Flyer and QR links</p>' + trackBox(SOLDSUM) : "");
    }).catch(function (err) { $("artists").innerHTML = '<div class="empty">' + esc(err.message) + "</div>"; });
  }
  // ---------- playlist: the music bar on this show's page ----------
  var PLF = BASE + "playlist", pl = null;
  function plKeep() { (pl && pl.tracks || []).forEach(function (t, i) { var a = $("plt" + i), b = $("pla" + i); if (a) t.title = a.value.trim(); if (b) t.artist = b.value.trim(); }); }
  function plDraw() {
    var own = pl.mode === "upload", full = pl.tracks.length >= (pl.max || 20);
    $("plMode").innerHTML = '<button type="button" data-plmode="subduction" aria-pressed="' + !own + '">Subduction tracks</button><button type="button" data-plmode="upload" aria-pressed="' + own + '">Our own tracks</button>';
    $("plOwn").innerHTML = own ? (pl.tracks.length ? pl.tracks.map(function (t, i) {
        return '<div class="plrow"><input type="text" id="plt' + i + '" maxlength="80" value="' + esc(t.title) + '" aria-label="Track title" placeholder="Title"><input type="text" id="pla' + i + '" maxlength="80" value="' + esc(t.artist || "") + '" aria-label="Artist" placeholder="Artist"><button type="button" class="ui-sm danger" data-plrm="' + i + '">Remove</button></div>';
      }).join("") : '<div class="empty">No tracks yet. Add one below.</div>') +
      (full ? '<p class="fine">That\'s the most a show can have (' + (pl.max || 20) + ').</p>' : '<label class="pladd"><b>+ Add a track</b><span class="mono" id="plSt">MP3, WAV or M4A, up to 50 MB</span><span class="plbar"><i id="plBar"></i></span><input type="file" id="plFile" accept=".mp3,.wav,.m4a,audio/mpeg,audio/wav,audio/mp4"></label>')
      : '<p class="ui-note">A random mix of Subduction tracks plus anything the artists add. Nothing to upload.</p>';
    var at = pl.artist_tracks || [];
    $("plArt").innerHTML = at.length ? at.map(function (t) {
      var id = esc(t.id);
      return '<div class="plcard" data-plid="' + id + '">' +
        '<label class="plcov" title="Change cover">' + (t.art_url ? '<img src="' + esc(t.art_url) + '" alt="">' : "<span>+ Cover</span>") + '<input type="file" accept="image/jpeg,image/png,image/webp" data-plcov="' + id + '"></label>' +
        '<div class="plfields"><input type="text" maxlength="80" value="' + esc(t.title) + '" data-pltitle aria-label="Track name" placeholder="Track name">' +
        '<input type="text" maxlength="80" value="' + esc(t.artist || "") + '" data-plartist aria-label="Artist" placeholder="Artist">' +
        '<label class="plchk"><input type="checkbox" data-plfree' + (t.free_download ? " checked" : "") + '> Free download</label>' +
        '<div class="plbtns"><button type="button" class="ui-sm" data-plsave="' + id + '">Save</button>' +
        '<label class="mini plrep">Replace file<input type="file" accept=".mp3,.wav,.m4a,audio/mpeg,audio/wav,audio/mp4" data-plfile="' + id + '"></label>' +
        '<button type="button" class="ui-sm danger" data-plarm="' + id + '">Remove</button></div>' +
        '<span class="mono plst" data-plst="' + id + '">' + esc((t.ext || "").toUpperCase()) + '</span><span class="plbar"><i data-plbar="' + id + '"></i></span></div></div>';
    }).join("") : '<div class="empty">Artists add their own tracks from their artist link. They show up here.</div>';
    var f = $("plFile"); if (f) f.onchange = plUpload;
  }
  function plFans() {
    $("plFans").innerHTML = '<p class="ui-note">Loading...</p>';
    req(PLF + "?a=downloads&e=" + encodeURIComponent(cur.event.slug)).then(function (d) {
      var rows = d.downloads || [];
      $("plFans").innerHTML = rows.length ? '<div class="ui-glass">' + rows.slice(0, 8).map(function (x) { return '<div class="ui-row"><span><b>' + esc(x.name) + "</b><small>" + esc(x.track_title || "") + (x.zip ? " · " + esc(x.zip) : "") + "</small></span></div>"; }).join("") +
        (rows.length > 8 ? '<div class="ui-row"><span><small>+ ' + (rows.length - 8) + " more in the list</small></span></div>" : "") + "</div>" +
        '<nav class="ui-alt"><button type="button" id="plCsv">Download all ' + rows.length + " as a spreadsheet</button></nav>"
        : '<p class="ui-note">No downloads yet. When an artist turns on free download, fans give their name, email, phone and ZIP to get the track.</p>';
      var b = $("plCsv"); if (b) b.onclick = function () { dlCsv(rows, cur.event.name); };
    }).catch(function (err) { $("plFans").innerHTML = '<div class="empty">' + esc(err.message) + "</div>"; });
  }
  function playlist() {
    var id = cur.base && cur.base.id; say("plMsg", "");
    $("plMode").innerHTML = ""; $("plArt").innerHTML = ""; $("plOwn").innerHTML = '<div class="empty">Loading...</div>';
    if (!id) { $("plOwn").innerHTML = '<div class="empty">Couldn\'t find this show. Go back and open it again.</div>'; return; }
    req(PLF + "?a=get&show=" + id).then(function (r) { pl = r; pl.id = id; plDraw(); }).catch(function (err) { $("plOwn").innerHTML = '<div class="empty">' + esc(err.message) + "</div>"; });
    plFans();
  }
  function plPut(r, f, bar) {
    return new Promise(function (ok, no) {
      var x = new XMLHttpRequest(); x.open("PUT", r.upload_url, true); x.setRequestHeader("Content-Type", r.content_type);
      x.upload.onprogress = function (e) { if (bar && e.lengthComputable) bar.style.width = Math.round(e.loaded / e.total * 100) + "%"; };
      x.onload = function () { x.status < 300 ? ok(r.path) : no(new Error("Upload failed. Try again.")); };
      x.onerror = function () { no(new Error("Upload failed. Check your connection.")); };
      x.send(f);
    });
  }
  function plQ(id, attr) { return document.querySelector("[" + attr + '="' + id + '"]'); }
  // Change an artist track's cover or audio file from admin.
  $("sv-playlist").addEventListener("change", function (e) {
    var cov = e.target.getAttribute("data-plcov"), fil = e.target.getAttribute("data-plfile"), id = cov || fil;
    if (!id || !pl) return;
    var f = e.target.files[0]; if (!f) return;
    var st = plQ(id, "data-plst"), bar = plQ(id, "data-plbar"), ext = (f.name.split(".").pop() || "").toLowerCase();
    if (cov) {
      if (["jpg", "jpeg", "png", "webp"].indexOf(ext) < 0) { st.textContent = "Use a JPG, PNG or WebP."; return; }
      if (f.size > 5 * 1048576) { st.textContent = "Cover is over 5 MB. Use a smaller image."; return; }
    } else {
      if (["mp3", "wav", "m4a"].indexOf(ext) < 0) { st.textContent = "Use an MP3, WAV or M4A."; return; }
      if (f.size > 50 * 1048576) { st.textContent = "Over 50 MB. Export it as a 320 kbps MP3 and it will fit."; return; }
    }
    st.textContent = "Uploading...";
    req(PLF, cov ? { a: "upload-url", show: pl.id, ext: ext, kind: "art" } : { a: "upload-url", show: pl.id, ext: ext })
      .then(function (r) { return plPut(r, f, bar); })
      .then(function (path) { return req(PLF, cov ? { a: "track-art", show: pl.id, id: id, art_path: path } : { a: "track-file", show: pl.id, id: id, path: path }); })
      .then(function (r) { pl.artist_tracks = r.artist_tracks; plDraw(); say("plMsg", cov ? "New cover saved." : "File replaced. The show page picks it up within about 5 minutes."); })
      .catch(function (x) { st.textContent = x.message; });
  });
  function plUpload() {
    var inp = $("plFile"), f = inp.files[0]; if (!f) return;
    var st = $("plSt"), bar = $("plBar"), ext = (f.name.split(".").pop() || "").toLowerCase();
    if (["mp3", "wav", "m4a"].indexOf(ext) < 0) { st.textContent = "Use an MP3, WAV or M4A."; return; }
    if (f.size > 50 * 1048576) { st.textContent = "Over 50 MB. Export it as a 320 kbps MP3 and it will fit."; return; }
    plKeep(); st.textContent = "Uploading...";
    req(PLF, { a: "upload-url", show: pl.id, ext: ext }).then(function (r) { return plPut(r, f, bar);
    }).then(function (path) {
      pl.tracks.push({ path: path, title: f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").slice(0, 80), artist: "" });
      plDraw(); say("plMsg", "Added. Check the title, then Save playlist.");
    }).catch(function (e) { st.textContent = e.message; });
  }
  $("sv-playlist").addEventListener("click", function (e) {
    var m = e.target.closest("[data-plmode]"), rm = e.target.closest("[data-plrm]"), arm = e.target.closest("[data-plarm]"), sv = e.target.closest("[data-plsave]");
    if (sv && pl) {
      var card = sv.closest(".plcard"), tid = sv.getAttribute("data-plsave");
      sv.disabled = true; say("plMsg", "Saving...");
      req(PLF, { a: "track-edit", show: pl.id, id: tid, title: card.querySelector("[data-pltitle]").value.trim(), artist: card.querySelector("[data-plartist]").value.trim(), free_download: card.querySelector("[data-plfree]").checked })
        .then(function (r) { pl.artist_tracks = r.artist_tracks; plDraw(); say("plMsg", "Saved. The show page picks it up within about 5 minutes."); })
        .catch(function (x) { sv.disabled = false; say("plMsg", x.message); });
      return;
    }
    if (m && pl) { plKeep(); pl.mode = m.getAttribute("data-plmode"); plDraw(); say("plMsg", "Hit Save playlist to make it live."); }
    else if (rm && pl) { plKeep(); pl.tracks.splice(+rm.getAttribute("data-plrm"), 1); plDraw(); say("plMsg", "Hit Save playlist to make it live."); }
    else if (arm && pl) {
      if (!Staff.sure(arm, "This artist's track comes out of the playlist and is deleted.")) return;
      arm.disabled = true;
      req(PLF, { a: "artist-remove", show: pl.id, id: arm.getAttribute("data-plarm") }).then(function (r) { pl.artist_tracks = r.artist_tracks; plDraw(); say("plMsg", "Removed."); })
        .catch(function (x) { arm.disabled = false; say("plMsg", x.message); });
    }
  });
  $("plSave").addEventListener("click", function () {
    if (!pl) return; plKeep(); say("plMsg", "Saving...");
    req(PLF, { a: "save", show: pl.id, mode: pl.mode, tracks: pl.tracks }).then(function (r) { pl.mode = r.mode; pl.tracks = r.tracks; plDraw(); say("plMsg", "Saved. The show page picks it up within about 5 minutes."); })
      .catch(function (x) { say("plMsg", x.message); });
  });

  $("af").addEventListener("submit", function (e) {
    e.preventDefault(); say("amsg", "Saving...");
    var body = { a: "create", e: cur.event.slug, name: $("aname").value.trim(), spots: Number($("aspots").value) || 0,
      full_name: $("artfull").value.trim(), email: $("artemail").value.trim().toLowerCase(), phone: $("artphone").value.trim() };
    var m2 = { full_name: $("art2full").value.trim(), email: $("art2email").value.trim().toLowerCase(), phone: $("art2phone").value.trim() };
    var duo = !!(m2.full_name || m2.email || m2.phone);
    if (duo && !(body.full_name && body.email && body.phone)) { say("amsg", "For a duo, fill in the first person's name, email and phone too."); return; }
    (pre = {}, req)(ART, body).then(function (r) {
      return addToLineup(body.name).then(function (lu) { r.lineup = lu; return r; });
    }).then(function (r) {
      // Duo: add the second person to the act right after it's created.
      if (!duo) return r;
      return (pre = {}, req)(ART, { a: "member_add", id: r.id, full_name: m2.full_name, email: m2.email, phone: m2.phone })
        .then(function (j) { r.member = j.pass_sent ? "Second person's pass sent to " + m2.email + "." : "Second person added, but their pass email didn't go out."; return r; })
        .catch(function (x) { r.member = "Second person wasn't added: " + x.message + " Use Add a member on the artist."; return r; });
    }).then(function (r) {
      ["aname", "artfull", "artemail", "artphone", "art2full", "art2email", "art2phone"].forEach(function (id) { $(id).value = ""; }); $("aspots").value = "2";
      var lead = r.pass_sent === true ? "Pass sent to " + body.email + ". Link copied too, in case you want to text it."
        : r.pass_sent === false ? "Invite made, but the pass email didn't go out. Use Resend on the Door List. Link copied."
        : "Invite made and link copied. Text it to the artist.";
      if (r.member) lead += " " + r.member;
      if (r.lineup) lead += r.lineup;
      (navigator.clipboard ? navigator.clipboard.writeText(r.link) : Promise.reject()).then(function () { say("amsg", lead); }).catch(function () { say("amsg", lead.replace(/ ?Link copied[^.]*\./, "") + " Link: " + r.link); });
      artists();
      setTimeout(function () { $("addArtist").open = false; }, 4000);
    }).catch(function (err) { say("amsg", err.message); });
  });
  $("artists").addEventListener("click", function (e) {
    var c = e.target.closest("[data-copy]"), sp = e.target.closest("[data-spots]"), rv = e.target.closest("[data-revoke]"), hd = e.target.closest("[data-hide]");
    var fx = e.target.closest("[data-fans]"), ma = e.target.closest("[data-madd]"), mr = e.target.closest("[data-mrm]");
    if (ma) {
      // Duo/group: another person under the same artist name, with their own pass and link to the same page.
      var box = ma.closest(".aedit");
      if (box.querySelector(".mform")) { box.querySelector(".mform").remove(); return; }
      box.insertAdjacentHTML("beforeend", '<form class="form mform" data-act="' + esc(ma.getAttribute("data-madd")) + '" data-name="' + esc(ma.getAttribute("data-name")) + '"><p class="ui-note">Another person in ' + esc(ma.getAttribute("data-name")) + '. They get their own pass and link to the same artist page.</p>' +
        '<label class="ui-fl">Full name<input class="ui-field" name="full" maxlength="80" placeholder="First and last name"></label><label class="ui-fl">Phone<input class="ui-field" name="phone" type="tel" maxlength="20"></label>' +
        '<label class="ui-fl">Email<input class="ui-field" name="email" type="email" maxlength="254" placeholder="Their pass goes here"></label><button type="submit" class="ui-go">Add member</button><p class="ui-note mmsg" role="status"></p></form>');
      box.querySelector(".mform input").focus();
      return;
    }
    if (mr) {
      if (!Staff.sure(mr, mr.getAttribute("data-name") + " comes off this act and their artist pass stops working.")) return;
      (pre = {}, req)(ART, { a: "member_remove", id: mr.getAttribute("data-act"), member_id: mr.getAttribute("data-mrm") }).then(artists).catch(function (err) { Staff.toast(err.message); });
      return;
    }
    if (fx) { dlCsv(DLS[fx.getAttribute("data-fans")] || [], fx.getAttribute("data-name")); return; }
    if (hd) { hd.disabled = true; (pre = {}, req)(ART, { a: "update", id: hd.getAttribute("data-hide"), profile_hidden: !!hd.getAttribute("data-h") }).then(artists).catch(function (err) { Staff.toast(err.message); }); }
    if (c) { Staff.copy(c.getAttribute("data-copy"), c); }
    if (sp) { sp.disabled = true; (pre = {}, req)(ART, { a: "update", id: sp.getAttribute("data-spots"), spots: Number(sp.getAttribute("data-n")) }).then(artists).catch(function (err) { Staff.toast(err.message); }); }
    if (rv) {
      if (!Staff.sure(rv, rv.getAttribute("data-name") + "'s link stops working, and their artist pass and every guest ticket they added are cancelled.")) return;
      (pre = {}, req)(ART, { a: "revoke", id: rv.getAttribute("data-revoke") }).then(artists).catch(function (err) { Staff.toast(err.message); });
    }
  });

  $("artists").addEventListener("submit", function (e) {
    var f = e.target.closest(".mform"); if (!f) return;
    e.preventDefault();
    var full = f.full.value.trim(), phone = f.phone.value.trim(), email = f.email.value.trim().toLowerCase(), m = f.querySelector(".mmsg"), act = f.getAttribute("data-name");
    if (full.split(/\s+/).length < 2) { m.textContent = "Enter their first and last name."; return; }
    if (!phone || !/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) { m.textContent = "Add their phone and a real email."; return; }
    f.querySelector("button").disabled = true; m.textContent = "Adding...";
    (pre = {}, req)(ART, { a: "member_add", id: f.getAttribute("data-act"), full_name: full, phone: phone, email: email })
      .then(function (j) { Staff.toast(full + " is on " + act + "'s pass." + (j.pass_sent ? " Their pass was emailed." : " The pass email didn't send. Copy their link and text it.")); artists(); })
      .catch(function (err) { f.querySelector("button").disabled = false; m.textContent = err.message; });
  });

  // ---------- promo codes ----------
  function codes() {
    var p = lastSales ? Promise.resolve(lastSales) : sales();
    $("ptable").innerHTML = '<div class="ui-row"><span><small>Loading...</small></span></div>';
    p.then(function (d) {
      if (!d) return;
      var link = function (c) { return cur.event.page_url + (cur.event.page_url.indexOf("?") < 0 ? "?" : "&") + "code=" + encodeURIComponent(c); };
      $("ptable").innerHTML = d.promos.length ? d.promos.map(function (c) {
        return '<div class="ui-row pc' + (c.active ? "" : " off") + '"><span><b>' + esc(c.code) + (c.active ? "" : " · off") + "</b><small>" + (c.label ? esc(c.label) + " · " : "") + num(c.tickets) + (c.tickets === 1 ? " ticket" : " tickets") + " in " + num(c.orders) + (c.orders === 1 ? " order" : " orders") + " · " + (c.discount_cents ? usd(c.discount_cents) + " off" : "tracking only") + (c.max_uses ? " · limit " + num(c.max_uses) : "") + "</small></span>" +
          '<span class="pc-acts">' + (c.active ? '<button type="button" class="ui-sm" data-copy="' + esc(link(c.code)) + '">Copy link</button>' : "") +
          '<button type="button" class="ui-sm" data-ptog="' + esc(c.code) + '">' + (c.active ? "Turn off" : "Turn on") + "</button></span></div>";
      }).join("") : '<div class="ui-row"><span><small>No codes yet.</small></span></div>';
    });
  }
  $("ptable").addEventListener("click", function (e) {
    var tg = e.target.closest("[data-ptog]");
    if (tg) {
      var c = ((lastSales || {}).promos || []).filter(function (x) { return x.code === tg.getAttribute("data-ptog"); })[0]; if (!c) return;
      if (c.active && !Staff.sure(tg, "Code " + c.code + " stops working at checkout now. Its sales stay counted.")) return;
      tg.disabled = true;
      door("promo", { code: c.code, label: c.label || "", discount_dollars: (c.discount_cents || 0) / 100, max_uses: c.max_uses || null, active: !c.active })
        .then(function () { lastSales = null; pre = {}; codes(); Staff.toast(c.active ? "Code turned off." : "Code turned on."); })
        .catch(function (err) { tg.disabled = false; Staff.toast(err.message); });
      return;
    }
    var b = e.target.closest("[data-copy]"); if (!b) return;
    var t = b.getAttribute("data-copy");
    Staff.copy(t, b);
  });
  $("promof").addEventListener("submit", function (e) {
    e.preventDefault(); say("pmsg", "Saving...");
    door("promo", { code: $("pcode").value, label: $("plabel").value, discount_dollars: $("poff").value, max_uses: $("pmax").value || null }).then(function () {
      say("pmsg", "Saved. Use Copy link to share it."); $("pcode").value = ""; $("plabel").value = ""; $("poff").value = "0"; $("pmax").value = ""; lastSales = null; pre = {}; codes();
    }).catch(function (err) { say("pmsg", err.message); });
  });

  // ---------- images: flyers + link preview ----------
  function imgSlot(label, url, kind, night, fallback) {
    return '<div class="slot"><div class="sl mono">' + esc(label) + "</div>" +
      (url || fallback ? '<a href="' + esc(url || fallback) + '" target="_blank" rel="noopener"><img src="' + esc(url || fallback) + '" alt=""></a>' : '<div class="noimg">No image yet</div>') +
      (fallback && !url ? '<div class="fine">Using the built-in image</div>' : "") +
      '<label class="ui-sm up">Upload<input type="file" accept="image/*" data-up="' + kind + '" data-night="' + esc(night || "") + '" hidden></label>' +
      (url ? '<button type="button" class="ui-sm" data-clear="' + kind + '" data-night="' + esc(night || "") + '">' + (fallback ? "Back to built-in" : "Remove") + "</button>" : "") +
      '<div class="msg"></div></div>';
  }
  function drawImages() {
    $("flyers").innerHTML = cur.nights.map(function (n) { return imgSlot(n.label + " flyer", n.flyer_url, "flyer", n.id); }).join("");
    $("shareBox").innerHTML = imgSlot("Link preview", cur.event.share_url, "share", "", cur.event.slug === "underground" ? cur.share_default : null);
  }
  // Shrink on the phone before upload: flyers up to 1600 px tall, previews 1200 px wide, as JPEG.
  function shrink(file, kind) {
    return new Promise(function (ok, no) {
      var img = new Image(), u = URL.createObjectURL(file);
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight, k = kind === "share" ? Math.min(1, 1200 / w) : Math.min(1, 1600 / Math.max(w, h));
        var c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k);
        var x = c.getContext("2d"); x.fillStyle = "#000"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(u); c.toBlob(function (b) { b ? ok(b) : no(new Error("Couldn't read that image.")); }, "image/jpeg", 0.88);
      };
      img.onerror = function () { no(new Error("That file isn't an image this browser can read. Try a JPG or PNG.")); };
      img.src = u;
    });
  }
  function putFile(url, blob, type) {
    return new Promise(function (ok, no) {
      var x = new XMLHttpRequest(); x.open("PUT", url, true); x.setRequestHeader("Content-Type", type);
      x.onload = function () { x.status < 300 ? ok() : no(new Error("Upload failed (" + x.status + ")")); };
      x.onerror = function () { no(new Error("Upload failed. Check the connection.")); };
      x.send(blob);
    });
  }
  $("sv-images").addEventListener("change", function (e) {
    var inp = e.target.closest("[data-up]"); if (!inp || !inp.files[0]) return;
    var kind = inp.getAttribute("data-up"), night = inp.getAttribute("data-night") || null, msg = inp.closest(".slot").querySelector(".msg");
    msg.textContent = "Uploading...";
    shrink(inp.files[0], kind).then(function (blob) {
      return call("media-url", { e: cur.event.slug, kind: kind, night: night }).then(function (r) {
        return putFile(r.url, blob, "image/jpeg").then(function () { return call("media-save", { e: cur.event.slug, kind: kind, night: night, path: r.path }); });
      });
    }).then(function (r) {
      if (kind === "share") cur.event.share_url = r.url; else cur.nights.forEach(function (n) { if (n.id === night) n.flyer_url = r.url; });
      drawImages();
    }).catch(function (err) { msg.textContent = err.message; });
  });
  $("sv-images").addEventListener("click", function (e) {
    var b = e.target.closest("[data-clear]"); if (!b) return;
    var kind = b.getAttribute("data-clear"), night = b.getAttribute("data-night") || null;
    if (!Staff.sure(b, kind === "share" ? "The link preview goes back to the built-in image." : "This flyer comes off the ticket page.")) return;
    call("media-save", { e: cur.event.slug, kind: kind, night: night, path: null }).then(function () {
      if (kind === "share") cur.event.share_url = null; else cur.nights.forEach(function (n) { if (n.id === night) n.flyer_url = null; });
      drawImages();
    }).catch(function (err) { Staff.toast(err.message); });
  });

  // ---------- details: the show's basics + door PIN ----------
  function drawDetails() {
    var e = cur.base || {}, v = function (x) { return esc(x || ""); };
    var dt = function (s) { return s ? new Date(new Date(s).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ""; };
    var secret = cur.event.secret;
    $("detailsForm").innerHTML = '<form class="form" id="df" novalidate>' +
      (secret ? '<div class="banner"><div><b>Secret location.</b> ' + (cur.event.address_live ? "The address is live on tickets now." : "The address goes out automatically " + esc(fmt(cur.event.reveal_at)) + ", by email to every ticket holder.") + "</div></div>" : "") +
      '<label class="ui-fl">Name</label><input class="ui-field" type="text" name="name" value="' + v(e.name || cur.event.name) + '">' +
      '<label class="ui-fl">Type</label><select class="ui-field" name="kind">' + ["show", "popup", "drop", "other"].map(function (k) { return '<option value="' + k + '"' + ((e.kind || "show") === k ? " selected" : "") + ">" + ({ show: "Show", popup: "Pop-up", drop: "Drop", other: "Other" })[k] + "</option>"; }).join("") + "</select>" +
      (secret ? "" : '<label class="ui-fl">Venue</label><input class="ui-field" type="text" name="venue" value="' + v(e.venue) + '"><label class="ui-fl">Address</label><input class="ui-field" type="text" name="address" value="' + v(e.address) + '">') +
      '<label class="ui-fl">City</label><input class="ui-field" type="text" name="city" value="' + v(e.city) + '">' +
      '<label class="ui-fl">Starts</label><input class="ui-field" type="datetime-local" name="starts_at" value="' + dt(e.starts_at) + '">' +
      '<label class="ui-fl">Ends</label><input class="ui-field" type="datetime-local" name="ends_at" value="' + dt(e.ends_at) + '">' +
      (cur.ticketed ? "" : '<label class="ui-fl">Tickets / info link</label><input class="ui-field" type="url" name="ticket_url" value="' + v(e.ticket_url) + '">') +
      '<input type="hidden" name="stickers" value="' + (Number(e.stickers) || 0) + '">' +
      '<label class="ui-fl">Details</label><textarea class="ui-field" name="description" rows="4" maxlength="2000">' + v(e.description) + "</textarea>" +
      '<button type="submit" class="ui-go">Save details</button><div class="msg" id="dmsg" role="status"></div>' +
      '<p class="ui-lab">' + (e.is_active === false ? "This show is switched off" : "Switch the show off") + '</p><p class="ui-note">' + (e.is_active === false ? "It's off the public shows list. Switch it back on to list it again." : "Takes it off the public shows list and stops sticker check-ins. It doesn't stop ticket sales (turn those off on Sales) and sold tickets still scan at the door.") + "</p>" +
      '<button type="button" class="ui-sm' + (e.is_active === false ? "" : " danger") + '" id="dToggle">' + (e.is_active === false ? "Switch show on" : "Switch show off") + "</button></form>";
    $("pinf").hidden = !cur.ticketed;
  }
  $("detailsForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var f = ev.target, body = { slug: cur.event.slug };
    [].forEach.call(f.querySelectorAll("[name]"), function (i) { body[i.name] = i.type === "datetime-local" ? (i.value ? new Date(i.value).toISOString() : null) : i.value.trim(); });
    // A secret-location show keeps its venue and address off the public record.
    if (cur.event.secret) { body.venue = cur.base.venue; body.address = cur.base.address; }
    if (cur.ticketed) body.ticket_url = cur.base.ticket_url || null;
    body.is_active = cur.base.is_active !== false; body.is_public = cur.base.is_public !== false;
    say("dmsg", "Saving...");
    call("event", body).then(function () { return reload(); }).then(function () { say("dmsg", "Saved."); }).catch(function (err) { say("dmsg", err.message); });
  });
  $("detailsForm").addEventListener("click", function (ev) {
    var tb = ev.target.closest("#dToggle"); if (!tb) return;
    var on = cur.base.is_active === false;
    if (!on && !Staff.sure(tb, "The show comes off the public shows list now. Ticket sales and sold tickets aren't changed.")) return;
    call("event-toggle", { slug: cur.event.slug, is_active: on }).then(function () { return reload(); }).then(drawDetails).catch(function (err) { Staff.toast(err.message); });
  });
  $("pinf").addEventListener("submit", function (e) {
    e.preventDefault(); say("pinmsg", "Saving...");
    door("settings", { pin: $("newpin").value }).then(function () { $("newpin").value = ""; say("pinmsg", "PIN saved. Give it to your door staff."); }).catch(function (err) { say("pinmsg", err.message); });
  });
  function reload() { return call("overview").then(function (d) { paint(d); if (cur) cur.base = d.events.filter(function (x) { return x.slug === cur.event.slug; })[0] || cur.base; }); }

  // ================= TRACKS =================
  function qrBlock(t, events) {
    if (!t.qr_code) return "";
    var svg = FN + "?a=qr.svg&c=" + encodeURIComponent(t.qr_code);
    var opts = (events || []).filter(function (e) { return e.is_active; }).map(function (e) { return '<option value="' + esc(e.slug) + '">' + esc(e.name) + "</option>"; }).join("");
    return '<div class="qr"><img alt="QR code" data-svg="' + esc(svg) + '"><div><div class="mono">' + esc(t.qr_url) + "</div>" +
      '<div class="when">' + num(t.scans.view) + " views · " + num(t.scans.unlocked) + " unlocks</div>" +
      '<a class="ui-sm" href="' + esc(svg) + '" download="' + esc(t.slug) + '-qr.svg" data-dl>Download QR</a></div></div>' +
      (opts ? '<div class="showqr"><label class="ui-fl">Stickers for a show</label><div class="row2"><select class="ui-field">' + opts + "</select>" +
        '<button type="button" class="ui-sm" data-showqr="' + esc(t.qr_code) + '" data-slug="' + esc(t.slug) + '">Download show QR</button></div>' +
        '<div class="fine">Each show gets its own code, so scans and signups count for that show.</div></div>' : "");
  }
  function trackTools(t) {
    return '<div class="tools">' +
      (t.is_current ? "" : '<button type="button" class="ui-sm" data-act="track-update" data-slug="' + esc(t.slug) + '" data-set=\'{"is_current":true}\'>Make welcome track</button>') +
      '<button type="button" class="ui-sm" data-act="track-update" data-slug="' + esc(t.slug) + '" data-set=\'{"qr_active":' + (t.qr_active ? "false" : "true") + '}\'>' + (t.qr_active ? "Switch QR off" : "Switch QR on") + "</button>" +
      '<details class="add"><summary class="ui-sm">Edit</summary><form class="form" data-edit-track="' + esc(t.slug) + '">' +
      '<label class="ui-fl">Title</label><input class="ui-field" type="text" name="title" value="' + esc(t.title) + '">' +
      '<label class="ui-fl">Artist</label><input class="ui-field" type="text" name="artist" value="' + esc(t.artist || "") + '">' +
      '<label class="ui-fl">One line</label><input class="ui-field" type="text" name="description" value="' + esc(t.description || "") + '">' +
      '<button type="submit" class="ui-go">Save</button><div class="msg" role="status"></div></form></details></div>';
  }
  $("tracks").addEventListener("click", function (e) {
    var b = e.target.closest("[data-showqr]");
    if (b) {
      var show = b.parentNode.querySelector("select").value, code = b.getAttribute("data-showqr"); b.disabled = true;
      fetch(FN + "?a=qr.svg&c=" + encodeURIComponent(code) + "&e=" + encodeURIComponent(show), { headers: { "x-admin-token": tok } })
        .then(function (r) { return r.blob(); }).then(function (bl) { var a = document.createElement("a"); a.href = URL.createObjectURL(bl); a.download = b.getAttribute("data-slug") + "--" + show + "-qr.svg"; document.body.appendChild(a); a.click(); a.remove(); b.disabled = false; })
        .catch(function () { b.disabled = false; });
      return;
    }
    var act = e.target.closest("[data-act]"); if (!act) return;
    var body = JSON.parse(act.getAttribute("data-set")); body.slug = act.getAttribute("data-slug"); act.disabled = true;
    call(act.getAttribute("data-act"), body).then(reload).catch(function (err) { act.disabled = false; Staff.toast(err.message); });
  });
  $("tracks").addEventListener("submit", function (e) {
    var f = e.target.closest("form[data-edit-track]"); if (!f) return;
    e.preventDefault();
    var m = f.querySelector(".msg"), body = { slug: f.getAttribute("data-edit-track") };
    [].forEach.call(f.querySelectorAll("[name]"), function (i) { body[i.name] = i.value.trim(); });
    m.textContent = "Saving..."; call("track-update", body).then(reload).catch(function (err) { m.textContent = err.message; });
  });
  function upload(slug, kind, file, onPct) {
    return call("upload-url", { slug: slug, kind: kind, filename: file.name }).then(function (r) {
      return new Promise(function (res, rej) {
        var x = new XMLHttpRequest(); x.open("PUT", r.url, true);
        x.setRequestHeader("Content-Type", file.type || "application/octet-stream");
        x.upload.onprogress = function (e) { if (e.lengthComputable) onPct(e.loaded / e.total); };
        x.onload = function () { x.status < 300 ? res(r.path) : rej(new Error("Upload failed (" + x.status + ")")); };
        x.onerror = function () { rej(new Error("Upload failed. Check the connection.")); };
        x.send(file);
      });
    });
  }
  $("tf").addEventListener("submit", function (e) {
    e.preventDefault();
    var title = $("t_title").value.trim(), artist = $("t_artist").value.trim();
    var src = function (k) { return { file: $("t_" + k).files[0] || null, link: $("t_" + k + "_link").value.trim() || null }; };
    var audio = src("audio"), wav = src("wav"), cover = src("cover");
    if (!title) return say("tmsg", "Add a title.");
    if (!audio.file && !audio.link) return say("tmsg", "Add the streaming file (pick a file or paste a link).");
    if (audio.file && (/\.(wav|aif|aiff|flac)$/i.test(audio.file.name) || audio.file.size > 20 * 1048576)) return say("tmsg", "The streaming file should be an mp3 or m4a under 20 MB. Put the WAV in the WAV slot.");
    if (cover.file && cover.file.size > 3 * 1048576) return say("tmsg", "That cover is over 3 MB. Export it as a JPG around 1400 px.");
    if (wav.file && wav.file.size > 50 * 1048576) return say("tmsg", "That WAV is over 50 MB. Use a 16-bit version.");
    var slug = (artist + " " + title).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
    $("t_go").disabled = true;
    var bar = document.createElement("div"); bar.className = "bar"; bar.innerHTML = "<i></i>"; $("tmsg").textContent = ""; $("tmsg").appendChild(bar);
    var note = document.createElement("div"); $("tmsg").appendChild(note);
    var i = bar.firstChild, paths = {};
    var steps = [["audio", audio], ["wav", wav], ["cover", cover]].filter(function (s) { return s[1].file || s[1].link; });
    var n = 0;
    steps.reduce(function (p, s) {
      return p.then(function () {
        var label = { audio: "streaming file", wav: "WAV", cover: "cover" }[s[0]];
        if (s[1].file) { note.textContent = "Uploading the " + label + "..."; return upload(slug, s[0], s[1].file, function (pct) { i.style.width = Math.round(100 * (n + pct) / steps.length) + "%"; }).then(function (path) { paths[s[0]] = path; n++; }); }
        note.textContent = "Pulling the " + label + " from the link (big files take a minute)...";
        return call("import-link", { slug: slug, kind: s[0], url: s[1].link }).then(function (r) { paths[s[0]] = r.path; n++; i.style.width = Math.round(100 * n / steps.length) + "%"; })
          .catch(function (err) { throw new Error("The " + label + " link: " + err.message); });
      });
    }, Promise.resolve()).then(function () {
      note.textContent = "Saving...";
      return call("track", { slug: slug, title: title, artist: artist || null, description: $("t_desc").value.trim() || null,
        audio_path: paths.audio, download_path: paths.wav || null, artwork_path: paths.cover || null, is_current: $("t_current").checked });
    }).then(function (r) {
      say("tmsg", "Added. Its QR code: " + r.qr_url); $("tf").reset(); $("t_go").disabled = false; $("addTrack").open = false;
      return reload();
    }).catch(function (err) { say("tmsg", err.message); $("t_go").disabled = false; });
  });

  // ================= paint everything from the overview =================
  function paint(d) {
    data = d; paintShows(d);
    window.StaffMore.setShows((d.events || []).filter(function (e) { return e.slug !== "underground"; }).map(function (e) { return { slug: e.slug, name: e.name }; }));
    $("tracks").innerHTML = d.tracks.length ? d.tracks.map(function (t) {
      return '<article class="card' + (t.qr_active ? "" : " off") + '"><span class="chips">' + (t.is_current ? '<span class="chip">Welcome track</span>' : "") + (t.qr_active ? "" : '<span class="chip alt">QR off</span>') + "</span>" +
        "<h3>" + esc(t.title) + "</h3>" + (t.artist ? '<div class="by">' + esc(t.artist) + "</div>" : "") + qrBlock(t, d.events) + trackTools(t) + "</article>";
    }).join("") : '<div class="empty">No tracks yet. Add one below.</div>';
    [].forEach.call($("tracks").querySelectorAll("img[data-svg]"), function (img) {
      fetch(img.getAttribute("data-svg"), { headers: { "x-admin-token": tok } }).then(function (r) { return r.blob(); }).then(function (b) {
        var u = URL.createObjectURL(b); img.src = u; var a = img.parentNode.querySelector("[data-dl]"); if (a) a.href = u;
      }).catch(function () {});
    });
    $("atable").querySelector("tbody").innerHTML = d.artists.length ? d.artists.map(function (a) { return "<tr><td>" + esc(a.artist) + '</td><td class="num">' + a.tracks + '</td><td class="num">' + num(a.view) + '</td><td class="num">' + num(a.unlocked) + "</td></tr>"; }).join("") : '<tr><td colspan="4">Nothing yet.</td></tr>';
    $("etable").querySelector("tbody").innerHTML = d.events.length ? d.events.map(function (e) {
      var rate = e.stickers ? Math.round(100 * e.scans.view / e.stickers) + "%" : "–";
      return "<tr><td>" + esc(e.name) + '</td><td class="num">' + num(e.stickers) + '</td><td class="num">' + num(e.scans.view) + '</td><td class="num">' + num(e.scans.unlocked) + '</td><td class="num">' + num(e.scans.joined) + '</td><td class="num">' + rate + "</td></tr>";
    }).join("") : '<tr><td colspan="6">No shows yet.</td></tr>';
    $("ttable").querySelector("tbody").innerHTML = d.tracks.length ? d.tracks.map(function (t) { return "<tr><td>" + esc(t.title) + (t.artist ? " · " + esc(t.artist) : "") + '</td><td class="num">' + num(t.scans.view) + '</td><td class="num">' + num(t.scans.unlocked) + '</td><td class="num">' + num(t.scans.already) + "</td></tr>"; }).join("") : '<tr><td colspan="4">Nothing yet.</td></tr>';
  }

  // ================= MEMBER LIST (CSV) =================
  $("csv").addEventListener("click", function () {
    call("members.csv", null, true).then(function (r) { return r.blob(); }).then(function (b) { var a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = "members.csv"; document.body.appendChild(a); a.click(); a.remove(); });
  });

  // ================= STAFF =================
  function loadStaff() {
    call("admins").then(function (r) {
      var me = ""; try { me = (localStorage.getItem("stack_admin_email") || "").toLowerCase(); } catch (e) {}
      $("staff").innerHTML = r.emails.map(function (e) { return "<li><span>" + esc(e) + (e === me ? ' <span class="chip alt">you</span>' : "") + "</span>" + (e === me ? "" : '<button type="button" data-rm="' + esc(e) + '">Remove</button>') + "</li>"; }).join("");
    }).catch(function () {});
  }
  $("sf").addEventListener("submit", function (e) { e.preventDefault(); call("admin-add", { email: $("s_email").value.trim() }).then(function () { $("s_email").value = ""; say("smsg", "Added. Tell them to join on the homepage with that email, then sign in at /admin."); loadStaff(); }).catch(function (err) { say("smsg", err.message); }); });
  $("staff").addEventListener("click", function (e) { var b = e.target.closest("[data-rm]"); if (!b) return; if (!Staff.sure(b, b.getAttribute("data-rm") + " is removed from staff and signed out right away.")) return; call("admin-remove", { email: b.getAttribute("data-rm") }).then(loadStaff).catch(function (err) { say("smsg", err.message); }); });

  // ---------- add a plain show / pop-up ----------
  $("ef").addEventListener("submit", function (e) {
    e.preventDefault(); say("emsg", "Saving...");
    var v = function (id) { return $(id).value.trim() || null; }, local = function (id) { var x = $(id).value; return x ? new Date(x).toISOString() : null; };
    call("event", { name: v("e_name"), kind: $("e_kind").value, venue: v("e_venue"), city: v("e_city"), address: v("e_address"), starts_at: local("e_start"), ends_at: local("e_end"),
      ticket_url: v("e_ticket"), stickers: Number($("e_stickers").value) || 0, description: v("e_desc") })
      .then(function (r) { say("emsg", "Saved. Show link: " + r.show_url); $("ef").reset(); $("addShow").open = false; return reload(); })
      .catch(function (err) { say("emsg", err.message); });
  });

  // ---------- boot ----------
  // Handoff from the People page: open a show on the right tab, search for someone, or prefill Add a guest.
  // Passed in sessionStorage, so no names, emails or phones ever sit in the address bar.
  function handoff() {
    var g = null; try { g = JSON.parse(sessionStorage.getItem("staff_go") || "null"); sessionStorage.removeItem("staff_go"); } catch (e) {}
    if (!g || !g.show) return;
    from = "tonight";
    openShow(g.show, false, g.tab || "sales").then(function () {
      if (g.q && $("gsearch")) { $("gsearch").value = g.q; drawList(); }
      if (g.prefill && $("gf")) {
        $("gf").hidden = false; $("gadd").textContent = "Close";
        if (g.prefill.name) $("gname").value = g.prefill.name;
        if (g.prefill.email) $("gemail").value = g.prefill.email;
        if (g.prefill.phone) $("gphone").value = g.prefill.phone;
        $("gf").scrollIntoView({ block: "start" });
      }
    });
  }
  function boot() {
    // Wake the door and artist services while the overview loads, so the first tab click isn't a cold start.
    fetch(DOOR + "?a=ping").catch(function () {}); fetch(BASE + "artist?a=ping").catch(function () {});
    call("overview").then(function (d) {
      $("login").hidden = true; $("app").hidden = false;
      try { $("whoLine").textContent = "Signed in as " + (localStorage.getItem("stack_admin_email") || "staff") + "."; } catch (e) {}
      paint(d); tonight(); route(); loadNeeds(); handoff();
    }).catch(function (err) {
      if (err.status === 401) signedOut(); else { $("login").hidden = false; say("lmsg", err.message); }
    });
  }
  S.pageview("/admin");
  // One-tap sign in from the code email: #login=<id>.<secret>. Used once, then wiped from the address bar.
  var tap = /^#login=([0-9a-f-]{36}\.[0-9a-f]{36})$/.exec(location.hash);
  if (tap) {
    try { history.replaceState(null, "", location.pathname); } catch (e) {}
    $("login").hidden = false; say("lmsg", "Signing you in...");
    call("redeem", { t: tap[1] }).then(function (r) { tok = r.token; try { localStorage.setItem(AKEY, tok); localStorage.setItem("stack_admin_email", r.email || ""); } catch (x) {} boot(); })
      .catch(function (err) { if (tok) boot(); else say("lmsg", err.message); });
  } else if (tok) boot(); else $("login").hidden = false;
})();
