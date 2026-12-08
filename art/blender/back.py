# Back items, body space: the torso is 2 wide and 1 deep, from height 2 to 4, its back at y +0.5.
# "tint" parts take the player's back colour.

import math

import bmesh
from mathutils import Matrix, Vector

from common import (M_fabric, M_grad, M_knit, M_metal, M_plain, M_stripes, M_zgrad, bumpy, catmull, cylinder, ellipsoid, item, lock,
                    matl, obj_from_bm, paint, rounded_box, set_uv, smooth, solidify, subsurf, torus, tube_pts, warp)

BY = 0.5                  # the torso's back


def flat_shape(pts, depth, name='shape'):
    """an outline in the x-z plane at y, extruded back by depth: pts are (x, y, z); faces the back"""
    bm = bmesh.new()
    f = [bm.verts.new(p) for p in pts]
    b = [bm.verts.new((p[0], p[1] + depth, p[2])) for p in pts]
    bm.faces.new(f)
    bm.faces.new(b[::-1])
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((f[j], f[i], b[i], b[j]))
    o = obj_from_bm(bm, name)
    set_uv(o, lambda p: (p.x * 2, p.z * 2))
    return o


# ---------------------------------------------------------------- wings

def feather_wing(sx, white, tip):
    """a wing of layered feathers from the shoulder blade"""
    bone = [Vector((sx * 0.25, 0.62, 3.45)), Vector((sx * 0.75, 0.78, 4.05)), Vector((sx * 1.35, 0.92, 4.35)), Vector((sx * 2.05, 1.05, 4.25))]
    path = catmull(bone, 6)
    out = []
    rows = ((1.25, 12, 0.17, 0.0), (0.8, 11, 0.16, 0.06), (0.42, 10, 0.14, 0.12))
    for L, n, w, lift in rows:
        for k in range(n):
            t = k / (n - 1)
            i = min(len(path) - 1, int(t * (len(path) - 1)))
            root = path[i] + Vector((0, -0.02 + lift * 0.2, -lift))
            ang = math.radians(lerp_(-85, -18, t))          # straight down near the body, out to the side at the tip
            d = Vector((sx * math.cos(ang) * 0.6 * (0.4 + t), 0.12 + 0.08 * t, math.sin(ang)))
            d.normalize()
            ln = L * (0.75 + 0.55 * t)
            tipp = root + d * ln
            mid = root.lerp(tipp, 0.5) + Vector((0, 0.05, 0))
            f = lock([root, mid, tipp], w * (0.8 + 0.4 * t), 0.045, sharp=2.4, root=0.7, belly=0.25, flat=1.0, up=(0, 1, 0), name='feather')
            paint(f, lambda p: 1.0)
            out.append(f)
    return out


def lerp_(a, b, t):
    return a + (b - a) * t


@item('back', 'angel')
def angel():
    parts = feather_wing(-1, True, True) + feather_wing(1, True, True)
    bones = [tube_pts([(sx * 0.25, 0.62, 3.45, 0.11), (sx * 0.75, 0.78, 4.05, 0.1), (sx * 1.35, 0.92, 4.35, 0.08), (sx * 2.05, 1.05, 4.25, 0.04)], 'arm', 10) for sx in (-1, 1)]
    return {'fixed': [matl(o, M_zgrad('#e8f0ff', '#ffffff', 2.2, 4.0)) for o in parts + bones], 'ao': 0.45}


