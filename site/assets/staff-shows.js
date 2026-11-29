/* Staff: promoter shows (approve, send back, go live) and the ticket and price editor.
   Talks to the page function with the same staff token the rest of the staff page uses.
   admin.js calls StaffShows.list(el) and StaffShows.tickets(el, slug). */
(function () {
  var S = window.Stack, C = S.C, esc = S.esc;
  var BASE = (C.supabaseUrl || "") + "/functions/v1/", PAGE = BASE + "page", DOOR = BASE + "door";
  function tok() { try { return localStorage.getItem("stack_admin"); } catch (e) { return null; } }
  function req(url, body) {
    var o = { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json" } };
    var t = tok(); if (t) o.headers["x-admin-token"] = t;
    if (body) o.body = JSON.stringify(body);
    return fetch(url, o).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.error || "Something went wrong. Try again.");
        return j;
      });
    });
  }
  var usd = function (c) { c = c || 0; return "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 }); };
  var dollars = function (c) { return String(Math.round(c) / 100); };
  var STATUS = { submitted: ["Sent in", "Waiting on your yes"], approved: ["Approved", "Not selling yet"], rejected: ["Sent back", "Waiting on the promoter"], draft: ["Draft", "Promoter is still filling it in"] };

  // ================= promoter shows =================
  var shows = [];
  function count() { return req(PAGE + "?a=requests").then(function (d) { shows = d.shows || []; return shows.filter(function (s) { return s.status === "submitted"; }).length; }); }
  function have(ok, label) { return '<span class="sh-have' + (ok ? " on" : "") + '">' + (ok ? "✓ " : "") + esc(label) + "</span>"; }
  function card(s) {
    var st = STATUS[s.status] || [s.status, ""];
    var meta = [s.starts_at ? S.fmtDate(s.starts_at) : "No date", s.venue, s.city].filter(Boolean).join(" · ");
    var tix = s.tickets.map(function (t) {
      return "<small><b>" + esc(t.name) + "</b> " + t.tiers.map(function (r) { return usd(r.price_cents) + " × " + r.qty; }).join(", then ") + (t.on_sale ? "" : " · off sale") + "</small>";
    }).join("") || "<small>No tickets yet</small>";
    var studio = "studio.html?e=" + encodeURIComponent(s.slug);
    var acts = "";
    if (s.status === "approved") {
      if (!s.published) acts = '<a class="ui-go" href="' + studio + '">Build the page in Studio</a>';
      else if (!s.promoter.paid_ready) acts = '<p class="ui-note">Page is up. Sales can open once ' + esc(s.promoter.name) + " connects Stripe.</p>";
      else acts = '<button type="button" class="ui-go" data-sh="live">Turn sales on</button>';
      acts += '<nav class="ui-alt"><a href="' + studio + '">Studio</a><button type="button" data-sh="tickets">Tickets and prices</button><button type="button" data-sh="back">Send back</button></nav>';
    } else {
      acts = '<button type="button" class="ui-go" data-sh="approve">Approve</button>' +
        '<nav class="ui-alt"><button type="button" data-sh="back">Send back</button><button type="button" data-sh="tickets">Tickets and prices</button><a href="' + studio + '">Studio</a></nav>';
    }
    return '<article class="sh-card" data-slug="' + esc(s.slug) + '">' +
      '<p class="ui-k"><span class="ui-live' + (s.status === "submitted" ? "" : " off") + '">' + esc(st[0]) + "</span> · " + esc(st[1]) + "</p>" +
      '<h2 class="sh-name">' + esc(s.name) + "</h2>" +
      '<p class="ui-meta">' + esc(meta) + "</p>" +
      '<p class="ui-meta">' + esc(s.promoter.name) + (s.promoter.email ? " · " + esc(s.promoter.email) : "") + "</p>" +
      (s.note && s.status === "rejected" ? '<p class="sh-note">Your note: ' + esc(s.note) + "</p>" : "") +
      '<div class="sh-haves">' + have(s.nights.length, s.nights.length > 1 ? s.nights.length + " nights" : "Date and time") + have(s.tickets.length, "Tickets") +
      have(s.kit.flyer, "Flyer") + have(s.published, "Page published") + have(s.promoter.paid_ready, "Stripe connected") + "</div>" +
      ((s.kit.music_links || []).length ? '<p class="ui-meta">Track links to load: ' + s.kit.music_links.map(function (u) { return /^https:\/\//.test(u) ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer nofollow">' + esc(u.replace(/^https:\/\/(www\.)?/, "").slice(0, 40)) + "</a>" : ""; }).join(" · ") + "</p>" : "") +
      '<div class="sh-tix">' + tix + "</div>" + acts +
      '<form class="sh-back" hidden><label class="ui-fl">What needs to change. The promoter gets this by email.<textarea class="ui-field" maxlength="1000" rows="3" placeholder="The flyer is low quality. Send a bigger one."></textarea></label>' +
      '<button type="submit" class="ui-go">Send it back</button></form>' +
      '<div class="sh-ted" hidden></div><p class="ui-note sh-msg" role="status"></p></article>';
  }
  function list(el) {
    el.innerHTML = '<p class="ui-note">Loading...</p>';
    return count().then(function () {
      if (!shows.length) { el.innerHTML = '<p class="ui-note">Nothing waiting. Promoter shows land here when they send them in.</p>'; return; }
      var groups = [["submitted", "Waiting on you"], ["approved", "Approved, not selling yet"], ["rejected", "Sent back"], ["draft", "Promoters still working"]];
      el.innerHTML = groups.map(function (g) {
        var rows = shows.filter(function (s) { return s.status === g[0]; });
        return rows.length ? '<p class="ui-lab">' + g[1] + " (" + rows.length + ")</p>" + rows.map(card).join("") : "";
      }).join("");
    }).catch(function (err) { el.innerHTML = '<p class="ui-note">' + esc(err.message) + "</p>"; });
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-sh]"); if (!b) return;
    var c = b.closest(".sh-card"), slug = c.getAttribute("data-slug"), msg = c.querySelector(".sh-msg"), go = b.getAttribute("data-sh");
    var s = shows.filter(function (x) { return x.slug === slug; })[0];
    if (go === "back") { var f = c.querySelector(".sh-back"); f.hidden = !f.hidden; if (!f.hidden) f.querySelector("textarea").focus(); return; }
    if (go === "tickets") { var t = c.querySelector(".sh-ted"); t.hidden = !t.hidden; if (!t.hidden) tickets(t, slug); return; }
    if (go === "approve") {
      if (!window.Staff.sure(b, s.name + " gets approved. It can sell once its page is published and sales are on.")) return;
      b.disabled = true; msg.textContent = "Approving...";
      req(PAGE, { a: "approve", e: slug }).then(function () { list(c.parentNode); }).catch(function (err) { b.disabled = false; msg.textContent = err.message; });
    }
    if (go === "live") {
      if (!window.Staff.sure(b, "Sales turn on for " + s.name + " now. The page starts selling right away.")) return;
      b.disabled = true; msg.textContent = "Turning sales on...";
      req(DOOR + "?e=" + encodeURIComponent(slug) + "&a=settings", { sales_open: true }).then(function () { msg.textContent = "On sale. It now lives in Shows."; setTimeout(function () { list(c.parentNode); }, 1500); })
        .catch(function (err) { b.disabled = false; msg.textContent = err.message; });
    }
  });
  document.addEventListener("submit", function (e) {
    var f = e.target.closest(".sh-back"); if (!f) return;
    e.preventDefault();
    var c = f.closest(".sh-card"), slug = c.getAttribute("data-slug"), msg = c.querySelector(".sh-msg"), note = f.querySelector("textarea").value.trim();
    if (note.length < 4) { msg.textContent = "Say what needs to change."; return; }
    f.querySelector("button").disabled = true; msg.textContent = "Sending...";
    req(PAGE, { a: "send-back", e: slug, note: note }).then(function (r) {
      msg.textContent = r.mailed ? "Sent back. The promoter has your note by email." : "Sent back. The email didn't go out, so tell them yourself.";
      setTimeout(function () { list(c.parentNode); }, 1800);
    }).catch(function (err) { f.querySelector("button").disabled = false; msg.textContent = err.message; });
  });

  // ================= tickets and prices =================
  var eds = {};
  function tierRow(r) {
    return '<div class="te-tier"><input class="ui-field te-tn" value="' + esc(r.name || "") + '" placeholder="Early bird" maxlength="40" aria-label="Price name">' +
      '<input class="ui-field te-tp" value="' + esc(r.price_cents ? dollars(r.price_cents) : "") + '" inputmode="decimal" placeholder="$" aria-label="Price in dollars">' +
      '<input class="ui-field te-tq" value="' + esc(r.qty || "") + '" inputmode="numeric" placeholder="How many" aria-label="How many at this price">' +
      '<button type="button" class="te-x" data-te="rm-tier" aria-label="Remove this price">✕</button></div>';
  }
  function typeBox(t, nights) {
    var nb = nights.length > 1 ? '<div class="te-nights">' + nights.map(function (n) {
      return '<label><input type="checkbox" class="te-n" value="' + esc(n.id) + '"' + (!t.nights || !t.nights.length || t.nights.indexOf(n.id) >= 0 ? " checked" : "") + "> " + esc(n.label) + "</label>";
    }).join("") + "</div>" : "";
    return '<div class="te-type" data-id="' + esc(t.id || "") + '">' +
      '<label class="ui-fl">Ticket name<input class="ui-field te-name" value="' + esc(t.name || "") + '" maxlength="60" placeholder="General admission"></label>' +
      '<p class="ui-note">' + (t.id ? (t.taken || 0) + " taken so far. Price steps sell in order, top first." : "New ticket. Price steps sell in order, top first.") + "</p>" +
      '<div class="te-head"><span>Price name</span><span>Price</span><span>How many</span><span></span></div>' +
      '<div class="te-tiers">' + (t.tiers.length ? t.tiers : [{}]).map(tierRow).join("") + "</div>" +
      '<button type="button" class="ui-sm" data-te="add-tier">Add a price step</button>' + nb +
      '<label class="te-on"><input type="checkbox" class="te-sale"' + (t.on_sale !== false ? " checked" : "") + "> On sale</label></div>";
  }
  function tickets(el, slug) {
    el.innerHTML = '<p class="ui-note">Loading tickets...</p>';
    return req(PAGE + "?a=tickets&e=" + encodeURIComponent(slug)).then(function (d) {
      eds[slug] = d;
      if (d.locked) { el.innerHTML = '<p class="ui-note">' + esc(d.note) + "</p>"; return; }
      el.innerHTML = '<form class="te" data-slug="' + esc(slug) + '" novalidate>' + d.types.map(function (t) { return typeBox(t, d.nights); }).join("") +
        '<button type="button" class="ui-sm" data-te="add-type">Add a ticket type</button>' +
        '<p class="ui-note">Changes show on the ticket page right away. Tickets already sold keep the price people paid.</p>' +
        '<button type="submit" class="ui-go">Save tickets and prices</button><p class="ui-note te-msg" role="status"></p></form>';
    }).catch(function (err) { el.innerHTML = '<p class="ui-note">' + esc(err.message) + "</p>"; });
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-te]"); if (!b) return;
    var f = b.closest(".te"), go = b.getAttribute("data-te");
    if (go === "add-tier") { b.previousElementSibling.insertAdjacentHTML("beforeend", tierRow({})); b.previousElementSibling.lastElementChild.querySelector("input").focus(); }
    if (go === "rm-tier") { var box = b.closest(".te-tiers"); if (box.children.length > 1) b.closest(".te-tier").remove(); }
    if (go === "add-type") { b.insertAdjacentHTML("beforebegin", typeBox({ tiers: [] }, eds[f.getAttribute("data-slug")].nights)); b.previousElementSibling.querySelector(".te-name").focus(); }
  });
  document.addEventListener("submit", function (e) {
    var f = e.target.closest(".te"); if (!f) return;
    e.preventDefault();
    var slug = f.getAttribute("data-slug"), msg = f.querySelector(".te-msg");
    var types = [].map.call(f.querySelectorAll(".te-type"), function (box) {
      return { id: box.getAttribute("data-id") || undefined, name: box.querySelector(".te-name").value.trim(), on_sale: box.querySelector(".te-sale").checked,
        nights: [].filter.call(box.querySelectorAll(".te-n"), function (x) { return x.checked; }).map(function (x) { return x.value; }),
        tiers: [].map.call(box.querySelectorAll(".te-tier"), function (r) {
          return { name: r.querySelector(".te-tn").value.trim(), price: r.querySelector(".te-tp").value.replace(/[$,\s]/g, ""), qty: r.querySelector(".te-tq").value.replace(/[,\s]/g, "") };
        }).filter(function (r) { return r.name || r.price || r.qty; }) };
    }).filter(function (t) { return t.id || t.name || t.tiers.length; });
    var btn = f.querySelector("button[type=submit]"); btn.disabled = true; msg.textContent = "Saving...";
    req(PAGE, { a: "tickets", e: slug, types: types }).then(function () {
      msg.textContent = "Saved."; btn.disabled = false;
      if (window.StaffShows.onSaved) window.StaffShows.onSaved(slug);
    }).catch(function (err) { btn.disabled = false; msg.textContent = err.message; });
  });

  window.StaffShows = { list: list, count: count, tickets: tickets, onSaved: null };
})();
