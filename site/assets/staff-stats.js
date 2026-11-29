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

  function analytics(box, o) {
    if (!o || !o.analytics) { box.innerHTML = '<p class="ui-note">Loading...</p>'; return; }
    var a = o.analytics, t = a.totals, m30 = (o.today && o.today.money[1]) || {};
    var last30 = a.by_day.slice(-30);
    box.innerHTML =
      '<div class="ui-stat"><b>' + usd(t.fees) + '</b><span>our fees,<br>all time</span></div>' +
      '<div class="ui-nums"><div><b>' + usd(m30.fees) + "</b><span>Last 30 days</span></div><div><b>" + num(t.tickets) + "</b><span>Tickets sold</span></div><div><b>" + num(t.members) + "</b><span>Members</span></div></div>" +
      '<p class="ui-note st-why">Our fee is the flat $1.50 buyers pay per ticket. Shows on their original Stripe account (like T.O.F.T.U.) pay no fee, so their sales count as tickets but not money.</p>' +
      '<p class="ui-lab">Our fees per day</p>' + bars(last30, "fees", function (v, ax) { return ax ? "$" + Math.round(v) : usd(v); }, "in the last 30 days") +
      '<p class="ui-lab">Tickets per day</p>' + bars(a.by_day, "tickets", function (v, ax) { return ax ? String(Math.round(v)) : num(v) + (v === 1 ? " ticket" : " tickets"); }, "tickets in the last 90 days") +
      '<p class="ui-lab">New members per week</p>' + bars(a.members_by_week, "n", function (v, ax) { return ax ? String(Math.round(v)) : num(v) + " joined"; }, "joined in 12 weeks") +
      '<p class="ui-lab">Top shows</p><div class="ui-glass">' + (a.top_shows.length ? a.top_shows.map(function (s) {
        return row(s.name, s.belongs_to, [usd(s.fees), num(s.tickets) + " tickets"], 'data-open="' + esc(s.slug) + '"');
      }).join("") : row("No ticket sales yet.")) + "</div>" +
      '<p class="ui-lab">Top promoters</p><div class="ui-glass">' + (a.top_promoters.length ? a.top_promoters.map(function (p) {
        return row(p.name, num(p.shows) + (p.shows === 1 ? " show" : " shows"), [usd(p.fees), num(p.tickets) + " tickets"]);
      }).join("") : row("No promoter sales yet.")) + "</div>" +
      '<p class="ui-lab">Top artist links</p><div class="ui-glass">' + (a.top_links.length ? a.top_links.map(function (l) {
        return row("/go/" + l.ref, "Tickets bought through their link", [num(l.tickets) + " tickets", usd(l.fees)]);
      }).join("") : row("No sales through artist links yet.")) + "</div>" +
      '<p class="ui-lab">Where new members come from</p><div class="ui-glass">' + (a.member_sources.length ? a.member_sources.map(function (s) {
        return row(s.label, "Last 90 days", [num(s.n)]);
      }).join("") : row("No new members in 90 days.")) + "</div>" +
      '<p class="ui-note">' + num(t.shows) + " shows · " + num(t.promoters) + " promoters · " + num(t.orders) + " paid orders · " + usd(t.gross) + " in ticket sales across every show</p>";
  }

  window.StaffStats = { money: money, top: top, analytics: analytics, usd: usd };
})();