@item('back', 'bat')
def bat():
    """bat wings: dark bones, a membrane scalloped between the fingers"""
    bones, skin = [], []
    for sx in (-1, 1):
        sh = Vector((sx * 0.3, 0.6, 3.55))
        el = Vector((sx * 0.9, 0.78, 4.15))
        wr = Vector((sx * 1.55, 0.95, 4.55))
        tips = [Vector((sx * 2.35, 1.1, 4.3)), Vector((sx * 2.25, 1.1, 3.55)), Vector((sx * 1.85, 1.0, 2.85)), Vector((sx * 1.2, 0.85, 2.45))]
        bones.append(tube_pts([(*sh, 0.08), (*el, 0.07), (*wr, 0.055)], 'arm', 8))
        for t in tips:
            bones.append(tube_pts([(*wr, 0.045), (*(wr.lerp(t, 0.5) + Vector((0, 0.03, 0))), 0.03), (*t, 0.01)], 'finger', 6))
        bones.append(tube_pts([(*wr, 0.03), (*(wr + Vector((sx * 0.08, 0, 0.18))), 0.02), (*(wr + Vector((sx * 0.02, 0, 0.3))), 0.002)], 'claw', 6))
        ring = [sh, el, wr] + tips + [Vector((sx * 0.35, 0.62, 2.7))]
        bm = bmesh.new()                                 # the membrane: a fan from the wrist, scalloped edges
        edge = []
        for a, b in zip(tips + [ring[-1]], tips[1:] + [ring[-1], sh]):
            for k in range(6):
                t = k / 6
                p = a.lerp(b, t)
                inward = (wr - p).normalized() * 0.22 * math.sin(math.pi * t)
                edge.append(p + inward * (0 if b is sh else 1))
        cen = bm.verts.new(wr.lerp(sh, 0.3) + Vector((0, 0.02, -0.4)))
        vs = [bm.verts.new(p) for p in edge]
        top = [bm.verts.new(p) for p in (sh, el, wr)]
        chain = vs + top
        for i in range(len(chain) - 1):
            bm.faces.new((cen, chain[i], chain[i + 1]))
        bm.faces.new((cen, chain[-1], chain[0]))
        o = obj_from_bm(bm, 'membrane')
        subsurf(o, 1)
        solidify(o, 0.03, 0)
        set_uv(o, lambda p: (p.x * 2, p.z * 2))
        paint(o, lambda p: 0.75 + 0.25 * smooth(2.4, 4.4, p.z))
        skin.append(o)
    return {'tint': [matl(o, M_fabric('#d8d8d8', 70, 0.12, False)) for o in skin], 'fixed': [matl(o, M_plain('#2a2230')) for o in bones]}


@item('back', 'fairy')
def fairy():
    """butterfly-fairy wings: four glowing lobes with dark veins at the edge"""
    out = []
    for sx in (-1, 1):
        for (cx, cz, rx, rz, tilt) in ((0.85, 4.05, 0.85, 0.62, 0.45), (0.62, 2.95, 0.5, 0.42, -0.5)):
            pts = []
            for i in range(28):
                a = 2 * math.pi * i / 28
                r = 1 + 0.12 * math.cos(3 * a)
                x, z = math.cos(a) * rx * r, math.sin(a) * rz * r
                x, z = x * math.cos(tilt) - z * math.sin(tilt), x * math.sin(tilt) + z * math.cos(tilt)
                pts.append((sx * (cx + x), BY + 0.25 + 0.12 * (cx + x), cz + z))
            if sx < 0:
                pts = pts[::-1]
            o = flat_shape(pts, 0.03, 'wing')
            subsurf(o, 1)
            c = Vector((sx * cx, 0, cz))
            paint(o, lambda p, c=c, rx=rx, rz=rz: 0.55 + 0.45 * (1 - smooth(0.75, 1.0, math.hypot((p.x - c.x) / rx, (p.z - c.z) / rz))))
            out.append(o)
    return {'glow': [matl(o, M_zgrad('#7fe7ff', '#ff8ff0', 2.5, 4.6)) for o in out]}


# ---------------------------------------------------------------- packs

