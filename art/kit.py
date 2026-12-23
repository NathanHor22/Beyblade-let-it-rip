"""Shared modelling kit. Every mesh carries what the game shader needs, so no textures are baked per part:

UV layer 0  x = material number / 16, y = corner shadow (1 open, 0 buried)
UV layer 1  x = edge wear (1 on edges that get hit), y = free value (light index, random)
"""
import math, random
import bpy, bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree

TAU = math.tau
PAINT, STEEL, BRASS, IRON, CHROME, RUBBER, GLOW, HAZARD, HOSE, HOT = range(10)
BOWL = lambda r: 1.1 * (r / 8.5) ** 2       # must match apps/web/src/host/world.ts


def pol(r, deg):
    return (r * math.cos(math.radians(deg)), r * math.sin(math.radians(deg)))


def arc(r0, a0, r1, a1, n=8, bulge=0.0):
    return [pol(r0 + (r1 - r0) * t + bulge * math.sin(math.pi * t), a0 + (a1 - a0) * t) for t in (i / n for i in range(n + 1))]


class Part:
    """Collects geometry, then becomes one mesh object."""

    def __init__(self, name):
        self.name, self.v, self.f, self.e, self.m, self.x = name, [], [], [], [], []

    def add(self, verts, faces, mat, edge=0.0, extra=None, at=(0, 0, 0), turn=0.0):
        """`edge` is one number or one per vertex. `turn` degrees about the blade axis, applied before `at`."""
        base = len(self.v); c, s = math.cos(math.radians(turn)), math.sin(math.radians(turn))
        for i, (x, y, z) in enumerate(verts):
            self.v.append((x * c - y * s + at[0], x * s + y * c + at[1], z + at[2]))
            self.e.append(edge[i] if isinstance(edge, (list, tuple)) else edge)
        r = random.random() if extra is None else extra
        for f in faces:
            self.f.append(tuple(base + i for i in f)); self.m.append(mat); self.x.append(r)
        return self

    # ---- shapes
    def ring(self, inner, outer, z0, z1, mat, bevel=0.02, n=48, angles=None, dome=0.0, rsub=0, extra=None, **kw):
        fi = inner if callable(inner) else (lambda a, v=inner: v)
        fo = outer if callable(outer) else (lambda a, v=outer: v)
        angles = angles or [i / n * TAU for i in range(n)]
        b = min(bevel, (z1 - z0) * 0.45); k = b + min(0.028, 0.3 * abs(min(map(fo, angles)) - max(map(fi, angles))))
        prof = [(1, 0, z0 + b, 1), (1, 0, z1 - b, 1), (1, -b, z1, 1), (1, -k, z1, 0)]
        prof += [(1 - (j + 1) / (rsub + 1), 0, z1 + dome * (j + 1) / (rsub + 1), 0) for j in range(rsub)]
        solid = not callable(inner) and inner < 0.01
        prof += [(0, 0, z1 + dome, 0), (0, 0, z0, 0)] if solid else [(0, k, z1 + dome, 0), (0, b, z1 + dome, 1), (0, 0, z1 + dome - b, 1), (0, 0, z0, 0.3)]
        prof += [(1, -b, z0, 0.6)]
        M, v, f, e = len(prof), [], [], []
        for a in angles:
            for (u, d, z, w) in prof:
                r = (fo(a) * u + fi(a) * (1 - u)) + d
                v.append((r * math.cos(a), r * math.sin(a), z)); e.append(w)
        A = len(angles)
        for i in range(A):
            for j in range(M):
                f.append((i * M + j, ((i + 1) % A) * M + j, ((i + 1) % A) * M + (j + 1) % M, i * M + (j + 1) % M))
        return self.add(v, f, mat, e, extra, **kw)

    def plate(self, pts, z0, z1, mat, bevel=0.014, slope=None, extra=None, **kw):
        bm = bmesh.new()
        low = [bm.verts.new((x, y, z0)) for x, y in pts]
        top = [bm.verts.new((x, y, z1 + (slope(math.hypot(x, y)) if slope else 0))) for x, y in pts]
        n = len(pts)
        bm.faces.new(low[::-1]); lid = bm.faces.new(top)
        for i in range(n):
            bm.faces.new((low[i], low[(i + 1) % n], top[(i + 1) % n], top[i]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.normal_update()
        rim = [ed for ed in lid.edges]
        rim += [ed for ed in bm.edges if ed not in rim and len(ed.link_faces) == 2 and ed.link_faces[0].normal.angle(ed.link_faces[1].normal) > 0.6 and abs(ed.verts[0].co.z - ed.verts[1].co.z) > (z1 - z0) * 0.5]
        if bevel > 0.002:
            bmesh.ops.bevel(bm, geom=rim, offset=bevel, offset_type="OFFSET", segments=1, affect="EDGES", profile=0.5, clamp_overlap=True)
        bm.normal_update()
        lids = [fc for fc in bm.faces if fc.normal.z > 0.9 and len(fc.verts) > 4]
        old = set(bm.verts)
        if lids and bevel > 0.002:
            bmesh.ops.inset_individual(bm, faces=lids, thickness=0.016, use_even_offset=True)
        bm.verts.index_update()
        v = [tuple(q.co) for q in bm.verts]
        e = [0.0 if q not in old else (0.35 if abs(q.co.z - z0) < 1e-5 else 1.0) for q in bm.verts]
        f = [tuple(q.index for q in fc.verts) for fc in bm.faces]
        bm.free()
        return self.add(v, f, mat, e, extra, **kw)

    def rod(self, r0, r1, radius, z, mat, side=0.0, seg=10, edge=0.5, **kw):
        b = radius * 0.2; prof = [(r0, radius - b), (r0 + b, radius), (r1 - b, radius), (r1, radius - b)]
        v = [(x, side + w * math.cos(k / seg * TAU), z + w * math.sin(k / seg * TAU)) for x, w in prof for k in range(seg)]
        f = [(i * seg + k, i * seg + (k + 1) % seg, (i + 1) * seg + (k + 1) % seg, (i + 1) * seg + k) for i in range(3) for k in range(seg)]
        f += [tuple(range(seg)), tuple(range(3 * seg, 4 * seg))]
        return self.add(v, f, mat, [edge if i in (0, 3) else 0.1 for i in range(4) for _ in range(seg)], **kw)

    def bolt(self, r, deg, z, size=0.017, mat=STEEL):
        x, y = pol(r, deg)
        v = [(x + s * math.cos(k / 6 * TAU), y + s * math.sin(k / 6 * TAU), z + h) for s, h in ((size, -0.004), (size * 0.86, size * 1.05)) for k in range(6)]
        f = [(k, (k + 1) % 6, 6 + (k + 1) % 6, 6 + k) for k in range(6)] + [tuple(range(6, 12))]
        return self.add(v, f, mat, 0.7)

    def hose(self, pts, radius, mat, seg=6, n=9, edge=0.15, closed_ends=False):
        """Smooth tube through control points."""
        P = [Vector(p) for p in pts]; P = [P[0]] + P + [P[-1]]
        path = []
        for i in range(len(P) - 3):
            a, b, c, d = P[i:i + 4]
            for k in range(n if i == len(P) - 4 else n - 1 + 0):
                t = k / (n - 1)
                path.append(0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
        v, f = [], []
        for i, q in enumerate(path):
            d = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
            s = d.cross(Vector((0, 0, 1))); s = s.normalized() if s.length > 1e-4 else Vector((1, 0, 0)); u = s.cross(d)
            r = radius(i / (len(path) - 1)) if callable(radius) else radius
            v += [tuple(q + s * r * math.cos(k / seg * TAU) + u * r * math.sin(k / seg * TAU)) for k in range(seg)]
        for i in range(len(path) - 1):
            f += [(i * seg + k, i * seg + (k + 1) % seg, (i + 1) * seg + (k + 1) % seg, (i + 1) * seg + k) for k in range(seg)]
        if closed_ends:
            f += [tuple(range(seg)), tuple(range(len(v) - seg, len(v)))]
        return self.add(v, f, mat, edge)

    # ---- output
    def build(self, sharp=32, eye=None):
        """`eye` turns open sheets, which have no inside, to face the viewer."""
        me = bpy.data.meshes.new(self.name); me.from_pydata(self.v, [], self.f)
        bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        if eye:
            left = set(bm.faces)
            while left:
                island, todo = set(), [left.pop()]
                while todo:
                    fc = todo.pop(); island.add(fc)
                    for ed in fc.edges:
                        for nb in ed.link_faces:
                            if nb in left:
                                left.discard(nb); todo.append(nb)
                is_open = any(len(ed.link_faces) == 1 for fc in island for ed in fc.edges)
                if is_open and sum(fc.calc_area() * fc.normal.dot((Vector(eye) - fc.calc_center_median()).normalized()) for fc in island) < 0:
                    bmesh.ops.reverse_faces(bm, faces=list(island))
        bm.to_mesh(me); bm.free()
        ob = bpy.data.objects.new(self.name, me); bpy.context.scene.collection.objects.link(ob)
        me.shade_smooth(); me.set_sharp_from_angle(angle=math.radians(sharp))
        a, b = me.uv_layers.new(name="surface"), me.uv_layers.new(name="wear")
        for p in me.polygons:
            for li in p.loop_indices:
                vi = me.loops[li].vertex_index
                a.data[li].uv = ((self.m[p.index] + 0.5) / 16, 1.0); b.data[li].uv = (self.e[vi], self.x[p.index])
        md = ob.modifiers.new("n", "WEIGHTED_NORMAL"); md.keep_sharp = True; md.weight = 60
        return ob


def bake(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    ob.modifiers.clear(); ob.data = me
    return ob


_DIRS = []
for _i in range(28):
    _u = (_i + 0.5) / 28; _r = math.sqrt(_u); _a = _i * 2.39996
    _DIRS.append((_r * math.cos(_a), _r * math.sin(_a), math.sqrt(1 - _u)))


def shade(ob, blockers, reach=0.30, bias=0.004):
    """Corner shadow per vertex, from rays against everything that sits next to this part."""
    verts, polys = [], []
    for o in blockers:
        base = len(verts); mw = o.matrix_world
        verts += [mw @ v.co for v in o.data.vertices]; polys += [tuple(base + i for i in p.vertices) for p in o.data.polygons]
    tree = BVHTree.FromPolygons(verts, polys)
    me, mw = ob.data, ob.matrix_world; layer = me.uv_layers["surface"].data; seen = {}
    normals = me.corner_normals
    for p in me.polygons:
        for li in p.loop_indices:
            vi = me.loops[li].vertex_index; n = (mw.to_3x3() @ Vector(normals[li].vector)).normalized()
            key = (vi, round(n.x, 1), round(n.y, 1), round(n.z, 1))
            if key not in seen:
                q = mw @ me.vertices[vi].co; t = n.orthogonal().normalized(); w = n.cross(t); hit = 0.0
                for (x, y, z) in _DIRS:
                    d = t * x + w * y + n * z
                    h = tree.ray_cast(q + n * bias + d * bias, d, reach)
                    if h[0] is not None:
                        hit += 1 - 0.6 * (h[3] / reach)
                seen[key] = max(0.0, 1 - hit / len(_DIRS) * 1.15)
            layer[li].uv = (layer[li].uv[0], seen[key])


def export(objects, path):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.data.materials.clear(); o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=False, export_yup=True,
                              export_materials="NONE", export_normals=True, export_texcoords=True, export_animations=False, export_extras=False)
    print("EXPORTED", path, {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objects})
