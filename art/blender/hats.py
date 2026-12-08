# Hats, head space. They're sized to sit over a medium hairdo; the game lifts them over big hair (HAIR_LIFT).
# "tint" parts take the player's hat colour.

import math

import bmesh
from mathutils import Matrix, Vector

from common import (C, M_dots, M_fabric, M_grad, M_knit, M_metal, M_plain, M_straw, bumpy, cut, cylinder, ellipsoid, item, lerp,
                    matl, obj_from_bm, paint, set_uv, smooth, solidify, subsurf, torus, warp)

BRIM_Z = C.z + 0.4       # where a hat's band sits (the top of the forehead)


def R(x, y, z):
    return C + Vector((x, y, z))


def dome(center, radii, cut_z=None, t=0.04, seg=36, rings=16, name='dome'):
    """the top half of an ellipsoid (cut at cut_z), given a thickness"""
    o = ellipsoid(center, radii, seg=seg, rings=rings, name=name)
    cz = center[2] if cut_z is None else cut_z
    cut(o, lambda p: p.z > cz - 1e-4)
    if t:
        solidify(o, t)
    set_uv(o, lambda p: (math.atan2(p.y - center[1], p.x - center[0]) / math.pi * 4, (p.z - cz) * 4))
    return o


def seams(n=6, width=0.045, phase=0.0, under=None):
    """paint: dark panel seams from the top of a dome down (cap and beanie panels)"""
    def f(p, cx=0.0, cy=0.0):
        a = math.atan2(p.y - cy, p.x - cx) + phase
        k = (a / (2 * math.pi / n)) % 1.0
        d = min(k, 1 - k) * (2 * math.pi / n) * math.hypot(p.x - cx, p.y - cy)
        g = 1 - 0.3 * math.exp(-(d / width) ** 2)
        return g
    return f


def disc(r_in, r_out, z, seg=48, rings=5, shape=lambda x, y: 0.0, sy=1.0, t=0.05, name='brim'):
    """a flat ring (a brim), bent by shape(x, y), given a thickness; strand UV: (around, out)"""
    bm = bmesh.new()
    rows = []
    for j in range(rings + 1):
        r = r_in + (r_out - r_in) * j / rings
        rows.append([bm.verts.new((r * math.cos(2 * math.pi * i / seg), r * math.sin(2 * math.pi * i / seg) * sy, z)) for i in range(seg)])
    for j in range(rings):
        for i in range(seg):
            bm.faces.new((rows[j][i], rows[j][(i + 1) % seg], rows[j + 1][(i + 1) % seg], rows[j + 1][i]))
    o = obj_from_bm(bm, name)
    warp(o, lambda p: Vector((p.x, p.y, p.z + shape(p.x, p.y))))
    solidify(o, t, 0)
    subsurf(o, 1)
    set_uv(o, lambda p: (math.atan2(p.y, p.x) / math.pi * 6, math.hypot(p.x, p.y) * 4))
    return o


def crown_shell(r_base, r_top, h, z0, dent=0.0, pinch=0.0, seg=40, rings=6, name='crown'):
    o = cylinder((0, 0, z0 + h / 2), r_base, r_top, h, seg, rings, name=name)

    def f(p):
        k = (p.z - z0) / h
        if k > 0.98:
            rr = (p.x * p.x + p.y * p.y) / (r_top * r_top)
            p.z -= dent * max(0.0, 1 - rr) * (1 - 0.6 * abs(p.x) / r_top)
        if pinch:
            p.x *= 1 - pinch * k * k * max(0.0, -p.y / r_base)
        return p
    warp(o, f)
    set_uv(o, lambda p: (math.atan2(p.y, p.x) / math.pi * 6, p.z * 4))
    return o


def sphere_lumpy(c, r, amt=0.04, scale=12, name='pom'):
    o = ellipsoid(c, (r, r, r), seg=18, rings=12, name=name)
    subsurf(o, 1)
    bumpy(o, amt, scale)
    return o


# ---------------------------------------------------------------- caps

