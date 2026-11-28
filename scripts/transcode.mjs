// Makes a small MP3 copy of every uploaded track that doesn't have one yet, for playback only.
// Run by .github/workflows/transcode.yml. The original upload is never moved, renamed or deleted.
// Env: SUPABASE_URL, SERVICE_KEY. Needs ffmpeg on the PATH.
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const URL_ = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const KEY = process.env.SERVICE_KEY || "";
const H = { apikey: KEY, Authorization: `Bearer ${KEY}` };
const BUCKET = "playlists";
const LOSSLESS = /\.(wav|aiff?|flac)$/i;
const enc = (p) => p.split("/").map(encodeURIComponent).join("/");

// Which rows need a copy: never converted, or the artist swapped the file since.
export const needsCopy = (t) => !!t && typeof t.path === "string" && LOSSLESS.test(t.path) && t.stream_of !== t.path;
// The copy sits next to the original, named by track id, so a replaced track overwrites its old copy.
export const copyPath = (t) => t.path.replace(/[^/]+$/, "") + `stream-${t.id}.mp3`;

async function main() {
  if (!URL_ || !KEY) throw new Error("SUPABASE_URL and SERVICE_KEY are needed.");
  const r = await fetch(`${URL_}/rest/v1/playlist_tracks?select=id,path,stream_of&order=created_at.desc&limit=500`, { headers: H });
  if (!r.ok) throw new Error(`list ${r.status} ${await r.text()}`);
  const todo = (await r.json()).filter(needsCopy).slice(0, 12);
  console.log(`${todo.length} track(s) to convert`);
  let failed = 0;
  for (const t of todo) {
    const dir = mkdtempSync(join(tmpdir(), "tr-"));
    try {
      const src = join(dir, "in" + t.path.match(LOSSLESS)[0].toLowerCase()), out = join(dir, "out.mp3");
      const d = await fetch(`${URL_}/storage/v1/object/${BUCKET}/${enc(t.path)}`, { headers: H });
      if (!d.ok) throw new Error(`download ${d.status}`);
      writeFileSync(src, Buffer.from(await d.arrayBuffer()));
      execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", src, "-vn", "-map_metadata", "-1", "-codec:a", "libmp3lame", "-b:a", "256k", out]);
      const dest = copyPath(t);
      const u = await fetch(`${URL_}/storage/v1/object/${BUCKET}/${enc(dest)}`, { method: "POST", headers: { ...H, "Content-Type": "audio/mpeg", "x-upsert": "true", "Cache-Control": "3600" }, body: readFileSync(out) });
      if (!u.ok) throw new Error(`upload ${u.status} ${await u.text()}`);
      const p = await fetch(`${URL_}/rest/v1/playlist_tracks?id=eq.${t.id}&path=eq.${encodeURIComponent(t.path)}`, { method: "PATCH", headers: { ...H, "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify({ stream_path: dest, stream_of: t.path }) });
      if (!p.ok) throw new Error(`save ${p.status} ${await p.text()}`);
      console.log(`ok ${t.id}`);
    } catch (e) { failed++; console.error(`failed ${t.id}: ${e.message}`); }
    finally { rmSync(dir, { recursive: true, force: true }); }
  }
  if (failed) process.exit(1);
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) main().catch((e) => { console.error(e.message); process.exit(1); });
