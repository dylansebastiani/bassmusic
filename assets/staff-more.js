/* Staff: Needs you items with their actions right there, the Email screen (campaigns) and the Activity log.
   Talks to the owner function with the staff token. admin.js calls StaffMore.need(), .email(), .activity(). */
(function () {
  var S = window.Stack, C = S.C, esc = S.esc, $ = function (id) { return document.getElementById(id); };
  var OWNER = (C.supabaseUrl || "") + "/functions/v1/owner";
  var SITE = (C.siteUrl || "https://subduction.art").replace(/\/$/, "");
  function tok() { try { return localStorage.getItem("stack_admin"); } catch (e) { return null; } }
  function post(body) {
    return fetch(OWNER, { method: "POST", headers: { "Content-Type": "application/json", "x-admin-token": tok() || "" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || "Something went wrong. Try again."); return j; }); });
  }
  var num = function (n) { return (n || 0).toLocaleString("en-US"); };
  var ago = function (t) { var m = Math.max(0, Math.round((Date.now() - new Date(t)) / 60000)); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " hr ago" : new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" }); };
  var first = function (r) { return String(r.full_name || r.name || "there").split(" ")[0]; };
  var toast = function (t) { if (window.Staff) window.Staff.toast(t); };
  var sure = function (b, t) { return window.Staff ? window.Staff.sure(b, t) : true; };

  // ================= Needs you: the items behind each count, with what you'd do about them =================
  var DRAFTS = {
    pitch: function (r) { return { subject: "Your next show on Subduction", body: "Hey " + first(r) + ",\n\nThanks for trying the test ticket. If you have a show coming up, I'll set up the page with you.\n\nBuyers pay a flat $1.50 per ticket and the money goes straight to your Stripe.\n\nReply with a date and I'll get it moving, or tap below to see how it works." }; },
    nudge_stripe: function (r) { return { subject: "Connect Stripe so ticket money comes to you", body: "Hey " + first(r) + ",\n\nYour Subduction account is set up. One step left: connect your Stripe so ticket money goes straight to you. It takes about five minutes.\n\nTap Connect Stripe below to open your dashboard. Any trouble, reply to this email." }; },
    invite: function (r) { return { subject: "You're off the Subduction waitlist", body: "Hey " + first(r) + ",\n\nThanks for joining the artist waitlist. I'd like to get you set up.\n\nReply with your best links (SoundCloud, Instagram, upcoming shows) and I'll take it from there." }; },
    custom: function (r) { return { subject: "", body: "Hey " + first(r) + ",\n\n" }; }
  };
  var since = function (days) { return Date.now() - days * 864e5; };
  var ITEMS = {
    leads: function (d) { return (d.leads || []).filter(function (l) { return new Date(l.when) >= since(7); }); },
    no_stripe: function (d) { return (d.promoters || []).filter(function (p) { return p.stripe === "off" && p.status !== "suspended"; }); },
    waitlist: function (d) { return (d.waitlist || []).filter(function (w) { return new Date(w.when) >= since(7); }); },
    emails: function (d) { return d.emails || []; },
    referrals: function (d) { return (d.referrals || []).filter(function (r) { return r.status === "Pending"; }); }
  };
  var shows = [], onPass = null, ownerData = null;
  function card(kind, r, i) {
    var line = function (x) { return x ? "<small>" + esc(x) + "</small>" : ""; };
    var head = kind === "emails" ? (r.name || r.email || "Someone") : kind === "referrals" ? r.name : (r.name || r.full_name || r.email);
    var sub = kind === "leads" ? [r.full_name, r.status, ago(r.when)].filter(Boolean).join(" · ")
      : kind === "no_stripe" ? [r.people || r.email, r.shows + (r.shows === 1 ? " show" : " shows")].filter(Boolean).join(" · ")
      : kind === "waitlist" ? [r.full_name, "joined " + ago(r.when)].filter(Boolean).join(" · ")
      : kind === "emails" ? [r.status + " · " + r.key, r.error].filter(Boolean).join(" · ")
      : [r.referred + " sold " + num(r.tickets) + " tickets", "$" + r.credit + " owed"].join(" · ");
    var contact = [r.email, r.phone].filter(Boolean).join(" · ");
    var draft = kind === "leads" ? "pitch" : kind === "no_stripe" ? "nudge_stripe" : kind === "waitlist" ? "invite" : "custom";
    var acts = "";
    if (r.email && kind !== "referrals") acts += '<button type="button" class="ui-sm" data-nd="mail" data-draft="' + draft + '">' + ({ pitch: "Send pitch", nudge_stripe: "Send Stripe reminder", invite: "Email them", custom: "Email them" })[draft] + "</button>";
    if (r.phone) acts += '<a class="ui-sm" href="tel:' + esc(String(r.phone).replace(/[^\d+]/g, "")) + '">Call</a>';
    if (r.email && kind !== "emails" && kind !== "referrals") acts += '<button type="button" class="ui-sm" data-nd="contacted">Mark contacted</button>';
    if (kind === "waitlist" && shows.length) acts += '<button type="button" class="ui-sm" data-nd="pass">Give them a pass</button>';
    if (kind === "referrals") acts += '<a class="ui-sm" href="promoter.html">Mark paid in the promoter dashboard</a>';
    return '<div class="nd-item" data-kind="' + kind + '" data-i="' + i + '"><b>' + esc(head || "") + "</b>" + line(sub) + line(contact) + '<div class="nd-acts">' + acts + '</div><div class="nd-form"></div></div>';
  }
  function need(kind, d, box) {
    ownerData = d || ownerData;
    var rows = ownerData ? ITEMS[kind](ownerData) : [];
    box.innerHTML = rows.length ? rows.slice(0, 25).map(function (r, i) { return card(kind, r, i); }).join("") + (rows.length > 25 ? '<p class="ui-note">And ' + (rows.length - 25) + ' more in <a href="people.html">People</a>.</p>' : "")
      : '<p class="ui-note">Nothing here now.</p>';
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-nd]"); if (!b) return;
    var it = b.closest(".nd-item"), kind = it.getAttribute("data-kind"), r = ITEMS[kind](ownerData)[+it.getAttribute("data-i")], f = it.querySelector(".nd-form"), go = b.getAttribute("data-nd");
    if (!r) return;
    if (go === "mail") {
      var dft = DRAFTS[b.getAttribute("data-draft")](r);
      f.innerHTML = '<form class="nd-mail"><label class="ui-fl">Subject<input class="ui-field" name="subject" maxlength="140" value="' + esc(dft.subject) + '"></label>' +
        '<label class="ui-fl">Message<textarea class="ui-field" name="body" rows="7" maxlength="4000">' + esc(dft.body) + "</textarea></label>" +
        '<button type="submit" class="ui-go">Send to ' + esc(r.email) + '</button><p class="ui-note nd-msg" role="status"></p></form>';
      f.querySelector("form").setAttribute("data-kind", b.getAttribute("data-draft"));
      f.querySelector("textarea").focus();
    }
    if (go === "contacted") {
      b.disabled = true;
      post({ a: "log", to: r.email, kind: "contacted" }).then(function () { b.textContent = "Contacted ✓"; }).catch(function (err) { b.disabled = false; toast(err.message); });
    }
    if (go === "pass") {
      f.innerHTML = '<form class="nd-pass"><label class="ui-fl">Which show<select class="ui-field">' + shows.map(function (x) { return '<option value="' + esc(x.slug) + '">' + esc(x.name) + "</option>"; }).join("") +
        '</select></label><button type="submit" class="ui-go">Open Add an artist for ' + esc(r.name || first(r)) + "</button></form>";
    }
  });
  document.addEventListener("submit", function (e) {
    var f = e.target.closest(".nd-mail, .nd-pass"); if (!f) return;
    e.preventDefault();
    var it = f.closest(".nd-item"), kind = it.getAttribute("data-kind"), r = ITEMS[kind](ownerData)[+it.getAttribute("data-i")];
    if (f.classList.contains("nd-pass")) { if (onPass) onPass(f.querySelector("select").value, r.name || r.full_name || ""); return; }
    var m = f.querySelector(".nd-msg"), btn = f.querySelector("button");
    btn.disabled = true; m.textContent = "Sending...";
    post({ a: "send", to: r.email, name: r.full_name || r.name, kind: f.getAttribute("data-kind") || "custom", subject: f.subject.value, body: f.body.value })
      .then(function () { f.outerHTML = '<p class="ui-note">Sent to ' + esc(r.email) + ".</p>"; })
      .catch(function (err) { btn.disabled = false; m.textContent = err.message; });
  });

  // ================= Email: campaigns =================
  var aud = { kind: "all" }, sending = null, preset = null;
  var AUD = function (a) { return a.kind === "all" ? "Everyone on the list" : a.kind === "show" ? "Bought a ticket to " + ((shows.filter(function (s) { return s.slug === a.show; })[0] || {}).name || a.show) : "ZIP codes starting " + a.zip; };
  function email(box) {
    var opts = shows.map(function (s) { return '<option value="' + esc(s.slug) + '">' + esc(s.name) + "</option>"; }).join("");
    box.innerHTML = '<p class="ui-note">One email to members, from Subduction, with their own unsubscribe link and the mailing address. Send yourself a test first.</p>' +
      '<p class="ui-lab">Who gets it</p><div class="ui-choice em-aud" role="group">' +
      '<button type="button" data-aud="all" aria-pressed="true">Everyone</button><button type="button" data-aud="show" aria-pressed="false"' + (opts ? "" : " disabled") + ">A show's buyers</button><button type=\"button\" data-aud=\"zip\" aria-pressed=\"false\">Near a ZIP</button></div>" +
      '<div id="emShow" hidden><label class="ui-fl" for="emShowSel">Show</label><select class="ui-field" id="emShowSel">' + opts + "</select></div>" +
      '<div id="emZip" hidden><label class="ui-fl" for="emZipIn">ZIP codes starting with</label><input class="ui-field" id="emZipIn" inputmode="numeric" maxlength="5" placeholder="616 for the Peoria area"></div>' +
      '<p class="em-count" id="emCount">Counting...</p>' +
      '<label class="ui-fl" for="emSub">Subject</label><input class="ui-field" id="emSub" maxlength="140" placeholder="Fault Line is this Friday">' +
      '<label class="ui-fl" for="emBody">Message</label><textarea class="ui-field" id="emBody" rows="8" maxlength="5000" placeholder="Write it like a text to a friend. A blank line starts a new paragraph."></textarea>' +
      '<div class="pair2"><div><label class="ui-fl" for="emBtn">Button words (optional)</label><input class="ui-field" id="emBtn" maxlength="40" placeholder="Get tickets"></div>' +
      '<div><label class="ui-fl" for="emUrl">Button link</label><input class="ui-field" id="emUrl" inputmode="url" placeholder="https://subduction.art/fault-line"></div></div>' +
      '<p class="ui-lab">Preview</p><div class="em-prev" id="emPrev"></div>' +
      '<nav class="ui-alt"><button type="button" id="emTest">Send me a test</button></nav>' +
      '<button type="button" class="ui-go" id="emGo" disabled>Send</button><p class="ui-note" id="emMsg" role="status"></p>' +
      '<div id="emRun" hidden><div class="em-bar"><i id="emBar"></i></div><p class="ui-note" id="emRunTxt"></p><button type="button" class="ui-sm" id="emStop">Stop sending</button></div>' +
      '<p class="ui-lab">Sent before</p><div class="ui-glass" id="emList"><div class="ui-row"><span><small>Loading...</small></span></div></div>';
    aud = { kind: "all" };
    if (preset && shows.some(function (x) { return x.slug === preset; })) {
      $("emShowSel").value = preset; $("emShow").hidden = false; aud = { kind: "show", show: preset };
      [].forEach.call(box.querySelectorAll(".em-aud [data-aud]"), function (x) { x.setAttribute("aria-pressed", x.getAttribute("data-aud") === "show" ? "true" : "false"); });
    }
    preset = null; recount(); preview(); list();
  }
  var countT = null, lastCount = 0;
  function recount() {
    var c = $("emCount"); if (!c) return;
    clearTimeout(countT);
    if (aud.kind === "zip" && !/^\d{3,5}$/.test(aud.zip || "")) { c.textContent = "Type the first 3 to 5 digits of a ZIP code."; lastCount = 0; goBtn(); return; }
    c.textContent = "Counting...";
    countT = setTimeout(function () {
      post({ a: "campaign-count", audience: aud }).then(function (r) { lastCount = r.count; c.innerHTML = "<b>" + num(r.count) + "</b> " + (r.count === 1 ? "person" : "people") + " · " + esc(AUD(aud)); goBtn(); })
        .catch(function (err) { c.textContent = err.message; });
    }, 300);
  }
  function goBtn() { var b = $("emGo"); if (!b) return; b.disabled = !lastCount || !!sending; b.textContent = lastCount ? "Send to " + num(lastCount) + (lastCount === 1 ? " person" : " people") : "Send"; }
  function msg() { return { subject: $("emSub").value.trim(), body: $("emBody").value.trim(), button_label: $("emBtn").value.trim() || null, button_url: $("emUrl").value.trim() || null }; }
  function preview() {
    var m = msg(), p = $("emPrev"); if (!p) return;
    var paras = (m.body || "Your message shows here.").split(/\n{2,}/).map(function (x) { return "<p>" + esc(x).replace(/\n/g, "<br>") + "</p>"; }).join("");
    p.innerHTML = '<div class="em-mark">SUBDUCTION<i>/</i></div><h3>' + esc(m.subject || "Subject") + "</h3>" + paras +
      (m.button_label ? '<span class="em-cta">' + esc(m.button_label) + "</span>" : "") + '<div class="em-foot">You\'re getting this because you joined Subduction or bought a ticket on it.<br><u>Unsubscribe</u> · Subduction · mailing address</div>';
  }
  function list() {
    post({ a: "campaign-list" }).then(function (r) {
      var el = $("emList"); if (!el) return;
      el.innerHTML = r.campaigns.length ? r.campaigns.map(function (c) {
        var st = c.status === "sent" ? "Sent" : c.status === "cancelled" ? "Stopped" : c.status === "paused" ? "Paused" : "Sending";
        return '<div class="ui-row"><span><b>' + esc(c.subject) + "</b><small>" + esc(AUD(c.audience)) + " · " + esc(ago(c.created_at)) + "</small><small>" + st + " · " + num(c.sent) + " of " + num(c.total) + (c.failed ? " · " + num(c.failed) + " failed" : "") + "</small></span>" +
          (c.status === "paused" || c.status === "sending" ? '<button type="button" class="ui-sm" data-emgo="' + esc(c.id) + '">Continue</button>' : "") + "</div>";
      }).join("") : '<div class="ui-row"><span><small>Nothing sent from here yet.</small></span></div>';
    }).catch(function () {});
  }
  function run(id) {
    sending = id; goBtn(); $("emRun").hidden = false;
    var step = function () {
      if (sending !== id) return;
      post({ a: "campaign-send", id: id }).then(function (p) {
        var done = p.sent + p.failed;
        $("emBar").style.width = Math.min(100, Math.round(100 * done / Math.max(1, p.total))) + "%";
        $("emRunTxt").textContent = num(p.sent) + " of " + num(p.total) + " sent" + (p.failed ? ", " + num(p.failed) + " failed" : "") + ".";
        if (p.status === "sending") return step();
        sending = null; goBtn(); list();
        $("emRunTxt").textContent = p.status === "sent" ? "Done. " + num(p.sent) + " sent." : p.status === "paused" ? "Brevo asked to slow down. Paused at " + num(p.sent) + ". Press Continue below in a few minutes." : "Stopped at " + num(p.sent) + ".";
        $("emStop").hidden = true;
      }).catch(function (err) { sending = null; goBtn(); $("emRunTxt").textContent = err.message + " Press Continue below to pick up where it stopped."; list(); });
    };
    $("emStop").hidden = false; step();
  }
  document.addEventListener("click", function (e) {
    var a = e.target.closest("[data-aud]");
    if (a && a.closest(".em-aud")) {
      [].forEach.call(a.parentNode.children, function (x) { x.setAttribute("aria-pressed", x === a ? "true" : "false"); });
      var k = a.getAttribute("data-aud"); $("emShow").hidden = k !== "show"; $("emZip").hidden = k !== "zip";
      aud = k === "show" ? { kind: "show", show: $("emShowSel").value } : k === "zip" ? { kind: "zip", zip: $("emZipIn").value.trim() } : { kind: "all" };
      recount(); return;
    }
    if (e.target.closest("#emTest")) {
      var b = e.target.closest("#emTest"); b.disabled = true; $("emMsg").textContent = "Sending a test...";
      post(Object.assign({ a: "campaign-test" }, msg())).then(function (r) { b.disabled = false; $("emMsg").textContent = "Test sent to " + r.sent_to + "."; }).catch(function (err) { b.disabled = false; $("emMsg").textContent = err.message; });
      return;
    }
    if (e.target.closest("#emGo")) {
      var g = e.target.closest("#emGo");
      if (!msg().subject || msg().body.length < 10) { $("emMsg").textContent = "Add a subject and a message first."; return; }
      if (!sure(g, "This emails " + num(lastCount) + " people now. It can't be unsent.")) return;
      g.disabled = true; $("emMsg").textContent = "Starting...";
      post(Object.assign({ a: "campaign-start", audience: aud }, msg())).then(function (r) { $("emMsg").textContent = ""; run(r.id); })
        .catch(function (err) { g.disabled = false; $("emMsg").textContent = err.message; });
      return;
    }
    if (e.target.closest("#emStop")) {
      var id = sending; sending = null;
      post({ a: "campaign-stop", id: id }).then(function () { $("emRunTxt").textContent = "Stopped."; list(); goBtn(); }).catch(function (err) { toast(err.message); });
      return;
    }
    var c = e.target.closest("[data-emgo]"); if (c) { c.disabled = true; run(c.getAttribute("data-emgo")); }
  });
  document.addEventListener("input", function (e) {
    if (!e.target.closest) return;
    if (e.target.closest("#emSub, #emBody, #emBtn, #emUrl")) preview();
    if (e.target.id === "emZipIn") { aud = { kind: "zip", zip: e.target.value.trim() }; recount(); }
  });
  document.addEventListener("change", function (e) { if (e.target.id === "emShowSel") { aud = { kind: "show", show: e.target.value }; recount(); } });

  // ================= Activity =================
  var acts = [];
  function activity() {
    $("actList").innerHTML = '<div class="ui-row"><span><small>Loading...</small></span></div>';
    post({ a: "activity" }).then(function (r) { acts = r.rows || []; drawAct(); }).catch(function (err) { $("actList").innerHTML = '<div class="ui-row"><span><small>' + esc(err.message) + "</small></span></div>"; });
  }
  function drawAct() {
    var q = ($("actq").value || "").toLowerCase();
    var rows = acts.filter(function (a) { return !q || [a.by, a.did, a.what].join(" ").toLowerCase().indexOf(q) >= 0; });
    $("actList").innerHTML = rows.length ? rows.map(function (a) {
      return '<div class="ui-row"><span><b>' + esc(a.did) + "</b>" + (a.what ? "<small>" + esc(a.what) + "</small>" : "") + "<small>" + esc(a.by) + "</small></span><span><small>" + esc(ago(a.when)) + "</small></span></div>";
    }).join("") : '<div class="ui-row"><span><small>' + (acts.length ? "Nothing matches." : "No staff changes yet.") + "</small></span></div>";
  }
  document.addEventListener("input", function (e) { if (e.target.id === "actq") drawAct(); });

  window.StaffMore = { need: need, email: email, activity: activity,
    setShows: function (list) { shows = list || []; }, preset: function (slug) { preset = slug; }, setOwner: function (d) { ownerData = d; }, owner: function () { return ownerData; }, onPass: function (fn) { onPass = fn; } };
})();