@item('back', 'backpack')
def backpack():
    bag = rounded_box((1.5, 0.62, 1.75), (0, BY + 0.33, 3.0), 0.22, 6, 'bag')
    warp(bag, lambda p: p + Vector((0, 0.06 * smooth(3.3, 3.9, p.z) * -1, 0)))
    pocket = rounded_box((1.0, 0.24, 0.7), (0, BY + 0.68, 2.62), 0.12, 5, 'pocket')
    paint(bag, lambda p: 0.82 + 0.18 * smooth(2.1, 3.9, p.z))
    zip_lines = []
    zip_lines.append(tube_pts([(-0.6, BY + 0.64, 3.62, 0.022), (0, BY + 0.66, 3.82, 0.022), (0.6, BY + 0.64, 3.62, 0.022)], 'zip', 6))
    zip_lines.append(tube_pts([(-0.42, BY + 0.81, 2.92, 0.018), (0.42, BY + 0.81, 2.92, 0.018)], 'zip', 6))
    pulls = [rounded_box((0.06, 0.03, 0.14), (x, BY + 0.69, z), 0.02, 2, 'pull') for x, z in ((0.3, 3.7), (0.2, 2.85))]
    straps = []
    for sx in (-1, 1):
        straps.append(tube_pts([(sx * 0.5, BY + 0.1, 3.7, 0.06), (sx * 0.55, 0.3, 4.06, 0.06), (sx * 0.55, -0.3, 4.06, 0.06), (sx * 0.55, -0.56, 3.7, 0.06), (sx * 0.58, -0.56, 2.6, 0.06)], 'strap', 8))
    handle = tube_pts([(-0.2, BY + 0.25, 3.85, 0.04), (0, BY + 0.3, 4.05, 0.04), (0.2, BY + 0.25, 3.85, 0.04)], 'handle', 6)
    cloth = M_fabric('#e0e0e0', 80, 0.1)
    return {'tint': [matl(bag, cloth), matl(pocket, cloth)], 'fixed': [matl(o, M_fabric('#2d2d33', 110, 0.2)) for o in straps + [handle] + zip_lines], 'metal': [matl(o, M_metal('#c9ced6')) for o in pulls]}


@item('back', 'cape')
def cape():
    bm = bmesh.new()
    nx, nz = 16, 18
    rows = []
    for j in range(nz + 1):
        t = j / nz
        z = 3.95 - 2.75 * t
        hw = 0.95 + 0.45 * t
        row = []
        for i in range(nx + 1):
            u = -1 + 2 * i / nx
            x = u * hw
            y = BY + 0.08 + 0.05 * (1 - u * u) + 0.25 * t * t + 0.06 * math.sin(u * 7) * t
            row.append(bm.verts.new((x, y, z)))
        rows.append(row)
    for j in range(nz):
        for i in range(nx):
            bm.faces.new((rows[j][i], rows[j + 1][i], rows[j + 1][i + 1], rows[j][i + 1]))
    o = obj_from_bm(bm, 'cape')
    solidify(o, 0.05, 0)
    subsurf(o, 1)
    set_uv(o, lambda p: (p.x * 2, p.z * 2))
    paint(o, lambda p: 0.78 + 0.22 * (0.5 + 0.5 * math.sin(p.x * 7)) * smooth(1.2, 3.6, 4.9 - p.z))
    collar = tube_pts([(-0.95, 0.1, 4.02, 0.07), (-0.8, 0.55, 4.05, 0.08), (0, 0.62, 4.08, 0.08), (0.8, 0.55, 4.05, 0.08), (0.95, 0.1, 4.02, 0.07)], 'collar', 10)
    clasps = [ellipsoid((sx * 0.92, -0.05, 4.0), (0.08, 0.08, 0.08), name='clasp') for sx in (-1, 1)]
    return {'tint': [matl(o, M_fabric('#dcdcdc', 60, 0.1)), matl(collar, M_fabric('#cfcfcf', 60, 0.1))], 'metal': [matl(c, M_metal('#f2c24b')) for c in clasps]}


