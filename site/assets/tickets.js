/* Event page: what's on, what's on sale, and checkout through Stripe without leaving the page. */
(function () {
  var C = window.STACK || {}, FN = (C.supabaseUrl || "") + "/functions/v1/tickets";
  var $ = function (id) { return document.getElementById(id); };
  var q = new URLSearchParams(location.search);
  var slug = (q.get("e") || "underground").replace(/[^a-z0-9-]/gi, "").toLowerCase();
  var data = null, cart = {}, checkout = null;
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var usd = function (c) { return "$" + (c / 100).toFixed(c % 100 ? 2 : 0); };
  var time = function (iso) { return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }).replace(":00", ""); };

  // Promoter links: ?ref=name tracks who sent them; ?code=XYZ fills in a promo code.
  var ref = (q.get("ref") || "").slice(0, 80);
  try { if (ref) sessionStorage.setItem("tix_ref", ref); else ref = sessionStorage.getItem("tix_ref") || ""; } catch (e) {}
  if (q.get("code")) { $("bpromo").value = q.get("code").slice(0, 30); $("promoBox").open = true; }

  // The $1 "test" ticket only shows on the private test link (?test=1).
  var TEST = q.get("test") === "1";
  // Ad tags (T.O.F.T.U.'s own IDs, set up by the build). Never allowed to stop the page or checkout.
  function trk(n, a) { try { if (window.Trk && Trk[n]) Trk[n](a); } catch (e) {} }

  function vis(d) { if (d && d.types && !TEST) d.types = d.types.filter(function (t) { return t.slug !== "test"; }); return d; }

  // ---- live checks on email + phone ----
  var EMAIL_OK = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;
  var FIX = { "gmial.com": "gmail.com", "gmai.com": "gmail.com", "gmal.com": "gmail.com", "gmail.co": "gmail.com", "gmail.con": "gmail.com", "gamil.com": "gmail.com", "gnail.com": "gmail.com",
    "yaho.com": "yahoo.com", "yahoo.co": "yahoo.com", "yahoo.con": "yahoo.com", "hotmial.com": "hotmail.com", "hotmail.co": "hotmail.com", "hotmail.con": "hotmail.com",
    "icloud.co": "icloud.com", "icloud.con": "icloud.com", "iclod.com": "icloud.com", "outlok.com": "outlook.com", "outlook.co": "outlook.com", "outlook.con": "outlook.com" };
  function phoneDigits(v) { return String(v || "").replace(/\D/g, ""); }
  function phoneOk(v) { var d = phoneDigits(v); return d.length === 10 || (d.length === 11 && d[0] === "1") || (/^\s*\+/.test(v) && d.length >= 11 && d.length <= 15); }
  function hint(input, el, cls, html) { input.classList.toggle("ok", cls === "ok"); input.classList.toggle("bad", cls === "bad"); el.className = "hint " + (cls || ""); el.innerHTML = html || ""; }
  function checkEmail(final) {
    var i = $("bemail"), h = $("hemail"); if (!i || !h) return true;
    var v = i.value.trim(); if (!v) { hint(i, h, "", ""); return false; }
    var dom = v.split("@")[1] || "", fix = FIX[dom.toLowerCase()];
    if (fix) { hint(i, h, "bad", 'Did you mean <button type="button" class="fixit">' + esc(v.split("@")[0] + "@" + fix) + "</button>?"); return false; }
    if (EMAIL_OK.test(v)) { hint(i, h, "ok", "&#10003; Looks good"); return true; }
    hint(i, h, final ? "bad" : "", final ? "That email doesn't look complete." : ""); return false;
  }
  function checkPhone(final) {
    var i = $("bphone"), h = $("hphone"); if (!i || !h) return true;
    var v = i.value; if (!v.trim()) { hint(i, h, "", ""); return false; }
    if (phoneOk(v)) { hint(i, h, "ok", "&#10003; Looks good"); return true; }
    hint(i, h, final ? "bad" : "", final ? "Enter a 10-digit phone number." : ""); return false;
  }
  if ($("bphone")) $("bphone").addEventListener("input", function () {
    var i = this, v = i.value;
    // US numbers format themselves as (309) 555-0142; anything starting with + is left as typed.
    if (!/^\s*\+/.test(v)) {
      var d = phoneDigits(v); if (d.length === 11 && d[0] === "1") d = d.slice(1); d = d.slice(0, 10);
      var f = d.length > 6 ? "(" + d.slice(0, 3) + ") " + d.slice(3, 6) + "-" + d.slice(6) : d.length > 3 ? "(" + d.slice(0, 3) + ") " + d.slice(3) : d;
      if (f !== v) i.value = f;
    }
    checkPhone(false);
  });
  if ($("bphone")) $("bphone").addEventListener("blur", function () { checkPhone(true); });
  if ($("bemail")) { $("bemail").addEventListener("input", function () { checkEmail(false); }); $("bemail").addEventListener("blur", function () { checkEmail(true); }); }
  if ($("hemail")) $("hemail").addEventListener("click", function (e) {
    if (e.target.classList.contains("fixit")) { $("bemail").value = e.target.textContent; checkEmail(true); $("bphone") && $("bphone").focus(); }
  });

  function load() {
    return fetch(FN + "?e=" + slug).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || "Not found"); return vis(j); }); });
  }

  function render() {
    var ev = data.event;
    // The /underground/ page keeps its search title and headline from the HTML (T.O.F.T.U. wording for Google).
    if (slug !== "underground") document.title = ev.name + " · Tickets";
    if (ev.poster_url) { $("poster").src = ev.poster_url; $("poster").hidden = false; }
    if (slug !== "underground") $("name").textContent = ev.name;
    var map = ev.address ? "https://maps.google.com/?q=" + encodeURIComponent(ev.address) : null;
    // Centered, flyer-style: the dates in the night colors, then one small info line.
    var dates = data.nights.map(function (n, i) { return '<span class="d' + (i % 2 ? 2 : 1) + '">' + esc(n.label) + "</span>"; }).join(' <span class="plus">+</span> ');
    var place = ev.location_secret ? "Secret location · " + esc(ev.city || "") : esc(ev.venue || "") + (ev.city ? " · " + esc(ev.city) : "");
    $("where").innerHTML = '<div class="dates">' + dates + '</div><div class="infoline">' + place + (ev.age ? " · " + esc(ev.age) : "") + "</div>" +
      (ev.location_secret ? '<div class="addr">Address drops Thu Jan 7 · emailed to ticket holders.</div>'
        : (ev.address ? '<div class="addr"><a href="' + map + '" target="_blank" rel="noopener">' + esc(ev.address) + "</a></div>" : ""));
    $("nights").innerHTML = data.nights.map(function (n, i) {
      var ch = i % 2 ? '<img class="char" src="assets/toftu/jumper.webp" alt="" width="330" height="505" loading="lazy" decoding="async">' : '<img class="char" src="assets/toftu/energy-orange.webp" alt="" width="330" height="539" loading="lazy" decoding="async">';
      return '<div class="nw"><div class="night' + (i % 2 ? " n2" : "") + '">' + ch + '<img class="eye" src="assets/toftu/eye-' + (i % 2 ? "sat" : "fri") + '.webp" alt="" width="160" height="160" loading="lazy" decoding="async"><h3>' + esc(n.label) + "</h3>" +
        (n.starts_at ? '<div class="when">Doors ' + time(n.starts_at) + (n.ends_at ? " – " + time(n.ends_at) : "") + "</div>" : "") +
        ((n.lineup || []).length
          ? "<ul>" + n.lineup.map(function (a) { return "<li>" + esc(a.name) + (a.note ? "<small>" + esc(a.note) + "</small>" : "") + "</li>"; }).join("") + "</ul>"
          : '<p class="soon">Lineup coming soon</p>') + "</div></div>";
    }).join("");
    // Phased release: the flyers name the lineup, so they only show once a lineup is published.
    // The partner strip with the unblurred logos goes up with the lineup reveal, not before.
    var pl = document.querySelector("img.partners");
    if (pl && data.nights.some(function (n) { return (n.lineup || []).length; })) pl.src = "assets/toftu/partners-live.webp";
    // A secret act (shown as one "Headliner TBA" line) keeps them hidden too: the flyers name everyone.
    // Flyers uploaded on the staff page replace the built-in ones, night by night. Staff upload the
    // blurred versions while an act is secret, so uploaded flyers show then too; the built-in ones don't.
    var up = data.nights.filter(function (n) { return n.flyer_url; });
    $("flyers").hidden = !data.nights.some(function (n) { return (n.lineup || []).length; }) ||
      (!up.length && data.nights.some(function (n) { return (n.lineup || []).some(function (a) { return a.tba; }); }));
    if (up.length) $("flyers").innerHTML = up.map(function (n) {
      // Show the small local thumb; the full upload is only the click-through link.
      var thumb = n.flyer_url;
      return '<a href="' + esc(n.flyer_url) + '" target="_blank" rel="noopener"><img src="' + thumb + '" alt="' + esc(n.label) + ' flyer" width="480" height="600" loading="lazy"></a>';
    }).join("");
    renderTypes();
    $("loading").hidden = true; $("ev").hidden = false;
  }

  // Night one's eye is orange, night two's is violet; a pass shows both.
  function eyes(idx) {
    return '<span class="eyes">' + idx.map(function (i) { return '<img src="assets/toftu/eye-' + (i % 2 ? "sat" : "fri") + '.webp" alt="" width="160" height="160" loading="lazy" decoding="async">'; }).join("") + "</span>";
  }
  // All-in price: every price on the page includes the card fee (FTC fee rule), using the same
  // formula as checkout, so what fans see is what they pay.
  var cardFee = function (c) { return c > 0 ? Math.ceil((c + 30) / (1 - 0.029)) - c : 0; };
  var allIn = function (c) { return c + cardFee(c); };
  function renderTypes() {
    var open = data.event.sales_open && data.stripe_key;
    $("types").innerHTML = data.types.map(function (t) {
      var n = cart[t.slug] || 0, tier = t.tier, max = Math.min(t.left, data.event.max_per_order);
      var line = !open ? "On sale soon" : t.sold_out ? "Sold out" :
        (t.tier_count > 1 ? esc(tier.name) + " · " + tier.left + " left at this price" + (t.next_tier ? " <s>then " + usd(allIn(t.next_tier.price_cents)) + "</s>" : "") : t.left + " left");
      // The 2-Day Pass doesn't show how many are left. Limits still apply, and Sold out still shows.
      if (open && !t.sold_out && t.night_ids.length > 1) line = "";
      var low = open && tier && tier.left <= 10;
      var idx = t.night_ids.map(function (id) { return data.nights.findIndex(function (x) { return x.id === id; }); });
      var tone = idx.length > 1 ? " tp" : idx[0] % 2 ? " t2" : " t1";
      return '<div class="type' + tone + (n ? " on" : "") + (t.sold_out ? " out" : "") + '">' +
        "<div><h4>" + eyes(idx) + esc(t.name) + "</h4>" + (t.blurb ? '<div class="b">' + esc(t.blurb) + "</div>" : "") + "</div>" +
        '<div class="price">' + (tier ? usd(allIn(tier.price_cents)) + '<small>fees incl.</small>' : "") + "</div>" +
        (line ? '<div class="tier' + (low ? " low" : "") + '">' + line + "</div>" : "") +
        // Nothing picked yet: one big Add button. After that, the minus and plus.
        (open && !t.sold_out && !n ? '<button type="button" class="add" data-s="' + t.slug + '" data-d="1" aria-label="Add ' + esc(t.name) + '"' + (max < 1 ? " disabled" : "") + ">Add</button>" :
          open && !t.sold_out ? '<div class="qty"><button type="button" data-s="' + t.slug + '" data-d="-1" aria-label="One less"' + (n ? "" : " disabled") + '>&minus;</button><b>' + n +
          '</b><button type="button" data-s="' + t.slug + '" data-d="1" aria-label="One more"' + (n >= max ? " disabled" : "") + ">+</button></div>" : "") +
        "</div>";
    }).join("");
    $("buy").hidden = !open;
    updateTotal();
  }

  // Estimate only: the server prices each ticket by its place in line, so a cart that
  // crosses into the next tier is shown with the exact split before paying.
  function updateTotal() {
    var total = 0, fee = 0, count = 0;
    data.types.forEach(function (t) {
      var n = cart[t.slug] || 0; if (!n || !t.tier) return;
      var atTier = Math.min(n, t.tier.left), rest = n - atTier, next = t.next_tier ? t.next_tier.price_cents : t.tier.price_cents;
      total += atTier * t.tier.price_cents + rest * next;
      fee += atTier * cardFee(t.tier.price_cents) + rest * cardFee(next);
      count += n;
    });
    $("total").textContent = usd(total + fee);
    $("feeNote").textContent = fee ? "All-in. Includes " + usd(fee) + " card processing fee" : "";
    $("go").disabled = !count;
    $("go").textContent = count ? "Checkout · " + count + " ticket" + (count > 1 ? "s" : "") : "Pick tickets";
  }

  $("types").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-s]"); if (!b) return;
    var s = b.getAttribute("data-s"), all = 0;
    Object.keys(cart).forEach(function (k) { all += cart[k]; });
    var d = Number(b.getAttribute("data-d"));
    if (d > 0 && all >= data.event.max_per_order) { $("bmsg").textContent = "Max " + data.event.max_per_order + " tickets per order."; return; }
    cart[s] = Math.max(0, (cart[s] || 0) + d);
    $("bmsg").textContent = "";
    renderTypes();
  });

  function loadStripe() {
    if (window.Stripe) return Promise.resolve(window.Stripe);
    return new Promise(function (ok, no) {
      var s = document.createElement("script"); s.src = "https://js.stripe.com/v3/";
      s.onload = function () { ok(window.Stripe); }; s.onerror = function () { no(new Error("Couldn't load checkout. Check your connection.")); };
      document.head.appendChild(s);
    });
  }

  // Resume tokens prove this browser owns an unpaid checkout, so Change tickets / refresh can start again.
  var RESUME_KEY = "tix_resume_" + slug, going = false;
  function readResume() {
    try {
      var raw = JSON.parse(localStorage.getItem(RESUME_KEY) || "[]");
      return Array.isArray(raw) ? raw.filter(function (x) { return x && x.s && x.t; }) : [];
    } catch (e) { return []; }
  }
  function saveResume(j) {
    if (!j || !j.session_id || !j.resume) return;
    var list = readResume().filter(function (x) { return x.s !== j.session_id; });
    list.push({ s: j.session_id, t: j.resume });
    try { localStorage.setItem(RESUME_KEY, JSON.stringify(list)); } catch (e) {}
  }
  function dropResume(sid) {
    var list = readResume().filter(function (x) { return x.s !== sid; });
    try {
      if (list.length) localStorage.setItem(RESUME_KEY, JSON.stringify(list));
      else localStorage.removeItem(RESUME_KEY);
    } catch (e) {}
  }
  function dropPaid(p) {
    var ids = (p && p.drop_sessions) || [];
    if (p && p.session_id) ids = ids.concat([p.session_id]);
    ids.forEach(dropResume);
  }

  function startCheckout(items, name, email, phone, tries) {
    $("go").disabled = true; $("bmsg").textContent = "Holding your tickets...";
    var sent = readResume();
    Promise.all([
      fetch(FN, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ a: "checkout", e: slug, items: items, name: name, email: email, phone: phone, promo: $("bpromo").value.trim() || null, ref: ref || null, resume: sent, final: !!($("bfinal") && $("bfinal").checked) }) })
        .then(function (r) { return r.json().then(function (j) {
          if (!r.ok) { var er = new Error(j.error || "Something went wrong."); er.payload = j; throw er; }
          (j.drop_sessions || []).forEach(dropResume);
          saveResume(j);
          return j;
        }); }),
      loadStripe(),
    ]).then(function (res) {
      var secret = res[0].client_secret, stripe = window.Stripe(data.stripe_key);
      return stripe.initEmbeddedCheckout({ fetchClientSecret: function () { return Promise.resolve(secret); } });
    }).then(function (c) {
      checkout = c; going = false; $("buy").hidden = true; $("types").hidden = true; $("payWrap").hidden = false; $("bmsg").textContent = "";
      c.mount("#checkout"); $("payWrap").scrollIntoView({ behavior: "smooth" });
    }).catch(function (err) {
      var p = err.payload || {};
      if (p.paid && p.session_id) { going = false; dropPaid(p); showDone(p.session_id); return; }
      if (p.retry && tries < 3) { setTimeout(function () { startCheckout(items, name, email, phone, tries + 1); }, 400); return; }
      going = false; $("bmsg").textContent = err.message; $("go").disabled = false;
      load().then(function (d) { data = d; renderTypes(); }).catch(function () {});
    });
  }

  $("buy").addEventListener("submit", function (e) {
    e.preventDefault();
    if (going) return;
    var items = Object.keys(cart).filter(function (k) { return cart[k] > 0; }).map(function (k) { return { slug: k, qty: cart[k] }; });
    var name = $("bname").value.trim(), email = $("bemail").value.trim(), phone = $("bphone") ? $("bphone").value.trim() : "";
    if (!items.length) return;
    if (name.split(/\s+/).length < 2) { $("bmsg").textContent = "Add your full name (first and last)."; $("bname").focus(); return; }
    if (!checkEmail(true)) { $("bmsg").textContent = "Check your email address."; $("bemail").focus(); return; }
    if (!checkPhone(true)) { $("bmsg").textContent = "Add a phone number we can reach you at."; $("bphone").focus(); return; }
    // A cached page can be missing the box, so only ask when it's there.
    if ($("bfinal") && !$("bfinal").checked) { $("bmsg").textContent = "Check the box to agree that all sales are final."; $("bfinal").focus(); return; }
    going = true;
    trk("checkout");
    startCheckout(items, name, email, phone, 0);
  });

  // Going back keeps the resume token so the next checkout can replace this unpaid hold.
  $("back").addEventListener("click", function () {
    if (checkout) { checkout.destroy(); checkout = null; }
    going = false;
    $("payWrap").hidden = true; $("types").hidden = false; $("buy").hidden = false; $("go").disabled = false;
    load().then(function (d) { data = d; renderTypes(); }).catch(function () {});
  });

  // Back from Stripe: wait for the payment to land, then show the tickets.
  function showDone(sid) {
    $("shop").hidden = true; $("done").hidden = false;
    $("done").innerHTML = '<div class="done"><h2>Almost...</h2><p class="lead">Confirming your payment.</p></div>';
    var tries = 0, paidSent = false;
    (function poll() {
      fetch(FN + "?a=order&s=" + encodeURIComponent(sid)).then(function (r) { return r.json(); }).then(function (o) {
        if (o.status === "paid" && o.tickets && o.tickets.length) {
          $("done").innerHTML = '<div class="done"><h2>You\'re in.</h2><p class="lead">Tickets sent to ' + esc(o.email) + '. Save them now, or open them from the email at the door.</p>' +
            '<div class="tlinks">' + o.tickets.map(function (t) { return '<a href="ticket.html?t=' + t.token + '"><span>' + esc(t.type) + "</span><b>" + t.code + "</b></a>"; }).join("") + "</div></div>";
          try { history.replaceState(null, "", location.pathname + "?e=" + slug); } catch (e) {}
          dropResume(sid);
          // Value and currency only. No order, email or ticket detail goes to the ad tools.
          if (!paidSent) { paidSent = true; trk("pix"); trk("purchase", o.total_cents); }
        } else if (++tries < 30) setTimeout(poll, 2000);
        else $("done").innerHTML = '<div class="done"><h2>Payment received?</h2><p class="lead">Your tickets are on their way by email. If nothing arrives in 10 minutes, reply to any of our emails or DM us and we\'ll sort it.</p></div>';
      }).catch(function () { if (++tries < 30) setTimeout(poll, 2000); });
    })();
  }

  // Built page may carry a snapshot (#evt-data) so nights and prices paint with no network wait.
  // The live fetch then replaces it quietly; live data wins (sold out, price changes).
  var snap = null;
  try {
    var el = $("evt-data");
    if (el) { snap = vis(JSON.parse(el.textContent)); if (!(snap && snap.event && snap.nights && snap.types) || snap.event.slug && snap.event.slug !== slug) snap = null; }
  } catch (e) { snap = null; }
  if (snap) { data = snap; render(); }
  var sid = q.get("s"), doneShown = false;
  var viewSent = false;
  function afterFirst() {
    if (!doneShown && sid && /^cs_/.test(sid)) { doneShown = true; showDone(sid); }
    else if (!viewSent && !doneShown) { viewSent = true; trk("view"); }
  }
  if (snap) afterFirst();
  (window.__tix ? window.__tix.then(vis) : load()).then(function (d) {
    data = d; render(); afterFirst();
  }).catch(function (e) {
    if (snap) return; // keep the snapshot on screen if the refresh fails
    $("loading").textContent = e.message === "Not found" ? "That show isn't here." : "Couldn't load. Refresh to try again.";
  });
})();
