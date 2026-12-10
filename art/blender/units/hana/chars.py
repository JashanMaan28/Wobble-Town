# Hana, the Ember Mage: her look on the shared R6 body (../r6.py), built with ../hero.py. Run by ../run.py.
#
# A fiery young mage: orange twin tails, a red robe with gold trim over dark leggings, a gold sash, and an upright
# staff with a fireball held in a cage at its head. What changes with her level:
#   staff    a wooden staff and a small flame (0-2), a brass staff and a bigger fireball (3-5), and a gold staff with
#            a blazing sun in a ring of flame (6)
#   hat      a wide-brimmed red mage hat from level 2, a flame on its tip from level 5
#   cape     a short red cape from level 4
# Each cast (fx) bursts into flame at the staff's head.

HANA_TOP = 6
HANA_SKIN = (0.98, 0.84, 0.74)
HANA_RED = (0.85, 0.26, 0.16)
HANA_GOLD = (1.0, 0.81, 0.42)
HANA_HAIR = (1.0, 0.48, 0.23)
HANA_REST = 0.7
HANA_GRIP = Vector((0, 0.0, -1.3))


def _flame(name, c, parent, at, size, inner, outer):
    """a fireball: an inner core and tongues of flame licking up"""
    objs = [ell(name + '_core', tuple(at), (size, size, size), c, inner, parent=parent, seg=12, rings=8)]
    for i in range(5):
        ang = i * TAU / 5
        v = Vector((math.cos(ang) * 0.5, math.sin(ang) * 0.5, 1))
        objs.append(lock(f'{name}_tongue{i}', Vector(at) + Vector((math.cos(ang), math.sin(ang), 0.2)) * size * 0.7, v, size * 1.4, size * 0.45, c, outer, parent, seg=6))
    return objs


