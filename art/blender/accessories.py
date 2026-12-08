# Wobble Town avatar accessories, modelled in Blender from code.
#
#   python3.11 -m pip install bpy        (Blender as a Python module; once)
#   python3.11 art/blender/accessories.py
#
# Builds every hair, hat and back item, UV-unwraps each one (Smart UV Project), bakes its procedural materials
# (hair strands, felt, metal, stripes...) together with ambient occlusion into one texture per part, and exports
# public/avatar/{hair,hat,back}.glb. Each item is one or more meshes named "<id>__<group>":
#   tint   greyscale texture, multiplied by the player's chosen colour (hair colour, hat colour, back colour)
#   fixed  full-colour texture, worn as painted
#   metal  full-colour texture, shiny
#   glow   full-colour texture that also glows
# Coordinates are the avatar's: hair and hats in head-pivot space (head centre at height 0.68, 1.3 wide, face to
# Blender -Y, which glTF turns into three's +Z), back items in body space (torso centre at height 3, back at +Y 0.5).
# Vertices are baked into world space, so every mesh is added to the avatar as-is.

import math
import os
import sys

import bpy  # first: it provides bmesh and mathutils
import bmesh
from mathutils import Matrix, Vector, noise

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'public', 'avatar')
TMP = os.path.join(os.environ.get('TMPDIR', '/tmp'), 'wt_accessories')
ONLY = set(sys.argv[1:])          # build just these ids (quick iteration); export still writes every category built
os.makedirs(OUT, exist_ok=True)
os.makedirs(TMP, exist_ok=True)

C = Vector((0, 0, 0.68))          # head centre
HEAD = 1.3

# ---------------------------------------------------------------- scene

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 32
scene.render.bake.margin = 8
world = bpy.data.worlds.new('world')
scene.world = world
world.light_settings.distance = 0.45


def link(o, coll=None):
    (coll or scene.collection).objects.link(o)
    return o


def obj_from_bm(bm, name):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return link(bpy.data.objects.new(name, me))


def rounded_box(size, center, r, cuts=8, name='box'):
    """the game's roundedBox(): a subdivided cube with every vertex pushed onto the rounded shell"""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True)
    h = Vector(size) / 2
    for v in bm.verts:
        p = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        inner = Vector((max(-h.x + r, min(h.x - r, p.x)), max(-h.y + r, min(h.y - r, p.y)), max(-h.z + r, min(h.z - r, p.z))))
        d = p - inner
        if d.length > 1e-9:
            d.length = r
        v.co = inner + d + Vector(center)
    return obj_from_bm(bm, name)


def uv_sphere(r=1.0, seg=16, rings=10):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=r)
    return bm


def bm_cyl(r1, r2, h, seg=24, rings=1, cap=True):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=seg, radius1=r1, radius2=r2, depth=h)
    if rings > 1:
        side = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > 1e-6]
        bmesh.ops.subdivide_edges(bm, edges=side, cuts=rings - 1)
    return bm


def warp(o, fn):
    """move every vertex: fn(Vector) -> Vector (world space, object transform is identity)"""
    for v in o.data.vertices:
        v.co = fn(v.co.copy())
    o.data.update()
    return o


def mod(o, kind, **props):
    m = o.modifiers.new(kind.lower(), kind)
    for k, v in props.items():
        setattr(m, k, v)
    return o


def apply_mods(o):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    o.modifiers.clear()
    old = o.data
    o.data = me
    if old.users == 0:
        bpy.data.meshes.remove(old)
    return o


def solidify(o, t, offset=-1.0):
    mod(o, 'SOLIDIFY', thickness=t, offset=offset, use_even_offset=True)
    return apply_mods(o)


def subsurf(o, lv=1):
    mod(o, 'SUBSURF', levels=lv, render_levels=lv)
    return apply_mods(o)


def cut(o, keep):
    """delete the vertices where keep(co) is false"""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not keep(v.co)], context='VERTS')
    bm.to_mesh(o.data)
    bm.free()
    return o


def slice_plane(o, co, no):
    """cut the mesh cleanly along a plane, keeping the side the normal points to"""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=Vector(co), plane_no=Vector(no).normalized(), clear_inner=True)
    bm.to_mesh(o.data)
    bm.free()
    return o


def set_uv(o, fn, name='strand'):
    """the 'strand' coordinates the hair and gradient shaders read (fn(co) -> (u, v))"""
    me = o.data
    uv = me.uv_layers.get(name) or me.uv_layers.new(name=name)
    for loop in me.loops:
        uv.data[loop.index].uv = fn(me.vertices[loop.vertex_index].co)
    return o


def matl(o, m):
    o.data.materials.clear()
    o.data.materials.append(m)
    return o


# ---------------------------------------------------------------- shapes

def tuft(base, tip, w, d=None, curl=(0, 0, 0), fat=0.35, twist=0.0, seg=10, name='tuft'):
    """a hair lock: fat at the root, pointed at the tip, bowed by `curl` (world offset at the tip)"""
    base, tip, curl = Vector(base), Vector(tip), Vector(curl)
    d = d if d is not None else w * 0.55
    axis = tip - base
    L = axis.length
    q = axis.normalized().to_track_quat('Z', 'Y')
    q.rotate(Matrix.Rotation(twist, 3, axis.normalized()))
    bm = uv_sphere(0.5, seg, 8)
    uvs = []
    for v in bm.verts:
        t = v.co.z + 0.5                                    # 0 at the root, 1 at the tip
        k = (1 + fat * (1 - t)) * (1 - t ** 1.6) ** 0.7     # fat root, sharp tip
        local = Vector((v.co.x * w * k, v.co.y * d * k, t * L))
        p = base + q @ local + curl * t * t
        uvs.append((math.atan2(v.co.y, v.co.x) / math.pi, t))
        v.co = p
    o = obj_from_bm(bm, name)
    me = o.data
    uv = me.uv_layers.new(name='strand')
    for loop in me.loops:
        a, t = uvs[loop.vertex_index]
        uv.data[loop.index].uv = (a * 0.5 + base.x * 3, t * 1.2)
    return o


def tube(points, name='tube', seg=12, res=6, uv_scale=1.0):
    """a tapered tube through (x, y, z, radius) points; strand v runs along it"""
    cd = bpy.data.curves.new(name, 'CURVE')
    cd.dimensions = '3D'
    cd.bevel_depth = 1.0
    cd.bevel_resolution = max(1, seg // 4 - 1)
    cd.resolution_u = res
    cd.use_fill_caps = True
    sp = cd.splines.new('BEZIER')
    sp.bezier_points.add(len(points) - 1)
    for bp, (x, y, z, r) in zip(sp.bezier_points, points):
        bp.co = (x, y, z)
        bp.radius = r
        bp.handle_left_type = bp.handle_right_type = 'AUTO'
    co = link(bpy.data.objects.new(name + '_c', cd))
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(co.evaluated_get(dg))
    bpy.data.objects.remove(co)
    bpy.data.curves.remove(cd)
    o = link(bpy.data.objects.new(name, me))
    pts = [Vector(p[:3]) for p in points]
    seglen = [(pts[i + 1] - pts[i]).length for i in range(len(pts) - 1)]
    total = sum(seglen)

    def along(p):
        best, bt, acc = 1e9, 0.0, 0.0
        for i in range(len(pts) - 1):
            a, b = pts[i], pts[i + 1]
            ab = b - a
            s = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-9)))
            dd = (a + ab * s - p).length
            if dd < best:
                best, bt = dd, (acc + s * seglen[i]) / total
            acc += seglen[i]
        return bt

    set_uv(o, lambda p: (math.atan2(p.x - 0.0, p.z) * 0.3 + p.y, along(p) * total * uv_scale))
    return o


def cap_shell(size=1.46, r=0.4, front=0.3, back=-0.25, t=0.07, lift=0.0, name='cap'):
    """hair hugging the head: a rounded shell cut along a hairline (heights over the head centre, front and back)"""
    o = rounded_box((size, size, size), C + Vector((0, 0.01, lift)), r, cuts=10, name=name)
    hf, hb = C.z + front, C.z + back
    slice_plane(o, (0, -size / 2, hf), (0, -(hb - hf) / size, 1))    # rises from the nape to the forehead
    solidify(o, t)
    set_uv(o, lambda p: (p.x * 2.2 + math.atan2(p.x, p.z - C.z) * 0.4, -p.y * 1.2 + p.z * 0.6))
    return o


