# Renders the site's page art. Called by scripts/art.mjs, which holds the list of files.
# Two looks, both drawn from code so they stay on brand and rebuild the same every time:
#   smoke  lasers photographed in a smoky room: beams break up in thin haze, glow in thick haze, film grain
#   print  screenprinted flyer: big bass shapes in coarse halftone, two inks a few pixels off register
# Palettes: "laser" (pink + cyan, fan and artist pages) and "brand" (acid green, promoter and legal pages).
# Needs python3 with numpy, scipy and pillow.
# Run: python3 scripts/art.py <name> <smoke|print> <w> <h> '<json options>' <webp quality> <out dir>
import json, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates, zoom

CYAN, MAGENTA, VIOLET = (0.0, 0.9, 1.0), (1.0, 0.17, 0.84), (0.55, 0.35, 1.0)
GREEN = (0.714, 1.0, 0.0)  # #B6FF00
INKS = {"laser": [CYAN, MAGENTA], "brand": [GREEN, GREEN]}


# ---------- shared ----------
def fbm(h, w, rng, octaves=6, base=4, persist=0.55):
    out = np.zeros((h, w)); amp = 1.0; tot = 0
    for o in range(octaves):
        n = base * 2 ** o
        g = rng.random((max(2, int(n * h / w)) + 1, n + 1))
        out += zoom(g, (h / g.shape[0], w / g.shape[1]), order=3)[:h, :w] * amp
        tot += amp; amp *= persist
    out /= tot
    return (out - out.min()) / (out.max() - out.min())

def wisps(h, w, rng):
    """Domain-warped noise, reads as curling smoke."""
    a, b = fbm(h, w, rng, 6, 3), fbm(h, w, rng, 6, 3)
    base = fbm(h, w, rng, 7, 5)
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    f = map_coordinates(base, [np.clip(y + (a - .5) * h * .35, 0, h - 1), np.clip(x + (b - .5) * w * .25, 0, w - 1)], order=1)
    return (f - f.min()) / (f.max() - f.min())

def grain(img, rng, amt):
    n = gaussian_filter(rng.normal(0, 1, img.shape[:2]), 0.6)
    n /= n.std()
    return img + amt * n[..., None] * (0.35 + np.sqrt(np.clip(img.mean(-1, keepdims=True), 0, 1)))

def blur3(img, s):
    return np.stack([gaussian_filter(img[..., c], s) for c in range(3)], -1)

def fade(img, side, frac=0.5):
    """Melt one edge into black so text can sit there."""
    h, w = img.shape[:2]
    t = np.linspace(0, 1, h if side in ("top", "bottom") else w)
    if side in ("top", "left"): t = 1 - t
    m = np.clip((1 - t) / frac, 0, 1) ** 1.5
    return img * (m[:, None, None] if side in ("top", "bottom") else m[None, :, None])


# ---------- smoke ----------
def smoke(w, h, pal="laser", seed=1, sources=((0.5, -0.03, 1),), beams=28, spread=(-0.9, 0.9), exposure=1.25, **_):
    rng = np.random.default_rng(seed)
    k = h / 900  # beam sizes were tuned at 900px tall
    haze = np.clip(wisps(h, w, rng) - 0.38, 0, None) ** 1.3 * 4.0
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    img = np.zeros((h, w, 3), np.float32)
    for si, src in enumerate(sources):
        sx, sy, down = src[:3]
        sp = src[3] if len(src) > 3 else spread
        px, py = sx * w, sy * h
        base = np.pi / 2 if down > 0 else -np.pi / 2
        rx, ry = x - px, y - py
        for i in range(beams):
            t = i / max(1, beams - 1)
            a = base + sp[0] + (sp[1] - sp[0]) * (t + rng.normal(0, 0.35 / beams))
            dx, dy = np.cos(a), np.sin(a)
            along = rx * dx + ry * dy
            perp = np.abs(-rx * dy + ry * dx)
            wid = 1.2 * max(k, 0.6) * (1 + along / (h * 2.5)) * (0.7 + rng.random() * 0.8)
            beam = np.exp(-(perp / wid) ** 2) + np.exp(-(perp / (wid * 9)) ** 2) * 0.12
            fall = np.where(along > 0, 1 / (1 + along / (h * 1.6)), 0)
            col = INKS[pal][(i + si) % 2]
            if pal == "laser" and rng.random() < 0.15: col = VIOLET
            img += (beam * fall * (0.04 + haze) * (0.3 + rng.random() ** 2 * 1.6))[..., None] * np.array(col, np.float32)
        d = np.hypot(rx, ry)
        img += (np.exp(-(d / (w * 0.006)) ** 2) * 4 + np.exp(-(d / (w * 0.03)) ** 2) * 0.3)[..., None]
    img += blur3(img, w / 25) * haze[..., None] * 1.4  # smoke lit by the beams
    img = img + 0.5 * blur3(img, 4 * k) + 0.35 * blur3(img, 18 * k) + 0.25 * blur3(img, 60 * k)  # bloom
    img = 1 - np.exp(-img * exposure)
    yy, xx = np.mgrid[0:h, 0:w]
    img *= np.clip(1 - 0.8 * np.hypot((xx / w - .5) * w / h, yy / h - .5) ** 2, 0, 1)[..., None]
    return img


