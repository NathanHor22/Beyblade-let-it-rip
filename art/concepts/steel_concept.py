"""Mechanical blade concept: flat and heavy like a gasing, built and worn like a fighting machine.

blender --background --factory-startup --python steel_concept.py -- <hero|exploded|clash|motion> <out.png or frame folder> [width] [samples]
"""
import bpy, bmesh, math, random, sys
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
MODE, OUT = argv[0], argv[1]
WIDTH = int(argv[2]) if len(argv) > 2 else 1400
SAMPLES = int(argv[3]) if len(argv) > 3 else 128
TAU = math.tau
random.seed(5)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
blade = []          # parts of the blade being built
LAYER = [0]         # which physical layer a part belongs to, used by the exploded view


# ---------------------------------------------------------------- geometry
def add(name, verts, faces, mat, smooth=40, group=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    me.materials.append(mat)
    me.shade_smooth()
    if smooth:
        me.set_sharp_from_angle(angle=math.radians(smooth))
    if group:
        ob['layer'] = LAYER[0]
        blade.append(ob)
    return ob


def ring(name, inner, outer, z0, z1, mat, bevel=0.03, n=360, dome=0.0, sweep=0.0, group=True):
    """Solid ring whose inner and outer radius vary with angle, with rounded rims."""
    inner = inner if callable(inner) else (lambda a, v=inner: v)
    outer = outer if callable(outer) else (lambda a, v=outer: v)
    b = min(bevel, (z1 - z0) * 0.48)
    prof = []
    for k in range(5):
        t = k / 4 * math.pi / 2
        prof.append((1, -b + b * math.cos(t), z1 - b + b * math.sin(t)))
    for k in range(5):
        t = math.pi / 2 * (1 - k / 4)
        prof.append((0, b - b * math.cos(t), z1 - b + b * math.sin(t) + dome))
    prof.append((0, 0, z0))
    for k in range(4):
        t = k / 3 * math.pi / 2
        prof.append((1, -b + b * math.sin(t), z0 + b - b * math.cos(t)))
    m, verts, faces = len(prof), [], []
    for i in range(n):
        a = i / n * TAU
        ri, ro = inner(a), outer(a)
        for (u, d, z) in prof:
            r = (ro if u else ri) + d
            aa = a + sweep * (r - 0.6)
            verts.append((r * math.cos(aa), r * math.sin(aa), z))
    for i in range(n):
        for j in range(m):
            faces.append((i * m + j, ((i + 1) % n) * m + j, ((i + 1) % n) * m + (j + 1) % m, i * m + (j + 1) % m))
    return add(name, verts, faces, mat, group=group)


def plate(name, pts, z0, z1, mat, bevel=0.02, rot=0.0, slope=None, copies=3):
    """Bevelled plate from a 2D outline, repeated around the axis."""
    for c in range(copies):
        a = rot + c * TAU / copies
        ca, sa = math.cos(a), math.sin(a)
        n = len(pts)
        vs = []
        for top in (0, 1):
            for (x, y) in pts:
                z = z1 if top else z0
                if top and slope:
                    z += slope(math.hypot(x, y))
                vs.append((x * ca - y * sa, x * sa + y * ca, z))
        fs = [tuple(range(n))[::-1], tuple(range(n, 2 * n))]
        fs += [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
        ob = add(f"{name}{c}", vs, fs, mat, smooth=35)
        md = ob.modifiers.new("b", "BEVEL")
        md.width = bevel; md.segments = 3; md.limit_method = "ANGLE"
        md.angle_limit = math.radians(25)


def pol(r, deg):
    return (r * math.cos(math.radians(deg)), r * math.sin(math.radians(deg)))


def arc(r0, a0, r1, a1, n=10, bulge=0.0):
    out = []
    for i in range(n + 1):
        t = i / n
        out.append(pol(r0 + (r1 - r0) * t + bulge * math.sin(math.pi * t), a0 + (a1 - a0) * t))
    return out


def tongue(name, start, heading, length, width, rise, curl, mat, group=True):
    """One curling flame: a tube that swells, bends and comes to a point."""
    N, S = 22, 10
    p, h = Vector(start), heading
    verts, faces, path = [], [], []
    for i in range(N + 1):
        t = i / N
        path.append(p.copy())
        h += curl * (0.3 + t) / N
        up = rise * (0.35 + 1.3 * t)
        p = p + Vector((math.cos(h), math.sin(h), up)).normalized() * length / N
    for i, q in enumerate(path):
        t = i / N
        r = width * max(0.004, (t / 0.3) ** 0.7 if t < 0.3 else ((1 - t) / 0.7) ** 1.25)
        d = (path[min(i + 1, N)] - path[max(i - 1, 0)]).normalized()
        s = d.cross(Vector((0, 0, 1))).normalized(); u = s.cross(d)
        for k in range(S):
            a = k / S * TAU
            verts.append(tuple(q + s * r * math.cos(a) * 0.55 + u * r * math.sin(a)))
    for i in range(N):
        for k in range(S):
            faces.append((i * S + k, i * S + (k + 1) % S, (i + 1) * S + (k + 1) % S, (i + 1) * S + k))
    faces.append(tuple(range(S)))
    return add(name, verts, faces, mat, smooth=0, group=group)


def ribbon(name, a0, sweep, r0, r1, z0, z1, width, mat, lean=0.5):
    """A blade of moving air: a flat band spiralling round the axis, thin at both ends."""
    N, verts, faces = 60, [], []
    for i in range(N + 1):
        t = i / N
        a, r, z = a0 + sweep * t, r0 + (r1 - r0) * t ** 1.3, z0 + (z1 - z0) * t ** 1.6
        w = width * math.sin(math.pi * t ** 0.75) ** 0.8 + 0.001
        for s in (-1, 1):
            rr, zz = r + s * w * lean, z + s * w * (1 - lean)
            verts.append((rr * math.cos(a), rr * math.sin(a), zz))
    for i in range(N):
        faces.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2))
    return add(name, verts, faces, mat, smooth=0)

