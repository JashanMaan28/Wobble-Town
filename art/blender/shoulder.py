# Shoulder pets, body space: they sit on the avatar's left shoulder (the top of the left arm, x 1.5, height 4),
# looking forward (-y). Painted in their own colours.

import math

from mathutils import Matrix, Vector

from common import (M_fabric, M_grad, M_plain, M_zgrad, bumpy, cylinder, ellipsoid, item, lock, matl, paint, smooth, subsurf,
                    tube_pts, warp)

S = Vector((1.45, 0.05, 4.0))     # where a pet sits


def P(x, y, z):
    return S + Vector((x, y, z))


def eyes(c, dx, r=0.05, shine=True, look=-1):
    """two black eyes (with a white glint) on a face at c, dx apart"""
    out, glint = [], []
    for sx in (-1, 1):
        e = c + Vector((sx * dx, 0, 0))
        out.append(ellipsoid(e, (r, r * 0.5, r * 1.3), seg=10, rings=8, name='eye'))
        if shine:
            glint.append(ellipsoid(e + Vector((sx * r * 0.3 + r * 0.25, look * r * 0.45, r * 0.45)), (r * 0.35, r * 0.2, r * 0.35), seg=8, rings=6, name='glint'))
    return out, glint


def fur(o, amt=0.008):
    return bumpy(o, amt, 30)


@item('shoulder', 'kitty')
def kitty():
    orange, white = M_fabric('#f5a142', 110, 0.14, False), M_fabric('#fff6ea', 110, 0.08, False)
    body = fur(ellipsoid(P(0, 0.05, 0.24), (0.24, 0.27, 0.25), seg=20, rings=12, name='body'))
    head = fur(ellipsoid(P(0, -0.12, 0.58), (0.25, 0.22, 0.21), seg=20, rings=12, name='head'))
    stripes = lambda p: 1 - 0.3 * smooth(0.6, 0.9, math.sin(p.z * 34 + p.x * 6))
    for o in (body, head):
        paint(o, stripes)
    ears = []
    for sx in (-1, 1):
        e = cylinder((0, 0, 0), 0.1, 0.01, 0.16, 10, 2, name='ear')
        warp(e, lambda p, sx=sx: Matrix.Rotation(-sx * 0.35, 3, 'Y') @ Vector((p.x, p.y * 0.55, p.z)) + P(sx * 0.15, -0.12, 0.8))
        ears.append(e)
    muzzle = ellipsoid(P(0, -0.32, 0.53), (0.11, 0.05, 0.07), name='muzzle')
    belly = ellipsoid(P(0, -0.15, 0.22), (0.16, 0.1, 0.18), name='belly')
    paws = [ellipsoid(P(sx * 0.1, -0.2, 0.04), (0.07, 0.09, 0.05), name='paw') for sx in (-1, 1)]
    tail = tube_pts([(1.45 + 0.18, 0.3, 4.08, 0.05), (1.45 + 0.38, 0.32, 4.2, 0.045), (1.45 + 0.4, 0.25, 4.5, 0.04), (1.45 + 0.3, 0.2, 4.62, 0.035)], 'tail', 8)
    paint(tail, stripes)
    ev, gl = eyes(P(0, -0.315, 0.64), 0.09)
    nose = ellipsoid(P(0, -0.37, 0.57), (0.03, 0.015, 0.02), name='nose')
    return {'fixed': [matl(o, orange) for o in [body, head, tail] + ears] + [matl(o, white) for o in [muzzle, belly] + paws] + [matl(o, M_plain('#141414')) for o in ev] + [matl(o, M_plain('#ffffff')) for o in gl] + [matl(nose, M_plain('#ff8aa6'))]}


