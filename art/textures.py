"""Tiling surface detail, floor marks and the effect atlas. Needs numpy, scipy and pillow.

python art/textures.py <build folder> <assets folder>
"""
import sys
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, map_coordinates

build, out = sys.argv[1], sys.argv[2]
rng = np.random.default_rng(8)
N = 512


def octave(n, lo, hi, fall=0.55):
    a, w, total = 0, 1, 0
    s = lo
    while s >= hi:
        g = gaussian_filter(rng.standard_normal((n, n)), s, mode="wrap"); a = a + g / g.std() * w; total += w; w *= fall; s /= 2
    a = a / total
    r = np.argsort(np.argsort(a.ravel())).reshape(a.shape) / a.size      # even spread, so thresholds mean percentages
    return r


# R fine scratches, G flakes, B large rust patches, A height for dents and pitting
sc = Image.new("L", (N * 3, N * 3), 0); d = ImageDraw.Draw(sc)
for _ in range(620):
    x, y = rng.uniform(N, 2 * N, 2); a = rng.normal(0.5, 0.35) if rng.random() < 0.7 else rng.uniform(0, np.pi); l = rng.exponential(60) + 12; v = int(rng.uniform(40, 255))
    for ox in (-N, 0, N):
        for oy in (-N, 0, N):
            d.line([(x + ox, y + oy), (x + ox + l * np.cos(a), y + oy + l * np.sin(a))], fill=v, width=1 if rng.random() < 0.9 else 2)
scratch = np.asarray(sc.crop((N, N, 2 * N, 2 * N)), float) / 255
grain = octave(N, 2, 0.6)
R = np.clip(0.35 * grain + 0.75 * scratch, 0, 1)
G = octave(N, 26, 0.8, 0.66)
B = octave(N, 70, 1.6, 0.52)
dents = octave(N, 40, 14, 0.5); pits = np.clip((octave(N, 5, 1.2, 0.7) - 0.72) / 0.28, 0, 1)
A = np.clip(0.62 * dents + 0.38 * (1 - pits), 0, 1)
Image.fromarray((np.stack([R, G, B, A], 2) * 255).astype("uint8"), "RGBA").save(f"{out}/surface.png", optimize=True)

# ---- floor marks, 4 x 2 cells of 256. White shape in alpha, tone in colour
C = 256
yy, xx = np.mgrid[0:C, 0:C] / (C - 1) * 2 - 1
r, th = np.hypot(xx, yy), np.arctan2(yy, xx)
def nz(s): return octave(C, s, max(1, s / 12), 0.6)
def cell(cover, tone): return np.concatenate([np.broadcast_to(np.asarray(tone, float), (C, C, 3)) if np.ndim(tone) == 1 else np.repeat(tone[..., None], 3, 2), np.clip(cover * np.clip((1 - r) / 0.12, 0, 1), 0, 1)[..., None]], 2)
spokes = map_coordinates(octave(C, 7, 2, 0.6), [np.mod((th / np.pi + 1) * 128 * 1.0, C - 1), r * 26], order=1, mode="wrap")
scorch = np.clip(1.25 - r * (1.15 + 0.75 * spokes) - 0.30 * nz(16), 0, 1) ** 1.2
scorch2 = np.clip(1.15 - np.hypot(xx * 0.8, yy * 1.5) * (1.2 + 0.7 * spokes[::-1]) - 0.25 * nz(12), 0, 1)
frost = np.clip(1.05 - r * (1.0 + 0.5 * spokes) - 0.1, 0, 1) * (0.35 + 0.65 * np.abs(2 * nz(9) - 1) ** 0.5)
swept = np.clip(np.sin((r * 9 + th * 0.7 + nz(20) * 1.1) * np.pi) * 0.6 + 0.2, 0, 1) * np.clip(1 - np.abs(r - 0.55) / 0.42, 0, 1) * (0.4 + 0.6 * nz(10))
bolt = Image.new("L", (C * 2, C * 2), 0); bd = ImageDraw.Draw(bolt)
def branch(x, y, a, l, w):
    while l > 0 and w > 0.5:
        q = rng.uniform(10, 26); a2 = a + rng.normal(0, 0.45); nx, ny = x + q * np.cos(a2), y + q * np.sin(a2)
        bd.line([(x, y), (nx, ny)], fill=255, width=int(max(1, w))); x, y, l = nx, ny, l - q; w *= 0.93
        if rng.random() < 0.3: branch(x, y, a + rng.choice([-1, 1]) * rng.uniform(0.4, 1.1), l * 0.6, w * 0.6)
for k in range(7): branch(C, C, k / 7 * 2 * np.pi + rng.normal(0, 0.2), 210, 8)
b = np.asarray(bolt.resize((C, C), Image.LANCZOS), float) / 255; bolt = np.clip(b + gaussian_filter(b, 5) * 1.3, 0, 1)
glowc = np.clip(1 - r, 0, 1) ** 2.4
flash = np.clip(1.6 * np.clip(1 - r * (1.0 + 2.6 * map_coordinates(octave(C, 5, 2.5, 0.6), [np.mod((th / np.pi + 1) * 128, C - 1), np.full_like(r, 9.0)], order=1, mode="wrap")), 0, 1) ** 1.3 + np.clip(1 - r * 2.4, 0, 1), 0, 1)
shock = np.exp(-((r - 0.80) / 0.055) ** 2) + 0.45 * np.clip((r - 0.35) / 0.45, 0, 1) * (r < 0.80) * (0.4 + 0.6 * nz(8))
cells = [cell(scorch, [0.03, 0.025, 0.022]), cell(scorch2, [0.03, 0.025, 0.022]), cell(frost, [0.86, 0.94, 1.0]), cell(swept, [0.62, 0.60, 0.56]),
         cell(bolt, [0.05, 0.04, 0.06]), cell(glowc, [1.0, 1.0, 1.0]), cell(flash, [1.0, 1.0, 1.0]), cell(shock, [1.0, 1.0, 1.0])]
sheet = np.concatenate([np.concatenate(cells[:4], 1), np.concatenate(cells[4:], 1)], 0)
sheet[..., :3] *= sheet[..., 3:]
Image.fromarray((np.clip(sheet, 0, 1) * 255).astype("uint8"), "RGBA").save(f"{out}/marks.webp", quality=90, exact=True)
print("textures done")
