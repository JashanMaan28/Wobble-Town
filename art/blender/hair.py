# Hairstyles: chunky sculpted clumps over a scalp cap, painted (darker roots and undersides, strand lines, a
# highlight band) and tinted by the player's hair colour in game ("gloss": shiny). Ties, bows and clips are "fixed".
# Directions are (az, el): az 0 is the face, 90 the avatar's left, 180 the back; el is up from the head centre.
# Free points are given relative to the head centre with R(x, y, z): -y is forward, the torso's top is at z -0.68.

import math
import random

from mathutils import Vector

from common import (C, M_hair, M_plain, M_dots, M_metal, arc, bumpy, dirv, ellipsoid, hair_cap, hairline, item, lerp, lock,
                    matl, on_head, paint, set_uv, smooth, subsurf, torus)


def jit(a=1.0):
    return random.uniform(-a, a)


def R(x, y, z):
    return C + Vector((x, y, z))


def bangs(spec, w=0.3, th=0.13, off=0.1, top=78):
    """front locks: (az of the tip, el of the tip, sideways sweep in degrees)"""
    out = []
    for az, tel, sw in spec:
        p = arc((az * 0.3, top), (az * 0.8 + sw * 0.3, 44), 3, 0.06, off) + [on_head(az + sw * 0.7, (44 + tel) / 2, off + 0.01), on_head(az + sw, tel, off - 0.02)]
        out.append(lock(p, w + jit(0.03), th, name='bang'))
    return out


def drape(az, el_end, ext=(), w=0.34, th=0.15, top=84, off0=0.09, off1=0.13, n=4, az_top=None, **kw):
    """a lock from near the crown over the scalp to (az, el_end), then on through the free points `ext`"""
    a0 = az if az_top is None else az_top
    return lock(arc((a0, top), (az, el_end), n, off0, off1, ext), w, th, **kw)


def cover(n=10, el_end=40, w=0.36, th=0.15, skip_front=0, off1=0.13, top=84):
    """locks over the top of the head, all round (or not over the face: skip_front degrees either side)"""
    out = []
    for k in range(n):
        az = -180 + 360 * (k + 0.5) / n + jit(5)
        if abs(az) < skip_front:
            continue
        out.append(drape(az, el_end + jit(4), (), w, th, top, off1=off1))
    return out


def sides(spec, w=0.34, th=0.15, off=0.13, flick=0.08):
    """side and back locks: (az, el of the last scalp point, free z of the tip, outwards flick)"""
    out = []
    for az, el, tz, fl in spec:
        d = dirv(az, 0)
        p0 = on_head(az, el, off)
        tip = Vector((p0.x + d.x * (fl + flick), p0.y + d.y * (fl + flick), C.z + tz))
        mid = p0.lerp(tip, 0.5) + d * 0.04
        out.append(lock(arc((az * 0.75 if abs(az) < 140 else az, 70), (az, el), 3, 0.08, off) + [mid, tip], w + jit(0.02), th, name='side'))
    return out


# ================================================================ short

@item('hair', 'messy')
def messy():
    """messy anime: tousled top, bangs over the eyes, flicks at the nape"""
    H = M_hair()
    parts = [matl(hair_cap(front=0.36, side=0.02, back=-0.45), H)]
    parts += bangs([(-44, 24, -10), (-26, 15, 8), (-9, 21, -6), (8, 13, 7), (25, 19, -5), (42, 25, 12)], 0.3)
    for sx in (-1, 1):
        for k, az in enumerate((62, 84, 106, 128)):
            a = sx * (az + jit(4))
            parts.append(lock(arc((a * 0.7, 62), (a, 25), 3, 0.07, 0.11) + [on_head(a + sx * 4, -8, 0.13), on_head(a + sx * 8, -26 - 4 * (k % 2), 0.2)], 0.32, 0.14, name='side'))
    for k in range(7):
        a = 150 + k * 10 + jit(3)
        parts.append(lock(arc((a, 66), (a, 20), 3, 0.08, 0.12) + [on_head(a + jit(6), -18, 0.14), on_head(a + jit(10), -40 - 6 * (k % 2), 0.24)], 0.3, 0.14, name='back'))
    for k in range(8):                                   # the top, swirling from the crown
        a = k * 45 + jit(8)
        parts.append(lock(arc((180, 70), (a, 80), 3, 0.08, 0.15) + [on_head(a + 30, 66, 0.22)], 0.38, 0.15, name='top'))
    return {'gloss': parts}


