# Akari, the Dawn Celestial: her look on the shared R6 body (../r6.py), built with ../hero.py. Run by ../run.py.
#
# A celestial of the dawn: golden hair to her knees, a flowing cream and gold robe with an orange sash, a glowing halo
# behind her head, and an upright sun scepter. What changes with her level:
#   scepter  a gold rod with a small sun (0-2), a bigger sun in a ring (3-5), a blazing sun with long rays (6)
#   halo     a ring of light (0-2), with rays (3-6)
#   wings    wings of light from level 4, larger at 6
# Each cast (fx) is a flare of dawn light at the scepter's head.

AKARI_TOP = 6
AKARI_SKIN = (0.99, 0.88, 0.8)
AKARI_CREAM = (1.0, 0.96, 0.85)
AKARI_ORANGE = (1.0, 0.6, 0.23)
AKARI_GOLD = (1.0, 0.85, 0.42)
AKARI_REST = 0.65
AKARI_GRIP = Vector((0, 0.0, -1.3))


def _sun(name, c, arm, ctr, size, rays, core, ray_m, plane_rest):
    objs = [ell(name + '_core', tuple(ctr), (size, size, size), c, core, parent=arm, seg=14, rings=9)]
    for i in range(rays):
        ang = i * TAU / rays
        v = Matrix.Rotation(-plane_rest, 3, 'X') @ Vector((math.cos(ang), 0, math.sin(ang)))
        objs.append(lock(f'{name}_ray{i}', ctr + v * size * 0.9, v, size * (1.0 if i % 2 else 1.6), size * 0.28, c, ray_m, arm, seg=5))
    return objs