@item('back', 'katana')
def katana():
    d = Vector((-0.55, 0, 1.0)).normalized()
    base = Vector((0.65, 0.68, 2.0))
    pt = lambda s: base + d * s
    R = d.to_track_quat('Z', 'Y').to_matrix()
    scab = rounded_box((0.15, 0.1, 2.0), (0, 0, 0), 0.05, 6, 'scabbard')
    warp(scab, lambda p: R @ Vector((p.x, p.y, p.z)) + pt(1.0))
    set_uv(scab, lambda p: (p.x * 3, p.z * 2))
    bands = [cylinder((0, 0, 0), 0.085, 0.085, 0.06, 16, name='band') for _ in range(2)]
    for k, b in enumerate(bands):
        warp(b, lambda p, k=k: R @ p + pt(1.5 + k * 0.25))
    guard = cylinder((0, 0, 0), 0.19, 0.19, 0.05, 6, name='tsuba')
    warp(guard, lambda p: R @ p + pt(2.03))
    hilt = tube_pts([(*pt(2.06), 0.06), (*pt(2.72), 0.055)], 'hilt', 10)
    wraps = [torus((0, 0, 0), 0.062, 0.016, seg=12, ring=5, name='wrap') for _ in range(7)]
    for k, w in enumerate(wraps):
        warp(w, lambda p, k=k: R @ (Matrix.Rotation(0.6 if k % 2 else -0.6, 3, 'X') @ p) + pt(2.12 + k * 0.085))
    cap = ellipsoid(pt(2.75), (0.07, 0.07, 0.05), name='kashira')
    strap = tube_pts([(0.95, 0.52, 2.15, 0.045), (0.1, 0.56, 3.0, 0.045), (-0.8, 0.52, 3.95, 0.045)], 'strap', 8)
    return {'tint': [matl(scab, M_fabric('#e0e0e0', 30, 0.05, False))],
            'fixed': [matl(hilt, M_plain('#1c1c22')), matl(strap, M_fabric('#3b2a1e', 80, 0.2))] + [matl(w, M_plain('#e8e4dc')) for w in wraps],
            'metal': [matl(o, M_metal('#d9b04a')) for o in bands + [guard, cap]]}


@item('back', 'guitar')
def guitar():
    tilt = Matrix.Rotation(-0.5, 3, 'Y')
    cen = Vector((0.05, BY + 0.2, 2.95))
    pts = []
    for i in range(40):
        a = 2 * math.pi * i / 40
        x, z = math.cos(a), math.sin(a)
        rz = 0.62
        rx = 0.5 if z > 0 else 0.6
        waist = 1 - 0.18 * math.exp(-((z - 0.1) / 0.3) ** 2)
        horn = 0.25 * math.exp(-((a - 1.0) / 0.25) ** 2)
        pts.append(Vector((x * rx * waist + horn * 0.4, 0, z * rz + horn)))
    body_pts = [tuple(cen + tilt @ p) for p in pts]
    body = flat_shape(body_pts, 0.16, 'body')
    subsurf(body, 1)
    neck = rounded_box((0.12, 0.08, 1.35), (0, 0, 0), 0.03, 3, 'neck')
    warp(neck, lambda p: tilt @ (p + Vector((0, 0, 1.25))) + cen + Vector((0, 0.17, 0)))
    head = rounded_box((0.2, 0.06, 0.32), (0, 0, 0), 0.04, 3, 'head')
    warp(head, lambda p: tilt @ (p + Vector((0, 0, 2.05))) + cen + Vector((0, 0.17, 0)))
    guard = flat_shape([tuple(cen + tilt @ Vector((x * 0.32, 0, z * 0.3 - 0.15))) for x, z in ((math.cos(a), math.sin(a)) for a in [2 * math.pi * i / 20 for i in range(20)])], 0.02, 'guard')
    warp(guard, lambda p: p + Vector((0, 0.16, 0)))
    pickups = [rounded_box((0.3, 0.03, 0.08), (0, 0, 0), 0.02, 2, 'pickup') for _ in range(2)]
    for k, pu in enumerate(pickups):
        warp(pu, lambda p, k=k: tilt @ (p + Vector((0, 0, 0.1 - k * 0.22))) + cen + Vector((0, 0.19, 0)))
    strings = [tube_pts([(*(cen + tilt @ Vector((x, 0, -0.35)) + Vector((0, 0.2, 0))), 0.006), (*(cen + tilt @ Vector((x * 0.5, 0, 1.9)) + Vector((0, 0.22, 0))), 0.006)], 'string', 4) for x in (-0.04, -0.013, 0.013, 0.04)]
    strap = tube_pts([(0.6, 0.55, 2.3, 0.045), (0.0, 0.56, 3.2, 0.045), (-0.75, 0.52, 3.95, 0.045)], 'strap', 8)
    return {'tint': [matl(body, M_fabric('#e4e4e4', 30, 0.04, False))], 'fixed': [matl(o, M_plain('#5a3a22')) for o in (neck, head)] + [matl(guard, M_plain('#f6f6f6')), matl(strap, M_fabric('#202024', 100, 0.2))] + [matl(o, M_plain('#1a1a1a')) for o in pickups],
            'metal': [matl(o, M_metal('#d0d4da')) for o in strings]}


