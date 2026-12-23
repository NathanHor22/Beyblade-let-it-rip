"""Crops the chosen photo of each element for the garage. Usage: python art/pack_elements.py <photos> <cards folder>"""
import sys
from PIL import Image

src, out = sys.argv[1:3]
for name, shot in {"fire": 2, "wind": 1, "lightning": 3, "frost": 0}.items():
    for seat in range(4):
        im = Image.open(f"{src}/{name}-{seat}-{shot}.png").convert("RGB").crop((100, 50, 760, 539))
        im.resize((560, 415), Image.LANCZOS).save(f"{out}/element_{name}_{seat}.webp", quality=82)