def akari(c, loc, yaw, level=None):
    skin = mat('akari_skin', AKARI_SKIN, var=0.04, scale=3)
    cream = mat('akari_robe', AKARI_CREAM, var=0.05, scale=10)
    gold = mat('akari_gold', AKARI_GOLD, rough=0.3, metal=0.4, var=0.03)
    orange = mat('akari_sash', AKARI_ORANGE, var=0.05)
    light = mat('akari_light', (1.0, 0.9, 0.55), var=0, emit=1.8)
    P = {'skin': skin, 'top': cream, 'sleeve': cream, 'cuff': gold, 'pants': cream, 'shoe': gold, 'sole': gold}
    b = hero_body('Akari', c, P, loc, yaw, scale=(0.76, 0.76, 0.84), head_scale=1.14)
    head, torso, arms, legs, n = b['head'], b['torso'], b['arms'], b['legs'], 'Akari'
    hair = mat('akari_hair', (1.0, 0.82, 0.38), rough=0.4, var=0.1, scale=16)

    # ---- robe: a long flowing skirt, gold trim, an orange sash with long ends; wide sleeves
    rbox(n + '_skirt', (2.5, 1.6, 2.1), (0, 0.05, -1.9), 0.3, c, cream, parent=torso)
    rbox(n + '_hem', (2.54, 1.64, 0.16), (0, 0.05, -2.9), 0.07, c, gold, parent=torso)
    rbox(n + '_sash', (2.14, 1.14, 0.3), (0, 0, -0.62), 0.08, c, orange, parent=torso)
    for s in (-1, 1):
        slab(f'{n}_sashend{s}', (0.25 * s, -0.6, -0.7), (0.4 * s, -0.75, -2.2), 0.22, 0.05, c, orange, torso)
    rbox(n + '_collar', (1.5, 1.15, 0.2), (0, 0, 1.0), 0.08, c, gold, parent=torso)
    ell(n + '_brooch', (0, -0.6, 0.7), (0.14, 0.05, 0.14), c, light, parent=torso, seg=10, rings=6)
    for side, arm in arms.items():
        rbox(f'{n}_sleeve{side}', (1.16, 1.4, 1.7), (0, 0.15, -0.6), 0.16, c, cream, parent=arm)
        rbox(f'{n}_sleevehem{side}', (1.2, 1.44, 0.12), (0, 0.15, -1.42), 0.05, c, gold, parent=arm, cuts=1)

    # ---- face and hair: serene closed-smile eyes; long golden hair with a gold circlet
    face(n, c, head, mat('akari_iris', (1.0, 0.6, 0.2), var=0, emit=0.6), mouth='smile', blush=mat('akari_blush', (1.0, 0.75, 0.7), var=0), lid_tilt=-0.1)
    hair_cap(n, c, head, hair, back=1.2, sides=1.1, fringe=[(-0.45, 0.5, -0.3), (-0.2, 0.55, -0.15), (0.2, 0.55, 0.15), (0.45, 0.5, 0.3)])
    rbox(n + '_hairlong', (1.6, 0.5, 3.6), (0, 0.6, -0.65), 0.25, c, hair, parent=head)
    for s in (-1, 1):
        lock(f'{n}_sidelock{s}', (0.66 * s, -0.4, 1.1), (0.15 * s, -0.05, -1), 1.8, 0.2, c, hair, head)
    rbox(n + '_circlet', (1.46, 1.46, 0.08), (0, 0, 1.12), 0.03, c, gold, parent=head, cuts=1)
    ell(n + '_circletgem', (0, -0.74, 1.12), (0.08, 0.04, 0.08), c, light, parent=head, seg=8, rings=5)

    variants, fx = [], []
    d = upright(AKARI_REST)
    for a, z, size, rays in ((0, 2, 0.24, 8), (3, 5, 0.32, 10), (6, 6, 0.38, 12)):
        tag = f'{a}{z}'
        length = 3.0 + 0.2 * (a // 3)
        top = AKARI_GRIP + d * (length * 0.72)
        ctr = top + d * size * 1.6
        core = mat(f'akari_suncore{tag}', (1.0, 0.92, 0.6), var=0, emit=1.6 + 0.3 * a)
        ray_m = mat(f'akari_sunray{tag}', AKARI_ORANGE, var=0, emit=1.2 + 0.3 * a)
        objs = [stick(f'{n}_scepter{tag}', AKARI_GRIP - d * (length * 0.28), top, 0.08, 0.06, c, gold, arms['R'])]
        objs += _sun(f'{n}_sun{tag}', c, arms['R'], ctr, size, rays if a >= 3 else 6, core, ray_m, AKARI_REST)
        if a >= 3:   # a gold ring round the sun
            across = Matrix.Rotation(-AKARI_REST, 3, 'X') @ Vector((1, 0, 0))
            pts = [ctr + (across * math.cos(t) + d * math.sin(t)) * size * 1.35 for t in (TAU * i / 16 for i in range(17))]
            objs += [stick(f'{n}_sunring{tag}{i}', p, q, 0.04, 0.04, c, gold, arms['R'], seg=5) for i, (p, q) in enumerate(zip(pts, pts[1:]))]
        variants.append(('scepter', 'armR', a, z, objs))
        flare = mat(f'akari_flare{a}', (1.0, 0.85, 0.5), var=0, emit=2.4 + 0.3 * a)
        fx.append(('flare', 'armR', a, z, burst(f'{n}_Flare{a}', c, arms['R'], ctr, flare, size=0.4 + 0.05 * a, n=8, spread=0.55, seed=a)))
    for a, z, rays in ((0, 2, 0), (3, AKARI_TOP, 12)):
        ring = []
        ctr = Vector((0, 0.95, 1.2))
        pts = [ctr + Vector((math.cos(t), 0, math.sin(t))) * 0.95 for t in (TAU * i / 20 for i in range(21))]
        ring += [stick(f'{n}_halo{a}_{i}', p, q, 0.09, 0.09, c, light, head, seg=6) for i, (p, q) in enumerate(zip(pts, pts[1:]))]
        for i in range(rays):
            ang = i * TAU / rays
            v = Vector((math.cos(ang), 0, math.sin(ang)))
            ring.append(lock(f'{n}_haloray{a}_{i}', ctr + v * 1.08, v, 0.45 if i % 2 else 0.7, 0.07, c, light, head, seg=4))
        variants.append(('halo', 'head', a, z, ring))
    wing = mat('akari_wing', (1.0, 0.95, 0.75), var=0, emit=0.9)
    for a, z, span in ((4, 5, 1.0), (6, 6, 1.35)):
        objs = []
        for s in (-1, 1):
            for k in range(5):   # feathers fanning out and up from between her shoulders
                ang = 0.25 + 0.28 * k
                v = Vector((s * math.cos(ang), 0.35, math.sin(ang) * 0.9 + 0.1))
                objs.append(lock(f'{n}_feather{a}{s}{k}', (0.35 * s, 0.7, 0.6), v, span * (2.4 - 0.3 * k), 0.3, c, wing, torso, seg=6))
        variants.append(('wings', 'torso', a, z, objs))
    variants, fx = only_level(variants, fx, level)

    arms['R'].rotation_euler = (-AKARI_REST, 0, 0)
    arms['L'].rotation_euler = (-0.3, -0.25, 0)
    return b, variants, fx
