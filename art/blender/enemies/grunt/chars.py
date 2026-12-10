# The Petal Grunt, the basic walker of Blossom Vale: a little foot-soldier of the petal clan. Built with ../foe.py.
#
# A chibi ninja in a pink hood with two petal points, a sakura crest on the brow and a dark mask with angry white
# eyes; a pink tunic tied with a plum sash, scarf tails behind, plum leggings and wraps, and a wooden practice
# sword raised in his right hand.

GRUNT_PINK = hx('#e8a0b8')
GRUNT_PLUM = hx('#6a4a5a')


def grunt(c):
    F = Foe('grunt', c)
    pink = mat('grunt_pink', GRUNT_PINK, var=0.08)
    plum = mat('grunt_plum', GRUNT_PLUM, var=0.1)
    hood = mat('grunt_hood', tone(GRUNT_PINK, 1.06), var=0.06)
    P = {'top': pink, 'pants': plum, 'skin': mat('grunt_skin', (0.96, 0.82, 0.7), var=0.04), 'head': hood,
         'shoe': mat('grunt_wrap', (0.3, 0.2, 0.26), var=0.1), 'hand': mat('grunt_glove', tone(GRUNT_PLUM, 0.8), var=0.05)}
    hum(F, P, leg=0.7, tw=0.95, th=0.8, hd=1.0, al=0.72, hand=0.5, pose={'R': (-0.55, 0.15, 0)})
    A, hc, hs, face = F.A, F.at['hc'], F.at['hs'], F.at['face']
    head, torso = F['head'], F['torso']
    k = M()

    # ---- the hood: two petal points on top, a dark mask with angry eyes, a sakura on the brow
    petal = mat('grunt_petal', tone(GRUNT_PINK, 1.12), var=0.05)
    tip = mat('grunt_petaltip', (0.86, 0.42, 0.58), var=0.05)
    for s in (-1, 1):   # petals: wide, flat, notched at the tip
        ell(f'{A}_ear{s}', (0.33 * s, hc.y + 0.05, hc.z + 0.58), (0.2, 0.06, 0.24), head, petal, rot=(0, 0.6 * s, 0))
        for j in (-1, 1):
            ell(f'{A}_eartip{s}{j}', (0.33 * s + 0.2 * s * 0.56 + 0.07 * j * 0.8, hc.y + 0.05, hc.z + 0.58 + 0.2 * 0.8 - 0.07 * j * s * 0.56),
                (0.09, 0.065, 0.08), head, tip, rot=(0, 0.6 * s, 0), seg=8, rings=5)
    mask = mat('grunt_mask', (0.2, 0.12, 0.17), var=0.05)
    fy = hc.y - hs * 0.96
    rbox(A + '_mask', (0.78, 0.06, 0.42), (0, fy, hc.z - 0.04), 0.14, head, mask, cuts=2)
    white = mat('grunt_eye', (1, 0.97, 0.98), var=0, emit=0.5)
    foe_eyes(A, head, (0, fy - 0.01, hc.z - 0.02), 0.19, 0.17, 0.13, glow=white)
    for s in (-1, 1):   # angry brows cut into the mask's top edge
        rbox(f'{A}_brow{s}', (0.22, 0.07, 0.07), (0.17 * s, fy - 0.03, hc.z + 0.12), 0.02, head, mask, rot=(0, 0.45 * s, 0), cuts=1)
    blossom = mat('grunt_blossom', (1.0, 0.93, 0.95), var=0)
    for i in range(5):
        a = FOE_TAU * i / 5 + math.pi / 2
        ell(f'{A}_bloom{i}', (math.cos(a) * 0.075, fy - 0.01, hc.z + 0.32 + math.sin(a) * 0.075), (0.06, 0.03, 0.06), head, blossom, seg=8, rings=5)
    ell(A + '_bloomc', (0, fy - 0.03, hc.z + 0.32), (0.035, 0.03, 0.035), head, tip, seg=8, rings=5)

    # ---- tunic: a plum sash with its knot, a collar, scarf tails flying behind the neck
    hip, neck = F.at['hip'], F.at['neck']
    rbox(A + '_sash', (1.0, 0.66, 0.16), (0, 0, hip + 0.14), 0.05, torso, plum, cuts=1)
    rbox(A + '_knot', (0.18, 0.1, 0.16), (0.22, -0.34, hip + 0.14), 0.05, torso, plum, cuts=1)
    slab(A + '_knotend', (0.22, -0.36, hip + 0.08), (0.28, -0.38, hip - 0.16), 0.1, 0.04, torso, plum, None)
    rbox(A + '_collar', (0.75, 0.55, 0.12), (0, 0, neck + 0.02), 0.05, torso, hood, cuts=1)
    scarf = mat('grunt_scarf', (0.86, 0.42, 0.58), var=0.06)
    for s in (-1, 1):
        slab(f'{A}_tail{s}', (0.12 * s, 0.32, neck), (0.3 * s, 0.75, neck - 0.3), 0.16, 0.04, torso, scarf, None)
    for side, s in (('R', -1), ('L', 1)):   # leg wraps
        rbox(f'{A}_wrap{side}', (0.44, 0.46, 0.1), (0.24 * s, 0, 0.32), 0.04, F['leg' + side], P['shoe'], cuts=1)

    # ---- a wooden practice sword, raised in front of him in his right hand
    wood = mat('grunt_wood', (0.62, 0.42, 0.24), var=0.15, scale=20)
    h = F.at['hand_R']
    up = Vector((-0.1, -0.45, 1.0)).normalized()
    stick(A + '_grip', h - up * 0.16, h + up * 0.2, 0.065, 0.065, F['armR'], mat('grunt_gripwrap', (0.25, 0.15, 0.2), var=0.1), None)
    cyl(A + '_guard', tuple(h + up * 0.22), 0.14, 0.14, 0.05, F['armR'], mat('grunt_guard', (0.3, 0.2, 0.25), var=0.05), rot=tuple(up.to_track_quat('Z', 'Y').to_euler('XYZ')), seg=10)
    slab(A + '_blade', h + up * 0.25, h + up * 1.15, 0.15, 0.09, F['armR'], wood, None, r=0.04)
    return F


def grunt_clips(F, n):
    # a brisk march, sword arm held forward
    walk_clip(F, n, period=0.7, stride=0.5, arms=0.4, bob=0.09, sway=0.06, lean=0.05)