def ellipsoid(center, radii, rot=(0, 0, 0), seg=16, rings=10, name='blob'):
    bm = uv_sphere(1.0, seg, rings)
    R = Matrix.Rotation(rot[2], 3, 'Z') @ Matrix.Rotation(rot[1], 3, 'Y') @ Matrix.Rotation(rot[0], 3, 'X')
    for v in bm.verts:
        v.co = Vector(center) + R @ Vector((v.co.x * radii[0], v.co.y * radii[1], v.co.z * radii[2]))
    o = obj_from_bm(bm, name)
    set_uv(o, lambda p: (p.x * 3 + p.y, p.z * 3))
    return o


def cylinder(center, r1, r2, h, seg=28, rings=1, rot=(0, 0, 0), name='cyl', cap=True):
    bm = bm_cyl(r1, r2, h, seg, rings, cap)
    R = Matrix.Rotation(rot[2], 3, 'Z') @ Matrix.Rotation(rot[1], 3, 'Y') @ Matrix.Rotation(rot[0], 3, 'X')
    for v in bm.verts:
        v.co = Vector(center) + R @ v.co
    o = obj_from_bm(bm, name)
    set_uv(o, lambda p: (math.atan2(p.y - center[1], p.x - center[0]) / math.pi, p.z * 2))
    return o


def torus(center, R, r, arc=2 * math.pi, start=0.0, seg=32, ring=10, rot=(0, 0, 0), name='torus'):
    bm = bmesh.new()
    rows = []
    full = abs(arc - 2 * math.pi) < 1e-6
    n = seg if full else seg + 1
    M = Matrix.Rotation(rot[2], 3, 'Z') @ Matrix.Rotation(rot[1], 3, 'Y') @ Matrix.Rotation(rot[0], 3, 'X')
    for i in range(n):
        a = start + arc * i / seg
        row = []
        for j in range(ring):
            b = 2 * math.pi * j / ring
            p = Vector(((R + r * math.cos(b)) * math.cos(a), (R + r * math.cos(b)) * math.sin(a), r * math.sin(b)))
            row.append(bm.verts.new(Vector(center) + M @ p))
        rows.append(row)
    for i in range(seg):
        a, b = rows[i], rows[(i + 1) % n]
        for j in range(ring):
            bm.faces.new((a[j], b[j], b[(j + 1) % ring], a[(j + 1) % ring]))
    if not full:
        bm.faces.new(rows[0][::-1])
        bm.faces.new(rows[-1])
    o = obj_from_bm(bm, name)
    set_uv(o, lambda p: (math.atan2(p.y - center[1], p.x - center[0]) / math.pi * 3, p.z * 3))
    return o


def bumpy(o, amt, scale=6.0, seed=0.0):
    """lumps along the normals (curls, pompoms, fur)"""
    me = o.data
    me.update()
    for v in me.vertices:
        n = noise.noise(v.co * scale + Vector((seed, seed * 2, seed * 3)))
        v.co = v.co + v.normal * n * amt
    me.update()
    return o


# ---------------------------------------------------------------- materials (procedural, baked later)

def new_mat(name, color_fn):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(bsdf.outputs[0], out.inputs[0])
    nt.links.new(color_fn(nt), bsdf.inputs['Base Color'])
    return m


def _ramp(nt, fac, stops, interp='LINEAR'):
    r = nt.nodes.new('ShaderNodeValToRGB')
    r.color_ramp.interpolation = interp
    els = r.color_ramp.elements
    while len(els) < len(stops):
        els.new(0.5)
    for e, (pos, col) in zip(els, stops):
        e.position = pos
        e.color = (*_rgb(col), 1)
    nt.links.new(fac, r.inputs[0])
    return r.outputs[0]


