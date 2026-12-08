# Shared pieces for the accessory scripts: the scene, shape helpers, "painted" materials, baking and export.
#
# Coordinates are the avatar's (Blender: Z up, the face looks down -Y, which glTF turns into three's +Z):
#   head space (hair, hats, face items): the head is a 1.3 rounded cube (radius 0.3) centred at C = (0, 0, 0.68)
#   body space (neck, shoulder, back items): torso 2 x 1 x 2 centred at height 3 (its back at +Y 0.5),
#       arms 1 x 1 x 2 at x = +-1.5 hanging from height 4, the head pivot at height 4
#
# Every item is a dict of groups -> objects. bake_item() joins each group, UV-unwraps it (Smart UV Project), bakes
# its procedural material (times a per-vertex "paint" colour) and ambient occlusion into one texture and keeps it
# for export. The groups (models.ts reads them from the mesh names "<id>__<group>"):
#   tint   greyscale, multiplied by the player's colour, matte
#   gloss  greyscale, multiplied by the player's colour, shiny (hair)
#   fixed  full colour, matte
#   metal  full colour, shiny
#   glow   full colour, glowing

import math
import os
import random
import sys

import bpy  # first: it provides bmesh and mathutils
import bmesh
from mathutils import Matrix, Vector, noise

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'public', 'avatar')
TMP = os.environ.get('WT_TMP') or os.path.join(os.environ.get('TEMP') or os.environ.get('TMPDIR') or '/tmp', 'wt_accessories')
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ONLY = {a for a in ARGS if not a.startswith('-')}
os.makedirs(OUT, exist_ok=True)
os.makedirs(TMP, exist_ok=True)

C = Vector((0, 0, 0.68))          # head centre (head space)
HEAD = 1.3
HEAD_R = 0.3
NECK_Z = 4.0                      # top of the torso / head pivot (body space)

# ---------------------------------------------------------------- scene

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 16
scene.render.bake.margin = 8
world = bpy.data.worlds.new('world')
scene.world = world
world.light_settings.distance = 0.5


def link(o, coll=None):
    (coll or scene.collection).objects.link(o)
    return o


def obj_from_bm(bm, name):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return link(bpy.data.objects.new(name, me))


def rot3(r):
    return Matrix.Rotation(r[2], 3, 'Z') @ Matrix.Rotation(r[1], 3, 'Y') @ Matrix.Rotation(r[0], 3, 'X')


def smooth(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t


# ---------------------------------------------------------------- per-vertex paint (multiplied into every material)

def paint(o, fn):
    """set the 'paint' colour of every vertex: fn(co) -> grey or (r, g, b), linear"""
    me = o.data
    at = me.color_attributes.get('paint') or me.color_attributes.new('paint', 'FLOAT_COLOR', 'POINT')
    for v in me.vertices:
        c = fn(v.co)
        if isinstance(c, (int, float)):
            c = (c, c, c)
        at.data[v.index].color = (*c, 1.0)
    return o


def ensure_paint(o):
    if not o.data.color_attributes.get('paint'):
        paint(o, lambda p: 1.0)
    return o


# ---------------------------------------------------------------- shapes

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


def warp(o, fn):
    """move every vertex: fn(Vector) -> Vector"""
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
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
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


def slice_plane(o, co, no, fill=False):
    """cut the mesh along a plane, keeping the side the normal points to"""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=Vector(co), plane_no=Vector(no).normalized(), clear_inner=True)
    if fill:
        edges = [e for e in res['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
        bmesh.ops.holes_fill(bm, edges=edges)
    bm.to_mesh(o.data)
    bm.free()
    return o


def set_uv(o, fn, name='strand'):
    """the 'strand' coordinates the procedural shaders read (fn(co) -> (u, v))"""
    me = o.data
    uv = me.uv_layers.get(name) or me.uv_layers.new(name=name)
    for loop in me.loops:
        uv.data[loop.index].uv = fn(me.vertices[loop.vertex_index].co)
    return o


def matl(o, m):
    o.data.materials.clear()
    o.data.materials.append(m)
    return o


def ellipsoid(center, radii, rot=(0, 0, 0), seg=16, rings=10, name='blob'):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)
    R = rot3(rot)
    for v in bm.verts:
        v.co = Vector(center) + R @ Vector((v.co.x * radii[0], v.co.y * radii[1], v.co.z * radii[2]))
    o = obj_from_bm(bm, name)
    set_uv(o, lambda p: (p.x * 3 + p.y, p.z * 3))
    return o


def cylinder(center, r1, r2, h, seg=28, rings=1, rot=(0, 0, 0), name='cyl', cap=True):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=seg, radius1=r1, radius2=r2, depth=h)
    if rings > 1:
        side = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > 1e-6]
        bmesh.ops.subdivide_edges(bm, edges=side, cuts=rings - 1)
    R = rot3(rot)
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
    M = rot3(rot)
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