def _cap(back=False):
    """a baseball cap: six-panel dome with seams and a button, a curved bill"""
    zc = BRIM_Z - 0.04
    crown = dome((0, 0.04, zc), (0.86, 0.88, 0.66), t=0.05, name='crown')
    paint(crown, lambda p: seams(6, 0.035, math.pi / 6)(p, 0, 0.04) * (0.72 if p.z < zc + 0.01 else 1.0))
    button = ellipsoid((0, 0.04, zc + 0.66), (0.08, 0.08, 0.045), name='button')
    bm = bmesh.new()                                     # the bill: a half-oval plate, curved down at the sides
    rows = []
    nu, nv = 18, 6
    for j in range(nv + 1):
        v = j / nv
        row = []
        for i in range(nu + 1):
            u = -1 + 2 * i / nu
            ang = u * math.pi * 0.5
            r_in = Vector((math.sin(ang) * 0.8, -math.cos(ang) * 0.82))
            r_out = Vector((math.sin(ang) * 0.72, -math.cos(ang) * 0.82 - 0.62 * math.cos(ang) ** 0.6))
            q = r_in.lerp(r_out, v)
            z = zc + 0.02 - 0.16 * v * v - 0.1 * (u * u) * v
            row.append(bm.verts.new((q.x, q.y, z)))
        rows.append(row)
    for j in range(nv):
        for i in range(nu):
            bm.faces.new((rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]))
    bill = obj_from_bm(bm, 'bill')
    solidify(bill, 0.05, 0)
    subsurf(bill, 1)
    set_uv(bill, lambda p: (p.x * 3, p.y * 3))
    paint(bill, lambda p: 1.0 if p.z > zc - 0.12 - 0.12 * max(0, -p.y - 0.8) else 0.62)
    patch = ellipsoid((0, -0.745, zc + 0.36), (0.17, 0.025, 0.11), rot=(0.5, 0, 0), seg=16, rings=8, name='patch')
    star = M_plain('#ffffff')
    parts = {'tint': [matl(crown, M_fabric('#e6e6e6', 70, 0.08)), button, matl(bill, M_fabric('#e0e0e0', 70, 0.08))], 'fixed': [matl(patch, star)]}
    if back:
        for objs in parts.values():
            for o in objs:
                warp(o, lambda p: Matrix.Rotation(math.pi, 3, 'Z') @ p + Vector((0, 0.03, 0)))
    return parts


@item('hat', 'cap')
def cap():
    return _cap()


@item('hat', 'capback')
def capback():
    return _cap(True)


# ---------------------------------------------------------------- knits

def _beanie(pom=True):
    zc = BRIM_Z - 0.16
    top = dome((0, 0.03, zc), (0.86, 0.86, 0.84), t=0.05, rings=18, name='top')
    set_uv(top, lambda p: (math.atan2(p.y - 0.03, p.x) / math.pi * 1.0, (p.z - zc) * 1.2))
    paint(top, lambda p: 0.85 + 0.15 * smooth(zc, zc + 0.8, p.z))
    cuff = torus((0, 0.03, zc + 0.12), 0.86, 0.13, seg=48, ring=10, name='cuff')
    warp(cuff, lambda p: Vector((p.x, p.y, zc + 0.12 + (p.z - zc - 0.12) * 1.25)))
    set_uv(cuff, lambda p: (math.atan2(p.y - 0.03, p.x) / math.pi * 1.0, (p.z - zc) * 1.5))
    parts = [matl(top, M_knit('#e8e8e8', 70)), matl(cuff, M_knit('#d6d6d6', 70))]
    fixed = []
    if pom:
        fixed.append(matl(sphere_lumpy((0, 0.03, zc + 0.92), 0.22, 0.05, 14), M_fabric('#ffffff', 140, 0.25, False)))
    return parts, fixed, zc


@item('hat', 'beanie')
def beanie():
    t, f, _ = _beanie()
    return {'tint': t, 'fixed': f}


