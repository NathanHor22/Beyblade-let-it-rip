"""The fight pit, and the reflections every blade picks up from it.

blender --background --factory-startup --python art/arena.py -- <arena.glb> <arena.hdr>
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from look import *

random.seed(21)
R = 8.5
GAPS = [90, 210, 330]
HALF = math.degrees(0.25)


def gap_near(a, pad=0.0):
    return any(abs((a - g + 180) % 360 - 180) < HALF + pad for g in GAPS)


def floor():
    """Steel plates laid over a shallow bowl, each one slightly off level."""
    p = Part("floor")
    p.ring(0.001, 0.9, -0.05, 0.012, STEEL, 0.02, 48, rsub=2, extra=0.3)
    for (r0, r1, count, sub) in [(0.94, 2.9, 8, 4), (2.94, 5.4, 16, 4), (5.44, 7.55, 24, 3), (7.59, R + 0.02, 36, 2)]:
        for k in range(count):
            a0, a1 = k * 360 / count, (k + 1) * 360 / count
            g = 0.012; lift, tilt = random.uniform(-0.006, 0.006), random.uniform(-0.004, 0.004); shade_ = random.random()
            ra, aa = [r0 + g, r0 + g + 0.05] + [r0 + (r1 - r0) * j / sub for j in range(1, sub)] + [r1 - g - 0.05, r1 - g], []
            n = max(3, int(30 / 360 * count * 0 + 5))
            pad = lambda r: math.degrees(g / r)
            v, f, e = [], [], []
            ts = [0, 0.05 * 8 / (a1 - a0) * 2, 0.33, 0.67, 1 - 0.05 * 8 / (a1 - a0) * 2, 1]
            for i, r in enumerate(ra):
                for j, t in enumerate(ts):
                    ang = a0 + pad(r) + (a1 - a0 - 2 * pad(r)) * t
                    rim = i in (0, len(ra) - 1) or j in (0, len(ts) - 1)
                    v.append((*pol(r, ang), BOWL(r) + lift + tilt * (t - 0.5) * 2 - (0.014 if rim else 0))); e.append(1.0 if rim else 0.0)
            w = len(ts)
            for i in range(len(ra) - 1):
                f += [(i * w + j, i * w + j + 1, (i + 1) * w + j + 1, (i + 1) * w + j) for j in range(w - 1)]
            p.add(v, f, STEEL if (k + count) % 5 else IRON, e, shade_)
            if r1 < R:
                for t in (0.09, 0.91):
                    for r in (r0 + 0.14, r1 - 0.14):
                        x, y = pol(r, a0 + (a1 - a0) * t); z = BOWL(r) + lift
                        vs = [(x + 0.034 * math.cos(q / 6 * TAU), y + 0.034 * math.sin(q / 6 * TAU), z + h) for h in (0, 0.014) for q in range(6)]
                        p.add(vs, [(q, (q + 1) % 6, 6 + (q + 1) % 6, 6 + q) for q in range(6)] + [tuple(range(6, 12))], IRON, 0.7)
    # dark underlay seen through the seams
    n, rs = 72, [0, 2, 4, 6, 7.5, R + 0.1]
    v = [(*pol(r + 0.001, k * 360 / n), BOWL(r) - 0.06) for r in rs for k in range(n)]
    p.add(v, [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(len(rs) - 1) for k in range(n)], RUBBER, 0)
    return p.build(eye=(0, 0, 7))


def wall():
    p = Part("wall"); z0 = BOWL(R)
    seg = 48
    for k in range(seg):
        a = (k + 0.5) * 360 / seg
        if gap_near(a, 3.0):
            continue
        w = 360 / seg / 2 - 0.12; dent = random.uniform(-0.03, 0.04); mat = PAINT if k % 6 == 0 else (IRON if k % 2 else STEEL); tone = random.random()
        prof = [(R + 0.00, z0 - 0.05, 0.4), (R + 0.02, z0 + 0.10, 0), (R + 0.10 + dent, z0 + 0.42, 0), (R + 0.20, z0 + 0.80, 0), (R + 0.23, z0 + 0.86, 1), (R + 0.34, z0 + 0.88, 1), (R + 0.36, z0 - 0.4, 0.4)]
        ts = (-1, -0.93, 0, 0.93, 1); v, f, e = [], [], []
        for t in ts:
            for (r, z, q) in prof:
                v.append((*pol(r + (0.012 if abs(t) == 1 else 0), a + w * t), z)); e.append(1.0 if abs(t) == 1 else q)
        m = len(prof)
        for i in range(len(ts) - 1):
            f += [(i * m + j, (i + 1) * m + j, (i + 1) * m + j + 1, i * m + j + 1) for j in range(m - 1)]
        p.add(v, f, mat, e, tone)
        for t in (-0.75, 0.75):
            x, y = pol(R + 0.19, a + w * t)
            vs = [(x + 0.04 * math.cos(q / 6 * TAU) * math.sin(math.radians(a)) - h * math.cos(math.radians(a)), y - 0.04 * math.cos(q / 6 * TAU) * math.cos(math.radians(a)) - h * math.sin(math.radians(a)), z0 + 0.70 + 0.04 * math.sin(q / 6 * TAU)) for h in (0, 0.04) for q in range(6)]
            p.add(vs, [(q, (q + 1) % 6, 6 + (q + 1) % 6, 6 + q) for q in range(6)] + [tuple(range(6, 12))], IRON, 0.7)
    for g in GAPS:                      # gates: hazard posts, red lamps, and a chute dropping into the dark
        for s in (-1, 1):
            a = g + s * (HALF + 1.6)
            post = [pol(R - 0.02, a - 1.3), pol(R + 0.55, a - 1.3), pol(R + 0.55, a + 1.3), pol(R - 0.02, a + 1.3)]
            p.plate(post, z0 - 0.3, z0 + 1.25, IRON, 0.04)
            for j in range(4):
                x = z0 + 0.12 + j * 0.27
                q = [(*pol(R - 0.032, a - 1.25), x), (*pol(R - 0.032, a + 1.25), x + 0.10), (*pol(R - 0.032, a + 1.25), x + 0.22), (*pol(R - 0.032, a - 1.25), x + 0.12)]
                p.add(q, [(0, 1, 2, 3)], HAZARD, 0.3)
            cx, cy = pol(R + 0.26, a)
            v = [(cx + w * math.cos(k / 10 * TAU), cy + w * math.sin(k / 10 * TAU), z0 + 1.25 + h) for w, h in ((0.15, 0), (0.15, 0.10), (0.10, 0.20), (0.03, 0.24)) for k in range(10)]
            p.add(v, [(i * 10 + k, i * 10 + (k + 1) % 10, (i + 1) * 10 + (k + 1) % 10, (i + 1) * 10 + k) for i in range(3) for k in range(10)] + [tuple(range(30, 40))], GLOW, 0, 0.5)
        rows = [(R - 0.04, 0.0), (R + 0.5, 0.02), (R + 0.7, -0.03), (R + 1.8, -0.8), (R + 3.0, -2.2)]
        n = 6; v, e = [], []
        for (r, dz) in rows:
            for k in range(n + 1):
                v.append((*pol(r, g + (HALF + 0.6) * (k / n * 2 - 1) * (R / r)), z0 + dz)); e.append(1.0 if k in (0, n) or r < R + 0.6 else 0.0)
        f = [(i * (n + 1) + k, i * (n + 1) + k + 1, (i + 1) * (n + 1) + k + 1, (i + 1) * (n + 1) + k) for i in range(len(rows) - 1) for k in range(n)]
        p.add(v, f, STEEL, e, 0.6)
        for k in range(7):              # painted chevrons across the lip
            a = g + (k - 3) * HALF * 2 / 7
            q = [(*pol(R + 0.04, a - 1.5), z0 + 0.026), (*pol(R + 0.04, a + 0.4), z0 + 0.026), (*pol(R + 0.48, a + 1.6), z0 + 0.034), (*pol(R + 0.48, a - 0.3), z0 + 0.034)]
            p.add(q, [(0, 1, 2, 3)], HAZARD if k % 2 == 0 else RUBBER, 0.2)
    return p.build(eye=(0, 0, 7))


def surround():
    p = Part("surround")
    n = 60
    rs = [(R + 0.3, -0.4 + BOWL(R)), (R + 0.5, -1.4), (R + 3.4, -1.6), (R + 3.5, -0.2)]
    v = [(*pol(r, k * 360 / n), z) for r, z in rs for k in range(n)]
    p.add(v, [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(len(rs) - 1) for k in range(n)], IRON, 0, 0.1)
    for t in range(5):                  # terraces for the crowd
        r0, z = R + 3.5 + t * 1.25, -0.2 + t * 0.72
        v = [(*pol(r, k * 360 / n), h) for r, h in ((r0, z - 0.72), (r0, z - 0.04), (r0 + 0.04, z), (r0 + 1.25, z)) for k in range(n)]
        e = [w for w in (0, 1, 1, 0) for _ in range(n)]
        p.add(v, [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(3) for k in range(n)], IRON, e, 0.2 + t * 0.1)
    for k in range(24):                 # barrier rail at the front row
        a = k * 15; x = pol(R + 3.62, a); y = pol(R + 3.62, a + 15)
        for h in (0.25, 0.55):
            p.hose([(*x, -0.2 + h), (*pol(R + 3.62, a + 7.5), -0.2 + h), (*y, -0.2 + h)], 0.035, STEEL, 5, 3, 0.4)
        p.hose([(*x, -0.2), (*x, 0.1), (*x, 0.38)], 0.045, IRON, 5, 2, 0.4)
    return p.build(eye=(0, 0, 7))


def rig():
    """Overhead lights. These are what the steel reflects."""
    p = Part("rig")
    for (x, y, w, d, a) in LIGHTS:
        c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
        q = lambda u, v, z: (x + u * c - v * s, y + u * s + v * c, z)
        p.add([q(-w, -d, 9), q(w, -d, 9), q(w, d, 9), q(-w, d, 9)], [(3, 2, 1, 0)], GLOW, 0, 1.0)
        p.add([q(-w - .1, -d - .1, 9.02), q(w + .1, -d - .1, 9.02), q(w + .1, d + .1, 9.02), q(-w - .1, d + .1, 9.02), q(-w - .1, -d - .1, 9.35), q(w + .1, -d - .1, 9.35), q(w + .1, d + .1, 9.35), q(-w - .1, d + .1, 9.35)],
              [(4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], IRON, 0.4)
        for u in (-w * 0.8, w * 0.8):
            p.hose([q(u, 0, 9.3), q(u, 0, 11), q(u, 0, 14)], 0.02, IRON, 4, 2, 0.2)
    return p.build()


LIGHTS = [(0, 5.2, 4.4, 0.42, 0), (0, -5.2, 3.2, 0.32, 0), (-6.2, 0, 3.2, 0.36, 90), (6.2, 0, 3.2, 0.36, 90)]


def person():
    """One spectator. The game draws hundreds of these from a single mesh."""
    p = Part("person")
    for (rings, seg) in [([(0.17, 0.0), (0.24, 0.35), (0.27, 0.62), (0.12, 0.72)], 6), ([(0.05, 0.70), (0.13, 0.80), (0.135, 0.92), (0.06, 1.02)], 6)]:
        v = [(w * math.cos(k / seg * TAU), w * 0.75 * math.sin(k / seg * TAU), z) for w, z in rings for k in range(seg)]
        p.add(v, [(i * seg + k, i * seg + (k + 1) % seg, (i + 1) * seg + (k + 1) % seg, (i + 1) * seg + k) for i in range(3) for k in range(seg)] + [tuple(range(seg * 3, seg * 4))], RUBBER, 0)
    return p.build(80)


argv = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
A = [bake(o) for o in (floor(), wall(), surround(), rig(), person())]
bpy.context.view_layer.update()
shade(A[0], A[:3], 0.9, 0.01); shade(A[1], A[:3], 0.5, 0.01); shade(A[2], A[1:3], 1.2, 0.02)
print("ARENA triangles", {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in A})

# ---- reflections: the pit as seen from where the blades are
# Cool silver-blue, matching PIT in apps/web/src/host/steel.ts
mats = palette("1d4470", "7fc4ff", 0.12); mats[STEEL] = worn("steel", "6c7d91", 1, 0.45, 0.12); mats[IRON] = worn("iron", "5a6b80", 1, 0.55, 0.12); mats[HAZARD] = worn("hazard", "a9b8c8", 0, 0.5, 0.1, True); dress(A, mats)
white = glow("striplight", "eef3ff", 26)
A[3].data.materials.clear(); A[3].data.materials.append(white); A[3].data.materials.append(mats[IRON])
uv = A[3].data.uv_layers["surface"].data
for q in A[3].data.polygons:
    q.material_index = 0 if int(uv[q.loop_start].uv[0] * 16) == GLOW else 1
A[4].hide_render = True
w = bpy.data.worlds.new("w"); scene.world = w; w.use_nodes = True
b = w.node_tree.nodes.get("Background") or w.node_tree.nodes.new("ShaderNodeBackground"); b.inputs[0].default_value = rgb("2a3342"); b.inputs[1].default_value = 0.25
lamp((-7, -7, 4.5), 620, "e9f1ff", 2.5, 2.5, (0, 0, 0)); lamp((8, 5, 5), 500, "9cc4ff", 2.5, 2.5, (0, 0, 0))
cam = camera((0, 0, 0.9), (0, 5, 0.9), 50); cam.data.type = "PANO"
cam.data.panorama_type = "EQUIRECTANGULAR"
cam.rotation_euler = (math.pi / 2, 0, -math.pi / 2)
for l in [o for o in scene.objects if o.type == "LIGHT"]:
    l.visible_camera = True
cycles((512, 256), 256, os.path.abspath(argv[1]), False)
scene.render.image_settings.file_format = "HDR"; scene.view_settings.view_transform = "Raw"; scene.view_settings.look = "None"
bpy.ops.render.render(write_still=True); print("SAVED", argv[1])
export(A, os.path.abspath(argv[0]))