@item('back', 'jetpack')
def jetpack():
    tanks, metal, glow = [], [], []
    for sx in (-1, 1):
        tanks.append(cylinder((sx * 0.4, 0.9, 3.15), 0.31, 0.31, 1.3, 28, 3, name='tank'))
        tanks.append(ellipsoid((sx * 0.4, 0.9, 3.8), (0.31, 0.31, 0.22), name='top'))
        metal.append(cylinder((sx * 0.4, 0.9, 2.4), 0.17, 0.25, 0.22, 20, name='nozzle'))
        metal += [torus((sx * 0.4, 0.9, z), 0.315, 0.03, name='ring') for z in (3.45, 2.85)]
        flame = cylinder((sx * 0.4, 0.9, 2.08), 0.17, 0.02, 0.45, 16, 3, name='flame')
        set_uv(flame, lambda p: (p.x, (2.3 - p.z) / 0.45))
        glow.append(flame)
    metal.append(rounded_box((1.3, 0.16, 1.5), (0, 0.6, 3.1), 0.06, 4, 'plate'))
    light = ellipsoid((0, 0.7, 3.65), (0.08, 0.04, 0.08), name='light')
    for t in tanks:
        paint(t, lambda p: 0.8 + 0.2 * smooth(2.4, 3.9, p.z))
    return {'tint': [matl(t, M_fabric('#e4e4e4', 40, 0.04, False)) for t in tanks], 'metal': [matl(m, M_metal('#8d939c')) for m in metal],
            'glow': [matl(g, M_grad('#fff0a0', '#ff5a1f', 1.0, 0.05)) for g in glow] + [matl(light, M_plain('#4fff8a'))]}