def tube_pts(points, name='tube', seg=12, res=6, uv_scale=1.0):
    """a tapered tube through (x, y, z, radius) points (a bevelled curve); strand v runs along it, 0 to 1"""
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
    total = sum(seglen) or 1.0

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

    set_uv(o, lambda p: (math.atan2(p.x, p.z) * 0.3 + p.y, along(p) * uv_scale))
    return o


def bumpy(o, amt, scale=6.0, seed=0.0):
    """lumps along the normals"""
    me = o.data
    me.update()
    for v in me.vertices:
        n = noise.noise(v.co * scale + Vector((seed, seed * 2, seed * 3)))
        v.co = v.co + v.normal * n * amt
    me.update()
    return o


def catmull(pts, res):
    """points through a Catmull-Rom spline, `res` per span"""
    pts = [Vector(p) for p in pts]
    if len(pts) == 2:
        return [pts[0].lerp(pts[1], i / res) for i in range(res + 1)]
    ext = [pts[0] * 2 - pts[1]] + pts + [pts[-1] * 2 - pts[-2]]
    out = []
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        for k in range(res):
            t = k / res
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(pts[-1])
    return out


def sweep(pts, prof, res=4, seg=8, up=None, center=None, tip=True, root_cap=True, uoff=0.0, name='sweep', twist=0.0):
    """
    a tube along a spline whose cross-section prof(t, a) -> (x, y) is given in the frame (side, out): `out` points
    away from `center` (or along `up`). strand UV = (around + uoff, t); returns the object and its rings' (t, a).
    """
    path = catmull(pts, res)
    n = len(path)
    L = [0.0]
    for i in range(1, n):
        L.append(L[-1] + (path[i] - path[i - 1]).length)
    total = L[-1] or 1.0
    bm = bmesh.new()
    rings = []
    meta = {}
    prev_out = None
    last = n - 1 if tip else n
    for i in range(last):
        p = path[i]
        T = (path[min(i + 1, n - 1)] - path[max(i - 1, 0)]).normalized()
        if up is not None:
            o_ = Vector(up)
        elif center is not None:
            o_ = p - Vector(center)
        else:
            o_ = prev_out or Vector((0, 0, 1))
        o_ = o_ - T * o_.dot(T)
        if o_.length < 1e-6:
            o_ = prev_out or T.orthogonal()
        o_.normalize()
        if prev_out is not None and o_.dot(prev_out) < 0.2:
            o_ = (o_ + prev_out * 2).normalized()
        prev_out = o_
        t = L[i] / total
        if twist:
            q = Matrix.Rotation(twist * t, 3, T)
            o_ = q @ o_
        s = T.cross(o_).normalized()
        ring = []
        for k in range(seg):
            a = 2 * math.pi * k / seg
            x, y = prof(t, a)
            v = bm.verts.new(p + s * x + o_ * y)
            meta[len(meta)] = (t, a, k / seg)
            ring.append(v)
        rings.append(ring)
    for i in range(len(rings) - 1):
        a, b = rings[i], rings[i + 1]
        for k in range(seg):
            bm.faces.new((a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]))
    if tip:
        tv = bm.verts.new(path[-1])
        meta[len(meta)] = (1.0, 0.0, 0.5)
        for k in range(seg):
            bm.faces.new((rings[-1][k], rings[-1][(k + 1) % seg], tv))
    else:
        bm.faces.new(rings[-1])
    if root_cap:
        bm.faces.new(rings[0][::-1])
    o = obj_from_bm(bm, name)
    me = o.data
    tl = [meta[i] for i in range(len(me.vertices))]
    uv = me.uv_layers.new(name='strand')
    for loop in me.loops:
        t, a, u = tl[loop.vertex_index]
        uv.data[loop.index].uv = (u + uoff, t * total)
    return o, tl


# ---------------------------------------------------------------- the head and hair locks