# ---------- print ----------
def halftone(tone, period, angle):
    h, w = tone.shape
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    c, s = np.cos(angle), np.sin(angle)
    u, v = x * c + y * s, -x * s + y * c
    cu, cv = (np.floor(u / period) + .5) * period, (np.floor(v / period) + .5) * period
    t = map_coordinates(tone, [np.clip(cu * s + cv * c, 0, h - 1), np.clip(cu * c - cv * s, 0, w - 1)], order=1)
    r = np.sqrt(np.clip(t, 0, 0.8)) * period * 0.72  # capped so dots never fuse into blocks
    return np.clip(r - np.hypot(u - cu, v - cv) + 0.75, 0, 1)

def tone_cone(w, h, cx=0.7, cy=0.5, rings=5, **_):
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    d = np.hypot(x - cx * w, y - cy * h) / h
    t = (0.5 + 0.5 * np.cos(d * rings * 2 * np.pi * (1 + d * 0.25))) * np.exp(-d * 0.9)
    return np.clip(t ** 1.6 + np.exp(-(d / 0.14) ** 2), 0, 1) ** 2.2

def tone_wave(w, h, vertical=False, **_):
    if vertical: return tone_wave(h, w).T[:, ::-1].copy()
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    X, Y = x / w, y / h
    env = 0.08 + 0.34 * np.exp(-((X - 0.55) / 0.28) ** 2)
    sig = np.sin(X * 2 * np.pi * 3.2) * env
    band = np.exp(-((Y - .5 - sig) / (0.035 + env * 0.25)) ** 2)
    fill = np.where(np.abs(Y - .5) < np.abs(sig), 0.55, 0.0) * (np.abs(sig) > 0.02)
    return np.clip(band + fill * (0.5 + 0.5 * np.cos(X * 120)), 0, 1)

def tone_lasers(w, h, seed=4, **o):
    """The smoke lasers, split into one tone per ink."""
    ph = smoke(w, h, "laser", seed, **o)
    return np.clip((ph[..., 2] - ph[..., 0] * .3) * 1.8, 0, 1), np.clip((ph[..., 0] - ph[..., 1] * .3) * 1.8, 0, 1)

def printed(w, h, pal="laser", shape="cone", seed=3, dot=13, **o):
    rng = np.random.default_rng(seed)
    p = max(5, dot * w / 1600 if w >= h else dot * h / 1600)
    if shape == "lasers": t1, t2 = tone_lasers(w, h, **o)
    else: t1 = (tone_cone if shape == "cone" else tone_wave)(w, h, **o); t2 = t1 * 0.9
    tex = 0.85 + 0.15 * fbm(h, w, rng, 4, 12)
    layers = [(halftone(t1, p, 0.26), INKS[pal][0], (0, 0))]
    if pal == "laser": layers.append((halftone(t2, p, 1.31), INKS[pal][1], (max(2, round(p * .4)), max(1, round(p * .25)))))
    img = np.zeros((h, w, 3), np.float32)
    for m, col, (ox, oy) in layers:
        m = np.roll(np.roll(m, oy, 0), ox, 1) * tex
        img = 1 - (1 - img) * (1 - m[..., None] * np.array(col))  # light inks on black
    return img


if __name__ == "__main__":
    name, kind, w, h, opts, q, out = sys.argv[1:8]
    w, h, q, o = int(w), int(h), int(q), json.loads(opts)
    side, g = o.pop("fade", None), o.pop("grain", 0.025 if kind == "smoke" else 0.0)
    # Draw at least 1600px on the long side so small files keep the same look, then scale down.
    ss = max(1.0, 1600 / max(w, h))
    img = (smoke if kind == "smoke" else printed)(round(w * ss), round(h * ss), **o)
    if side: img = fade(img, side)
    im = Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8))
    if ss > 1: im = im.resize((w, h), Image.LANCZOS)
    img = np.asarray(im).astype(np.float32) / 255
    if g: img = grain(img, np.random.default_rng(o.get("seed", 1)), g)
    Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).save(f"{out}/{name}.webp", "WEBP", quality=q, method=6)
    print(f"{out}/{name}.webp")