@item('hat', 'catbeanie')
def catbeanie():
    t, f, zc = _beanie(False)
    ears, inner = [], []
    for sx in (-1, 1):
        e = cylinder((0, 0, 0), 0.28, 0.02, 0.42, 16, 4, name='ear')
        subsurf(e, 1)
        warp(e, lambda p, sx=sx: Matrix.Rotation(-sx * 0.35, 3, 'Y') @ Vector((p.x, p.y * 0.55, p.z)) + Vector((sx * 0.5, 0.05, zc + 0.92)))
        ears.append(matl(e, M_knit('#e8e8e8', 70)))
        i_ = cylinder((0, 0, 0), 0.17, 0.02, 0.28, 12, 2, name='inner')
        warp(i_, lambda p, sx=sx: Matrix.Rotation(-sx * 0.35, 3, 'Y') @ Vector((p.x, p.y * 0.3 - 0.1, p.z - 0.04)) + Vector((sx * 0.5, 0.05, zc + 0.92)))
        inner.append(matl(i_, M_plain('#ffb0c8')))
    return {'tint': t + ears, 'fixed': inner}


# ---------------------------------------------------------------- brimmed

def _bucket(color=None):
    z0 = BRIM_Z - 0.06
    crown = crown_shell(0.86, 0.74, 0.5, z0, rings=5)
    top = ellipsoid((0, 0, z0 + 0.5), (0.74, 0.74, 0.1), seg=40, name='top')
    cut(top, lambda p: p.z > z0 + 0.49)
    b = disc(0.84, 1.24, z0 + 0.02, shape=lambda x, y: -0.32 * (math.hypot(x, y) - 0.84), t=0.045)
    paint(b, lambda p: 1 - 0.28 * sum(math.exp(-((math.hypot(p.x, p.y) - r) / 0.012) ** 2) for r in (0.92, 1.0, 1.08, 1.16)))
    paint(crown, lambda p: 1 - 0.25 * sum(math.exp(-((p.z - z) / 0.012) ** 2) for z in (z0 + 0.08, z0 + 0.14)))
    m = M_fabric(color or '#dedede', 70, 0.1)
    return [matl(crown, m), matl(top, m), matl(b, m)], z0


@item('hat', 'bucket')
def bucket():
    p, _ = _bucket()
    return {'tint': p}


@item('hat', 'frog')
def frog():
    p, z0 = _bucket('#7cc957')
    eyes, pupils = [], []
    for sx in (-1, 1):
        c = (sx * 0.36, -0.36, z0 + 0.6)
        eyes.append(matl(ellipsoid(c, (0.22, 0.2, 0.2), name='eye'), M_plain('#7cc957')))
        eyes.append(matl(ellipsoid((c[0], c[1] - 0.12, c[2] + 0.03), (0.15, 0.1, 0.14), name='white'), M_plain('#ffffff')))
        pupils.append(matl(ellipsoid((c[0], c[1] - 0.2, c[2] + 0.03), (0.07, 0.04, 0.08), name='pupil'), M_plain('#141414')))
        eyes.append(matl(ellipsoid((sx * 0.6, -0.6, z0 + 0.22), (0.11, 0.03, 0.06), rot=(0, 0, sx * 0.6), name='blush'), M_plain('#ff8fa8')))
    return {'fixed': p + eyes + pupils}


@item('hat', 'cowboy')
def cowboy():
    felt = M_fabric('#d9d9d9', 45, 0.14)
    crown = crown_shell(0.8, 0.7, 0.72, BRIM_Z, dent=0.22, pinch=0.2)
    b = disc(0.76, 1.62, BRIM_Z + 0.02, sy=0.9, shape=lambda x, y: 0.55 * max(0, abs(x) - 0.78) ** 1.6 - 0.1 * max(0, -y / 1.3) ** 2, t=0.05)
    band = cylinder((0, 0, BRIM_Z + 0.11), 0.81, 0.795, 0.15, 40, name='band')
    buckle = ellipsoid((0, -0.81, BRIM_Z + 0.11), (0.1, 0.03, 0.08), name='buckle')
    return {'tint': [matl(crown, felt), matl(b, felt)], 'fixed': [matl(band, M_fabric('#4a2f1e', 90, 0.25))], 'metal': [matl(buckle, M_metal('#d9b45a'))]}


