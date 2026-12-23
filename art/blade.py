"""All blade parts. Run through art/build.sh.

blender --background --factory-startup --python art/blade.py -- export <blade.glb>
"""
import math, os, sys
import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

random.seed(3)
M = 0.0352                                      # gear size: 18-tooth sun, 12-tooth planets, 42-tooth ring
SUN, PLANET, RINGG = 9 * M, 6 * M, 21 * M


def gear(teeth, pitch, m, internal=False):
    tip, root = (pitch - m * 0.95, pitch + m * 1.15) if internal else (pitch + m * 0.95, pitch - m * 1.05)
    a, r = [], {}
    for t in range(teeth):
        for off, rad in ((-0.31, root), (-0.17, tip), (0.17, tip), (0.31, root)):
            ang = (t + off) / teeth * TAU; a.append(ang); r[round(ang, 6)] = rad
    return a, lambda x: r[round(x, 6)]


def steps(count, spots):
    """Angles and radii for a repeating outline. `spots` is [(fraction, radius)]."""
    a, r = [], {}
    for t in range(count):
        for f, rad in spots:
            ang = (t + f) / count * TAU; a.append(ang); r[round(ang, 6)] = rad
    return a, lambda x: r[round(x, 6)]


def chassis():
    p = Part("chassis")
    p.ring(0.001, 0.835, 0.272, 0.325, IRON, 0.01, 36, rsub=4)
    p.ring(0.835, 0.975, 0.250, 0.425, STEEL, 0.032, 60)
    for k in range(24):
        p.bolt(0.872, k * 15 + 7, 0.424, 0.015)
    p.ring(0.13, 0.345, 0.325, 0.44, IRON, 0.02, 36)
    for k in range(3):
        c = 60 + k * 120
        for s in (-0.062, 0.062):
            p.rod(0.36, 0.60, 0.046, 0.455, IRON, s, turn=c); p.rod(0.585, 0.625, 0.053, 0.455, BRASS, s, turn=c)
            p.rod(0.365, 0.40, 0.053, 0.455, STEEL, s, turn=c)
        for (d, mt, bow) in [(-17, RUBBER, 0.060), (17, RUBBER, 0.055), (-23, HOSE, 0.045)]:
            p.hose([(*pol(0.31, c + d * 0.7), 0.44), (*pol(0.40, c + d * 0.95), 0.47 + bow), (*pol(0.58, c + d * 1.25), 0.45 + bow), (*pol(0.72, c + d * 1.15), 0.42 + bow), (*pol(0.80, c + d), 0.40)], 0.0165, mt, 5, 3)
    for k in range(3):
        for s in (-1, 1):
            pts = arc(0.70, 20, 0.70, 33, 3) + arc(0.845, 35, 0.845, 17, 3)
            if s < 0:
                pts = [(x, -y) for x, y in pts][::-1]
            p.plate(pts, 0.42, 0.47, IRON, 0.010, turn=k * 120); p.bolt(0.775, 26 * s + k * 120, 0.469, 0.016)
    for k in range(3):                          # exhaust ports on the rim, where the element comes out
        for j in (-1, 1):
            a = k * 120 + j * 9
            p.plate([pol(0.955, a - 3.4), pol(1.015, a - 3.0), pol(1.015, a + 3.0), pol(0.955, a + 3.4)], 0.29, 0.385, IRON, 0.008)
    return p.build()


def geartrain():
    a, r = gear(42, RINGG, M, True)
    ringg = Part("ringgear").ring(r, 0.838, 0.32, 0.405, IRON, 0.006, angles=a).build()
    a, r = gear(18, SUN, M)
    sun = Part("sun").ring(0.20, r, 0.33, 0.425, STEEL, 0.008, angles=a).build()
    a, r = gear(12, PLANET, M)
    p = Part("planet")
    p.ring(0.085, r, 0.335, 0.41, BRASS, 0.007, angles=a); p.ring(0.102, 0.135, 0.405, 0.424, BRASS, 0.007, 24)
    p.ring(0.001, 0.096, 0.33, 0.395, IRON, 0.006, 24); p.ring(0.001, 0.045, 0.39, 0.45, CHROME, 0.010, 16)
    for j in range(5):
        p.bolt(0.070, j * 72, 0.394, 0.012)
    return [ringg, sun, p.build()]


