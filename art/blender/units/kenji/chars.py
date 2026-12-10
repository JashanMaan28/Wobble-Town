# Kenji, the Wandering Blade: his look on the shared R6 body (../r6.py), built with ../hero.py. Run by ../run.py.
#
# A young ronin: a navy kimono with a cream collar, a cream obi with his scabbard at his left hip, dark hakama,
# straw sandals over white tabi, and black hair tied up in a topknot. He holds his katana raised in front of him.
# What changes with his level (variants, see ../hero.py):
#   katana    a plain blade (0-2), longer with a gold guard when his reach grows (3-5), the wind blade that hits
#             flyers (6, a pale glowing edge), and the Moonlit Edge when awakened (7, violet light)
#   headband  a red hachimaki from level 2, its tails flying behind
#   haori     a cream coat over his shoulders from level 4; white with a moon crest when awakened
# His slash (fx) is a crescent of light in front of him, coloured to match the blade.

KENJI_TOP = 7   # a Rare: 7 is the awakening
KENJI_SKIN = (0.96, 0.8, 0.66)
KENJI_NAVY = (0.2, 0.26, 0.4)
KENJI_CREAM = (0.85, 0.82, 0.74)
KENJI_GRIP = Vector((0, 0.05, -1.3))              # arm space: inside his fist
KENJI_EDGE = Vector((-0.4, -0.85, 0.2)).normalized()  # arm space: the way the blade points out of his fist (ahead and out)
# (from, to, blade length, guard colour, blade colour, glow)
KENJI_BLADES = (
    (0, 2, 2.1, (0.25, 0.24, 0.26), (0.82, 0.84, 0.88), 0.0),
    (3, 5, 2.6, (0.85, 0.66, 0.2), (0.86, 0.88, 0.92), 0.0),
    (6, 6, 2.8, (0.85, 0.66, 0.2), (0.75, 0.95, 1.0), 1.2),
    (7, 7, 3.0, (0.78, 0.72, 0.95), (0.85, 0.78, 1.0), 1.8),
)


def _katana(n, c, arm, a, z, length, guard_col, blade_col, glow):
    d, g = KENJI_EDGE, KENJI_GRIP
    tag = f'{a}{z}'
    wrap = mat('kenji_tsuka', (0.12, 0.12, 0.16), var=0.2, scale=30)
    guard = mat(f'kenji_tsuba{tag}', guard_col, rough=0.35, metal=0.7, var=0.05)
    steel = mat(f'kenji_blade{tag}', blade_col, rough=0.3, metal=0.25, var=0.03, emit=glow)
    tip = g + d * (0.45 + length)
    objs = [
        stick(f'{n}_tsuka{tag}', g - d * 0.38, g + d * 0.38, 0.085, 0.085, c, wrap, arm),
        cyl(f'{n}_tsuba{tag}', tuple(g + d * 0.42), 0.2, 0.2, 0.05, c, guard, rot=tuple(d.to_track_quat('Z', 'Y').to_euler('XYZ')), parent=arm, seg=12),
        slab(f'{n}_blade{tag}', g + d * 0.45, tip - d * 0.25, 0.045, 0.17, c, steel, arm, r=0.015),
        lock(f'{n}_kissaki{tag}', tip - d * 0.25, d, 0.3, 0.085, c, steel, arm, tip=0.01, seg=4),
    ]
    return objs


