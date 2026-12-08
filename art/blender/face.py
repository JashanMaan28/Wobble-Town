# Face accessories (glasses, masks), head space. The face is drawn on the head's front (y -0.652); the eyes sit at
# x +-0.162, 0.09 over the head centre. Painted in their own colours.

import math

import bmesh
from mathutils import Vector

from common import (C, strap, M_fabric, M_metal, M_plain, M_zgrad, cylinder, ellipsoid, item, matl, obj_from_bm, paint, rounded_box,
                    set_uv, smooth, solidify, subsurf, torus, tube_pts, warp)

EY = C.z + 0.1          # eye height
FY = -0.652             # the face


def shape2d(pts, depth, y, name='shape'):
    """a flat outline (x, z points, counter-clockwise) extruded towards the face by depth, at y"""
    bm = bmesh.new()
    front = [bm.verts.new((x, y, z)) for x, z in pts]
    back = [bm.verts.new((x, y + depth, z)) for x, z in pts]
    bm.faces.new(front[::-1])
    bm.faces.new(back)
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((front[i], front[j], back[j], back[i]))
    o = obj_from_bm(bm, name)
    set_uv(o, lambda p: (p.x * 3, p.z * 3))
    return o


def heart_pts(cx, cz, s, n=28):
    out = []
    for i in range(n):
        t = 2 * math.pi * i / n
        x = 16 * math.sin(t) ** 3
        z = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        out.append((cx + x * s / 16, cz + z * s / 16))
    return out


def star_pts(cx, cz, r, n=5, inner=0.48):
    out = []
    for i in range(n * 2):
        a = math.pi / 2 + math.pi * i / n
        rr = r if i % 2 == 0 else r * inner
        out.append((cx + math.cos(a) * rr, cz + math.sin(a) * rr))
    return out


def lens_paint(top=0.75, streak=True):
    """glossy lens: a gradient top to bottom and a diagonal white glint"""
    def f(p):
        g = 0.6 + 0.4 * smooth(EY - 0.15, EY + 0.12, p.z)
        if streak:
            d = abs((p.x % 0.36) - 0.12 - (p.z - EY) * 0.6)
            g += 1.4 * math.exp(-(d / 0.025) ** 2) * smooth(EY - 0.1, EY + 0.02, p.z)
        return min(1.0, g * top), min(1.0, g * top), min(1.0, g * top)
    return f


def temples(z=EY + 0.06, w=0.035):
    """the arms of a pair of glasses, back along the sides of the head"""
    out = []
    for sx in (-1, 1):
        out.append(rounded_box((w, 0.8, w * 1.5), (sx * 0.675, -0.3, z), w * 0.45, 3, 'arm'))
    return out


@item('face', 'shades')
def shades():
    lenses = []
    for sx in (-1, 1):
        l_ = rounded_box((0.34, 0.04, 0.22), (sx * 0.2, -0.71, EY), 0.07, 6, 'lens')
        warp(l_, lambda p, sx=sx: Vector((p.x, p.y + 0.06 * (p.x * sx - 0.2) ** 2, p.z - 0.04 * max(0, (p.x * sx - 0.2)) * 0)))
        lenses.append(l_)
    frame = [rounded_box((0.86, 0.05, 0.06), (0, -0.715, EY + 0.1), 0.025, 4, 'brow')] + temples()
    for o in lenses:
        paint(o, lens_paint(0.3))
    return {'metal': [matl(o, M_plain('#ffffff')) for o in lenses] + [matl(o, M_plain('#1a1a1d')) for o in frame]}


@item('face', 'round')
def round_():
    gold = M_metal('#e8b84a', 0.12)
    rims = [torus((sx * 0.2, -0.72, EY), 0.15, 0.022, seg=28, ring=6, rot=(math.pi / 2, 0, 0), name='rim') for sx in (-1, 1)]
    bridge = tube_pts([(-0.06, -0.73, EY + 0.03, 0.016), (0, -0.745, EY + 0.06, 0.016), (0.06, -0.73, EY + 0.03, 0.016)], 'bridge', 6)
    arms = []
    for sx in (-1, 1):
        arms.append(tube_pts([(sx * 0.35, -0.72, EY + 0.02, 0.018), (sx * 0.67, -0.62, EY + 0.04, 0.018), (sx * 0.68, 0.1, EY + 0.03, 0.018), (sx * 0.67, 0.2, EY - 0.08, 0.018)], 'arm', 6))
    glass = []
    for sx in (-1, 1):
        g = cylinder((sx * 0.2, -0.715, EY), 0.14, 0.14, 0.01, 24, rot=(math.pi / 2, 0, 0), name='glass')
        paint(g, lens_paint(1.0))
        glass.append(matl(g, M_plain('#cfe6f5')))
    return {'metal': [matl(o, gold) for o in rims + [bridge] + arms], 'fixed': glass}