def tube(name, pts, radius, mat):
    """Hose or cable through a list of points."""
    cu = bpy.data.curves.new(name, "CURVE"); cu.dimensions = "3D"; cu.bevel_depth = radius; cu.bevel_resolution = 3; cu.resolution_u = 8
    sp = cu.splines.new("NURBS"); sp.points.add(len(pts) - 1)
    for p, q in zip(sp.points, pts):
        p.co = (*q, 1)
    sp.use_endpoint_u = True; sp.order_u = 4
    ob = bpy.data.objects.new(name, cu); scene.collection.objects.link(ob); cu.materials.append(mat)
    ob["layer"] = LAYER[0]; blade.append(ob)
    return ob


def rod(name, r0, r1, deg, z, radius, mat, side=0.0, seg=20):
    """Cylinder lying along a radius of the blade."""
    a = math.radians(deg); d = Vector((math.cos(a), math.sin(a), 0)); s = Vector((-d.y, d.x, 0)); u = Vector((0, 0, 1))
    b = radius * 0.18
    prof = [(r0, radius - b), (r0 + b, radius), (r1 - b, radius), (r1, radius - b)]
    vs, fs = [], []
    for (r, w) in prof:
        for k in range(seg):
            t = k / seg * TAU
            vs.append(tuple(d * r + s * (side + w * math.cos(t)) + u * (z + w * math.sin(t))))
    for i in range(3):
        for k in range(seg):
            fs.append((i * seg + k, i * seg + (k + 1) % seg, (i + 1) * seg + (k + 1) % seg, (i + 1) * seg + k))
    fs += [tuple(range(seg)), tuple(range(3 * seg, 4 * seg))]
    return add(name, vs, fs, mat, smooth=30)


def gear(teeth, pitch, m, internal=False):
    """Radius of a gear outline at a given angle, with a tooth centred on angle zero."""
    def f(a):
        x = abs(((a * teeth / TAU + 0.5) % 1) - 0.5) * 2        # 0 tooth centre, 1 gap centre
        k = min(1, max(0, (x - 0.36) / 0.30))
        return pitch - m * 0.95 + k * 2.1 * m if internal else pitch + m * 0.95 - k * 2.0 * m
    return f


def ribbon(name, a0, sweep, r0, r1, z0, z1, width, mat, lean=0.5):
    """A blade of moving air: a flat band spiralling round the axis, thin at both ends."""
    N, verts, faces = 60, [], []
    for i in range(N + 1):
        t = i / N
        a, r, z = a0 + sweep * t, r0 + (r1 - r0) * t ** 1.3, z0 + (z1 - z0) * t ** 1.6
        w = width * math.sin(math.pi * t ** 0.75) ** 0.8 + 0.001
        for s in (-1, 1):
            rr, zz = r + s * w * lean, z + s * w * (1 - lean)
            verts.append((rr * math.cos(a), rr * math.sin(a), zz))
    for i in range(N):
        faces.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2))
    return add(name, verts, faces, mat, smooth=0)


# --------------------------------------------------------------- materials
def rgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4) for v in c) + (1,)


def new_mat(name):
    m = bpy.data.materials.new(name); m.use_nodes = True
    m.node_tree.nodes.clear()
    return m, m.node_tree, m.node_tree.nodes.new("ShaderNodeOutputMaterial")


