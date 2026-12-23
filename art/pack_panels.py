"""Turns the panel renders into pictures the page can stretch, tile and tint.

python art/pack_panels.py <panels folder> <assets folder>

  sheet.webp  bare iron, repeats in both directions
  wear.webp   chips, rust and dents with the paint left see-through, so any colour can go underneath
  frame, edge, slot   borders for CSS border-image: four corners, and sides that repeat without a seam
"""
import os, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

src, out = sys.argv[1:3]; out += "/ui"; os.makedirs(out, exist_ok=True)
rng = np.random.default_rng(4)


def load(name):
    return np.asarray(Image.open(f"{src}/{name}.png").convert("RGBA"), float) / 255


def save(a, name, scale=1.0, quality=82):
    im = Image.fromarray((np.clip(a, 0, 1) * 255).round().astype("uint8"), "RGBA")
    if (a[..., 3] > 0.999).all():
        im = im.convert("RGB")
    if scale != 1:
        im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
    im.save(f"{out}/{name}.webp", quality=quality, alpha_quality=quality, method=6)
    print("SAVED", name, im.size, os.path.getsize(f"{out}/{name}.webp") // 1024, "KB")


def loop(a, size, axis):
    """Cuts `a` to `size` along one axis so that its end runs into its start. The join is ragged, so it does not read as a line."""
    a = np.moveaxis(a, axis, 1); lap = a.shape[1] - size; t = np.linspace(0, 1, lap)[None, :]
    n = gaussian_filter(rng.standard_normal((a.shape[0], lap)), 6); n = n / (n.std() + 1e-9) * 0.16
    w = np.clip((t + n * np.sin(np.pi * t) - 0.5) / 0.18 + 0.5, 0, 1)[..., None]
    b = a[:, :size].copy(); b[:, :lap] = a[:, :lap] * w + a[:, size:] * (1 - w)
    return np.moveaxis(b, 1, axis)


def damage(white, black):
    """Where the two pictures agree there is no paint. Dents and fading come from how evenly the white paint is lit."""
    solid = white[..., 3] > 0.99; d = (white - black)[..., :3].mean(2); full = np.percentile(d[solid], 70)
    chip = np.clip((np.clip(1 - d / full, 0, 1) - 0.22) / 0.55, 0, 1)
    metal = np.clip(black[..., :3] / np.maximum(1 - d / full, 0.35)[..., None], 0, 1)
    lit = gaussian_filter(np.where(chip > 0.02, np.median(d[solid]), d), 1.3); lit = lit / np.median(lit[solid]) - 1
    dark, bright = np.clip(-lit * 1.9, 0, 0.5), np.clip(lit * 1.5, 0, 0.30)
    shade = np.where(dark > bright, dark, bright); tint = np.where((dark > bright)[..., None], (0.10, 0.05, 0.03), (1.0, 0.97, 0.90))
    a = chip + shade * (1 - chip)
    rgb = (metal * chip[..., None] + tint * (shade * (1 - chip))[..., None]) / np.maximum(a, 0.02)[..., None]
    return np.dstack([rgb, a * white[..., 3]])


def nine(a, corner, name, scale, quality=82, fade=False):
    """Corners stay, sides become seamless, the middle is empty."""
    ys, xs = np.where(a[..., 3] > 0.5); a = a[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    h, w = a.shape[:2]
    if fade:                                        # the middle of the plate is another picture, so blend into it
        y, x = np.mgrid[:h, :w]; edge = np.minimum(np.minimum(x, w - 1 - x), np.minimum(y, h - 1 - y)) / corner
        a = a.copy(); a[..., 3] *= np.clip((0.95 - edge) / 0.5, 0, 1)
    c = corner; lap = 90; W, H = w - 2 * c - lap, h - 2 * c - lap
    q = np.zeros((H + 2 * c, W + 2 * c, 4))
    q[:c, :c], q[:c, -c:], q[-c:, :c], q[-c:, -c:] = a[:c, :c], a[:c, -c:], a[-c:, :c], a[-c:, -c:]
    q[:c, c:-c], q[-c:, c:-c] = loop(a[:c, c:-c], W, 1), loop(a[-c:, c:-c], W, 1)
    q[c:-c, :c], q[c:-c, -c:] = loop(a[c:-c, :c], H, 0), loop(a[c:-c, -c:], H, 0)
    save(q, name, scale, quality); print("      slice", round(c * scale))


s = load("sheet"); save(loop(loop(s, 1024, 0), 1024, 1), "sheet", 0.75, 80)
save(loop(loop(damage(load("wear-white"), load("wear-black")), 960, 0), 960, 1), "wear", 0.6, 45)
nine(load("frame"), 180, "frame", 0.6)
nine(damage(load("edge-white"), load("edge-black")), 48, "edge", 0.75, 70, True)
nine(load("slot"), 36, "slot", 0.75)
save(load("bolt"), "bolt", 0.5)
sign = load("sign"); ys, xs = np.where(sign[..., 3] > 0.05); save(sign[ys.min():ys.max() + 1, xs.min():xs.max() + 1], "sign", 0.8, 84)
