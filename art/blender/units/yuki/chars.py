# Yuki, the Spirit Caller: her look on the shared R6 body (../r6.py), built with ../hero.py. Run by ../run.py.
#
# A calm spirit medium: long lavender hair cut straight across, a pale lavender kimono with a violet obi and long
# sleeves, a folding fan open in her right hand, and spirit wisps floating round her. She doesn't attack (a support),
# so she has no attack clip. What changes with her level:
#   fan      paper (0-2), larger with a violet pattern (3-5), a glowing spirit fan (6)
#   wisps    one floating wisp from level 1, two from 3, three from 5
#   mask     a fox mask at the side of her head from level 2
#   shawl    a floating violet shawl over her shoulders from level 4

YUKI_TOP = 6
YUKI_SKIN = (0.98, 0.88, 0.84)
YUKI_LAV = (0.91, 0.89, 1.0)
YUKI_VIOLET = (0.54, 0.49, 0.94)
YUKI_HAIR = (0.78, 0.75, 1.0)
YUKI_REST = 0.9
YUKI_GRIP = Vector((0, 0.0, -1.3))


def _fan(n, c, arm, a, z, size, leaf_col, glow, pattern):
    tag = f'{a}{z}'
    up = upright(YUKI_REST)
    side = Vector((1, 0, 0))
    rib = mat('yuki_rib', (0.3, 0.2, 0.25), var=0.08)
    leaf = mat(f'yuki_leaf{tag}', leaf_col, var=0.04, emit=glow)
    pat = mat(f'yuki_fanpat{tag}', YUKI_VIOLET, var=0, emit=glow * 0.6)
    objs = []
    steps = 9
    for i in range(steps):
        ang = -1.2 + 2.4 * i / (steps - 1)
        d = up * math.cos(ang) + side * math.sin(ang)
        objs.append(slab(f'{n}_fanrib{tag}{i}', YUKI_GRIP, YUKI_GRIP + d * size, 0.04, 0.03, c, rib, arm, r=0.01))
        objs.append(slab(f'{n}_fanleaf{tag}{i}', YUKI_GRIP + d * size * 0.4, YUKI_GRIP + d * size, 0.36 * size, 0.02, c,
                         pat if pattern and i % 2 else leaf, arm, r=0.01))
    return objs


