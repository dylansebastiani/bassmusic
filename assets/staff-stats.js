/* Staff money and analytics. Everything here leads with what Subduction earns (the per-ticket fee), not what a show grosses.
   window.StaffStats.money(owner)          the money block on Home
   window.StaffStats.top(owner)            Top performers rows on Home
   window.StaffStats.analytics(box, owner) the Analytics screen
   owner = the owner function's overview (today, analytics, shows). Charts: one series each, acid green, recessive grid. */
(function () {
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var num = function (n) { return Number(n || 0).toLocaleString("en-US"); };
  var usd = function (d) { d = Number(d || 0); return "$" + d.toLocaleString("en-US", { minimumFractionDigits: d % 1 ? 2 : 0, maximumFractionDigits: 2 }); };
  var fmtDay = function (iso) { return new Date(iso + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" }); };
  var row = function (title, line, right, attrs) {
    return "<" + (attrs ? 'button type="button" ' + attrs : 'div class="ui-row"') + "><span><b>" + esc(title) + "</b>" + (line ? "<small>" + esc(line) + "</small>" : "") + "</span>" +
      (right ? '<span class="st-r"><b>' + esc(right[0]) + "</b>" + (right[1] ? "<small>" + esc(right[1]) + "</small>" : "") + "</span>" : "") + "</" + (attrs ? "button" : "div") + ">";
  };

  function money(o) {
    if (!o || !o.today) return '<div class="st-money"><p class="ui-k">Our money</p><p class="ui-note">Loading...</p></div>';
    var m7 = o.today.money[0] || {}, m30 = o.today.money[1] || {}, all = (o.analytics && o.analytics.totals) || {};
    return '<div class="st-money"><p class="ui-k">Our fees, last 30 days</p>' +
      '<div class="ui-stat"><b>' + usd(m30.fees) + "</b></div>" +
      '<div class="ui-nums"><div><b>' + usd(m7.fees) + "</b><span>7 days</span></div><div><b>" + num(m30.tickets) + "</b><span>Tickets</span></div><div><b>" + usd(all.fees) + "</b><span>All time</span></div></div></div>";
  }

  // The four counts under the money: tap one to see everyone behind it in People.
  function counts(o) {
    var t = o && o.analytics ? o.analytics.totals : null; if (!t) return "";
    var tile = function (n, label, sub, href) { return '<a class="st-tile" href="' + href + '"><b>' + num(n) + "</b><span>" + esc(label) + "</span>" + (sub ? "<small>" + esc(sub) + "</small>" : "") + "</a>"; };
    return loyal(o.analytics.loyalty) + '<div class="st-tiles">' + tile(t.artists, "Artists", num(t.waitlist) + " on waitlist", "people.html#artists") + tile(t.shows, "Shows", num(t.shows_upcoming) + " coming up", "people.html#shows") +
      tile(t.promoters, "Promoters", num(t.leads) + " leads", "people.html#promoters") + tile(t.members, "Fans", o.analytics.traffic ? num(o.analytics.traffic.joined30) + " new in 30 days" : "", "people.html#fans") + "</div>";
  }
  // The number that matters: loyal fans out of 1,000, and how far along everyone else is.
  function loyal(l) {
    if (!l) return "";
    return '<a class="st-loyal" href="people.html#fans"><span class="st-lt"><b>' + num(l.Loyal) + "</b><span>of " + num(l.goal) + ' loyal fans</span></span><i><u style="width:' + Math.min(100, l.Loyal ? Math.max(1, 100 * l.Loyal / l.goal) : 0) + '%"></u></i>' +
      "<small>" + num(l.Buyer) + (l.Buyer === 1 ? " buyer" : " buyers") + " · " + num(l.Active) + " active · " + num(l.New) + " new</small><small>Loyal means two shows in 12 months, or a ticket and a friend they brought.</small></a>";
  }
  function top(o) {
    var list = o && o.analytics ? o.analytics.top_shows.slice(0, 3) : null;
    if (!list) return "";
    if (!list.length) return "";
    return '<p class="ui-lab">Top performers</p><div class="ui-glass">' + list.map(function (s, i) {
      return row((i + 1) + ". " + s.name, [s.belongs_to, s.starts_at ? new Date(s.starts_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : ""].filter(Boolean).join(" · "),
        [usd(s.fees), num(s.tickets) + " tickets"], 'data-open="' + esc(s.slug) + '"');
    }).join("") + "</div>";
  }

  // A bar per day or week. Bars are tall enough to hover, with the value in the title for a tooltip.
  function bars(rows, key, fmt, label) {
    var W = 640, H = 160, P = 0, max = Math.max.apply(null, rows.map(function (r) { return r[key]; }).concat([0]));
    var total = rows.reduce(function (s, r) { return s + r[key]; }, 0);
    if (!max) return '<div class="st-chart st-empty"><p class="ui-note">Nothing yet in this window.</p></div>';
    var bw = (W - P) / rows.length, gap = Math.min(2, bw * 0.25);
    var nice = max <= 5 ? Math.ceil(max) : Math.ceil(max / Math.pow(10, Math.floor(Math.log10(max))) ) * Math.pow(10, Math.floor(Math.log10(max)));
    var y = function (v) { return H - 18 - (v / nice) * (H - 30); };
    var grid = [0, 0.5, 1].map(function (f) { var yy = y(nice * f); return '<line x1="0" x2="' + W + '" y1="' + yy + '" y2="' + yy + '" stroke="#2A2627" vector-effect="non-scaling-stroke"/>'; }).join("");
    var marks = rows.map(function (r, i) {
      var x = P + i * bw + gap / 2, h = Math.max(r[key] ? 2 : 0, (H - 18) - y(r[key]));
      return '<g><title>' + esc(fmtDay(r.d) + ": " + fmt(r[key])) + '</title><rect x="' + x + '" y="0" width="' + (bw - gap) + '" height="' + (H - 18) + '" fill="transparent"/>' +
        (h ? '<rect x="' + x + '" y="' + (H - 18 - h) + '" width="' + (bw - gap) + '" height="' + h + '" fill="#B6FF00" rx="' + Math.min(2, (bw - gap) / 2) + '"/>' : "") + "</g>";
    }).join("");
    // Labels live in HTML so they stay sharp and readable when the chart stretches.
    var ax = '<div class="st-ax"><span>' + esc(fmtDay(rows[0].d)) + "</span><span>Top line " + esc(fmt(nice, true)) + "</span><span>" + esc(fmtDay(rows[rows.length - 1].d)) + "</span></div>";
    return '<div class="st-chart"><p class="st-ct"><b>' + esc(fmt(total)) + "</b> " + esc(label) + '</p><svg viewBox="0 0 ' + W + " " + (H - 18) + '" role="img" aria-label="' + esc(label + ", " + fmt(total)) + '" preserveAspectRatio="none">' + grid + marks + "</svg>" + ax + "</div>";
  }

  function list(title, rows, empty) { return '<p class="ui-lab">' + esc(title) + '</p><div class="ui-glass">' + (rows.length ? rows.join("") : row(empty)) + "</div>"; }
  function section(t, sub) { return '<h2 class="st-h">' + esc(t) + "</h2>" + (sub ? '<p class="ui-note st-hs">' + esc(sub) + "</p>" : ""); }
  function share(n, all) { return all ? Math.round(100 * n / all) + "%" : ""; }
  // Where people leave each show page. Percentages wait for 50 visits, because a handful of visits proves nothing.
  var STEP = [["opened", "Opened the page"], ["tickets", "Saw the tickets"], ["picked", "Picked a ticket"], ["form", "Started the form"], ["pay", "Reached payment"], ["paid", "Bought"]];
  var LEFT = { tickets: "leave before they reach the tickets", picked: "see the tickets but don't pick one", form: "pick a ticket but don't start the form", pay: "start the form but don't reach payment", paid: "reach payment but don't buy" };
  var OOPS = { name: "Didn't give a full name", email: "Email didn't look right", phone: "Phone didn't look right", max: "Wanted more than the order limit", soldout: "Ticket sold out on them", connection: "Checkout didn't load", load: "The page didn't load", other: "Checkout error" };
  function biggestLeak(s) {
    if (s.opened < 50) return null;
    var best = null;
    for (var i = 1; i < STEP.length; i++) {
      var from = s[STEP[i - 1][0]], lost = from - s[STEP[i][0]];
      if (from >= 20 && lost > 0 && (!best || lost / from > best.rate)) best = { key: STEP[i][0], lost: lost, from: from, rate: lost / from };
    }
    return best;
  }
  function stepsBlock(list0) {
    if (!list0) return "";
    return '<section id="an-steps">' + section("Where people leave", "How far each visit gets on a show page, last 30 days. Staff visits are left out.") +
      (list0.length ? list0.map(function (s) {
        var leak = biggestLeak(s);
        return '<p class="ui-lab">' + esc(s.name) + '</p><p class="ui-note st-hs">' + (leak ? "Biggest leak: " + Math.round(100 * leak.rate) + "% " + LEFT[leak.key] + "." : s.opened < 50 ? num(s.opened) + " of the 50 visits needed to call a leak." : "No clear leak.") + "</p>" +
          '<div class="ui-glass st-steps">' + STEP.map(function (k) {
            var n = s[k[0]], w = s.opened ? Math.max(n ? 1 : 0, Math.round(100 * n / s.opened)) : 0;
            return '<div class="ui-row' + (leak && leak.key === k[0] ? " leak" : "") + '"><span><b>' + k[1] + '</b><i><u style="width:' + w + '%"></u></i></span><span class="st-r"><b>' + num(n) + "</b>" + (s.opened >= 50 ? "<small>" + share(n, s.opened) + "</small>" : "") + "</span></div>";
          }).join("") + "</div>" +
          ((s.errors || []).length ? '<p class="ui-lab">What got in their way</p><div class="ui-glass">' + s.errors.map(function (e) { return row(OOPS[e.k] || e.k, "", [num(e.n), e.n === 1 ? "visit" : "visits"]); }).join("") + "</div>" : "");
      }).join("") : '<p class="ui-note st-hs">Nothing counted yet. The first visits show up here within a minute.</p>') + "</section>";
  }
  function analytics(box, o) {
    if (!o || !o.analytics) { box.innerHTML = '<p class="ui-note">Loading...</p>'; return; }
    var a = o.analytics, t = a.totals, m30 = (o.today && o.today.money[1]) || {}, m7 = (o.today && o.today.money[0]) || {}, tr = a.traffic || { views30: 0, views7: 0, by_day: [], pages: [], sources: [], campaigns: [], joined30: 0 };
    var nav = '<nav class="st-jump">' + [["money", "Money"], ["web", "Website"]].concat(a.steps ? [["steps", "Leaks"]] : [], [["fans", "Fans"], ["shows", "Shows"], ["artists", "Artists"]]).map(function (x) { return '<a href="#an-' + x[0] + '" data-jump="an-' + x[0] + '">' + x[1] + "</a>"; }).join("") + "</nav>";
    box.innerHTML = nav +
      '<div class="ui-stat"><b>' + usd(t.fees) + '</b><span>our fees,<br>all time</span></div>' + counts(o) +
      // Money
      '<section id="an-money">' + section("Money", "Our fee is the flat $1.50 buyers pay per ticket. Shows on their original Stripe account (like T.O.F.T.U.) pay no fee, so they count as tickets but not money.") +
      '<div class="ui-nums st-nums"><div><b>' + usd(m7.fees) + "</b><span>Last 7 days</span></div><div><b>" + usd(m30.fees) + "</b><span>Last 30 days</span></div><div><b>" + num(t.tickets) + "</b><span>Tickets sold</span></div><div><b>" + num(t.orders) + "</b><span>Paid orders</span></div></div>" +
      '<p class="ui-lab">Our fees per day</p>' + bars(a.by_day.slice(-30), "fees", function (v, ax) { return ax ? "$" + Math.round(v) : usd(v); }, "in the last 30 days") +
      '<p class="ui-lab">Tickets per day</p>' + bars(a.by_day, "tickets", function (v, ax) { return ax ? String(Math.round(v)) : num(v) + (v === 1 ? " ticket" : " tickets"); }, "tickets in the last 90 days") + "</section>" +
      // Website
      '<section id="an-web">' + section("Website", "Every page view on subduction.art and the show pages. Staff pages are left out.") +
      '<div class="ui-nums st-nums"><div><b>' + num(tr.visitors7 || 0) + "</b><span>Visitors, 7 days</span></div><div><b>" + num(tr.visitors30 || 0) + "</b><span>Visitors, 30 days</span></div><div><b>" + num(tr.views30) + "</b><span>Page views, 30 days</span></div><div><b>" + num(tr.joined30) + "</b><span>Joined, 30 days</span></div></div>" +
      (tr.visitors30 ? '<p class="ui-lab">Visitors per day</p>' + bars(tr.visitors_by_day, "n", function (v, ax) { return ax ? String(Math.round(v)) : num(v) + (v === 1 ? " visitor" : " visitors"); }, "visitors in the last 30 days") :
        '<p class="ui-note st-hs">Visitor counting started November 29, so visitors and regions fill in from there. Page views go back further.</p>') +
      '<p class="ui-lab">Page views per day</p>' + bars(tr.by_day, "n", function (v, ax) { return ax ? String(Math.round(v)) : num(v) + (v === 1 ? " view" : " views"); }, "views in the last 30 days") +
      (tr.regions && tr.regions.length ? list("Where visitors are", tr.regions.map(function (p) { return row(p.label, share(p.n, tr.visitors30) + " of visitors", [num(p.n)]); }), "") : "") +
      list("Top pages", tr.pages.map(function (p) { return row(p.label === "/" ? "Homepage" : p.label, share(p.n, tr.views30) + " of views", [num(p.n)]); }), "No views logged yet.") +
      list("Where visitors come from", tr.sources.map(function (p) { return row(p.label === "direct" ? "Typed it in or a saved link" : p.label, share(p.n, tr.views30) + " of views", [num(p.n)]); }), "No views logged yet.") +
      (tr.campaigns.length ? list("Campaign links", tr.campaigns.map(function (p) { return row(p.label, "Views from links tagged with this campaign", [num(p.n)]); }), "") : "") + "</section>" + stepsBlock(a.steps) +
      // Fans
      '<section id="an-fans">' + section("Fans", num(t.members) + " people on the list right now.") +
      '<p class="ui-lab">New fans per week</p>' + bars(a.members_by_week, "n", function (v, ax) { return ax ? String(Math.round(v)) : num(v) + " joined"; }, "joined in 12 weeks") +
      list("How new fans found us", a.member_sources.map(function (s) { return row(s.label, "Last 90 days", [num(s.n)]); }), "No new fans in 90 days.") + "</section>" +
      // Shows and promoters
      '<section id="an-shows">' + section("Shows and promoters", num(t.shows) + " shows, " + num(t.shows_upcoming) + " coming up, " + num(t.promoters) + " promoters.") +
      list("Top shows", a.top_shows.map(function (s) { return row(s.name, s.belongs_to, [usd(s.fees), num(s.tickets) + " tickets"], 'data-open="' + esc(s.slug) + '"'); }), "No ticket sales yet.") +
      list("Top promoters", a.top_promoters.map(function (p) { return row(p.name, num(p.shows) + (p.shows === 1 ? " show" : " shows"), [usd(p.fees), num(p.tickets) + " tickets"]); }), "No promoter sales yet.") + "</section>" +
      // Artists
      '<section id="an-artists">' + section("Artists", num(t.artists) + " artists with passes, " + num(t.waitlist) + " on the waitlist.") +
      list("Top artist links", a.top_links.map(function (l) { return row("/go/" + l.ref, "Tickets bought through their link", [num(l.tickets) + " tickets", usd(l.fees)]); }), "No sales through artist links yet.") + "</section>" +
      '<p class="ui-note">' + usd(t.gross) + " in ticket sales across every show, all time.</p>";
  }

  window.StaffStats = { biggestLeak: biggestLeak, money: money, counts: counts, top: top, analytics: analytics, usd: usd };
})();
