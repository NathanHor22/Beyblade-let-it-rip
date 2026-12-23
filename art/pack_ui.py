"""Turns the interface renders into small web pictures, and lights the lamps.

python art/pack_ui.py <plates folder> <layers folder> <assets folder>

Renders of lit glass come out flat and pale, so the bulbs are built here from the difference between the lit and
unlit picture: deep colour at the edge, hot in the middle, with light spilling over the metal around them.
"""
import glob, os, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, zoom

plates, layers, out = sys.argv[1:4]
os.makedirs(f"{out}/ui", exist_ok=True)
LIGHTS = [(255, 38, 14), (38, 112, 255), (255, 164, 10), (255, 236, 196)]
LAMP = (255, 92, 10)
WIDE, TALL = 4.3, 1.34
# Parts of the plate that light up, in the units of art/plates.py: x from, x to, y from, y to
SLOT, BULB = (-0.95, 1.20, -0.66, 0.04), (1.115, 1.955, -0.195, 0.645)


def load(name):
    return np.asarray(Image.open(f"{plates}/{name}.png").convert("RGBA"), float) / 255


def save(a, name, width=None, quality=84):
    im = Image.fromarray((np.clip(a, 0, 1) * 255).round().astype("uint8"), "RGBA")
    if width and width < im.width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    im.save(f"{out}/{name}.webp", quality=quality, method=6)


def light(off, on, colour, keep, spread):
    """`keep` limits which lamps come on."""
    c = np.array(colour) / 255
    bulb = np.clip((np.abs(on - off)[..., :3].max(2) * keep - 0.18) / 0.12, 0, 1)
    core = np.clip(gaussian_filter(bulb, spread * 0.55) * 2.1 - 1.05, 0, 1) * bulb
    face = c + (1 - c) * (core ** 1.4 * 0.46)[..., None]
    halo = gaussian_filter(bulb, spread) * 0.60 + gaussian_filter(bulb, spread * 2.6) * 0.42
    rgb = off[..., :3] * (1 - bulb[..., None]) + face * bulb[..., None]
    glow = halo[..., None] * c * (1 - bulb[..., None]) * (0.35 + 1.5 * off[..., :3])
    return 1 - (1 - np.clip(rgb, 0, 1)) * (1 - np.clip(glow, 0, 1)), off[..., 3] * np.clip(np.maximum(bulb, halo * 6), 0, 1)


def crop(rgb, alpha, box):
    h, w = alpha.shape; x0, x1, y0, y1 = box
    a, b = round((x0 / WIDE + 0.5) * w), round((x1 / WIDE + 0.5) * w); c, d = round((0.5 - y1 / TALL) * h), round((0.5 - y0 / TALL) * h)
    a, c = max(a, 0), max(c, 0)
    return np.dstack([rgb, alpha])[c:d, a:b]


for seat in range(4):
    off, on = load(f"plate-{seat}"), load(f"plate-{seat}-lit"); h, w = off.shape[:2]
    save(off, f"ui/plate-{seat}", 1100)
    x = (np.arange(w) / w - 0.5) * WIDE; left = np.broadcast_to(x < 1.1, (h, w)).astype(float)
    save(crop(*light(off, on, LIGHTS[seat], left, 9), SLOT), f"ui/plate-{seat}-spin", 550)
    save(crop(*light(off, on, LAMP, 1 - left, 26), BULB), f"ui/plate-{seat}-lamp", 215)
    off, on = load(f"gauge-{seat}"), load(f"gauge-{seat}-lit")
    save(off, f"ui/gauge-{seat}", 820)
    rgb, a = light(off, on, LIGHTS[seat], 1.0, 13); save(np.dstack([rgb, a]), f"ui/gauge-{seat}-spin", 820)

frames = [np.asarray(Image.open(f).convert("RGBA").resize((360, 360), Image.LANCZOS), float) / 255 for f in sorted(glob.glob(f"{plates}/iris-*.png"))]
save(np.concatenate(frames, 0), "ui/iris", quality=78)
save(load("ball"), "ui/ball", 128)

# Chipped paint: a tile that knocks flakes and scratches out of lettering.
rng = np.random.default_rng(11); H, W = 192, 384
def noise(s): g = gaussian_filter(rng.standard_normal((H, W)), s, mode="wrap"); return g / g.std()
n = noise(9) * 0.55 + noise(3.2) * 0.42 + noise(1.1) * 0.34; n = n / n.std()
flake = np.clip((1.52 - n) / 0.16, 0, 1)
drag = gaussian_filter(rng.standard_normal((H, W)), (0.55, 16), mode="wrap"); drag = np.clip((2.35 - drag / drag.std()) / 0.25, 0, 1)
save(np.dstack([np.ones((H, W, 3)), flake * (0.25 + 0.75 * drag)]), "ui/chips", quality=70)

for f in glob.glob(f"{layers}/*.png"):
    Image.open(f).save(f"{out}/cards/layer_{os.path.basename(f)[:-4]}.webp", quality=82, method=6)
for f in sorted(glob.glob(f"{out}/ui/*.webp")):
    print("SAVED", os.path.basename(f), Image.open(f).size, os.path.getsize(f) // 1024, "KB")