@item('back', 'teddy')
def teddy():
    fur = M_fabric('#e2e2e2', 110, 0.22, False)
    body = ellipsoid((0, 0.9, 2.85), (0.55, 0.36, 0.62), seg=24, rings=14, name='body')
    head = ellipsoid((0, 0.94, 3.7), (0.47, 0.37, 0.41), seg=24, rings=14, name='head')
    ears = [ellipsoid((sx * 0.37, 0.97, 4.03), (0.15, 0.08, 0.15), name='ear') for sx in (-1, 1)]
    limbs = [ellipsoid((sx * 0.52, 0.97, 3.05), (0.15, 0.14, 0.3), rot=(0, sx * 0.6, 0), name='arm') for sx in (-1, 1)]
    limbs += [ellipsoid((sx * 0.3, 1.0, 2.28), (0.17, 0.17, 0.2), name='leg') for sx in (-1, 1)]
    for o in [body, head] + ears + limbs:
        bumpy(o, 0.015, 20)
    muzzle = ellipsoid((0, 1.27, 3.62), (0.17, 0.1, 0.12), name='muzzle')
    belly = ellipsoid((0, 1.2, 2.8), (0.33, 0.12, 0.4), name='belly')
    inner = [ellipsoid((sx * 0.37, 1.04, 4.03), (0.09, 0.03, 0.09), name='inner') for sx in (-1, 1)]
    eyes = [ellipsoid((sx * 0.17, 1.27, 3.8), (0.055, 0.04, 0.065), name='eye') for sx in (-1, 1)]
    nose = ellipsoid((0, 1.37, 3.66), (0.06, 0.03, 0.04), name='nose')
    bow = [ellipsoid((sx * 0.14, 1.12, 3.3), (0.13, 0.05, 0.08), rot=(0, sx * 0.3, 0), name='bow') for sx in (-1, 1)] + [ellipsoid((0, 1.14, 3.3), (0.05, 0.05, 0.05), name='knot')]
    straps = [tube_pts([(sx * 0.62, 0.5, 4.0, 0.05), (sx * 0.62, 0.5, 3.2, 0.05), (sx * 0.55, 0.52, 2.4, 0.05)], 'strap', 8) for sx in (-1, 1)]
    return {'tint': [matl(o, fur) for o in [body, head] + ears + limbs],
            'fixed': [matl(o, M_fabric('#f3e2c7', 110, 0.12, False)) for o in [muzzle, belly] + inner] + [matl(o, M_plain('#1a1a1a')) for o in eyes + [nose]]
            + [matl(s, M_fabric('#3b3b44', 80, 0.15)) for s in straps] + [matl(o, M_plain('#e8334a')) for o in bow]}


@item('back', 'skateboard')
def skateboard():
    tilt = Matrix.Rotation(0.32, 3, 'Y')
    c = Vector((0.0, BY + 0.12, 2.95))
    deck = rounded_box((0.62, 0.07, 2.2), (0, 0, 0), 0.03, 6, 'deck')
    from common import cut
    warp(deck, lambda p: Vector((p.x, p.y - 0.16 * smooth(0.82, 1.1, abs(p.z)), p.z)))
    warp(deck, lambda p: Vector((p.x * (1 - 0.35 * smooth(0.85, 1.1, abs(p.z)) ** 2), p.y, p.z)))
    warp(deck, lambda p: tilt @ p + c)
    set_uv(deck, lambda p: (p.x * 2, p.z * 1.5))
    paint(deck, lambda p: 0.75 + 0.25 * (0.5 + 0.5 * math.sin((tilt.transposed() @ (p - c)).z * 9)))
    grip = rounded_box((0.58, 0.02, 1.7), (0, -0.04, 0), 0.01, 4, 'grip')
    warp(grip, lambda p: tilt @ p + c)
    trucks, wheels = [], []
    for z in (-0.68, 0.68):
        t = rounded_box((0.5, 0.1, 0.12), (0, 0.08, z), 0.03, 3, 'truck')
        warp(t, lambda p: tilt @ p + c)
        trucks.append(t)
    for z in (-0.68, 0.68):
        for sx in (-1, 1):
            w = cylinder((sx * 0.28, 0.15, z), 0.1, 0.1, 0.1, 16, rot=(0, math.pi / 2, 0), name='wheel')
            warp(w, lambda p: tilt @ p + c)
            wheels.append(w)
    return {'tint': [matl(deck, M_stripes('#ffffff', '#cfcfcf', 3.0, 1))], 'fixed': [matl(grip, M_fabric('#1f1f22', 200, 0.3)), *[matl(w, M_plain('#f3e9c9')) for w in wheels]], 'metal': [matl(t, M_metal('#b9bec7')) for t in trucks]}