def _rgb(c):
    if isinstance(c, (int, float)):
        return (c, c, c)
    if isinstance(c, str):
        c = c.lstrip('#')
        return tuple((int(c[i:i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4))
    return c


def _scale(c, k):
    return tuple(min(1.0, x * k) for x in _rgb(c))


def _noise(nt, vec, scale, detail=3.0, rough=0.5):
    n = nt.nodes.new('ShaderNodeTexNoise')
    n.inputs['Scale'].default_value = scale
    n.inputs['Detail'].default_value = detail
    n.inputs['Roughness'].default_value = rough
    nt.links.new(vec, n.inputs['Vector'])
    return n.outputs['Fac']


def _coords(nt, kind='Object', scale=(1, 1, 1)):
    if kind == 'strand':
        t = nt.nodes.new('ShaderNodeUVMap')
        t.uv_map = 'strand'
        vec = t.outputs['UV']
    else:
        t = nt.nodes.new('ShaderNodeTexCoord')
        vec = t.outputs[kind]
    mp = nt.nodes.new('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = scale
    nt.links.new(vec, mp.inputs['Vector'])
    return mp.outputs['Vector']


def _mix(nt, a, b, mode='MULTIPLY', fac=1.0):
    m = nt.nodes.new('ShaderNodeMix')
    m.data_type = 'RGBA'
    m.blend_type = mode
    m.inputs['Factor'].default_value = fac
    nt.links.new(a, m.inputs[6])
    nt.links.new(b, m.inputs[7])
    return m.outputs[2]


_mats = {}


def M_hair(lo=0.5):
    """greyscale strands (tinted by the hair colour in game): fine streaks along each lock, broader clumps"""
    key = ('hair', lo)
    if key not in _mats:
        def f(nt):
            fine = _ramp(nt, _noise(nt, _coords(nt, 'strand', (34, 2.2, 1)), 1.0, 6, 0.6), [(0.35, lo), (0.68, 1.0)])
            clump = _ramp(nt, _noise(nt, _coords(nt, 'strand', (6, 0.8, 1)), 1.0, 2, 0.5), [(0.3, 0.8), (0.7, 1.0)])
            return _mix(nt, fine, clump)
        _mats[key] = new_mat('hair', f)
    return _mats[key]


def M_fabric(color, scale=60.0, amt=0.14, weave=True):
    """felt and cloth: a fine fibre noise and a faint weave"""
    key = ('fab', str(color), scale, amt, weave)
    if key not in _mats:
        def f(nt):
            c = _rgb(color)
            col = _ramp(nt, _noise(nt, _coords(nt), scale, 5, 0.65), [(0.3, _scale(c, 1 - amt)), (0.7, _scale(c, 1 + amt * 0.4))])
            if not weave:
                return col
            w = nt.nodes.new('ShaderNodeTexWave')
            w.wave_type = 'RINGS'
            w.inputs['Scale'].default_value = scale * 0.5
            w.inputs['Distortion'].default_value = 0.6
            nt.links.new(_coords(nt), w.inputs['Vector'])
            wr = _ramp(nt, w.outputs['Fac'], [(0.0, 0.93), (1.0, 1.0)])
            return _mix(nt, col, wr)
        _mats[key] = new_mat('fabric', f)
    return _mats[key]


def M_grad(c1, c2, scale=1.0, streak=0.12):
    """a colour gradient along the strand v (horns, antlers), with lengthwise streaks"""
    key = ('grad', str(c1), str(c2), scale, streak)
    if key not in _mats:
        def f(nt):
            sep = nt.nodes.new('ShaderNodeSeparateXYZ')
            nt.links.new(_coords(nt, 'strand', (1, scale, 1)), sep.inputs[0])
            g = _ramp(nt, sep.outputs['Y'], [(0.0, c1), (1.0, c2)])
            s = _ramp(nt, _noise(nt, _coords(nt, 'strand', (30, 1.5, 1)), 1.0, 4), [(0.3, 1 - streak), (0.7, 1.0)])
            return _mix(nt, g, s)
        _mats[key] = new_mat('grad', f)
    return _mats[key]


def M_metal(color, amt=0.2):
    """brushed metal: streaky noise and a soft top-lit sheen baked in"""
    key = ('metal', str(color), amt)
    if key not in _mats:
        def f(nt):
            c = _rgb(color)
            br = _ramp(nt, _noise(nt, _coords(nt, 'Object', (40, 40, 3)), 2.0, 6, 0.7), [(0.3, _scale(c, 1 - amt)), (0.7, _scale(c, 1 + amt * 0.5))])
            sep = nt.nodes.new('ShaderNodeSeparateXYZ')
            nt.links.new(_coords(nt, 'Normal'), sep.inputs[0])
            sheen = _ramp(nt, sep.outputs['Z'], [(-0.5, 0.75), (0.6, 1.0), (1.0, 1.15)])
            return _mix(nt, br, sheen)
        _mats[key] = new_mat('metal', f)
    return _mats[key]


def M_stripes(c1, c2, turns=3.0, rise=7.0, center=(0, 0)):
    """candy stripes spiralling round a vertical axis (party hat)"""
    key = ('stripe', str(c1), str(c2), turns, rise, center)
    if key not in _mats:
        def f(nt):
            sep = nt.nodes.new('ShaderNodeSeparateXYZ')
            nt.links.new(_coords(nt), sep.inputs[0])
            dx = nt.nodes.new('ShaderNodeMath'); dx.operation = 'SUBTRACT'; nt.links.new(sep.outputs['X'], dx.inputs[0]); dx.inputs[1].default_value = center[0]
            dy = nt.nodes.new('ShaderNodeMath'); dy.operation = 'SUBTRACT'; nt.links.new(sep.outputs['Y'], dy.inputs[0]); dy.inputs[1].default_value = center[1]
            at = nt.nodes.new('ShaderNodeMath'); at.operation = 'ARCTAN2'; nt.links.new(dy.outputs[0], at.inputs[0]); nt.links.new(dx.outputs[0], at.inputs[1])
            a = nt.nodes.new('ShaderNodeMath'); a.operation = 'MULTIPLY_ADD'; nt.links.new(at.outputs[0], a.inputs[0]); a.inputs[1].default_value = turns / math.pi
            z = nt.nodes.new('ShaderNodeMath'); z.operation = 'MULTIPLY'; nt.links.new(sep.outputs['Z'], z.inputs[0]); z.inputs[1].default_value = rise
            nt.links.new(z.outputs[0], a.inputs[2])
            fr = nt.nodes.new('ShaderNodeMath'); fr.operation = 'FRACT'; nt.links.new(a.outputs[0], fr.inputs[0])
            stripes = _ramp(nt, fr.outputs[0], [(0.0, c1), (0.5, c2)], 'CONSTANT')
            fib = _ramp(nt, _noise(nt, _coords(nt), 70, 4), [(0.3, 0.9), (0.7, 1.0)])
            return _mix(nt, stripes, fib)
        _mats[key] = new_mat('stripes', f)
    return _mats[key]


def M_sectors(colors, center=(0, 0)):
    """pie-slice panels round a vertical axis (propeller beanie)"""
    key = ('sect', tuple(colors))
    if key not in _mats:
        def f(nt):
            sep = nt.nodes.new('ShaderNodeSeparateXYZ')
            nt.links.new(_coords(nt), sep.inputs[0])
            at = nt.nodes.new('ShaderNodeMath'); at.operation = 'ARCTAN2'; nt.links.new(sep.outputs['Y'], at.inputs[0]); nt.links.new(sep.outputs['X'], at.inputs[1])
            k = nt.nodes.new('ShaderNodeMath'); k.operation = 'MULTIPLY_ADD'; nt.links.new(at.outputs[0], k.inputs[0]); k.inputs[1].default_value = 0.5 / math.pi; k.inputs[2].default_value = 0.5
            n = len(colors)
            panels = _ramp(nt, k.outputs[0], [(i / n, c) for i, c in enumerate(colors)], 'CONSTANT')
            fib = _ramp(nt, _noise(nt, _coords(nt), 70, 4), [(0.3, 0.88), (0.7, 1.0)])
            return _mix(nt, panels, fib)
        _mats[key] = new_mat('sectors', f)
    return _mats[key]


def M_plain(color):
    return M_fabric(color, 90, 0.05, False)


# ---------------------------------------------------------------- reference avatar (occludes the AO bake; never exported)

ref = bpy.data.collections.new('ref')
scene.collection.children.link(ref)
for o in (rounded_box((HEAD,) * 3, C, 0.3, 8, 'ref_head'),
          rounded_box((2, 1, 2), (0, 0, -1), 0.1, 4, 'ref_torso'),
          rounded_box((1, 1, 2), (1.5, 0, -1), 0.1, 4, 'ref_armL'),
          rounded_box((1, 1, 2), (-1.5, 0, -1), 0.1, 4, 'ref_armR')):
    scene.collection.objects.unlink(o)
    ref.objects.link(o)


def ref_space(body):
    """head-pivot space (hair, hats) puts the head pivot at 0; body space (back items) puts it at height 4"""
    dz = 4.0 if body else 0.0
    for o in ref.objects:
        o.location = (0, 0, dz)


# ---------------------------------------------------------------- bake and export

EXPORT = {}                       # category -> [objects]
GROUP_LOOK = {'tint': (0.75, 0.0), 'fixed': (0.6, 0.0), 'metal': (0.32, 0.65), 'glow': (0.4, 0.0)}


def join(objs, name):
    for o in bpy.context.selected_objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    return o


def bake_item(cat, iid, groups, size=256, widen=1.0):
    """join each group's parts, unwrap, bake colour x AO into one texture, swap in the final textured material"""
    if ONLY and iid not in ONLY:
        for objs in groups.values():
            for o in objs:
                bpy.data.objects.remove(o)
        return
    ref_space(cat == 'back')
    if widen != 1.0:                                      # round hats grown to clear the square hair under them
        for objs in groups.values():
            for x in objs:
                warp(x, lambda p: Vector((p.x * widen, p.y * widen, p.z)))
    done = []
    for g, objs in groups.items():
        first = next((x.data.materials[0] for x in objs if len(x.data.materials) and x.data.materials[0]), None)
        for x in objs:                                    # unpainted parts take the group's first material
            if not len(x.data.materials) or x.data.materials[0] is None:
                matl(x, first)
        o = join(objs, f'{iid}__{g}')
        budget = 1700 if g == 'tint' and cat == 'hair' else 900
        if len(o.data.polygons) > budget:                  # keep each part light for the web
            mod(o, 'DECIMATE', ratio=budget / len(o.data.polygons), use_collapse_triangulate=False)
            apply_mods(o)
        me = o.data
        for p in me.polygons:
            p.use_smooth = True
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(50))
        bake_uv = me.uv_layers.new(name='bake')
        me.uv_layers.active = bake_uv
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(55), island_margin=0.015, scale_to_bounds=True)
        bpy.ops.object.mode_set(mode='OBJECT')
        s = size * 2 if g == 'tint' and cat == 'hair' else size
        img_c = bpy.data.images.new(f'{iid}_{g}_c', s, s)
        img_a = bpy.data.images.new(f'{iid}_{g}_ao', s, s)
        img_a.colorspace_settings.name = 'Non-Color'
        for img, kind in ((img_c, 'DIFFUSE'), (img_a, 'AO')):
            for m in me.materials:
                nt = m.node_tree
                n = nt.nodes.get('bake') or nt.nodes.new('ShaderNodeTexImage')
                n.name = 'bake'
                n.image = img
                nt.nodes.active = n
            for x in bpy.context.selected_objects:
                x.select_set(False)
            o.select_set(True)
            bpy.context.view_layer.objects.active = o
            scene.cycles.samples = 4 if kind == 'DIFFUSE' else 64
            if kind == 'DIFFUSE':
                bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'}, margin=8, use_clear=True)
            else:
                bpy.ops.object.bake(type='AO', margin=8, use_clear=True)
        done.append((o, g, img_c, img_a))
    for o, g, img_c, img_a in done:
        c, a = list(img_c.pixels), list(img_a.pixels)
        for i in range(0, len(c), 4):
            k = 0.42 + 0.58 * min(1.0, a[i] * 1.08) ** 1.3
            c[i] *= k; c[i + 1] *= k; c[i + 2] *= k
        img_c.pixels[:] = c
        path = os.path.join(TMP, f'{cat}_{iid}_{g}.png')
        img_c.filepath_raw = path
        img_c.file_format = 'PNG'
        img_c.save()
        rough, metal = GROUP_LOOK[g]
        fm = bpy.data.materials.new(f'{iid}__{g}')
        fm.use_nodes = True
        nt = fm.node_tree
        bsdf = nt.nodes['Principled BSDF']
        bsdf.inputs['Roughness'].default_value = rough
        bsdf.inputs['Metallic'].default_value = metal
        tn = nt.nodes.new('ShaderNodeTexImage')
        tn.image = img_c
        nt.links.new(tn.outputs[0], bsdf.inputs['Base Color'])
        me = o.data
        me.materials.clear()
        me.materials.append(fm)
        for p in me.polygons:
            p.material_index = 0
        if 'strand' in me.uv_layers:
            me.uv_layers.remove(me.uv_layers['strand'])
        me.uv_layers.active = me.uv_layers['bake']
        o.hide_render = True                                  # out of the next items' AO
        EXPORT.setdefault(cat, []).append(o)
        print(f'  {cat}/{iid}/{g}: {len(me.polygons)} faces, {img_c.size[0]}px')


def export():
    ref.hide_render = True
    for cat, objs in EXPORT.items():
        for x in bpy.context.selected_objects:
            x.select_set(False)
        for o in objs:
            o.hide_render = False
            o.select_set(True)
        path = os.path.join(OUT, f'{cat}.glb')
        bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                                  export_image_format='JPEG', export_jpeg_quality=82,
                                  export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
                                  export_draco_position_quantization=13, export_draco_normal_quantization=9, export_draco_texcoord_quantization=11, export_normals=True, export_texcoords=True,
                                  export_materials='EXPORT', export_extras=False, export_cameras=False, export_lights=False)
        print(f'{path}: {os.path.getsize(path) // 1024} KB, {len(objs)} meshes')


