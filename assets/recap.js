/* Show recap: every useful number from one show, laid out as printable Letter pages for the promoter.
   Staff open it from a past show (recap.html?e=slug). A promoter opens the private link from their email
   (recap.html#t=token). ?mock=1 shows sample numbers. Aggregates only: no buyer names, emails or phones. */
(function () {
  var S = window.Stack, C = S.C, esc = S.esc, $ = function (id) { return document.getElementById(id); };
  var FN = (C.supabaseUrl || "") + "/functions/v1/owner";
  var q = new URLSearchParams(location.search), slug = q.get("e") || "", mock = q.get("mock") === "1";
  var tokM = /#t=([A-Za-z0-9._-]{20,200})$/.exec(location.hash), token = tokM ? tokM[1] : null;
  var staffTok = null; try { staffTok = localStorage.getItem("stack_admin"); } catch (e) {}
  var TZ = "America/Chicago";

  var usd = function (c) { c = Math.round(c || 0); return "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 }); };
  var usd0 = function (c) { return "$" + Math.round((c || 0) / 100).toLocaleString("en-US"); };
  var num = function (n) { return (n || 0).toLocaleString("en-US"); };
  var pct = function (a, b) { return b ? Math.round(100 * a / b) + "%" : "0%"; };
  var day = function (d) { return new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }); };
  var when = function (iso) { return iso ? new Date(iso).toLocaleDateString("en-US", { timeZone: TZ, weekday: "long", month: "long", day: "numeric", year: "numeric" }) : ""; };
  var hm = function (t) { var p = t.split(":"), h = +p[0], m = p[1]; return ((h + 11) % 12 + 1) + ":" + m + (h >= 12 && h < 24 ? " PM" : " AM"); };

  // ---------- sample data for the preview ----------
  function sample() {
    var days = [], cum = 0, start = Date.UTC(2026, 10, 1);
    var shape = [42, 18, 9, 6, 5, 4, 7, 3, 2, 4, 6, 3, 2, 2, 9, 4, 3, 2, 3, 5, 4, 3, 6, 4, 5, 7, 8, 11, 14, 19, 26, 38, 22];
    shape.forEach(function (n, i) { cum += n; days.push({ d: new Date(start + i * 864e5).toISOString().slice(0, 10), n: n }); });
    return {
      show: { name: "Fault Line", slug: "fault-line", starts_at: "2026-12-04T03:00:00Z", venue: "The Basement", city: "Peoria, IL", promoter: "Wobble Crew", nights: [{ label: "Thu Dec 3" }] },
      sales: { tickets: cum, orders: 214, face_cents: 1052500, paid_cents: 1171400, discount_cents: 31500, refunds: 3, refund_cents: 7500, fee_cents: 41700 },
      by_type: [
        { name: "General Admission", sold: 251, cap: 300, tiers: [{ name: "Early bird", price_cents: 1500, qty: 75, sold: 75 }, { name: "Advance", price_cents: 2000, qty: 150, sold: 150 }, { name: "Final", price_cents: 2500, qty: 75, sold: 26 }] },
        { name: "VIP", sold: 50, cap: 50, tiers: [{ name: "VIP", price_cents: 4500, qty: 50, sold: 50 }] },
        { name: "Group of 4", sold: 12, cap: 20, tiers: [{ name: "Group", price_cents: 7000, qty: 20, sold: 12 }] }
      ],
      by_day: days,
      door: { tickets: 361, came: 318, arrivals: [["21:00", 6], ["21:30", 14], ["22:00", 31], ["22:30", 58], ["23:00", 77], ["23:30", 64], ["00:00", 39], ["00:30", 19], ["01:00", 10]].map(function (x) { return { t: x[0], n: x[1] }; }) },
      comps: { guest: 24, artist_pass: 9, artist_guest: 15 },
      credit: [{ label: "Treegaud", kind: "artist", tickets: 46, revenue_cents: 101200 }, { label: "Mook", kind: "artist", tickets: 31, revenue_cents: 66500 },
        { label: "Code BASS10", kind: "code", tickets: 22, revenue_cents: 41800 }, { label: "Handbills", kind: "link", tickets: 17, revenue_cents: 36000 },
        { label: "Rawb", kind: "artist", tickets: 12, revenue_cents: 25800 }, { label: "Direct", kind: "direct", tickets: 185, revenue_cents: 781200 }],
      traffic: { visits: 4120, sources: [{ label: "Instagram", n: 1780 }, { label: "TikTok", n: 920 }, { label: "Direct", n: 610 }, { label: "Artist links", n: 470 }, { label: "Facebook", n: 210 }, { label: "Other", n: 130 }] },
      audience: { buyers: 196, repeat: 38, new_people: 151, joined_list: 87,
        found: [{ label: "Instagram", n: 71 }, { label: "Artist links", n: 38 }, { label: "TikTok", n: 33 }, { label: "Friend link", n: 21 }, { label: "Direct", n: 19 }],
        zips: [{ label: "61602", n: 34 }, { label: "61614", n: 22 }, { label: "61701", n: 17 }, { label: "61604", n: 15 }, { label: "61820", n: 11 }] }
    };
  }

  // ---------- charts (single series, acid green, recessive grid) ----------
  function lineChart(rows, show) {
    if (!rows || !rows.length) return '<p class="fine">No paid sales.</p>';
    var W = 696, H = 230, L = 40, R = 12, T = 14, B = 26, cum = 0;
    var pts = rows.map(function (r) { cum += r.n; return cum; });
    var max = Math.max(1, pts[pts.length - 1]), step = niceStep(max), top = Math.ceil(max / step) * step;
    var x = function (i) { return L + (W - L - R) * (rows.length < 2 ? 0 : i / (rows.length - 1)); };
    var y = function (v) { return T + (H - T - B) * (1 - v / top); };
    var grid = "", v;
    for (v = 0; v <= top; v += step) grid += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text x="' + (L - 8) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + num(v) + "</text>";
    var d = pts.map(function (p, i) { return (i ? "L" : "M") + x(i).toFixed(1) + " " + y(p).toFixed(1); }).join(" ");
    var area = d + " L" + x(pts.length - 1).toFixed(1) + " " + y(0) + " L" + x(0) + " " + y(0) + " Z";
    var ticks = [0, Math.floor((rows.length - 1) / 2), rows.length - 1].filter(function (v, i, a) { return a.indexOf(v) === i; })
      .map(function (i) { return '<text x="' + x(i) + '" y="' + (H - 6) + '" text-anchor="' + (i === 0 ? "start" : i === rows.length - 1 ? "end" : "middle") + '">' + esc(day(rows[i].d)) + "</text>"; }).join("");
    var lx = x(pts.length - 1), ly = y(max);
    return '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Tickets sold over time, ' + num(max) + ' in total"><g class="grid">' + grid + "</g>" +
      '<path class="ar" d="' + area + '"/><path class="ln" d="' + d + '"/><circle cx="' + lx + '" cy="' + ly + '" r="4.5" fill="#B6FF00" stroke="#000" stroke-width="2"/>' +
      '<text class="lbl" x="' + (lx - 10) + '" y="' + (ly - 10) + '" text-anchor="end">' + num(max) + " sold</text>" + ticks + "</svg>";
  }
  function colChart(rows) {
    if (!rows || !rows.length) return '<p class="fine">Nobody was checked in at the door.</p>';
    var W = 696, H = 200, L = 34, R = 6, T = 22, B = 26, max = Math.max.apply(null, rows.map(function (r) { return r.n; }).concat([1]));
    var bw = (W - L - R) / rows.length, peak = rows.reduce(function (a, r, i) { return r.n > rows[a].n ? i : a; }, 0);
    var y = function (v) { return T + (H - T - B) * (1 - v / max); };
    return '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Door arrivals by half hour"><g class="grid"><line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(0) + '" y2="' + y(0) + '"/></g>' +
      rows.map(function (r, i) {
        var h = y(0) - y(r.n), x0 = L + i * bw + 3, w = bw - 6;
        return '<path class="col" d="M' + x0 + " " + y(0) + " V" + (y(r.n) + 4) + " q0 -4 4 -4 H" + (x0 + w - 4) + " q4 0 4 4 V" + y(0) + ' Z" opacity="' + (i === peak ? 1 : 0.55) + '"/>' +
          (i === peak ? '<text class="lbl" x="' + (x0 + w / 2) + '" y="' + (y(r.n) - 7) + '" text-anchor="middle">' + r.n + "</text>" : "") +
          (h >= 0 && i % 2 === 0 ? '<text x="' + (x0 + w / 2) + '" y="' + (H - 7) + '" text-anchor="middle">' + esc(hm(r.t)) + "</text>" : "");
      }).join("") + "</svg>";
  }
  function niceStep(max) { var raw = max / 4, p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; }
  function barRow(label, sub, val, max, valTxt, valSub, cap) {
    return '<div class="bar-r"><div class="lab"><b>' + esc(label) + "</b>" + (sub ? "<small>" + esc(sub) + "</small>" : "") + '</div><div class="trk">' +
      (cap ? '<i class="cap" style="width:' + Math.min(100, 100 * cap / max) + '%"></i>' : "") + '<i style="width:' + Math.max(0.4, Math.min(100, 100 * val / max)) + '%"></i></div>' +
      '<div class="val">' + esc(valTxt) + (valSub ? "<small>" + esc(valSub) + "</small>" : "") + "</div></div>";
  }
  // Code-drawn acid green shards for the cover (promoter pages use green art).
  function art() {
    var s = '<svg class="cv-art" viewBox="0 0 816 1056" preserveAspectRatio="none" aria-hidden="true">', seed = 7;
    var rnd = function () { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    for (var i = 0; i < 26; i++) {
      var x = 470 + rnd() * 380, y = -60 + rnd() * 300, len = 120 + rnd() * 420, o = (0.05 + rnd() * 0.3).toFixed(2), w = (1 + rnd() * 3).toFixed(1);
      s += '<line x1="' + x + '" y1="' + y + '" x2="' + (x - len * 0.55) + '" y2="' + (y + len) + '" stroke="#B6FF00" stroke-width="' + w + '" opacity="' + o + '"/>';
    }
    s += '<polygon points="652,96 756,96 652,262 548,262" fill="#B6FF00"/><polygon points="716,222 756,222 690,328 650,328" fill="#1D2A00"/>';
    return s + "</svg>";
  }

  // ---------- the pages ----------
  function page(n, total, show, inner) {
    return '<section class="pg"><div class="pg-top"><b>SUBDUCTION<i>/</i></b><span>Show recap · ' + esc(show.name) + "</span></div>" + inner +
      '<div class="pg-foot"><span>' + esc(show.promoter || "") + "</span><span>" + n + " / " + total + "</span></div></section>";
  }
  function insights(d) {
    var out = [], s = d.sales, days = d.by_day || [];
    var best = days.reduce(function (a, r) { return !a || r.n > a.n ? r : a; }, null);
    if (best && s.tickets) out.push(["Your biggest day was " + day(best.d) + " with " + num(best.n) + " tickets.", "Look at what went out that day and do it again."]);
    if (days.length >= 10 && s.tickets) {
      var last7 = days.slice(-7).reduce(function (a, r) { return a + r.n; }, 0), first2 = days.slice(0, 2).reduce(function (a, r) { return a + r.n; }, 0);
      out.push([pct(last7, s.tickets) + " of tickets sold in the final week.", "Save a lineup reveal or a price step for that week."]);
      if (first2) out.push([pct(first2, s.tickets) + " sold in the first two days on sale.", "An early bird tier and a set on sale time pay off."]);
    }
    if (d.door && d.door.tickets) {
      var peak = (d.door.arrivals || []).reduce(function (a, r) { return !a || r.n > a.n ? r : a; }, null);
      out.push([pct(d.door.came, d.door.tickets) + " of ticket holders came through the door.", peak ? "The busiest half hour started at " + hm(peak.t) + ". Plan staff and set times around it." : ""]);
    }
    var top = (d.credit || []).filter(function (c) { return c.kind === "artist"; })[0];
    if (top && top.tickets) out.push([top.label + " sold " + num(top.tickets) + " tickets through their own link and code.", "Book acts who bring their crowd, and give every act a link."]);
    if (d.traffic && d.traffic.visits && s.orders) out.push([pct(s.orders, d.traffic.visits) + " of page visits turned into an order.", (d.traffic.sources[0] ? d.traffic.sources[0].label + " sent the most visits." : "")]);
    if (d.audience && d.audience.buyers) out.push([num(d.audience.repeat) + " buyers had been to a show on Subduction before.", num(d.audience.new_people) + " were new. Email the whole crowd for your next date."]);
    return out.slice(0, 7);
  }
  function salesNums(d) {
    var days = d.by_day || [], t = d.sales.tickets || 0;
    if (!days.length) return "";
    var best = days.reduce(function (a, r) { return !a || r.n > a.n ? r : a; }, null);
    var last7 = days.slice(-7).reduce(function (a, r) { return a + r.n; }, 0);
    return '<div class="nums"><div class="hot"><b>' + num(days.length) + "</b><span>Days on sale</span></div><div><b>" + num(days[0].n) + "</b><span>Sold on day one</span></div>" +
      "<div><b>" + num(best.n) + "</b><span>Best day<br>" + esc(day(best.d)) + "</span></div><div><b>" + pct(last7, t) + "</b><span>Sold in the<br>final week</span></div></div>";
  }
  function render(d) {
    var s = d.sales, show = d.show, T = 5, cap = d.by_type.reduce(function (a, t) { return a + (t.cap || 0); }, 0);
    var net = s.face_cents - (s.refund_cents || 0);
    var p1 = art() + '<p class="cv-k">Show recap</p><h1 class="cv-name">' + esc(show.name) + "</h1>" +
      '<p class="cv-meta">' + esc([when(show.starts_at), show.venue, show.city].filter(Boolean).join(" · ")) + "</p>" +
      '<p class="cv-for">Prepared for ' + esc(show.promoter || "the promoter") + "</p>" +
      '<div class="nums"><div class="hot"><b>' + num(s.tickets) + "</b><span>Tickets sold" + (cap ? "<br>of " + num(cap) + " (" + pct(s.tickets, cap) + ")" : "") + "</span></div>" +
      "<div><b>" + usd0(net) + "</b><span>Ticket sales<br>after refunds</span></div>" +
      "<div><b>" + pct(d.door.came, d.door.tickets) + "</b><span>Came through<br>the door</span></div>" +
      "<div><b>" + num(s.orders) + "</b><span>Orders<br>" + (s.orders ? (s.tickets / s.orders).toFixed(1) + " tickets each" : "") + "</span></div></div>" +
      '<h3>The money</h3><div class="two"><div class="panel"><table class="money">' +
      "<tr><td>Ticket sales at full price</td><td>" + usd(s.face_cents + (s.discount_cents || 0)) + "</td></tr>" +
      "<tr><td>Promo code discounts</td><td>−" + usd(s.discount_cents) + "</td></tr>" +
      "<tr><td>Refunds (" + num(s.refunds) + ")</td><td>−" + usd(s.refund_cents) + "</td></tr>" +
      '<tr class="tot"><td>Your ticket money</td><td>' + usd(net) + "</td></tr></table>" +
      '<p class="fine">Buyers paid the ticket fee and card processing on top (' + usd(s.paid_cents - s.face_cents) + " in total), so the full ticket price is yours.</p></div>" +
      '<div class="panel"><div class="kv"><div><span>Buyers paid in total</span><span>' + usd(s.paid_cents) + "</span></div><div><span>Average order</span><span>" + usd(s.orders ? s.paid_cents / s.orders : 0) +
      "</span></div><div><span>Average ticket price</span><span>" + usd(s.tickets ? s.face_cents / s.tickets : 0) + "</span></div><div><span>Guest list and comps</span><span>" + num(d.comps.guest) +
      "</span></div><div><span>Artist passes</span><span>" + num(d.comps.artist_pass) + "</span></div><div><span>Artist guests</span><span>" + num(d.comps.artist_guest) + "</span></div></div></div></div>";

    var maxT = Math.max.apply(null, d.by_type.map(function (t) { return Math.max(t.cap || 0, t.sold); }).concat([1]));
    var p2 = "<h2>How it <em>sold</em></h2><p class=\"lede\">Tickets sold from the day sales opened to the night of the show.</p>" +
      salesNums(d) + '<h3>Tickets sold over time</h3><div class="chart panel">' + lineChart(d.by_day, show) + "</div>" +
      '<h3>Tickets by type and price</h3><div class="bars">' + d.by_type.map(function (t) {
        return barRow(t.name, t.cap ? (t.sold >= t.cap ? "Sold out" : num(t.cap - t.sold) + " left") : "", t.sold, maxT, num(t.sold) + (t.cap ? " / " + num(t.cap) : ""), "", t.cap) +
          '<div class="tiers">' + t.tiers.map(function (r) { return "<span><b>" + esc(r.name) + "</b> " + usd(r.price_cents) + " · " + num(r.sold) + " of " + num(r.qty) + "</span>"; }).join("") + "</div>";
      }).join("") + "</div>";

    var p3 = "<h2>The <em>door</em></h2><p class=\"lede\">Who showed up, and when they got there.</p>" +
      '<div class="nums n3"><div class="hot"><b>' + num(d.door.came) + "</b><span>Came in</span></div><div><b>" + num(d.door.tickets - d.door.came) + "</b><span>Had a ticket, didn't come</span></div><div><b>" +
      pct(d.door.came, d.door.tickets) + "</b><span>Check-in rate</span></div></div>" +
      '<h3>Arrivals by half hour</h3><div class="chart panel">' + colChart(d.door.arrivals) + "</div>" +
      '<div class="two"><div><h3>Top ZIP codes</h3><div class="panel"><div class="kv">' + (d.audience.zips.length ? d.audience.zips.map(function (c) { return "<div><span>" + esc(c.label) + "</span><span>" + num(c.n) + "</span></div>"; }).join("") : "<div><span>No ZIP codes yet</span><span></span></div>") + "</div></div></div>" +
      '<div><h3>How buyers found Subduction</h3><div class="panel"><div class="kv">' + (d.audience.found.length ? d.audience.found.map(function (c) { return "<div><span>" + esc(c.label) + "</span><span>" + num(c.n) + "</span></div>"; }).join("") : "<div><span>Not known yet</span><span></span></div>") + "</div></div></div></div>" +
      '<p class="fine">From buyers who are Subduction members. ZIP codes come from the ones who added theirs.</p>';

    var credMax = Math.max.apply(null, d.credit.map(function (c) { return c.tickets; }).concat([1]));
    var KIND = { artist: "Artist link and code", code: "Promo code", link: "Flyer and QR link", direct: "Ticket page, no link" };
    var trMax = Math.max.apply(null, d.traffic.sources.map(function (c) { return c.n; }).concat([1]));
    var p4 = "<h2>Who <em>sold</em> it</h2><p class=\"lede\">Tickets credited to each artist, code and link, and where page visits came from.</p>" +
      '<h3>Tickets by seller</h3><div class="bars">' + d.credit.map(function (c) { return barRow(c.label, KIND[c.kind] || "", c.tickets, credMax, num(c.tickets), usd0(c.revenue_cents)); }).join("") + "</div>" +
      '<h3>Page visits by source · ' + num(d.traffic.visits) + ' total</h3><div class="bars">' + d.traffic.sources.map(function (c) { return barRow(c.label, "", c.n, trMax, num(c.n), pct(c.n, d.traffic.visits)); }).join("") + "</div>" +
      "";
    var p5 = "<h2>For next <em>time</em></h2><p class=\"lede\">What this show says about the next one.</p>" +
      '<div class="nums n3"><div class="hot"><b>' + num(d.audience.new_people) + "</b><span>New buyers</span></div><div><b>" + num(d.audience.repeat) + "</b><span>Came back from<br>an earlier show</span></div><div><b>" +
      num(d.audience.joined_list) + "</b><span>Joined the list<br>at this show</span></div></div>" +
      '<h3>What worked</h3><ul class="ins big">' + insights(d).map(function (x) { return "<li><span>" + esc(x[0]) + (x[1] ? "<small>" + esc(x[1]) + "</small>" : "") + "</span></li>"; }).join("") + "</ul>";
    $("recap").innerHTML = page(1, T, show, p1) + page(2, T, show, p2) + page(3, T, show, p3) + page(4, T, show, p4) + page(5, T, show, p5);
    document.title = show.name + " recap";
    fit();
  }
  // Pages are fixed Letter size. On a phone they are scaled down to fit the screen.
  function fit() {
    var w = Math.min(816, document.documentElement.clientWidth - 16), z = w / 816;
    [].forEach.call(document.querySelectorAll(".pg"), function (p) { p.style.zoom = z < 1 ? z.toFixed(3) : ""; });
  }
  addEventListener("resize", fit);
  $("pdf").addEventListener("click", function () { window.print(); });

  if (mock) { $("tools").hidden = false; render(sample()); return; }
  var url = token ? FN + "?a=recap&t=" + encodeURIComponent(token) : FN + "?a=recap&e=" + encodeURIComponent(slug);
  var h = {}; if (!token && staffTok) h["x-admin-token"] = staffTok;
  fetch(url, { headers: h }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || "Couldn't load the recap."); return j; }); })
    .then(function (d) {
      $("tools").hidden = false;
      if (token) { $("toolsBack").hidden = true; } else if (d.can_mail) $("mail").hidden = false;
      render(d);
      $("mail").addEventListener("click", function () {
        var b = $("mail"); b.disabled = true; $("toolsMsg").textContent = "Sending...";
        fetch(FN, { method: "POST", headers: { "Content-Type": "application/json", "x-admin-token": staffTok || "" }, body: JSON.stringify({ a: "recap-send", e: slug }) })
          .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || "Didn't send."); return j; }); })
          .then(function (j) { $("toolsMsg").textContent = "Sent to " + j.to + ". They get a private link to this recap."; })
          .catch(function (err) { b.disabled = false; $("toolsMsg").textContent = err.message; });
      });
    }).catch(function (err) { $("recap").innerHTML = '<p class="ui-note rc-load">' + esc(err.message) + "</p>"; });
})();
