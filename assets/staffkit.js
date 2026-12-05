/* Shared by every staff page: the one menu on top, in-page confirms and short notes instead of browser pop-ups.
   window.Staff.sure(button, text)  first tap shows the warning and arms the button, second tap returns true
   window.Staff.toast(text)         a short note at the bottom of the screen
   window.Staff.mark(key)           highlight a menu item (home, shows, people, requests, more) */
(function () {
  var here = location.pathname.split("/").pop() || "index.html";
  var onAdmin = /^admin(\.html)?$/.test(here);
  var A = onAdmin ? "" : "admin.html";
  var ITEMS = [["home", "Home", A || "admin.html", ""], ["shows", "Shows", A + "#shows"], ["people", "People", "people.html"], ["requests", "Requests", A + "#requests"], ["more", "More", A + "#more"]];
  function key() {
    if (/^people/.test(here)) return "people";
    if (/^shows-review/.test(here)) return "requests";
    if (/^studio/.test(here)) return "shows";
    var h = (location.hash || "").slice(1);
    if (!h || h === "analytics") return "home";
    if (h === "shows" || /^show\//.test(h)) return "shows";
    if (h === "requests") return "requests";
    return "more";
  }
  function build() {
    var bar = document.querySelector(".ui-bar, .sbar"); if (!bar || document.getElementById("staffMenu")) return;
    var nav = document.createElement("nav"); nav.id = "staffMenu"; nav.className = "sm-menu"; nav.setAttribute("aria-label", "Staff");
    nav.innerHTML = ITEMS.map(function (i) { return '<a href="' + (i[2] || "admin.html") + '" data-k="' + i[0] + '">' + i[1] + "</a>"; }).join("");
    bar.parentNode.insertBefore(nav, bar.nextSibling);
    mark();
  }
  function mark(k) {
    k = k || key();
    [].forEach.call(document.querySelectorAll("#staffMenu a"), function (a) { if (a.getAttribute("data-k") === k) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  }
  addEventListener("hashchange", function () { mark(); });
  addEventListener("popstate", function () { mark(); });

  // ---------- in-page confirm: tap once to see what happens, tap again to do it ----------
  function sure(el, text) {
    if (!el) return true;
    if (el.getAttribute("data-armed") === "1") { disarm(el); return true; }
    el.setAttribute("data-armed", "1");
    el.setAttribute("data-was", el.innerHTML);
    el.innerHTML = "Tap again to confirm";
    el.classList.add("sm-armed");
    var n = document.createElement("p"); n.className = "sm-warn"; n.setAttribute("role", "alert"); n.textContent = text;
    el.insertAdjacentElement("afterend", n);
    el._smNote = n;
    el._smT = setTimeout(function () { disarm(el); }, 7000);
    return false;
  }
  function disarm(el) {
    clearTimeout(el._smT);
    if (el.getAttribute("data-armed") !== "1") return;
    el.removeAttribute("data-armed"); el.classList.remove("sm-armed");
    if (el.hasAttribute("data-was")) { el.innerHTML = el.getAttribute("data-was"); el.removeAttribute("data-was"); }
    if (el._smNote) { el._smNote.remove(); el._smNote = null; }
  }

  // ---------- toast ----------
  var tEl = null, tT = null;
  function toast(text, ms) {
    if (!tEl) { tEl = document.createElement("div"); tEl.className = "sm-toast"; tEl.setAttribute("role", "status"); document.body.appendChild(tEl); }
    tEl.textContent = String(text || ""); tEl.classList.add("on");
    clearTimeout(tT); tT = setTimeout(function () { tEl.classList.remove("on"); }, ms || 4500);
  }
  // Copy a link, or show it to copy by hand when the browser won't.
  function copy(text, el) {
    var done = function () { if (el) { var w = el.textContent; el.textContent = "Copied ✓"; setTimeout(function () { el.textContent = w; }, 2000); } else toast("Copied."); };
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(done).catch(function () { toast("Copy this: " + text, 12000); });
    else toast("Copy this: " + text, 12000);
  }

  window.Staff = { sure: sure, toast: toast, copy: copy, mark: mark, build: build };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build); else build();
})();
