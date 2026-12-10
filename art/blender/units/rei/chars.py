# Rei, the Shadow Ninja: her look on the shared R6 body (../r6.py), built with ../hero.py. Run by ../run.py.
#
# A slim ninja in a near-black suit with crimson trim: a crimson scarf whose tails stream behind her, a cloth mask over
# her nose and mouth, wrapped forearms and shins, and a high black ponytail. A kunai in her right hand, reverse grip.
# What changes with her level:
#   kunai    plain steel (0-2), with a crimson ribbon on its ring (3-5), a shadow blade glowing crimson (6)
#   tails    her scarf's tails grow longer from level 3
#   belt     shuriken on her belt from level 2
#   guard    a lacquered shoulder guard from level 4
# Each throw (fx) leaves a crimson streak.

REI_TOP = 6
REI_SKIN = (0.96, 0.82, 0.74)
REI_SUIT = (0.15, 0.13, 0.18)
REI_CRIMSON = (0.48, 0.16, 0.23)
REI_GRIP = Vector((0, 0.0, -1.3))
REI_EDGE = Vector((-0.25, -0.35, -0.9)).normalized()   # reverse grip: out of the bottom of her fist, a little forward


def rei(c, loc, yaw, level=None):
    skin = mat('rei_skin', REI_SKIN, var=0.05, scale=3)
    suit = mat('rei_suit', REI_SUIT, var=0.08, scale=10)
    crimson = mat('rei_crimson', REI_CRIMSON, var=0.06, scale=10)
    wrap = mat('rei_wrap', (0.3, 0.28, 0.32), var=0.12, scale=24)
    P = {'skin': skin, 'top': suit, 'sleeve': suit, 'cuff': wrap, 'pants': suit,
         'shoe': mat('rei_tabi', (0.1, 0.09, 0.11), var=0.04), 'sole': mat('rei_sole', (0.05, 0.05, 0.06), var=0.02)}
    b = hero_body('Rei', c, P, loc, yaw, scale=(0.74, 0.76, 0.82), head_scale=1.14)
    head, torso, arms, legs, n = b['head'], b['torso'], b['arms'], b['legs'], 'Rei'
    hair = mat('rei_hair', (0.06, 0.05, 0.07), rough=0.5, var=0.12, scale=16)
    steel = mat('rei_steel', (0.78, 0.8, 0.84), rough=0.3, metal=0.25, var=0.03)

    # ---- suit: crossed crimson-trimmed front, a crimson sash; wraps on forearms and shins
    for s in (-1, 1):
        slab(f'{n}_trim{s}', (0.42 * s, -0.54, 1.0), (-0.12 * s, -0.55, -0.4), 0.16, 0.05, c, crimson, torso)
    rbox(n + '_sash', (2.12, 1.12, 0.28), (0, 0, -0.68), 0.08, c, crimson, parent=torso)
    for side, arm in arms.items():
        rbox(f'{n}_forewrap{side}', (1.04, 1.04, 0.6), (0, 0, -0.75), 0.1, c, wrap, parent=arm)
    for side, leg in legs.items():
        rbox(f'{n}_shinwrap{side}', (1.04, 1.04, 0.7), (0, 0, -1.2), 0.1, c, wrap, parent=leg)
    rbox(n + '_scarf', (1.6, 1.3, 0.36), (0, 0.02, 1.02), 0.14, c, crimson, parent=torso)

    # ---- face: sharp eyes over a cloth mask; a fringe swept to one side, a high ponytail
    face(n, c, head, mat('rei_iris', (0.7, 0.15, 0.25), var=0, emit=0.2), mouth='flat', brow_tilt=0.2, lid_tilt=-0.18, h=0.24, z=0.66)
    rbox(n + '_mask', (1.36, 1.36, 0.55), (0, 0, 0.32), 0.2, c, suit, parent=head)
    hair_cap(n, c, head, hair, back=0.85, sides=0.6, fringe=[(-0.45, 0.5, 0.35), (-0.2, 0.55, 0.4), (0.1, 0.45, 0.45)])
    ell(n + '_tailbase', (0, 0.55, 1.35), (0.2, 0.2, 0.2), c, crimson, parent=head, seg=10, rings=6)
    lock(n + '_ponytail', (0, 0.6, 1.4), (0, 0.8, -0.35), 1.6, 0.26, c, hair, head, tip=0.06)

    variants, fx = [], []
    for a, z in ((0, 2), (3, 5), (6, 6)):
        glow = a == 6
        bm_ = steel if not glow else mat('rei_shadowblade', (0.55, 0.12, 0.22), rough=0.3, var=0, emit=1.6)
        d, g = REI_EDGE, REI_GRIP
        length = 0.9 + 0.15 * (a // 3)
        objs = [stick(f'{n}_kgrip{a}', g - d * 0.3, g + d * 0.25, 0.07, 0.07, c, wrap, arms['R']),
                cyl(f'{n}_kring{a}', tuple(g - d * 0.4), 0.11, 0.11, 0.04, c, steel, rot=(0, math.pi / 2, 0), parent=arms['R'], seg=10),
                lock(f'{n}_kblade{a}', g + d * 0.25, d, length, 0.13, c, bm_, arms['R'], tip=0.01, seg=4)]
        if a >= 3:
            objs.append(slab(f'{n}_kribbon{a}', g - d * 0.45, g - d * 0.45 + Vector((0.1, 0.4, -0.5)), 0.12, 0.03, c, crimson, arms['R']))
        variants.append(('kunai', 'armR', a, z, objs))
        streak = mat(f'rei_streak{a}', (0.9, 0.3, 0.4), var=0, emit=1.6 + 0.3 * a)
        e = empty(f'{n}_Throw{a}', c, (-0.6, -2.6, 3.3), parent=b['root'])
        stick(f'{n}_ThrowTrail{a}', (0, 1.2, 0), (0, -0.6, 0), 0.03, 0.12, c, streak, e, seg=6)
        lock(f'{n}_ThrowKunai{a}', (0, -0.6, 0), (0, -1, 0), 0.5, 0.12, c, bm_, e, tip=0.01, seg=4)
        fx.append(('throw', 'root', a, z, e))
    for i, ln in enumerate((1.3, 1.6)):
        variants.append(('tails', 'torso', 0, 2, [slab(f'{n}_tail{i}', (-0.3 + 0.5 * i, 0.62, 0.95), (-0.5 + 0.9 * i, 0.62 + ln * 0.8, 0.95 - ln * 0.4), 0.3, 0.05, c, crimson, torso)]))
        variants.append(('tails', 'torso', 3, REI_TOP, [slab(f'{n}_taillong{i}', (-0.3 + 0.5 * i, 0.62, 0.95), (-0.6 + 1.1 * i, 0.62 + ln * 1.2, 0.95 - ln * 0.35), 0.32, 0.05, c, crimson, torso)]))
    shuri = []
    for i, x in enumerate((-0.55, -0.85)):
        for k in range(4):
            shuri.append(lock(f'{n}_shuriken{i}{k}', (x, -0.6, -0.68), (math.cos(k * math.pi / 2 + 0.4), 0, math.sin(k * math.pi / 2 + 0.4)), 0.22, 0.08, c, steel, torso, seg=4))
    variants.append(('belt', 'torso', 2, REI_TOP, shuri))
    lac = mat('rei_lacquer', (0.35, 0.1, 0.16), rough=0.3, var=0.05)
    variants.append(('guard', 'armL', 4, REI_TOP, [rbox(f'{n}_sode{k}', (1.25, 1.2, 0.3), (0.12, 0, 0.45 - 0.26 * k), 0.08, c, lac, rot=(0, 0.25, 0), parent=arms['L'])
                                                    for k in range(3)]))
    variants, fx = only_level(variants, fx, level)

    arms['R'].rotation_euler = (-0.3, 0.15, 0)
    arms['L'].rotation_euler = (-0.1, -0.1, 0)
    return b, variants, fx