def ram():
    p = Part("ram")
    for s in (-0.062, 0.062):
        p.rod(0.50, 0.84, 0.026, 0.455, CHROME, s)
    p.plate([pol(0.775, -9), pol(0.855, -9), pol(0.855, 9), pol(0.775, 9)], 0.41, 0.50, STEEL, 0.012)
    return p.build()


# ---- striking rings. One of three segments, centred on the +x axis
def ring_fang():
    p = Part("ring_fang")
    out = arc(0.90, -46, 1.115, 30, 14, 0.015) + [pol(1.15, 38), pol(1.02, 44)] + arc(0.855, 41, 0.845, -44, 12)
    p.plate(out, 0.415, 0.515, PAINT, 0.016, extra=0.2)
    p.plate(arc(1.045, 14, 1.125, 32, 4) + [pol(1.185, 40), pol(1.03, 46), pol(0.99, 36)], 0.395, 0.537, STEEL, 0.014)
    p.plate(arc(0.94, -30, 1.09, 30, 10, 0.01) + arc(1.0, 34, 0.93, -28, 8), 0.33, 0.41, IRON, 0.014)
    for j in range(5):
        a = -42 + j * 5
        p.plate([pol(0.866, a), pol(0.905 + j * 0.010, a + 3), pol(0.905 + j * 0.010, a + 5.4), pol(0.866, a + 2.4)], 0.512, 0.5185, HAZARD if j % 2 == 0 else RUBBER, 0)
    for a in (-24, -8, 8, 33):
        p.bolt(0.885, a, 0.514, 0.018)
    return p.build()


def ring_hammer():
    p = Part("ring_hammer")
    p.plate(arc(0.99, -46, 1.0, 46, 14) + arc(0.852, 44, 0.852, -44, 12), 0.415, 0.505, PAINT, 0.016, extra=0.2)
    head = [pol(0.90, -15), pol(1.17, -14), pol(1.20, 0), pol(1.17, 14), pol(0.90, 15)]
    p.plate(head, 0.315, 0.585, IRON, 0.026)
    for s in (-1, 1):
        f = [pol(0.92, 14), pol(1.185, 12.5), pol(1.195, 20), pol(0.93, 21)]
        p.plate(f if s > 0 else [(x, -y) for x, y in f][::-1], 0.300, 0.600, STEEL, 0.020)
    p.plate([pol(0.94, -8), pol(1.12, -7), pol(1.12, 7), pol(0.94, 8)], 0.580, 0.604, PAINT, 0.008, extra=0.2)
    for a in (-38, -28, 28, 38):
        p.bolt(0.925, a, 0.504, 0.020)
    for a in (-6, 6):
        p.bolt(1.03, a, 0.603, 0.018)
    for j in range(3):
        for s in (-1, 1):
            a = s * (30 + j * 5)
            p.plate([pol(0.955, a - 1.2), pol(0.985, a - 1.2), pol(0.985, a + 1.2), pol(0.955, a + 1.2)], 0.503, 0.5085, HAZARD, 0)
    return p.build()


def ring_saw():
    p = Part("ring_saw")
    tooth = arc(0.86, -18, 1.10, 13, 6, 0.02) + [pol(1.14, 17), pol(0.99, 19)] + arc(0.86, 18, 0.85, -17, 5)
    for k in (-1, 0, 1):
        p.plate(tooth, 0.395, 0.468, STEEL, 0.014, turn=k * 40)
        p.plate(arc(0.90, -8, 1.04, 13, 5) + arc(0.90, 15, 0.88, -7, 4), 0.312, 0.385, IRON, 0.012, turn=k * 40 + 20 - (40 if k > 0 else 0) * 0)
    p.plate(arc(0.955, -50, 0.985, 44, 14) + arc(0.85, 45, 0.85, -50, 12), 0.466, 0.532, PAINT, 0.016, extra=0.2)
    for a in (-44, -26, 26, 39):
        p.bolt(0.912, a, 0.531, 0.018)
    for j in range(4):
        a = -16 + j * 4
        p.plate([pol(0.875, a), pol(0.945, a + 2.6), pol(0.945, a + 4.4), pol(0.875, a + 1.8)], 0.530, 0.5355, HAZARD, 0)
    return p.build()


