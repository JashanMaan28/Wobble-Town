# The Moss Troll: heals itself unless it bleeds or dies fast. Built with ../foe.py.
#
# A hunched, pot-bellied swamp troll: green hide, a mossy mantle on his back sprouting red-capped mushrooms and
# ferns, a big droopy nose, long ears, an underbite with two tusks, little white eyes, a hide loincloth, long arms
# and a log club in his right hand. His moss glows faintly: it is what heals him.

TROLL_GREEN = hx('#5a7a3a')
TROLL_MOSS = hx('#a0c060')


def troll(c):
    F = Foe('troll', c)
    A = F.A
    hide = mat('troll_hide', TROLL_GREEN, var=0.12, scale=7)
    dark = mat('troll_dark', tone(TROLL_GREEN, 0.7), var=0.1)
    moss = mat('troll_moss', TROLL_MOSS, var=0.25, scale=14, emit=0.15)
    cloth = mat('troll_cloth', (0.48, 0.34, 0.22), var=0.15, scale=12)
    k = M()

    for side, s in (('R', -1), ('L', 1)):   # short bowed legs, big flat feet
        l = F.part('leg' + side, None, (0.38 * s, 0, 0.65))
        rbox(f'{A}_leg{side}', (0.42, 0.45, 0.55), (0.42 * s, 0, 0.4), 0.14, l, hide)
        rbox(f'{A}_foot{side}', (0.5, 0.72, 0.18), (0.45 * s, -0.12, 0.09), 0.08, l, dark)
        for j in (-1, 1):
            ell(f'{A}_toe{side}{j}', (0.45 * s + 0.13 * j, -0.48, 0.09), (0.08, 0.08, 0.07), l, hide, seg=8, rings=5)
    t = F.part('torso', None, (0, 0, 0.65))
    ell(A + '_belly', (0, -0.1, 1.15), (0.78, 0.65, 0.62), t, hide)
    ell(A + '_back', (0, 0.15, 1.6), (0.72, 0.6, 0.5), t, hide)
    ell(A + '_navel', (0, -0.74, 1.05), (0.25, 0.08, 0.28), t, mat('troll_belly', blend(TROLL_GREEN, (0.85, 0.8, 0.55), 0.4), var=0.06), seg=12, rings=6)
    rbox(A + '_loin', (1.3, 1.05, 0.3), (0, -0.05, 0.75), 0.12, t, cloth)
    slab(A + '_loinflap', (0, -0.58, 0.75), (0, -0.6, 0.35), 0.45, 0.06, t, cloth, None)
    # the mossy mantle, mushrooms and ferns
    for i, (x, y, z, r) in enumerate(((0, 0.45, 1.85, 0.55), (-0.45, 0.35, 1.7, 0.35), (0.45, 0.35, 1.72, 0.38), (0, 0.6, 1.45, 0.4), (-0.3, 0.1, 2.0, 0.3), (0.32, 0.12, 2.0, 0.3))):
        ell(f'{A}_moss{i}', (x, y, z), (r, r * 0.8, r * 0.55), t, moss, seg=12, rings=6)
    stem = mat('troll_stem', (0.92, 0.88, 0.78), var=0.05)
    cap = mat('troll_cap', (0.85, 0.22, 0.18), var=0.08)
    for i, (x, y, z, sc) in enumerate(((-0.35, 0.55, 2.0, 1.0), (0.3, 0.7, 1.82, 0.8), (0.05, 0.3, 2.2, 0.7))):
        cyl(f'{A}_stem{i}', (x, y, z + 0.08 * sc), 0.05 * sc, 0.06 * sc, 0.18 * sc, t, stem, seg=8)
        ell(f'{A}_cap{i}', (x, y, z + 0.2 * sc), (0.16 * sc, 0.16 * sc, 0.09 * sc), t, cap, seg=10, rings=6, zmin=-0.1)
        for j in range(3):
            a = j * 2.1 + i
            ell(f'{A}_spot{i}{j}', (x + math.cos(a) * 0.09 * sc, y + math.sin(a) * 0.09 * sc, z + 0.27 * sc), (0.03 * sc,) * 3, t, k['teeth'], seg=6, rings=4)
    for i, (x, d) in enumerate(((-0.55, (-0.5, 0.3, 1)), (0.6, (0.5, 0.2, 1)))):
        lock(f'{A}_fern{i}', (x, 0.4, 1.75), d, 0.5, 0.09, t, moss, None, seg=5)

    # ---- the head, pushed forward
    h = F.part('head', 'torso', (0, -0.35, 1.8))
    hc = Vector((0, -0.6, 1.95))
    ell(A + '_head', tuple(hc), (0.48, 0.42, 0.42), h, hide)
    ell(A + '_nose', (0, -1.02, 1.9), (0.15, 0.2, 0.22), h, hide, rot=(0.4, 0, 0), seg=10, rings=7)
    ell(A + '_jaw', (0, -0.82, 1.68), (0.36, 0.25, 0.16), h, hide, seg=12, rings=6)
    rbox(A + '_mouth', (0.42, 0.05, 0.05), (0, -1.03, 1.74), 0.02, h, k['mouth'], cuts=1)
    tusk = mat('troll_tusk', (0.95, 0.92, 0.82), var=0.04)
    for s in (-1, 1):
        lock(f'{A}_tusk{s}', (0.17 * s, -1.02, 1.72), (0.12 * s, -0.25, 1), 0.24, 0.06, h, tusk, None, seg=6)
        lock(f'{A}_ear{s}', (0.42 * s, -0.55, 2.0), (1 * s, 0.3, 0.25), 0.5, 0.13, h, hide, None, seg=6)
        ell(f'{A}_eye{s}', (0.18 * s, -0.94, 2.12), (0.09, 0.05, 0.08), h, k['eye_white'], seg=8, rings=5)
        ell(f'{A}_pupil{s}', (0.17 * s, -0.985, 2.11), (0.04, 0.03, 0.04), h, k['black'], seg=6, rings=4)
        rbox(f'{A}_brow{s}', (0.22, 0.12, 0.08), (0.19 * s, -0.92, 2.24), 0.03, h, dark, rot=(0, 0.35 * s, 0), cuts=1)
    ell(A + '_tuft', (0, -0.5, 2.36), (0.22, 0.2, 0.12), h, moss, seg=10, rings=5)

    # ---- long arms, a log club in his right hand
    for side, s in (('R', -1), ('L', 1)):
        a = F.part('arm' + side, 'torso', (0.75 * s, -0.1, 1.7))
        stick(f'{A}_upper{side}', (0.78 * s, -0.1, 1.7), (0.92 * s, -0.15, 1.05), 0.2, 0.17, a, hide, None)
        stick(f'{A}_fore{side}', (0.92 * s, -0.15, 1.05), (0.95 * s, -0.25, 0.55), 0.18, 0.15, a, hide, None)
        ell(f'{A}_hand{side}', (0.95 * s, -0.27, 0.45), (0.2, 0.2, 0.18), a, dark, seg=10, rings=6)
    T = pose_part(F, 'armR', (-0.55, 0, 0))
    h = T @ Vector((-0.95, -0.27, 0.45))
    wood = mat('troll_wood', (0.5, 0.34, 0.2), var=0.2, scale=14)
    up = Vector((0, -0.35, 1.0)).normalized()
    stick(A + '_club', h - up * 0.25, h + up * 1.3, 0.1, 0.24, F['armR'], wood, None)
    ell(A + '_clubend', tuple(h + up * 1.3), (0.24, 0.24, 0.1), F['armR'], mat('troll_ring', (0.75, 0.6, 0.42), var=0.1), rot=tuple(up.to_track_quat('Z', 'Y').to_euler('XYZ')), seg=10, rings=5)
    for i in range(2):
        lock(f'{A}_twig{i}', h + up * (0.7 + 0.3 * i), (0.6 - 1.2 * i, -0.2, 0.6), 0.3, 0.05, F['armR'], wood, None, seg=5)
        ell(f'{A}_twigleaf{i}', tuple(h + up * (0.7 + 0.3 * i) + Vector((0.6 - 1.2 * i, -0.2, 0.6)).normalized() * 0.32), (0.1, 0.06, 0.05), F['armR'], moss, seg=8, rings=5)
    return F


def troll_clips(F, n):
    # a hunched waddle: the belly rolls, the long left arm swings, the club bobs
    walk_clip(F, n, period=0.95, stride=0.38, arms=0.35, bob=0.1, sway=0.12, lean=0.08,
              extra=lambda ph: {F.node('torso'): ((0, 0.1 * math.sin(ph), 0), None), F.node('head'): ((0.06 * math.cos(2 * ph), 0, 0), None)})
