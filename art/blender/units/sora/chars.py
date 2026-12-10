# Sora, the Sky Gunner: his look on the shared R6 body (../r6.py), built with ../hero.py. Run by ../run.py.
#
# A young aviator: messy blond hair under a leather flying cap with goggles, a blue bomber jacket with a white fleece
# collar, brown trousers and boots, and a pellet gun held at his hip. What changes with his level:
#   gun      a flared blunderbuss (0-2), a bigger one with a drum (3-5), and a twin-barrelled brass sky cannon (6)
#   scarf    a long white scarf from level 2
#   wings    a glider wing pack on his back from level 4
# Each shot (fx) is a flash at the muzzle.

SORA_TOP = 6
SORA_SKIN = (0.97, 0.8, 0.66)
SORA_BLUE = (0.29, 0.63, 0.85)
SORA_HAIR = (0.94, 0.75, 0.25)
SORA_GRIP = Vector((0, 0.0, -1.3))
SORA_AIM = Vector((0, -1, 0.0))   # arm space: the barrel points out of his fist, forward


def _gun(n, c, arm, a, z):
    tag = f'{a}{z}'
    wood = mat('sora_stock', (0.5, 0.3, 0.16), var=0.12, scale=14)
    iron = mat('sora_iron', (0.32, 0.33, 0.36), rough=0.4, metal=0.4, var=0.05)
    brass = mat('sora_brass', (0.85, 0.66, 0.3), rough=0.35, metal=0.5, var=0.05)
    d, g = SORA_AIM, SORA_GRIP
    big = 1.0 + 0.15 * (a // 3)
    barrel = (1.6 + 0.3 * (a // 3)) * big
    up = Vector((0, 0, 0.32))   # the barrel rides above his fist
    objs = [slab(f'{n}_stock{tag}', g + up * 0.6 - d * 0.6, g + up * 0.8 + d * 0.3, 0.24, 0.3, c, wood, arm, r=0.06),
            rbox(f'{n}_gunbody{tag}', (0.34 * big, 0.6, 0.34 * big), tuple(g + up + d * 0.35), 0.06, c, brass if a >= 6 else iron, parent=arm)]
    xs = (-0.13, 0.13) if a >= 6 else (0.0,)
    muzzle = g + up + d * (0.6 + barrel)
    for i, x in enumerate(xs):
        o = Vector((x, 0, 0))
        objs.append(stick(f'{n}_barrel{tag}{i}', g + up + o + d * 0.6, muzzle + o, 0.1 * big, 0.12 * big, c, brass if a >= 6 else iron, arm))
        objs.append(stick(f'{n}_flare{tag}{i}', muzzle + o - d * 0.12, muzzle + o + d * 0.12, 0.16 * big, 0.24 * big, c, brass, arm))
    if a >= 3:
        objs.append(cyl(f'{n}_drum{tag}', tuple(g + up + d * 0.35 - Vector((0, 0, 0.35))), 0.3, 0.3, 0.3, c, iron, rot=(0, math.pi / 2, 0), parent=arm, seg=14))
    return objs, muzzle + d * 0.2


def sora(c, loc, yaw, level=None):
    skin = mat('sora_skin', SORA_SKIN, var=0.05, scale=3)
    jacket = mat('sora_jacket', SORA_BLUE, var=0.08, scale=10)
    fleece = mat('sora_fleece', (0.96, 0.95, 0.92), var=0.06, scale=20)
    leather = mat('sora_leather', (0.45, 0.28, 0.15), rough=0.55, var=0.1)
    P = {'skin': skin, 'top': jacket, 'sleeve': jacket, 'cuff': fleece, 'pants': mat('sora_trousers', (0.5, 0.38, 0.25), var=0.08),
         'shoe': mat('sora_boot', (0.3, 0.2, 0.12), rough=0.45, var=0.06), 'sole': mat('sora_sole', (0.15, 0.1, 0.06), var=0.04)}
    b = hero_body('Sora', c, P, loc, yaw, scale=(0.78, 0.78, 0.8))
    head, torso, arms, legs, n = b['head'], b['torso'], b['arms'], b['legs'], 'Sora'
    hair = mat('sora_hair', SORA_HAIR, rough=0.5, var=0.12, scale=16)
    lens = mat('sora_lens', (0.55, 0.85, 0.95), rough=0.1, var=0, emit=0.3)

    # ---- jacket: fleece collar, a zip, a belt with pouches; boots over the trousers
    rbox(n + '_collar', (1.9, 1.3, 0.4), (0, 0.05, 0.92), 0.18, c, fleece, parent=torso)
    rbox(n + '_zip', (0.08, 0.04, 1.4), (0.08, -0.54, 0.05), 0.02, c, mat('sora_zip', (0.8, 0.8, 0.82), metal=0.5, var=0), parent=torso, cuts=1)
    rbox(n + '_belt', (2.12, 1.12, 0.22), (0, 0, -0.85), 0.06, c, leather, parent=torso)
    for x in (-0.6, 0.6):
        rbox(f'{n}_pouch{x}', (0.38, 0.22, 0.34), (x, -0.62, -0.85), 0.06, c, leather, parent=torso)
    for side, leg in legs.items():
        rbox(f'{n}_bootshaft{side}', (1.06, 1.06, 0.7), (0, 0, -1.35), 0.1, c, P['shoe'], parent=leg)

    # ---- face, hair and flying cap with goggles pushed up
    face(n, c, head, mat('sora_iris', (0.3, 0.55, 0.8), var=0), mouth='grin', brow_tilt=0.05)
    hair_cap(n, c, head, hair, back=0.8, sides=0.6, top=0.35)
    for i, (x, l, t) in enumerate(((-0.45, 0.55, -0.3), (-0.15, 0.6, 0.1), (0.2, 0.55, 0.3), (0.48, 0.45, 0.4))):
        lock(f'{n}_fringe{i}', (x, -0.62, 1.15), (t, -0.5, -0.7), l, 0.2, c, hair, head)
    rbox(n + '_cap', (1.5, 1.5, 0.5), (0, 0.06, 1.3), 0.24, c, leather, parent=head)
    for s in (-1, 1):
        rbox(f'{n}_flap{s}', (0.14, 0.6, 0.65), (0.72 * s, 0.1, 0.75), 0.06, c, leather, parent=head)
        cyl(f'{n}_goggle{s}', (0.3 * s, -0.7, 1.3), 0.22, 0.22, 0.16, c, leather, rot=(math.pi / 2, 0, 0), parent=head, seg=14)
        cyl(f'{n}_lens{s}', (0.3 * s, -0.79, 1.3), 0.16, 0.16, 0.04, c, lens, rot=(math.pi / 2, 0, 0), parent=head, seg=14)

    variants, fx = [], []
    for a, z in ((0, 2), (3, 5), (6, 6)):
        objs, muzzle = _gun(n, c, arms['R'], a, z)
        variants.append(('gun', 'armR', a, z, objs))
        flash = mat(f'sora_flash{a}', (1.0, 0.9, 0.5), var=0, emit=2.2 + 0.3 * a)
        fx.append(('flash', 'armR', a, z, burst(f'{n}_Flash{a}', c, arms['R'], muzzle, flash, size=0.3 + 0.04 * a, n=7, spread=0.4, seed=a)))
    variants.append(('scarf', 'torso', 2, SORA_TOP, [rbox(n + '_scarf', (1.5, 1.25, 0.3), (0, 0, 1.08), 0.12, c, fleece, parent=torso),
                                                    slab(n + '_scarftail', (-0.4, 0.6, 1.05), (-1.0, 1.9, 0.6), 0.32, 0.05, c, fleece, torso),
                                                    slab(n + '_scarftail2', (-0.2, 0.6, 1.05), (-0.5, 1.6, 0.4), 0.28, 0.05, c, fleece, torso)]))
    canvas = mat('sora_canvas', (0.95, 0.93, 0.86), var=0.05)
    wings = [rbox(n + '_pack', (1.2, 0.5, 1.3), (0, 0.75, 0.15), 0.12, c, leather, parent=torso)]
    for s in (-1, 1):
        wings.append(slab(f'{n}_spar{s}', (0.4 * s, 0.85, 0.6), (2.6 * s, 1.1, 1.0), 0.12, 0.12, c, leather, torso))
        wings.append(rbox(f'{n}_wing{s}', (2.3, 0.06, 1.0), (1.55 * s, 1.0, 0.35), 0.04, c, canvas, rot=(0, 0.18 * s, 0), parent=torso, cuts=1))
        wings.append(rbox(f'{n}_wingstripe{s}', (0.3, 0.07, 1.0), (2.2 * s, 1.0, 0.45), 0.02, c, jacket, rot=(0, 0.18 * s, 0), parent=torso, cuts=1))
    variants.append(('wings', 'torso', 4, SORA_TOP, wings))
    variants, fx = only_level(variants, fx, level)

    arms['R'].rotation_euler = (-0.35, 0.05, 0)
    arms['L'].rotation_euler = (-0.35, -0.25, 0)
    return b, variants, fx