@item('hair', 'kpop')
def kpop():
    """curtain fringe: parted in the middle, swept to both sides, a smooth full back"""
    H = M_hair(lines=0.8)
    parts = [matl(hair_cap(front=0.38, side=-0.05, back=-0.5), H)]
    for sx in (-1, 1):
        for a1, tel, w in ((14, 26, 0.3), (30, 14, 0.32), (50, 2, 0.32)):
            parts.append(lock(arc((sx * 4, 80), (sx * (a1 * 0.6), 52), 3, 0.07, 0.12) + [on_head(sx * a1, 30, 0.13), on_head(sx * (a1 + 8), tel, 0.12), on_head(sx * (a1 + 14), tel - 14, 0.1)], w, 0.14, name='curtain'))
        for az in (70, 92, 114, 136):
            a = sx * az
            parts.append(lock(arc((sx * 10, 85), (a, 30), 4, 0.08, 0.13) + [on_head(a + sx * 2, -10, 0.14), on_head(a + sx * 5, -32, 0.14)], 0.36, 0.15, name='side'))
    for k in range(6):
        a = 155 + k * 10
        parts.append(lock(arc((a - 150, 86), (a, 30), 4, 0.09, 0.13) + [on_head(a, -15, 0.14), on_head(a + jit(4), -45, 0.17)], 0.36, 0.15, name='back'))
    return {'gloss': parts}


@item('hair', 'spiky')
def spiky():
    """hero spikes, swept up and back"""
    H = M_hair()
    parts = [matl(hair_cap(front=0.4, side=0.05, back=-0.35), H)]
    parts += bangs([(-34, 24, -14), (-10, 16, 4), (14, 20, 12), (36, 28, 16)], 0.32, 0.15)
    parts += cover(9, 45, 0.4, 0.15, skip_front=30)
    spikes = [(0, 72, 0.9, 32), (-42, 64, 0.8, 20), (42, 64, 0.8, 20), (-82, 48, 0.72, 4), (82, 48, 0.72, 4), (-125, 42, 0.75, -4), (125, 42, 0.75, -4),
              (180, 45, 0.8, -8), (-155, 62, 0.85, 10), (155, 62, 0.85, 10), (-100, 74, 0.85, 25), (100, 74, 0.85, 25), (180, 76, 0.9, 30)]
    for az, el, L, up in spikes:
        root = on_head(az, el, 0.05)
        d = dirv(az + jit(6), el + up)
        tip = root + d * L + Vector((0, 0.12, 0.12))
        mid = root.lerp(tip, 0.45) + d * 0.03
        parts.append(lock([root, mid, tip], 0.3, 0.26, sharp=1.25, root=1.0, belly=0.25, flat=1.0, name='spike'))
    return {'gloss': parts}


@item('hair', 'fluffy')
def fluffy():
    """soft and full: fat, rounded clumps lying in layers, ends turned under"""
    H = M_hair(lines=0.7)
    parts = [matl(hair_cap(front=0.36, side=0.0, back=-0.45, off=0.06), H)]
    parts += bangs([(-42, 26, -6), (-22, 18, 4), (-2, 24, -3), (18, 17, 5), (38, 25, 8)], 0.36, 0.2, 0.15)
    for k in range(13):                                  # the outer layer, all round but the face
        az = 50 + k * 20.8 + jit(4)
        p = arc((az * 0.3 if az < 180 else (az - 360) * 0.3, 84), (az, 28), 4, 0.12, 0.22) + [on_head(az + jit(5), -4, 0.22), on_head(az + jit(8), -22, 0.12)]
        parts.append(lock(p, 0.44, 0.22, sharp=2.6, belly=0.3, flat=0.7, name='puff'))
    for k in range(9):                                   # a fuller top layer
        az = 360 * k / 9 + jit(10)
        p = arc((az + 160, 70), (az, 66), 3, 0.18, 0.24) + [on_head(az + jit(6), 46, 0.2)]
        parts.append(lock(p, 0.46, 0.22, sharp=2.4, belly=0.4, flat=0.7, name='top'))
    return {'gloss': parts}