def head_sdf(p):
    q = Vector((abs(p.x - C.x), abs(p.y - C.y), abs(p.z - C.z))) - Vector((HEAD / 2 - HEAD_R,) * 3)
    mx = Vector((max(q.x, 0), max(q.y, 0), max(q.z, 0)))
    return mx.length + min(max(q.x, q.y, q.z), 0) - HEAD_R


def head_normal(p):
    e = 1e-3
    return Vector((head_sdf(p + Vector((e, 0, 0))) - head_sdf(p - Vector((e, 0, 0))),
                   head_sdf(p + Vector((0, e, 0))) - head_sdf(p - Vector((0, e, 0))),
                   head_sdf(p + Vector((0, 0, e))) - head_sdf(p - Vector((0, 0, e))))).normalized()


def dirv(az, el):
    """a direction from the head centre: az 0 = the face (-Y), +90 = the avatar's left (+X), 180 = the back; el up"""
    az, el = math.radians(az), math.radians(el)
    return Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))


def on_head(az, el, off=0.0):
    """the point on the head's surface in direction (az, el), pushed `off` out along the surface normal"""
    return on_dir(dirv(az, el), off)


def arc(a, b, n=4, off0=0.06, off1=0.1, ext=()):
    """
    a path over the scalp from direction a to direction b (each (az, el) or a vector; the shorter way round),
    `off` easing from off0 to off1 above the surface, then the free points `ext`
    """
    da = dirv(*a) if isinstance(a, tuple) else Vector(a).normalized()
    db = dirv(*b) if isinstance(b, tuple) else Vector(b).normalized()
    pts = []
    for i in range(n):
        t = i / (n - 1)
        d = da.slerp(db, t) if da.dot(db) > -0.999 else da.lerp(db, t)
        pts.append(on_dir(d, lerp(off0, off1, t)))
    return pts + [Vector(p) for p in ext]


def on_dir(d, off=0.0):
    d = Vector(d).normalized()
    lo, hi = 0.0, 2.0
    for _ in range(30):
        m = (lo + hi) / 2
        if head_sdf(C + d * m) < 0:
            lo = m
        else:
            hi = m
    p = C + d * lo
    return p + head_normal(p) * off


def lock(path, w, th=None, res=3, seg=8, root=0.85, sharp=1.8, belly=0.35, flat=0.45, center=None, up=None, shade=1.0, name='lock', twist=0.0):
    """
    a chunky hair clump along `path`: as wide as `w` (a number or fn(t)), `th` thick, blunt at the root and drawn to a
    point at the tip, flatter underneath (towards the head). Painted: darker at the root and on its sides and
    underside, a little random per lock.
    """
    th = th if th is not None else (w * 0.42 if not callable(w) else 0.12)
    W = w if callable(w) else (lambda t: w)
    Th = th if callable(th) else (lambda t: th)

    def taper(t):
        return (root + (1 - root) * smooth(0, 0.25, t)) * (1 + belly * math.sin(math.pi * min(1, t * 1.4))) * (1 - t ** sharp) ** 0.75

    def prof(t, a):
        k = taper(t)
        c, s = math.cos(a), math.sin(a)
        y = s * Th(t) * k * (1 if s >= 0 else flat)
        y += Th(t) * k * 0.28 * (1 - abs(c)) ** 3 * (1 if s >= 0 else 0)      # a soft ridge down the middle
        return c * W(t) * k, y
    o, tl = sweep(path, prof, res, seg, center=center if center is not None else (None if up is not None else C), up=up, name=name, twist=twist)
    r = random.uniform(0.9, 1.06) * shade
    paint(o, lambda p: 1.0)
    at = o.data.color_attributes['paint']
    for i, (t, a, u) in enumerate(tl):
        side = abs(math.cos(a))
        g = 0.74 + 0.26 * smooth(0.0, 0.45, t)
        g *= 1 - 0.3 * side ** 5
        if math.sin(a) < -0.2:
            g *= 0.72
        g = min(1.0, g * r)
        at.data[i].color = (g, g, g, 1)
    return o


def el_at(az, h, off=0.0):
    """the elevation at which the scalp (pushed out by off) is `h` over the head centre, looking towards az"""
    lo, hi = -85.0, 89.0
    for _ in range(30):
        m = (lo + hi) / 2
        if on_head(az, m, off).z - C.z < h:
            lo = m
        else:
            hi = m
    return (lo + hi) / 2