@item('hat', 'tophat')
def tophat():
    z0 = BRIM_Z + 0.1
    crown = crown_shell(0.6, 0.64, 1.0, z0, rings=6)
    b = disc(0.58, 1.0, z0, sy=0.92, shape=lambda x, y: 0.16 * (x / 1.0) ** 2, t=0.05)
    band = cylinder((0, 0, z0 + 0.14), 0.615, 0.615, 0.22, 40, name='band')
    felt = M_fabric('#d4d4d4', 90, 0.06, False)
    return {'tint': [matl(crown, felt), matl(b, felt)], 'fixed': [matl(band, M_fabric('#1d1d1f', 120, 0.15, False))]}


@item('hat', 'witch')
def witch():
    z0 = BRIM_Z
    cone = cylinder((0, 0, 0), 0.78, 0.02, 1.6, 32, 12, name='cone')

    def bend(p):
        k = min(1.0, max(0.0, (p.z + 0.8) / 1.6))
        q = Vector((p.x, p.y, p.z + 0.8 + z0))
        q.y += 0.55 * k ** 2.4
        q.z -= 0.35 * k ** 3
        return q
    warp(cone, bend)
    set_uv(cone, lambda p: (math.atan2(p.y, p.x) / math.pi * 4, p.z * 3))
    b = disc(0.74, 1.42, z0 + 0.02, shape=lambda x, y: 0.06 * math.sin(math.atan2(y, x) * 5) * (math.hypot(x, y) - 0.74) * 3, t=0.05)
    band = cylinder((0, 0, z0 + 0.12), 0.74, 0.7, 0.17, 40, name='band')
    buckle = torus((0, -0.73, z0 + 0.12), 0.09, 0.025, seg=4, ring=6, rot=(math.pi / 2, 0, math.pi / 4), name='buckle')
    felt = M_fabric('#cfcfcf', 60, 0.12)
    return {'tint': [matl(cone, felt), matl(b, felt)], 'fixed': [matl(band, M_fabric('#3a2a4d', 100, 0.2))], 'metal': [matl(buckle, M_metal('#f0c14b'))]}


@item('hat', 'straw')
def straw():
    z0 = BRIM_Z - 0.02
    crown = crown_shell(0.8, 0.72, 0.46, z0, rings=4)
    top = ellipsoid((0, 0, z0 + 0.46), (0.72, 0.72, 0.12), seg=40, name='top')
    cut(top, lambda p: p.z > z0 + 0.45)
    set_uv(top, lambda p: (math.atan2(p.y, p.x) / math.pi * 6, math.hypot(p.x, p.y) * 4))
    b = disc(0.78, 1.45, z0 + 0.02, shape=lambda x, y: -0.12 * (math.hypot(x, y) - 0.78) + 0.1 * (x / 1.45) ** 2, t=0.04)
    band = cylinder((0, 0, z0 + 0.1), 0.81, 0.79, 0.15, 40, name='ribbon')
    tails = []
    for sx in (-1, 1):
        t = cylinder((0, 0, 0), 0.07, 0.06, 0.4, 8, 3, name='tail')
        warp(t, lambda p, sx=sx: Vector((p.x * 1.6 + sx * 0.16 + sx * (p.z + 0.2) * 0.25, p.y * 0.3 + 0.84, p.z - 0.2 + z0 + 0.08)))
        tails.append(t)
    s = M_straw()
    return {'fixed': [matl(crown, s), matl(top, s), matl(b, s)], 'tint': [matl(o, M_fabric('#e0e0e0', 80, 0.06, False)) for o in [band] + tails]}


# ---------------------------------------------------------------- headgear