@item('hair', 'sidepart')
def sidepart():
    """a neat side part: swept across and back, short at the sides"""
    H = M_hair(lines=0.9)
    parts = [matl(hair_cap(front=0.4, side=-0.05, back=-0.4), H)]
    part = 38                                            # the parting, over the avatar's left eye
    for k in range(7):                                   # swept over to the right
        az = part - 14 - k * 22
        p = arc((part + 5, 60 + k * 3), (az, 72 - k * 2), 3, 0.06, 0.17 - k * 0.008) + [on_head(az - 25, 44, 0.13), on_head(az - 40, 22, 0.1)]
        parts.append(lock(p, 0.38, 0.14, name='sweep'))
    for k in range(4):                                   # the small side, combed down
        az = part + 18 + k * 24
        parts.append(lock(arc((part + 8, 66), (az, 40), 3, 0.06, 0.11) + [on_head(az + 10, 15, 0.09)], 0.34, 0.13, name='left'))
    parts.append(lock(arc((part - 6, 58), (-8, 46), 3, 0.08, 0.2) + [on_head(-22, 40, 0.22), on_head(-34, 30, 0.14)], 0.42, 0.2, name='front'))
    for az in (100, 122, 144, 166, -170, -148, -126, -104, -82):
        parts.append(lock(arc((az * 0.5 + (90 if az > 0 else -90) * 0.3, 80), (az, 30), 4, 0.09, 0.11) + [on_head(az, 0, 0.09), on_head(az + jit(4), -24, 0.07)], 0.36, 0.13, name='back'))
    for sx in (-1, 1):
        parts.append(lock(arc((sx * 60, 50), (sx * 82, 20), 3, 0.06, 0.08) + [on_head(sx * 86, -6, 0.06)], 0.36, 0.1, name='side'))
    return {'gloss': parts}


@item('hair', 'curly')
def curly():
    """a big curly top over short faded sides, a few curls falling on the forehead"""
    H = M_hair(lines=0.4, ring=0.3)
    parts = [matl(hair_cap(front=0.38, side=-0.05, back=-0.4, off=0.03, t=0.05), H)]
    curls = []
    rows = ((90, 1, 0.26), (74, 7, 0.26), (58, 11, 0.25), (42, 13, 0.23), (26, 9, 0.2))
    for ri, (el, n, r0) in enumerate(rows):
        for k in range(n):
            az = 360 * (k + 0.5 * (ri % 2)) / n + jit(6)
            a = abs(((az + 180) % 360) - 180)
            if el <= 42 and 70 < a < 150:
                continue                                 # the faded sides
            if el == 26 and a > 45:
                continue
            p = on_head(az, el, 0.16 + 0.04 * (el > 50))
            r = r0 + jit(0.025)
            b = ellipsoid(p, (r, r, r * 0.9), seg=14, rings=9, name='curl')
            bumpy(b, 0.045, 10, len(curls) * 1.7)
            set_uv(b, lambda q, p=p: (math.atan2(q.y - p.y, q.x - p.x) * 1.0 + (q.z - p.z) * 3, (q.z - p.z) * 3 + math.atan2(q.y - p.y, q.x - p.x) * 0.6))
            paint(b, lambda q, p=p: 0.68 + 0.32 * smooth(-0.18, 0.16, q.z - p.z))
            curls.append(b)
    return {'gloss': parts + curls}


@item('hair', 'buzz')
def buzz():
    """a buzz cut with a little texture"""
    H = M_hair(lines=0.5, ring=0.25)
    cap = hair_cap(front=0.36, side=-0.08, back=-0.42, off=0.05, t=0.07)
    bumpy(subsurf(cap, 1), 0.012, 28)
    return {'gloss': [matl(cap, H)]}


# ================================================================ medium

