# Neck items, body space: the head pivot (the torso's top) is at height 4, the head's bottom at 4.03, the torso's
# front at y -0.5. Painted in their own colours, but the scarf takes the player's accessory colour.

import math

from mathutils import Matrix, Vector

from common import (M_dots, M_fabric, M_knit, M_metal, M_plain, M_stripes, catmull, cylinder, ellipsoid, item, lock, matl,
                    paint, rounded_box, set_uv, smooth, strap, torus, warp)

UP = Vector((0, 0, 4.0))


def up4(o):
    """head space -> body space"""
    return warp(o, lambda p: p + UP)


def droop(depth=0.5, front_y=-0.56, n=24):
    """a necklace path: round the back of the neck, down over the chest to a point `depth` below the collar"""
    pts = [Vector((0, 0.5, 4.03)), Vector((0.45, 0.38, 4.03)), Vector((0.62, 0.0, 4.02)), Vector((0.5, -0.45, 3.98)),
           Vector((0.3, front_y, 4.0 - depth * 0.6)), Vector((0.0, front_y - 0.01, 4.0 - depth))]
    half = catmull(pts, 4)                               # back -> left side -> the front
    return half + [Vector((-p.x, p.y, p.z)) for p in reversed(half[:-1])]


@item('neck', 'scarf')
def scarf():
    """a chunky knitted scarf, wrapped twice, one end hanging in front"""
    wraps = [strap(-180, 180, -0.52, 0.13, 0.2, 0.1, 40, name='wrap', round_=True), strap(-180, 180, -0.66, 0.12, 0.22, 0.14, 40, tilt=0.05, name='wrap', round_=True)]
    for w in wraps:
        up4(w)
        set_uv(w, lambda p: (p.z * 2, math.atan2(p.y, p.x) * 1.2))
    tails = []
    for k, (x, L) in enumerate(((0.32, 1.05), (0.12, 0.85))):
        root = Vector((x, -0.72, 4.02))
        pts = [root, Vector((x + 0.04, -0.7, 3.6)), Vector((x + 0.06 * (1 - k), -0.62, 4.0 - L))]
        t = lock(pts, 0.2, 0.08, sharp=8, root=1.0, belly=0.0, flat=1.0, up=(0, -1, 0), name='tail')
        paint(t, lambda p: 1.0)
        tails.append(t)
    m = M_knit('#e8e8e8', 34)
    return {'tint': [matl(o, m) for o in wraps + tails]}


@item('neck', 'chain')
def chain():
    """a heavy gold chain with a star pendant"""
    path = droop(0.62)
    links = []
    for i in range(0, len(path) - 1):
        p, q = path[i], path[i + 1]
        T = (q - p).normalized()
        c = (p + q) / 2
        rot = T.to_track_quat('X', 'Z').to_matrix()
        if i % 2:
            rot = rot @ Matrix.Rotation(math.pi / 2, 3, 'X')
        link = torus((0, 0, 0), 0.07, 0.022, seg=10, ring=5, name='link')
        warp(link, lambda v, rot=rot, c=c: rot @ Vector((v.x * 1.4, v.y, v.z)) + c)
        links.append(link)
    from face import star_pts, shape2d
    pend = shape2d(star_pts(0, 3.2, 0.17), 0.05, -0.64, 'pendant')
    gem = ellipsoid((0, -0.655, 3.2), (0.05, 0.02, 0.05), seg=8, rings=6, name='gem')
    return {'metal': [matl(o, M_metal('#f2c24b', 0.12)) for o in links + [pend]], 'glow': [matl(gem, M_plain('#4fd8ff'))]}


@item('neck', 'bowtie')
def bowtie():
    c = Vector((0, -0.6, 3.9))
    lobes = []
    for sx in (-1, 1):
        lo = ellipsoid(c + Vector((sx * 0.17, 0, 0)), (0.18, 0.06, 0.13), rot=(0, sx * 0.25, 0), seg=16, rings=10, name='lobe')
        warp(lo, lambda p, sx=sx: Vector((p.x, p.y, c.z + (p.z - c.z) * (0.55 + 0.9 * abs(p.x - c.x) / 0.35))))
        paint(lo, lambda p: 0.8 + 0.2 * smooth(0, 0.3, abs(p.x)))
        lobes.append(lo)
    knot = ellipsoid(c + Vector((0, -0.03, 0)), (0.07, 0.06, 0.08), name='knot')
    paint(knot, lambda p: 0.85)
    collar = up4(strap(-180, 180, -0.6, 0.05, 0.03, 0.06, 40, name='collar'))
    m = M_dots('#d8263c', '#ffffff', 22, 0.16)
    return {'fixed': [matl(o, m) for o in lobes + [knot]] + [matl(collar, M_plain('#f4f4f4'))]}


