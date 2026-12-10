# The Stone Brute: slow, heavy, a test of single-target damage. Built with ../foe.py.
#
# A hulking ogre of rock: a boulder of a chest and shoulders, a small head sunk in front with glowing yellow eyes
# under a heavy brow and an underbite, huge arms ending in fists that nearly drag on the ground, stubby legs. Moss
# grows on his shoulders and crown, and cracks run across his chest.

BRUTE_STONE = hx('#8a8478')
BRUTE_DARK = hx('#4a463e')


def brute(c):
    F = Foe('brute', c)
    A = F.A
    stone = mat('brute_stone', BRUTE_STONE, rough=0.95, var=0.18, scale=5)
    dark = mat('brute_dark', BRUTE_DARK, rough=0.95, var=0.15, scale=6)
    moss = mat('brute_moss', (0.42, 0.55, 0.25), var=0.2, scale=12)
    crack = mat('brute_crack', (0.2, 0.18, 0.16), var=0)
    glow = mat('brute_eye', (1.0, 0.83, 0.23), var=0, emit=1.2)

    # ---- legs: short columns with wide feet
    for side, s in (('R', -1), ('L', 1)):
        l = F.part('leg' + side, None, (0.5 * s, 0, 0.85))
        rbox(f'{A}_thigh{side}', (0.62, 0.62, 0.7), (0.5 * s, 0, 0.55), 0.16, l, dark)
        rbox(f'{A}_foot{side}', (0.75, 0.9, 0.3), (0.52 * s, -0.08, 0.15), 0.12, l, stone)
        for j in (-1, 0, 1):
            ell(f'{A}_toe{side}{j}', (0.52 * s + 0.22 * j, -0.52, 0.13), (0.1, 0.1, 0.09), l, dark, seg=8, rings=5)
    # ---- the chest: a boulder, shoulders heaped high, moss on top, cracks
    t = F.part('torso', None, (0, 0, 0.85))
    rbox(A + '_belly', (1.5, 1.1, 0.8), (0, 0, 1.15), 0.3, t, dark)
    rbox(A + '_chest', (1.95, 1.35, 1.25), (0, 0.05, 1.95), 0.4, t, stone)
    for s in (-1, 1):
        ell(f'{A}_shoulder{s}', (0.85 * s, 0.1, 2.5), (0.6, 0.6, 0.5), t, stone)
        ell(f'{A}_moss{s}', (0.85 * s, 0.15, 2.85), (0.45, 0.45, 0.16), t, moss, seg=12, rings=6)
        ell(f'{A}_pec{s}', (0.42 * s, -0.6, 2.05), (0.4, 0.15, 0.32), t, stone, seg=12, rings=6)
    for i, (a, b) in enumerate((((-0.35, 2.4), (-0.1, 1.9)), ((-0.1, 1.9), (-0.3, 1.5)), ((0.5, 2.3), (0.3, 1.75)), ((0.3, 1.75), (0.55, 1.45)))):
        slab(f'{A}_crack{i}', (a[0], -0.71, a[1]), (b[0], -0.71, b[1]), 0.05, 0.04, t, crack, None)
    for i, (x, z) in enumerate(((-0.55, 1.2), (0.6, 2.5), (0.1, 2.75))):   # loose stones stuck in him
        vox(f'{A}_rock{i}', (0.3, 0.25, 0.22), (x, -0.62, z), t, dark, rot=(0.3, 0.2 * i, 0.5 * i))
    # ---- the head, sunk in front of his shoulders
    h = F.part('head', 'torso', (0, -0.45, 2.35))
    hc = Vector((0, -0.62, 2.55))
    rbox(A + '_head', (0.8, 0.7, 0.7), tuple(hc), 0.22, h, stone)
    rbox(A + '_brow', (0.88, 0.3, 0.2), (0, -0.88, 2.75), 0.08, h, dark)
    rbox(A + '_jaw', (0.82, 0.55, 0.3), (0, -0.78, 2.28), 0.12, h, dark)
    fy = hc.y - 0.35
    foe_eyes(A, h, (0, fy, 2.6), 0.18, 0.15, 0.1, glow=glow)
    for s in (-1, 1):
        lock(f'{A}_tusk{s}', (0.25 * s, -1.0, 2.35), (0.1 * s, -0.1, 1), 0.22, 0.06, h, mat('brute_tusk', (0.9, 0.86, 0.75), var=0.05), None, seg=6)
    ell(A + '_crown', (0, -0.5, 2.92), (0.35, 0.3, 0.1), h, moss, seg=10, rings=5)
    # ---- arms: huge, fists by the ground
    for side, s in (('R', -1), ('L', 1)):
        a = F.part('arm' + side, 'torso', (1.15 * s, 0.05, 2.45))
        ell(f'{A}_upper{side}', (1.25 * s, 0.05, 2.0), (0.42, 0.42, 0.6), a, stone)
        rbox(f'{A}_fore{side}', (0.7, 0.7, 0.85), (1.32 * s, -0.05, 1.25), 0.22, a, dark)
        rbox(f'{A}_fist{side}', (0.85, 0.85, 0.7), (1.35 * s, -0.12, 0.62), 0.25, a, stone)
        for j in range(3):
            ell(f'{A}_knuckle{side}{j}', (1.35 * s + (j - 1) * 0.24, -0.54, 0.62), (0.11, 0.08, 0.11), a, dark, seg=8, rings=5)
    return F


def brute_clips(F, n):
    # a heavy lumber: the body rolls side to side with each step, knuckles swinging
    walk_clip(F, n, period=1.1, stride=0.3, arms=0.32, bob=0.12, sway=0.1, lean=0.06,
              extra=lambda ph: {F.node('torso'): ((0, 0.08 * math.sin(ph), 0), None), F.node('head'): ((0, -0.06 * math.sin(ph), 0), None)})