@item('face', 'heart')
def heart():
    lenses = [shape2d(heart_pts(sx * 0.21, EY - 0.02, 0.17), 0.04, -0.74, 'lens') for sx in (-1, 1)]
    for o in lenses:
        subsurf(o, 1)
        paint(o, lens_paint(0.9))
    frame = [rounded_box((0.14, 0.04, 0.04), (0, -0.725, EY + 0.04), 0.015, 3, 'bridge')] + temples()
    return {'metal': [matl(o, M_plain('#ff4f9a')) for o in lenses] + [matl(o, M_plain('#ff86b8')) for o in frame]}


@item('face', 'stars')
def star():
    lenses = [shape2d(star_pts(sx * 0.21, EY, 0.2), 0.045, -0.74, 'lens') for sx in (-1, 1)]
    for o in lenses:
        paint(o, lens_paint(0.95))
    frame = [rounded_box((0.12, 0.04, 0.04), (0, -0.725, EY + 0.03), 0.015, 3, 'bridge')] + temples()
    return {'metal': [matl(o, M_plain('#ffcc1a')) for o in lenses] + [matl(o, M_plain('#ff8a1a')) for o in frame]}


@item('face', 'visor')
def visor():
    """a cyber visor: a glowing band wrapped round the eyes"""
    band = strap(-118, 118, 0.11, 0.14, 0.05, 0.06, 40, name='band')
    glow = strap(-80, 80, 0.11, 0.075, 0.03, 0.105, 32, name='glow')
    paint(glow, lambda p: 0.75 + 0.25 * math.cos(p.x * 9) ** 2)
    back = strap(112, 248, 0.11, 0.06, 0.025, 0.02, 20, name='back')
    return {'metal': [matl(o, M_metal('#2b2f3a', 0.1)) for o in (band, back)], 'glow': [matl(glow, M_plain('#38f0ff'))]}


@item('face', 'goggles')
def goggles():
    """ski goggles: one big mirrored lens and a strap round the head"""
    lens = rounded_box((0.82, 0.12, 0.34), (0, -0.72, EY + 0.02), 0.12, 8, 'lens')
    warp(lens, lambda p: Vector((p.x, p.y + 0.12 * p.x * p.x, p.z)))
    frame = rounded_box((0.9, 0.08, 0.42), (0, -0.69, EY + 0.02), 0.15, 8, 'frame')
    warp(frame, lambda p: Vector((p.x, p.y + 0.12 * p.x * p.x, p.z)))
    paint(lens, lambda p: 1.0)
    band = strap(48, 312, 0.12, 0.09, 0.035, 0.03, 36)
    return {'fixed': [matl(lens, M_zgrad('#ffb12b', '#ff3d6e', EY - 0.12, EY + 0.15)), matl(frame, M_plain('#f4f4f4'))],
            'tint': [matl(band, M_fabric('#dddddd', 50, 0.1))]}


@item('face', 'mask')
def mask():
    """a cloth face mask over the mouth, with ear loops"""
    m = rounded_box((0.86, 0.2, 0.5), (0, -0.66, C.z - 0.22), 0.1, 8, 'mask')
    from common import cut
    cut(m, lambda p: p.y < -0.66)
    warp(m, lambda p: Vector((p.x, p.y + 0.18 * (p.x / 0.43) ** 2 - 0.03, p.z)))
    solidify(m, 0.03)
    paint(m, lambda p: 1 - 0.18 * sum(math.exp(-((p.z - z) / 0.012) ** 2) for z in (C.z - 0.1, C.z - 0.22, C.z - 0.34)))
    loops = [tube_pts([(sx * 0.42, -0.56, C.z - 0.06, 0.018), (sx * 0.67, -0.3, C.z + 0.02, 0.018), (sx * 0.68, -0.1, C.z - 0.15, 0.018), (sx * 0.62, -0.4, C.z - 0.36, 0.018), (sx * 0.42, -0.56, C.z - 0.4, 0.018)], 'loop', 6) for sx in (-1, 1)]
    return {'fixed': [matl(m, M_fabric('#f2f4f7', 90, 0.05))] + [matl(o, M_plain('#e6e8ec')) for o in loops]}


@item('face', 'eyepatch')
def eyepatch():
    patch = ellipsoid((0.17, -0.69, EY + 0.01), (0.17, 0.05, 0.14), seg=18, rings=10, name='patch')
    from common import cut
    cut(patch, lambda p: p.y < -0.66)
    solidify(patch, 0.02)
    band = strap(-180, 180, 0.12, 0.025, 0.02, 0.025, 40, tilt=0.22, round_=True)
    return {'fixed': [matl(patch, M_fabric('#1b1b1f', 110, 0.2)), matl(band, M_plain('#2a2a2e'))]}
