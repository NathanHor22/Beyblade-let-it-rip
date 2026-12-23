"""Packs rendered frames into one atlas. Colours stay premultiplied, so one blend mode draws both glow and smoke.

python art/flipbook.py <out.webp> <columns> <cell> <folder>[:first:count:every] ...
Each folder fills whole rows, in the order given.
"""
import glob, sys
import numpy as np
from PIL import Image

out, cols, cell = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
rows = []
for spec in sys.argv[4:]:
    path, *rest = spec.replace(":/", "|").split(":"); path = path.replace("|", ":/")
    first, count, every = (list(map(int, rest)) + [0, 10**6, 1][len(rest):])
    files = sorted(glob.glob(path + "/[0-9]*.npy")) or sorted(glob.glob(path + "/[0-9]*.png"))[first::every][:count]
    cells = []
    for f in files:
        if f.endswith(".npy"):          # light and cover already separate
            q = np.load(f); q = np.stack([np.asarray(Image.fromarray(q[..., c]).resize((cell, cell), Image.LANCZOS)) for c in range(4)], 2)
            g = np.linspace(-1, 1, cell); m = np.clip((1 - np.maximum(abs(g)[None], abs(g)[:, None])) / 0.10, 0, 1)[..., None]
            cells.append(np.clip(q, 0, 1) * m); continue
        a = np.asarray(Image.open(f).convert("RGBA").resize((cell, cell), Image.LANCZOS), float) / 255
        # Blender writes straight alpha: put colour back as light actually leaving the gas
        rgb, al = a[..., :3] * a[..., 3:], a[..., 3:]
        # fade the outer edge so a clipped wisp never shows a square
        g = np.linspace(-1, 1, cell); m = np.clip((1 - np.maximum(abs(g)[None], abs(g)[:, None])) / 0.10, 0, 1)[..., None]
        cells.append(np.concatenate([rgb, al], 2) * m)
    while len(cells) % cols:
        cells.append(np.zeros((cell, cell, 4)))
    rows += [np.concatenate(cells[i:i + cols], 1) for i in range(0, len(cells), cols)]
    print(path, len(files), "frames")
sheet = np.concatenate(rows, 0)
Image.fromarray((np.clip(sheet, 0, 1) * 255 + 0.5).astype("uint8"), "RGBA").save(out, quality=88, method=6, exact=True)
print(out, sheet.shape)