@item('hat', 'crown')
def crown():
    z0 = C.z + 0.5
    gold = M_metal('#f5c542', 0.15)
    band = cylinder((0, 0, z0 + 0.12), 0.72, 0.74, 0.24, 48, 2, name='band')
    solidify(band, 0.04)
    rim = [torus((0, 0, z0 + z), 0.73 + 0.012 * (z > 0.1), 0.03, seg=48, ring=6, name='rim') for z in (0.0, 0.24)]
    pts, balls = [], []
    for i in range(8):
        a = 2 * math.pi * i / 8
        d = Vector((math.cos(a), math.sin(a), 0))
        bm = bmesh.new()                                 # a flat triangle point
        base = d * 0.74 + Vector((0, 0, z0 + 0.22))
        s = Vector((-d.y, d.x, 0))
        v1 = bm.verts.new(base - s * 0.28)
        v2 = bm.verts.new(base + s * 0.28)
        v3 = bm.verts.new(d * 0.76 + Vector((0, 0, z0 + 0.62)))
        bm.faces.new((v1, v2, v3))
        o = obj_from_bm(bm, 'point')
        solidify(o, 0.05, 0)
        pts.append(o)
        balls.append(ellipsoid(d * 0.765 + Vector((0, 0, z0 + 0.66)), (0.06,) * 3, seg=10, rings=6, name='ball'))
    velvet = dome((0, 0, z0 + 0.05), (0.7, 0.7, 0.42), t=0.0, name='velvet')
    gems = []
    cols = ['#ff2d55', '#2d8cff', '#2bd96b', '#ff2d55', '#2d8cff', '#2bd96b', '#ff2d55', '#2d8cff']
    for i in range(8):
        a = 2 * math.pi * (i + 0.5) / 8
        gems.append(matl(ellipsoid((math.cos(a) * 0.76, math.sin(a) * 0.76, z0 + 0.12), (0.06, 0.06, 0.07), rot=(0, 0, a), seg=8, rings=6, name='gem'), M_plain(cols[i])))
    return {'metal': [matl(o, gold) for o in [band] + rim + pts + balls], 'fixed': [matl(velvet, M_fabric('#b3122e', 120, 0.2))], 'glow': gems}


@item('hat', 'tiara')
def tiara():
    gold = M_metal('#f2c84b', 0.15)
    band = torus((0, 0, C.z + 0.55), 0.76, 0.04, arc=math.pi * 0.9, start=math.pi * 1.05, seg=36, ring=8, name='band')
    peaks = []
    from common import tube_pts
    for i in range(9):
        a = math.pi * 1.1 + math.pi * 0.8 * i / 8
        h = 0.34 if i == 4 else 0.24 if i in (3, 5) else 0.15
        p = Vector((math.cos(a) * 0.77, math.sin(a) * 0.77, C.z + 0.56))
        peaks.append(tube_pts([(p.x, p.y, p.z, 0.045), (p.x * 1.02, p.y * 1.02, p.z + h, 0.008)], 'peak', 8))
    gem = ellipsoid((0, -0.82, C.z + 0.78), (0.1, 0.05, 0.13), seg=8, rings=6, name='gem')
    side = [ellipsoid((sx * 0.42, -0.68, C.z + 0.68), (0.055, 0.03, 0.065), seg=8, rings=6, name='gem') for sx in (-1, 1)]
    return {'metal': [matl(o, gold) for o in [band] + peaks], 'glow': [matl(gem, M_plain('#ff4fa3'))] + [matl(g, M_plain('#4fd8ff')) for g in side]}


@item('hat', 'headphones')
def headphones():
    band = torus((0, 0.02, C.z + 0.02), 0.84, 0.065, arc=math.pi, start=0, seg=32, ring=10, rot=(math.pi / 2, 0, 0), name='band')
    warp(band, lambda p: Vector((p.x, p.y, C.z + 0.02 + (p.z - C.z - 0.02) * 0.9)))
    pad = torus((0, 0.02, C.z + 0.62), 0.42, 0.07, arc=math.pi * 0.7, start=math.pi * 0.15, seg=20, ring=8, rot=(math.pi / 2, 0, 0), name='pad')
    cups, cush, metal = [], [], []
    for sx in (-1, 1):
        cups.append(cylinder((sx * 0.86, 0.02, C.z - 0.02), 0.34, 0.3, 0.2, 32, 2, rot=(0, math.pi / 2, 0), name='cup'))
        cups.append(ellipsoid((sx * 0.97, 0.02, C.z - 0.02), (0.06, 0.28, 0.28), name='cap'))
        cush.append(torus((sx * 0.74, 0.02, C.z - 0.02), 0.24, 0.08, rot=(0, math.pi / 2, 0), name='cushion'))
        metal.append(cylinder((sx * 0.86, 0.02, C.z + 0.3), 0.05, 0.05, 0.22, 10, name='slide'))
    return {'tint': [matl(o, M_fabric('#e2e2e2', 60, 0.04, False)) for o in cups], 'fixed': [matl(o, M_fabric('#262629', 120, 0.2)) for o in cush + [band, pad]], 'metal': [matl(o, M_metal('#b9bec7')) for o in metal]}


