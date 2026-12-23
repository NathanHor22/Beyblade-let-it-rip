"""Rusty, beaten-up materials for Blender renders: part pictures and key art. Matches the game shader in spirit."""
import bpy
from kit import *


def rgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4) for v in c) + (1,)


def worn(name, colour, metallic=1.0, rough=0.35, rust=0.5, paint=False, grime=0.8):
    """rust 0..1 is how much of the surface has gone."""
    m = bpy.data.materials.new(name); m.use_nodes = True
    t = m.node_tree; t.nodes.clear(); N, L = t.nodes.new, t.links.new
    out = N("ShaderNodeOutputMaterial"); p = N("ShaderNodeBsdfPrincipled"); i = p.inputs; L(p.outputs[0], out.inputs[0])
    geo = N("ShaderNodeNewGeometry"); uvw = N("ShaderNodeUVMap"); uvw.uv_map = "wear"
    sx = N("ShaderNodeSeparateXYZ"); L(uvw.outputs[0], sx.inputs[0]); edge = sx.outputs[0]

    def noise(scale, detail=8, ro=0.6, stretch=None):
        n = N("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = scale; n.inputs["Detail"].default_value = detail; n.inputs["Roughness"].default_value = ro
        mp = N("ShaderNodeMapping"); mp.inputs["Scale"].default_value = stretch or (1, 1, 1); mp.inputs["Rotation"].default_value = (0.3, 0.2, 0.7)
        L(geo.outputs["Position"], mp.inputs[0]); L(mp.outputs[0], n.inputs[0]); return n.outputs[0]

    def remap(v, a, b, c=0.0, d=1.0):
        r = N("ShaderNodeMapRange"); L(v, r.inputs[0])
        for k, x in enumerate((a, b, c, d)):
            r.inputs[k + 1].default_value = x
        return r.outputs[0]

    def op(kind, a, b):
        n = N("ShaderNodeMath"); n.operation = kind; n.use_clamp = True
        for k, x in enumerate((a, b)):
            if isinstance(x, (int, float)): n.inputs[k].default_value = x
            else: L(x, n.inputs[k])
        return n.outputs[0]

    def mix(f, a, b):
        n = N("ShaderNodeMix"); n.data_type = "RGBA"; L(f, n.inputs[0])
        for k, x in ((6, a), (7, b)):
            if isinstance(x, str): n.inputs[k].default_value = rgb(x)
            else: L(x, n.inputs[k])
        return n.outputs[2]

    ao = N("ShaderNodeAmbientOcclusion"); ao.samples = 6; ao.inputs["Distance"].default_value = 0.10; open_ = ao.outputs["AO"]
    fine = noise(4, 10, 0.7, (9, 44, 20)); blot = noise(3.4, 9, 0.66); flake = noise(9, 12, 0.72)
    corner = remap(open_, 0.85, 0.35)
    field = op("ADD", op("MULTIPLY", blot, 0.62), op("MULTIPLY", flake, 0.38))
    eaten = op("ADD", field, op("ADD", op("MULTIPLY", corner, 0.10), op("MULTIPLY", edge, 0.10)))
    rusty = remap(eaten, 0.665 - 0.17 * rust, 0.695 - 0.17 * rust)
    col, metal = colour, None
    rcol = mix(remap(flake, 0.35, 0.65), "3a1508", mix(remap(noise(16, 8), 0.35, 0.7), "7a2f0e", "b4561c"))
    if paint:
        bare = remap(op("ADD", eaten, op("MULTIPLY", edge, 0.08)), 0.635 - 0.17 * rust, 0.645 - 0.17 * rust)
        faded = mix(remap(blot, 0.3, 0.75), colour, mix(remap(flake, 0.3, 0.7), colour, "3a2a22"))
        col = mix(bare, faded, "8d8f92"); metal = bare
    else:
        col = mix(remap(blot, 0.3, 0.8, 0, 0.5), colour, "5a5048")
    col = mix(rusty, col, rcol)
    dirt = op("MULTIPLY", corner, op("MULTIPLY", remap(blot, 0.25, 0.55, 0.45, 1.0), grime)); col = mix(dirt, col, "0d0806")
    L(col, i["Base Color"])
    base = op("MULTIPLY", metal, 0.9) if paint else metallic
    L(op("MULTIPLY", base, op("SUBTRACT", 1.0, op("MULTIPLY", rusty, 0.92))), i["Metallic"])
    ro = op("ADD", remap(fine, 0.3, 0.75, rough * 0.7, rough * 1.6), op("MULTIPLY", rusty, 0.5)); L(op("ADD", ro, op("MULTIPLY", dirt, 0.3)), i["Roughness"])
    i["Anisotropic"].default_value = 0.4 if not paint else 0.0
    b1 = N("ShaderNodeBump"); b1.inputs["Strength"].default_value = 0.45; b1.inputs["Distance"].default_value = 0.004; L(fine, b1.inputs["Height"])
    b2 = N("ShaderNodeBump"); b2.inputs["Strength"].default_value = 0.7; b2.inputs["Distance"].default_value = 0.012
    L(op("ADD", op("MULTIPLY", rusty, flake), op("MULTIPLY", remap(noise(4.5, 2), 0.35, 0.65), 0.55)), b2.inputs["Height"]); L(b1.outputs[0], b2.inputs["Normal"]); L(b2.outputs[0], i["Normal"])
    return m


def glow(name, colour, power):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; t.nodes.clear()
    o = t.nodes.new("ShaderNodeOutputMaterial"); e = t.nodes.new("ShaderNodeEmission")
    e.inputs[0].default_value = rgb(colour); e.inputs[1].default_value = power; t.links.new(e.outputs[0], o.inputs[0])
    return m


def palette(paint="a51c12", light="ff9a3c", rust=0.55):
    mats = {PAINT: worn("paint", paint, 0, 0.42, rust, True), STEEL: worn("steel", "a3a7ab", 1, 0.30, rust * 0.75), BRASS: worn("brass", "a87a35", 1, 0.32, rust * 0.35),
            IRON: worn("iron", "33353a", 1, 0.5, rust * 0.9), CHROME: worn("chrome", "d8dce0", 1, 0.12, 0.05), RUBBER: worn("rubber", "121214", 0, 0.6, 0.0, grime=0.2),
            GLOW: glow("glow", light, 4), HAZARD: worn("hazard", "c99312", 0, 0.5, rust, True), HOSE: worn("hose", "571710", 0, 0.55, 0.1, grime=0.6), HOT: worn("hot", "6d6157", 1, 0.4, rust)}
    return mats


# PLAYER_COLORS in packages/game/src/parts.ts, darker because the studio lights are strong: paint, then lamp light.
SEATS = [("8c0a04", "ff1c08"), ("cc9c00", "ffc000"), ("046a30", "14ff84"), ("660aa6", "8a30ff")]


def coat(seat, body=True, rust=0.30):
    """A blade in one player's colour. On the body the bare steel and iron are painted too, as BODY does in apps/web/src/host/steel.ts."""
    paint, light = SEATS[seat]
    m = palette(paint=paint, light=light, rust=rust); shade = lambda k: "".join(f"{int(int(paint[i:i + 2], 16) * k):02x}" for i in (0, 2, 4))
    if body:
        m[STEEL] = worn("steel", paint, 0, 0.42, rust, True); m[IRON] = worn("iron", shade(0.7), 0, 0.5, rust, True)
    m[HAZARD] = worn("hazard", "17181b", 0, 0.5, rust, True); m[HOSE] = worn("hose", shade(0.6), 0, 0.55, 0.1, grime=0.6)
    for k in (PAINT, STEEL, IRON) if body else (PAINT,):        # the studio lights would bleach shiny paint to a pastel
        for n in m[k].node_tree.nodes:
            if n.type == "BSDF_PRINCIPLED": n.inputs["Specular IOR Level"].default_value = 0.12
    return m


def dress(objects, mats):
    """Gives each face its real material, read back from the mesh data."""
    order = sorted(mats)
    for o in objects:
        me = o.data; me.materials.clear()
        for k in order:
            me.materials.append(mats[k])
        uv = me.uv_layers["surface"].data
        for p in me.polygons:
            p.material_index = order.index(int(uv[p.loop_start].uv[0] * 16))


def cycles(size, samples, path, transparent=True):
    s = bpy.context.scene; r = s.render
    r.resolution_x, r.resolution_y = size; r.filepath = path; r.engine = "CYCLES"; s.cycles.samples = samples; s.cycles.use_denoising = True
    r.film_transparent = transparent; r.image_settings.file_format = "PNG"; r.image_settings.color_mode = "RGBA"
    pr = bpy.context.preferences.addons["cycles"].preferences; pr.compute_device_type = "CUDA"; pr.get_devices()
    for d in pr.devices:
        d.use = d.type != "CPU"
    s.cycles.device = "GPU"; s.view_settings.view_transform = "AgX"; s.view_settings.look = "AgX - High Contrast"


def lamp(loc, energy, colour, sx, sy, target=(0, 0, 0.35)):
    l = bpy.data.lights.new("l", "AREA"); l.shape = "RECTANGLE"; l.size, l.size_y, l.energy, l.color = sx, sy, energy, rgb(colour)[:3]
    o = bpy.data.objects.new("l", l); bpy.context.scene.collection.objects.link(o); o.location = loc; o.visible_camera = False
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler(); return o


def studio(strength=0.4):
    w = bpy.data.worlds.new("w"); s = bpy.context.scene; s.world = w; w.use_nodes = True
    b = w.node_tree.nodes.get("Background") or w.node_tree.nodes.new("ShaderNodeBackground"); b.inputs[0].default_value = rgb("46505f"); b.inputs[1].default_value = strength
    lamp((0.3, 3.4, 4.2), 380, "e6edff", 4.6, 0.7); lamp((-3.8, -1.2, 2.6), 230, "ffc68a", 0.7, 3.0); lamp((4.0, -1.0, 2.8), 210, "b4d4ff", 0.7, 3.0); lamp((0, -3.8, 5.0), 140, "fff4e6", 2.4, 0.8)


def camera(loc, aim, lens):
    c = bpy.data.cameras.new("c"); o = bpy.data.objects.new("c", c); s = bpy.context.scene; s.collection.objects.link(o); s.camera = o
    c.lens = lens; o.location = loc; o.rotation_euler = (Vector(aim) - Vector(loc)).to_track_quat("-Z", "Y").to_euler(); return o
