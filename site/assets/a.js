/* Artist page (/a/<name>): photo and name, a row of show flyers you swipe through (each with the artist's own
   ticket link), a row of tracks you swipe through and play, then bio. A mini player stays at the bottom. Everything comes from the artist-page function. Nothing here signs anyone in. */
(function () {
  var C = window.STACK || {}, FN = (C.supabaseUrl || "") + "/functions/v1/artist-page";
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var m = location.pathname.match(/^\/a\/([a-z0-9-]{1,60})\/?$/i), q = new URLSearchParams(location.search);
  var slug = ((m && m[1]) || q.get("n") || window.__ARTIST || "").toLowerCase().replace(/[^a-z0-9-]/g, "");
  // Arrived through the fallback page (/a.html?n=name): show the real address.
  if (!m && slug) { try { history.replaceState(null, "", "/a/" + slug + location.hash); } catch (e) {} }
  if (slug && window.Stack) Stack.pageview("/a/" + slug);
  var LABEL = { instagram: "Instagram", soundcloud: "SoundCloud", spotify: "Spotify", tiktok: "TikTok", youtube: "YouTube", website: "Website" };
  var ICON = {
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"/></svg>',
    dl: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v10m0 0l-4-4m4 4l4-4M5 19h14" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };
  // Social logos from Simple Icons (CC0, simpleicons.org), same set as the lineup cards. The globe is ours.
  var SOCIAL = {"instagram": "M7.0301.084c-1.2768.0602-2.1487.264-2.911.5634-.7888.3075-1.4575.72-2.1228 1.3877-.6652.6677-1.075 1.3368-1.3802 2.127-.2954.7638-.4956 1.6365-.552 2.914-.0564 1.2775-.0689 1.6882-.0626 4.947.0062 3.2586.0206 3.6671.0825 4.9473.061 1.2765.264 2.1482.5635 2.9107.308.7889.72 1.4573 1.388 2.1228.6679.6655 1.3365 1.0743 2.1285 1.38.7632.295 1.6361.4961 2.9134.552 1.2773.056 1.6884.069 4.9462.0627 3.2578-.0062 3.668-.0207 4.9478-.0814 1.28-.0607 2.147-.2652 2.9098-.5633.7889-.3086 1.4578-.72 2.1228-1.3881.665-.6682 1.0745-1.3378 1.3795-2.1284.2957-.7632.4966-1.636.552-2.9124.056-1.2809.0692-1.6898.063-4.948-.0063-3.2583-.021-3.6668-.0817-4.9465-.0607-1.2797-.264-2.1487-.5633-2.9117-.3084-.7889-.72-1.4568-1.3876-2.1228C21.2982 1.33 20.628.9208 19.8378.6165 19.074.321 18.2017.1197 16.9244.0645 15.6471.0093 15.236-.005 11.977.0014 8.718.0076 8.31.0215 7.0301.0839m.1402 21.6932c-1.17-.0509-1.8053-.2453-2.2287-.408-.5606-.216-.96-.4771-1.3819-.895-.422-.4178-.6811-.8186-.9-1.378-.1644-.4234-.3624-1.058-.4171-2.228-.0595-1.2645-.072-1.6442-.079-4.848-.007-3.2037.0053-3.583.0607-4.848.05-1.169.2456-1.805.408-2.2282.216-.5613.4762-.96.895-1.3816.4188-.4217.8184-.6814 1.3783-.9003.423-.1651 1.0575-.3614 2.227-.4171 1.2655-.06 1.6447-.072 4.848-.079 3.2033-.007 3.5835.005 4.8495.0608 1.169.0508 1.8053.2445 2.228.408.5608.216.96.4754 1.3816.895.4217.4194.6816.8176.9005 1.3787.1653.4217.3617 1.056.4169 2.2263.0602 1.2655.0739 1.645.0796 4.848.0058 3.203-.0055 3.5834-.061 4.848-.051 1.17-.245 1.8055-.408 2.2294-.216.5604-.4763.96-.8954 1.3814-.419.4215-.8181.6811-1.3783.9-.4224.1649-1.0577.3617-2.2262.4174-1.2656.0595-1.6448.072-4.8493.079-3.2045.007-3.5825-.006-4.848-.0608M16.953 5.5864A1.44 1.44 0 1 0 18.39 4.144a1.44 1.44 0 0 0-1.437 1.4424M5.8385 12.012c.0067 3.4032 2.7706 6.1557 6.173 6.1493 3.4026-.0065 6.157-2.7701 6.1506-6.1733-.0065-3.4032-2.771-6.1565-6.174-6.1498-3.403.0067-6.156 2.771-6.1496 6.1738M8 12.0077a4 4 0 1 1 4.008 3.9921A3.9996 3.9996 0 0 1 8 12.0077", "soundcloud": "M23.999 14.165c-.052 1.796-1.612 3.169-3.4 3.169h-8.18a.68.68 0 0 1-.675-.683V7.862a.747.747 0 0 1 .452-.724s.75-.513 2.333-.513a5.364 5.364 0 0 1 2.763.755 5.433 5.433 0 0 1 2.57 3.54c.282-.08.574-.121.868-.12.884 0 1.73.358 2.347.992s.948 1.49.922 2.373ZM10.721 8.421c.247 2.98.427 5.697 0 8.672a.264.264 0 0 1-.53 0c-.395-2.946-.22-5.718 0-8.672a.264.264 0 0 1 .53 0ZM9.072 9.448c.285 2.659.37 4.986-.006 7.655a.277.277 0 0 1-.55 0c-.331-2.63-.256-5.02 0-7.655a.277.277 0 0 1 .556 0Zm-1.663-.257c.27 2.726.39 5.171 0 7.904a.266.266 0 0 1-.532 0c-.38-2.69-.257-5.21 0-7.904a.266.266 0 0 1 .532 0Zm-1.647.77a26.108 26.108 0 0 1-.008 7.147.272.272 0 0 1-.542 0 27.955 27.955 0 0 1 0-7.147.275.275 0 0 1 .55 0Zm-1.67 1.769c.421 1.865.228 3.5-.029 5.388a.257.257 0 0 1-.514 0c-.21-1.858-.398-3.549 0-5.389a.272.272 0 0 1 .543 0Zm-1.655-.273c.388 1.897.26 3.508-.01 5.412-.026.28-.514.283-.54 0-.244-1.878-.347-3.54-.01-5.412a.283.283 0 0 1 .56 0Zm-1.668.911c.4 1.268.257 2.292-.026 3.572a.257.257 0 0 1-.514 0c-.241-1.262-.354-2.312-.023-3.572a.283.283 0 0 1 .563 0Z", "spotify": "M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z", "tiktok": "M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z", "youtube": "M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z", "website": "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm6.93 6h-2.95a15.7 15.7 0 0 0-1.38-3.56A8.03 8.03 0 0 1 18.93 8zM12 4.04c.83 1.2 1.48 2.53 1.91 3.96h-3.82c.43-1.43 1.08-2.76 1.91-3.96zM4.26 14a8.2 8.2 0 0 1 0-4h3.38a16.5 16.5 0 0 0 0 4H4.26zm.81 2h2.95c.32 1.25.78 2.45 1.38 3.56A7.99 7.99 0 0 1 5.07 16zm2.95-8H5.07a7.99 7.99 0 0 1 4.33-3.56A15.7 15.7 0 0 0 8.02 8zM12 19.96A14.1 14.1 0 0 1 10.09 16h3.82A14.1 14.1 0 0 1 12 19.96zM14.34 14H9.66a14.7 14.7 0 0 1 0-4h4.68a14.7 14.7 0 0 1 0 4zm.25 5.56c.6-1.11 1.06-2.31 1.38-3.56h2.95a8.03 8.03 0 0 1-4.33 3.56zM16.36 14a16.5 16.5 0 0 0 0-4h3.38a8.2 8.2 0 0 1 0 4h-3.38z"};
  var A = null, audio = null, playing = -1, wantPlay = -1;
  // The site build bakes a snapshot of the page (with small local copies of the photo, covers and flyers) so it
  // draws at once. The live answer then replaces it and brings the stream links.
  var SNAP = window.__ARTIST_SNAP && window.__ARTIST_SNAP.slug === slug ? window.__ARTIST_SNAP : null;
  function withLocal(a) {
    if (!SNAP) return a;
    if (/^\/a\//.test(SNAP.photo_url || "")) a.photo_url = SNAP.photo_url;
    (a.tracks || []).forEach(function (t) { if (t.art_key && SNAP.art && SNAP.art[t.art_key]) t.artwork_url = SNAP.art[t.art_key]; });
    (a.shows || []).forEach(function (s) { if (s.image && SNAP.flyers && SNAP.flyers[s.image]) s.image = SNAP.flyers[s.image]; });
    return a;
  }

  function gone(title, text) {
    $("ap").innerHTML = '<section class="ap-gone"><h1>' + title + '</h1><p>' + text + '</p><p><a class="ap-btn" href="/shows">Find a show</a></p></section>';
    $("ap").removeAttribute("aria-busy");
  }
  if (!slug) return gone("No <em>artist</em>", "This link isn't complete.");

  var when = function (iso) { return iso ? new Date(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/Chicago" }) : ""; };
  // The last word of the name in acid green, like every headline on the site.
  function nameHtml(n) {
    var w = String(n || "").trim().split(/\s+/);
    if (w.length < 2) return "<em>" + esc(n) + "</em>";
    return esc(w.slice(0, -1).join(" ")) + " <em>" + esc(w[w.length - 1]) + "</em>";
  }
  // Wide flyers get a wider card so nothing is cropped. Tall and square ones keep the poster width.
  function fitFlyers(root, card) {
    root.querySelectorAll(".pic img").forEach(function (img) {
      var fit = function () { if (img.naturalWidth > img.naturalHeight * 1.15) img.closest(card).classList.add("wide"); img.parentNode.classList.add("in"); };
      if (img.complete && img.naturalWidth) fit(); else img.addEventListener("load", fit);
      img.addEventListener("error", function () { img.parentNode.classList.add("in"); });
    });
  }
  function draw(a) {
    A = a;
    var keep = { s: $("showrail").scrollLeft, t: $("tracks").scrollLeft };
    // A redraw (snapshot, then live) starts from a clean slate so nothing stale stays on screen.
    ["shows", "music", "about", "links"].forEach(function (id) { $(id).hidden = true; });
    document.title = a.name + " · Subduction";
    $("name").innerHTML = nameHtml(a.name);
    $("kick").textContent = [a.hometown, a.genre].filter(Boolean).join(" / ") || "Artist";
    if (a.photo_url) {
      var img = $("photoimg"); img.className = ""; img.removeAttribute("width"); img.removeAttribute("height");
      img.alt = a.name; img.src = a.photo_url; $("photo").classList.remove("art");
    } else $("photo").classList.add("art");
    var bg = function (u) { return u ? ' style="background-image:url(\'' + esc(String(u).replace(/'/g, "%27")) + '\')"' : ""; };
    // Shows: one flyer per show, swipe sideways when there's more than one.
    if (a.shows && a.shows.length) {
      $("showsn").textContent = a.shows.length > 1 ? a.shows.length + " upcoming" : "Next up";
      $("showrail").innerHTML = a.shows.map(function (x) {
        var line = [when(x.when), x.city].filter(Boolean).join(" · ");
        // The flyer shows whole at its own shape (tall poster or wide banner), with a soft glow of itself behind it.
        var art = x.image ? '<span class="ap-fi pic" style="--g:url(\'' + esc(String(x.image).replace(/'/g, "%27")) + '\')"><img src="' + esc(x.image) + '" alt="' + esc(x.name) + ' flyer" decoding="async"></span>'
          : '<span class="ap-fi none"><b>' + esc(x.name) + "</b><em>" + esc(when(x.when)) + "</em></span>";
        return '<a class="ap-fly" href="' + esc(x.url) + '">' + art +
          '<span class="ap-fm"><b>' + esc(x.name) + "</b><small>" + esc(line) + '</small></span><span class="ap-tix">Tickets</span></a>';
      }).join("");
      fitFlyers($("showrail"), ".ap-fly");
      $("showdots").innerHTML = a.shows.length > 1 ? a.shows.map(function (_, i) { return "<i" + (i ? "" : ' class="on"') + "></i>"; }).join("") : "";
      $("shows").hidden = false;
    }
    // Music: square covers in a row. Tap one to play, the player at the bottom takes over.
    if (a.tracks && a.tracks.length) {
      var free = a.tracks.filter(function (t) { return t.dl; }).length;
      $("musicn").textContent = a.tracks.length + (a.tracks.length > 1 ? " tracks" : " track") + (free ? " · " + free + " free" : "");
      $("tracks").innerHTML = a.tracks.map(function (t, i) {
        var mine = String(t.artist || "").toLowerCase() === String(a.name || "").toLowerCase();
        return '<div class="ap-t" data-i="' + i + '"><button type="button" class="ap-cv' + (t.artwork_url ? "" : " none") + '" data-play="' + i + '" aria-label="Play ' + esc(t.title) + '"' + bg(t.artwork_url) + ">" +
          '<span class="ap-eq" aria-hidden="true"><i></i><i></i><i></i></span><i class="ap-pl">' + ICON.play + "</i></button>" +
          "<b>" + esc(t.title) + "</b>" + (mine ? "" : "<small>" + esc(t.artist) + "</small>") +
          (t.dl ? '<a class="ap-dl" href="/t?d=' + encodeURIComponent(t.dl) + '" aria-label="Free download: ' + esc(t.title) + '">' + ICON.dl + "Free download</a>" : '<span class="ap-only">Unreleased</span>') + "</div>";
      }).join("");
      $("music").hidden = false;
    }
    if (a.bio) { $("bio").textContent = a.bio; $("about").hidden = false; }
    var links = Object.keys(LABEL).filter(function (k) { return a.links && /^https:\/\//.test(a.links[k] || ""); });
    if (links.length) {
      $("links").innerHTML = links.map(function (k) { return '<a href="' + esc(a.links[k]) + '" target="_blank" rel="noopener nofollow me" aria-label="' + esc(a.name) + " on " + LABEL[k] + '" title="' + LABEL[k] + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + SOCIAL[k] + '" fill="currentColor"/></svg></a>'; }).join("");
      $("links").hidden = false;
    }
    $("share").hidden = false;
    $("ap").removeAttribute("aria-busy");
    $("showrail").scrollLeft = keep.s; $("tracks").scrollLeft = keep.t;
    if (playing >= 0) paint();
  }

  // ---- player: one track at a time. Tap a cover to play or pause, the bar at the bottom follows along ----
  function paint() {
    var on = audio && !audio.paused;
    document.querySelectorAll(".ap-t").forEach(function (el) {
      var me = +el.getAttribute("data-i") === playing;
      el.classList.toggle("on", me); el.classList.toggle("live", me && !!on);
      el.querySelector(".ap-pl").innerHTML = me && on ? ICON.pause : ICON.play;
    });
    if (playing < 0) return;
    var t = A.tracks[playing];
    $("player").hidden = false; document.body.classList.add("has-player");
    $("pcover").style.backgroundImage = t.artwork_url ? "url('" + t.artwork_url.replace(/'/g, "%27") + "')" : "";
    $("ptitle").textContent = t.title; $("partist").textContent = t.artist || A.name;
    $("pplay").innerHTML = on ? ICON.pause : ICON.play; $("pplay").setAttribute("aria-label", on ? "Pause" : "Play");
    if (t.dl) { $("pdl").href = "/t?d=" + encodeURIComponent(t.dl); $("pdl").innerHTML = ICON.dl; $("pdl").hidden = false; } else $("pdl").hidden = true;
  }
  function toggle(i) {
    if (playing === i && audio) { if (audio.paused) audio.play().catch(function () {}); else audio.pause(); return paint(); }
    if (audio) audio.pause();
    document.querySelectorAll("audio").forEach(function (x) { try { x.pause(); } catch (e) {} });
    var t = A.tracks[i];
    // Still on the snapshot: play as soon as the stream links arrive.
    if (!t.audio_url) { wantPlay = i; var b = document.querySelector('[data-play="' + i + '"]'); if (b) b.classList.add("wait"); return; }
    playing = i; $("pbar").style.width = "0";
    audio = new Audio(t.audio_url); audio.preload = "auto";
    audio.addEventListener("timeupdate", function () { if (audio.duration) $("pbar").style.width = (100 * audio.currentTime / audio.duration) + "%"; });
    audio.addEventListener("ended", function () { if (i + 1 < A.tracks.length) toggle(i + 1); else { audio.pause(); paint(); } });
    audio.addEventListener("pause", paint); audio.addEventListener("play", paint);
    audio.play().catch(paint); paint();
  }
  $("tracks").addEventListener("click", function (e) { var b = e.target.closest("[data-play]"); if (b) toggle(+b.getAttribute("data-play")); });
  $("pplay").addEventListener("click", function () { if (playing >= 0) toggle(playing); });
  // Dots under the flyers follow the swipe.
  $("showrail").addEventListener("scroll", function () {
    var r = $("showrail"), c = r.firstElementChild; if (!c) return;
    var n = Math.round(r.scrollLeft / (c.offsetWidth + 12));
    $("showdots").querySelectorAll("i").forEach(function (d, k) { d.classList.toggle("on", k === n); });
  }, { passive: true });
  $("share").addEventListener("click", function () {
    var url = (A && A.url) || location.href;
    if (navigator.share) return navigator.share({ title: A ? A.name : "Artist", url: url }).catch(function () {});
    var done = function () { $("share").textContent = "Link copied"; setTimeout(function () { $("share").textContent = "Share"; }, 2000); };
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, function () { window.prompt("Copy this link:", url); });
    else window.prompt("Copy this link:", url);
  });

  if (SNAP) draw(withLocal(JSON.parse(JSON.stringify(SNAP))));
  fetch(FN + "?s=" + encodeURIComponent(slug)).then(function (r) {
    if (r.status === 404) return gone("Not <em>here</em>", "This artist page isn't live right now.");
    if (!r.ok) throw new Error();
    return r.json().then(function (a) {
      draw(withLocal(a));
      if (wantPlay >= 0 && A.tracks[wantPlay] && A.tracks[wantPlay].audio_url) { var w = wantPlay; wantPlay = -1; toggle(w); }
    });
  }).catch(function () {
    // With a snapshot on screen the page still reads fine. Only the music can't play.
    $("msg").textContent = SNAP ? "Music didn't load. Check your connection and refresh." : "No signal. Check your connection and try again.";
    $("ap").removeAttribute("aria-busy");
  });
})();