def kenji(c, loc, yaw, level=None):
    skin = mat('kenji_skin', KENJI_SKIN, var=0.05, scale=3)
    navy = mat('kenji_kimono', KENJI_NAVY, var=0.1, scale=10)
    cream = mat('kenji_cream', KENJI_CREAM, var=0.06, scale=10)
    P = {
        'skin': skin, 'top': navy, 'sleeve': navy, 'cuff': cream,
        'pants': mat('kenji_hakama', (0.17, 0.17, 0.2), var=0.1, scale=10),
        'shoe': mat('kenji_tabi', (0.95, 0.95, 0.93), var=0.02), 'sole': mat('kenji_straw', (0.75, 0.62, 0.38), var=0.2, scale=30),
    }
    b = hero_body('Kenji', c, P, loc, yaw)
    head, torso, arms, legs, n = b['head'], b['torso'], b['arms'], b['legs'], 'Kenji'
    hair = mat('kenji_hair', (0.09, 0.08, 0.1), rough=0.5, var=0.15, scale=16)
    lacquer = mat('kenji_saya', (0.1, 0.1, 0.18), rough=0.3, var=0.05)

    # ---- kimono: the crossed collar, the obi and its knot, the scabbard; wide hakama legs
    for s in (-1, 1):   # the collar runs from each shoulder down across the chest (left over right)
        slab(f'{n}_collar{s}', (0.42 * s, -0.4, 1.0), (-0.18 * s, -0.54, -0.55), 0.26, 0.06, c, cream, torso)
    rbox(n + '_obi', (2.14, 1.14, 0.42), (0, 0, -0.68), 0.08, c, cream, parent=torso)
    rbox(n + '_obiknot', (0.4, 0.2, 0.3), (0.55, -0.6, -0.68), 0.08, c, cream, parent=torso)
    stick(n + '_saya', (1.0, -0.6, -0.55), (1.25, 1.5, -1.15), 0.11, 0.09, c, lacquer, torso)
    for side, leg in legs.items():
        rbox(f'{n}_hakama{side}', (1.2, 1.2, 1.15), (0.06 * (1 if side == 'L' else -1), 0, -1.05), 0.1, c, P['pants'], parent=leg)

    # ---- face and hair: steady eyes, a flat mouth; spiky fringe and a topknot
    face(n, c, head, mat('kenji_iris', (0.3, 0.33, 0.45), var=0), mouth='flat', brow_tilt=-0.18, lid_tilt=-0.1)
    hair_cap(n, c, head, hair, back=0.95, sides=0.75, fringe=[(-0.42, 0.42, -0.2), (-0.16, 0.5, -0.05), (0.12, 0.46, 0.1), (0.4, 0.38, 0.25)])
    for s in (-1, 1):   # side locks framing his face
        lock(f'{n}_sidelock{s}', (0.66 * s, -0.42, 1.05), (0.1 * s, -0.1, -1), 0.7, 0.13, c, hair, head)
    ell(n + '_topknot', (0, 0.25, 1.52), (0.24, 0.3, 0.2), c, hair, parent=head, seg=12, rings=8)
    lock(n + '_tail', (0, 0.42, 1.55), (0, 1, 0.5), 0.7, 0.14, c, hair, head)
    ell(n + '_tie', (0, 0.1, 1.48), (0.15, 0.1, 0.12), c, cream, parent=head, seg=10, rings=6)

    # ---- the pieces that change with his level
    variants, fx = [], []
    for a, z, length, guard_col, blade_col, glow in KENJI_BLADES:
        variants.append(('katana', 'armR', a, z, _katana(n, c, arms['R'], a, z, length, guard_col, blade_col, glow)))
        slash = mat(f'kenji_slash{a}', (0.95, 0.97, 1.0) if a < 6 else blade_col, var=0, emit=1.6 + glow)
        fx.append(('slash', 'root', a, z, arc_fx(f'{n}_Slash{a}', c, b['root'], (0, -2.2, 2.7), slash, radius=1.6 + 0.15 * a,
                                                   width=0.35, sweep=2.6, tilt=(math.pi / 2, 0.7, 0))))
    red = mat('kenji_band', (0.8, 0.12, 0.12), var=0.06)
    band = [rbox(n + '_band', (1.54, 1.54, 0.24), (0, 0, 1.12), 0.1, c, red, parent=head)]
    for i, (x, tz) in enumerate(((0.12, -0.35), (-0.05, -0.6))):
        band.append(slab(f'{n}_bandtail{i}', (x, 0.74, 1.12), (x + 0.2, 1.45, 1.12 + tz), 0.16, 0.04, c, red, head))
    variants.append(('band', 'head', 2, KENJI_TOP, band))
    for a, z, col, trim in ((4, 6, KENJI_CREAM, KENJI_NAVY), (7, 7, (0.97, 0.97, 0.98), (0.55, 0.45, 0.85))):
        cm = mat(f'kenji_haori{a}', col, var=0.06, scale=10)
        tm = mat(f'kenji_haoritrim{a}', trim, var=0.06)
        coat = [rbox(f'{n}_haoriback{a}', (2.2, 0.2, 2.05), (0, 0.55, -0.05), 0.08, c, cm, parent=torso)]
        for s in (-1, 1):
            coat.append(rbox(f'{n}_haorifront{a}_{s}', (0.6, 1.18, 2.05), (0.8 * s, -0.02, -0.05), 0.08, c, cm, parent=torso))
            coat.append(rbox(f'{n}_haoriedge{a}_{s}', (0.14, 0.06, 2.0), (0.47 * s, -0.6, -0.05), 0.03, c, tm, parent=torso, cuts=1))
        if a == 7:   # a crescent moon crest on his back
            coat.append(cyl(f'{n}_crest', (0, 0.66, 0.45), 0.32, 0.32, 0.03, c, tm, rot=(math.pi / 2, 0, 0), parent=torso, seg=16))
            coat.append(cyl(f'{n}_crestcut', (0.12, 0.675, 0.52), 0.27, 0.27, 0.03, c, cm, rot=(math.pi / 2, 0, 0), parent=torso, seg=16))
        variants.append(('haori', 'torso', a, z, coat))
        for side, arm in arms.items():
            variants.append(('haori', 'arm' + side, a, z, [
                rbox(f'{n}_haorisleeve{a}{side}', (1.16, 1.16, 1.25), (0, 0, -0.05), 0.1, c, cm, parent=arm),
                rbox(f'{n}_haoricuff{a}{side}', (1.2, 1.2, 0.1), (0, 0, -0.66), 0.03, c, tm, parent=arm, cuts=1),
            ]))
    variants, fx = only_level(variants, fx, level)

    # pose: blade raised before him, left hand loose by his side
    arms['R'].rotation_euler = (-0.7, 0, 0)
    arms['L'].rotation_euler = (-0.08, -0.12, 0)
    return b, variants, fx