@item('hat', 'halo')
def halo():
    h = torus((0, 0.05, C.z + 1.08), 0.5, 0.07, seg=40, ring=10, name='halo')
    return {'glow': [matl(h, M_plain('#ffe066'))]}


@item('hat', 'horns')
def horns():
    from common import tube_pts
    hm = M_grad('#5a0f12', '#ff3b3f', 1.4)
    parts = []
    for sx in (-1, 1):
        parts.append(matl(tube_pts([(sx * 0.34, -0.12, C.z + 0.6, 0.16), (sx * 0.5, -0.15, C.z + 0.86, 0.13), (sx * 0.64, -0.04, C.z + 1.08, 0.085), (sx * 0.62, 0.14, C.z + 1.22, 0.045), (sx * 0.48, 0.3, C.z + 1.24, 0.005)], 'horn', 14, 8), hm))
    return {'metal': parts}


@item('hat', 'bunny')
def bunny():
    from common import lock
    band = torus((0, -0.05, C.z), 0.84, 0.06, arc=math.pi, start=0, rot=(math.pi / 2, 0, 0), name='band')
    ears, inner = [], []
    for sx, flop in ((-1, 0.0), (1, 0.6)):
        base = Vector((sx * 0.32, -0.04, C.z + 0.8))
        tip = base + Vector((sx * (0.16 + flop * 0.55), 0.04, 1.2 - flop * 0.5))
        mid = base.lerp(tip, 0.5) + Vector((sx * flop * 0.1, 0, 0.12))
        e = lock([base, mid, tip], 0.3, 0.12, sharp=3.0, root=0.6, belly=0.35, flat=1.0, up=(0, -1, 0), name='ear')
        paint(e, lambda p: 1.0)
        ears.append(e)
        i_ = lock([base + Vector((0, -0.1, 0.14)), mid + Vector((0, -0.11, 0)), tip + Vector((0, -0.09, -0.16))], 0.17, 0.03, sharp=3.0, root=0.5, belly=0.35, flat=1.0, up=(0, -1, 0), name='inner')
        paint(i_, lambda p: 1.0)
        inner.append(matl(i_, M_plain('#ffb3c7')))
    return {'tint': [matl(band, M_fabric('#e4e4e4', 100, 0.1, False))] + [matl(e, M_fabric('#efefef', 120, 0.14, False)) for e in ears], 'fixed': inner}


@item('hat', 'sprout')
def sprout():
    from common import lock, tube_pts
    stem = tube_pts([(0, 0.05, C.z + 0.62, 0.035), (0.02, 0.04, C.z + 0.85, 0.03), (-0.04, 0.03, C.z + 1.05, 0.025)], 'stem', 8)
    leaves = []
    for sx in (-1, 1):
        base = Vector((-0.04, 0.03, C.z + 1.04))
        leaves.append(lock([base, base + Vector((sx * 0.2, 0, 0.12)), base + Vector((sx * 0.48, 0, 0.1))], 0.24, 0.04, sharp=2.0, root=0.3, belly=0.6, flat=1.0, up=(0, 0, 1), name='leaf'))
    for o in leaves:
        paint(o, lambda p: 1.0)
    return {'fixed': [matl(stem, M_plain('#5aa83c'))] + [matl(o, M_grad('#58b23c', '#9be06a', 1.0, 0.15)) for o in leaves]}
