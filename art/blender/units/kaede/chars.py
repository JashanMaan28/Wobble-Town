# Kaede, the Storm Empress: her look on the shared R6 body (../r6.py), built with ../hero.py. Run by ../run.py.
#
# A regal storm sorceress: lilac hair falling to her waist, a deep purple gown with white trim and long trailing
# sleeves, a gold sash, and an upright staff topped with a crescent cradling a crackling storm orb. What changes with
# her level:
#   staff    silver with a small orb (0-2), gold with a bigger orb in a crescent (3-5), and a storm staff with bolts
#            leaping round the orb (6)
#   crown    a gold tiara from level 2; a tall crown of lightning points from level 5
#   cloud    a little storm cloud hanging over her from level 4, a bolt beneath it
# Each cast (fx) bursts into lightning at her staff's head.

KAEDE_TOP = 6
KAEDE_SKIN = (0.97, 0.86, 0.8)
KAEDE_PURPLE = (0.29, 0.16, 0.54)
KAEDE_WHITE = (0.91, 0.88, 1.0)
KAEDE_HAIR = (0.72, 0.66, 1.0)
KAEDE_GOLD = (0.95, 0.78, 0.32)
KAEDE_REST = 0.65
KAEDE_GRIP = Vector((0, 0.0, -1.3))


def _zig(name, c, m, parent, a, b, w=0.08, k=3, amp=0.18, seed=0):
    """a jagged bolt from a to b"""
    rnd = random.Random(seed)
    a, b = Vector(a), Vector(b)
    side = (b - a).cross(Vector((0, 1, 0))).normalized() if abs((b - a).normalized().y) < 0.9 else Vector((1, 0, 0))
    pts = [a + (b - a) * (i / k) + (side * amp * (1 if i % 2 else -1) * rnd.uniform(0.6, 1.2) if 0 < i < k else Vector()) for i in range(k + 1)]
    return [slab(f'{name}{i}', p, q, w, w, c, m, parent, r=0.01) for i, (p, q) in enumerate(zip(pts, pts[1:]))]