@item('hair', 'swoop')
def swoop():
    """a long side-swept fringe falling over one eye, spiky at the back"""
    H = M_hair()
    parts = [matl(hair_cap(front=0.38, side=0.0, back=-0.42), H)]
    for k, (az, tel, w) in enumerate(((-16, 4, 0.42), (2, 16, 0.4), (-34, -4, 0.38), (18, 26, 0.36), (-50, 6, 0.32))):
        p = arc((70, 72), (40 - k * 4, 62), 3, 0.08, 0.16) + [on_head(az + 25, 46, 0.18), on_head(az + 8, (tel + 46) / 2, 0.16), on_head(az, tel, 0.11)]
        parts.append(lock(p, w, 0.17, name='fringe'))
    parts += cover(9, 40, 0.38, 0.15, skip_front=50)
    parts += sides([(70, 20, -0.25, 0.04), (100, 15, -0.3, 0.06), (-75, 20, -0.15, 0.02), (-100, 15, -0.25, 0.06),
                    (128, 15, -0.45, 0.12), (154, 15, -0.55, 0.14), (180, 15, -0.6, 0.16), (-154, 15, -0.55, 0.14), (-128, 15, -0.45, 0.12)], 0.32, 0.15)
    return {'gloss': parts}


@item('hair', 'wolfcut')
def wolfcut():
    """wolf cut: a shaggy, layered top and a longer back that flicks out"""
    H = M_hair()
    parts = [matl(hair_cap(front=0.36, side=-0.05, back=-0.55), H)]
    parts += bangs([(-40, 22, -8), (-22, 12, 6), (-5, 18, -5), (12, 10, 6), (30, 18, 8), (46, 26, 10)], 0.28)
    parts += cover(10, 50, 0.4, 0.16, skip_front=35, off1=0.17)
    spec = []
    for k, az in enumerate((65, 85, 105, 125, 145, 165)):
        for sx in (-1, 1):
            spec.append((sx * az, 18, -0.2 - 0.12 * k - 0.06 * (k % 2), 0.12 + 0.02 * k))
    spec.append((180, 18, -0.95, 0.2))
    parts += sides(spec, 0.32, 0.15, 0.14)
    for k in range(10):                                  # a second, shorter layer for the shag
        az = 60 + k * 24
        if az > 300:
            continue
        parts.append(lock(arc((az, 60), (az, 30), 3, 0.15, 0.2) + [on_head(az + jit(8), 8, 0.28)], 0.34, 0.15, name='layer'))
    return {'gloss': parts}


@item('hair', 'bob')
def bob():
    """a rounded bob to the chin with blunt bangs; the ends turn under"""
    H = M_hair(lines=0.8)
    parts = [matl(hair_cap(front=0.38, side=0.0, back=-0.55), H)]
    for k in range(8):                                   # blunt bangs
        az = -42 + k * 12
        parts.append(lock(arc((az * 0.2, 82), (az, 45), 3, 0.08, 0.13) + [on_head(az, 24, 0.12)], 0.26, 0.13, sharp=4, root=0.9, belly=0.1, name='bang'))
    for k in range(16):
        az = 52 + k * 17
        if az > 308:
            continue
        p0 = arc((az * 0.4 if az < 180 else (az - 360) * 0.4, 84), (az, 30), 4, 0.1, 0.16)
        d = dirv(az, 0)
        low = on_head(az, -20, 0.18)
        tip = Vector((low.x - d.x * 0.08, low.y - d.y * 0.08, C.z - 0.5))
        parts.append(lock(p0 + [low, tip], 0.34, 0.16, sharp=3, belly=0.15, name='bob'))
    return {'gloss': parts}


