// The site's page art. Each file is drawn from code by scripts/art.py (numpy), never an AI image,
// so the set stays on brand, small, and rebuilds the same every time.
// Rule: "laser" palette (pink + cyan) on fan and artist pages, "brand" palette (acid green) on promoter and legal pages.
// Two looks: "smoke" (lasers in a smoky room, the main art) and "print" (halftone screenprint, for loud spots).
// Run: node scripts/art.mjs [outDir] [name...]   (default site/assets/art, all files)
// Needs python3 with numpy, scipy and pillow (pip install numpy scipy pillow).
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const out = process.argv[2] || join(root, "site/assets/art");
const only = process.argv.slice(3);

// The set. Each entry: file name, look, width, height, options, webp quality.
export const SET = [
  // Files pages already use. Names and sizes are fixed (scripts/page-art.test.mjs). Keep each under 45KB.
  // /fees banner: green sub wave, screenprinted
  ["fees-wave", "print", 960, 300, { pal: "brand", shape: "wave", dot: 16 }, 50],
  // fan pages: /shows empty states, /collection, /me sign-in, artist pages
  ["fans-burst", "smoke", 960, 400, { pal: "laser", seed: 8, beams: 30, spread: [-1.15, 1.15], exposure: 1.6, grain: 0.02 }, 70],
  // artist pages (/a/<name>) and the artist home: tall laser stage behind the photo and name
  ["artist-stage", "smoke", 720, 1280, { pal: "laser", seed: 4, beams: 26, spread: [-0.7, 0.7] }, 70],
  // /privacy and /terms strip: green sub cone, screenprinted
  ["legal-rings", "print", 960, 160, { pal: "brand", shape: "cone", cx: 0.85, cy: 0.5, rings: 7, dot: 14 }, 70],

  // Library for the poster layout. Smoke: wide 1600x900 banners, tall 900x1600 phone heroes.
  // Print files are 1200x675 / 675x1200 because halftone dots cost a lot of bytes.
  ["smoke-fan-wide", "smoke", 1600, 900, { pal: "laser", seed: 4, beams: 30, spread: [-1.05, 1.05] }, 72],
  ["smoke-fan-tall", "smoke", 900, 1600, { pal: "laser", seed: 4, beams: 26, spread: [-0.7, 0.7] }, 70],
  ["smoke-cross-wide", "smoke", 1600, 900, { pal: "laser", seed: 9, beams: 16, sources: [[0, 0.08, 1, [-1.25, -0.25]], [1, 0.08, 1, [0.25, 1.25]]] }, 72],
  ["smoke-cross-tall", "smoke", 900, 1600, { pal: "laser", seed: 9, beams: 14, sources: [[0, 0.04, 1, [-0.9, -0.1]], [1, 0.04, 1, [0.1, 0.9]]] }, 70],
  ["smoke-green-wide", "smoke", 1600, 900, { pal: "brand", seed: 5, beams: 22, sources: [[0.5, 1.03, -1]], spread: [-0.8, 0.8] }, 72],
  ["smoke-green-tall", "smoke", 900, 1600, { pal: "brand", seed: 12, beams: 18, sources: [[1.02, 0, 1, [0.15, 1.1]]] }, 70],
  ["print-cone-wide", "print", 1200, 675, { pal: "laser", shape: "cone", cx: 0.78, cy: 0.62, rings: 5, dot: 20 }, 50],
  ["print-cone-tall", "print", 675, 1200, { pal: "laser", shape: "cone", cx: 0.7, cy: 0.42, rings: 5, dot: 26 }, 50],
  ["print-wave-wide", "print", 1200, 675, { pal: "brand", shape: "wave", dot: 11 }, 50],
  ["print-wave-tall", "print", 675, 1200, { pal: "brand", shape: "wave", vertical: true, dot: 18 }, 50],
];

if (import.meta.url === `file://${process.argv[1]}`) {
  mkdirSync(out, { recursive: true });
  for (const [name, kind, w, h, o, q] of SET) {
    if (only.length && !only.includes(name)) continue;
    process.stdout.write(execFileSync("python3", [join(root, "scripts/art.py"), name, kind, String(w), String(h), JSON.stringify(o), String(q), out]));
  }
}
