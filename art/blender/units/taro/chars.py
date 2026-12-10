# Taro, the Iron Monk: his look on the shared R6 body (../r6.py), built with ../hero.py. Run by ../run.py.
#
# A big, broad fighting monk: shaven head, heavy brows, an orange robe over one shoulder on a saffron under-robe,
# a dark sash, wrapped fists and straw sandals. What changes with his level:
#   wraps    cloth hand wraps (0-2), iron bracers (3-5), gold bracers (6-7)
#   beads    big prayer beads round his neck from level 2
#   mantle   the Unmoving Mountain when awakened: a stone-grey mantle and a gold circlet
# His punches (fx) burst in front of him.

TARO_TOP = 7
TARO_SKIN = (0.86, 0.64, 0.46)
TARO_ORANGE = (0.77, 0.42, 0.16)
TARO_SAFFRON = (0.94, 0.78, 0.47)
# (from, to, colour, metal)
TARO_WRAPS = ((0, 2, (0.93, 0.9, 0.82), 0.0), (3, 5, (0.45, 0.46, 0.5), 0.6), (6, 7, (0.95, 0.74, 0.25), 0.6))


def taro(c, loc, yaw, level=None):
    skin = mat('taro_skin', TARO_SKIN, var=0.05, scale=3)
    orange = mat('taro_robe', TARO_ORANGE, var=0.08, scale=10)
    saffron = mat('taro_under', TARO_SAFFRON, var=0.06, scale=10)
    P = {'skin': skin, 'top': saffron, 'sleeve': saffron, 'cuff': skin, 'pants': mat('taro_pants', (0.55, 0.3, 0.12), var=0.08),
         'shoe': skin, 'sole': mat('taro_sandal', (0.72, 0.6, 0.38), var=0.2, scale=30)}
    b = hero_body('Taro', c, P, loc, yaw, scale=(0.92, 0.88, 0.82), head_scale=1.1)
    head, torso, arms, legs, n = b['head'], b['torso'], b['arms'], b['legs'], 'Taro'
    sash = mat('taro_sash', (0.3, 0.17, 0.1), var=0.06)
    k = M()

    # ---- robe: orange over his left shoulder, saffron under it; the right arm bare; a dark sash
    rbox(n + '_robe', (2.12, 1.12, 1.6), (0.12, 0, -0.2), 0.1, c, orange, parent=torso)
    slab(n + '_robestrap', (0.85, -0.3, 1.0), (-0.75, -0.58, -0.1), 0.6, 0.08, c, orange, torso)
    slab(n + '_robestrapb', (0.85, 0.3, 1.0), (-0.75, 0.58, -0.1), 0.6, 0.08, c, orange, torso)
    rbox(n + '_sash', (2.18, 1.18, 0.34), (0, 0, -0.75), 0.08, c, sash, parent=torso)
    slab(n + '_sashend', (-0.5, -0.62, -0.8), (-0.6, -0.66, -1.5), 0.26, 0.05, c, sash, torso)
    bare_arms(b, c, skin)
    rbox(n + '_robesleeve', (1.14, 1.14, 1.0), (0, 0, 0.05), 0.12, c, orange, parent=arms['L'])
    for side, leg in legs.items():
        rbox(f'{n}_trouser{side}', (1.16, 1.16, 1.0), (0, 0, -0.55), 0.1, c, P['pants'], parent=leg)

    # ---- face: heavy brows, a stern mouth; shaven head with a shadow of hair; big ears
    face(n, c, head, mat('taro_iris', (0.25, 0.18, 0.12), var=0), mouth='flat', h=0.22, brow_tilt=0.25, lid_tilt=-0.2)
    for s in (-1, 1):
        rbox(f'{n}_bigbrow{s}', (0.3, 0.06, 0.1), (0.24 * s, -0.67, 0.88), 0.03, c, k['black'], rot=(0, -0.2 * s, 0), parent=head)
        ell(f'{n}_ear{s}', (0.69 * s, 0.02, 0.62), (0.08, 0.16, 0.22), c, skin, parent=head, seg=10, rings=6)
    shadow = mat('taro_stubble', tuple(x * 0.9 for x in TARO_SKIN), var=0.12, scale=30)
    rbox(n + '_scalp', (1.32, 1.32, 0.22), (0, 0.02, 1.25), 0.2, c, shadow, parent=head)
    for i in range(3):   # the marks of his vows
        ell(f'{n}_dot{i}', (-0.2 + 0.2 * i, -0.62, 1.12), (0.05, 0.02, 0.05), c, mat('taro_dot', (0.5, 0.3, 0.2), var=0), parent=head, seg=8, rings=5)

    variants, fx = [], []
    for a, z, col, metal in TARO_WRAPS:
        wm = mat(f'taro_wrap{a}', col, rough=0.35 if metal else 0.8, metal=metal, var=0.08, scale=20)
        for side, arm in arms.items():
            objs = [rbox(f'{n}_wrap{a}{side}', (1.0, 1.0, 0.55 if metal else 0.45), (0, 0, -0.9), 0.1, c, wm, parent=arm),
                    rbox(f'{n}_knuckle{a}{side}', (0.98, 0.98, 0.4), (0, 0, -1.3), 0.14, c, wm, parent=arm)]
            if metal:
                objs.append(rbox(f'{n}_band{a}{side}', (1.06, 1.06, 0.12), (0, 0, -0.66), 0.04, c, wm, parent=arm, cuts=1))
            variants.append(('wraps', 'arm' + side, a, z, objs))
        hit = mat(f'taro_hit{a}', (1.0, 0.9, 0.6) if a < 6 else (1.0, 0.8, 0.35), var=0, emit=1.6 + 0.3 * a)
        fx.append(('hit', 'root', a, z, burst(f'{n}_Hit{a}', c, b['root'], (0, -2.6, 3.0), hit, size=0.4 + 0.04 * a, n=7, spread=0.55, seed=a)))
    bead = mat('taro_bead', (0.32, 0.17, 0.1), rough=0.3, var=0.05)
    beads = []
    for i in range(14):
        ang = math.pi * (i / 13) - math.pi
        beads.append(ell(f'{n}_bead{i}', (math.cos(ang) * 0.85, -0.6 + 0.2 * abs(math.sin(ang)), 0.95 + math.sin(ang) * 0.55), (0.15, 0.15, 0.15), c, bead,
                         parent=torso, seg=8, rings=5))
    beads.append(ell(n + '_tassel', (0, -0.62, 0.25), (0.14, 0.08, 0.22), c, mat('taro_tassel', (0.85, 0.2, 0.15), var=0), parent=torso, seg=8, rings=5))
    variants.append(('beads', 'torso', 2, TARO_TOP, beads))
    stone = mat('taro_stone', (0.55, 0.55, 0.58), rough=0.9, var=0.2, scale=6)
    gold = mat('taro_gold', (0.95, 0.75, 0.28), rough=0.3, metal=0.5, var=0.03)
    variants.append(('mantle', 'torso', 7, 7, [rbox(n + '_mantle', (2.5, 1.4, 0.55), (0, 0.02, 0.85), 0.2, c, stone, parent=torso),
                                               rbox(n + '_mantleback', (2.3, 0.2, 1.6), (0, 0.62, 0.1), 0.1, c, stone, parent=torso)]))
    variants.append(('circlet', 'head', 7, 7, [rbox(n + '_circlet', (1.42, 1.42, 0.12), (0, 0, 1.0), 0.06, c, gold, parent=head, cuts=1),
                                                ell(n + '_circletgem', (0, -0.72, 1.0), (0.09, 0.05, 0.09), c, mat('taro_gem', (0.9, 0.3, 0.2), var=0, emit=0.8), parent=head, seg=8, rings=5)]))
    variants, fx = only_level(variants, fx, level)

    arms['R'].rotation_euler = (-0.15, 0.06, 0)
    arms['L'].rotation_euler = (-0.15, -0.06, 0)
    return b, variants, fx