def yuki(c, loc, yaw, level=None):
    skin = mat('yuki_skin', YUKI_SKIN, var=0.05, scale=3)
    lav = mat('yuki_kimono', YUKI_LAV, var=0.06, scale=10)
    violet = mat('yuki_obi', YUKI_VIOLET, var=0.06, scale=10)
    P = {'skin': skin, 'top': lav, 'sleeve': lav, 'cuff': violet, 'pants': lav,
         'shoe': mat('yuki_tabi', (0.98, 0.98, 1.0), var=0.02), 'sole': mat('yuki_geta', (0.35, 0.22, 0.2), var=0.06)}
    b = hero_body('Yuki', c, P, loc, yaw, scale=(0.74, 0.74, 0.8), head_scale=1.18)
    head, torso, arms, legs, n = b['head'], b['torso'], b['arms'], b['legs'], 'Yuki'
    hair = mat('yuki_hair', YUKI_HAIR, rough=0.45, var=0.1, scale=16)

    # ---- kimono: a long skirt, crossed collar, wide obi with a bow behind; long hanging sleeves
    rbox(n + '_skirt', (2.2, 1.25, 1.6), (0, 0, -1.55), 0.2, c, lav, parent=torso)
    for s in (-1, 1):
        slab(f'{n}_collar{s}', (0.4 * s, -0.42, 1.0), (-0.15 * s, -0.56, -0.3), 0.2, 0.06, c, violet, torso)
    rbox(n + '_obi', (2.14, 1.14, 0.55), (0, 0, -0.55), 0.08, c, violet, parent=torso)
    rbox(n + '_obicord', (2.16, 1.16, 0.08), (0, 0, -0.55), 0.03, c, mat('yuki_cord', (0.98, 0.85, 0.5), var=0), parent=torso, cuts=1)
    for s in (-1, 1):
        ell(f'{n}_obibow{s}', (0.45 * s, 0.72, -0.45), (0.45, 0.2, 0.3), c, violet, parent=torso, seg=12, rings=7)
    for side, arm in arms.items():
        rbox(f'{n}_furisode{side}', (1.1, 1.4, 1.9), (0, 0.18, -0.7), 0.14, c, lav, parent=arm)

    # ---- face and hair: a gentle smile; a blunt fringe and side locks (hime cut), long hair behind
    face(n, c, head, mat('yuki_iris', (0.5, 0.4, 0.85), var=0, emit=0.3), mouth='smile', blush=mat('yuki_blush', (0.98, 0.75, 0.82), var=0), lid_tilt=-0.1)
    hair_cap(n, c, head, hair, back=1.2, sides=1.05, fringe=[(-0.45, 0.42, 0), (-0.22, 0.44, 0), (0.0, 0.44, 0), (0.22, 0.44, 0), (0.45, 0.42, 0)])
    rbox(n + '_hairlong', (1.4, 0.42, 2.5), (0, 0.55, -0.1), 0.2, c, hair, parent=head)
    for s in (-1, 1):
        rbox(f'{n}_himelock{s}', (0.2, 0.36, 1.2), (0.68 * s, -0.36, 0.45), 0.06, c, hair, parent=head)

    variants, fx = [], []
    for a, z, size, col, glow, pattern in ((0, 2, 1.1, (0.98, 0.97, 0.94), 0.0, False), (3, 5, 1.35, (0.98, 0.97, 0.94), 0.0, True),
                                           (6, 6, 1.5, (0.82, 0.78, 1.0), 1.2, True)):
        variants.append(('fan', 'armR', a, z, _fan(n, c, arms['R'], a, z, size, col, glow, pattern)))
    wisp = mat('yuki_wisp', (0.75, 0.85, 1.0), var=0, emit=1.6)
    spots = ((1, (2.4, -0.4, 3.2)), (3, (-2.5, 0.3, 4.0)), (5, (0.3, 1.6, 5.4)))
    for k, (first, at) in enumerate(spots):
        objs = [ell(f'{n}_wisp{k}', at, (0.32, 0.32, 0.36), c, wisp, parent=b['root'], seg=12, rings=8)]
        objs.append(lock(f'{n}_wisptail{k}', Vector(at) + Vector((0, 0, 0.1)), (0.3, 0.4, -1), 0.8, 0.28, c, wisp, b['root'], seg=8))
        variants.append(('wisp', 'root', first, YUKI_TOP, objs))
    fox = mat('yuki_fox', (0.98, 0.98, 0.97), var=0.03)
    red = mat('yuki_foxred', (0.85, 0.2, 0.25), var=0)
    mask = [ell(n + '_fox', (0.72, -0.15, 1.0), (0.1, 0.4, 0.34), c, fox, rot=(0, 0, 0.3), parent=head, seg=12, rings=8)]
    for s in (-1, 1):
        mask.append(lock(f'{n}_foxear{s}', (0.74, -0.15 + 0.2 * s, 1.25), (0.1, 0.15 * s, 1), 0.3, 0.12, c, fox, head, seg=5))
    mask.append(rbox(n + '_foxmark', (0.06, 0.3, 0.06), (0.83, -0.15, 1.05), 0.02, c, red, parent=head, cuts=1))
    variants.append(('mask', 'head', 2, YUKI_TOP, mask))
    shawl = mat('yuki_shawl', (0.7, 0.6, 1.0), var=0.04, emit=0.25)
    variants.append(('shawl', 'torso', 4, YUKI_TOP, [
        rbox(n + '_shawlback', (2.4, 0.12, 0.5), (0, 0.7, 1.05), 0.06, c, shawl, rot=(0.3, 0, 0), parent=torso),
        slab(n + '_shawlL', (1.2, 0.5, 1.05), (1.9, -0.2, -1.4), 0.4, 0.05, c, shawl, torso),
        slab(n + '_shawlR', (-1.2, 0.5, 1.05), (-1.9, -0.2, -1.4), 0.4, 0.05, c, shawl, torso)]))
    variants, fx = only_level(variants, fx, level)

    arms['R'].rotation_euler = (-YUKI_REST, 0.2, 0)
    arms['L'].rotation_euler = (-0.1, -0.1, 0)
    return b, variants, fx