@item('shoulder', 'duck')
def duck():
    yel = M_plain('#ffd93b')
    body = ellipsoid(P(0, 0.02, 0.2), (0.25, 0.32, 0.2), seg=20, rings=12, name='body')
    warp(body, lambda p: p + Vector((0, 0, 0.12 * max(0, p.y - S.y - 0.1) ** 1.5 * 4)))
    head = ellipsoid(P(0, -0.12, 0.5), (0.18, 0.17, 0.17), seg=20, rings=12, name='head')
    beak = ellipsoid(P(0, -0.31, 0.46), (0.1, 0.08, 0.045), name='beak')
    wings = [ellipsoid(P(sx * 0.23, 0.05, 0.22), (0.05, 0.18, 0.11), rot=(0.3, 0, 0), name='wing') for sx in (-1, 1)]
    for o in (body, head):
        paint(o, lambda p: 0.82 + 0.18 * smooth(S.z, S.z + 0.6, p.z))
    ev, gl = eyes(P(0, -0.27, 0.56), 0.08, 0.035)
    return {'fixed': [matl(o, yel) for o in [body, head] + wings] + [matl(beak, M_plain('#ff8a1f'))] + [matl(o, M_plain('#141414')) for o in ev] + [matl(o, M_plain('#ffffff')) for o in gl]}


@item('shoulder', 'parrot')
def parrot():
    body = ellipsoid(P(0, 0.05, 0.3), (0.17, 0.17, 0.27), rot=(-0.25, 0, 0), seg=18, rings=12, name='body')
    head = ellipsoid(P(0, -0.04, 0.64), (0.15, 0.16, 0.15), seg=18, rings=12, name='head')
    beak = tube_pts([(1.45, -0.18, 4.66, 0.06), (1.45, -0.26, 4.62, 0.045), (1.45, -0.27, 4.52, 0.012)], 'beak', 8)
    wings = []
    for sx in (-1, 1):
        w = lock([P(sx * 0.15, -0.02, 0.45), P(sx * 0.17, 0.12, 0.25), P(sx * 0.12, 0.25, 0.0)], 0.13, 0.05, sharp=1.6, root=1.0, belly=0.3, flat=1.0, up=(sx, 0, 0), name='wing')
        paint(w, lambda p: 1.0)
        wings.append(w)
    tail = []
    for k, (dx, c) in enumerate(((-0.04, '#e8343a'), (0.0, '#2f7fe8'), (0.04, '#ffd23a'))):
        t = lock([P(dx, 0.18, 0.1), P(dx * 2, 0.3, -0.25), P(dx * 3, 0.36, -0.7 + 0.08 * abs(k - 1))], 0.06, 0.02, sharp=2, root=1.0, belly=0.2, flat=1.0, up=(0, 1, 0), name='tail')
        paint(t, lambda p: 1.0)
        tail.append(matl(t, M_plain(c)))
    ev, gl = eyes(P(0, -0.15, 0.7), 0.08, 0.03)
    patch = [ellipsoid(P(sx * 0.08, -0.145, 0.7), (0.055, 0.02, 0.06), name='patch') for sx in (-1, 1)]
    return {'fixed': [matl(body, M_zgrad('#2fbf4a', '#ff4040', S.z + 0.05, S.z + 0.5)), matl(head, M_plain('#ff4040')), matl(beak, M_plain('#f6e7c8'))]
            + [matl(w, M_grad('#2f7fe8', '#2fbf4a', 1.0, 0.1)) for w in wings] + tail + [matl(o, M_plain('#ffffff')) for o in patch]
            + [matl(o, M_plain('#141414')) for o in ev] + [matl(o, M_plain('#ffffff')) for o in gl]}


@item('shoulder', 'froggy')
def froggy():
    green = M_plain('#6cc644')
    body = ellipsoid(P(0, 0.0, 0.18), (0.27, 0.26, 0.19), seg=20, rings=12, name='body')
    head = ellipsoid(P(0, -0.1, 0.36), (0.25, 0.2, 0.15), seg=20, rings=12, name='head')
    bumps = [ellipsoid(P(sx * 0.13, -0.14, 0.5), (0.1, 0.1, 0.1), name='bump') for sx in (-1, 1)]
    legs = [ellipsoid(P(sx * 0.24, 0.05, 0.08), (0.08, 0.16, 0.08), name='leg') for sx in (-1, 1)]
    belly = ellipsoid(P(0, -0.18, 0.17), (0.17, 0.1, 0.12), name='belly')
    for o in [body, head] + bumps:
        paint(o, lambda p: 0.85 + 0.15 * smooth(S.z, S.z + 0.5, p.z))
    ev, gl = eyes(P(0, -0.22, 0.52), 0.13, 0.045)
    mouth = tube_pts([(1.45 - 0.12, -0.3, 4.33, 0.012), (1.45, -0.31, 4.3, 0.012), (1.45 + 0.12, -0.3, 4.33, 0.012)], 'mouth', 6)
    cheeks = [ellipsoid(P(sx * 0.17, -0.27, 0.33), (0.045, 0.015, 0.03), name='cheek') for sx in (-1, 1)]
    return {'fixed': [matl(o, green) for o in [body, head] + bumps + legs] + [matl(belly, M_plain('#e9f7c9'))] + [matl(o, M_plain('#141414')) for o in ev + [mouth]]
            + [matl(o, M_plain('#ffffff')) for o in gl] + [matl(o, M_plain('#ff8fa8')) for o in cheeks]}


