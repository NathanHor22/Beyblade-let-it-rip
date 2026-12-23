"""Metal for the interface: the corner plate on the big screen and the round gauge on the phone.

blender --background --factory-startup --python art/plates.py -- <out folder> [plate|gauge|iris|ball|all]

Every picture is looked at from straight above, so the page can lay text and moving parts on top.
Lights are rendered twice, off and on, and the page shows as much of the lit picture as it needs.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from look import *
from mathutils import Matrix

argv = sys.argv[sys.argv.index("--") + 1:]
out, what = os.path.abspath(argv[0]), argv[1] if len(argv) > 1 else "all"
os.makedirs(out, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
random.seed(5)

ENAMEL, SPIN, LAMP = 10, 11, 12
# Same paint and light colours as PLAYER_COLORS in packages/game/src/parts.ts
SEATS = [("7a0a05", "ff1c08"), ("0e3478", "1c62ff"), ("b98504", "ff9a00"), ("b9b5a8", "ffe6bd")]
WIDE, TALL = 4.3, 1.34
IRIS = 0.60 / 0.198                             # larger than the hole in the gauge, whose collar hides the hinges


def rect(x0, y0, x1, y1, cut=0.0):
    if not cut:
        return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    return [(x0 + cut, y0), (x1 - cut, y0), (x1, y0 + cut), (x1, y1 - cut), (x1 - cut, y1), (x0 + cut, y1), (x0, y1 - cut), (x0, y0 + cut)]


def hexbolt(p, x, y, z, size, mat=STEEL, washer=0.0):
    a = random.uniform(0, 60)
    if washer:
        p.ring(size * 0.8, washer, z, z + 0.018, STEEL, 0.006, 28, at=(x, y, 0)); z += 0.016
    v = [(x + s * math.cos((k * 60 + a) / 360 * TAU), y + s * math.sin((k * 60 + a) / 360 * TAU), z + h) for s, h in ((size, -0.004), (size, size * 0.55), (size * 0.84, size * 0.75)) for k in range(6)]
    p.add(v, [(i * 6 + k, i * 6 + (k + 1) % 6, i * 6 + 6 + (k + 1) % 6, i * 6 + 6 + k) for i in range(2) for k in range(6)] + [tuple(range(12, 18))], mat, 0.8)


def dome(p, x, y, z, r, h, mat, n=28):
    rows = [(r * math.cos(t), h * math.sin(t)) for t in (0, 0.35, 0.7, 1.05, 1.35)]
    v = [(x + w * math.cos(k / n * TAU), y + w * math.sin(k / n * TAU), z + q) for w, q in rows for k in range(n)]
    p.add(v, [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(len(rows) - 1) for k in range(n)] + [tuple(range((len(rows) - 1) * n, len(rows) * n))], mat, 0)


def corner_plate():
    p = Part("plate")
    # Backing sheet, cut by hand with a torch: ears for the two hanging bolts, a bite out of the bottom edge.
    edge = [(-2.13, 0.16), (-2.13, 0.60), (-2.06, 0.65), (-1.2, 0.662), (-0.3, 0.65), (0.6, 0.665), (1.5, 0.652), (2.08, 0.655), (2.14, 0.59), (2.13, 0.18),
            (2.00, 0.05), (1.99, -0.52), (1.88, -0.645), (1.05, -0.66), (0.46, -0.65), (0.41, -0.60), (0.30, -0.595), (0.24, -0.655), (-0.7, -0.662), (-1.86, -0.65), (-1.99, -0.53), (-2.0, 0.04)]
    p.plate(edge[::-1], 0.0, 0.055, IRON, 0.014)
    for x in (-2.03, 2.03):
        hexbolt(p, x, 0.41, 0.055, 0.062, STEEL, 0.088)
    # Score panel, in the player's paint. One corner has been hit hard enough to fold it.
    p.plate([(-1.90, -0.50), (-1.83, -0.57), (-0.99, -0.57), (-0.93, -0.51), (-0.93, 0.40), (-1.08, 0.56), (-1.84, 0.56), (-1.90, 0.50)], 0.055, 0.115, PAINT, 0.018, extra=0.2, turn=0.9)
    p.plate([(-0.925, 0.415), (-0.925, 0.565), (-1.065, 0.565)], 0.055, 0.082, PAINT, 0.008, extra=0.6)
    for x, y in ((-1.80, 0.46), (-1.80, -0.47), (-1.03, -0.47), (-1.16, 0.46)):
        hexbolt(p, x, y, 0.113, 0.036)
    # Name strip: black enamel under a steel lip.
    p.plate(rect(-0.81, 0.07, 1.06, 0.555, 0.03), 0.055, 0.080, ENAMEL, 0.010, extra=0.3)
    # The slot the spin lights sit in.
    p.plate(rect(-0.81, -0.56, 1.06, -0.05), 0.050, 0.060, RUBBER, 0.0)
    for r in (rect(-0.83, -0.115, 1.08, -0.035), rect(-0.83, -0.575, 1.08, -0.495), rect(-0.83, -0.51, -0.765, -0.10), rect(1.015, -0.51, 1.08, -0.10)):
        p.plate(r, 0.055, 0.125, STEEL, 0.016)
    for x in (-0.80, 0.125, 1.048):
        for y in (-0.075, -0.535):
            hexbolt(p, x, y, 0.124, 0.022, BRASS)
    n = 16; step = 1.76 / n
    for k in range(n):
        x = -0.755 + k * step + step * 0.14
        p.plate(rect(x, -0.475, x + step * 0.74, -0.135, 0.012), 0.058, 0.090, SPIN, 0.012, extra=(k + 0.5) / n)
    # Warning lamp in a guard, over hazard paint, with a strip for the name of the special.
    p.plate(rect(1.17, -0.11, 1.90, 0.565, 0.05), 0.055, 0.080, HAZARD, 0.012, extra=0.4, turn=-0.7)
    cx, cy = 1.535, 0.225
    p.ring(0.205, 0.285, 0.078, 0.150, STEEL, 0.012, 40, at=(cx, cy, 0)); p.ring(0.001, 0.21, 0.078, 0.095, RUBBER, 0.004, 32, at=(cx, cy, 0))
    for k in range(6):
        x, y = pol(0.246, k * 60 + 14); hexbolt(p, cx + x, cy + y, 0.149, 0.020, BRASS)
    dome(p, cx, cy, 0.092, 0.195, 0.20, LAMP)
    for a in (28, 118):
        c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
        p.hose([(cx + c * d, cy + s * d, z) for d, z in ((-0.245, 0.14), (-0.20, 0.27), (0, 0.33), (0.20, 0.27), (0.245, 0.14))], 0.013, STEEL, 8, 7, 0.4)
    p.plate(rect(1.17, -0.575, 1.90, -0.225, 0.03), 0.055, 0.078, ENAMEL, 0.010, extra=0.7, turn=0.6)
    # A repair: a strap welded across a crack, half under the name strip.
    p.plate([(-0.905, -0.03), (-0.845, -0.05), (-0.845, 0.30), (-0.90, 0.31)], 0.055, 0.074, STEEL, 0.008)
    return p.build()


def gear_edge(count, high, low):
    a, r = [], {}
    for t in range(count):
        for f, rad in ((0.0, high), (0.55, high), (0.68, low), (0.90, low)):
            ang = (t + f) / count * TAU; a.append(ang); r[round(ang, 6)] = rad
    return a, lambda x: r[round(x, 6)]


def gauge_ring():
    p = Part("gauge")
    a, r = gear_edge(36, 1.0, 0.972)
    p.ring(0.885, r, 0.0, 0.10, IRON, 0.014, angles=a)
    p.ring(0.70, 0.90, 0.0, 0.045, RUBBER, 0.004, 72)
    p.ring(0.872, 0.930, 0.03, 0.135, STEEL, 0.008, 72)
    # Painted collar in three pieces, like the blade's armour.
    for k in range(3):
        c = 90 + k * 120
        p.plate(arc(0.735, c - 55, 0.735, c + 55, 26) + arc(0.555, c + 52, 0.555, c - 52, 22), 0.03, 0.125, PAINT, 0.016, extra=0.2 + 0.1 * k)
        for d in (-46, -16, 16, 46):
            x, y = pol(0.645, c + d); hexbolt(p, x, y, 0.123, 0.030)
        for s in (-1, 1):
            for j in range(3):
                q = c + s * (25 + j * 6)
                p.plate([pol(0.60, q - 1.6), pol(0.69, q - 1.6 + s * 2.2), pol(0.69, q + 1.6 + s * 2.2), pol(0.60, q + 1.6)][::1], 0.123, 0.1275, HAZARD if j != 1 else RUBBER, 0)
        x = c + 60
        p.plate([pol(0.56, x - 3.2), pol(0.735, x - 2.6), pol(0.735, x + 2.6), pol(0.56, x + 3.2)], 0.02, 0.085, STEEL, 0.010)
    p.ring(0.497, 0.567, 0.02, 0.150, BRASS, 0.010, 64)
    for k in range(12):
        x, y = pol(0.955, k * 30 + 15); hexbolt(p, x, y, 0.099, 0.022)
    n = 32
    for k in range(n):                          # lit clockwise from the top, as the phone counts
        c = 90 - (k + 0.5) * 360 / n; h = 360 / n * 0.40
        p.plate([pol(0.755, c - h), pol(0.862, c - h), pol(0.862, c + h), pol(0.755, c + h)], 0.042, 0.078, SPIN, 0.010, extra=(k + 0.5) / n)
    return p.build()


def iris_blade():
    c = pol(0.183, 0)
    pts = [(x - c[0], y - c[1]) for x, y in [pol(0.198, -9), pol(0.198, 12), pol(0.196, 34), pol(0.150, 62), pol(0.075, 88), pol(0.030, 96), pol(0.055, 40), pol(0.10, 4)]]
    p = Part("iris"); p.plate([(x * IRIS, y * IRIS) for x, y in pts], 0.0, 0.016, STEEL, 0.004)
    return p.build()


# ---- colours, light and camera
def glass(name, colour, lit):
    """A lamp: dark tinted glass, or the same glass with the bulb on."""
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]
    c = rgb(colour); b.inputs["Base Color"].default_value = (c[0] * 0.10, c[1] * 0.10, c[2] * 0.10, 1); b.inputs["Roughness"].default_value = 0.34 if name == "spin" else 0.18; b.inputs["Specular IOR Level"].default_value = 0.22 if name == "spin" else 0.5
    b.inputs["Emission Color"].default_value = c; b.inputs["Emission Strength"].default_value = lit
    return m


def colours(seat, spin=0.0, lamp_on=0.0):
    paint, light = SEATS[seat]
    m = palette(paint=paint, rust=0.60)
    m[ENAMEL] = worn("enamel", "16130f", 0, 0.42, 0.10, True)
    for q in m.values():                        # hammered: deeper dents than the blades have
        for n in q.node_tree.nodes:
            if n.type == "BUMP" and abs(n.inputs["Distance"].default_value - 0.012) < 1e-6:
                n.inputs["Distance"].default_value = 0.019
    m[SPIN] = glass("spin", light, spin); m[LAMP] = glass("lamp", "ff5200", lamp_on)
    return m


def move_to(seat):
    """Rust follows the position in space, so moving the whole set gives each player different damage."""
    for o in scene.objects:
        if o.type in ("MESH", "LIGHT", "CAMERA"):
            o.location.z += seat * 3.7 - getattr(move_to, "now", 0) * 3.7
    move_to.now = seat


def shoot(name, objects, mats, size, samples=96):
    dress(objects, mats)
    cycles(size, samples, os.path.join(out, name + ".png")); bpy.ops.render.render(write_still=True); print("CARD", name, flush=True)


w = bpy.data.worlds.new("w"); scene.world = w; w.use_nodes = True
b = w.node_tree.nodes.get("Background") or w.node_tree.nodes.new("ShaderNodeBackground"); b.inputs[0].default_value = rgb("4a525e"); b.inputs[1].default_value = 0.42
cam = camera((0, 0, 6), (0, 0, 0), 50); cam.rotation_euler = (0, 0, 0); cam.data.type = "ORTHO"


def lights(k=1.0):
    """Low and from the top left, so every dent and bolt head throws a shadow."""
    lamp((-3.4 * k, 3.6 * k, 2.1 * k), 560 * k * k, "ffd9ab", 1.4, 1.4, (0, 0, 0)); lamp((3.8 * k, 1.6 * k, 2.6 * k), 190 * k * k, "a9c8ff", 0.8, 3.0, (0, 0, 0))
    lamp((0.4 * k, -4.2 * k, 3.6 * k), 80 * k * k, "fff0dc", 4.0, 0.7, (0, 0, 0))
    # A strip almost overhead: brushed steel seen square on has nothing else to shine with.
    o = lamp((-0.9 * k, 0.9 * k, 4.4 * k), 85 * k * k, "fff4e6", 5.0 * k, 0.5 * k, (-0.2, 0.1, 0)); o.rotation_euler.z += math.radians(24)


if what in ("all", "plate"):
    lights()
    o = corner_plate(); cam.data.ortho_scale = WIDE; size = (1290, round(1290 * TALL / WIDE))
    for seat in range(4):
        move_to(seat); shoot(f"plate-{seat}", [o], colours(seat), size)
        # Lamp and spin lights never touch each other's part of the picture, so one lit render does for both.
        shoot(f"plate-{seat}-lit", [o], colours(seat, 1.5, 1.9), size)
    move_to(0)
    bpy.data.objects.remove(o)
    for l in [q for q in scene.objects if q.type == "LIGHT"]:
        bpy.data.objects.remove(l)

if what in ("all", "gauge", "iris", "ball"):
    lights(0.62)
if what in ("all", "gauge"):
    o = gauge_ring(); cam.data.ortho_scale = 2.02
    for seat in range(4):
        move_to(seat); shoot(f"gauge-{seat}", [o], colours(seat), (900, 900)); shoot(f"gauge-{seat}-lit", [o], colours(seat, 1.5), (900, 900))
    move_to(0)
    bpy.data.objects.remove(o)
if what in ("all", "iris"):
    base = iris_blade(); base.hide_render = True; cam.data.ortho_scale = 1.06; mats = colours(0); mats[STEEL] = worn("blade", "5d6166", 1, 0.34, 0.45); dress([base], mats)
    for frame in range(12):
        opening = 2 + 38 * frame / 11; shown = []
        for k in range(7):
            a = k * 360 / 7; c = bpy.data.objects.new("show", base.data); scene.collection.objects.link(c); shown.append(c)
            # Each blade leans on the next one, so all seven overlap the same way round.
            c.location = (*pol(0.183 * IRIS, a), 0.03)
            c.rotation_euler = (Matrix.Rotation(math.radians(a - opening), 3, "Z") @ Matrix.Rotation(math.radians(5), 3, "Y")).to_euler()
        shoot(f"iris-{frame:02d}", shown, mats, (420, 420), 64)
        for c in shown:
            bpy.data.objects.remove(c)
if what in ("all", "ball"):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=0.5); o = bpy.context.object; o.data.shade_smooth()
    o.data.uv_layers.active.name = "wear"
    for q in o.data.uv_layers["wear"].data:
        q.uv = (0, 0.5)
    o.data.materials.append(worn("chrome", "e4e8ec", 1, 0.10, 0.05)); cam.data.ortho_scale = 1.04
    cycles((160, 160), 96, os.path.join(out, "ball.png")); bpy.ops.render.render(write_still=True); print("CARD ball", flush=True)
