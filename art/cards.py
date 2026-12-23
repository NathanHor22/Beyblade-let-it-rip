"""Pictures of each part for the phone's build screen, in every player's colour.

blender --background --factory-startup --python art/cards.py -- <out folder> [size] [only]
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from blade import *
from look import *

argv = sys.argv[sys.argv.index("--") + 1:]
out, size, only = os.path.abspath(argv[0]), int(argv[1]) if len(argv) > 1 else 384, argv[2] if len(argv) > 2 else ""
bpy.ops.wm.read_factory_settings(use_empty=True)
P = build_all(); studio()
dress(P.values(), palette(rust=0.62))
third = (60, 180, 300)
shown = []


def show(name, angles=(0,), at=None, z=0.0, flat=0.0, yaw=0.0):
    for a in angles:
        c = bpy.data.objects.new("show", P[name].data); scene.collection.objects.link(c); shown.append(c)
        c.rotation_euler = (0, 0, math.radians(a + yaw))
        c.location = (*(pol(at, a) if at else (0, 0)), z)
        if yaw and at:
            c.location = (*pol(at, a), z)


def iris(opening):
    for k in range(7):
        a = k * 360 / 7; c = bpy.data.objects.new("show", P["iris"].data); scene.collection.objects.link(c); shown.append(c)
        c.location = (*pol(0.183, a), 0.524); c.rotation_euler.z = math.radians(a - opening)


scene = bpy.context.scene
for o in P.values():
    o.hide_render = True
cam = camera((0.2, -3.3, 2.6), (0, 0, 0.32), 58)
jobs = {}
for r in ("fang", "hammer", "saw", "shell"):
    jobs["ring_" + r] = (lambda r=r: (show("ring_" + r, third), show("chassis"), show("ringgear"), show("ram", third)), (0.2, -3.5, 2.5), (0, -0.02, 0.30), 58)
for d in ("feather", "balanced", "heavy"):
    jobs["disc_" + d] = (lambda d=d: show("disc_" + d), (0.2, -3.2, 2.5), (0, 0, 0.20), 58)
for t in ("flat", "needle", "ball", "rush"):
    jobs["tip_" + t] = (lambda t=t: (show("tip_" + t), show("spring")), (0.15, -1.55, -0.30), (0, 0, 0.115), 70)
jobs["core_leech"] = (lambda: (show("hub"), iris(38), [show("core_leech", (a,), 0.27, 0.50, yaw=8) for a in (30, 150, 270)]), (0.2, -2.4, 2.2), (0, -0.04, 0.42), 55)
jobs["core_overdrive"] = (lambda: (show("hub"), iris(38), show("core_overdrive", range(0, 360, 60))), (0.15, -1.75, 1.75), (0, -0.01, 0.52), 62)
jobs["core_wild"] = (lambda: (show("hub"), iris(38), show("core_wild", (30, 150, 270))), (0.15, -1.9, 1.9), (0, -0.02, 0.50), 58)
os.makedirs(out, exist_ok=True)
under = [lamp((-1.4, -2.2, -1.2), 70, "ffd2a0", 1.2, 1.2, (0, 0, 0.1)), lamp((1.8, -1.4, -0.9), 60, "bcd6ff", 0.8, 1.6, (0, 0, 0.1))]
# The tip is bare steel on every blade. Everything else is somebody's.
shots = [(n, -1) for n in jobs if n.startswith("tip_")] + [(n, s) for s in range(len(SEATS)) for n in jobs if not n.startswith("tip_")]
wearing = -1
for name, seat in shots:
    if only and only not in name:
        continue
    make, loc, aim, lens = jobs[name]
    if seat != wearing:
        wearing = seat; dress(P.values(), coat(seat)); dress([o for n, o in P.items() if n.startswith("ring_")], coat(seat, body=False))
    for l in under:
        l.hide_render = not name.startswith("tip_")
    make(); cam.location = loc; cam.rotation_euler = (Vector(aim) - Vector(loc)).to_track_quat("-Z", "Y").to_euler(); cam.data.lens = lens
    cycles((size, size), 64, os.path.join(out, (name if seat < 0 else f"{name}_{seat}") + ".png")); bpy.ops.render.render(write_still=True)
    for o in shown:
        bpy.data.objects.remove(o)
    shown.clear(); print("CARD", name, flush=True)