@item('shoulder', 'slime')
def slime():
    body = ellipsoid(P(0, 0, 0.22), (0.3, 0.28, 0.26), seg=24, rings=14, name='slime')
    warp(body, lambda p: p + Vector((0, 0, -0.08 * max(0, S.z + 0.22 - p.z) * 3)) if p.z < S.z + 0.22 else Vector((p.x, p.y, p.z + 0.1 * smooth(S.z + 0.2, S.z + 0.48, p.z) * (1 - min(1, ((p.x - S.x) ** 2 + (p.y - S.y) ** 2) * 12)))))
    paint(body, lambda p: (0.75 + 0.25 * smooth(S.z, S.z + 0.5, p.z),) * 3)
    shine = ellipsoid(P(-0.12, -0.14, 0.4), (0.06, 0.03, 0.09), rot=(0.6, 0, 0.6), name='shine')
    ev, gl = eyes(P(0, -0.27, 0.3), 0.1, 0.045)
    return {'fixed': [matl(body, M_zgrad('#2ea8ff', '#8fe3ff', S.z, S.z + 0.5)), matl(shine, M_plain('#ffffff'))] + [matl(o, M_plain('#0f1b3d')) for o in ev] + [matl(o, M_plain('#ffffff')) for o in gl]}


@item('shoulder', 'dragon')
def dragon():
    purple = M_plain('#8e5bd9')
    body = ellipsoid(P(0, 0.05, 0.24), (0.2, 0.25, 0.24), seg=20, rings=12, name='body')
    head = ellipsoid(P(0, -0.12, 0.58), (0.2, 0.22, 0.18), seg=20, rings=12, name='head')
    snout = ellipsoid(P(0, -0.3, 0.53), (0.13, 0.1, 0.09), name='snout')
    belly = ellipsoid(P(0, -0.13, 0.22), (0.13, 0.1, 0.18), name='belly')
    horns = [tube_pts([(1.45 + sx * 0.1, -0.05, 4.72, 0.035), (1.45 + sx * 0.14, 0.05, 4.86, 0.02), (1.45 + sx * 0.12, 0.14, 4.92, 0.004)], 'horn', 6) for sx in (-1, 1)]
    wings = []
    for sx in (-1, 1):
        w = lock([P(sx * 0.12, 0.2, 0.42), P(sx * 0.35, 0.28, 0.62), P(sx * 0.5, 0.3, 0.5)], 0.18, 0.02, sharp=1.4, root=0.6, belly=0.6, flat=1.0, up=(0, 1, 0), name='wing')
        paint(w, lambda p: 1.0)
        wings.append(w)
    tail = tube_pts([(1.45, 0.28, 4.08, 0.07), (1.45 + 0.2, 0.4, 4.0, 0.05), (1.45 + 0.35, 0.35, 3.85, 0.03), (1.45 + 0.42, 0.3, 3.7, 0.01)], 'tail', 8)
    ev, gl = eyes(P(0, -0.27, 0.64), 0.09, 0.04)
    for o in (body, head, snout):
        paint(o, lambda p: 0.82 + 0.18 * smooth(S.z, S.z + 0.7, p.z))
    return {'fixed': [matl(o, purple) for o in [body, head, snout, tail]] + [matl(belly, M_plain('#ffd27a'))] + [matl(o, M_plain('#fff1d6')) for o in horns]
            + [matl(w, M_grad('#6d3fb8', '#ff9bd2', 1.0, 0.1)) for w in wings] + [matl(o, M_plain('#141414')) for o in ev] + [matl(o, M_plain('#ffffff')) for o in gl]}