def _staff(n, c, arm, a, z):
    tag = f'{a}{z}'
    d = upright(KAEDE_REST)
    length = 3.2 + 0.2 * (a // 3)
    top = KAEDE_GRIP + d * (length * 0.72)
    size = 0.26 + 0.06 * (a // 3)
    sm = mat(f'kaede_staff{tag}', (0.85, 0.86, 0.9) if a < 3 else KAEDE_GOLD, rough=0.3, metal=0.5, var=0.05)
    orb = mat(f'kaede_orb{tag}', (0.75, 0.68, 1.0), var=0, emit=1.2 + 0.3 * a)
    bolt = mat('kaede_bolt', (0.95, 0.92, 1.0), var=0, emit=2.5)
    ctr = top + d * (size * 2.0)
    objs = [stick(f'{n}_staff{tag}', KAEDE_GRIP - d * (length * 0.28), top, 0.08, 0.07, c, sm, arm),
            ell(f'{n}_orb{tag}', tuple(ctr), (size, size, size), c, orb, parent=arm, seg=14, rings=9)]
    if a >= 3:   # a crescent cradling the orb, open at the top
        across = Matrix.Rotation(-KAEDE_REST, 3, 'X') @ Vector((1, 0, 0))
        steps = 8
        pts = [ctr + (across * math.cos(t) - d * math.sin(t)) * size * 1.6 for t in (math.pi * 0.15 + math.pi * 0.7 * i / steps for i in range(steps + 1))]
        objs += [stick(f'{n}_crescent{tag}{i}', p, q, 0.07, 0.07, c, sm, arm, seg=6) for i, (p, q) in enumerate(zip(pts, pts[1:]))]
        objs.append(stick(f'{n}_neck{tag}', top, pts[steps // 2], 0.07, 0.07, c, sm, arm, seg=6))
    if a >= 6:
        for k in range(3):
            ang = k * TAU / 3
            v = Matrix.Rotation(-KAEDE_REST, 3, 'X') @ Vector((math.cos(ang), 0, math.sin(ang)))
            objs += _zig(f'{n}_arc{tag}{k}', c, bolt, arm, ctr + v * size * 1.1, ctr + v * size * 2.4, w=0.06, seed=k)
    else:
        objs.append(ell(f'{n}_orbglow{tag}', tuple(ctr), (size * 0.5, size * 0.5, size * 0.5), c, bolt, parent=arm, seg=8, rings=5))
    return objs, ctr


def kaede(c, loc, yaw, level=None):
    skin = mat('kaede_skin', KAEDE_SKIN, var=0.05, scale=3)
    gown = mat('kaede_gown', KAEDE_PURPLE, var=0.08, scale=10)
    white = mat('kaede_white', KAEDE_WHITE, var=0.04, scale=10)
    gold = mat('kaede_gold', KAEDE_GOLD, rough=0.3, metal=0.5, var=0.03)
    P = {'skin': skin, 'top': gown, 'sleeve': gown, 'cuff': white, 'pants': gown,
         'shoe': mat('kaede_shoe', (0.2, 0.12, 0.35), var=0.04), 'sole': gold}
    b = hero_body('Kaede', c, P, loc, yaw, scale=(0.76, 0.76, 0.84), head_scale=1.14)
    head, torso, arms, legs, n = b['head'], b['torso'], b['arms'], b['legs'], 'Kaede'
    hair = mat('kaede_hair', KAEDE_HAIR, rough=0.45, var=0.1, scale=16)

    # ---- gown: a long skirt to the ground with a white hem, a white collar and gold sash; trailing sleeves
    rbox(n + '_skirt', (2.4, 1.5, 2.1), (0, 0.05, -1.9), 0.25, c, gown, parent=torso)
    rbox(n + '_hem', (2.44, 1.54, 0.16), (0, 0.05, -2.9), 0.07, c, white, parent=torso)
    rbox(n + '_sash', (2.14, 1.14, 0.3), (0, 0, -0.62), 0.08, c, gold, parent=torso)
    for s in (-1, 1):
        slab(f'{n}_collar{s}', (0.45 * s, -0.42, 1.0), (-0.1 * s, -0.56, -0.3), 0.26, 0.06, c, white, torso)
    for side, arm in arms.items():
        rbox(f'{n}_sleeve{side}', (1.14, 1.5, 2.0), (0, 0.22, -0.75), 0.16, c, gown, parent=arm)
        rbox(f'{n}_sleevehem{side}', (1.18, 1.54, 0.12), (0, 0.22, -1.7), 0.05, c, white, parent=arm, cuts=1)

    # ---- face and hair: a cool, confident look; long hair to the waist, side locks
    face(n, c, head, mat('kaede_iris', (0.6, 0.45, 1.0), var=0, emit=0.4), mouth='smirk', lid_tilt=-0.12, brow_tilt=0.05)
    hair_cap(n, c, head, hair, back=1.2, sides=1.1, fringe=[(-0.5, 0.5, -0.4), (-0.25, 0.55, -0.3), (0.3, 0.55, 0.3), (0.5, 0.5, 0.4)])
    rbox(n + '_hairlong', (1.5, 0.45, 3.0), (0, 0.58, -0.35), 0.22, c, hair, parent=head)
    for s in (-1, 1):
        lock(f'{n}_sidelock{s}', (0.66 * s, -0.4, 1.1), (0.1 * s, -0.05, -1), 1.6, 0.18, c, hair, head)

    variants, fx = [], []
    for a, z in ((0, 2), (3, 5), (6, 6)):
        objs, ctr = _staff(n, c, arms['R'], a, z)
        variants.append(('staff', 'armR', a, z, objs))
        spark = mat(f'kaede_spark{a}', (0.92, 0.88, 1.0), var=0, emit=2.4 + 0.3 * a)
        e = burst(f'{n}_Storm{a}', c, arms['R'], ctr, spark, size=0.35 + 0.04 * a, n=6, spread=0.45, seed=a)
        for k in range(4):
            ang = k * TAU / 4 + 0.3
            _zig(f'{n}_StormBolt{a}{k}', c, spark, e, (0, 0, 0), (math.cos(ang) * 1.4, -0.3, math.sin(ang) * 1.4), w=0.07, seed=k + a)
        fx.append(('storm', 'armR', a, z, e))
    tiara = [rbox(n + '_tiara', (1.46, 1.46, 0.1), (0, 0, 1.2), 0.04, c, gold, parent=head, cuts=1),
             lock(n + '_tiarapt', (0, -0.72, 1.22), (0, -0.1, 1), 0.3, 0.1, c, gold, head, seg=4),
             ell(n + '_tiaragem', (0, -0.76, 1.27), (0.07, 0.04, 0.07), c, mat('kaede_gem', (0.7, 0.55, 1.0), var=0, emit=1.0), parent=head, seg=8, rings=5)]
    variants.append(('crown', 'head', 2, 4, tiara))
    crown = [rbox(n + '_crownband', (1.48, 1.48, 0.2), (0, 0, 1.3), 0.06, c, gold, parent=head)]
    for i in range(5):
        x = -0.5 + 0.25 * i
        crown += _zig(f'{n}_crownbolt{i}', c, gold, head, (x, -0.7, 1.35), (x * 1.2, -0.75, 1.35 + (0.75 if i == 2 else 0.5)), w=0.09, k=2, amp=0.08, seed=i)
    variants.append(('crown', 'head', 5, KAEDE_TOP, crown))
    cloud = mat('kaede_cloud', (0.45, 0.42, 0.55), rough=0.9, var=0.15)
    bolt = mat('kaede_cloudbolt', (1.0, 0.95, 0.6), var=0, emit=2.0)
    cl = [ell(f'{n}_cloud{k}', (x, 0.6, 7.2 + zz), (r, r * 0.8, r * 0.7), c, cloud, parent=b['root'], seg=12, rings=7)
          for k, (x, zz, r) in enumerate(((-0.7, 0, 0.6), (0, 0.2, 0.75), (0.7, 0, 0.6), (0.3, -0.15, 0.5)))]
    cl += _zig(n + '_cloudbolt', c, bolt, b['root'], (0.2, 0.6, 6.7), (-0.2, 0.6, 5.7), w=0.1, k=3, amp=0.2)
    variants.append(('cloud', 'root', 4, KAEDE_TOP, cl))
    variants, fx = only_level(variants, fx, level)

    arms['R'].rotation_euler = (-KAEDE_REST, 0, 0)
    arms['L'].rotation_euler = (-0.25, -0.2, 0)
    return b, variants, fx
