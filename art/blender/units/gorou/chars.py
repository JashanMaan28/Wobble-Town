# Gorou, the Thunder Fist: his look on the shared R6 body (../r6.py), built with ../hero.py. Run by ../run.py.
#
# A storm brawler: white hair spiking up like static, a sleeveless blue gi with a yellow belt, blue trousers taped
# at the ankle, and big gauntlets. What changes with his level:
#   gauntlets  blue with a yellow bolt (0-2), bigger with copper coils (3-5), crackling with light (6)
#   band       a yellow headband with a bolt from level 2
#   pads       storm-cloud shoulder pads from level 4
# Each punch (fx) bursts into crackling yellow light.

GOROU_TOP = 6
GOROU_SKIN = (0.94, 0.76, 0.6)
GOROU_BLUE = (0.23, 0.31, 0.69)
GOROU_YELLOW = (1.0, 0.89, 0.29)


def _bolt(name, c, m, parent, at, size, axis='y', flip=1):
    """a flat zigzag lightning bolt facing -Y (or +X/-X with axis='x'), `size` tall, centred on `at`"""
    pts = [(-0.15, 0.5), (0.2, 0.08), (-0.05, 0.05), (0.15, -0.5)]
    objs = []
    for i, ((x0, z0), (x1, z1)) in enumerate(zip(pts, pts[1:])):
        if axis == 'y':
            a, b = Vector((x0 * size, 0, z0 * size)), Vector((x1 * size, 0, z1 * size))
        else:
            a, b = Vector((0, -x0 * size * flip, z0 * size)), Vector((0, -x1 * size * flip, z1 * size))
        objs.append(slab(f'{name}{i}', Vector(at) + a, Vector(at) + b, 0.14 * size if axis == 'y' else 0.03, 0.03 if axis == 'y' else 0.14 * size, c, m, parent, r=0.01))
    return objs


