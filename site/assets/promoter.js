/* Subduction for promoters. Rule: one screen, one job, one big button, plain words, phone first.
   Screens: sign in -> home checklist -> brand kit -> the 5 show questions -> show art -> get paid -> send to Subduction. */
(function () {
  var C = window.STACK || {}, FN = (C.supabaseUrl || "") + "/functions/v1/promoter", CONNECT = (C.supabaseUrl || "") + "/functions/v1/connect";
  var app = document.getElementById("app");
  if (window.Stack) Stack.pageview("/promoter");
  var KEY = "stack_admin", tok = ""; try { tok = localStorage.getItem(KEY) || ""; } catch (e) {}
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var me = null, coId = "", draft = null, warns = {}, flash = "";

  function api(url, body) {
    return fetch(url, { method: body ? "POST" : "GET", headers: Object.assign({ "x-admin-token": tok }, body ? { "Content-Type": "application/json" } : {}), body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().then(function (j) { if (r.status === 403 && j.no_crew) { noCrew(); return new Promise(function () {}); } if (r.status === 401 && tok) { signOut(); throw new Error("Please sign in again."); } if (!r.ok) throw new Error(j.error || "Something went wrong. Try again."); return j; }); });
  }
  var call = function (a, body) { return api(FN, Object.assign({ a: a }, body || {})); };
  // Signed in, but no promoter crew yet (a fan, a buyer, or someone who signed in on My account): open one right here.
  function noCrew() {
    app.innerHTML = top() + "<h1>Open your promoter account</h1><p class=lead>You're signed in. One tap opens your account and your first show.</p>" +
      '<button class=btn type=button id=startco>Open my promoter account</button><p class=msg role=status></p><p class=note><a href="me.html">Back to my account</a></p>';
    wireTop();
    document.getElementById("startco").onclick = function () {
      var b = this; b.disabled = true; say("Opening…");
      fetch(FN, { method: "POST", headers: { "x-admin-token": tok, "Content-Type": "application/json" }, body: JSON.stringify({ a: "start" }) })
        .then(function (r) { return r.json().then(function (j) {
          if (r.status === 401) { signOut(); say(j.error || "Sign in with your email.", true); return; }
          if (!r.ok) { b.disabled = false; return say(j.no_crew ? "This email can't open a promoter account. Email hello@subduction.art and we'll set it up." : (j.error || "Something went wrong. Try again."), true); }
          me = null; location.hash = ""; route();
        }); }).catch(function () { b.disabled = false; say("Something went wrong. Try again.", true); });
    };
  }
  function signOut() { tok = ""; try { localStorage.removeItem(KEY); } catch (e) {} location.hash = ""; route(); }
  function say(t, bad) { var m = app.querySelector(".msg"); if (m) { m.textContent = t || ""; m.className = "msg" + (bad ? " bad" : ""); } }
  function go(h) { if (location.hash === h) route(); else location.hash = h; }
  function company() { return me.companies.find(function (c) { return c.id === coId; }) || me.companies[0]; }
  function showById(id) { return me.shows.find(function (s) { return s.id === id; }); }
  function homeHref() { return me && me.owner ? "#co/" + coId : "#"; }
  function top(back) {
    // Signed out, the shared site header already carries the logo (promoter.html), so the screen skips its own.
    var home = tok ? '<a class="brand" href="/" aria-label="Subduction home"><img src="assets/logo-64.webp" width="26" height="26" alt=""><b>Subduction</b></a>' : "";
    return '<div class="top">' + (back ? '<a class="linkbtn" href="' + back + '">&larr; Back</a>' : home) + (tok ? "<button type=button id=out>Sign out</button>" : "") + "</div>";
  }
  // Setup is one straight line, the same four steps on every screen: 1 Your show, 2 Your flyer, 3 Get paid, 4 Send it.
  function stepHead(n, label) {
    return '<div class=wiz>' + [1, 2, 3, 4].map(function (i) { return '<i class="' + (i <= n ? "on" : "") + '"></i>'; }).join("") + '</div><div class=qnum>Step ' + n + " of 4 · " + label + "</div>";
  }
  function firstShow() { var co = company(); return co ? me.shows.filter(function (s) { return s.company_id === co.id; })[0] : null; }
  function wireTop() { var o = document.getElementById("out"); if (o) o.onclick = signOut; }
  function money(cents) { return "$" + ((Number(cents) || 0) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function downloadBuyers(id, slug) {
    fetch(FN + "?a=buyers&show=" + encodeURIComponent(id), { headers: { "x-admin-token": tok } })
      .then(function (r) { if (!r.ok) throw new Error("Couldn't download buyers."); return r.blob(); })
      .then(function (blob) {
        var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = (slug || "buyers") + "-buyers.csv"; a.click();
        say("Downloaded.");
      }).catch(function (e) { say(e.message, true); });
  }
  function referralHtml(co) {
    var r = co && co.referral;
    if (!r || !r.code) return "";
    var rows = (r.rows || []).map(function (x) {
      var state = x.status === "settled" ? "Paid" : "Pending";
      var mark = me.owner && x.status === "pending" ? '<button type=button class=ghost data-settle="' + esc(x.id) + '">Mark this paid</button>' : "";
      return '<div class=card><b>' + esc(x.crew) + "</b><small>" + esc(x.show) + " · " + x.tickets + " paid " + (x.tickets === 1 ? "ticket" : "tickets") + " · " + money(x.credit_cents) + " · " + state + (x.note ? ". " + esc(x.note) : "") + "</small>" + mark + "</div>";
    }).join("");
    var owed = r.pending_cents ? "<p class=note>Pending " + money(r.pending_cents) + ".</p>" : "";
    var how = me.owner && (r.rows || []).some(function (x) { return x.status === "pending"; }) ? "<p class=note>Mark paid only updates this list. It does not send money.</p>" : "";
    return "<h2>Referral link</h2><p class=note>" + esc(r.line || "") + "</p>" +
      '<div class=card><span class=refcode>' + esc(r.link) + '</span><button type=button class=ghost id=copyref>Copy link</button></div>' + owed + rows + how;
  }
  function wireReferral(co) {
    var copy = document.getElementById("copyref");
    if (copy && co.referral) copy.onclick = function () {
      var link = co.referral.link, done = function () { say("Copied."); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(link).then(done, function () { say(link); });
      else say(link);
    };
    app.querySelectorAll("[data-settle]").forEach(function (b) {
      b.onclick = function (ev) {
        ev.stopPropagation(); b.disabled = true;
        call("referral-settle", { credit: b.getAttribute("data-settle") })
          .then(function () { flash = "Marked paid. No money was sent."; return load(); }).then(route)
          .catch(function (x) { say(x.message, true); b.disabled = false; });
      };
    });
  }

  // ---------- bot check (same Cloudflare pass the signup form uses) ----------
  var tsLoaded = false, tsToken = null, tsId = null, tsWaiters = [], tsErr = null;
  function tsGot(t) { tsToken = t; var w = tsWaiters; tsWaiters = []; w.forEach(function (f) { f(); }); }
  function loadTurnstile() {
    if (tsLoaded || !C.turnstileSiteKey) return; tsLoaded = true;
    var el = document.createElement("div"); document.body.appendChild(el);
    window.__tsOnload = function () {
      tsId = turnstile.render(el, { sitekey: C.turnstileSiteKey, action: "signup", appearance: "interaction-only", "refresh-expired": "auto",
        callback: tsGot, "expired-callback": function () { tsToken = null; }, "error-callback": function (c) { tsToken = null; tsErr = String(c || "error").slice(0, 20); } });
    };
    var sc = document.createElement("script"); sc.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?onload=__tsOnload&render=explicit"; sc.async = true; document.head.appendChild(sc);
  }
  function tsPass(ms) {
    if (!C.turnstileSiteKey || tsToken) return Promise.resolve();
    loadTurnstile();
    return new Promise(function (res) { tsWaiters.push(res); setTimeout(res, ms); });
  }

  // ---------- sign in ----------
  function signin() {
    app.innerHTML = top() + '<div class=start><div class=sart aria-hidden=true><picture><source media="(max-width:799px)" srcset="assets/art-pricing-m-828.webp 828w, assets/art-pricing-m-1290.webp 1290w" sizes="100vw"><img src="assets/art-pricing.webp" width="1600" height="893" alt="" decoding="async"></picture></div>' +
      "<div class=shead><h1>Sell <em>out.</em></h1>" +
      "<p class=pitch>Send your flyer and prices. We build your ticket page. Usually live within a day.</p></div>" +
      "<p class=feeline id=feeline><b>$1.50 a ticket, paid by the buyer</b><span>You keep your full ticket price. Plus card processing. <a href=fees.html>See every fee</a></span></p>" +
      '<form id=f1 novalidate><label for=em class=sr>Email</label><input type=email id=em placeholder="you@email.com" autocomplete=email inputmode=email autocapitalize=off>' +
      '<input class=hp type=text id=hp_field name=hp_field tabindex=-1 autocomplete=off aria-hidden=true>' +
      '<button class=btn type=submit>Start selling</button></form>' +
      '<div id=sent hidden><div class=card><b id=senttitle>Got it</b><small id=sentmsg></small></div><button class=linkbtn type=button id=again>Send it again</button></div>' +
      '<p class=msg role=status></p><p class=lead>New or returning, same box. We email a button that signs you in. No passwords.</p>' +
      '<p class=note id=newhere><a href=demo.html>Try a test ticket first</a></p>' +
      '<figure class=preview id=preview><ol class=pv>' +
      '<li><span class=shot><img src="assets/pv-page.webp" width="296" height="530" alt="Sample show page for Fault Line with ticket prices" decoding="async" srcset="assets/pv-page.webp 1x, assets/pv-page-2x.webp 2x, assets/pv-page-3x.webp 3x"></span><div><b>Your page</b><span>Your flyer, lineup and prices.</span></div></li>' +
      '<li><span class=shot><img src="assets/pv-ticket.webp" width="298" height="432" alt="Sample phone ticket with a QR code" decoding="async" srcset="assets/pv-ticket.webp 1x, assets/pv-ticket-2x.webp 2x, assets/pv-ticket-3x.webp 3x"></span><div><b>Their ticket</b><span>A QR code in their email.</span></div></li>' +
      '<li><span class=shot><img src="assets/pv-door.webp" width="298" height="162" alt="Door check-in screen showing IN in green" decoding="async" srcset="assets/pv-door.webp 1x, assets/pv-door-2x.webp 2x, assets/pv-door-3x.webp 3x"></span><div><b>Your door</b><span>Scan it. Green means in.</span></div></li>' +
      "</ol><figcaption>Sample show</figcaption></figure>" +
      "<h2 class=how>How it works</h2><ol class=hows><li><i>1</i><div><b>Sign up</b><small>Your email, then a button in your inbox.</small></div></li><li><i>2</i><div><b>Upload your kit</b><small>Logo, flyers, dates, lineup and ticket prices.</small></div></li>" +
      "<li><i>3</i><div><b>Go live</b><small>We build your page and check it.</small></div></li><li><i>4</i><div><b>Get paid</b><small>Every sale goes straight to your own Stripe.</small></div></li></ol></div>";
    var em = document.getElementById("em"); em.addEventListener("focus", loadTurnstile, { once: true });
    function showSent(v, fromDemo) {
      document.getElementById("f1").hidden = true; document.getElementById("newhere").hidden = true; document.getElementById("sent").hidden = false;
      document.getElementById("senttitle").textContent = fromDemo ? "Check your email" : "Got it";
      document.getElementById("sentmsg").textContent = "A button is on its way to " + v + ". Open it on this phone and tap it to open your show. Nothing in a minute? Check spam, or send it again.";
      say("");
    }
    function sendLink() {
      var v = em.value.trim(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(v)) return say("Check your email address.", true);
      var trap = document.getElementById("hp_field");
      if (trap && trap.value) return showSent(v, false);
      say("Opening…");
      var A = (window.Stack && Stack.attr) || {};
      var open = { a: "open", email: v, hp_field: trap ? trap.value : "", source: window.Stack && Stack.source ? Stack.source() : "direct",
        utm_source: A.utm_source || null, utm_medium: A.utm_medium || null, utm_campaign: A.utm_campaign || null, referrer: A.referrer || null };
      tsPass(12000).then(function () {
        open.turnstile = tsToken; open.ts_err = tsToken ? null : (tsErr || (tsLoaded ? "no-pass" : "not-loaded"));
        return fetch(FN, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(open) });
      })
        .then(function (r) { tsToken = null; if (tsId !== null && window.turnstile) turnstile.reset(tsId); return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || "Something went wrong. Try again."); return j; }); })
        .then(function () { showSent(v, false); })
        .catch(function (x) { say(x.message, true); });
    }
    document.getElementById("f1").onsubmit = function (e) { e.preventDefault(); sendLink(); };
    document.getElementById("again").onclick = function () { sendLink(); };
    // Coming from the demo without the email's key: the button is already on its way.
    var pe = ""; try { pe = sessionStorage.getItem("promo_email") || ""; sessionStorage.removeItem("promo_email"); } catch (x) {}
    if (pe) { em.value = pe; showSent(pe, true); }
  }

  // ---------- home ----------
  // Setting up: one card for the show, one button for the next step, the four steps. Once it's sent: the show card with
  // the numbers and the three things a promoter does every day (copy the link, open the page, run the door).
  // Everything optional lives on one More screen.
  function setupSteps(co, s) {
    return [
      { t: "Your show", d: s ? esc(s.name) : "Name, date, place, ticket prices.", done: !!(s && s.checklist.details), href: "#show/" + (s ? s.id : "new") + "/1" },
      { t: "Your flyer", d: s && s.checklist.art ? "Added." : "Drop it in. Any size works.", done: !!(s && s.checklist.art), href: s ? "#art/" + s.id : "#show/new/1" },
      { t: "Get paid", d: co.paid_ready ? "Bank connected." : "Connect your bank so ticket money goes straight to you.", done: co.paid_ready, href: "#paid" },
      { t: "Send it", d: s && s.checklist.submitted ? (s.live ? "Live." : "We're building your page.") : "One tap. We build your page.", done: !!(s && s.checklist.submitted), href: s ? "#send/" + s.id : "#show/new/1" },
    ];
  }
  function stepList(steps, nextI, plain) {
    return '<ol class="steps' + (plain ? " plain" : "") + '">' + steps.map(function (x, i) { return '<li class="' + (x.done ? "done" : "") + (i === nextI ? " next" : "") + '"' + (plain ? "" : ' data-href="' + x.href + '"') + '><span class=n>' + (x.done ? "&#10003;" : i + 1) + "</span><span><b>" + x.t + "</b><small>" + x.d + "</small></span></li>"; }).join("") + "</ol>";
  }
  // One link per show for the artist group chat. Each artist signs in with their own email and lands on their artist home
  // (profile, pass, tracks). Only emails on this show's lineup get artist access. A backup for the one-tap email each artist gets.
  function artistLink(s) { return "https://subduction.art/me.html#artist=" + encodeURIComponent(s.slug); }
  function artistLinkCard(s) {
    return '<div class=card><b>Artist link</b><small>Drop it in your artist group chat. Each artist signs in with their email to open their pass, edit their profile and add tracks.</small>' +
      '<div class=linkrow><span class=streetcode>' + esc(artistLink(s).replace("https://", "")) + '</span><button type=button class=ghostbtn data-artlink="' + esc(artistLink(s)) + '">Copy</button></div></div>';
  }
  function wireArtistLink() { app.querySelectorAll("[data-artlink]").forEach(function (b) { copyBtn(b, b.getAttribute("data-artlink")); }); }
  function copyBtn(el, text) {
    if (el) el.onclick = function () { (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(function () { el.textContent = "Copied"; }, function () { say(text); }); };
  }
  function home() {
    var co = company();
    // No promoter crew here: their crew may run on the original account (it has its own view on My account),
    // or they're a fan or artist. Same saved sign-in, so My account opens already signed in.
    if (!co) { location.replace("me.html"); return; }
    var shows = me.shows.filter(function (s) { return s.company_id === co.id; });
    var s = shows[0];
    var steps = setupSteps(co, s), nextI = steps.findIndex(function (x) { return !x.done; });
    if (!s && !me.owner) {
      app.innerHTML = top() + "<div class=qnum>Welcome</div><h1>" + esc(co.name) + ", you're in.</h1><p class=lead>Four steps and your show is ready to sell. About 5 minutes.</p>" +
        stepList(steps, -1, true) + '<a class=btn href="#show/new/1">Start with my show</a><p class=note>You can stop any time. It saves as you go.</p><p class=msg role=status></p>';
      wireTop(); return;
    }
    var sent = !!(s && s.checklist.submitted);
    var card = "";
    if (s) {
      var sl = s.sales || { count: 0, face_cents: 0 }, status = s.live ? "Live" : sent ? "We're building it" : "Not sent yet";
      var nums = !s.sales ? "<small>Sales show for the crew's owner.</small>"
        : sl.count ? '<div class=stats><div><b>' + Number(sl.count).toLocaleString("en-US") + '</b><span class=lbl>Tickets sold</span></div><div class=cash><b>' + money(sl.face_cents).replace(/(\.\d\d)$/, "<i>$1</i>") + "</b><span class=lbl>Ticket money</span></div></div>" +
            ((sl.by_price || []).length ? "<div class=mix>" + sl.by_price.map(function (r) { return "<div><span>" + money(r[0]) + '</span><i><u style="width:' + Math.max(4, Math.round(r[1] / sl.count * 100)) + '%"></u></i><span>' + Number(r[1]).toLocaleString("en-US") + " sold</span></div>"; }).join("") + "</div>" : "")
        : sent ? "<small>No sales yet.</small>" : "";
      var fly = ((s.kit && s.kit.flyers) || []).filter(Boolean)[0];
      card = '<div class="card sumcard">' + (fly ? '<a class=fly href="#art/' + s.id + '" aria-label="Change your flyer"><img src="' + esc(fly) + '" alt="Your flyer" loading=lazy></a>' : '<a class="fly none" href="#art/' + s.id + '">+ Add your flyer</a>') + '<b>' + esc(s.name) + '</b><span class="pill' + (s.live ? " live" : "") + '">' + status + "</span>" + nums +
        (sent ? '<div class=lbl>Ticket link' + (s.live ? "" : ", works once live") + '</div><div class=linkrow><span class=streetcode>subduction.art/' + esc(s.slug) + '</span><button type=button class=ghostbtn id=copylink>Copy</button></div>' +
          (s.live ? '<div class=acts><a class=ghostbtn href="/' + encodeURIComponent(s.slug) + '" target=_blank rel=noopener>View my page</a><a class=ghostbtn href="me.html#show=' + encodeURIComponent(s.slug) + '">Door and guest list</a></div>' : "") : "") +
        "</div>";
    }
    var main = "";
    if (!sent && !me.owner) {
      // Setting up: one green button, the four steps under it.
      main = (nextI >= 0 ? '<a class=btn href="' + steps[nextI].href + '">Next: ' + steps[nextI].t + "</a>" : "") +
        "<h2>Your setup</h2>" + stepList(steps, nextI, false);
    } else {
      // Sent: the bank is the only step that still matters, and only until it's done.
      if (!co.paid_ready) main += '<div class=card id=paycard><b>Connect your bank</b><small>You need this before tickets go on sale. Ticket money goes straight to your own Stripe account.</small>' +
        (co.can_manage ? '<button class=btn type=button id=hconnect>Connect my bank</button>' : "<small>Only the crew's owner can do this step.</small>") + "</div>";
      if (s) main += "<h2>Sell more</h2>" +
        '<div class=card data-href="#links/' + s.id + '"><b>Street team</b><small>A link for each seller. See who sold what.</small></div>' +
        '<div class=card data-href="#crowd/' + s.id + '"><b>Message my crowd</b><small>Email the people who bought tickets.</small></div>' +
        artistLinkCard(s) +
        (s.sales ? '<button class=ghost type=button id=buyers>Download buyers</button>' : "") +
        (s.sales && s.sales.count ? '<div class=card>' + StackSavings.line(s.sales) + "</div>" : "");
    }
    var others = shows.length > 1 ? "<h2>Your shows</h2>" + shows.map(function (x) { return '<div class=card data-href="#send/' + x.id + '"><b>' + esc(x.name) + "</b><small>" + (x.live ? "Live" : x.review_status === "draft" ? "Not sent yet" : "We're building it") + "</small></div>"; }).join("") : "";
    app.innerHTML = top(me.owner ? "#" : "") + (me.owner ? '<div class=qnum>Setting up for</div>' : "") +
      "<h1>" + esc(co.name) + "</h1>" + card + (s && s.sales && sent ? "<div id=an></div>" : "") + main + others +
      (s ? '<a class=ghost href="#show/new/1">+ Another show</a>' : "") +
      '<div class=card data-href="#more"><b>More</b><small>Your brand, show music, ad pixel, referral link' + (co.paid_ready ? ", payouts" : "") + ".</small></div>" +
      (me.owner ? '<h2>Invite them</h2><p class=note>' + (co.contact_email ? "We email " + esc(co.contact_email) + " a button that signs them straight in here." : "Add their email and we send them a button that signs them straight in here.") + '</p>' +
        '<label for=ie>Their email</label><input type=email id=ie autocapitalize=off inputmode=email value="' + esc(co.contact_email || "") + '"><button class=btn type=button id=inv>' + (co.contact_email ? "Send invite again" : "Send invite") + "</button>" : "") +
      "<p class=msg role=status></p>";
    wireTop();
    app.querySelectorAll("[data-href]").forEach(function (el) { el.onclick = function () { go(el.getAttribute("data-href")); }; });
    if (flash) { say(flash); flash = ""; }
    if (s) copyBtn(document.getElementById("copylink"), "https://subduction.art/" + s.slug);
    if (s && document.getElementById("an")) numbers(s);
    wireArtistLink();
    var hc = document.getElementById("hconnect");
    if (hc) hc.onclick = function () {
      say("Opening Stripe…");
      api(CONNECT, { a: "start", company: co.id }).then(function (r) { location.href = r.url; }).catch(function (x) {
        // Bank setup not open on our side: say so plainly.
        if (!/platform profile|dashboard\.stripe|Connect|isn't open/i.test(x.message)) return say(x.message, true);
        var pc = document.getElementById("paycard");
        if (pc) pc.innerHTML = "<b>Bank setup isn't open yet</b><small>We'll email you when it opens.</small>";
        say("");
      });
    };
    var buyers = document.getElementById("buyers");
    if (buyers && s) buyers.onclick = function () { downloadBuyers(s.id, s.slug); };
    var inv = document.getElementById("inv");
    if (inv) inv.onclick = function () {
      var em = document.getElementById("ie").value.trim(); say("Sending…");
      call("invite", { company: co.id, email: em }).then(function (r) { co.contact_email = r.invited; flash = "Invite sent to " + r.invited + "."; home(); }).catch(function (x) { say(x.message, true); });
    };
  }

  // ---------- Your numbers: one read per show, drawn under the show card. Owner only, read-only ----------
  var statCache = {};
  function numbers(s) {
    var box = document.getElementById("an"), n0 = function (n) { return Number(n || 0).toLocaleString("en-US"); };
    function bars(title, rows, unit, note) {
      if (!rows || !rows.length) return "";
      var max = Math.max.apply(null, rows.map(function (r) { return r[1]; })) || 1;
      return "<h3>" + title + "</h3>" + (note ? "<p class=note>" + note + "</p>" : "") + "<div class=mix>" + rows.map(function (r) {
        return "<div><span>" + esc(r[0]) + '</span><i><u style="width:' + Math.max(4, Math.round(r[1] / max * 100)) + '%"></u></i><span>' + n0(r[1]) + (unit ? " " + unit : "") + "</span></div>"; }).join("") + "</div>";
    }
    function paint(d) {
      if (!document.body.contains(box)) return;
      var tile = function (big, lbl, sub) { return "<div><b>" + big + "</b><span class=lbl>" + lbl + "</span>" + (sub ? "<small>" + sub + "</small>" : "") + "</div>"; };
      var max = Math.max.apply(null, d.days.map(function (x) { return x[1]; })) || 1;
      var day = function (iso) { return new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }); };
      var chart = '<div class=days role=img aria-label="Tickets sold each day, last 14 days">' + d.days.map(function (x) {
        return '<i title="' + day(x[0]) + ": " + x[1] + ' sold"><u style="height:' + (x[1] ? Math.max(6, Math.round(x[1] / max * 100)) : 0) + '%"></u></i>'; }).join("") + "</div>" +
        "<div class=daylbl><span>" + day(d.days[0][0]) + "</span><span>Today</span></div>";
      box.innerHTML = "<h2>Your numbers</h2><div class=card>" +
        "<div class=tiles>" +
        tile(n0(d.today), "Sold today") +
        tile(n0(d.week), "Last 7 days", money(d.week_cents)) +
        tile(n0(d.visitors), "Page visitors", n0(d.week_visits) + " visits this week") +
        tile(d.buy_rate == null ? "0" : d.buy_rate + "%", "Buy rate", "Visitors who bought") +
        tile(n0(d.orders), "Orders", d.per_order ? d.per_order + " tickets each" : "") +
        tile(n0(d.checked_in), "Checked in", "of " + n0(d.tickets) + " sold") +
        "</div><h3>Tickets sold, last 14 days</h3>" + chart +
        bars("Where sales came from", d.from, "sold", "Your own link, street team links and artist links.") +
        bars("How people found your page", d.sources, "visits") +
        bars("By ticket", d.types, "sold") +
        bars("Promo codes used", d.promos, "sold") +
        bars("Where your visitors are", d.regions, "visits", "Rough region from their phone's clock. No location tracking.") +
        (d.capped ? "<p class=note>Visits show the latest 20,000.</p>" : "") + "</div>";
    }
    if (statCache[s.id]) paint(statCache[s.id]); else box.innerHTML = "<h2>Your numbers</h2><div class=card><small>Loading your numbers.</small></div>";
    api(FN + "?a=stats&show=" + encodeURIComponent(s.id)).then(function (d) { statCache[s.id] = d; paint(d); })
      .catch(function () { if (!statCache[s.id] && document.body.contains(box)) box.innerHTML = ""; });
  }

  // ---------- More: everything optional, in one place ----------
  function more() {
    var co = company(); if (!co) return go(homeHref());
    var s = firstShow(), brandDone = !!(co.brand.logo || (co.brand.colors && co.brand.colors.main));
    app.innerHTML = top(homeHref()) + "<h1>More</h1>" +
      '<div class=card data-href="#brand"><b>Your brand' + (brandDone ? " &#10003;" : "") + '</b><small>Your logo and colors on every show. Skip it and the page starts in acid green.</small></div>' +
      (s ? '<div class=card data-href="#music/' + s.id + '"><b>Show music</b><small>Your own tracks on your page, or Subduction tracks.</small></div>' : "") +
      (co.paid_ready ? '<div class=card><b>&#10003; Bank connected</b><small>' + StackSavings.stripeNote() + "</small></div>" : "") +
      (s ? '<h2>Ad pixel</h2><p class=note>Off until you paste a Meta pixel id. Only that pixel hears about visits and purchases on this show.</p><label for=px>Pixel id</label><input type=text id=px inputmode=numeric autocomplete=off value="' + esc((s.kit && s.kit.pixel) || "") + '"><button class=ghost type=button id=pxsave>Save pixel</button>' : "") +
      referralHtml(co) + "<p class=msg role=status></p>";
    wireTop(); wireReferral(co);
    app.querySelectorAll("[data-href]").forEach(function (el) { el.onclick = function () { go(el.getAttribute("data-href")); }; });
    var px = document.getElementById("pxsave");
    if (px && s) px.onclick = function () {
      say("Saving…");
      call("pixel-save", { show: s.id, pixel: document.getElementById("px").value }).then(function (r) {
        s.kit = s.kit || {}; if (r.pixel) s.kit.pixel = r.pixel; else delete s.kit.pixel; say("Saved.");
      }).catch(function (x) { say(x.message, true); });
    };
  }

  // ---------- Subduction staff front page: every promoter, and adding a new one ----------
  function promoters() {
    var list = me.companies;
    app.innerHTML = top() + "<h1>Your promoters</h1><p class=lead>Add a promoter, then fill in their brand and show yourself, or send them this page to do it.</p>" +
      '<div class=ticket><label for=nc>Crew name</label><input type=text id=nc maxlength=80 placeholder="e.g. Basement Frequencies">' +
      '<label for=ne>Their email (optional)</label><input type=email id=ne autocapitalize=off inputmode=email placeholder="Blank = you fill it in">' +
      '<button class=btn type=button id=addco>Add promoter</button><p class=msg role=status></p></div>' +
      (list.length ? "<h2>Promoters</h2>" + list.map(function (c) {
        var n = me.shows.filter(function (x) { return x.company_id === c.id; }), w = n.filter(function (x) { return x.review_status === "submitted"; }).length;
        var pend = c.referral && c.referral.pending_cents ? " · Referral credit pending " + money(c.referral.pending_cents) : "";
        return '<div class=card data-href="#co/' + c.id + '"><b>' + esc(c.name) + "</b><small>" + (w ? w + " sent to you" : n.length ? n.length + " show" + (n.length > 1 ? "s" : "") : "Nothing filled in yet") + pend + "</small></div>"; }).join("") : "");
    wireTop();
    app.querySelectorAll("[data-href]").forEach(function (el) { el.onclick = function () { go(el.getAttribute("data-href")); }; });
    document.getElementById("addco").onclick = function () {
      var nm = document.getElementById("nc").value.trim(); if (!nm) return say("What's the crew called?", true);
      say("Adding…");
      var em2 = document.getElementById("ne").value.trim();
      call("company-create", { name: nm, owner_email: em2 }).then(function (r) { flash = r.invited ? "Added. Invite sent to " + em2 + "." : em2 ? "Added, but the email didn't send. Use Send invite below." : "Added. Fill it in, or add their email below to invite them."; return load().then(function () { go("#co/" + r.company.id); }); }).catch(function (x) { say(x.message, true); });
    };
  }

  // ---------- uploads: big drop boxes that check sizes in plain words ----------
  var SIZES = { logo: [1400, 0, "Any logo works. A see-through PNG looks best."], hero: [2400, 1600, "Any wide image works. Bigger is sharper."], flyer: [1080, 1350, "Any size works. 1080×1350 looks best."],
    figure: [800, 0, "A see-through PNG looks best."], partners: [1200, 0, "White logos on a see-through background look best."], share: [1200, 630, "Wide image, 1200×630 looks best."], icon: [300, 300, "Any square image."], video: [0, 0, "MP4, under 30 seconds"] };
  function drop(id, label, kind, url) {
    var sz = SIZES[kind] || [0, 0, ""];
    return '<div class="drop' + (url ? " has" : "") + '" id="d-' + id + '"><span class=thumb style="background-image:url(' + (url && kind !== "video" ? esc(url) : "") + ')"></span><span><b>' + esc(label) + "</b><small>" + esc(sz[2]) +
      '</small><small class=st>' + (url ? "&#10003; Uploaded" : "Tap to add") + '</small><div class=bar2></div></span><input type=file data-id="' + id + '" data-kind="' + kind + '" accept="' + (kind === "video" ? "video/mp4" : "image/png,image/jpeg,image/webp") + '" aria-label="' + esc(label) + '">' +
      (url ? '<button type=button class=x data-clear="' + id + '" aria-label="Remove">×</button>' : "") + "</div>";
  }
  function checkSize(file, kind) {
    return new Promise(function (ok) {
      var sz = SIZES[kind]; if (!sz || kind === "video" || !sz[0]) return ok("");
      var im = new Image(), u = URL.createObjectURL(file);
      im.onload = function () { URL.revokeObjectURL(u); var w = im.naturalWidth, h = im.naturalHeight;
        ok(w < sz[0] || (sz[1] && h < sz[1]) ? "Heads up: this is " + w + "×" + h + ". It may look soft. Bigger is better if you have it." : ""); };
      im.onerror = function () { ok(""); }; im.src = u;
    });
  }
  function upload(input, scope, onDone) {
    var f = input.files[0]; if (!f) return;
    var box = input.closest(".drop"), st = box.querySelector(".st"), bar = box.querySelector(".bar2"), kind = input.getAttribute("data-kind");
    var ext = (f.name.split(".").pop() || "").toLowerCase();
    if (f.size > (kind === "video" ? 50 : 10) * 1048576) { st.textContent = kind === "video" ? "That video is over 50 MB." : "That image is over 10 MB. Export a smaller copy."; st.className = "st warn"; return; }
    st.textContent = "Uploading…"; st.className = "st";
    checkSize(f, kind).then(function (warn) {
      return call("upload-url", Object.assign({ kind: kind, ext: ext }, scope)).then(function (r) {
        return new Promise(function (ok, no) {
          var x = new XMLHttpRequest(); x.open("PUT", r.upload_url, true); x.setRequestHeader("Content-Type", r.content_type);
          x.upload.onprogress = function (e) { if (e.lengthComputable) bar.style.width = Math.round(e.loaded / e.total * 100) + "%"; };
          x.onload = function () { x.status < 300 ? ok(r.url) : no(new Error("Upload failed. Try again.")); }; x.onerror = function () { no(new Error("Upload failed. Check your connection.")); };
          x.send(f);
        });
      }).then(function (url) { onDone(input.getAttribute("data-id"), url, warn); });
    }).catch(function (e) { st.textContent = e.message; st.className = "st warn"; });
  }

  // ---------- brand kit ----------
  function brand() {
    var co = company(), b = JSON.parse(JSON.stringify(co.brand || {})); b.colors = b.colors || {}; b.socials = b.socials || {}; b.figures = b.figures || [];
    function draw(warnFor, warn) {
      app.innerHTML = top(homeHref()) + "<h1>Your brand</h1><p class=lead>Upload it once. Every show you run starts looking like you.</p>" +
        drop("logo", "Logo", "logo", b.logo) + drop("partners", "Partner & sound logos", "partners", b.partners) +
        b.figures.map(function (u, i) { return drop("fig" + i, "Signature art " + (i + 1), "figure", u); }).join("") + (b.figures.length < 6 ? drop("fig" + b.figures.length, "Signature art (characters, cutouts)", "figure", "") : "") +
        "<h2>Your colors</h2><div class=colors>" + [["main", "Main", "#b6ff00"], ["second", "Second", "#f4f1ee"], ["background", "Background", "#000000"]].map(function (c) {
          return '<div><label for="c-' + c[0] + '">' + c[1] + '</label><input type=color id="c-' + c[0] + '" value="' + esc(b.colors[c[0]] || c[2]) + '"></div>'; }).join("") + "</div>" +
        '<label for=ig>Instagram</label><input type=text id=ig placeholder="@yourcrew" value="' + esc(b.socials.instagram || "") + '"><label for=tt>TikTok</label><input type=text id=tt placeholder="@yourcrew" value="' + esc(b.socials.tiktok || "") + '">' +
        '<button class=btn type=button id=save>Save my brand</button><p class=msg role=status></p>';
      wireTop();
      if (warnFor) { if (warn) warns[warnFor] = warn; else delete warns[warnFor]; }
      Object.keys(warns).forEach(function (k) { var w = document.querySelector("#d-" + k + " .st"); if (w && w.textContent.indexOf("Uploaded") >= 0) { w.textContent = "✓ Uploaded. " + warns[k]; w.className = "st warn"; } });
      app.querySelectorAll(".drop input").forEach(function (i) { i.onchange = function () { upload(i, { company: co.id }, function (id, url, warn) { if (id.indexOf("fig") === 0) b.figures[+id.slice(3)] = url; else b[id] = url; collect(); draw(id, warn); }); }; });
      app.querySelectorAll("[data-clear]").forEach(function (x) { x.onclick = function (e) { e.stopPropagation(); var id = x.getAttribute("data-clear"); if (id.indexOf("fig") === 0) b.figures.splice(+id.slice(3), 1); else delete b[id]; collect(); draw(); }; });
      document.getElementById("save").onclick = function () {
        collect(); say("Saving…");
        call("brand-save", { company: co.id, brand: b }).then(function (r) { co.brand = r.brand; say("Saved."); setTimeout(function () { go(homeHref()); }, 500); }).catch(function (x) { say(x.message, true); });
      };
    }
    function collect() {
      ["main", "second", "background"].forEach(function (k) { var el = document.getElementById("c-" + k); if (el) b.colors[k] = el.value; });
      var ig = document.getElementById("ig"), tt = document.getElementById("tt"); if (ig) b.socials.instagram = ig.value; if (tt) b.socials.tiktok = tt.value;
      b.figures = b.figures.filter(Boolean);
    }
    draw();
  }

  // ---------- the 5 show questions (one per screen) ----------
  function isoDate(iso) { return iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Chicago" }) : ""; }
  function isoTime(iso) { return iso ? new Date(iso).toLocaleTimeString("en-GB", { timeZone: "America/Chicago", hour: "2-digit", minute: "2-digit" }) : ""; }
  // A new show starts from the crew's last one: same venue, city, age and door times. Most crews run the same room.
  function startDraft(id) {
    var s = id === "new" ? null : showById(id);
    if (draft && draft.id === (s ? s.id : "new")) return;
    var last = s ? null : firstShow();
    var tiersOf = function (t) { return t.tiers.map(function (r) { return { name: r.name, price: (r.price_cents / 100).toFixed(2).replace(/\.00$/, ""), qty: r.qty }; }); };
    draft = s ? { id: s.id, name: s.name, city: s.city || "", venue: s.venue || "", secret: s.secret, reveal_date: isoDate(s.reveal_at), age: s.age || "",
      secret_venue: s.secret_venue || "", secret_address: s.secret_address || "",
      nights: s.nights.map(function (n) { return { date: isoDate(n.starts_at), doors: isoTime(n.starts_at), ends: isoTime(n.ends_at) }; }),
      tickets: s.tickets.map(function (t) { return { name: t.name, nights: t.nights, tiers: tiersOf(t) }; }) }
      : { id: "new", name: "", city: last ? last.city || "" : "", venue: last && !last.secret ? last.venue || "" : "", secret: false, reveal_date: "", age: last ? last.age || "" : "",
        secret_venue: "", secret_address: "",
        nights: [{ date: "", doors: last && last.nights[0] ? isoTime(last.nights[0].starts_at) : "21:00", ends: last && last.nights[0] && last.nights[0].ends_at ? isoTime(last.nights[0].ends_at) : "02:00" }], tickets: [] };
  }
  // Cities with a Subduction city page. Typing "peoria" becomes "Peoria, IL" so the show lands on the right page and alerts.
  var CITY_LIST = null;
  function cities() {
    if (CITY_LIST) return Promise.resolve(CITY_LIST);
    return fetch("/assets/cities.json").then(function (r) { return r.ok ? r.json() : []; }).then(function (l) { CITY_LIST = (l || []).map(function (x) { return x[1]; }); return CITY_LIST; }).catch(function () { CITY_LIST = []; return CITY_LIST; });
  }
  function tidyCity(v) {
    var t = String(v || "").replace(/\s+/g, " ").trim();
    if (!t) return { city: "" };
    var m = t.match(/^(.+?)\s*,\s*([A-Za-z]{2})$/);
    if (m) return { city: m[1].replace(/\b\w/g, function (c) { return c.toUpperCase(); }) + ", " + m[2].toUpperCase() };
    var hits = (CITY_LIST || []).filter(function (c) { return c.toLowerCase().indexOf(t.toLowerCase() + ",") === 0; });
    if (hits.length === 1) return { city: hits[0] };
    if (hits.length > 1) return { city: t, error: "There's more than one " + t + ". Pick one from the list, like " + hits[0] + "." };
    return { city: t, error: "Add the state, like " + t.replace(/\b\w/g, function (c) { return c.toUpperCase(); }) + ", IL." };
  }
  function nextDay(ymd) { if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd || "")) return ""; var d = new Date(ymd + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); }
  function buyerPays(price) {
    var c = Math.round(Number(price) * 100);
    if (!(c >= 100) || !window.SubductionFees) return "";
    return "Buyer pays " + money(SubductionFees.checkoutTotal(c, 1)) + ". You keep " + money(c) + ".";
  }
  // ---------- date and time pickers: our own calendar and a plain time list, so they look the same on every phone ----------
  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  function niceDate(ymd) { return /^\d{4}-\d{2}-\d{2}$/.test(ymd || "") ? new Date(ymd + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : ""; }
  function calGrid(ym, value, min) {
    var y = +ym.slice(0, 4), m = +ym.slice(5, 7), first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), len = new Date(Date.UTC(y, m, 0)).getUTCDate(), cells = "", i;
    var pad = function (n) { return (n < 10 ? "0" : "") + n; }, canBack = ym > (min || "").slice(0, 7);
    for (i = 0; i < first; i++) cells += "<span></span>";
    for (i = 1; i <= len; i++) { var ymd = ym + "-" + pad(i); cells += '<button type=button data-day="' + ymd + '"' + (ymd < min ? " disabled" : "") + (ymd === value ? " aria-pressed=true" : "") + (ymd === min ? " class=now" : "") + ">" + i + "</button>"; }
    return '<div class=calhead><button type=button data-calm="-1" aria-label="Earlier month"' + (canBack ? "" : " disabled") + '>&larr;</button><b>' + MONTHS[m - 1] + " " + y + '</b><button type=button data-calm="1" aria-label="Later month">&rarr;</button></div>' +
      "<div class=calgrid><em>S</em><em>M</em><em>T</em><em>W</em><em>T</em><em>F</em><em>S</em>" + cells + "</div>";
  }
  function datePick(id, value, min) {
    var ym = (value || min).slice(0, 7);
    return '<input type=hidden id="' + id + '" value="' + esc(value || "") + '"><button type=button class="datebtn' + (value ? "" : " empty") + '" data-cal="' + id + '" aria-expanded="' + !value + '">' + (niceDate(value) || "Pick a date") + "</button>" +
      '<div class=cal data-for="' + id + '" data-ym="' + ym + '" data-min="' + min + '"' + (value ? " hidden" : "") + ">" + calGrid(ym, value, min) + "</div>";
  }
  // One tap handler for every calendar on the screen. True when the tap was a calendar tap.
  function calTap(el) {
    var id = el.getAttribute("data-cal"), cal = id ? app.querySelector('.cal[data-for="' + id + '"]') : el.closest(".cal"); if (!cal) return false;
    var inp = document.getElementById(cal.getAttribute("data-for")), btn = app.querySelector('[data-cal="' + cal.getAttribute("data-for") + '"]'), min = cal.getAttribute("data-min");
    if (id) { cal.hidden = !cal.hidden; btn.setAttribute("aria-expanded", !cal.hidden); return true; }
    if (el.hasAttribute("data-calm")) {
      var ym = cal.getAttribute("data-ym"), dt = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + +el.getAttribute("data-calm"), 1));
      ym = dt.toISOString().slice(0, 7); cal.setAttribute("data-ym", ym); cal.innerHTML = calGrid(ym, inp.value, min); return true;
    }
    if (el.hasAttribute("data-day")) { inp.value = el.getAttribute("data-day"); btn.textContent = niceDate(inp.value); btn.className = "datebtn"; btn.setAttribute("aria-expanded", false); cal.innerHTML = calGrid(cal.getAttribute("data-ym"), inp.value, min); cal.hidden = true; return true; }
    return false;
  }
  function timePick(id, value) {
    var o = "", h, m, seen = false;
    var lab = function (hh, mm) { return ((hh + 11) % 12 + 1) + ":" + (mm ? "30" : "00") + (hh < 12 ? " AM" : " PM"); };
    for (var k = 0; k < 48; k++) { h = (12 + Math.floor(k / 2)) % 24; m = k % 2; var val = (h < 10 ? "0" : "") + h + ":" + (m ? "30" : "00"); if (val === value) seen = true; o += '<option value="' + val + '"' + (val === value ? " selected" : "") + ">" + lab(h, m) + "</option>"; }
    if (value && !seen && /^\d\d:\d\d$/.test(value)) o = '<option value="' + esc(value) + '" selected>' + ((+value.slice(0, 2) + 11) % 12 + 1) + ":" + value.slice(3) + (+value.slice(0, 2) < 12 ? " AM" : " PM") + "</option>" + o;
    return '<select id="' + id + '" class=timepick>' + (value ? "" : '<option value="" selected>Pick a time</option>') + o + "</select>";
  }

  function question(id, step) {
    startDraft(id);
    var d = draft, n = +step || 1, body = "";
    var head = top(n > 1 ? "#show/" + id + "/" + (n - 1) : homeHref()) + stepHead(1, "Your show");
    var today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
    if (n === 1) body = "<h1>Show name</h1><label for=q>What's on the flyer</label><input type=text id=q maxlength=100 value=\"" + esc(d.name) + '" placeholder="e.g. Basement Frequencies Vol. 3">';
    if (n === 2) body = "<h1>When</h1><p class=lead>Central time. Ending after midnight is fine.</p>" + d.nights.map(function (x, i) {
      return '<div class=night-row>' + (d.nights.length > 1 ? "<b>Night " + (i + 1) + "</b>" : "") + '<label>Date</label>' + datePick("nd" + i, x.date, today) + '<div class=row2><div><label for="no' + i + '">Doors</label>' + timePick("no" + i, x.doors) + '</div><div><label for="ne' + i + '">Ends</label>' + timePick("ne" + i, x.ends) + "</div></div>" +
        (d.nights.length > 1 ? '<button type=button class=linkbtn data-rmn="' + i + '">Remove this night</button>' : "") + "</div>"; }).join("") + (d.nights.length < 6 ? "<button type=button class=ghost id=addn>+ Add another night</button>" : "");
    if (n === 3) body = "<h1>Where</h1>" +
      '<div id=vbox' + (d.secret ? " hidden" : "") + '><label for=venue>Venue</label><input type=text id=venue maxlength=120 value="' + esc(d.venue) + '" placeholder="e.g. Sublevel"></div>' +
      '<label for=city>City</label><input type=text id=city list=citylist autocomplete=off autocapitalize=words value="' + esc(d.city) + '" placeholder="Start typing, like Peoria"><datalist id=citylist></datalist>' +
      "<label class=toggle><input type=checkbox id=sec" + (d.secret ? " checked" : "") + "> Secret location. Ticket holders get the address by email.</label>" +
      '<div id=rbox' + (d.secret ? "" : " hidden") + '><label for=svenue>Venue, kept private</label><input type=text id=svenue maxlength=120 value="' + esc(d.secret_venue) + '">' +
        '<label for=saddr>Street address, kept private</label><input type=text id=saddr maxlength=200 autocomplete=street-address value="' + esc(d.secret_address) + '">' +
        '<label>Day the address goes out</label>' + datePick("rev", d.reveal_date, today) + '<p class=note>Never shows on your page. We email it to every ticket holder at noon that day.</p></div>';
    if (n === 4) body = "<h1>Age</h1><div class=choice>" + ["18+", "21+", "All ages"].map(function (a) { return '<button type=button data-age="' + a + '" aria-pressed="' + (d.age === a) + '">' + a + "</button>"; }).join("") + "</div>";
    if (n === 5) {
      if (!d.tickets.length) d.tickets = d.nights.map(function (x, i) { return { name: d.nights.length > 1 ? "Night " + (i + 1) : "General admission", nights: [i], tiers: [{ name: "General", price: "", qty: "" }] }; });
      body = "<h1>Tickets</h1><p class=lead>Set the price you want. The buyer pays the fee on top.</p>" + d.tickets.map(function (t, i) {
        var many = t.tiers.length > 1;
        return '<div class=ticket><label for="tn' + i + '">Ticket name</label><input type=text id="tn' + i + '" maxlength=60 value="' + esc(t.name) + '">' +
          (d.nights.length > 1 ? '<label>Good for</label><div class=nights>' + d.nights.map(function (x, j) { return '<button type=button data-tn="' + i + '" data-nn="' + j + '" aria-pressed="' + (t.nights.indexOf(j) >= 0) + '">Night ' + (j + 1) + "</button>"; }).join("") + "</div>" : "") +
          (many ? "<p class=note>Prices sell in this order. When one sells out, the next one starts.</p>" : "") +
          t.tiers.map(function (r, k) { var key = i + "-" + k;
            return '<div class="tier' + (many ? " many" : "") + '">' +
              (many ? '<label for="rn' + key + '">Price name</label><input type=text id="rn' + key + '" maxlength=40 value="' + esc(r.name) + '" placeholder="e.g. Early bird">' : "") +
              '<div class=row2><div><label for="rp' + key + '">Price $</label><input type=number inputmode=decimal min=1 step=0.01 id="rp' + key + '" data-fee="' + key + '" value="' + esc(r.price) + '"></div>' +
              '<div><label for="rq' + key + '">How many</label><input type=number inputmode=numeric min=1 id="rq' + key + '" value="' + esc(r.qty) + '"></div></div>' +
              '<small class=fee id="fee' + key + '">' + buyerPays(r.price) + "</small>" +
              (many ? '<button type=button class=linkbtn data-rmp="' + key + '">Remove this price</button>' : "") + "</div>"; }).join("") +
          (t.tiers.length < 6 ? '<button type=button class=linkbtn data-addt="' + i + '">+ Add a price, like early bird</button>' : "") +
          (d.tickets.length > 1 ? '<button type=button class=linkbtn data-rmt="' + i + '">Remove this ticket</button>' : "") + "</div>"; }).join("") +
        '<button type=button class=ghost id=addt>+ Add a ticket' + (d.nights.length > 1 ? ", like an all-nights pass" : ", like VIP") + "</button>";
    }
    app.innerHTML = head + body + '<button class=btn type=button id=next>' + (n < 5 ? "Next" : "Save show") + '</button><p class=msg role=status></p>';
    wireTop();
    if (n === 3) cities().then(function (l) { var dl = document.getElementById("citylist"); if (dl) dl.innerHTML = l.map(function (c) { return '<option value="' + esc(c) + '">'; }).join(""); });
    app.querySelectorAll("[data-fee]").forEach(function (el) { el.oninput = function () { var f = document.getElementById("fee" + el.getAttribute("data-fee")); if (f) f.textContent = buyerPays(el.value); }; });
    function collect() {
      var v = function (i) { var el = document.getElementById(i); return el ? el.value : ""; };
      if (n === 1) d.name = v("q").trim();
      if (n === 2) d.nights = d.nights.map(function (x, i) { return { date: v("nd" + i), doors: v("no" + i), ends: v("ne" + i) }; });
      if (n === 3) { d.city = v("city"); d.secret = document.getElementById("sec").checked; d.venue = v("venue"); d.reveal_date = v("rev"); d.secret_venue = v("svenue"); d.secret_address = v("saddr"); }
      if (n === 5) d.tickets.forEach(function (t, i) { t.name = v("tn" + i); t.tiers.forEach(function (r, k) { var key = i + "-" + k; if (document.getElementById("rn" + key)) r.name = v("rn" + key); r.price = v("rp" + key); r.qty = v("rq" + key); }); });
    }
    app.onclick = function (e) {
      var el = e.target.closest("button"); if (!el) return;
      if (calTap(el)) return;
      if (el.id === "addn") { collect(); var last = d.nights[d.nights.length - 1] || {}; d.nights.push({ date: nextDay(last.date), doors: last.doors || "21:00", ends: last.ends || "02:00" }); question(id, n); }
      else if (el.hasAttribute("data-rmn")) { collect(); d.nights.splice(+el.getAttribute("data-rmn"), 1); d.tickets = []; question(id, n); }
      else if (el.hasAttribute("data-age")) { d.age = el.getAttribute("data-age"); app.querySelectorAll("[data-age]").forEach(function (b) { b.setAttribute("aria-pressed", b === el); }); }
      else if (el.hasAttribute("data-tn")) { collect(); var t = d.tickets[+el.getAttribute("data-tn")], j = +el.getAttribute("data-nn"), at = t.nights.indexOf(j); if (at >= 0) { if (t.nights.length > 1) t.nights.splice(at, 1); } else t.nights.push(j); t.nights.sort(); question(id, n); }
      else if (el.hasAttribute("data-addt")) {
        // An extra price goes first and is named Early bird: prices sell top to bottom, and early bird is the usual one.
        collect(); var tt = d.tickets[+el.getAttribute("data-addt")];
        if (tt.tiers.length === 1) tt.tiers.unshift({ name: "Early bird", price: "", qty: "" }); else tt.tiers.push({ name: "", price: "", qty: "" });
        question(id, n);
      }
      else if (el.hasAttribute("data-rmp")) { collect(); var p = el.getAttribute("data-rmp").split("-"), tk = d.tickets[+p[0]]; tk.tiers.splice(+p[1], 1); if (tk.tiers.length === 1 && !tk.tiers[0].name) tk.tiers[0].name = "General"; question(id, n); }
      else if (el.hasAttribute("data-rmt")) { collect(); d.tickets.splice(+el.getAttribute("data-rmt"), 1); question(id, n); }
      else if (el.id === "addt") { collect(); d.tickets.push({ name: d.nights.length > 1 ? "All-nights pass" : "VIP", nights: d.nights.map(function (x, i) { return i; }), tiers: [{ name: "General", price: "", qty: "" }] }); question(id, n); }
    };
    var sec = document.getElementById("sec"); if (sec) sec.onchange = function () { document.getElementById("vbox").hidden = sec.checked; document.getElementById("rbox").hidden = !sec.checked; };
    var cityIn = document.getElementById("city"); if (cityIn) cityIn.onblur = function () { cities().then(function () { var c = tidyCity(cityIn.value); if (!c.error) cityIn.value = c.city; }); };
    document.getElementById("next").onclick = function () {
      collect();
      if (n === 1 && !d.name) return say("Give it a name.", true);
      if (n === 2 && d.nights.some(function (x) { return !x.date || !x.doors; })) return say("Every night needs a date and a doors time.", true);
      if (n === 3) {
        var btn = this;
        return cities().then(function () {
          var c = tidyCity(d.city);
          if (!c.city) return say("Add the city.", true);
          if (c.error) return say(c.error, true);
          d.city = c.city; var ci = document.getElementById("city"); if (ci) ci.value = c.city;
          if (d.secret && !d.reveal_date) return say("Pick the day the address goes out.", true);
          if (!d.secret && !d.venue.trim()) return say("Add the venue, or turn on secret location.", true);
          btn.disabled = true; go("#show/" + id + "/4");
        });
      }
      if (n === 4 && !d.age) return say("Pick one.", true);
      if (n === 5) {
        var half = d.tickets.some(function (t) { return t.tiers.some(function (r) { return !!r.price !== !!r.qty; }); });
        if (half) return say("Each price needs a dollar amount and how many.", true);
        if (d.tickets.some(function (t) { return !t.tiers.some(function (r) { return r.price && r.qty; }); })) return say("Each ticket needs a price and how many.", true);
      }
      if (n < 5) return go("#show/" + id + "/" + (n + 1));
      say("Saving…");
      var details = { name: d.name, city: d.city, venue: d.venue, secret: d.secret, reveal_date: d.reveal_date, age: d.age, nights: d.nights,
        secret_venue: d.secret ? d.secret_venue : "", secret_address: d.secret ? d.secret_address : "",
        tickets: d.tickets.map(function (t) { return { name: t.name, nights: t.nights, tiers: t.tiers.filter(function (r) { return r.price && r.qty; }) }; }) };
      call("show-save", id === "new" ? { company: company().id, details: details } : { show: id, details: details })
        .then(function (r) { draft = null; return load().then(function () { go("#art/" + r.show.id); }); }).catch(function (x) { say(x.message, true); });
    };
  }

  // ---------- show art (event kit) ----------
  function art(id) {
    var s = showById(id); if (!s) return go(homeHref());
    var k = JSON.parse(JSON.stringify(s.kit || {})); k.flyers = k.flyers || []; k.figures = k.figures || [];
    var more = !!(k.hero || k.logo || k.video || k.links || k.figures.some(Boolean));
    var onward = function () { return company().paid_ready ? "#send/" + s.id : "#paid"; };
    function draw(warnFor, warn) {
      var md = document.getElementById("more"); if (md) more = md.open;
      var lk = document.getElementById("links"); if (lk) k.links = lk.value;
      app.innerHTML = top(homeHref()) + stepHead(2, "Your flyer") + "<h1>Drop in your flyer</h1><p class=lead>For <b>" + esc(s.name) + "</b>. Any size works. We build the page around it.</p>" +
        s.nights.map(function (n, i) { return drop("flyer" + i, s.nights.length > 1 ? n.label + " flyer" : "Your flyer", "flyer", k.flyers[i]); }).join("") +
        "<details id=more" + (more ? " open" : "") + "><summary>Got more art? Add it here (optional)</summary>" +
        drop("hero", "Background art", "hero", k.hero) +
        s.nights.map(function (n, i) { return drop("figure" + i, (s.nights.length > 1 ? n.label + " " : "") + "cutout or character", "figure", k.figures[i]); }).join("") +
        drop("logo", "A logo just for this show", "logo", k.logo) + drop("video", "Teaser video", "video", k.video) +
        '<label for=links>Or paste a link to your art</label><textarea id=links rows=3 placeholder="Google Drive or Dropbox link. We\'ll upload it for you.">' + esc(k.links || "") + "</textarea></details>" +
        '<button class=btn type=button id=save>Next</button><button class=linkbtn type=button id=skip>No flyer yet? Skip for now</button><p class=msg role=status></p>';
      wireTop();
      document.getElementById("skip").onclick = function () { go(onward()); };
      if (warnFor) { if (warn) warns[warnFor] = warn; else delete warns[warnFor]; }
      Object.keys(warns).forEach(function (k) { var w = document.querySelector("#d-" + k + " .st"); if (w && w.textContent.indexOf("Uploaded") >= 0) { w.textContent = "✓ Uploaded. " + warns[k]; w.className = "st warn"; } });
      app.querySelectorAll(".drop input").forEach(function (i) { i.onchange = function () { upload(i, { show: s.id }, function (key, url, warn) { set(key, url); draw(key, warn); }); }; });
      app.querySelectorAll("[data-clear]").forEach(function (x) { x.onclick = function (e) { e.stopPropagation(); set(x.getAttribute("data-clear"), null); draw(); }; });
      document.getElementById("save").onclick = function () {
        k.links = document.getElementById("links").value; say("Saving…");
        call("kit-save", { show: s.id, kit: k }).then(function (r) { s.kit = r.kit; return load(); }).then(function () { go(onward()); }).catch(function (x) { say(x.message, true); });
      };
    }
    function set(key, url) {
      var m = key.match(/^(flyer|figure)(\d)$/);
      if (m) { var arr = m[1] === "flyer" ? k.flyers : k.figures; while (arr.length <= +m[2]) arr.push(null); arr[+m[2]] = url; }
      else if (url) k[key] = url; else delete k[key];
    }
    draw();
  }

  // ---------- show music: what the music bar plays on this show's page ----------
  var PL = (C.supabaseUrl || "") + "/functions/v1/playlist";
  function music(id) {
    var s = showById(id); if (!s) return go(homeHref());
    var pl = null;
    function draw() {
      var own = pl.mode === "upload", full = pl.tracks.length >= (pl.max || 20);
      app.innerHTML = top(homeHref()) + "<h1>Show music</h1><p class=lead>What plays on the page for <b>" + esc(s.name) + "</b>. It always plays in a random order.</p>" +
        '<div class=choice><button type=button data-mode=subduction aria-pressed="' + !own + '">Subduction tracks</button><button type=button data-mode=upload aria-pressed="' + own + '">My own tracks</button></div>' +
        (own ? (pl.tracks.length ? "<p class=note>Every track needs a cover picture. It shows in the music bar while the track plays.</p>" : "") +
          pl.tracks.map(function (t, i) { return '<div class="card ptrack' + (t.art_path ? "" : " need") + '">' +
            '<div class="drop tcover" id=cv' + i + '><span class=thumb' + (t.art_url ? ' style="background-image:url(' + "'" + esc(t.art_url) + "'" + ')"' : "") + '></span><span><b>' + (t.art_path ? "Cover" : "Add a cover (required)") + '</b><small>JPG, PNG or WebP. Square works best.</small><small class=st>' + (t.art_path ? "Tap to change" : "Tap to add") + '</small><div class=bar2></div></span><input type=file accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" aria-label="Cover for track ' + (i + 1) + '" data-cv="' + i + '"></div>' +
            '<label for=tt' + i + '>Track ' + (i + 1) + ' title</label><input type=text id=tt' + i + ' maxlength=80 value="' + esc(t.title) + '"><label for=ta' + i + '>Artist</label><input type=text id=ta' + i + ' maxlength=80 value="' + esc(t.artist || "") + '"><button type=button class=linkbtn data-rm="' + i + '">Remove</button></div>'; }).join("") +
          (full ? "<p class=note>That's the most a show can have.</p>" : '<div class=drop id=d-track><span class=thumb></span><span><b>Add a track</b><small>MP3, WAV or M4A, up to 50 MB. You add its cover next.</small><small class=st>Tap to add</small><div class=bar2></div></span><input type=file accept=".mp3,.wav,.m4a,audio/mpeg,audio/wav,audio/mp4" aria-label="Add a track"></div>') +
          "<p class=note>Only upload music and pictures you have the right to share.</p>"
          : "<p class=note>Your page plays a random mix of Subduction's tracks. Nothing to upload.</p>") +
        '<button class=btn type=button id=save>Save music</button><p class=msg role=status></p>' + linkBox() +
        "<h2>From your artists</h2>" + artistLinkCard(s) + ((pl.artist_tracks || []).length ? pl.artist_tracks.map(function (t) { return "<div class=card><b>" + esc(t.title) + "</b><small>" + esc(t.artist || "") + (t.free_download ? " · free download on" : "") + '</small><button type=button class=linkbtn data-arm="' + esc(t.id) + '">Remove</button></div>'; }).join("")
          : "<p class=note>Artists with an artist pass can add their own tracks. They show up here and go straight into the mix.</p>");
      wireTop(); wireLinks();
      wireArtistLink(); app.querySelectorAll("[data-arm]").forEach(function (b) { b.onclick = function () { keep(); b.disabled = true; api(PL, { a: "artist-remove", show: s.id, id: b.getAttribute("data-arm") }).then(function (r) { pl.artist_tracks = r.artist_tracks; draw(); }).catch(function (x) { say(x.message, true); }); }; });
      app.querySelectorAll("[data-mode]").forEach(function (b) { b.onclick = function () { keep(); pl.mode = b.getAttribute("data-mode"); draw(); }; });
      app.querySelectorAll("[data-rm]").forEach(function (b) { b.onclick = function () { keep(); pl.tracks.splice(+b.getAttribute("data-rm"), 1); draw(); }; });
      var inp = app.querySelector("#d-track input"); if (inp) inp.onchange = function () { add(inp); };
      app.querySelectorAll("[data-cv]").forEach(function (el) { el.onchange = function () { cover(el, +el.getAttribute("data-cv")); }; });
      document.getElementById("save").onclick = function () {
        keep();
        var missing = pl.mode === "upload" ? pl.tracks.filter(function (t) { return !t.art_path; }).length : 0;
        if (missing) { var first = app.querySelector(".ptrack.need"); if (first) first.scrollIntoView({ block: "center" }); return say(missing === 1 ? "One track still needs a cover picture." : missing + " tracks still need a cover picture.", true); }
        say("Saving…");
        api(PL, { a: "save", show: s.id, mode: pl.mode, tracks: pl.tracks }).then(function (r) { pl.mode = r.mode; pl.tracks = r.tracks; flash = "Music saved."; go(homeHref()); }).catch(function (x) { say(x.message, true); });
      };
    }
    // Track links: paste a SoundCloud, Drive or Dropbox link (or any link) and we load the tracks for them. Saved the moment they add or remove one.
    var KINDS = [["SoundCloud", /(^|\.)soundcloud\.com$/], ["Google Drive", /^(drive|docs)\.google\.com$/], ["Dropbox", /(^|\.)dropbox\.com$/], ["Spotify", /^open\.spotify\.com$/], ["Bandcamp", /(^|\.)bandcamp\.com$/], ["YouTube", /(^|\.)youtube\.com$|^youtu\.be$/], ["Mixcloud", /(^|\.)mixcloud\.com$/], ["WeTransfer", /(^|\.)wetransfer\.com$|^we\.tl$/]];
    function kindOf(u) { var h = ""; try { h = new URL(u).hostname.toLowerCase().replace(/^www\./, ""); } catch (e) {} for (var i = 0; i < KINDS.length; i++) if (KINDS[i][1].test(h)) return KINDS[i][0]; return h || "Link"; }
    function linkBox() {
      var L = (s.kit && s.kit.music_links) || [];
      return "<h2>Or drop a link</h2><p class=note>SoundCloud, Google Drive, Dropbox or any link to your tracks. We load them onto your page for you.</p>" +
        L.map(function (u, i) {
          var k = kindOf(u), sc = k === "SoundCloud";
          return '<div class="card mlink"><div class=who><b>' + esc(k) + '</b><button type=button class=linkbtn data-lrm="' + i + '">Remove</button></div>' +
            (sc ? '<iframe title="SoundCloud player" loading=lazy allow="autoplay" src="https://w.soundcloud.com/player/?url=' + encodeURIComponent(u) + '&color=%23b6ff00&auto_play=false&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false"></iframe>' : "") +
            '<a class=streetcode href="' + esc(u) + '" target=_blank rel="noopener noreferrer">' + esc(u.replace(/^https:\/\/(www\.)?/, "")) + "</a></div>"; }).join("") +
        (L.length >= 10 ? "<p class=note>That's the most a show can have.</p>" : '<div class=ticket><label for=ml>Paste a link</label><input type=url id=ml inputmode=url autocapitalize=off spellcheck=false placeholder="soundcloud.com/you/your-set"><button class=btn type=button id=mladd>Add link</button></div>') +
        "<p class=msg role=status id=mlmsg></p>";
    }
    function wireLinks() {
      var msg = function (t, bad) { var m = document.getElementById("mlmsg"); if (m) { m.textContent = t || ""; m.className = "msg" + (bad ? " bad" : ""); } };
      var send = function (list, done) {
        msg("Saving…");
        api(FN, { a: "music-links", show: s.id, company: s.company_id, links: list }).then(function (r) { s.kit = s.kit || {}; if (r.links.length) s.kit.music_links = r.links; else delete s.kit.music_links; keep(); draw(); msg(done); var box = document.getElementById("mlmsg"); if (box) box.scrollIntoView({ block: "center" }); })
          .catch(function (x) { msg(x.message, true); });
      };
      var add = document.getElementById("mladd"), inp = document.getElementById("ml");
      if (add) { add.onclick = function () { var v = inp.value.trim(); if (!v) return msg("Paste a link first.", true); send(((s.kit && s.kit.music_links) || []).concat([v]), "Link added."); };
        inp.onkeydown = function (e) { if (e.key === "Enter") { e.preventDefault(); add.onclick(); } }; }
      app.querySelectorAll("[data-lrm]").forEach(function (b) { b.onclick = function () { var L = ((s.kit && s.kit.music_links) || []).slice(); L.splice(+b.getAttribute("data-lrm"), 1); send(L, "Link removed."); }; });
    }
    function keep() { pl.tracks.forEach(function (t, i) { var a = document.getElementById("tt" + i), b = document.getElementById("ta" + i); if (a) t.title = a.value.trim(); if (b) t.artist = b.value.trim(); }); }
    function add(input) {
      var f = input.files[0]; if (!f) return;
      var box = input.closest(".drop"), st = box.querySelector(".st"), bar = box.querySelector(".bar2"), ext = (f.name.split(".").pop() || "").toLowerCase();
      if (["mp3", "wav", "m4a"].indexOf(ext) < 0) { st.textContent = "Use an MP3, WAV or M4A."; st.className = "st warn"; return; }
      if (f.size > 50 * 1048576) { st.textContent = "That track is over 50 MB. Export it as a 320 kbps MP3 and it will fit."; st.className = "st warn"; return; }
      st.textContent = "Uploading…"; st.className = "st"; keep();
      api(PL, { a: "upload-url", show: s.id, ext: ext }).then(function (r) {
        return new Promise(function (ok, no) {
          var x = new XMLHttpRequest(); x.open("PUT", r.upload_url, true); x.setRequestHeader("Content-Type", r.content_type);
          x.upload.onprogress = function (e) { if (e.lengthComputable) bar.style.width = Math.round(e.loaded / e.total * 100) + "%"; };
          x.onload = function () { x.status < 300 ? ok(r.path) : no(new Error("Upload failed. Try again.")); }; x.onerror = function () { no(new Error("Upload failed. Check your connection.")); };
          x.send(f);
        });
      }).then(function (path) { pl.tracks.push({ path: path, title: f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").slice(0, 80), artist: "" }); draw();
          var last = app.querySelector("#cv" + (pl.tracks.length - 1)); if (last) last.scrollIntoView({ block: "center" }); say("Track added. Now add its cover picture."); })
        .catch(function (e) { st.textContent = e.message; st.className = "st warn"; });
    }
    // A cover for one of the promoter's own tracks: uploaded straight to storage, previewed right away.
    function cover(input, i) {
      var f = input.files[0]; if (!f) return;
      var box = input.closest(".drop"), st = box.querySelector(".st"), bar = box.querySelector(".bar2"), ext = (f.name.split(".").pop() || "").toLowerCase().replace("jpeg", "jpg");
      if (["jpg", "png", "webp"].indexOf(ext) < 0) { st.textContent = "Use a JPG, PNG or WebP."; st.className = "st warn"; return; }
      if (f.size > 10 * 1048576) { st.textContent = "That picture is over 10 MB. Try a smaller one."; st.className = "st warn"; return; }
      st.textContent = "Uploading…"; st.className = "st"; keep();
      api(PL, { a: "upload-url", show: s.id, ext: ext, kind: "art" }).then(function (r) {
        return new Promise(function (ok, no) {
          var x = new XMLHttpRequest(); x.open("PUT", r.upload_url, true); x.setRequestHeader("Content-Type", r.content_type);
          x.upload.onprogress = function (e) { if (e.lengthComputable) bar.style.width = Math.round(e.loaded / e.total * 100) + "%"; };
          x.onload = function () { x.status < 300 ? ok(r.path) : no(new Error("Upload failed. Try again.")); }; x.onerror = function () { no(new Error("Upload failed. Check your connection.")); };
          x.send(f);
        });
      }).then(function (path) { pl.tracks[i].art_path = path; try { pl.tracks[i].art_url = URL.createObjectURL(f); } catch (e) {} draw(); say(""); })
        .catch(function (e) { st.textContent = e.message; st.className = "st warn"; });
    }
    app.innerHTML = top(homeHref()) + "<h1>Show music</h1><p class=msg role=status>Loading…</p>"; wireTop();
    api(PL + "?a=get&show=" + s.id).then(function (r) { pl = r; draw(); }).catch(function (x) { say(x.message, true); });
  }

  // ---------- get paid ----------
  function paid() {
    var co = company();
    var fs = firstShow(), nextHref = fs ? "#send/" + fs.id : homeHref();
    app.innerHTML = top(homeHref()) + stepHead(3, "Get paid") + "<h1>Get paid</h1>" + (co.paid_ready ? "<p class=lead>&#10003; You're all set. Ticket money goes straight to your own account.</p><p class=note>" + StackSavings.stripeNote() + "</p>" + '<a class=btn href="' + nextHref + '">' + (fs ? "Next: send my show" : "Done") + "</a>"
      : "<p class=lead>Ticket money goes straight to your own bank. Stripe is the payment company that sends it. It takes about 5 minutes and you'll need your bank details.</p><p class=note>Subduction never holds your money.</p>" +
        (company().can_manage ? '<button class=btn type=button id=st>Connect my bank</button>' : "<p class=note>Only the crew's owner can do this step.</p>") +
        (fs ? '<a class=linkbtn href="' + nextHref + '">Do this later and send my show now</a>' : "")) + "<p class=msg role=status></p>";
    wireTop();
    // Just back from Stripe (or still waiting on it): ask Stripe where things stand.
    if (!co.paid_ready && co.can_manage) api(CONNECT + "?a=status&company=" + co.id).then(function (r) { if (r.charges_enabled) { co.paid_ready = true; paid(); } else if (r.connected) say("Stripe is still checking your details. This can take a few minutes."); }).catch(function () {});
    var b = document.getElementById("st");
    if (b) b.onclick = function () { say("Opening Stripe…"); api(CONNECT, { a: "start", company: co.id }).then(function (r) { location.href = r.url; })
      // A promoter never sees a raw message from the payment company. If bank setup isn't open on our side yet, say so plainly.
      .catch(function (x) { say(/platform profile|dashboard\.stripe|Connect|isn't open/i.test(x.message) ? "Bank setup isn't open just yet. We'll email you when it opens. You can still send your show now." : x.message, true); }); };
  }

  // ---------- send to Subduction ----------
  // After a show is sent: what they sent, their link, where it stands, and what they can do while they wait.
  function doneScreen(s, co) {
    var money = function (c) { return "$" + (c / 100).toFixed(c % 100 ? 2 : 0); };
    var when = s.nights.map(function (n) { var d = n.starts_at ? new Date(n.starts_at) : null;
      return esc(n.label) + (d ? " · doors " + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }).replace(":00", "") + " Central" : ""); }).join("<br>");
    var where = s.secret ? "Secret location" + (s.city ? ", " + esc(s.city) : "") : [s.venue, s.city].filter(Boolean).map(esc).join(", ");
    var tix = s.tickets.map(function (t) { return t.tiers.map(function (r) { return esc(t.name) + (t.tiers.length > 1 ? " · " + esc(r.name) : "") + " · " + money(r.price_cents) + (r.qty ? " <span class=dim>(" + r.qty + ")</span>" : ""); }).join("<br>"); }).join("<br>");
    var link = "subduction.art/" + s.slug, kit = s.kit || {};
    var hasFlyer = !!((kit.flyers || []).some(Boolean) || kit.links), brandDone = !!(co.brand && (co.brand.logo || (co.brand.colors && co.brand.colors.accent)));
    var stage = s.live ? 4 : s.review_status === "approved" ? 3 : 2;
    var step = function (n, t, d) { return '<li class="' + (n < stage ? "done" : n === stage ? "next" : "") + '"><span class=n>' + (n < stage ? "&#10003;" : n) + "</span><span><b>" + t + "</b><small>" + d + "</small></span></li>"; };
    var extra = function (ok, t, d, href, cta) { return '<div class="card todo' + (ok ? " ok" : "") + '" data-href="' + href + '"><b>' + (ok ? "&#10003; " : "") + t + "</b><small>" + d + "</small>" + (ok ? "" : '<span class=go>' + cta + " &rarr;</span>") + "</div>"; };
    return "<div class=qnum>" + (s.live ? "Live" : "Sent") + "</div><h1>" + (s.live ? "You're live" : "We've got it") + "</h1><p class=lead>" +
      (s.live ? "<b>" + esc(s.name) + "</b> is up and selling. Share your link everywhere." : "<b>" + esc(s.name) + "</b> is with us. Nothing else you have to do right now. We'll email you the moment your page is ready to look over.") + "</p>" +
      '<div class=linkbox><small>Your link</small><b>' + link + '</b><button type=button class=ghostbtn id=copy>Copy link</button><small class=dim>' + (s.live ? "Your page is live at this link." : "It works once your page goes live. You can start telling people now.") + "</small></div>" +
      "<h2>Where it's at</h2><ol class=\"steps plain\">" + step(1, "Sent to us", "Got it, thanks.") + step(2, "We build your page", "Usually within a day.") +
        step(3, "You look it over", "We email you a preview. Tell us what to change.") + step(4, "It goes live", "Tickets go on sale at your link.") + "</ol>" +
      "<h2>What you sent</h2><div class=\"card summary\"><b>" + esc(s.name) + "</b>" +
        (when ? "<div><span class=lbl>When</span>" + when + "</div>" : "") + (where ? "<div><span class=lbl>Where</span>" + where + (s.age ? " · " + esc(s.age) : "") + "</div>" : "") +
        (tix ? "<div><span class=lbl>Tickets</span>" + tix + "</div>" : "") + "<div><span class=lbl>Flyer</span>" + (hasFlyer ? "Added" : "None yet. We'll start your page in acid green.") + "</div>" +
        '<a class=linkbtn href="#show/' + s.id + '/1">Change something</a></div>' +
      (co.paid_ready ? "" : "<h2>Before tickets go on sale</h2>" + extra(false, "Get paid", "Connect your bank. Ticket money goes straight to you.", "#paid", "Connect my bank")) +
      "<h2>Make it yours <span class=dim>(optional)</span></h2>" +
        extra(hasFlyer, "Your flyer", hasFlyer ? "Added." : "Drop it in so your page uses your art.", "#art/" + s.id, "Add my flyer") +
        extra(brandDone, "Your logo and colors", brandDone ? "Added. Every page of yours uses them." : "So your page looks like you, not like us.", "#brand", "Add them") +
        extra(false, "Your show music", "Play your own tracks on your page, or a mix of ours.", "#music/" + s.id, "Pick music") +
      '<p class=note>Questions? Email <a href="mailto:hello@subduction.art">hello@subduction.art</a>.</p>';
  }

  function send(id) {
    var s = showById(id); if (!s) return go(homeHref());
    var co = company(), hasFlyer = !!(s.kit && ((s.kit.flyers || []).some(Boolean) || s.kit.links));
    var line = function (ok, t, d, href) { return '<li class="' + (ok ? "done" : "") + '"' + (href ? ' data-href="' + href + '"' : "") + '><span class=n>' + (ok ? "&#10003;" : "!") + "</span><span><b>" + t + "</b><small>" + d + "</small></span></li>"; };
    app.innerHTML = top(homeHref()) + (s.checklist.submitted
      ? doneScreen(s, co)
      : stepHead(4, "Send it") + "<h1>Send your show</h1><p class=lead>We build your page and email you when it's ready to look over.</p><ol class=steps>" +
        line(!!s.checklist.details, "Your show", esc(s.name), "#show/" + s.id + "/1") +
        line(hasFlyer, "Your flyer", hasFlyer ? "Added" : "None yet. Your page starts in acid green.", "#art/" + s.id) +
        line(co.paid_ready, "Get paid", co.paid_ready ? "Bank connected" : "Not connected yet. You need this before tickets go on sale.", "#paid") + "</ol>" +
        '<button class=btn type=button id=go' + (s.checklist.details ? "" : " disabled") + ">Send my show</button>") + "<p class=msg role=status></p>";
    app.querySelectorAll("[data-href]").forEach(function (el) { el.onclick = function () { go(el.getAttribute("data-href")); }; });
    wireTop();
    var b = document.getElementById("go");
    var cp = document.getElementById("copy");
    if (cp) cp.onclick = function () { var t = "https://subduction.art/" + s.slug; (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { cp.textContent = "Copied"; }, function () { cp.textContent = t; }); };
    if (b) b.onclick = function () { say("Sending…"); call("submit", { show: s.id }).then(function () { return load(); }).then(function () { send(id); }).catch(function (x) { say(x.message, true); }); };
  }

  function links(id) {
    var s = showById(id); if (!s) return go(homeHref());
    function money(cents) { return "$" + ((Number(cents) || 0) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
    function paint(d) {
      if (!d || d.ready === false) {
        app.innerHTML = top(homeHref()) + "<h1>Street team</h1><p class=lead>" + esc(s.name) + "</p><p class=note>" + esc((d && d.error) || "Street team links are not ready yet.") + "</p>";
        wireTop(); return;
      }
      var list = (d.rows || []).slice().sort(function (x, y) { return (y.tickets || 0) - (x.tickets || 0); });
      var sum = function (k) { return list.reduce(function (n, r) { return n + (Number(r[k]) || 0); }, 0); };
      var sold = sum("tickets"), best = Math.max.apply(null, list.map(function (r) { return r.tickets || 0; }).concat([1]));
      var totals = list.length ? '<div class="tiles st3"><div><b>' + sold.toLocaleString("en-US") + '</b><span class=lbl>Sold by your team</span></div><div><b>' + money(sum("revenue_cents")).replace(/\.\d\d$/, "") + '</b><span class=lbl>Ticket money</span></div><div><b>' + money(sum("owed_cents")).replace(/\.00$/, "") + "</b><span class=lbl>You owe</span></div></div>" : "";
      var rows = list.map(function (r, i) {
        var seller = "link.html?e=" + encodeURIComponent(s.slug) + "&c=" + encodeURIComponent(r.code);
        return '<div class="card seller"><div class=who><i>' + (i + 1) + "</i><b>" + esc(r.label) + (r.saved ? "" : " (not saved yet)") + "</b><strong>" + (r.tickets || 0).toLocaleString("en-US") + " sold</strong></div>" +
          '<div class=meter><u style="width:' + (r.tickets ? Math.max(4, Math.round(r.tickets / best * 100)) : 0) + '%"></u></div>' +
          "<small>" + money(r.revenue_cents) + " in tickets · " + (r.owed_cents == null ? "No payout set" : "You owe " + money(r.owed_cents)) + "</small>" +
          '<div class=linkrow><span class=streetcode>' + esc(String(r.link).replace("https://", "")) + '</span><button type=button class=ghostbtn data-copy="' + esc(r.link) + '">Copy</button></div>' +
          '<a class=linkbtn href="' + seller + '">Open ' + esc(r.label) + "'s seller page</a></div>";
      }).join("");
      var how = list.length ? "" : '<ol class="steps plain"><li><span class=n>1</span><span><b>Add a seller</b><small>A name is all it takes. They get their own ticket link.</small></span></li><li><span class=n>2</span><span><b>They share it</b><small>Every ticket bought through their link counts for them.</small></span></li><li><span class=n>3</span><span><b>You see who sold what</b><small>Set a payout per ticket and we add up what you owe. We never send money.</small></span></li></ol>';
      app.innerHTML = top(homeHref()) + "<h1>Street team</h1><p class=lead>A link for each seller on <b>" + esc(s.name) + "</b>. See who sold what.</p>" + totals + how + rows +
        "<h2>Add a seller</h2><div class=ticket>" +
        '<label for=sl-name>Seller name</label><input type=text id=sl-name maxlength=60 placeholder="DJ Name">' +
        '<label for=sl-pay>Payout per ticket, optional</label><input type=text id=sl-pay inputmode=decimal placeholder="2.50">' +
        '<details><summary>Pick your own link code</summary><label for=sl-code>Link code</label><input type=text id=sl-code maxlength=32 placeholder="Made from the name if blank" autocapitalize=off spellcheck=false></details>' +
        '<button class=btn type=button id=sl-save>Add seller</button></div><p class=msg role=status></p>' + (d.line ? "<p class=note>" + esc(d.line) + "</p>" : "");
      wireTop();
      app.querySelectorAll("[data-copy]").forEach(function (b) {
        b.onclick = function () {
          var t = b.getAttribute("data-copy");
          (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { b.textContent = "Copied"; }, function () { say(t); });
        };
      });
      document.getElementById("sl-save").onclick = function () {
        say("Saving…");
        call("street-save", { show: id, label: document.getElementById("sl-name").value, code: document.getElementById("sl-code").value, payout: document.getElementById("sl-pay").value.trim() })
          .then(function (r) { paint(r); say("Saved."); })
          .catch(function (x) { say(x.message, true); });
      };
    }
    app.innerHTML = top(homeHref()) + "<h1>Street team</h1><p class=lead>" + esc(s.name) + "</p><p class=msg role=status>Loading…</p>";
    wireTop();
    api(FN + "?a=street&show=" + encodeURIComponent(id)).then(paint).catch(function (x) {
      app.innerHTML = top(homeHref()) + "<h1>Street team</h1><p class=lead>" + esc(s.name) + '</p><p class="msg bad">' + esc(x.message) + "</p>";
      wireTop();
    });
  }

  // ---------- Message my crowd: write, review, then press Send. Nothing goes out before that last button ----------
  var crowdDraft = { show: "", subject: "", body: "", next_date: "" };
  function crowd(id) {
    var co = company(), mine = me.shows.filter(function (s) { return s.company_id === co.id && s.review_status !== "draft"; });
    var s = showById(id) || null;
    if (!s || s.company_id !== co.id) {
      app.innerHTML = top(homeHref()) + "<h1>Message my crowd</h1><p class=lead>Pick the show whose buyers you want to write to.</p>" +
        (mine.length ? mine.map(function (x) { return '<div class=card data-href="#crowd/' + x.id + '"><b>' + esc(x.name) + "</b><small>Email the people who bought tickets.</small></div>"; }).join("") : "<p class=note>You have no shows with buyers yet.</p>") + "<p class=msg role=status></p>";
      wireTop(); app.querySelectorAll("[data-href]").forEach(function (el) { el.onclick = function () { go(el.getAttribute("data-href")); }; });
      return;
    }
    if (crowdDraft.show !== s.id) crowdDraft = { show: s.id, subject: "", body: "", next_date: "" };
    function write() {
      app.innerHTML = top(homeHref()) + '<div class=qnum>Step 1 of 2 · Write</div><h1>Message my crowd</h1><p class=lead>This goes to people who bought tickets to ' + esc(s.name) + ' and are still subscribed. You review it before anything is sent.</p>' +
        '<label for=cd>Next date you are announcing (optional)</label><input type=text id=cd maxlength=60 value="' + esc(crowdDraft.next_date) + '" placeholder="Fri Mar 12 at the warehouse">' +
        '<label for=cs>Subject</label><input type=text id=cs maxlength=140 value="' + esc(crowdDraft.subject) + '">' +
        '<label for=cb>Message</label><textarea id=cb rows=10 maxlength=5000>' + esc(crowdDraft.body) + '</textarea>' +
        '<button class=btn type=button id=next>Review</button><p class=note>Review shows you how many people will get it. Nothing is sent yet.</p><p class=msg role=status></p>';
      wireTop();
      var keep = function () { crowdDraft.next_date = document.getElementById("cd").value; crowdDraft.subject = document.getElementById("cs").value; crowdDraft.body = document.getElementById("cb").value; };
      ["cd", "cs", "cb"].forEach(function (i) { document.getElementById(i).oninput = keep; });
      document.getElementById("next").onclick = function () {
        keep();
        if (!crowdDraft.subject.trim() || !crowdDraft.body.trim()) return say("Add a subject and a message.", true);
        var b = this; b.disabled = true; say("Counting…");
        call("crowd-count", { show: s.id }).then(function (r) { review(r.count); }).catch(function (x) { say(x.message, true); b.disabled = false; });
      };
    }
    function review(n) {
      var ok = n > 0;
      app.innerHTML = top() + '<div class=qnum>Step 2 of 2 · Review</div><h1>Check it, then send</h1>' +
        '<div class=card><small>Goes to</small><b>' + n + (n === 1 ? " person" : " people") + '</b><small>Buyers of ' + esc(s.name) + ' who are still subscribed.</small></div>' +
        (crowdDraft.next_date ? '<div class=card><small>Next date</small><b>' + esc(crowdDraft.next_date) + "</b></div>" : "") +
        '<div class=card><small>Subject</small><b>' + esc(crowdDraft.subject) + '</b></div>' +
        '<div class=card><small>Message</small><div style="white-space:pre-wrap;margin-top:6px">' + esc(crowdDraft.body) + '</div></div>' +
        '<p class=note>Every email has an unsubscribe link and our mailing address. You can send one message a day.</p>' +
        (ok ? '<button class=btn type=button id=go>Send to ' + n + (n === 1 ? " person" : " people") + '</button>' : '<p class=note>Nobody to send to for this show yet.</p>') +
        '<button class=ghost type=button id=back>Back, don\'t send</button><p class=msg role=status></p>';
      var out = document.getElementById("out"); if (out) out.onclick = signOut;
      document.getElementById("back").onclick = write;
      var g = document.getElementById("go");
      if (g) g.onclick = function () {
        g.disabled = true; document.getElementById("back").disabled = true; say("Sending. This can take a minute.");
        call("crowd-send", { show: s.id, subject: crowdDraft.subject, body: crowdDraft.body, next_date: crowdDraft.next_date }).then(function (r) {
          crowdDraft = { show: s.id, subject: "", body: "", next_date: "" };
          app.innerHTML = top(homeHref()) + "<h1>" + (r.stopped ? "Stopped early" : "Sent") + "</h1><p class=lead>" + (r.stopped
            ? "The email service asked us to slow down, so we stopped. " + r.sent + " of " + r.total + " went out. The rest were not sent. Wait a day before you try again." : r.sent + " of " + r.total + " sent.") + "</p><a class=btn href=\"" + homeHref() + "\">Back</a>";
          wireTop();
        }).catch(function (x) { say(x.message, true); g.disabled = false; document.getElementById("back").disabled = false; });
      };
    }
    write();
  }

  function load() { return api(FN + "?a=me").then(function (r) { me = r; if (!coId || !me.companies.some(function (c) { return c.id === coId; })) coId = (me.companies[0] || {}).id || ""; }); }
  function route() {
    app.onclick = null; warns = {};
    // The shared public header and footer show on the signed-out start screen only.
    document.body.classList.toggle("in", !!tok);
    if (!tok) return signin();
    if (!me) return load().then(route).catch(function (e) { if (tok) app.innerHTML = '<p class="msg bad">' + esc(e.message) + "</p>"; });
    var h = location.hash.replace(/^#/, "").split("/");
    window.scrollTo(0, 0);
    if (h[0] === "co" && h[1]) { coId = h[1]; return home(); }
    if (me.owner && !h[0]) return promoters();
    if (h[0] === "brand") return brand();
    if (h[0] === "show") return question(h[1] || "new", h[2]);
    if (h[0] === "art") return art(h[1]);
    if (h[0] === "music") return music(h[1]);
    if (h[0] === "paid") return paid();
    if (h[0] === "send") return send(h[1]);
    if (h[0] === "links") return links(h[1]);
    if (h[0] === "crowd") return crowd(h[1]);
    if (h[0] === "more") return more();
    home();
  }
  window.addEventListener("hashchange", route);
  // Arriving from the invite email: trade the one-time link for a session, then open their checklist.
  var invite = (location.hash.match(/^#invite=([0-9a-f-]+\.[0-9a-f]+)$/) || [])[1];
  if (invite) {
    try { history.replaceState(null, "", location.pathname); } catch (e) {}
    app.innerHTML = "<p class=lead>Signing you in…</p>";
    call("redeem", { invite: invite, referral_code: (function () { var p = String(((window.Stack && Stack.attr) || {}).pref || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8); return /^[a-z0-9]{8}$/.test(p) ? p : null; })() }).then(function (r) { tok = r.token; try { localStorage.setItem(KEY, tok); } catch (e) {} me = null; route(); })
      .catch(function (x) { tok = ""; signin(); say(x.message, true); });
    return;
  }
  // Back from Stripe: refresh where things stand.
  if (/stripe=/.test(location.search)) { try { history.replaceState(null, "", location.pathname + "#paid"); } catch (e) {} }
  route();
})();