# ================================================================ HAIR
# all tinted by the hair colour; hair ties and clips are fixed

def hair_fluffy():
    H = M_hair()
    parts = [matl(cap_shell(1.48, 0.42, 0.3, -0.3), H)]
    for i in range(11):                                       # a ring of soft locks round the crown
        a = math.pi * 2 * i / 11 + 0.2
        d = Vector((math.cos(a), math.sin(a), 0))
        parts.append(tuft(C + Vector((0, 0.05, 0.62)) + d * 0.25, C + Vector((0, 0.05, 0.5)) + d * 0.78, 0.42, 0.26, curl=(0, 0, -0.12), name='crown'))
    for i in range(6):                                        # a fringe falling over the forehead
        x = -0.56 + i * 0.225
        parts.append(tuft((x * 0.8, -0.35, C.z + 0.66), (x * 1.05 + 0.08, -0.82, C.z + 0.22), 0.34, 0.2, curl=(0.04, -0.06, 0), name='fringe'))
    for sx in (-1, 1):
        for y in (-0.35, 0.0, 0.35):
            parts.append(tuft((sx * 0.6, y, C.z + 0.45), (sx * 0.8, y + 0.05, C.z - 0.12), 0.34, 0.2, curl=(sx * 0.03, 0, 0), name='side'))
    for x in (-0.48, -0.16, 0.16, 0.48):
        parts.append(tuft((x, 0.55, C.z + 0.45), (x * 1.1, 0.84, C.z - 0.28), 0.38, 0.22, name='nape'))
    bake_item('hair', 'fluffy', {'tint': parts})


def hair_ponytail():
    H = M_hair()
    parts = [matl(cap_shell(1.45, 0.4, 0.36, -0.2), H)]
    parts.append(matl(tube([(0, 0.66, C.z + 0.6, 0.17), (0, 0.98, C.z + 0.55, 0.2), (0, 1.14, C.z + 0.1, 0.21), (0, 1.02, C.z - 0.6, 0.17), (0.04, 0.9, C.z - 1.1, 0.08), (0.1, 0.84, C.z - 1.32, 0.01)], 'tail', 16), H))
    for x, s in ((-0.32, -1), (0.32, 1)):                     # swept bangs
        parts.append(tuft((x * 0.4, -0.45, C.z + 0.68), (x * 1.9, -0.78, C.z + 0.18), 0.5, 0.18, curl=(0, -0.05, 0.05), name='bang'))
    tie = torus((0, 0.82, C.z + 0.6), 0.17, 0.065, rot=(0, math.pi / 2, 0.4), name='tie')
    tie.location = (0, 0, 0)
    bake_item('hair', 'ponytail', {'tint': parts, 'fixed': [matl(tie, M_plain('#e2557b'))]})


def hair_spacebuns():
    H = M_hair()
    parts = [matl(cap_shell(1.46, 0.4, 0.34, -0.25), H)]
    for sx in (-1, 1):
        b = ellipsoid((sx * 0.46, 0.08, C.z + 0.78), (0.33, 0.33, 0.31), name='bun')
        bumpy(subsurf(b, 1), 0.035, 9, sx)
        set_uv(b, lambda p, sx=sx: (math.atan2(p.y - 0.08, p.x - sx * 0.46) * 2, p.z * 2.5))
        parts.append(matl(b, H))
    for i in range(5):
        x = -0.5 + i * 0.25
        parts.append(tuft((x * 0.7, -0.4, C.z + 0.62), (x * 1.05, -0.8, C.z + 0.3), 0.3, 0.16, curl=(0, -0.03, 0), name='fringe'))
    for sx in (-1, 1):                                        # face-framing strands
        parts.append(tuft((sx * 0.62, -0.42, C.z + 0.4), (sx * 0.76, -0.48, C.z - 0.45), 0.2, 0.14, curl=(sx * 0.03, -0.04, 0), name='frame'))
    bake_item('hair', 'spacebuns', {'tint': parts})


def hair_wavy():
    H = M_hair()
    parts = [matl(cap_shell(1.47, 0.42, 0.32, -0.3), H)]
    # the back curtain: a curved sheet down past the shoulders, rippled
    bm = bmesh.new()
    nx, nz = 18, 22
    rows = []
    for j in range(nz + 1):
        z = C.z + 0.55 - (1.85 * j / nz)
        row = []
        for i in range(nx + 1):
            u = -1 + 2 * i / nx
            x = u * (0.8 + 0.12 * j / nz)
            y = 0.6 + 0.24 * (1 - u * u) + 0.04 * math.sin(z * 7 + u * 2)
            x += 0.05 * math.sin(z * 8 + u * 3)
            row.append(bm.verts.new((x, y, z)))
        rows.append(row)
    for j in range(nz):
        for i in range(nx):
            bm.faces.new((rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]))
    sheet = obj_from_bm(bm, 'curtain')
    warp(sheet, lambda p: Vector((p.x, p.y, p.z - 0.12 * (1 - abs(p.x) / 0.95) ** 2 * max(0, -(p.z - 0.1)) * 0)))
    solidify(sheet, 0.12, 0)
    subsurf(sheet, 1)
    set_uv(sheet, lambda p: (p.x * 2.5, -p.z * 1.2))
    parts.append(matl(sheet, H))
    for sx in (-1, 1):                                        # side locks over the shoulders, in front
        for k, y in enumerate((-0.42, -0.12)):
            parts.append(matl(tuft((sx * 0.72, y, C.z + 0.5), (sx * (0.84 + k * 0.04), y - 0.2, C.z - 1.05 + k * 0.2), 0.36, 0.2, curl=(sx * 0.06, -0.05, 0), fat=0.1, name='lock'), H))
        parts.append(tuft((sx * 0.25, -0.45, C.z + 0.66), (sx * 0.72, -0.78, C.z + 0.1), 0.5, 0.16, curl=(0, -0.05, 0), name='part'))
    bake_item('hair', 'wavy', {'tint': parts})


def hair_afro():
    H = M_hair(0.6)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * 1.02, v.co.y * 0.98 + 0.12, v.co.z * 0.88 + C.z + 0.38))
    o = obj_from_bm(bm, 'afro')
    cut(o, lambda p: not (p.y < -0.1 and p.z < C.z + 0.48 and abs(p.x) < 0.78) and p.z > C.z - 0.35)
    bumpy(o, 0.09, 5.5, 1.0)
    solidify(o, 0.08)
    set_uv(o, lambda p: (math.atan2(p.y, p.x) * 1.5, p.z * 1.5 + noise.noise(p * 4) * 0.3))
    bake_item('hair', 'afro', {'tint': [matl(o, H)]})