@item('hair', 'messybun')
def messybun():
    """hair pulled up into a messy bun, a few loose strands framing the face"""
    H = M_hair(band=0.42)
    parts = [matl(hair_cap(front=0.4, side=0.05, back=-0.45), H)]
    top = R(0, 0.18, 0.86)
    for k in range(14):                                  # everything combed up to the bun
        az = -180 + 360 * (k + 0.5) / 14
        start = on_head(az, -28 if abs(az) > 110 else 5 if abs(az) > 60 else 40, 0.07)
        mid = on_head(az, 55, 0.1)
        parts.append(lock([start, mid, top + (mid - top) * 0.35], 0.4, 0.12, sharp=1.2, root=1.0, belly=0.1, name='up'))
    for k in range(7):                                   # the bun: lumpy loops round a core
        a = 2 * math.pi * k / 7
        d = Vector((math.cos(a), math.sin(a), 0))
        p = [top + d * 0.06 + Vector((0, 0, 0.02)), top + d * 0.3 + Vector((0, 0, 0.16)), top + d * 0.18 + Vector((-d.y, d.x, 0)) * 0.22 + Vector((0, 0, 0.38))]
        parts.append(lock(p, 0.3, 0.22, sharp=1.6, root=1.0, belly=0.5, flat=1.0, center=top, name='bun'))
    core = ellipsoid(top + Vector((0, 0, 0.2)), (0.3, 0.3, 0.22), name='core')
    parts.append(core)
    for sx in (-1, 1):                                   # loose strands
        parts.append(lock(arc((sx * 25, 45), (sx * 48, 10), 3, 0.1, 0.12) + [on_head(sx * 52, -20, 0.12), R(sx * 0.66, -0.58, -0.45)], 0.2, 0.1, name='strand'))
    parts += bangs([(-24, 30, -8), (8, 34, 6)], 0.26, 0.12)
    return {'gloss': parts}


@item('hair', 'buns')
def buns():
    """space buns with a fringe and face-framing strands"""
    H = M_hair(band=0.45)
    parts = [matl(hair_cap(front=0.38, side=0.05, back=-0.45), H)]
    parts += bangs([(-36, 24, -6), (-14, 18, 4), (8, 20, -4), (28, 22, 6)], 0.3)
    parts += cover(10, 30, 0.38, 0.14, skip_front=40)
    for sx in (-1, 1):
        c = R(sx * 0.48, 0.1, 0.92)
        for k in range(6):                               # a bun wound from locks
            a = 2 * math.pi * k / 6
            d = Vector((math.cos(a), math.sin(a), 0.3)).normalized()
            p = [c + d * 0.05, c + d * 0.24 + Vector((0, 0, 0.06)), c + Vector((-d.y, d.x, 0.5)).normalized() * 0.2 + Vector((0, 0, 0.18))]
            parts.append(lock(p, 0.26, 0.2, sharp=1.6, root=1.0, belly=0.5, flat=1.0, center=c, name='bun'))
        parts.append(ellipsoid(c + Vector((0, 0, 0.1)), (0.26, 0.26, 0.22), name='core'))
        parts.append(lock(arc((sx * 40, 40), (sx * 58, 5), 3, 0.1, 0.12) + [on_head(sx * 60, -25, 0.12), R(sx * 0.68, -0.55, -0.55)], 0.2, 0.1, name='strand'))
    parts += sides([(a, 15, -0.42 - 0.04 * (k % 2), 0.08) for k, a in enumerate((75, 100, 125, 150, 175, -160, -135, -110, -85))], 0.34, 0.15)
    ties = [matl(torus(R(sx * 0.48, 0.1, 0.8), 0.2, 0.055, rot=(0, 0, 0), name='tie'), M_plain('#ff5c8a')) for sx in (-1, 1)]
    return {'gloss': parts, 'fixed': ties}


@item('hair', 'afro')
def afro():
    """a big, round afro"""
    import bmesh
    from common import obj_from_bm, cut
    H = M_hair(lines=0.3, ring=0.25, band=0.75)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * 1.22, v.co.y * 1.15 + 0.15, v.co.z * 1.05 + C.z + 0.42))
    o = obj_from_bm(bm, 'afro')
    cut(o, lambda p: not (p.y < -0.05 and p.z < C.z + 0.4 and abs(p.x) < 0.74) and p.z > C.z - 0.5)
    bumpy(o, 0.11, 4.5, 1.0)
    bumpy(o, 0.04, 11, 3.0)
    from common import solidify
    solidify(o, 0.08)
    set_uv(o, lambda p: (math.atan2(p.y - 0.12, p.x) * 3, (p.z - C.z) * 3))
    paint(o, lambda p: 0.72 + 0.28 * smooth(C.z - 0.3, C.z + 0.9, p.z))
    return {'gloss': [matl(o, H), hair_cap(front=0.4, side=0.0, back=-0.4)]}


