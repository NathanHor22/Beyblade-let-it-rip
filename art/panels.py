"""The rest of the interface metal: stretchy panels, painted plates, a bolt and the title sign.

blender --background --factory-startup --python art/panels.py -- <out folder> [sheet|wear|frame|edge|slot|bolt|sign|all] [name on the sign] [font file]

Panels have to fit any size, so they are rendered as a wide piece that art/pack_ui.py cuts into corners and
repeating edges. All light comes from far away: a piece must look the same wherever it lands on the page.
Painted pieces are shot twice, in white and in black paint. The difference tells the packer where paint is,
so one picture of the damage works over any colour.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from look import *
from mathutils import Matrix

argv = sys.argv[sys.argv.index("--") + 1:]
out, what = os.path.abspath(argv[0]), argv[1] if len(argv) > 1 else "all"
NAME = (argv[2] if len(argv) > 2 else "LET IT RIP").split()
FONT = argv[3] if len(argv) > 3 else ""
os.makedirs(out, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
random.seed(9)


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


# ---- light: a sky that is bright at the top left, and one sun for crisp shadows
def sky():
    w = bpy.data.worlds.new("w"); scene.world = w; w.use_nodes = True; t = w.node_tree; t.nodes.clear(); N, L = t.nodes.new, t.links.new
    o, b, co = N("ShaderNodeOutputWorld"), N("ShaderNodeBackground"), N("ShaderNodeTexCoord"); L(b.outputs[0], o.inputs[0])
    def lobe(d, a, z, lo, hi):
        v = N("ShaderNodeVectorMath"); v.operation = "DOT_PRODUCT"; v.inputs[1].default_value = Vector(d).normalized(); L(co.outputs["Generated"], v.inputs[0])
        r = N("ShaderNodeMapRange"); r.interpolation_type = "SMOOTHSTEP"; L(v.outputs["Value"], r.inputs[0])
        for k, x in enumerate((a, z, lo, hi)):
            r.inputs[k + 1].default_value = x
        return r.outputs[0]
    s = N("ShaderNodeMath"); s.operation = "ADD"; L(lobe((-0.28, 0.42, 0.86), 0.90, 0.995, 0.16, 2.1), s.inputs[0]); L(lobe((0.7, 0.1, 0.55), 0.7, 1.0, 0.0, 0.45), s.inputs[1])
    b.inputs[0].default_value = rgb("d9dde4"); L(s.outputs[0], b.inputs[1])
    for d, e, c, a in (((-0.75, 0.80, 0.62), 3.6, "ffdcb4", 3), ((0.9, 0.25, 0.7), 0.7, "a9c8ff", 14)):
        l = bpy.data.lights.new("sun", "SUN"); l.energy = e; l.color = rgb(c)[:3]; l.angle = math.radians(a)
        q = bpy.data.objects.new("sun", l); scene.collection.objects.link(q); q.rotation_euler = Vector(d).to_track_quat("Z", "Y").to_euler()


def look_down(width):
    cam = scene.camera or camera((0, 0, 6), (0, 0, 0), 50)
    scene.camera.rotation_euler = (0, 0, 0); scene.camera.location = (0, 0, 6); scene.camera.data.type = "ORTHO"; scene.camera.data.ortho_scale = width


def shoot(name, objects, mats, size, samples=96):
    dress(objects, mats)
    cycles(size, samples, os.path.join(out, name + ".png")); bpy.ops.render.render(write_still=True); print("CARD", name, flush=True)


def clear(objects):
    for o in objects:
        bpy.data.objects.remove(o)


def deepen(mats, distance):
    for q in mats.values():
        for n in q.node_tree.nodes:
            if n.type == "BUMP" and abs(n.inputs["Distance"].default_value - 0.012) < 1e-6:
                n.inputs["Distance"].default_value = distance
    return mats


sky()

# A bare sheet of old iron, for the back of every panel. Rendered larger than the tile so its edges can be blended.
if what in ("all", "sheet"):
    p = Part("sheet"); p.plate(rect(-4, -4, 4, 4, 0.05), 0, 0.05, IRON, 0.01); o = p.build(); look_down(6.9)
    m = deepen(palette(rust=0.30), 0.020); m[IRON] = deepen({0: worn("back", "3a3b3f", 1, 0.5, 0.52)}, 0.020)[0]
    for n in m[IRON].node_tree.nodes:               # no brushing: it would run in circles round the middle of the tile
        if n.type == "BSDF_PRINCIPLED": n.inputs["Anisotropic"].default_value = 0
    shoot("sheet", [o], m, (1180, 1180), 64); clear([o])

# The damage on painted steel.
if what in ("all", "wear"):
    p = Part("wear"); p.plate(rect(-4, -4, 4, 4, 0.05), 0, 0.05, PAINT, 0.01); o = p.build(); look_down(5.6)
    for tag, c in (("white", "ffffff"), ("black", "000000")):
        shoot(f"wear-{tag}", [o], deepen(palette(paint=c, rust=0.45), 0.020), (1120, 1120), 64)
    clear([o])

# Rolled trim with a bracket bolted over each corner. The brackets hide where the repeating trim starts.
if what in ("all", "frame"):
    p = Part("frame"); X, Y, w = 3.0, 2.0, 0.13
    p.plate([(-X, Y - w), (X, Y - w), (X, Y), (-X, Y)], 0, 0.085, STEEL, 0.018); p.plate([(-X, -Y), (X, -Y), (X, -Y + w), (-X, -Y + w)], 0, 0.085, STEEL, 0.018)
    p.plate([(-X, -Y), (-X + w, -Y), (-X + w, Y), (-X, Y)], 0, 0.0848, STEEL, 0.018); p.plate([(X - w, -Y), (X, -Y), (X, Y), (X - w, Y)], 0, 0.0848, STEEL, 0.018)
    for sx in (-1, 1):
        for sy in (-1, 1):
            q = [(0.0, 0.0), (0.56, 0.0), (0.56, 0.12), (0.47, 0.21), (0.27, 0.21), (0.21, 0.27), (0.21, 0.47), (0.12, 0.56), (0.0, 0.56)]
            pts = [(sx * (X + 0.015 - a), sy * (Y + 0.015 - b)) for a, b in q]
            p.plate(pts if sx * sy > 0 else pts[::-1], 0.03, 0.135, IRON, 0.016, extra=random.random())
            for a, b in ((0.44, 0.105), (0.105, 0.44), (0.135, 0.135)):
                hexbolt(p, sx * (X - a), sy * (Y - b), 0.133, 0.040 if a != b else 0.052)
    o = p.build(); look_down(6.1); m = palette(rust=0.62); m[IRON] = worn("bracket", "62656a", 1, 0.42, 0.52); shoot("frame", [o], deepen(m, 0.019), (1830, 1230), 96); clear([o])

# The worn rim of a painted plate, for buttons, tiles and strips.
if what in ("all", "edge"):
    p = Part("edge"); p.plate(rect(-2.5, -1.25, 2.5, 1.25, 0.03), 0, 0.07, PAINT, 0.022); o = p.build(); look_down(5.1)
    for tag, c in (("white", "ffffff"), ("black", "000000")):
        shoot(f"edge-{tag}", [o], deepen(palette(paint=c, rust=0.60), 0.020), (1530, 780), 96)
    clear([o])

# The steel channel that lamps sit in, as on the corner plate.
if what in ("all", "slot"):
    p = Part("slot"); X, Y, w = 2.5, 0.8, 0.075
    for r in (rect(-X, Y - w, X, Y), rect(-X, -Y, X, -Y + w), rect(-X, -Y, -X + w, Y), rect(X - w, -Y, X, Y)):
        p.plate(r, 0, 0.07 if r[0][1] != -Y or r[2][1] != Y else 0.0698, STEEL, 0.014)
    for sx in (-1, 1):
        for sy in (-1, 1):
            hexbolt(p, sx * (X - w / 2), sy * (Y - w / 2), 0.069, 0.026, BRASS)
    o = p.build(); look_down(5.1); shoot("slot", [o], deepen(palette(rust=0.60), 0.016), (1530, 520), 96); clear([o])

if what in ("all", "bolt"):
    p = Part("bolt"); hexbolt(p, 0, 0, 0, 0.062, STEEL, 0.092); o = p.build(); look_down(0.2); shoot("bolt", [o], palette(rust=0.45), (160, 160), 96); clear([o])


def letters(text, font, size=2.0):
    c = bpy.data.curves.new("name", "FONT"); c.body = text; c.align_x, c.align_y = "CENTER", "CENTER"
    if font:
        c.font = bpy.data.fonts.load(font)
    c.size = size; c.extrude = 0.075; c.bevel_depth = 0.014; c.bevel_resolution = 0; c.space_character = 1.04
    o = bpy.data.objects.new("name", c); scene.collection.objects.link(o); bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o)
    m = bpy.data.objects.new("letters", me); scene.collection.objects.link(m)
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    s, e = me.uv_layers.new(name="surface"), me.uv_layers.new(name="wear")
    for f in me.polygons:
        side = abs(f.normal.z) < 0.9
        for i in f.loop_indices:
            s.data[i].uv = ((PAINT + 0.5) / 16, 1); e.data[i].uv = (1.0 if side else 0.0, 0.5)
    return m


# The name, cut from plate and bolted to two rails: the last word full height, the others stacked beside it.
if what in ("all", "sign"):
    def box(o):
        xs, ys = [v.co.x for v in o.data.vertices], [v.co.y for v in o.data.vertices]
        return min(xs), max(xs), min(ys), max(ys)
    big = letters(NAME[-1], FONT); x0, x1, y0, y1 = box(big); tall = (y1 - y0) / 2; gap = 0.17
    rows = NAME[:-1]; each = (2 * tall - gap * (len(rows) - 1)) / max(1, len(rows)); small = []
    for text in rows:
        o = letters(text, FONT); a, b, c, d = box(o); bpy.data.objects.remove(o)
        small.append(letters(text, FONT, 2.0 * each / (d - c)))
    wide = max((box(o)[1] - box(o)[0] for o in small), default=0); full = wide + (0.26 if small else 0) + x1 - x0; half = full / 2
    big.location = (half - x1, -(y0 + y1) / 2, 0.30)
    for k, o in enumerate(small):
        a, b, c, d = box(o); o.location = (-half + wide - b, tall - k * (each + gap) - d, 0.30)
    t = [big] + small
    p = Part("rails")
    for k, y in enumerate((tall * 0.52, -tall * 0.52)):
        a, b = -half - (0.22 if k else 0.34), half + (0.40 if k else 0.20)
        p.plate(rect(a, y - 0.105, b, y + 0.105), 0.0, 0.05, IRON, 0.012, extra=0.3)
        for s in (-1, 1):
            p.plate(rect(a, y + s * 0.105 - 0.022, b, y + s * 0.105 + 0.022), 0.0, 0.15, IRON, 0.010, extra=0.5)
        for x in (a + 0.11, b - 0.11):
            hexbolt(p, x, y, 0.05, 0.052, STEEL, 0.078)
    o = p.build(); w, h = 2 * half + 0.95, 2 * tall + 0.42
    m = deepen(palette(paint="d8d0bd", rust=0.50), 0.020); m[IRON] = worn("rail", "4a4a4c", 1, 0.45, 0.66)
    cam = scene.camera or camera((0, 0, 6), (0, 0, 0), 50); cam = scene.camera
    # From just below and left of centre, so the thickness of the steel shows.
    cam.data.type = "PERSP"; cam.data.lens = 85; d = w * 85 / 36 * 1.02; cam.location = (-0.10 * d, -0.20 * d, d * 0.97)
    back = (cam.location - Vector((0, 0, 0.12))).normalized(); side = Vector((0, 1, 0)).cross(back).normalized()
    cam.rotation_euler = Matrix((side, back.cross(side), back)).transposed().to_euler()
    dress([big], deepen(palette(paint="d08c08", rust=0.50), 0.020)); dress([o] + small, m)
    cycles((2000, round(2000 * h / w)), 128, os.path.join(out, "sign.png")); bpy.ops.render.render(write_still=True); print("CARD sign", flush=True)
