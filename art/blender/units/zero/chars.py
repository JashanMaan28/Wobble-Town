# Zero, the Void Sovereign: their look on the shared R6 body (../r6.py), built with ../hero.py. Run by ../run.py.
#
# A tall sovereign of the void: white hair swept back, violet eyes, a long black coat with violet trim and high
# collar, black gloves and boots, and a great scythe held upright, its blade sweeping out over their head. What
# changes with their level:
#   scythe   black steel (0-2), a longer violet-edged blade (3-5), a blade of glowing void (6)
#   horns    a crown of black horns from level 2
#   cape     a tattered void cape from level 4
#   orbs     void orbs circling them from level 5
# Each reap (fx) is a violet crescent sweeping across in front of them.

ZERO_TOP = 6
ZERO_SKIN = (0.92, 0.88, 0.9)
ZERO_BLACK = (0.07, 0.06, 0.09)
ZERO_VIOLET = (0.54, 0.23, 1.0)
ZERO_REST = 0.45
ZERO_GRIP = Vector((0, 0.0, -1.3))


def _scythe(n, c, arm, a, z):
    tag = f'{a}{z}'
    d = upright(ZERO_REST)
    fwd = Matrix.Rotation(-ZERO_REST, 3, 'X') @ Vector((0, -1, 0))   # arm space: forward, square to the haft
    out = (Vector((-1, 0, 0)) * 0.85 + fwd * 0.5).normalized()       # the blade sweeps out to their right, a little forward
    haft = mat('zero_haft', (0.12, 0.1, 0.14), rough=0.4, var=0.08)
    steel = mat(f'zero_steel{tag}', (0.2, 0.18, 0.24) if a < 6 else (0.62, 0.3, 1.0), rough=0.3, metal=0.4, var=0.04, emit=1.6 if a >= 6 else 0)
    edge = mat(f'zero_edge{tag}', ZERO_VIOLET, var=0, emit=0.8 + 0.4 * a)
    length = 3.6 + 0.2 * (a // 3)
    top = ZERO_GRIP + d * (length * 0.75)
    objs = [stick(f'{n}_haft{tag}', ZERO_GRIP - d * (length * 0.25), top, 0.08, 0.08, c, haft, arm),
            ell(f'{n}_pommel{tag}', tuple(ZERO_GRIP - d * (length * 0.25)), (0.12, 0.12, 0.12), c, edge, parent=arm, seg=8, rings=5)]
    # the blade: a curve from the top of the haft, out forward and down, thinning to a point
    blen = 1.6 + 0.3 * (a // 3)
    steps = 7
    pts = [top + out * (blen * t) + d * (0.35 * math.sin(math.pi * t) - 0.5 * t * t) for t in (i / steps for i in range(steps + 1))]
    for i, (p, q) in enumerate(zip(pts, pts[1:])):
        w = 0.38 * (1 - i / steps) + 0.05
        objs.append(slab(f'{n}_blade{tag}{i}', p - d * w * 0.2, q - d * w * 0.2, w, 0.05, c, steel, arm, r=0.01))   # flat face forward
        if a >= 3:
            objs.append(slab(f'{n}_bladeedge{tag}{i}', p - d * w * 0.45, q - d * w * 0.45, 0.06, 0.06, c, edge, arm, r=0.01))
    objs.append(ell(f'{n}_collar{tag}', tuple(top), (0.14, 0.14, 0.14), c, edge, parent=arm, seg=8, rings=5))
    return objs


def zero(c, loc, yaw, level=None):
    skin = mat('zero_skin', ZERO_SKIN, var=0.04, scale=3)
    coat = mat('zero_coat', ZERO_BLACK, var=0.06, scale=10)
    violet = mat('zero_trim', ZERO_VIOLET, var=0.03, emit=0.5)
    P = {'skin': skin, 'top': coat, 'sleeve': coat, 'cuff': violet, 'pants': coat,
         'shoe': mat('zero_boot', (0.1, 0.09, 0.12), rough=0.35, var=0.04), 'sole': violet}
    b = hero_body('Zero', c, P, loc, yaw, scale=(0.8, 0.8, 0.9), head_scale=1.1)
    head, torso, arms, legs, n = b['head'], b['torso'], b['arms'], b['legs'], 'Zero'
    hair = mat('zero_hair', (0.94, 0.94, 0.96), rough=0.45, var=0.08, scale=16)

    # ---- coat: long skirts split at the front, violet trim down the front and round the hem, high collar; gloves
    for s in (-1, 1):
        rbox(f'{n}_coattail{s}', (1.15, 1.2, 2.1), (0.55 * s, 0.05, -1.75), 0.1, c, coat, rot=(0, 0.06 * s, 0), parent=torso)
        rbox(f'{n}_coattailtrim{s}', (1.17, 1.22, 0.1), (0.6 * s, 0.05, -2.78), 0.04, c, violet, rot=(0, 0.06 * s, 0), parent=torso, cuts=1)
        rbox(f'{n}_fronttrim{s}', (0.12, 0.06, 2.0), (0.12 * s, -0.54, 0.0), 0.03, c, violet, parent=torso, cuts=1)
        rbox(f'{n}_highcollar{s}', (0.7, 0.9, 0.7), (0.5 * s, 0.15, 1.25), 0.1, c, coat, rot=(0, -0.3 * s, 0), parent=torso)
    rbox(n + '_belt', (2.12, 1.12, 0.2), (0, 0, -0.7), 0.06, c, mat('zero_belt', (0.18, 0.16, 0.2), var=0.04), parent=torso)
    ell(n + '_gem', (0, -0.6, -0.7), (0.14, 0.05, 0.12), c, violet, parent=torso, seg=10, rings=6)
    for side, arm in arms.items():
        rbox(f'{n}_glove{side}', (0.98, 0.98, 0.5), (0, 0, -1.25), 0.14, c, coat, parent=arm)

    # ---- face: cold violet eyes, a faint smirk; white hair swept back with a few locks falling forward
    face(n, c, head, mat('zero_iris', ZERO_VIOLET, var=0, emit=1.2), mouth='smirk', brow_tilt=0.15, lid_tilt=-0.2, h=0.24)
    hair_cap(n, c, head, hair, back=1.0, sides=0.75, top=0.45)
    for i, (x, zz) in enumerate(((-0.45, 1.25), (-0.15, 1.35), (0.15, 1.35), (0.45, 1.25), (-0.3, 1.0), (0.3, 1.0))):
        lock(f'{n}_sweep{i}', (x, -0.5, zz), (x * 0.3, 1, 0.25), 1.3, 0.2, c, hair, head)
    lock(n + '_strand', (-0.25, -0.66, 1.25), (-0.1, -0.2, -1), 0.6, 0.11, c, hair, head)

    variants, fx = [], []
    for a, z in ((0, 2), (3, 5), (6, 6)):
        variants.append(('scythe', 'armR', a, z, _scythe(n, c, arms['R'], a, z)))
        reap = mat(f'zero_reap{a}', (0.7, 0.45, 1.0), var=0, emit=1.8 + 0.4 * a)
        fx.append(('reap', 'root', a, z, arc_fx(f'{n}_Reap{a}', c, b['root'], (0, -0.8, 2.7), reap, radius=2.4 + 0.2 * a, width=0.5, sweep=2.8,
                                                 tilt=(0, 0, -math.pi / 2))))
    horn = mat('zero_horn', (0.1, 0.08, 0.12), rough=0.3, var=0.05)
    horns = []
    for s in (-1, 1):
        horns.append(lock(f'{n}_horn{s}', (0.45 * s, -0.1, 1.35), (0.5 * s, 0.3, 1), 0.9, 0.16, c, horn, head, seg=6))
        horns.append(lock(f'{n}_hornb{s}', (0.6 * s, 0.25, 1.25), (0.9 * s, 0.6, 0.6), 0.6, 0.12, c, horn, head, seg=6))
    horns.append(lock(n + '_horncentre', (0, -0.55, 1.4), (0, -0.2, 1), 0.5, 0.1, c, violet, head, seg=5))
    variants.append(('horns', 'head', 2, ZERO_TOP, horns))
    cape = []
    for k in range(6):   # a tattered cape: strips of different lengths
        x = -0.9 + 0.36 * k
        ln = 3.0 - 0.5 * (k % 2) - 0.2 * abs(k - 2.5)
        cape.append(slab(f'{n}_cape{k}', (x, 0.7, 0.95), (x * 1.2, 1.0, 0.95 - ln), 0.38, 0.06, c, coat, torso))
        cape.append(slab(f'{n}_capeedge{k}', (x * 1.2 - 0.01, 1.0, 0.75 - ln), (x * 1.2, 1.0, 0.95 - ln), 0.38, 0.07, c, violet, torso))
    variants.append(('cape', 'torso', 4, ZERO_TOP, cape))
    void = mat('zero_void', (0.3, 0.1, 0.55), var=0, emit=1.4)
    variants.append(('orbs', 'root', 5, ZERO_TOP, [ell(f'{n}_orb{k}', (math.cos(ang) * 2.3, math.sin(ang) * 2.3, 3.6 + 0.6 * math.sin(3 * ang)), (0.28, 0.28, 0.28), c, void,
                                                       parent=b['root'], seg=10, rings=6) for k, ang in enumerate((0.6, 2.7, 4.6))]))
    variants, fx = only_level(variants, fx, level)

    arms['R'].rotation_euler = (-ZERO_REST, 0.1, 0)
    arms['L'].rotation_euler = (-0.1, -0.1, 0)
    return b, variants, fx