def gorou(c, loc, yaw, level=None):
    skin = mat('gorou_skin', GOROU_SKIN, var=0.05, scale=3)
    blue = mat('gorou_gi', GOROU_BLUE, var=0.08, scale=10)
    yellow = mat('gorou_yellow', GOROU_YELLOW, var=0.05)
    P = {'skin': skin, 'top': blue, 'sleeve': blue, 'cuff': skin, 'pants': mat('gorou_pants', (0.15, 0.2, 0.45), var=0.08),
         'shoe': mat('gorou_tape', (0.92, 0.92, 0.88), var=0.05), 'sole': mat('gorou_sole', (0.2, 0.2, 0.22), var=0.04)}
    b = hero_body('Gorou', c, P, loc, yaw, scale=(0.86, 0.84, 0.82), head_scale=1.12)
    head, torso, arms, legs, n = b['head'], b['torso'], b['arms'], b['legs'], 'Gorou'
    hair = mat('gorou_hair', (0.96, 0.96, 0.98), rough=0.45, var=0.08, scale=16)

    # ---- gi: open V front showing his chest, yellow belt with long ends; bare arms
    rbox(n + '_chest', (0.6, 0.06, 0.9), (0, -0.53, 0.5), 0.05, c, skin, parent=torso, cuts=1)
    for s in (-1, 1):
        slab(f'{n}_lapel{s}', (0.42 * s, -0.55, 1.0), (0.05 * s, -0.56, -0.3), 0.24, 0.06, c, mat('gorou_lapel', (0.15, 0.2, 0.5), var=0.05), torso)
    rbox(n + '_belt', (2.14, 1.14, 0.3), (0, 0, -0.65), 0.08, c, yellow, parent=torso)
    for s in (-1, 1):
        slab(f'{n}_beltend{s}', (0.15 * s, -0.6, -0.7), (0.3 * s, -0.66, -1.35), 0.2, 0.05, c, yellow, torso)
    bare_arms(b, c, skin)
    for side, arm in arms.items():
        rbox(f'{n}_shoulder{side}', (1.1, 1.1, 0.5), (0, 0, 0.3), 0.12, c, blue, parent=arm)

    # ---- face: a grin and fierce brows; hair spiking up and back like static
    face(n, c, head, mat('gorou_iris', (0.95, 0.8, 0.2), var=0, emit=0.3), mouth='grin', brow_tilt=0.22, lid_tilt=-0.12)
    hair_cap(n, c, head, hair, back=0.8, sides=0.55, top=0.45)
    spikes = ((0, -0.4, 0.15, -0.6), (-0.35, -0.3, -0.5, -0.4), (0.35, -0.3, 0.5, -0.4), (-0.2, 0.0, -0.3, 0.1), (0.2, 0.0, 0.3, 0.1),
              (0, 0.2, 0, 0.6), (-0.45, 0.25, -0.8, 0.5), (0.45, 0.25, 0.8, 0.5), (0, 0.5, 0, 1.0))
    for i, (x, y, dx, dy) in enumerate(spikes):
        lock(f'{n}_spike{i}', (x, y, 1.3), (dx, dy, 1.2), 0.75, 0.22, c, hair, head)

    variants, fx = [], []
    for a, z, size, coil in ((0, 2, 1.0, False), (3, 5, 1.18, True), (6, 6, 1.3, True)):
        glow = a == 6
        gm = mat(f'gorou_gauntlet{a}', GOROU_BLUE if not glow else (0.35, 0.45, 0.95), rough=0.35, metal=0.3, var=0.06, emit=0.4 if glow else 0)
        bm_ = mat(f'gorou_bolt{a}', GOROU_YELLOW, var=0, emit=1.4 if glow else 0.3)
        cm = mat('gorou_coil', (0.8, 0.5, 0.25), rough=0.3, metal=0.7, var=0.04)
        for side, arm in arms.items():
            sx = 1 if side == 'L' else -1
            objs = [rbox(f'{n}_gauntlet{a}{side}', (1.0 * size, 1.0 * size, 0.85 * size), (0, 0, -1.15), 0.18, c, gm, parent=arm),
                    rbox(f'{n}_cuffring{a}{side}', (1.08 * size, 1.08 * size, 0.14), (0, 0, -0.72), 0.05, c, bm_, parent=arm, cuts=1)]
            objs += _bolt(f'{n}_gbolt{a}{side}', c, bm_, arm, (sx * 0.52 * size, 0, -1.15), 0.6 * size, axis='x', flip=sx)
            if coil:
                for k in range(3):
                    objs.append(cyl(f'{n}_coil{a}{side}{k}', (0, 0, -0.55 + 0.14 * k), 0.55, 0.55, 0.06, c, cm, parent=arm, seg=14))
            variants.append(('gauntlets', 'arm' + side, a, z, objs))
        spark = mat(f'gorou_spark{a}', (1.0, 0.95, 0.5), var=0, emit=2.0 + 0.4 * a)
        e = burst(f'{n}_Zap{a}', c, b['root'], (0, -2.7, 3.0), spark, size=0.35 + 0.05 * a, n=6, spread=0.5, seed=a)
        _bolt(f'{n}_ZapBolt{a}', c, spark, e, (0.5, -0.2, 0.3), 1.2)
        _bolt(f'{n}_ZapBolt{a}b', c, spark, e, (-0.6, -0.2, -0.2), 0.9)
        fx.append(('zap', 'root', a, z, e))
    band = [rbox(n + '_band', (1.52, 1.52, 0.2), (0, 0, 1.05), 0.08, c, yellow, parent=head)]
    band += _bolt(n + '_bandbolt', c, mat('gorou_bandbolt', GOROU_BLUE, var=0), head, (0, -0.78, 1.05), 0.36)
    variants.append(('band', 'head', 2, GOROU_TOP, band))
    cloud = mat('gorou_cloud', (0.42, 0.45, 0.55), rough=0.8, var=0.12)
    for side, arm in arms.items():
        variants.append(('pads', 'arm' + side, 4, GOROU_TOP, [
            ell(f'{n}_pad{side}{k}', (x, y, 0.62), (0.42, 0.42, 0.3), c, cloud, parent=arm, seg=12, rings=7)
            for k, (x, y) in enumerate(((0, 0), (0.25 * (1 if side == 'L' else -1), 0.2), (-0.1, -0.25)))]))
    variants, fx = only_level(variants, fx, level)

    arms['R'].rotation_euler = (-0.35, 0.1, 0)
    arms['L'].rotation_euler = (-0.35, -0.1, 0)
    return b, variants, fx
