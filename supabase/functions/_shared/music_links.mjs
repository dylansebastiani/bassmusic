// Track links a promoter pastes on Show music (SoundCloud, Drive, Dropbox, anything https). Pure, so it can be tested.
// We only store the cleaned address. Nothing is fetched from these hosts by our functions.
const KINDS = [["soundcloud", /(^|\.)soundcloud\.com$|^on\.soundcloud\.com$/], ["drive", /^(drive|docs)\.google\.com$/], ["dropbox", /(^|\.)dropbox\.com$/],
  ["spotify", /^open\.spotify\.com$/], ["bandcamp", /(^|\.)bandcamp\.com$/], ["youtube", /(^|\.)youtube\.com$|^youtu\.be$/], ["mixcloud", /(^|\.)mixcloud\.com$/], ["wetransfer", /(^|\.)wetransfer\.com$|^we\.tl$/]];
export const MAX_MUSIC_LINKS = 10;
export function musicKind(url) {
  let host = ""; try { host = new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return "link"; }
  for (const [k, re] of KINDS) if (re.test(host)) return k;
  return "link";
}
// One pasted line or many. Returns { links: [clean https addresses], error? } and never throws.
export function cleanMusicLinks(input) {
  const raw = (Array.isArray(input) ? input : String(input || "").split(/[\s,]+/)).map((x) => String(x || "").trim()).filter(Boolean);
  const out = [];
  for (let v of raw) {
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(v) && /^[\w-]+(\.[\w-]+)+(\/|$)/.test(v)) v = "https://" + v;   // soundcloud.com/you/track pasted bare
    let u; try { u = new URL(v); } catch { return { links: [], error: "That doesn't look like a link. Paste the whole address." }; }
    if (u.protocol === "http:") u.protocol = "https:";
    if (u.protocol !== "https:" || u.username || u.password || !u.hostname.includes(".") || /@/.test(u.pathname + u.search)) return { links: [], error: "Use a normal web link that starts with https." };
    u.hash = "";
    const href = u.href;
    if (href.length > 300) return { links: [], error: "That link is too long. Use the short share link." };
    if (!out.includes(href)) out.push(href);
  }
  if (out.length > MAX_MUSIC_LINKS) return { links: [], error: "A show can have up to " + MAX_MUSIC_LINKS + " links." };
  return { links: out };
}