def hair_braids():
    H = M_hair()
    parts = [matl(cap_shell(1.45, 0.4, 0.38, -0.15), H)]
    parts.append(matl(tube([(0.01, -0.73, C.z + 0.42, 0.012), (0.01, -0.5, C.z + 0.74, 0.012)], 'part', 6), M_hair(0.35)))   # centre parting line
    ties = []
    for sx in (-1, 1):
        top = Vector((sx * 0.68, 0.0, C.z + 0.05))
        for k in range(10):                                   # plaited: alternating, slightly turned lobes
            t = k / 9
            p = top + Vector((sx * (0.06 * t) + (0.045 if k % 2 else -0.045), -0.62 * min(1, t * 2.2), -1.4 * t))
            r = 0.17 - 0.05 * t
            parts.append(ellipsoid(p, (r, r * 0.8, r * 1.15), rot=(0, (0.35 if k % 2 else -0.35), 0), seg=12, rings=8, name='plait'))
            parts[-1].data.materials.append(H)
        end = top + Vector((sx * 0.06, -0.62, -1.48))
        ties.append(matl(torus(end, 0.1, 0.045, rot=(0, 0, 0), name='tie'), M_plain('#ffd166')))
        parts.append(tuft(end, end + Vector((0, -0.02, -0.4)), 0.2, 0.17, name='brush'))
        parts[-1].data.materials.append(H)
    bake_item('hair', 'braids', {'tint': parts, 'fixed': ties})


def hair_emo():
    H = M_hair()
    parts = [matl(cap_shell(1.47, 0.42, 0.4, -0.35), H)]
    for i, (x, w) in enumerate(((0.5, 0.5), (0.18, 0.55), (-0.12, 0.5), (-0.4, 0.42))):   # a heavy side fringe over one eye
        parts.append(tuft((x, -0.3, C.z + 0.72), (x - 0.62, -0.82, C.z + 0.05 - i * 0.05), w, 0.18, curl=(0.08, -0.08, 0.05), fat=0.2, name='sweep'))
    for i in range(6):
        a = math.pi * (0.15 + 0.7 * i / 5)
        parts.append(tuft((math.cos(a) * 0.4, 0.2 + math.sin(a) * 0.2, C.z + 0.5), (math.cos(a) * 0.95, 0.55 + math.sin(a) * 0.35, C.z - 0.25), 0.36, 0.2, name='back'))
    for sx in (-1, 1):
        parts.append(tuft((sx * 0.6, -0.2, C.z + 0.4), (sx * 0.8, -0.3, C.z - 0.22), 0.3, 0.18, name='side'))
    bake_item('hair', 'emo', {'tint': parts})


def hair_wolfcut():
    H = M_hair()
    parts = [matl(cap_shell(1.48, 0.42, 0.32, -0.25), H)]
    for i in range(16):                                       # layered, flicked-out ends
        a = math.pi * 2 * i / 16 + 0.1
        if math.sin(a) < -0.55:
            continue                                          # the face
        d = Vector((math.cos(a), math.sin(a), 0))
        parts.append(tuft(C + d * 0.55 + Vector((0, 0.06, 0.25)), C + d * 0.92 + Vector((0, 0.1, -0.5)), 0.36, 0.2, curl=d * 0.12, name='layer'))
    for i in range(7):
        a = math.pi * 2 * i / 7
        d = Vector((math.cos(a), math.sin(a), 0))
        parts.append(tuft(C + Vector((0, 0.08, 0.6)) + d * 0.1, C + Vector((0, 0.08, 0.72)) + d * 0.62, 0.38, 0.22, curl=(0, 0, -0.08), name='top'))
    for i in range(5):
        x = -0.48 + i * 0.24
        parts.append(tuft((x * 0.7, -0.38, C.z + 0.64), (x * 1.1, -0.8, C.z + 0.12), 0.28, 0.16, curl=(0, -0.08, 0.05), name='fringe'))
    bake_item('hair', 'wolfcut', {'tint': parts})


def hair_quiff():
    H = M_hair()
    parts = [matl(cap_shell(1.44, 0.38, 0.42, -0.2, lift=-0.01), H)]
    for i, x in enumerate((-0.42, -0.18, 0.06, 0.3)):         # a swept-up front
        parts.append(tuft((x, -0.2, C.z + 0.62), (x + 0.32, -0.72, C.z + 1.05 - abs(x) * 0.3), 0.46, 0.3, curl=(0.05, 0.12, -0.18), fat=0.5, name='quiff'))
    for sx in (-1, 1):
        parts.append(tuft((sx * 0.3, 0.1, C.z + 0.7), (sx * 0.72, 0.5, C.z + 0.62), 0.5, 0.2, curl=(0, 0.1, -0.15), name='swept'))
    bake_item('hair', 'quiff', {'tint': parts})


def hair_bob():
    H = M_hair()
    o = rounded_box((1.6, 1.58, 1.55), C + Vector((0, 0.04, 0.08)), 0.48, 10, 'bob')
    slice_plane(o, (0, 0, C.z - 0.48), (0, 0, 1))
    cut(o, lambda p: not (p.y < -0.25 and p.z < C.z + 0.45 and abs(p.x) < 0.66))
    warp(o, lambda p: p + Vector((0.04 * math.copysign(1, p.x), 0, 0)) * max(0, (C.z - p.z) * 2))   # flared ends
    solidify(o, 0.09)
    set_uv(o, lambda p: (math.atan2(p.y, p.x) * 2.5, -p.z * 1.3))
    fringe = rounded_box((1.38, 0.16, 0.36), (0, -0.74, C.z + 0.56), 0.07, 6, 'fringe')
    warp(fringe, lambda p: Vector((p.x, p.y + 0.12 * p.x * p.x, p.z - 0.03 * math.cos(p.x * 18))))
    set_uv(fringe, lambda p: (p.x * 3, -p.z * 1.5))
    bake_item('hair', 'bob', {'tint': [matl(o, H), matl(fringe, H)]})


# ================================================================ HATS
# head-pivot space, sitting on short hair (the game lifts a hat over big hair)

BRIM_Z = C.z + 0.44


def crown_shell(r_base, r_top, h, z0, dent=0.0, pinch=0.0, seg=36, rings=6):
    o = cylinder((0, 0, z0 + h / 2), r_base, r_top, h, seg, rings, name='crown')

    def f(p):
        k = (p.z - z0) / h                                    # 0 at the band, 1 at the top
        if k > 0.98:                                          # the top cap: a dent down the middle
            rr = (p.x * p.x + p.y * p.y) / (r_top * r_top)
            p.z -= dent * max(0.0, 1 - rr) * (1 - 0.6 * abs(p.x) / r_top)
        if pinch:
            front = max(0.0, -p.y / r_base)
            p.x *= 1 - pinch * k * k * front
        return p
    warp(o, f)
    return o


def brim(r_in, r_out, z, t=0.05, sy=1.0, shape=lambda x, y: 0.0, seg=48, rings=5):
    bm = bmesh.new()
    rows = []
    for j in range(rings + 1):
        r = r_in + (r_out - r_in) * j / rings
        rows.append([bm.verts.new((r * math.cos(2 * math.pi * i / seg), r * math.sin(2 * math.pi * i / seg) * sy, z)) for i in range(seg)])
    for j in range(rings):
        for i in range(seg):
            bm.faces.new((rows[j][i], rows[j][(i + 1) % seg], rows[j + 1][(i + 1) % seg], rows[j + 1][i]))
    o = obj_from_bm(bm, 'brim')
    warp(o, lambda p: Vector((p.x, p.y, p.z + shape(p.x, p.y))))
    solidify(o, t, 0)
    subsurf(o, 1)
    set_uv(o, lambda p: (p.x * 2, p.y * 2))
    return o


def hat_fedora():
    felt = M_fabric('#d8d8d8', 55, 0.12)
    crown = crown_shell(0.74, 0.62, 0.62, BRIM_Z, dent=0.16, pinch=0.28)
    b = brim(0.7, 1.22, BRIM_Z + 0.02, 0.045, 0.92, lambda x, y: 0.07 * (x / 1.2) ** 2 - 0.08 * max(0, -y / 1.1) ** 2 + 0.04 * max(0, y / 1.1) ** 2)
    band = cylinder((0, 0, BRIM_Z + 0.12), 0.745, 0.73, 0.17, 36, name='band')
    bake_item('hat', 'fedora', {'tint': [matl(crown, felt), matl(b, felt)], 'fixed': [matl(band, M_fabric('#262626', 120, 0.2))]}, widen=1.21)