@item('neck', 'pearls')
def pearls():
    out = []
    for depth, n, r in ((0.32, 30, 0.042), (0.52, 34, 0.048)):
        path = droop(depth, -0.57 - depth * 0.05)
        L = [0.0]
        for i in range(1, len(path)):
            L.append(L[-1] + (path[i] - path[i - 1]).length)
        for k in range(n):
            s = L[-1] * k / (n - 1)
            j = max(i for i in range(len(L)) if L[i] <= s + 1e-9)
            j = min(j, len(path) - 2)
            t = (s - L[j]) / max(1e-9, L[j + 1] - L[j])
            p = path[j].lerp(path[j + 1], t)
            if p.y > 0.3 and abs(p.x) < 0.3:
                continue
            out.append(ellipsoid(p, (r, r, r), seg=8, rings=6, name='pearl'))
    return {'metal': [matl(o, M_plain('#f6efe4')) for o in out]}


@item('neck', 'bandana')
def bandana():
    import bmesh
    from common import obj_from_bm, solidify, subsurf
    bm = bmesh.new()
    rows = []
    for j in range(7):
        t = j / 6
        z = 4.0 - 0.75 * t
        hw = 0.6 * (1 - t) + 0.01
        row = []
        for i in range(9):
            u = -1 + 2 * i / 8
            x = u * hw
            y = -0.6 - 0.05 * (1 - u * u) * (1 - t) - 0.02 * t
            row.append(bm.verts.new((x, y, z - 0.04 * math.cos(u * 1.5) * (1 - t))))
        rows.append(row)
    for j in range(6):
        for i in range(8):
            bm.faces.new((rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]))
    tri = obj_from_bm(bm, 'cloth')
    solidify(tri, 0.03, 0)
    subsurf(tri, 1)
    set_uv(tri, lambda p: (p.x * 2, p.z * 2))
    band = up4(strap(-180, 180, -0.6, 0.09, 0.05, 0.08, 40, name='band'))
    knot = ellipsoid((0, 0.62, 3.98), (0.12, 0.08, 0.09), name='knot')
    m = M_dots('#e03535', '#ffffff', 16, 0.12)
    return {'fixed': [matl(o, m) for o in (tri, band, knot)]}


@item('neck', 'phones')
def phones():
    """headphones round the neck"""
    from common import tube_pts
    band = tube_pts([(-0.62, -0.25, 3.95, 0.06), (-0.68, 0.3, 4.02, 0.06), (0, 0.72, 4.08, 0.06), (0.68, 0.3, 4.02, 0.06), (0.62, -0.25, 3.95, 0.06)], 'band', 10)
    cups, cush = [], []
    for sx in (-1, 1):
        c = Vector((sx * 0.58, -0.45, 3.98))
        rot = (0.9, 0, -sx * 0.5)
        cups.append(cylinder(c, 0.27, 0.24, 0.18, 28, rot=rot, name='cup'))
        R = Matrix.Rotation(rot[2], 3, 'Z') @ Matrix.Rotation(rot[0], 3, 'X')
        cush.append(torus(c + R @ Vector((0, 0, 0.11)), 0.19, 0.07, rot=rot, name='cushion'))
    return {'tint': [matl(o, M_fabric('#e3e3e3', 60, 0.04, False)) for o in cups], 'fixed': [matl(o, M_fabric('#26262b', 120, 0.2)) for o in cush + [band]]}


@item('neck', 'bell')
def bell():
    """a collar with a golden bell"""
    collar = up4(strap(-180, 180, -0.6, 0.075, 0.05, 0.07, 40, name='collar'))
    bell_ = ellipsoid((0, -0.76, 3.84), (0.12, 0.12, 0.12), seg=16, rings=10, name='bell')
    slot = rounded_box((0.025, 0.05, 0.08), (0, -0.875, 3.8), 0.01, 2, 'slot')
    ring = torus((0, -0.71, 3.97), 0.045, 0.015, rot=(0, math.pi / 2, 0), name='ring')
    stud = [ellipsoid((math.sin(math.radians(a)) * 0.73, -math.cos(math.radians(a)) * 0.7, 3.98), (0.03, 0.03, 0.03), seg=8, rings=6, name='stud') for a in (-50, -30, 30, 50)]
    return {'tint': [matl(collar, M_fabric('#dcdcdc', 120, 0.12))], 'metal': [matl(o, M_metal('#f2c24b', 0.12)) for o in [bell_, ring] + stud], 'fixed': [matl(slot, M_plain('#3a2a10'))]}