def _staff(n, c, arm, a, z, shaft, size, ring):
    tag = f'{a}{z}'
    d = upright(HANA_REST)
    length = 3.0 + 0.2 * (a // 3)
    top = HANA_GRIP + d * (length * 0.72)
    sm = mat(f'hana_staff{tag}', shaft, rough=0.4, metal=0.5 if a >= 3 else 0, var=0.08, scale=14)
    inner = mat(f'hana_fireinner{tag}', (1.0, 0.9, 0.45), var=0, emit=1.6 + 0.3 * a)
    outer = mat(f'hana_fireouter{tag}', (1.0, 0.45, 0.12), var=0, emit=1.2 + 0.2 * a)
    ctr = top + d * (size * 1.4)
    objs = [stick(f'{n}_staff{tag}', HANA_GRIP - d * (length * 0.28), top, 0.08, 0.07, c, sm, arm)]
    for i in range(4):   # the cage: prongs curling up round the fire
        ang = i * TAU / 4 + 0.4
        side = Matrix.Rotation(-HANA_REST, 3, 'X') @ Vector((math.cos(ang), math.sin(ang), 0))
        mid = top + side * size * 1.1 + d * size * 0.9
        objs.append(stick(f'{n}_prong{tag}{i}', top, mid, 0.05, 0.04, c, sm, arm, seg=6))
        objs.append(stick(f'{n}_prongtip{tag}{i}', mid, ctr + d * size * 1.1 + side * size * 0.4, 0.04, 0.02, c, sm, arm, seg=6))
    objs += _flame(f'{n}_fire{tag}', c, arm, ctr, size, inner, outer)
    if ring:
        for i in range(8):
            ang = i * TAU / 8
            v = Matrix.Rotation(-HANA_REST, 3, 'X') @ Vector((math.cos(ang), 0, math.sin(ang)))
            objs.append(lock(f'{n}_ray{tag}{i}', ctr + v * size * 1.5, v, size * 0.9, size * 0.25, c, outer, arm, seg=5))
    return objs, ctr


def hana(c, loc, yaw, level=None):
    skin = mat('hana_skin', HANA_SKIN, var=0.05, scale=3)
    red = mat('hana_robe', HANA_RED, var=0.08, scale=10)
    gold = mat('hana_gold', HANA_GOLD, rough=0.35, metal=0.3, var=0.05)
    P = {'skin': skin, 'top': red, 'sleeve': red, 'cuff': gold, 'pants': mat('hana_leggings', (0.22, 0.12, 0.12), var=0.06),
         'shoe': mat('hana_boot', (0.4, 0.18, 0.1), rough=0.45, var=0.06), 'sole': mat('hana_sole', (0.18, 0.1, 0.06), var=0.04)}
    b = hero_body('Hana', c, P, loc, yaw, scale=(0.74, 0.74, 0.78), head_scale=1.2)
    head, torso, arms, legs, n = b['head'], b['torso'], b['arms'], b['legs'], 'Hana'
    hair = mat('hana_hair', HANA_HAIR, rough=0.45, var=0.12, scale=16)

    # ---- robe: a skirt to the knee with a gold hem, gold sash and a flame emblem
    rbox(n + '_skirt', (2.3, 1.3, 1.25), (0, 0, -1.35), 0.25, c, red, parent=torso)
    rbox(n + '_hem', (2.34, 1.34, 0.14), (0, 0, -1.92), 0.07, c, gold, parent=torso)
    rbox(n + '_sash', (2.12, 1.12, 0.26), (0, 0, -0.62), 0.08, c, gold, parent=torso)
    rbox(n + '_collar', (1.4, 1.1, 0.2), (0, 0, 1.0), 0.08, c, gold, parent=torso)
    _flame(n + '_emblem', c, torso, (0.45, -0.56, 0.45), 0.13, gold, mat('hana_emblem', (1.0, 0.6, 0.2), var=0))

    # ---- face and hair: a bright grin; a full fringe and two long twin tails tied with gold
    face(n, c, head, mat('hana_iris', (0.95, 0.5, 0.15), var=0, emit=0.2), mouth='grin', blush=mat('hana_blush', (1.0, 0.65, 0.6), var=0))
    hair_cap(n, c, head, hair, back=1.0, sides=0.9, fringe=[(-0.45, 0.45, -0.25), (-0.2, 0.55, -0.1), (0.05, 0.5, 0.05), (0.3, 0.5, 0.2), (0.5, 0.4, 0.3)])
    for s in (-1, 1):
        ell(f'{n}_tiebase{s}', (0.72 * s, 0.25, 1.15), (0.18, 0.18, 0.18), c, gold, parent=head, seg=10, rings=6)
        lock(f'{n}_twintail{s}', (0.8 * s, 0.3, 1.15), (0.45 * s, 0.35, -1), 1.9, 0.32, c, hair, head, tip=0.08)
        lock(f'{n}_twintailb{s}', (0.85 * s, 0.4, 1.2), (0.7 * s, 0.6, -0.8), 1.4, 0.24, c, hair, head, tip=0.06)

    variants, fx = [], []
    for a, z, shaft, size, ring in ((0, 2, (0.55, 0.36, 0.2), 0.26, False), (3, 5, (0.78, 0.58, 0.28), 0.34, False), (6, 6, (0.98, 0.8, 0.35), 0.4, True)):
        objs, ctr = _staff(n, c, arms['R'], a, z, shaft, size, ring)
        variants.append(('staff', 'armR', a, z, objs))
        blast = mat(f'hana_blast{a}', (1.0, 0.62, 0.2), var=0, emit=2.0 + 0.3 * a)
        fx.append(('blaze', 'armR', a, z, burst(f'{n}_Blaze{a}', c, arms['R'], ctr, blast, size=0.4 + 0.05 * a, n=8, spread=0.55, seed=a)))
    hm = mat('hana_hat', (0.7, 0.16, 0.12), var=0.08)
    hat = [cyl(n + '_hatbrim', (0, 0.05, 1.42), 1.25, 1.2, 0.1, c, hm, parent=head, seg=24),
           cyl(n + '_hatcone', (0, 0.15, 2.05), 0.7, 0.08, 1.3, c, hm, rot=(-0.25, 0, 0), parent=head, seg=18),
           cyl(n + '_hatband', (0, 0.07, 1.55), 0.72, 0.68, 0.16, c, gold, parent=head, seg=18)]
    variants.append(('hat', 'head', 2, 4, hat))
    hat5 = [cyl(n + '_hatbrim5', (0, 0.05, 1.42), 1.25, 1.2, 0.1, c, hm, parent=head, seg=24),
            cyl(n + '_hatcone5', (0, 0.15, 2.05), 0.7, 0.08, 1.3, c, hm, rot=(-0.25, 0, 0), parent=head, seg=18),
            cyl(n + '_hatband5', (0, 0.07, 1.55), 0.72, 0.68, 0.16, c, gold, parent=head, seg=18)]
    hat5 += _flame(n + '_hatflame', c, head, (0, 0.45, 2.75), 0.14, mat('hana_hatfire', (1.0, 0.9, 0.45), var=0, emit=1.5),
                   mat('hana_hatfire2', (1.0, 0.45, 0.12), var=0, emit=1.2))
    variants.append(('hat', 'head', 5, HANA_TOP, hat5))
    cm = mat('hana_cape', (0.62, 0.12, 0.1), var=0.08, scale=10)
    variants.append(('cape', 'torso', 4, HANA_TOP, [rbox(n + '_cape', (2.1, 0.14, 2.6), (0, 0.62, -0.45), 0.08, c, cm, rot=(0.1, 0, 0), parent=torso),
                                                    rbox(n + '_capeclasp', (2.2, 0.3, 0.2), (0, 0.5, 0.92), 0.06, c, gold, parent=torso)]))
    variants, fx = only_level(variants, fx, level)

    arms['R'].rotation_euler = (-HANA_REST, 0, 0)
    arms['L'].rotation_euler = (-0.1, -0.12, 0)
    return b, variants, fx