def hairline(front=0.36, side=0.1, back=-0.3, ear=True, part=None):
    """a hairline: height over the head centre by azimuth"""
    def line(az):
        a = abs(((az + 180) % 360) - 180)
        if a < 60:
            h = lerp(front, side, smooth(25, 60, a))
        elif a < 120:
            h = side + (0.1 * smooth(78, 92, a) * smooth(112, 98, a) if ear else 0)
        else:
            h = lerp(side, back, smooth(120, 165, a))
        return h
    return line


def hair_cap(front=0.36, side=0.1, back=-0.3, off=0.045, t=0.06, name='cap', ear=True, line=None, seg=56, rows=10):
    """the base layer hugging the scalp down to a smooth hairline (heights over the head centre: front, sides, back)"""
    line = line or hairline(front, side, back, ear)
    import bmesh as _bm
    bm = _bm.new()
    grid = []
    for i in range(seg):
        az = 360 * i / seg
        e0 = el_at(az, line(az), off)
        grid.append([bm.verts.new(on_head(az, lerp(e0, 89.0, (j / rows) ** 0.9), off)) for j in range(rows)])
    pole = bm.verts.new(on_head(0, 90, off))
    for i in range(seg):
        a, b = grid[i], grid[(i + 1) % seg]
        for j in range(rows - 1):
            bm.faces.new((a[j], b[j], b[j + 1], a[j + 1]))
        bm.faces.new((a[-1], b[-1], pole))
    o = obj_from_bm(bm, name)
    solidify(o, t)
    paint(o, lambda p: 0.66 + 0.18 * smooth(C.z + 0.1, C.z + 0.65, p.z))
    set_uv(o, lambda p: (math.atan2(p.x, -p.y) * 2.0, (p.z - C.z) * 1.5 + 0.5))
    return o


def strap(az0, az1, h, w=0.08, th=0.03, off=0.02, n=32, tilt=0.0, name='strap', round_=False):
    """
    a band hugging the head from az0 to az1 (degrees, either way round) at height h over the head centre (plus
    tilt * sin(az): a slanted band); w tall, th thick, off clear of the skin. strand UV: (across, along)
    """
    pts = []
    for i in range(n + 1):
        az = lerp(az0, az1, i / n)
        hh = h + tilt * math.sin(math.radians(az))
        pts.append(on_head(az, el_at(az, hh, off), off + th * 0.5))
    if round_:
        prof = lambda t, a: (math.cos(a) * w, math.sin(a) * th)
    else:
        prof = lambda t, a: (max(-1, min(1, math.cos(a) * 1.4)) * w, max(-1, min(1, math.sin(a) * 1.4)) * th * 0.5)
    o, _ = sweep(pts, prof, 1, 8, center=C, tip=False, name=name)
    return o


# ---------------------------------------------------------------- materials (procedural, baked)