def surface(name, colour, metallic=1.0, rough=0.3, brushed=0.5, chips=0.0, bare="b9bec6", grime=0.7, scratch=0.4, dents=0.0, coat=0.0):
    """Worn machine surface: brushed grain, scratches, chipped edges and oil packed into corners."""
    m, t, out = new_mat(name)
    N, L = t.nodes.new, t.links.new
    p = N("ShaderNodeBsdfPrincipled"); i = p.inputs
    i["Coat Weight"].default_value = coat; i["Coat Roughness"].default_value = 0.15
    i["Anisotropic"].default_value = brushed
    tg = N("ShaderNodeTangent"); tg.direction_type = "RADIAL"; tg.axis = "Z"; L(tg.outputs[0], i["Tangent"])
    tc = N("ShaderNodeTexCoord")

    def noise(scale, detail=8, rough_=0.6, stretch=None):
        n = N("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = scale; n.inputs["Detail"].default_value = detail; n.inputs["Roughness"].default_value = rough_
        if stretch:
            mp = N("ShaderNodeMapping"); mp.inputs["Scale"].default_value = stretch; mp.inputs["Rotation"].default_value = (0, 0, 0.7)
            L(tc.outputs["Object"], mp.inputs[0]); L(mp.outputs[0], n.inputs[0])
        else:
            L(tc.outputs["Object"], n.inputs[0])
        return n.outputs[0]

    def remap(v, a, b, c=0.0, d=1.0):
        r = N("ShaderNodeMapRange"); L(v, r.inputs[0])
        for k, x in enumerate((a, b, c, d)):
            r.inputs[k + 1].default_value = x
        return r.outputs[0]

    def op(kind, a, b):
        n = N("ShaderNodeMath"); n.operation = kind; n.use_clamp = True
        for k, x in enumerate((a, b)):
            if isinstance(x, (int, float)):
                n.inputs[k].default_value = x
            else:
                L(x, n.inputs[k])
        return n.outputs[0]

    def mix(fac, a, b):
        n = N("ShaderNodeMix"); n.data_type = "RGBA"; L(fac, n.inputs[0])
        for k, x in ((6, a), (7, b)):
            if isinstance(x, str):
                n.inputs[k].default_value = rgb(x)
            else:
                L(x, n.inputs[k])
        return n.outputs[2]

    fine = noise(3, 10, 0.7, stretch=(9, 46, 20))
    blot = noise(4.5, 6)
    ro = remap(fine, 0.35, 0.7, rough * 0.7, rough * 1.5)
    ro = op("ADD", ro, remap(blot, 0.45, 0.75, 0.0, 0.16))
    col = mix(remap(blot, 0.35, 0.75), colour, colour)
    metal_v = None
    if chips:
        bv = N("ShaderNodeBevel"); bv.samples = 4; bv.inputs[0].default_value = 0.020
        ge = N("ShaderNodeNewGeometry"); dt = N("ShaderNodeVectorMath"); dt.operation = "DOT_PRODUCT"
        L(bv.outputs[0], dt.inputs[0]); L(ge.outputs["Normal"], dt.inputs[1])
        edge = op("MULTIPLY", remap(dt.outputs["Value"], 0.998, 0.95), remap(noise(13, 10, 0.75), 0.40, 0.50))
        gouge = op("MULTIPLY", remap(noise(2.2, 12, 0.62, (3, 26, 6)), 0.64, 0.66), chips)
        flake = op("MULTIPLY", remap(noise(7, 12, 0.72), 0.615, 0.63), chips)
        worn = op("MAXIMUM", edge, op("MAXIMUM", gouge, flake))
        col = mix(worn, col, bare)
        metal_v = op("MAXIMUM", worn, metallic)
    if grime:
        ao = N("ShaderNodeAmbientOcclusion"); ao.samples = 6; ao.inputs["Distance"].default_value = 0.09
        dirt = op("MULTIPLY", remap(ao.outputs["AO"], 0.80, 0.30), op("MULTIPLY", remap(noise(9, 8), 0.25, 0.55, 0.35, 1.0), grime))
        col = mix(dirt, col, "120d0a")
        ro = op("ADD", ro, op("MULTIPLY", dirt, 0.35))
    L(col, i["Base Color"]); L(ro, i["Roughness"])
    if metal_v is None:
        i["Metallic"].default_value = metallic
    else:
        L(metal_v, i["Metallic"])
    bp = N("ShaderNodeBump"); bp.inputs["Strength"].default_value = scratch; bp.inputs["Distance"].default_value = 0.004; L(fine, bp.inputs["Height"])
    last = bp
    if dents:
        b2 = N("ShaderNodeBump"); b2.inputs["Strength"].default_value = dents; b2.inputs["Distance"].default_value = 0.03
        L(remap(noise(5, 2), 0.35, 0.65), b2.inputs["Height"]); L(bp.outputs[0], b2.inputs["Normal"]); last = b2
    L(last.outputs[0], i["Normal"]); L(p.outputs[0], out.inputs[0])
    return m


def glow(name, colour, strength, edge=None, solid=1.0):
    m, t, out = new_mat(name)
    N, L = t.nodes.new, t.links.new
    em = N("ShaderNodeEmission"); em.inputs[0].default_value = rgb(colour); em.inputs[1].default_value = strength
    if edge is None and solid >= 1:
        L(em.outputs[0], out.inputs[0]); return m
    tr = N("ShaderNodeBsdfTransparent"); mx = N("ShaderNodeMixShader")
    if edge is None:
        mx.inputs[0].default_value = 1 - solid
    else:
        lw = N("ShaderNodeLayerWeight"); lw.inputs[0].default_value = edge; L(lw.outputs["Facing"], mx.inputs[0])
    L(em.outputs[0], mx.inputs[1]); L(tr.outputs[0], mx.inputs[2]); L(mx.outputs[0], out.inputs[0])
    return m


STEEL = surface("steel", "aeb4bd", rough=0.22, brushed=0.7, grime=0.85, scratch=0.6, dents=0.10)
CHROME = surface("chrome", "dfe4ea", rough=0.08, brushed=0.0, grime=0.5, scratch=0.15)
BLACK = surface("cast", "2c3038", rough=0.42, brushed=0.1, chips=0.5, bare="7f8793", grime=0.8, dents=0.25)
BRASS = surface("brass", "b8873c", rough=0.24, brushed=0.5, grime=0.9, scratch=0.4)
RUBBER = surface("rubber", "15161a", metallic=0.0, rough=0.55, brushed=0.0, grime=0.0, scratch=0.2)
RUBBER_R = surface("rubber_r", "7c1c14", metallic=0.0, rough=0.5, brushed=0.0, grime=0.5, scratch=0.2)
HAZ_Y = surface("haz_y", "d9a11c", metallic=0.0, rough=0.4, brushed=0.0, chips=1.0, grime=0.8)
STENCIL = surface("stencil", "e6e2d6", metallic=0.0, rough=0.5, brushed=0.0, chips=1.0, grime=0.6)
FIRE = [glow("f0", "ff2604", 1.0, 0.5), glow("f1", "ff7410", 1.5, 0.35), glow("f2", "ffd27a", 2.6, 0.2)]
WIND = [glow("w0", "3fb8c4", 0.45, solid=0.30), glow("w1", "9deee8", 0.8, solid=0.5), glow("w2", "f2fffd", 1.6, solid=0.95)]


# ------------------------------------------------------------------- blade
M = 0.0352                      # gear size: 18-tooth sun, 12-tooth planets, 42-tooth outer ring
SUN, PLANET, RINGG = 9 * M, 6 * M, 21 * M


def bolt(r, deg, z, size=0.018, mat=None):
    x, y = pol(r, deg)
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=size, radius2=size * 0.86, depth=size * 1.1)
    vs = [(v.co.x + x, v.co.y + y, v.co.z + z + size * 0.5) for v in bm.verts]; fs = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free(); add("bolt", vs, fs, mat or STEEL, smooth=20)