def hat_cowboy():
    felt = M_fabric('#d9d9d9', 45, 0.16)
    crown = crown_shell(0.74, 0.66, 0.7, BRIM_Z, dent=0.22, pinch=0.2)
    b = brim(0.7, 1.5, BRIM_Z + 0.02, 0.05, 0.9, lambda x, y: 0.5 * max(0, abs(x) - 0.72) ** 1.6 - 0.1 * max(0, -y / 1.3) ** 2)
    band = cylinder((0, 0, BRIM_Z + 0.11), 0.75, 0.735, 0.14, 36, name='band')
    buckle = rounded_box((0.16, 0.05, 0.13), (0, -0.755, BRIM_Z + 0.11), 0.02, 3, 'buckle')
    bake_item('hat', 'cowboy', {'tint': [matl(crown, felt), matl(b, felt)], 'fixed': [matl(band, M_fabric('#5b3a24', 90, 0.25))], 'metal': [matl(buckle, M_metal('#d9b45a'))]}, widen=1.21)


def hat_bucket():
    cloth = M_fabric('#dddddd', 70, 0.1)
    crown = cylinder((0, 0, BRIM_Z + 0.3), 0.8, 0.66, 0.58, 36, 5, name='crown')
    top = ellipsoid((0, 0, BRIM_Z + 0.58), (0.66, 0.66, 0.08), name='top')
    b = brim(0.78, 1.12, BRIM_Z + 0.02, 0.04, 1.0, lambda x, y: -0.36 * ((x * x + y * y) ** 0.5 - 0.78))
    stitches = [torus((0, 0, BRIM_Z - 0.03 - k * 0.04), 0.86 + k * 0.1, 0.012, seg=48, ring=5, name='stitch') for k in range(3)]
    for s in stitches:
        warp(s, lambda p: Vector((p.x, p.y, BRIM_Z + 0.02 - 0.36 * ((p.x * p.x + p.y * p.y) ** 0.5 - 0.78) + 0.03)))
    bake_item('hat', 'bucket', {'tint': [matl(crown, cloth), matl(top, cloth), matl(b, cloth)] + [matl(s, M_fabric('#9a9a9a', 90, 0.1, False)) for s in stitches]}, widen=1.21)


def hat_bunny():
    fur = M_fabric('#ececec', 90, 0.18, False)
    band = torus((0, -0.05, C.z), 0.8, 0.06, arc=math.pi, start=0, rot=(math.pi / 2, 0, 0), name='band')
    ears, inner = [], []
    for sx, flop in ((-1, 0.0), (1, 0.55)):
        base = Vector((sx * 0.32, -0.02, C.z + 0.74))
        tip = base + Vector((sx * 0.22, 0.04, 1.0 - flop * 0.35))
        curl = Vector((sx * flop * 0.9, 0.05, -flop * 0.6))
        ears.append(matl(tuft(base, tip, 0.34, 0.13, curl=curl, fat=-0.1, name='ear'), fur))
        inner.append(matl(tuft(base + Vector((0, -0.055, 0.12)), tip + Vector((0, -0.07, -0.1)), 0.2, 0.05, curl=curl, fat=-0.1, name='inner'), M_plain('#ffb3c7')))
    bake_item('hat', 'bunny', {'tint': [matl(band, M_plain('#dddddd'))] + ears, 'fixed': inner})


def hat_horns():
    hm = M_grad('#5a0f12', '#e0383b', 1.4)
    parts = []
    for sx in (-1, 1):
        parts.append(matl(tube([(sx * 0.32, -0.12, C.z + 0.6, 0.15), (sx * 0.45, -0.14, C.z + 0.86, 0.12), (sx * 0.58, -0.02, C.z + 1.06, 0.08), (sx * 0.56, 0.16, C.z + 1.18, 0.045), (sx * 0.44, 0.3, C.z + 1.2, 0.005)], 'horn', 14, 8), hm))
    bake_item('hat', 'horns', {'metal': parts})


def flower(center, normal, color, r=0.13):
    q = Vector(normal).to_track_quat('Z', 'Y')
    out = []
    for i in range(5):
        a = 2 * math.pi * i / 5
        p = Vector((math.cos(a) * r * 0.75, math.sin(a) * r * 0.75, 0))
        e = ellipsoid((0, 0, 0), (r * 0.62, r * 0.42, r * 0.16), rot=(0, 0, a), seg=10, rings=6, name='petal')
        warp(e, lambda v, p=p: Vector(center) + q @ (v + p + Vector((0, 0, (v + p).length * 0.25))))
        out.append(matl(e, M_fabric(color, 60, 0.1, False)))
    mid = ellipsoid((0, 0, 0), (r * 0.42, r * 0.42, r * 0.3), seg=10, rings=6, name='mid')
    warp(mid, lambda v: Vector(center) + q @ (v + Vector((0, 0, r * 0.12))))
    out.append(matl(mid, M_fabric('#ffcf3a', 120, 0.25, False)))
    return out