# ================================================================ long

def long_back(n=9, tip_z=-1.7, w=0.36, wave=0.0, spread=1.0, y0=0.7):
    """long locks falling down the back, clear of the torso"""
    out = []
    for k in range(n):
        u = (k / (n - 1)) * 2 - 1                        # -1 .. 1 across the back
        az = 180 - u * 62 * spread
        p0 = arc(((az - 180) * 0.3 + 180, 80), (az, 25), 3, 0.09, 0.14)
        side = Vector((u * 0.62 * spread, y0 + 0.08 * (1 - u * u), 0))
        pts = p0 + [on_head(az, -15, 0.16)]
        steps = 4
        for s in range(1, steps + 1):
            t = s / steps
            z = lerp(-0.66, tip_z + 0.08 * (k % 3) - 0.05 * (1 - u * u), t)
            sway = wave * math.sin(t * math.pi * 2.2 + k) * (0.4 + t)
            pts.append(R(side.x * (1 + 0.15 * t) + sway, side.y + 0.03 * t, z))
        out.append(lock(pts, w + jit(0.02), 0.15, sharp=2.2 if not wave else 1.8, root=0.95, belly=0.12, res=3, name='long'))
    return out


def long_front(sx, tip_z=-1.25, w=0.38, wave=0.0, n=2):
    """locks falling in front of the shoulders"""
    out = []
    for k in range(n):
        az = sx * (78 + k * 16)
        pts = arc((sx * 20, 82), (az, 20), 3, 0.09, 0.14) + [on_head(az, -15, 0.15)]
        for s in range(1, 4):
            t = s / 3
            sway = wave * math.sin(t * math.pi * 2 + k) * (0.3 + t)
            pts.append(R(sx * (0.74 + 0.04 * k + 0.05 * t) + sway, -0.25 - 0.32 * t + 0.12 * k, lerp(-0.6, tip_z - 0.1 * k, t)))
        out.append(lock(pts, w, 0.15, sharp=2, belly=0.12, name='front'))
    return out


@item('hair', 'long')
def long_():
    """long and straight, blunt bangs, down past the shoulders"""
    H = M_hair(lines=0.9)
    parts = [matl(hair_cap(front=0.38, side=0.0, back=-0.55), H)]
    for k in range(7):
        az = -36 + k * 12
        parts.append(lock(arc((az * 0.2, 82), (az, 45), 3, 0.08, 0.13) + [on_head(az, 20, 0.12)], 0.26, 0.13, sharp=3.5, root=0.9, belly=0.1, name='bang'))
    for sx in (-1, 1):
        parts += long_front(sx)
        parts.append(lock(arc((sx * 30, 70), (sx * 55, 30), 3, 0.09, 0.13) + [on_head(sx * 58, 0, 0.13), on_head(sx * 60, -30, 0.12)], 0.3, 0.13, name='frame'))
    parts += long_back(9, -1.75)
    parts += cover(8, 40, 0.38, 0.15, skip_front=40)
    return {'gloss': parts}


@item('hair', 'wavy')
def wavy():
    """long beachy waves with a side part"""
    H = M_hair(lines=0.8)
    parts = [matl(hair_cap(front=0.38, side=0.0, back=-0.55), H)]
    for k, (a1, tel) in enumerate(((-12, 24), (-30, 12), (-50, 0))):
        parts.append(lock(arc((30, 78), (a1 * 0.5, 55), 3, 0.08, 0.14) + [on_head(a1, 32, 0.14), on_head(a1 - 10, tel, 0.12)], 0.36, 0.15, name='sweep'))
    parts.append(lock(arc((30, 78), (48, 50), 3, 0.08, 0.13) + [on_head(56, 25, 0.13), on_head(62, 0, 0.12)], 0.32, 0.14, name='sweep'))
    for sx in (-1, 1):
        parts += long_front(sx, -1.4, 0.34, 0.08)
    parts += long_back(9, -1.85, 0.37, 0.09)
    parts += cover(8, 40, 0.4, 0.16, skip_front=45)
    return {'gloss': parts}