def build(kind, paint, accent, light_col, number, element, loc, rot, gap):
    blade.clear()
    P = surface(kind + "_paint", paint, metallic=0.0, rough=0.34, brushed=0.0, chips=1.0, grime=0.8, scratch=0.25, dents=0.30, coat=0.25)
    A = surface(kind + "_accent", accent, metallic=0.0, rough=0.4, brushed=0.0, chips=1.0, grime=0.8, scratch=0.25, dents=0.25)
    LED, CORE = glow(kind + "_led", light_col, 3.2), glow(kind + "_core", light_col, 4.5)

    LAYER[0] = 0        # tip, spring-loaded shaft and bearing
    ring("tip", 0.001, 0.055, -0.02, 0.05, CHROME, bevel=0.030, n=64)
    ring("tipcone", 0.001, 0.10, 0.03, 0.09, STEEL, bevel=0.02, n=64)
    ring("shaft", 0.001, 0.075, 0.08, 0.21, CHROME, bevel=0.005, n=64)
    tube("spring", [(0.125 * math.cos(k / 10 * TAU), 0.125 * math.sin(k / 10 * TAU), 0.085 + 0.115 * k / 44) for k in range(45)], 0.0125, STEEL)
    ring("bearing", 0.001, 0.30, 0.185, 0.235, BLACK, bevel=0.02, n=96)
    LAYER[0] = 1        # flywheel: most of the weight, low and wide
    ring("fly", 0.24, lambda a: 0.90 - 0.045 * ((a * 18 / TAU) % 1 > 0.80), 0.205, 0.285, STEEL, bevel=0.022, n=540)
    ring("flygroove", 0.60, 0.70, 0.195, 0.21, BLACK, bevel=0.005, n=120)
    LAYER[0] = 2        # chassis and heavy rim
    ring("chassis", 0.001, 0.82, 0.275, 0.325, BLACK, bevel=0.01, n=120)
    ring("rim", 0.835, 0.975, 0.255, 0.425, STEEL, bevel=0.035, n=240)
    ring("rimgroove", 0.90, 0.979, 0.335, 0.348, BLACK, bevel=0.002, n=240)
    for k in range(36):
        bolt(0.872, k * 10 + 5, 0.423, 0.013)
    LAYER[0] = 3        # gear train
    ring("ringgear", gear(42, RINGG, M, True), 0.838, 0.32, 0.405, BLACK, bevel=0.006, n=42 * 20)
    ring("sun", 0.20, gear(18, SUN, M), 0.33, 0.425, STEEL, bevel=0.008, n=18 * 24)
    for k in range(3):
        c = k * 120
        for (args, mt) in [((0.085, gear(12, PLANET, M), 0.335, 0.41), BRASS), ((0.001, 0.095, 0.33, 0.395), BLACK), ((0.10, 0.135, 0.405, 0.422), BRASS), ((0.001, 0.045, 0.39, 0.45), CHROME)]:
            o = ring("planet", *args, mt, bevel=0.007, n=288)
            o.location = (*pol(SUN + PLANET, c), 0); o.rotation_euler.z = math.radians(c + 180 + 15)
        for j in range(5):
            x, y = pol(SUN + PLANET, c); u, v = pol(0.070, j * 72)
            bolt(math.hypot(x + u, y + v), math.degrees(math.atan2(y + v, x + u)), 0.393, 0.010)
    LAYER[0] = 4        # pistons, hoses, brackets
    for k in range(3):
        c = 60 + k * 120
        for s in (-0.062, 0.062):
            rod("barrel", 0.36, 0.60, c, 0.455, 0.046, BLACK, s); rod("cuff", 0.585, 0.625, c, 0.455, 0.053, BRASS, s)
            rod("cuff", 0.365, 0.40, c, 0.455, 0.053, STEEL, s); rod("ram", 0.60, 0.84, c, 0.455, 0.026, CHROME, s)
        plate("clevis", [pol(0.775, c - 9), pol(0.85, c - 9), pol(0.85, c + 9), pol(0.775, c + 9)], 0.41, 0.50, STEEL, 0.012, copies=1)
        for (d, mt, bow) in [(-17, RUBBER, 0.060), (17, RUBBER, 0.055), (-22, RUBBER_R, 0.045)]:
            tube("hose", [(*pol(0.31, c + d * 0.7), 0.46), (*pol(0.40, c + d * 0.95), 0.47 + bow), (*pol(0.58, c + d * 1.25), 0.45 + bow), (*pol(0.72, c + d * 1.15), 0.42 + bow), (*pol(0.80, c + d), 0.41)], 0.0155, mt)
    LAYER[0] = 5        # armour and striking blades
    if kind == "fang":
        out = arc(0.90, -46, 1.115, 30, 18, 0.015) + [pol(1.15, 38), pol(1.02, 44)] + arc(0.855, 41, 0.845, -44, 16)
        plate("strike", out, 0.415, 0.515, P, 0.016, rot=math.radians(60))
        plate("edge", arc(1.045, 14, 1.125, 32, 6) + [pol(1.175, 39.5), pol(1.03, 46), pol(0.99, 36)], 0.395, 0.535, STEEL, 0.014, rot=math.radians(60))
        plate("lower", arc(0.94, -30, 1.09, 30, 14, 0.01) + arc(1.0, 34, 0.93, -28, 12), 0.33, 0.41, BLACK, 0.014, rot=math.radians(60))
        for j in range(4):      # hazard stripes on the tail
            a = -41 + j * 5.2
            plate("hazard", [pol(0.862, a), pol(0.905 + j * 0.010, a + 3), pol(0.905 + j * 0.010, a + 5.6), pol(0.862, a + 2.6)], 0.51, 0.5185, HAZ_Y if j % 2 == 0 else BLACK, 0.001, rot=math.radians(60))
        for a in (-24, -8, 8, 33):
            for k in range(3):
                bolt(0.885, 60 + k * 120 + a, 0.514, 0.016)
        text_r, text_a = 0.965, 6
    else:
        tooth = arc(0.86, -19, 1.10, 13, 10, 0.02) + [pol(1.125, 17), pol(0.99, 19)] + arc(0.86, 18, 0.85, -18, 8)
        plate("strike", tooth, 0.40, 0.475, STEEL, 0.014, rot=0, copies=9)
        plate("cover", arc(0.955, -50, 0.985, 44, 18) + arc(0.85, 46, 0.85, -52, 16), 0.468, 0.535, P, 0.016, rot=math.radians(60))
        plate("lower", arc(0.90, -8, 1.03, 14, 8) + arc(0.90, 16, 0.88, -8, 6), 0.31, 0.385, BLACK, 0.012, rot=math.radians(20), copies=9)
        for a in (-44, -26, 26, 40):
            for k in range(3):
                bolt(0.915, 60 + k * 120 + a, 0.534, 0.016)
        text_r, text_a = 0.915, 0
    plate("guard", arc(0.70, 20, 0.70, 33, 6) + arc(0.845, 35, 0.845, 17, 6), 0.42, 0.47, A, 0.010)
    plate("guard", arc(0.70, -33, 0.70, -20, 6) + arc(0.845, -17, 0.845, -35, 6), 0.42, 0.47, A, 0.010)
    for d in (-26, 26):
        for k in range(3):
            bolt(0.775, d + k * 120, 0.469, 0.014)
    for k in range(3):          # stencilled unit number
        fc = bpy.data.curves.new("num", "FONT"); fc.body = number; fc.size = 0.115; fc.align_x = "CENTER"; fc.align_y = "CENTER"; fc.extrude = 0.0012
        o = bpy.data.objects.new("num", fc); scene.collection.objects.link(o); fc.materials.append(STENCIL)
        a = 60 + k * 120 + text_a
        o.location = (*pol(text_r, a), 0.5165 if kind == "fang" else 0.5365); o.rotation_euler.z = math.radians(a - 90)
        o["layer"] = 5; blade.append(o)
    LAYER[0] = 6        # hub: spin lights, iris and core
    ring("hub", 0.13, 0.345, 0.415, 0.50, BLACK, bevel=0.022, n=6 * 40)
    ring("hubtop", 0.185, 0.29, 0.49, 0.545, STEEL, bevel=0.016, n=160)
    for k in range(30):
        a = k * 12
        plate("led", [pol(0.306, a - 3.6), pol(0.326, a - 3.6), pol(0.326, a + 3.6), pol(0.306, a + 3.6)], 0.497, 0.509, LED if k < 24 else BLACK, 0.002, copies=1)
    for k in range(9):
        bolt(0.262, k * 40 + 12, 0.544, 0.013, BRASS)
    ring("corebed", 0.001, 0.19, 0.43, 0.505, BLACK, bevel=0.01, n=96)
    ring("core", 0.001, 0.115, 0.49, 0.530, CORE, bevel=0.030, n=6 * 16)
    plate("iris", [pol(0.192, -34), pol(0.192, -12), pol(0.192, 12), pol(0.155, 40), pol(0.088, 62), pol(0.092, 18)], 0.524, 0.538, BLACK, 0.004, copies=7)

    if MODE == "exploded":
        lift = [0.10, 0.50, 0.76, 1.04, 1.32, 1.58, 1.84]
        for o in blade:
            o.location.z += lift[o["layer"]]

    def blocked(a, half):
        return gap is not None and abs((a - gap + math.pi) % TAU - math.pi) < math.radians(half)

    if element == "fire":       # burning exhaust, dragged round the rim by the spin
        for i in range(46):
            a = i / 46 * TAU + random.uniform(-0.1, 0.1)
            tall = i % 3 == 0
            ln, wd = random.uniform(0.9, 1.4) if tall else random.uniform(0.6, 1.0), random.uniform(0.045, 0.10)
            rs, cl, z = random.uniform(0.35, 0.75) if tall else random.uniform(0.05, 0.25), random.uniform(0.7, 1.4), random.uniform(0.22, 0.40)
            if blocked(a + 0.45, 42):
                continue
            for (s, li) in [(1.0, 0), (0.66, 1), (0.34, 2)]:
                k = 0.93 + 0.03 * li
                tongue("flame", (k * math.cos(a), k * math.sin(a), z + 0.015 * li), a + math.pi / 2 - 0.35, ln * (s * 0.8 + 0.2), wd * s, rs, cl, FIRE[li])
        for i in range(60):
            a, r = random.uniform(0, TAU), random.uniform(1.1, 1.9)
            tongue("flame", (r * math.cos(a), r * math.sin(a), random.uniform(0.15, 1.1)), a + math.pi / 2, random.uniform(0.04, 0.14), random.uniform(0.006, 0.014), 0.5, 1.2, FIRE[random.choice((1, 2))])
    elif element == "wind":
        for i in range(34):
            a, sw = i / 34 * TAU + random.uniform(-0.2, 0.2), random.uniform(1.2, 2.8)
            if blocked(a + sw * 0.5, 48):
                sw *= 0.35
            r0, z0, z1, wd = random.uniform(0.98, 1.12), random.uniform(0.18, 0.42), 0.35 + random.random() * 0.8, random.uniform(0.03, 0.09)
            ribbon("air", a, sw, r0, r0 + random.uniform(0.15, 0.55), z0, z1, wd, WIND[0], lean=random.uniform(0.25, 0.6))
            ribbon("air", a + 0.15, sw * 0.85, r0 + 0.02, r0 + 0.32, z0 + 0.03, z1 + 0.02, wd * 0.3, WIND[1], lean=0.4)
            ribbon("air", a + 0.3, sw * 0.7, r0 + 0.05, r0 + 0.42, z0 + 0.05, z1 + 0.05, 0.006, WIND[2], lean=0.4)

    root = bpy.data.objects.new("root", None); scene.collection.objects.link(root)
    for o in blade:
        o.parent = root
    root.rotation_euler = [math.radians(v) for v in rot]; root.location = loc