def ring_shell():
    p = Part("ring_shell")
    for i, c in enumerate((-37, 0, 37)):        # three overlapping shields, sloped to throw hits upwards
        w = 22 if i != 1 else 24; lift = 0.02 if i == 1 else 0.0
        n, v, f, e = 9, [], [], []
        prof = [(0.850, 0.50, 0.6), (0.880, 0.555, 1), (0.905, 0.560, 0), (0.99, 0.505, 0), (1.065, 0.420, 0), (1.090, 0.375, 1), (1.085, 0.300, 1), (1.045, 0.285, 0.5), (1.00, 0.36, 0), (0.87, 0.43, 0)]
        for k in range(n + 1):
            t = k / n; a = c - w + 2 * w * t; end = min(t, 1 - t) * n
            for (r, z, q) in prof:
                bulge = 0.012 * math.sin(math.pi * t)
                v.append((*pol(r + lift + bulge, a), z + lift)); e.append(1.0 if end < 0.5 else q)
        m = len(prof)
        for k in range(n):
            f += [(k * m + j, (k + 1) * m + j, (k + 1) * m + (j + 1) % m, k * m + (j + 1) % m) for j in range(m)]
        f += [tuple(range(m)), tuple(range(n * m, n * m + m))]
        p.add(v, f, PAINT if i == 1 else STEEL, e, 0.2)
    for a in (-52, -24, 24, 52):
        p.bolt(0.935, a, 0.538 if abs(a) > 30 else 0.560, 0.020)
    p.plate(arc(0.93, -14, 0.93, 14, 5) + arc(0.905, 14, 0.905, -14, 5), 0.57, 0.586, HAZARD, 0.0)
    return p.build()


# ---- discs, tips and spring
def discs():
    out = []
    a, r = steps(9, [(0.0, 0.93), (0.42, 0.93), (0.50, 0.74), (0.92, 0.74)])
    p = Part("disc_feather").ring(0.62, r, 0.215, 0.262, STEEL, 0.010, angles=a)
    out.append(p.build())
    a, r = steps(18, [(0.0, 0.93), (0.74, 0.93), (0.80, 0.885), (0.94, 0.885)])
    p = Part("disc_balanced").ring(0.40, r, 0.200, 0.270, STEEL, 0.016, angles=a); p.ring(0.5, 0.70, 0.18, 0.205, IRON, 0.01, 48)
    out.append(p.build())
    a, r = steps(6, [(0.02, 1.03), (0.25, 1.045), (0.50, 1.045), (0.73, 1.03), (0.80, 0.93), (0.95, 0.93)])
    p = Part("disc_heavy").ring(0.34, r, 0.160, 0.275, STEEL, 0.030, angles=a); p.ring(0.45, 0.80, 0.13, 0.17, IRON, 0.02, 48)
    for k in range(6):
        p.bolt(0.955, k * 60 + 22, 0.274, 0.030, IRON)
    out.append(p.build())
    return out