@item('hair', 'ponytail')
def ponytail():
    """a high ponytail with a scrunchie and two face-framing strands"""
    H = M_hair(band=0.5)
    parts = [matl(hair_cap(front=0.4, side=0.08, back=-0.45), H)]
    root = R(0, 0.58, 0.55)
    for k in range(16):                                  # combed back to the tie
        az = -180 + 360 * (k + 0.5) / 16
        if abs(az) > 150:
            continue
        p = arc((az, 15 if abs(az) > 50 else 35), (az * 0.6 + (180 if az > 0 else -180) * 0.4, 66), 3, 0.07, 0.1)
        parts.append(lock(p + [root + (p[-1] - root) * 0.3], 0.38, 0.12, sharp=1.3, root=1.0, belly=0.1, name='back'))
    for k in range(4):                                   # the tail, several twisting clumps
        a = 2 * math.pi * k / 4
        o = Vector((math.cos(a) * 0.08, 0, math.sin(a) * 0.08))
        pts = [root + o, R(0, 0.95, 0.5) + o * 1.4, R(0, 1.15, 0.05) + o * 1.6, R(0.04, 1.1, -0.55) + o * 1.4, R(0.1, 0.96, -1.1) + o * 0.8]
        parts.append(lock(pts, 0.3, 0.24, sharp=1.7, root=1.0, belly=0.35, flat=1.0, center=R(0, 1.0, 0.2), twist=1.2, name='tail'))
    for sx in (-1, 1):
        parts.append(lock(arc((sx * 20, 60), (sx * 48, 18), 3, 0.08, 0.12) + [on_head(sx * 54, -12, 0.12), R(sx * 0.68, -0.58, -0.5)], 0.22, 0.11, name='strand'))
    parts += bangs([(-20, 34, -10), (14, 36, 10)], 0.3, 0.13)
    tie = torus(R(0, 0.66, 0.55), 0.15, 0.07, rot=(0, math.pi / 2, math.pi / 2 - 0.5), name='tie')
    return {'gloss': parts, 'fixed': [matl(tie, M_plain('#ff5c8a'))]}


@item('hair', 'twintails')
def twintails():
    """twin tails tied high with bows, a fringe in front"""
    H = M_hair(band=0.5)
    parts = [matl(hair_cap(front=0.38, side=0.05, back=-0.45), H)]
    parts += bangs([(-40, 26, -6), (-20, 16, 5), (0, 22, -4), (20, 16, 6), (40, 26, 8)], 0.3)
    parts += cover(10, 30, 0.38, 0.14, skip_front=40)
    parts += sides([(a, 15, -0.42 - 0.04 * (k % 2), 0.08) for k, a in enumerate((115, 140, 165, -170, -145, -120))], 0.36, 0.15)
    bows = []
    for sx in (-1, 1):
        root = R(sx * 0.7, 0.24, 0.52)
        for k in range(3):
            a = 2 * math.pi * k / 3
            o = Vector((0, math.cos(a) * 0.07, math.sin(a) * 0.07))
            pts = [root + o, R(sx * 1.0, 0.3, 0.42) + o * 1.5, R(sx * 1.2, 0.35, 0.0) + o * 1.6, R(sx * 1.15, 0.32, -0.7) + o * 1.3, R(sx * 1.02, 0.28, -1.3) + o * 0.6]
            parts.append(lock(pts, 0.28, 0.24, sharp=1.7, root=1.0, belly=0.35, flat=1.0, center=R(sx * 1.05, 0.3, 0.0), twist=1.0, name='tail'))
        for side in (-1, 1):                             # the bow: two loops and a knot
            lp = torus(Vector((0, 0, 0)), 0.11, 0.05, seg=20, ring=8, name='loop')
            from common import warp
            warp(lp, lambda p, side=side, root=root: root + Vector((sx * 0.05, side * 0.16 + p.x * 1.0, 0.12 + p.y * 1.3)))
            bows.append(lp)
        bows.append(ellipsoid(root + Vector((sx * 0.05, 0, 0.12)), (0.08, 0.08, 0.08), name='knot'))
    return {'gloss': parts, 'fixed': [matl(b, M_dots('#e8334a', '#ffffff', 30, 0.18)) for b in bows]}
