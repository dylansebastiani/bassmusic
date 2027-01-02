/* A friend claims a ticket someone bought for them: name, email, then straight to their own ticket. */
(function () {
  var C = window.STACK || {}, FN = (C.supabaseUrl || "") + "/functions/v1/friend";
  var $ = function (id) { return document.getElementById(id); };
  var k = (new URLSearchParams(location.search).get("k") || "").toLowerCase();
  function stop(m) { $("offer").hidden = true; $("msg").hidden = false; $("msg").textContent = m; }
  if (!/^[0-9a-f]{48}$/.test(k)) return stop("This link isn't complete. Ask your friend to send it again.");
  function call(url, opt) {
    return fetch(url, opt).then(function (r) { return r.json().then(function (j) { if (!r.ok) { var e = new Error(j.error || "Something went wrong."); e.status = r.status; throw e; } return j; }); });
  }
  var time = function (iso) { return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }); };
  call(FN + "?a=claim&k=" + k).then(function (d) {
    if (d.claimed) return stop("This ticket has been claimed. If that was you, it's in your email.");
    $("who").textContent = (d.from || "A friend") + " got you a ticket";
    $("ttype").textContent = d.type || "Ticket";
    $("ename").textContent = d.event.name + (d.event.age ? " \u00b7 " + d.event.age : "");
    (d.nights || []).forEach(function (n) {
      var row = document.createElement("div"), s = document.createElement("span");
      row.className = "row"; s.textContent = n.label + (n.starts_at ? " \u00b7 doors " + time(n.starts_at) : "");
      row.appendChild(s); $("rows").appendChild(row);
    });
    $("msg").hidden = true; $("offer").hidden = false;
  }).catch(function (e) { stop(e.status ? e.message : "Couldn't load. Refresh to try again."); });

  $("form").addEventListener("submit", function (e) {
    e.preventDefault();
    var name = $("name").value.trim(), email = $("email").value.trim(), say = function (m) { $("fmsg").textContent = m; };
    if (name.split(/\s+/).length < 2) { say("Add your full name (first and last)."); $("name").focus(); return; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) { say("Check your email address."); $("email").focus(); return; }
    $("go").disabled = true; say("Getting your ticket...");
    call(FN, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ a: "claim", k: k, name: name, email: email }) }).then(function (r) {
      if (r.token) { location.replace("ticket.html?t=" + r.token); return; }
      stop("You've already claimed this one. Your ticket is in your email.");
    }).catch(function (x) { $("go").disabled = false; say(x.status ? x.message : "Couldn't connect. Try again."); });
  });
})();