HIT = Vector((0.0, -0.08, 0.50))
if MODE == "clash":
    build("fang", "a3170f", "26282e", "ffa04a", "07", "fire", (-1.06, 0.0, 0.10), (4, 12, 24), math.radians(-24))
    build("saw", "17489c", "d8dde2", "a8fff4", "22", "wind", (1.07, 0.10, 0.10), (3, -11, 4), math.radians(178))
else:
    build("fang", "a3170f", "26282e", "ffa04a", "07", None, (0, 0, 0.03), (0, 0, 18) if MODE == "exploded" else (4, -5, 18), None)

if MODE == "clash":
    # -------------------------------------------------------------------- hit
    blade.clear()
    SPARK = [glow("s0", "ff7a1c", 7), glow("s1", "ffc35a", 14), glow("s2", "fff3d0", 26)]


    def streak(p, v, length, w, mat):
        s = v.cross(Vector((0, 0, 1))).normalized(); u = s.cross(v)
        drop = Vector((0, 0, -0.12 * length))
        a, b, c = p, p + v * length * 0.5, p + v * length + drop
        vs = [a] + [b + s * w, b + u * w, b - s * w, b - u * w] + [c]
        add("spark", [tuple(q) for q in vs], [(0, 1, 2), (0, 2, 3), (0, 3, 4), (0, 4, 1), (5, 2, 1), (5, 3, 2), (5, 4, 3), (5, 1, 4)], mat, smooth=0, group=False)


    for i in range(260):
        # thrown along the two rims, forwards, backwards and up
        base = random.choice((-90, -90, 90, -60, -120))
        az, el = math.radians(random.gauss(base, 24)), math.radians(random.gauss(24, 24))
        v = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el))).normalized()
        d = abs(random.gauss(0, 0.75)) + 0.06
        p = HIT + v * d - Vector((0, 0, 0.16 * d * d))
        if p.z < 0.06:
            continue
        streak(p, v, random.uniform(0.05, 0.42) * (0.5 + 0.5 * d), random.uniform(0.0018, 0.0058), random.choice(SPARK))
    # white-hot core with uneven spikes
    for i in range(30):
        az, el = random.uniform(0, TAU), random.uniform(-0.6, 1.4)
        v = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))
        streak(HIT, v, random.choice((0.16, 0.22, 0.30, 0.55)), random.uniform(0.010, 0.022), SPARK[2])