def tips():
    def base(name):
        p = Part(name); p.ring(0.001, 0.30, 0.185, 0.235, IRON, 0.02, 28); p.ring(0.001, 0.075, 0.08, 0.21, CHROME, 0.005, 16)
        return p
    flat = base("tip_flat"); flat.ring(0.001, 0.135, -0.005, 0.085, STEEL, 0.012, 24); flat.ring(0.001, 0.11, -0.02, 0.0, RUBBER, 0.004, 24)
    needle = base("tip_needle")
    needle.ring(0.001, 0.10, 0.05, 0.09, STEEL, 0.02, 16)
    cone = [(0.085 * (1 - t) ** 0.8 + 0.006, 0.06 - 0.08 * t) for t in (0, 0.35, 0.7, 1.0)]
    v = [(w * math.cos(k / 14 * TAU), w * math.sin(k / 14 * TAU), z) for w, z in cone for k in range(14)]
    needle.add(v, [(i * 14 + k, i * 14 + (k + 1) % 14, (i + 1) * 14 + (k + 1) % 14, (i + 1) * 14 + k) for i in range(3) for k in range(14)] + [tuple(range(42, 56))], CHROME, 0.4)
    ball = base("tip_ball"); ball.ring(0.001, 0.11, 0.06, 0.10, BRASS, 0.012, 20)
    s = [(0.075 * math.sin(t), 0.055 - 0.075 * math.cos(t)) for t in (0.05, 0.5, 0.95, 1.4, 1.85)]
    v = [(w * math.cos(k / 16 * TAU), w * math.sin(k / 16 * TAU), z) for w, z in s for k in range(16)]
    ball.add(v, [(i * 16 + k, i * 16 + (k + 1) % 16, (i + 1) * 16 + (k + 1) % 16, (i + 1) * 16 + k) for i in range(4) for k in range(16)] + [tuple(range(16))], CHROME, 0.2)
    rush = base("tip_rush")
    a, r = steps(8, [(0.0, 0.150), (0.40, 0.150), (0.50, 0.105), (0.90, 0.105)])
    rush.ring(0.001, r, -0.02, 0.08, BRASS, 0.010, angles=a)
    sp = Part("spring"); sp.hose([(0.12 * math.cos(k * 1.05), 0.12 * math.sin(k * 1.05), 0.088 + 0.10 * k / 20) for k in range(21)], 0.0125, STEEL, 5, 3, 0.3)
    return [flat.build(), needle.build(), ball.build(), rush.build(), sp.build()]


# ---- hub and cores
def hub():
    p = Part("hub")
    p.ring(0.19, 0.345, 0.43, 0.50, IRON, 0.022, 36); p.ring(0.205, 0.29, 0.49, 0.545, STEEL, 0.016, 36)
    p.ring(0.001, 0.20, 0.43, 0.470, IRON, 0.004, 24)
    for k in range(24):
        a = 90 - k * 15
        p.plate([pol(0.304, a - 5.4), pol(0.330, a - 5.4), pol(0.330, a + 5.4), pol(0.304, a + 5.4)], 0.495, 0.511, GLOW, 0, extra=(k + 0.5) / 25)
    for k in range(6):
        p.bolt(0.247, k * 60 + 12, 0.544, 0.015, BRASS)
    # the glowing core itself: a shallow lens
    prof = [(0.175, 0.472), (0.150, 0.498), (0.095, 0.516), (0.03, 0.522)]
    v = [(w * math.cos(k / 20 * TAU), w * math.sin(k / 20 * TAU), z) for w, z in prof for k in range(20)]
    p.add(v, [(i * 20 + k, i * 20 + (k + 1) % 20, (i + 1) * 20 + (k + 1) % 20, (i + 1) * 20 + k) for i in range(3) for k in range(20)] + [tuple(range(60, 80))], GLOW, 0, 1.0)
    return p.build()


