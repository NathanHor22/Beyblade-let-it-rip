#!/usr/bin/env bash
# Rebuilds every game asset from source. Needs Blender 5 and Python with numpy, scipy and pillow.
#   BLENDER=/path/to/blender PY=python bash art/build.sh [effects|models|cards|ui|elements|all]
# "elements" photographs the running game, so it needs `pnpm dev` and is not part of "all".
set -euo pipefail
cd "$(dirname "$0")/.."
BLENDER="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.0/blender.exe}"
PY="${PY:-python}"
WHAT="${1:-all}"
OUT=apps/web/public/assets
mkdir -p art/build "$OUT/cards"
run() { "$BLENDER" --background --factory-startup --python "$@" 2>&1 | grep -E "Error|Traceback|BLADE|ARENA|EXPORTED|SAVED|CARD" | grep -v HIPEW || true; }

if [[ $WHAT == all || $WHAT == effects ]]; then
  $PY art/flame_sim.py art/build/blast blast 3
  $PY art/flame_sim.py art/build/dust dust 5
  $PY art/flame_sim.py art/build/stream stream 4
  $PY art/flame_sim.py art/build/stream2 stream 12
  $PY art/flame_sim.py art/build/puff1 puff 1
fi
if [[ $WHAT == all || $WHAT == effects || $WHAT == pack ]]; then
  $PY art/flipbook.py art/build/fx_big.png 8 256 art/build/blast
  $PY art/flipbook.py art/build/fx_small.png 16 128 art/build/dust art/build/stream art/build/stream2 art/build/puff1
  $PY -c "from PIL import Image; import numpy as np; a=np.concatenate([np.asarray(Image.open('art/build/fx_big.png')),np.asarray(Image.open('art/build/fx_small.png'))],0); print(a.shape); Image.fromarray(a).save('$OUT/fx.webp',quality=86,method=6,exact=True)"
  $PY art/textures.py art/build "$OUT"
fi
if [[ $WHAT == all || $WHAT == models ]]; then
  run art/blade.py -- export art/build/blade.glb
  run art/arena.py -- art/build/arena.glb "$OUT/arena.hdr"
  cp art/build/blade.glb art/build/arena.glb "$OUT/"
fi
if [[ $WHAT == all || $WHAT == cards ]]; then
  run art/cards.py -- art/build/cards 420
  $PY -c "import glob,os; from PIL import Image; [Image.open(f).save('$OUT/cards/'+os.path.basename(f)[:-4]+'.webp',quality=84) for f in glob.glob('art/build/cards/*.png')]"
fi
if [[ $WHAT == all || $WHAT == ui ]]; then
  run art/plates.py -- art/build/plates all
  run art/layers.py -- art/build/layers
  NAME="$(sed -n 's/^export const GAME_NAME = "\(.*\)";$/\1/p' packages/game/src/protocol.ts)"
  FONT="$(ls "$PWD"/apps/web/node_modules/@fontsource/big-shoulders-stencil/files/big-shoulders-stencil-latin-800-normal.woff)"
  run art/panels.py -- art/build/panels all "${NAME^^}" "$FONT"
  mkdir -p "$OUT/ui"
  $PY art/pack_ui.py art/build/plates art/build/layers "$OUT"
  $PY art/pack_panels.py art/build/panels "$OUT"
fi
if [[ $WHAT == elements ]]; then
  node art/elements.mjs art/build/elements
  $PY art/pack_elements.py art/build/elements "$OUT/cards"
fi
ls -la "$OUT"