def hat_flowers():
    parts = [matl(torus((0, 0, C.z + 0.64), 0.75, 0.05, seg=48, name='vine'), M_fabric('#3f8f3a', 60, 0.2, False))]
    cols = ['#ff8fb5', '#fff3a8', '#ffffff', '#c9a7ff', '#ffb37a', '#ff8fb5', '#9fd8ff']
    for i in range(14):
        a = 2 * math.pi * i / 14
        d = Vector((math.cos(a), math.sin(a), 0))
        if i % 2:
            leaf = tuft(C + Vector((0, 0, 0.64)) + d * 0.76, C + Vector((0, 0, 0.7)) + d * 0.76 + Vector((-d.y, d.x, 0)) * 0.26, 0.15, 0.04, fat=0.2, name='leaf')
            parts.append(matl(leaf, M_fabric('#4fae45', 60, 0.15, False)))
        else:
            parts += flower(C + Vector((0, 0, 0.67)) + d * 0.8, d + Vector((0, 0, 0.8)), cols[i // 2], 0.15)
    bake_item('hat', 'flowers', {'fixed': parts})


def hat_bow():
    satin = M_fabric('#e6e6e6', 30, 0.08, False)
    parts = []
    z, y = C.z + 0.95, 0.12
    for sx in (-1, 1):
        lobe = torus((0, 0, 0), 0.2, 0.11, seg=24, ring=10, name='loop')
        warp(lobe, lambda p, sx=sx: Vector((sx * 0.36 + p.x * 1.7, y + p.z * 1.1, z + p.y * 1.25)))
        parts.append(matl(lobe, satin))
        parts.append(matl(tuft((sx * 0.08, y + 0.02, z - 0.05), (sx * 0.36, y + 0.2, z - 0.55), 0.22, 0.06, curl=(sx * 0.05, 0.05, 0), fat=-0.2, name='tail'), satin))
    parts.append(matl(ellipsoid((0, y, z), (0.15, 0.13, 0.15), name='knot'), satin))
    bake_item('hat', 'bow', {'tint': parts})


def hat_party():
    cone = cylinder((0.0, 0.0, 0), 0.5, 0.02, 1.05, 32, 8, name='cone')
    tilt = Matrix.Rotation(-0.12, 3, 'Y')
    warp(cone, lambda p: tilt @ p + Vector((0.02, 0.05, C.z + 0.7 + 0.52)))
    cone.data.materials.append(M_stripes('#2fb5ff', '#ffe14d', 2.0, 9.0))
    pom = ellipsoid((0, 0, 0), (0.15, 0.15, 0.15), seg=16, rings=10, name='pom')
    warp(pom, lambda p: tilt @ (p + Vector((0, 0, 0.53))) + Vector((0.02, 0.05, C.z + 0.7 + 0.52)))
    bumpy(subsurf(pom, 1), 0.035, 18)
    bake_item('hat', 'party', {'fixed': [cone, matl(pom, M_fabric('#ff4f8a', 120, 0.25, False))]})


def hat_viking():
    dome = ellipsoid((0, 0.02, C.z + 0.42), (0.8, 0.8, 0.62), seg=32, rings=16, name='dome')
    cut(dome, lambda p: p.z > C.z + 0.4)
    solidify(dome, 0.05)
    rim = torus((0, 0.02, C.z + 0.42), 0.8, 0.07, seg=40, name='rim')
    ridge = torus((0, 0.02, C.z + 0.42), 0.68, 0.05, arc=math.pi, rot=(math.pi / 2, 0, math.pi / 2), name='ridge')
    warp(ridge, lambda p: Vector((p.x, p.y * 1.18, (p.z - C.z - 0.42) * 0.92 + C.z + 0.42)))
    rivets = [ellipsoid((math.cos(a) * 0.86, 0.02 + math.sin(a) * 0.86, C.z + 0.43), (0.045,) * 3, seg=8, rings=6, name='rivet') for a in [i * math.pi / 6 for i in range(12)]]
    horns = []
    for sx in (-1, 1):
        horns.append(matl(tube([(sx * 0.7, 0.05, C.z + 0.62, 0.15), (sx * 1.0, 0.05, C.z + 0.78, 0.12), (sx * 1.18, 0.0, C.z + 1.1, 0.07), (sx * 1.15, -0.05, C.z + 1.36, 0.01)], 'horn', 14), M_grad('#d8c9a8', '#fffaf0', 1.4)))
    steel = M_metal('#a8acb4')
    bake_item('hat', 'viking', {'metal': [matl(dome, steel), matl(ridge, M_metal('#b98a3c'))] + [matl(r, M_metal('#b98a3c')) for r in [rim] + rivets], 'fixed': horns}, widen=1.21)


def hat_propeller():
    dome = ellipsoid((0, 0, C.z + 0.42), (0.79, 0.79, 0.58), seg=32, rings=16, name='dome')
    cut(dome, lambda p: p.z > C.z + 0.38)
    solidify(dome, 0.05)
    dome.data.materials.append(M_sectors(['#e74c3c', '#f1c40f', '#2e86de', '#2ecc71']))
    brim_ = brim(0.6, 1.02, C.z + 0.42, 0.04, 1.0, seg=36, rings=3)
    cut(brim_, lambda p: p.y < -0.25)                         # a short visor at the front
    stem = cylinder((0, 0, C.z + 1.06), 0.05, 0.05, 0.16, 12, name='stem')
    hub = ellipsoid((0, 0, C.z + 1.14), (0.08, 0.08, 0.06), name='hub')
    blades = []
    for a in (0.0, math.pi):
        bl = rounded_box((0.6, 0.15, 0.03), (0.34, 0, 0), 0.012, 4, 'blade')
        R = Matrix.Rotation(a + 0.5, 3, 'Z') @ Matrix.Rotation(0.3, 3, 'X')
        warp(bl, lambda p, R=R: R @ p + Vector((0, 0, C.z + 1.15)))
        blades.append(bl)
    bake_item('hat', 'propeller', {'fixed': [dome, matl(brim_, M_fabric('#2e86de', 60, 0.12))], 'metal': [matl(o, M_metal('#e74c3c', 0.1)) for o in [stem, hub] + blades]}, widen=1.21)


def hat_chef():
    cloth = M_fabric('#fbfbfb', 80, 0.06)
    band = cylinder((0, 0, BRIM_Z + 0.2), 0.76, 0.78, 0.4, 48, 4, name='band')
    warp(band, lambda p: p + Vector((p.x, p.y, 0)).normalized() * 0.018 * math.sin(math.atan2(p.y, p.x) * 18) if (p.x or p.y) else p)
    puffs = [ellipsoid((0, 0.02, BRIM_Z + 0.78), (0.72, 0.72, 0.45), seg=24, rings=14, name='puff')]
    for i in range(6):
        a = 2 * math.pi * i / 6
        puffs.append(ellipsoid((math.cos(a) * 0.45, math.sin(a) * 0.45, BRIM_Z + 0.72), (0.4, 0.4, 0.38), name='puff'))
    bake_item('hat', 'chef', {'fixed': [matl(band, cloth)] + [matl(p, cloth) for p in puffs]}, widen=1.21)


def hat_antlers():
    bone = M_grad('#6b4528', '#c79a63', 1.2)
    parts = [matl(torus((0, -0.05, C.z), 0.8, 0.055, arc=math.pi, rot=(math.pi / 2, 0, 0), name='band'), M_plain('#5b3a24'))]
    for sx in (-1, 1):
        parts.append(matl(tube([(sx * 0.42, -0.05, C.z + 0.66, 0.09), (sx * 0.6, 0.0, C.z + 0.95, 0.07), (sx * 0.72, 0.08, C.z + 1.3, 0.05), (sx * 0.68, 0.12, C.z + 1.55, 0.01)], 'beam', 10), bone))
        parts.append(matl(tube([(sx * 0.58, 0.0, C.z + 0.92, 0.05), (sx * 0.42, -0.12, C.z + 1.15, 0.035), (sx * 0.36, -0.18, C.z + 1.3, 0.005)], 'tine', 10), bone))
        parts.append(matl(tube([(sx * 0.7, 0.07, C.z + 1.22, 0.04), (sx * 0.92, 0.0, C.z + 1.38, 0.025), (sx * 1.02, -0.04, C.z + 1.46, 0.005)], 'tine', 10), bone))
    bake_item('hat', 'antlers', {'fixed': parts})


def hat_tiara():
    gold = M_metal('#f2c84b', 0.15)
    band = torus((0, 0, C.z + 0.55), 0.74, 0.04, arc=math.pi * 0.9, start=math.pi * 1.05, seg=36, ring=8, name='band')
    peaks = []
    for i in range(7):
        a = math.pi * 1.1 + math.pi * 0.8 * i / 6
        h = 0.32 if i == 3 else 0.22 if i in (2, 4) else 0.14
        p = Vector((math.cos(a) * 0.75, math.sin(a) * 0.75, C.z + 0.56))
        peaks.append(tube([(p.x, p.y, p.z, 0.045), (p.x * 1.02, p.y * 1.02, p.z + h, 0.008)], 'peak', 8))
    gem = ellipsoid((0, -0.8, C.z + 0.78), (0.09, 0.05, 0.12), seg=8, rings=6, name='gem')
    side = [ellipsoid((sx * 0.43, -0.65, C.z + 0.66), (0.05, 0.03, 0.06), seg=8, rings=6, name='gem') for sx in (-1, 1)]
    bake_item('hat', 'tiara', {'metal': [matl(o, gold) for o in [band] + peaks], 'glow': [matl(gem, M_plain('#ff4fa3'))] + [matl(g, M_plain('#4fd8ff')) for g in side]})


# ================================================================ BACK
# body space: torso 2 wide, 1 deep, centre at height 3; its back face is at +Y 0.5

def back_jetpack():
    tanks, metal, glow = [], [], []
    for sx in (-1, 1):
        tanks.append(cylinder((sx * 0.38, 0.88, 3.15), 0.3, 0.3, 1.3, 28, 3, name='tank'))
        tanks.append(ellipsoid((sx * 0.38, 0.88, 3.8), (0.3, 0.3, 0.2), name='top'))
        metal.append(cylinder((sx * 0.38, 0.88, 2.4), 0.16, 0.24, 0.22, 20, name='nozzle'))
        metal.append(torus((sx * 0.38, 0.88, 3.45), 0.305, 0.03, name='ring'))
        metal.append(torus((sx * 0.38, 0.88, 2.85), 0.305, 0.03, name='ring'))
        glow.append(cylinder((sx * 0.38, 0.88, 2.12), 0.16, 0.02, 0.38, 16, rot=(0, 0, 0), name='flame'))
    metal.append(rounded_box((1.3, 0.16, 1.5), (0, 0.58, 3.1), 0.06, 4, 'plate'))
    bake_item('back', 'jetpack', {'tint': [matl(t, M_fabric('#dddddd', 40, 0.05, False)) for t in tanks], 'metal': [matl(m, M_metal('#8d939c')) for m in metal], 'glow': [matl(g, M_grad('#ffd23f', '#ff5a1f', 2.5, 0.05)) for g in glow]})


def back_sword():
    d = Vector((-0.55, 0, 1.0)).normalized()
    side = Vector((0.0, 1.0, 0.0)).cross(d).normalized()
    base = Vector((0.55, 0.66, 2.05))
    pt = lambda s: base + d * s

    def along(a, b, r1, r2, name):
        return tube([(*pt(a), r1), (*pt(b), r2)], name, 12)
    scab = rounded_box((0.17, 0.11, 1.9), (0, 0, 0), 0.05, 6, 'scabbard')
    R = d.to_track_quat('Z', 'Y').to_matrix()
    warp(scab, lambda p: R @ p + pt(0.95))
    set_uv(scab, lambda p: (p.x * 3, p.z * 2))
    tip = rounded_box((0.17, 0.11, 0.12), (0, 0, 0), 0.05, 4, 'chape')
    warp(tip, lambda p: R @ p + pt(0.02))
    guard = cylinder((0, 0, 0), 0.2, 0.2, 0.05, 24, name='guard')
    warp(guard, lambda p: R @ p + pt(1.93))
    hilt = along(1.95, 2.6, 0.065, 0.06, 'hilt')
    pommel = ellipsoid(pt(2.63), (0.08, 0.08, 0.06), name='pommel')
    wraps = [torus((0, 0, 0), 0.068, 0.018, seg=16, ring=6, name='wrap') for _ in range(6)]
    for k, w in enumerate(wraps):
        warp(w, lambda p, k=k: R @ (Matrix.Rotation(0.5 if k % 2 else -0.5, 3, 'X') @ p) + pt(2.02 + k * 0.1))
    strap = tube([(0.95, 0.52, 2.0, 0.05), (0.1, 0.56, 3.0, 0.05), (-0.8, 0.52, 4.0, 0.05)], 'strap', 8)
    bake_item('back', 'sword', {'tint': [matl(scab, M_fabric('#e0e0e0', 30, 0.06, False))],
                                'fixed': [matl(hilt, M_fabric('#1d1d24', 160, 0.3)), matl(strap, M_fabric('#4a3324', 80, 0.2))] + [matl(w, M_fabric('#d8d8e8', 120, 0.1, False)) for w in wraps],
                                'metal': [matl(o, M_metal('#e0b24a')) for o in (guard, pommel, tip)]})


def back_teddy():
    fur = M_fabric('#e2e2e2', 110, 0.22, False)
    body = ellipsoid((0, 0.88, 2.85), (0.55, 0.36, 0.62), seg=24, rings=14, name='body')
    head = ellipsoid((0, 0.92, 3.68), (0.46, 0.36, 0.4), seg=24, rings=14, name='head')
    ears = [ellipsoid((sx * 0.36, 0.95, 4.0), (0.15, 0.08, 0.15), name='ear') for sx in (-1, 1)]
    limbs = [ellipsoid((sx * 0.5, 0.95, 3.05), (0.15, 0.14, 0.3), rot=(0, sx * 0.6, 0), name='arm') for sx in (-1, 1)]
    limbs += [ellipsoid((sx * 0.3, 0.98, 2.28), (0.17, 0.17, 0.2), name='leg') for sx in (-1, 1)]
    for o in [body, head] + ears + limbs:
        bumpy(o, 0.015, 20)
    muzzle = ellipsoid((0, 1.24, 3.6), (0.17, 0.1, 0.12), name='muzzle')
    belly = ellipsoid((0, 1.17, 2.8), (0.33, 0.12, 0.4), name='belly')
    inner = [ellipsoid((sx * 0.36, 1.02, 4.0), (0.09, 0.03, 0.09), name='inner') for sx in (-1, 1)]
    eyes = [ellipsoid((sx * 0.17, 1.24, 3.78), (0.055, 0.04, 0.065), name='eye') for sx in (-1, 1)]
    nose = ellipsoid((0, 1.34, 3.64), (0.06, 0.03, 0.04), name='nose')
    straps = [tube([(sx * 0.62, 0.5, 4.0, 0.05), (sx * 0.62, 0.5, 3.2, 0.05), (sx * 0.55, 0.52, 2.4, 0.05)], 'strap', 8) for sx in (-1, 1)]
    bake_item('back', 'teddy', {'tint': [matl(o, fur) for o in [body, head] + ears + limbs],
                                'fixed': [matl(o, M_fabric('#f3e2c7', 110, 0.12, False)) for o in [muzzle, belly] + inner] + [matl(o, M_plain('#1a1a1a')) for o in eyes + [nose]] + [matl(s, M_fabric('#3b3b44', 80, 0.15)) for s in straps]})


BUILD = [hair_fluffy, hair_ponytail, hair_spacebuns, hair_wavy, hair_afro, hair_braids, hair_emo, hair_wolfcut, hair_quiff, hair_bob,
         hat_fedora, hat_cowboy, hat_bucket, hat_bunny, hat_horns, hat_flowers, hat_bow, hat_party, hat_viking, hat_propeller, hat_chef, hat_antlers, hat_tiara,
         back_jetpack, back_sword, back_teddy]

def preview():
    """PREVIEW=1: a contact sheet per category (Cycles), each item on a stand-in avatar with sample colours"""
    tints = ['#6b3f1f', '#e6be8a', '#1b1b1b', '#c0392b', '#ff6fae', '#3498db', '#9b59b6', '#f5e6a8', '#2ecc71', '#a0522d']
    skin = bpy.data.materials.new('skin'); skin.diffuse_color = (*_rgb('#f5cd9f'), 1)
    skin.use_nodes = True; skin.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*_rgb('#f5cd9f'), 1)
    shirt = bpy.data.materials.new('shirt'); shirt.use_nodes = True; shirt.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*_rgb('#34495e'), 1)
    sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 3.5
    so = link(bpy.data.objects.new('sun', sun)); so.rotation_euler = (math.radians(50), 0, math.radians(-30))
    world.use_nodes = True; world.node_tree.nodes['Background'].inputs[0].default_value = (0.75, 0.8, 0.9, 1); world.node_tree.nodes['Background'].inputs[1].default_value = 0.9
    for cat, objs in EXPORT.items():
        items = {}
        for o in objs:
            items.setdefault(o.name.split('__')[0], []).append(o)
        cols = 5
        tmp = []
        ref_space(cat == 'back')
        for k, (iid, parts) in enumerate(items.items()):
            off = Vector(((k % cols) * 3.2, 0, -(k // cols) * (4.6 if cat == 'back' else 3.6)))
            for o in ref.objects:
                d = o.copy(); link(d); tmp.append(d); d.hide_render = False
                d.location = o.location + off
                d.data = o.data.copy(); matl(d, skin if 'head' in o.name else shirt)
            for o in parts:
                o.hide_render = False
                o.location = off
                if o.name.endswith('__tint'):
                    m = o.data.materials[0].copy(); o.data.materials[0] = m
                    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (1, 1, 1, 1)
                    mix = m.node_tree.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'; mix.inputs['Factor'].default_value = 1
                    tn = [n for n in m.node_tree.nodes if n.type == 'TEX_IMAGE'][0]
                    m.node_tree.links.new(tn.outputs[0], mix.inputs[6]); mix.inputs[7].default_value = (*_rgb(tints[k % len(tints)]), 1)
                    m.node_tree.links.new(mix.outputs[2], m.node_tree.nodes['Principled BSDF'].inputs['Base Color'])
        rows = (len(items) + cols - 1) // cols
        cam = bpy.data.cameras.new('cam'); cam.type = 'ORTHO'
        h = 4.6 if cat == 'back' else 3.6
        cam.ortho_scale = max(cols * 3.2, rows * h) + 0.4
        co = link(bpy.data.objects.new('cam', cam)); tmp.append(co)
        yaw = math.radians(160 if cat == 'back' else 25)
        mid = Vector(((cols - 1) * 3.2 / 2, 0, -(rows - 1) * h / 2 + (3.2 if cat == 'back' else 0.9)))
        co.location = mid + Vector((math.sin(yaw) * 30, -math.cos(yaw) * 30, 6))
        co.rotation_euler = (math.radians(90 - 11), 0, yaw)
        scene.camera = co
        scene.render.resolution_x = 1400; scene.render.resolution_y = int(1400 * rows * h / (cols * 3.2)) + 60
        scene.cycles.samples = 48
        scene.render.filepath = os.path.join(TMP, f'preview_{cat}.png')
        bpy.ops.render.render(write_still=True)
        print('preview', scene.render.filepath)
        for d in tmp:
            bpy.data.objects.remove(d)
        for o in objs:
            o.location = (0, 0, 0); o.hide_render = True


for fn in BUILD:
    print(fn.__name__)
    fn()
if os.environ.get('PREVIEW'):
    preview()
else:
    export()