def cores():
    iris = Part("iris")         # one of seven blades, hinged at the origin
    c = pol(0.183, 0)
    pts = [(x - c[0], y - c[1]) for x, y in [pol(0.198, -9), pol(0.198, 12), pol(0.196, 34), pol(0.150, 62), pol(0.075, 88), pol(0.030, 96), pol(0.055, 40), pol(0.10, 4)]]
    iris.plate(pts, 0.0, 0.010, STEEL, 0.0)
    hook = Part("core_leech")   # one of three, hinged at the origin, reaching along +x when open
    path = [(0.0, 0.032), (0.18, 0.050), (0.40, 0.045), (0.60, 0.0), (0.72, -0.10), (0.735, -0.215)]
    back = [(0.655, -0.115), (0.55, -0.055), (0.38, -0.020), (0.18, -0.022), (0.0, -0.032)]
    hook.plate(path + back, 0.0, 0.042, STEEL, 0.010)
    hook.ring(0.001, 0.050, -0.01, 0.058, BRASS, 0.010, 14)
    for x in (0.14, 0.27, 0.40):
        hook.add([(x - 0.022, -0.006, 0.0425), (x + 0.022, -0.006, 0.0425), (x + 0.030, 0.030, 0.0425), (x - 0.014, 0.030, 0.0425)], [(0, 1, 2, 3)], GLOW, 0, 1.0)
    pipe = Part("core_overdrive")   # one of six exhaust stacks, sits on the hub at +x
    pipe.hose([(0.215, 0, 0.50), (0.235, 0, 0.58), (0.275, 0.02, 0.655), (0.355, 0.055, 0.705)], lambda t: 0.030 + 0.010 * t, HOT, 10, 5, 0.3, True)
    pipe.ring(0.001, 0.042, 0.535, 0.565, BRASS, 0.006, 12, at=(0.218, 0, 0))
    lug = Part("core_wild")     # one of three swinging weights with a spike
    lug.plate([(0.21, -0.075), (0.33, -0.105), (0.45, -0.070), (0.56, 0.0), (0.45, 0.070), (0.33, 0.105), (0.21, 0.075)], 0.545, 0.612, IRON, 0.016)
    lug.plate([(0.255, -0.035), (0.40, -0.040), (0.40, 0.040), (0.255, 0.035)], 0.61, 0.622, HAZARD, 0)
    lug.ring(0.001, 0.034, 0.60, 0.645, STEEL, 0.010, 10, at=(0.45, 0, 0))
    return [iris.build(), hook.build(), pipe.build(), lug.build()]


def build_all():
    parts = [chassis(), *geartrain(), ram(), ring_fang(), ring_hammer(), ring_saw(), ring_shell(), *discs(), *tips(), hub(), *cores()]
    return {o.name: bake(o) for o in parts}


def copies(o, angles, at=None):
    """Stand-ins for the repeated parts, so shadows fall where they will in the game."""
    out = []
    for a in angles:
        c = bpy.data.objects.new("tmp", o.data); bpy.context.scene.collection.objects.link(c)
        c.rotation_euler.z = math.radians(a)
        if at:
            c.location = (*pol(at, a), 0)
        out.append(c)
    return out


def shade_all(P):
    third = (60, 180, 300)
    body = [P["chassis"], P["ringgear"], P["sun"], P["hub"]] + copies(P["planet"], (0, 120, 240), SUN + PLANET) + copies(P["ram"], third)
    bpy.context.view_layer.update()
    arms = copies(P["ring_fang"], third); bpy.context.view_layer.update()
    for n in ("chassis", "ringgear", "sun", "hub"):
        shade(P[n], body + arms)
    P["planet"].location = (SUN + PLANET, 0, 0); bpy.context.view_layer.update()
    shade(P["planet"], body); P["planet"].location = (0, 0, 0)
    for n in ("ram", "ring_fang", "ring_hammer", "ring_saw", "ring_shell"):
        P[n].rotation_euler.z = math.radians(60); bpy.context.view_layer.update()
        shade(P[n], [P["chassis"], P[n]]); P[n].rotation_euler.z = 0
    for n in P:
        if n.startswith(("disc", "tip")):
            shade(P[n], [P["chassis"], P[n]])
        if n.startswith("core") or n in ("spring", "iris"):
            shade(P[n], [P[n]], 0.12)
    for o in list(bpy.context.scene.collection.objects):
        if o.name.startswith("tmp"):
            bpy.data.objects.remove(o)
    bpy.context.view_layer.update()


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    P = build_all(); shade_all(P)
    tris = {n: sum(len(p.vertices) - 2 for p in o.data.polygons) for n, o in P.items()}
    whole = sum(tris[n] for n in ("chassis", "ringgear", "sun", "hub", "spring")) + 3 * (tris["planet"] + tris["ram"]) + 7 * tris["iris"]
    worst = whole + 3 * max(tris[n] for n in tris if n.startswith("ring_")) + max(tris[n] for n in tris if n.startswith("disc")) + max(tris[n] for n in tris if n.startswith("tip")) + 6 * tris["core_overdrive"]
    print("BLADE triangles, heaviest build:", worst)
    assert worst < 30000, "blade is over budget"
    export(list(P.values()), os.path.abspath(argv[1]))