# ------------------------------------------------------------------- arena
FLOOR = surface("floor", "3a3d44", rough=0.34, brushed=0.85, grime=0.0, scratch=0.7, dents=0.12)
TRIM = surface("trim", "8f939b", rough=0.28, grime=0.6, scratch=0.6)
bowl = lambda r: 0.02 * r * r
prof = [(0.001, 0), (6.4, bowl(6.4)), (6.5, bowl(6.4) + 0.1)]
verts, faces, NR, NA = [], [], 40, 240
for i in range(NR + 1):
    for j in range(NA):
        r, a = 6.5 * (i / NR), j / NA * TAU
        verts.append((r * math.cos(a), r * math.sin(a), bowl(r)))
for i in range(NR):
    for j in range(NA):
        faces.append((i * NA + j, i * NA + (j + 1) % NA, (i + 1) * NA + (j + 1) % NA, (i + 1) * NA + j))
add("floor", verts, faces, FLOOR, smooth=0, group=False)
for (r0, r1) in [(0.62, 0.68), (2.35, 2.47), (3.55, 3.60), (4.7, 4.95)]:
    ring("inlay", r0, r1, 0, 0.03, TRIM, bevel=0.01, n=240, group=False).location.z = bowl(r1) - 0.012
for k in range(24):         # radial seams between floor plates
    a = k / 24 * TAU
    pts = [(2.5, -0.012), (4.68, -0.02), (4.68, 0.02), (2.5, 0.012)]
    vs = [(x * math.cos(a) - y * math.sin(a), x * math.sin(a) + y * math.cos(a), bowl(x) + 0.004) for x, y in pts]
    add("seam", vs, [(0, 1, 2, 3)], BLACK, smooth=0, group=False)
