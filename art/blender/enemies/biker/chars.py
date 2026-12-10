# The Neon Biker of the Neon Undercity: very fast. Built with ../foe.py.
#
# A rider on a low black motorbike: a magenta neon underglow, glowing rims and headlight, chrome pipes; the rider in
# a black jacket with magenta stripes and a helmet with a glowing visor, crouched over the bars.

BIKER_BLACK = hx('#20202a')
BIKER_NEON = hx('#ff40ff')


def biker(c):
    F = Foe('biker', c)
    A = F.A
    black = mat('biker_black', BIKER_BLACK, rough=0.35, metal=0.2, var=0.05)
    paint = mat('biker_paint', (0.32, 0.12, 0.38), rough=0.25, metal=0.4, var=0.04)
    neon = mat('biker_neon', BIKER_NEON, var=0, emit=1.6)
    chrome = mat('biker_chrome', (0.82, 0.84, 0.88), rough=0.25, metal=0.4, var=0.02)
    tyre = mat('biker_tyre', (0.08, 0.08, 0.09), rough=0.8, var=0.05)
    k = M()
    wz = 0.45
    b = F.part('bike', None, (0, 0, wz))
    # ---- the bike: frame, tank, seat, fairing, pipes, underglow
    rbox(A + '_frame', (0.36, 1.8, 0.35), (0, 0.05, 0.62), 0.1, b, black)
    rbox(A + '_tank', (0.55, 0.8, 0.4), (0, -0.25, 0.95), 0.18, b, paint)
    rbox(A + '_seat', (0.45, 0.7, 0.16), (0, 0.45, 0.92), 0.07, b, black)
    rbox(A + '_tail', (0.4, 0.5, 0.25), (0, 0.85, 0.95), 0.1, b, paint, rot=(-0.3, 0, 0))
    rbox(A + '_taillight', (0.3, 0.05, 0.08), (0, 1.12, 1.0), 0.02, b, neon, cuts=1)
    rbox(A + '_fairing', (0.6, 0.5, 0.55), (0, -0.82, 1.0), 0.2, b, paint, rot=(-0.4, 0, 0))
    rbox(A + '_windshield', (0.5, 0.06, 0.3), (0, -0.85, 1.33), 0.08, b, mat('biker_glass', (0.3, 0.2, 0.4), rough=0.1, metal=0.3, var=0), rot=(-0.5, 0, 0), cuts=1)
    ell(A + '_headlight', (0, -1.08, 0.98), (0.15, 0.06, 0.12), b, neon, seg=10, rings=6)
    for s in (-1, 1):
        stick(f'{A}_fork{s}', (0.17 * s, -0.85, 1.05), (0.17 * s, -1.0, wz), 0.045, 0.045, b, chrome, None, seg=8)
        stick(f'{A}_bar{s}', (0, -0.75, 1.25), (0.45 * s, -0.7, 1.28), 0.04, 0.04, b, chrome, None, seg=6)
        rbox(f'{A}_grip{s}', (0.14, 0.09, 0.09), (0.48 * s, -0.7, 1.28), 0.03, b, black, cuts=1)
        rbox(f'{A}_glow{s}', (0.05, 1.5, 0.06), (0.2 * s, 0.05, 0.43), 0.02, b, neon, cuts=1)
        stick(f'{A}_peg{s}', (0.2 * s, 0.3, 0.55), (0.35 * s, 0.3, 0.55), 0.04, 0.04, b, chrome, None, seg=6)
    stick(A + '_pipe', (-0.22, -0.2, 0.5), (-0.24, 1.05, 0.62), 0.07, 0.08, b, chrome, None, seg=10)
    cyl(A + '_pipeend', (-0.24, 1.08, 0.62), 0.06, 0.06, 0.02, b, neon, rot=(math.pi / 2, 0, 0), seg=10)
    # ---- the wheels: tyre, a glowing rim, hub (each spins about its axle)
    for key, y in (('wheelF', -1.0), ('wheelB', 0.95)):
        w = F.part(key, 'bike', (0, y, wz))
        cyl(f'{A}_{key}tyre', (0, y, wz), 0.45, 0.45, 0.26, w, tyre, rot=(0, math.pi / 2, 0), seg=20)
        cyl(f'{A}_{key}rim', (0, y, wz), 0.3, 0.3, 0.28, w, neon, rot=(0, math.pi / 2, 0), seg=16)
        cyl(f'{A}_{key}hub', (0, y, wz), 0.22, 0.22, 0.3, w, black, rot=(0, math.pi / 2, 0), seg=12)
        for j in range(3):   # spokes, so the spin shows
            a = j * math.pi / 3
            rbox(f'{A}_{key}spoke{j}', (0.32, 0.04, 0.06), (0, y, wz), 0.01, w, chrome, rot=(a, 0, math.pi / 2), cuts=1)
    # ---- the rider, crouched over the bars: legs on the bike, the torso and head turn
    jacket = mat('biker_jacket', (0.1, 0.1, 0.13), rough=0.4, var=0.06)
    for s in (-1, 1):
        stick(f'{A}_thigh{s}', (0.2 * s, 0.4, 1.05), (0.28 * s, -0.05, 0.85), 0.13, 0.12, b, jacket, None, seg=8)
        stick(f'{A}_shin{s}', (0.28 * s, -0.05, 0.85), (0.3 * s, 0.25, 0.55), 0.11, 0.1, b, jacket, None, seg=8)
        rbox(f'{A}_boot{s}', (0.18, 0.3, 0.16), (0.3 * s, 0.22, 0.5), 0.05, b, black, cuts=1)
    t = F.part('torso', 'bike', (0, 0.4, 1.05))
    rbox(A + '_jacket', (0.75, 0.48, 0.8), (0, 0.2, 1.4), 0.12, t, jacket, rot=(0.75, 0, 0))
    for s in (-1, 1):
        slab(f'{A}_stripe{s}', (0.3 * s, 0.4, 1.1), (0.3 * s, -0.2, 1.72), 0.06, 0.04, t, neon, None)
        stick(f'{A}_arm{s}', (0.38 * s, -0.15, 1.7), (0.46 * s, -0.68, 1.32), 0.11, 0.1, t, jacket, None, seg=8)
        ell(f'{A}_glove{s}', (0.48 * s, -0.7, 1.3), (0.1, 0.1, 0.1), t, black, seg=8, rings=5)
    h = F.part('head', 'torso', (0, -0.25, 1.82))
    ell(A + '_helmet', (0, -0.35, 2.05), (0.34, 0.38, 0.32), h, paint)
    rbox(A + '_visor', (0.56, 0.12, 0.2), (0, -0.66, 2.05), 0.07, h, neon, rot=(0.25, 0, 0), cuts=1)
    rbox(A + '_fin', (0.06, 0.45, 0.14), (0, -0.25, 2.36), 0.03, h, neon, cuts=1)
    return F


def biker_clips(F, n):
    # tearing along: the wheels spin, the bike shimmies, the rider bobs and leans into it
    def at(ph):
        return {
            F.node('wheelF'): ((-ph * 2, 0, 0), None), F.node('wheelB'): ((-ph * 2, 0, 0), None),
            F.node('bike'): ((0.02 * math.sin(2 * ph), 0.07 * math.sin(ph), 0.04 * math.sin(ph)), (0, 0, 0.03 * abs(math.sin(2 * ph)))),
            F.node('torso'): ((0.05 * math.sin(2 * ph), 0, -0.05 * math.sin(ph)), None),
            F.node('head'): ((0, 0, 0.12 * math.sin(ph + 1)), None),
        }
    loop_clip(F, n, 'walk', 0.5, at, steps=15)