def _rgb(c):
    if isinstance(c, (int, float)):
        return (c, c, c)
    if isinstance(c, str):
        c = c.lstrip('#')
        return tuple((int(c[i:i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4))
    return c


def _scale(c, k):
    return tuple(min(1.0, x * k) for x in _rgb(c))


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


def _math(nt, op, a, b=None, c=None):
    m = nt.nodes.new('ShaderNodeMath')
    m.operation = op
    for i, x in enumerate((a, b, c)):
        if x is None:
            continue
        if isinstance(x, (int, float)):
            m.inputs[i].default_value = x
        else:
            nt.links.new(x, m.inputs[i])
    return m.outputs[0]


def _sep(nt, vec):
    s = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(vec, s.inputs[0])
    return s.outputs


def new_mat(name, color_fn):
    """a material whose base colour is color_fn(node tree) times the vertex 'paint'"""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(bsdf.outputs[0], out.inputs[0])
    at = nt.nodes.new('ShaderNodeAttribute')
    at.attribute_name = 'paint'
    nt.links.new(_mix(nt, color_fn(nt), at.outputs['Color']), bsdf.inputs['Base Color'])
    return m


_mats = {}


def cached(key, make):
    if key not in _mats:
        _mats[key] = make()
    return _mats[key]


def M_hair(band=0.55, lines=1.0, ring=0.45):
    """
    painted hair (greyscale, tinted in game): thin dark strand lines along each clump, a broken highlight band
    round the head at height `band` over the head centre (the "angel ring"), on top of the per-vertex paint
    """
    def make():
        def f(nt):
            st = _coords(nt, 'strand', (1, 1, 1))
            sx = _sep(nt, st)
            # strand lines: noise stretched along the lock
            n1 = _noise(nt, _coords(nt, 'strand', (26, 1.6, 1)), 1.0, 3, 0.55)
            ln = _ramp(nt, n1, [(0.33, 0.7 + 0.3 * (1 - lines)), (0.45, 1.0)])
            n2 = _noise(nt, _coords(nt, 'strand', (9, 0.7, 1)), 1.0, 2, 0.5)
            clump = _ramp(nt, n2, [(0.3, 0.9), (0.7, 1.0)])
            base = _mix(nt, ln, clump)
            # the highlight band, broken up by streaks
            geo = nt.nodes.new('ShaderNodeNewGeometry')
            pz = _sep(nt, geo.outputs['Position'])[2]
            nz = _sep(nt, geo.outputs['Normal'])[2]
            d = _math(nt, 'DIVIDE', _math(nt, 'SUBTRACT', pz, C.z + band), 0.075)
            g = _math(nt, 'EXPONENT', _math(nt, 'MULTIPLY', _math(nt, 'MULTIPLY', d, d), -1.0))
            facing = _math(nt, 'MULTIPLY_ADD', nz, 0.7, 0.55)
            facing = _math(nt, 'MINIMUM', _math(nt, 'MAXIMUM', facing, 0.0), 1.0)
            streak = _ramp(nt, _noise(nt, _coords(nt, 'strand', (14, 0.5, 1)), 1.0, 2, 0.5), [(0.35, 0.0), (0.6, 1.0)])
            hl = _math(nt, 'MULTIPLY', _math(nt, 'MULTIPLY', g, facing), streak)
            hl = _math(nt, 'MULTIPLY', hl, ring)
            add = nt.nodes.new('ShaderNodeCombineColor')
            for i in range(3):
                nt.links.new(hl, add.inputs[i])
            return _mix(nt, base, add.outputs[0], 'ADD')
        return new_mat('hair', f)
    return cached(('hair', band, lines, ring), make)


def M_fabric(color, scale=60.0, amt=0.14, weave=True):
    """felt and cloth: a fine fibre noise and a faint weave"""
    def make():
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
        return new_mat('fabric', f)
    return cached(('fab', str(color), scale, amt, weave), make)


def M_plain(color):
    return M_fabric(color, 90, 0.04, False)


def M_knit(color, rows=26.0, axis='Z'):
    """knitted rib (beanies, scarves): vertical V-stitches"""
    def make():
        def f(nt):
            c = _rgb(color)
            w = nt.nodes.new('ShaderNodeTexWave')
            w.wave_type = 'BANDS'
            w.bands_direction = 'X'
            w.inputs['Scale'].default_value = rows
            w.inputs['Distortion'].default_value = 1.5
            w.inputs['Detail'].default_value = 1
            nt.links.new(_coords(nt, 'strand'), w.inputs['Vector'])
            rib = _ramp(nt, w.outputs['Fac'], [(0.15, _scale(c, 0.72)), (0.5, c), (0.85, _scale(c, 0.72))])
            fib = _ramp(nt, _noise(nt, _coords(nt), 90, 4), [(0.3, 0.9), (0.7, 1.0)])
            return _mix(nt, rib, fib)
        return new_mat('knit', f)
    return cached(('knit', str(color), rows), make)


def M_grad(c1, c2, scale=1.0, streak=0.1):
    """a colour gradient along the strand v (horns, feathers), with lengthwise streaks"""
    def make():
        def f(nt):
            sep = _sep(nt, _coords(nt, 'strand', (1, scale, 1)))
            g = _ramp(nt, sep[1], [(0.0, c1), (1.0, c2)])
            s = _ramp(nt, _noise(nt, _coords(nt, 'strand', (30, 1.5, 1)), 1.0, 4), [(0.3, 1 - streak), (0.7, 1.0)])
            return _mix(nt, g, s)
        return new_mat('grad', f)
    return cached(('grad', str(c1), str(c2), scale, streak), make)


def M_zgrad(c1, c2, z0, z1):
    """a gradient by height (feathers fading, glowing tips)"""
    def make():
        def f(nt):
            geo = nt.nodes.new('ShaderNodeNewGeometry')
            pz = _sep(nt, geo.outputs['Position'])[2]
            t = _math(nt, 'DIVIDE', _math(nt, 'SUBTRACT', pz, z0), z1 - z0)
            return _ramp(nt, t, [(0.0, c1), (1.0, c2)])
        return new_mat('zgrad', f)
    return cached(('zgrad', str(c1), str(c2), z0, z1), make)


def M_metal(color, amt=0.18):
    """brushed metal with a soft top-lit sheen baked in"""
    def make():
        def f(nt):
            c = _rgb(color)
            br = _ramp(nt, _noise(nt, _coords(nt, 'Object', (40, 40, 3)), 2.0, 6, 0.7), [(0.3, _scale(c, 1 - amt)), (0.7, _scale(c, 1 + amt * 0.5))])
            nz = _sep(nt, _coords(nt, 'Normal'))[2]
            sheen = _ramp(nt, nz, [(-0.5, 0.7), (0.6, 1.0), (1.0, 1.2)])
            return _mix(nt, br, sheen)
        return new_mat('metal', f)
    return cached(('metal', str(color), amt), make)


def M_stripes(c1, c2, scale=8.0, axis=1, sharp=True):
    """stripes across a strand coordinate (scarves, ribbons)"""
    def make():
        def f(nt):
            v = _sep(nt, _coords(nt, 'strand'))[axis]
            fr = _math(nt, 'FRACT', _math(nt, 'MULTIPLY', v, scale))
            st = _ramp(nt, fr, [(0.0, c1), (0.5, c2)], 'CONSTANT' if sharp else 'LINEAR')
            fib = _ramp(nt, _noise(nt, _coords(nt), 80, 4), [(0.3, 0.9), (0.7, 1.0)])
            return _mix(nt, st, fib)
        return new_mat('stripes', f)
    return cached(('stripe', str(c1), str(c2), scale, axis, sharp), make)


def M_dots(c1, c2, scale=10.0, size=0.25):
    """polka dots (bows, bandanas, mushrooms)"""
    def make():
        def f(nt):
            v = nt.nodes.new('ShaderNodeTexVoronoi')
            v.inputs['Scale'].default_value = scale
            v.inputs['Randomness'].default_value = 0.0
            nt.links.new(_coords(nt), v.inputs['Vector'])
            return _ramp(nt, v.outputs['Distance'], [(size, c2), (size + 0.03, c1)], 'LINEAR')
        return new_mat('dots', f)
    return cached(('dots', str(c1), str(c2), scale, size), make)


def M_straw(color='#e8c77a'):
    """woven straw: crossing bands"""
    def make():
        def f(nt):
            c = _rgb(color)
            w1 = nt.nodes.new('ShaderNodeTexWave'); w1.wave_type = 'BANDS'; w1.bands_direction = 'X'
            w1.inputs['Scale'].default_value = 30
            nt.links.new(_coords(nt, 'strand'), w1.inputs['Vector'])
            w2 = nt.nodes.new('ShaderNodeTexWave'); w2.wave_type = 'BANDS'; w2.bands_direction = 'Y'
            w2.inputs['Scale'].default_value = 30
            nt.links.new(_coords(nt, 'strand'), w2.inputs['Vector'])
            a = _ramp(nt, w1.outputs['Fac'], [(0.0, _scale(c, 0.75)), (1.0, c)])
            b = _ramp(nt, w2.outputs['Fac'], [(0.0, 0.85), (1.0, 1.0)])
            return _mix(nt, a, b)
        return new_mat('straw', f)
    return cached(('straw', color), make)


# ---------------------------------------------------------------- stand-in avatar (occludes the AO bake; never exported)

ref = bpy.data.collections.new('ref')
scene.collection.children.link(ref)
for _o in (rounded_box((HEAD,) * 3, C, HEAD_R, 8, 'ref_head'),
           rounded_box((2, 1, 2), (0, 0, -1), 0.1, 4, 'ref_torso'),
           rounded_box((1, 1, 2), (1.5, 0, -1), 0.1, 4, 'ref_armL'),
           rounded_box((1, 1, 2), (-1.5, 0, -1), 0.1, 4, 'ref_armR')):
    scene.collection.objects.unlink(_o)
    ref.objects.link(_o)

HEAD_CATS = ('hair', 'hat', 'face')


def ref_space(cat):
    """head space puts the head pivot at 0; body space puts it at height 4"""
    dz = 0.0 if cat in HEAD_CATS else 4.0
    for o in ref.objects:
        o.location = (0, 0, dz)


# ---------------------------------------------------------------- bake and export

EXPORT = {}                       # category -> [objects]
GROUP_LOOK = {'tint': (0.75, 0.0), 'gloss': (0.42, 0.0), 'fixed': (0.6, 0.0), 'metal': (0.3, 0.6), 'glow': (0.4, 0.0)}
BUDGET = {'hair': 2400, 'hat': 1500, 'face': 900, 'neck': 1000, 'shoulder': 1500, 'back': 1800}
ITEMS = []                        # (cat, id, fn)


def item(cat, iid):
    def deco(fn):
        ITEMS.append((cat, iid, fn))
        return fn
    return deco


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


def bake_item(cat, iid, groups, size=None):
    """join each group's parts, unwrap, bake colour x AO into one texture, swap in the final textured material"""
    ao = groups.pop('ao', 1.0)                           # how much ambient occlusion darkens (layered feathers want less)
    ref_space(cat)
    done = []
    total = sum(len(x.data.polygons) for objs in groups.values() for x in objs)
    budget = BUDGET[cat]
    for g, objs in groups.items():
        if not objs:
            continue
        first = next((x.data.materials[0] for x in objs if len(x.data.materials) and x.data.materials[0]), None)
        for x in objs:
            if not len(x.data.materials) or x.data.materials[0] is None:
                matl(x, first)
            ensure_paint(x)
            if 'strand' not in x.data.uv_layers:
                set_uv(x, lambda p: (p.x * 3 + p.y, p.z * 3))
            for name in [u.name for u in x.data.uv_layers if u.name != 'strand']:
                x.data.uv_layers.remove(x.data.uv_layers[name])
        o = join(objs, f'{iid}__{g}')
        me = o.data
        share = max(300, int(budget * len(me.polygons) / max(1, total)))
        if len(me.polygons) > share:                           # keep each part light for the web
            mod(o, 'DECIMATE', ratio=share / len(me.polygons), use_collapse_triangulate=False)
            apply_mods(o)
            me = o.data
        for p in me.polygons:
            p.use_smooth = True
        bpy.context.view_layer.objects.active = o
        for x in bpy.context.selected_objects:
            x.select_set(False)
        o.select_set(True)
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(55))
        bake_uv = me.uv_layers.new(name='bake')
        me.uv_layers.active = bake_uv
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.012, scale_to_bounds=True)
        bpy.ops.object.mode_set(mode='OBJECT')
        s = size or (512 if g in ('gloss', 'tint') and cat == 'hair' else 256 if len(me.polygons) < 500 else 512)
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
            scene.cycles.samples = 4 if kind == 'DIFFUSE' else 48
            if kind == 'DIFFUSE':
                bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'}, margin=6, use_clear=True)
            else:
                bpy.ops.object.bake(type='AO', margin=6, use_clear=True)
        done.append((o, g, img_c, img_a))
    for o, g, img_c, img_a in done:
        import numpy as np
        c = np.array(img_c.pixels[:], dtype=np.float32).reshape(-1, 4)
        a = np.array(img_a.pixels[:], dtype=np.float32).reshape(-1, 4)[:, 0]
        k = 1 - ao * 0.5 * (1 - np.clip(a * 1.1, 0, 1) ** 1.3)
        c[:, :3] *= k[:, None]
        img_c.pixels[:] = c.ravel()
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
        for name in [u.name for u in me.uv_layers if u.name != 'bake']:
            me.uv_layers.remove(me.uv_layers[name])
        for name in [a_.name for a_ in me.color_attributes]:
            me.color_attributes.remove(me.color_attributes[name])
        me.uv_layers.active = me.uv_layers['bake']
        o.hide_render = True                                  # out of the next items' AO
        EXPORT.setdefault(cat, []).append(o)
        print(f'  {cat}/{iid}/{g}: {len(me.polygons)} faces, {img_c.size[0]}px', flush=True)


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
                                  export_image_format=os.environ.get('WT_IMG', 'WEBP'), export_image_quality=80,
                                  export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
                                  export_draco_position_quantization=13, export_draco_normal_quantization=9, export_draco_texcoord_quantization=11, export_normals=True, export_texcoords=True,
                                  export_materials='EXPORT', export_extras=False, export_cameras=False, export_lights=False, export_vertex_color='NONE')
        print(f'{path}: {os.path.getsize(path) // 1024} KB, {len(objs)} meshes', flush=True)