for k in range(36):         # armoured wall
    a0, a1 = (k + 0.04) / 36 * TAU, (k + 0.96) / 36 * TAU
    vs = []
    for (r, z) in [(6.3, 0.75), (6.75, 1.75), (7.2, 1.75), (7.2, 0.5)]:
        for a in (a0, a1):
            vs.append((r * math.cos(a), r * math.sin(a), z))
    o = add("wall", vs, [(0, 1, 3, 2), (2, 3, 5, 4), (4, 5, 7, 6), (0, 2, 4, 6), (1, 7, 5, 3), (0, 6, 7, 1)], BLACK if k % 3 else TRIM, smooth=20, group=False)
    md = o.modifiers.new("b", "BEVEL"); md.width = 0.05; md.segments = 3
LAMP = [glow("l0", "cfe0ff", 12), glow("l1", "ffc890", 9)]
for k in range(46):         # stadium lights, thrown out of focus by the lens
    a = math.radians(random.uniform(25, 155)); r = random.uniform(13, 17)
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=2, radius=random.uniform(0.04, 0.10))
    vs = [tuple(v.co) for v in bm.verts]; fs = [tuple(v.index for v in f.verts) for f in bm.faces]; bm.free()
    add("lamp", vs, fs, random.choice(LAMP), group=False).location = (r * math.cos(a), r * math.sin(a), random.uniform(2.2, 7.5))



