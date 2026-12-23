"""The whole blade in four see-through layers, so the phone can pull it apart and light up one part.

blender --background --factory-startup --python art/layers.py -- <out folder>

Every layer is shot in place by the same flat camera. The page slides them up and down to open the stack.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from blade import *
from look import *

out = os.path.abspath(sys.argv[sys.argv.index("--") + 1]); os.makedirs(out, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
P = build_all(); studio(0.5); scene = bpy.context.scene
PAINTS = ["7a0a05", "123a80", "b07408", "b9b5a8"]    # PLAYER_COLORS in packages/game/src/parts.ts
third = (60, 180, 300)
for o in P.values():
    o.hide_render = True
steel = palette(paint=PAINTS[0], rust=0.62)
dress(P.values(), steel); dress([o for n, o in P.items() if n.startswith("disc_")], palette(rust=1.0))
loc = Vector((0.55, -5.2, 3.7)); aim = Vector((0, 0, 0.30))
cam = camera(loc, aim, 50); cam.data.type = "ORTHO"; cam.data.ortho_scale = 2.72
lamp((-1.4, -2.6, -0.9), 45, "ffd2a0", 1.2, 1.2, (0, 0, 0.1))
shown = []


def show(name, angles=(0,), at=None, z=0.0, yaw=0.0):
    for a in angles:
        c = bpy.data.objects.new("show", P[name].data); scene.collection.objects.link(c); shown.append(c)
        c.rotation_euler = (0, 0, math.radians(a + yaw)); c.location = (*(pol(at, a) if at else (0, 0)), z)


def shoot(name):
    cycles((640, 480), 80, os.path.join(out, name + ".png")); bpy.ops.render.render(write_still=True); print("CARD", name, flush=True)
    for o in shown:
        bpy.data.objects.remove(o)
    shown.clear()


# The tips are dark steel in the blade's own shadow, so they get lights of their own.
extra = [lamp((-1.2, -2.4, 0.3), 60, "ffe2c0", 0.8, 0.8, (0, 0, 0.1)), lamp((1.5, -1.8, 0.5), 40, "c4dcff", 0.6, 1.2, (0, 0, 0.1))]
for t in ("flat", "needle", "ball", "rush"):
    show("tip_" + t); show("spring"); shoot("tip_" + t)
for l in extra:
    l.hide_render = True
for d in ("feather", "balanced", "heavy"):
    show("disc_" + d); shoot("disc_" + d)
for c in ("leech", "overdrive", "wild"):
    show("hub")
    for k in range(7):
        a = k * 360 / 7; show("iris", (a,), 0.183, 0.524); shown[-1].rotation_euler.z = math.radians(a - 34)
    if c == "leech":
        for a in (30, 150, 270):
            show("core_leech", (a,), 0.27, 0.50, yaw=8)
    else:
        show("core_" + c, range(0, 360, 60) if c == "overdrive" else (30, 150, 270))
    shoot("core_" + c)
for seat, paint in enumerate(PAINTS):
    dress([P["ring_" + r] for r in ("fang", "hammer", "saw", "shell")], palette(paint=paint, rust=0.62))
    for r in ("fang", "hammer", "saw", "shell"):
        for n in ("chassis", "ringgear", "sun"):
            show(n)
        show("planet", (0, 120, 240), SUN + PLANET); show("ram", third); show("ring_" + r, third); shoot(f"ring_{r}_{seat}")