# ---------------------------------------------------------- light and camera
def light(kind, loc, energy, colour, size=2.0, size_y=None, target=(0, 0, 0.4)):
    l = bpy.data.lights.new("l", kind); l.energy = energy; l.color = rgb(colour)[:3]
    if kind == "AREA":
        l.size = size
        if size_y:
            l.shape = "RECTANGLE"; l.size_y = size_y
    else:
        l.shadow_soft_size = size
    o = bpy.data.objects.new("l", l); scene.collection.objects.link(o); o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    o.visible_camera = False


w = bpy.data.worlds.new("w"); scene.world = w; w.use_nodes = True
bg = w.node_tree.nodes.get("Background") or w.node_tree.nodes.new("ShaderNodeBackground")
bg.inputs[0].default_value = rgb("3b4658"); bg.inputs[1].default_value = 0.35
light("AREA", (0.3, 3.4, 4.2), 420, "e6edff", 4.6, 0.6)        # overhead strip: the highlight that sells steel
light("AREA", (-3.8, -1.2, 2.6), 210, "ffc68a", 0.6, 3.0)
light("AREA", (4.0, -1.0, 2.8), 220, "b4d4ff", 0.6, 3.0)
light("AREA", (0.0, -3.8, 5.0), 110, "fff4e6", 2.4, 0.7)

cam = bpy.data.cameras.new("c"); co = bpy.data.objects.new("c", cam); scene.collection.objects.link(co)
ratio = 9 / 16
if MODE == "clash":
    light("POINT", tuple(HIT + Vector((0, -0.25, 0.2))), 40, "ffc27a", 0.08)
    cam.lens, co.location, aim, stop = 41, (0.0, -4.85, 2.75), (0.02, 0.02, 0.44), 2.4
elif MODE in ("hero", "motion"):
    cam.lens, co.location, aim, stop = 50, (0.25, -3.55, 2.65), (0.0, -0.06, 0.30), 4.0
else:
    cam.lens, co.location, aim, stop, ratio = 55, (0.3, -5.9, 2.75), (0.0, 0.0, 1.16), 8, 1.12
    light("AREA", (0.6, -2.4, 0.5), 45, "dfe9ff", 1.0, 0.5)
co.location = Vector(co.location)
co.rotation_euler = (Vector(aim) - co.location).to_track_quat("-Z", "Y").to_euler()
cam.dof.use_dof = True; cam.dof.focus_distance = (co.location - Vector((0, -0.45, 0.45))).length; cam.dof.aperture_fstop = stop
scene.camera = co

r = scene.render
r.resolution_x, r.resolution_y = WIDTH, int(WIDTH * ratio) // 2 * 2
r.filepath = OUT; r.image_settings.file_format = "PNG"
r.engine = "CYCLES"; scene.cycles.samples = SAMPLES; scene.cycles.use_denoising = True
scene.cycles.sample_clamp_indirect = 6; scene.cycles.transparent_max_bounces = 24
prefs = bpy.context.preferences.addons["cycles"].preferences
for dev in ("CUDA", "OPTIX"):      # CUDA skips a very long first-time shader compile
    try:
        prefs.compute_device_type = dev; prefs.get_devices()
        for d in prefs.devices:
            d.use = d.type != "CPU"
        scene.cycles.device = "GPU"; break
    except TypeError:
        pass
scene.view_settings.view_transform = "AgX"; scene.view_settings.look = "AgX - High Contrast"; scene.view_settings.exposure = 0.0 if MODE == "clash" else 0.05

if MODE != "motion":
    bpy.ops.render.render(write_still=True)
else:
    # One tooth of travel makes a perfect loop. The sun turns, the planets counter-turn, the ring gear follows.
    r.use_persistent_data = True
    FRAMES, movers = 32, []
    for o in blade:
        n = o.name.split(".")[0]
        if n.startswith(("ram", "clevis", "strike", "edge", "lower", "hazard", "num")) or (n == "bolt" and o["layer"] == 5):
            c = sum((Vector(v) for v in o.bound_box), Vector()) / 8 + (o.location if n == "num" else Vector())
            if n == "bolt" and c.xy.length < 0.8:
                continue
            a = min((60, 180, 300), key=lambda d: abs((math.degrees(math.atan2(c.y, c.x)) - d + 180) % 360 - 180))
            movers.append((o, o.location.copy(), Vector((*pol(1, a), 0))))
    turn = {o: (o.rotation_euler.z, k) for o in blade for n, k in (("sun", 1), ("planet", -1.5), ("ringgear", -18 / 42)) if o.name.split(".")[0] == n}
    for f in range(FRAMES):
        t = f / FRAMES
        for o, (z, k) in turn.items():
            o.rotation_euler.z = z + math.radians(20) * k * t
        push = 0.045 * max(0, math.sin(t * TAU)) ** 0.6
        for (o, at, d) in movers:
            o.location = at + d * push
        r.filepath = f"{OUT}/{f:03d}.png"
        bpy.ops.render.render(write_still=True)
print("SAVED", OUT)
