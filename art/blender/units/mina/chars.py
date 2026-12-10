# Mina, the Frost Apprentice: her look on the shared R6 body (../r6.py), built with ../hero.py. Run by ../run.py.
#
# A young ice mage: a pale blue robe to her knees with white trim, a white fur-trimmed capelet, short white-blue
# hair with a snowflake clip, and an upright staff topped with ice. What changes with her level:
#   staff    a wooden staff with a small ice shard (0-2), a silver staff with a bigger crystal (3-5), a crystal
#            staff in a ring of snowflakes (6), and the Winter Bloom staff, a flower of ice, when awakened (7)
#   scarf    a blue scarf from level 2
#   hat      a white beret from level 4; an ice tiara instead when awakened
# Her cast (fx) is a burst of frost at the head of her staff.

MINA_TOP = 7
MINA_SKIN = (0.98, 0.86, 0.8)
MINA_ROBE = (0.62, 0.83, 0.94)
MINA_WHITE = (0.96, 0.98, 1.0)
MINA_HAIR = (0.88, 0.94, 1.0)
MINA_REST = 0.7                       # her staff arm rests this far forward
MINA_GRIP = Vector((0, 0.0, -1.3))
# (from, to, shaft, crystal colour, glow, staff length, crystal size)
MINA_STAFFS = (
    (0, 2, (0.55, 0.38, 0.22), (0.7, 0.9, 1.0), 0.4, 3.0, 0.28),
    (3, 5, (0.8, 0.82, 0.86), (0.6, 0.86, 1.0), 0.7, 3.3, 0.38),
    (6, 6, (0.75, 0.9, 1.0), (0.55, 0.85, 1.0), 1.2, 3.5, 0.45),
    (7, 7, (0.92, 0.96, 1.0), (0.7, 0.9, 1.0), 1.6, 3.6, 0.5),
)


def _staff(n, c, arm, a, z, shaft, crystal, glow, length, size):
    tag = f'{a}{z}'
    d = upright(MINA_REST)
    top = MINA_GRIP + d * (length * 0.72)
    sm = mat(f'mina_staff{tag}', shaft, rough=0.4, metal=0.3 if a >= 3 else 0, var=0.08, scale=14)
    cm = mat(f'mina_crystal{tag}', crystal, rough=0.15, var=0, emit=glow)
    objs = [stick(f'{n}_staff{tag}', MINA_GRIP - d * (length * 0.28), top, 0.08, 0.07, c, sm, arm)]
    # a shard (two cones point to point) above the head, held in a little fork
    q = tuple(d.to_track_quat('Z', 'Y').to_euler('XYZ'))
    ctr = top + d * (size * 1.3)
    objs.append(cyl(f'{n}_shardup{tag}', tuple(ctr + d * size * 0.7), size, 0.02, size * 1.4, c, cm, rot=q, parent=arm, seg=6))
    objs.append(cyl(f'{n}_sharddn{tag}', tuple(ctr - d * size * 0.45), 0.02, size, size * 0.9, c, cm, rot=q, parent=arm, seg=6))
    for s in (-1, 1):
        objs.append(stick(f'{n}_fork{tag}{s}', top, top + d * size * 0.9 + Vector((s * size * 0.8, 0, 0)), 0.05, 0.03, c, sm, arm, seg=6))
    if a >= 6:   # a ring of snowflake points round the crystal
        for i in range(6):
            ang = i * math.pi / 3
            v = Vector((math.cos(ang), 0, math.sin(ang)))
            v = Matrix.Rotation(MINA_REST, 3, 'X') @ v   # in the plane facing forward
            objs.append(lock(f'{n}_flake{tag}{i}', ctr + v * size * 1.2, v, size * 0.9, 0.08, c, cm, arm, seg=4))
    if a == 7:   # ice petals: the Winter Bloom
        for i in range(5):
            ang = i * TAU / 5
            v = Vector((math.cos(ang) * 0.8, math.sin(ang) * 0.8, 0.6))
            objs.append(ell(f'{n}_petal{i}', tuple(ctr - d * size * 0.3 + v * size), (size * 0.45, size * 0.45, size * 0.2), c, cm,
                            rot=tuple(v.to_track_quat('Z', 'Y').to_euler('XYZ')), parent=arm, seg=10, rings=6))
    return objs, ctr


def mina(c, loc, yaw, level=None):
    skin = mat('mina_skin', MINA_SKIN, var=0.05, scale=3)
    robe = mat('mina_robe', MINA_ROBE, var=0.08, scale=10)
    white = mat('mina_white', MINA_WHITE, var=0.04, scale=10)
    P = {'skin': skin, 'top': robe, 'sleeve': robe, 'cuff': white, 'pants': mat('mina_tights', (0.32, 0.4, 0.58), var=0.06),
         'shoe': mat('mina_boot', (0.95, 0.97, 1.0), var=0.04), 'sole': mat('mina_sole', (0.55, 0.68, 0.8), var=0.04)}
    b = hero_body('Mina', c, P, loc, yaw, scale=(0.74, 0.74, 0.78), head_scale=1.2)
    head, torso, arms, legs, n = b['head'], b['torso'], b['arms'], b['legs'], 'Mina'
    hair = mat('mina_hair', MINA_HAIR, rough=0.45, var=0.12, scale=16)
    ice = mat('mina_clip', (0.55, 0.82, 1.0), var=0, emit=0.5)

    # ---- robe to the knees (a skirt round the hips), white hem; fur capelet; a white sash
    rbox(n + '_skirt', (2.3, 1.3, 1.3), (0, 0, -1.4), 0.25, c, robe, parent=torso)
    rbox(n + '_hem', (2.34, 1.34, 0.16), (0, 0, -2.0), 0.08, c, white, parent=torso)
    rbox(n + '_sash', (2.1, 1.1, 0.26), (0, 0, -0.62), 0.08, c, white, parent=torso)
    rbox(n + '_capelet', (2.3, 1.3, 0.5), (0, 0, 0.82), 0.22, c, white, parent=torso)
    rbox(n + '_capeback', (2.0, 0.2, 1.3), (0, 0.6, 0.15), 0.1, c, white, parent=torso)
    ell(n + '_pompom', (0, -0.7, 0.62), (0.13, 0.1, 0.13), c, ice, parent=torso, seg=10, rings=6)

    # ---- face and hair: a short bob, side-swept fringe, a snowflake clip
    face(n, c, head, mat('mina_iris', (0.32, 0.6, 0.85), var=0), mouth='smile', blush=mat('mina_blush', (0.98, 0.72, 0.76), var=0))
    hair_cap(n, c, head, hair, back=1.05, sides=1.0, fringe=[(-0.45, 0.5, 0.2), (-0.2, 0.55, 0.25), (0.05, 0.5, 0.3), (0.32, 0.4, 0.3)])
    for s in (-1, 1):
        rbox(f'{n}_bob{s}', (0.3, 0.9, 0.95), (0.62 * s, 0.05, 0.5), 0.14, c, hair, parent=head)
    for i in range(3):
        ang = i * math.pi / 3
        rbox(f'{n}_clip{i}', (0.36, 0.04, 0.07), (-0.55, -0.6, 1.08), 0.02, c, ice, rot=(0, ang, 0), parent=head, cuts=1)

    variants, fx = [], []
    for a, z, shaft, crystal, glow, length, size in MINA_STAFFS:
        objs, ctr = _staff(n, c, arms['R'], a, z, shaft, crystal, glow, length, size)
        variants.append(('staff', 'armR', a, z, objs))
        frost = mat(f'mina_frost{a}', (0.85, 0.95, 1.0), var=0, emit=1.4 + glow)
        fx.append(('frost', 'armR', a, z, burst(f'{n}_Frost{a}', c, arms['R'], ctr, frost, size=0.32 + 0.05 * a, n=7, spread=0.45, seed=a)))
    sm = mat('mina_scarf', (0.25, 0.48, 0.85), var=0.06)
    variants.append(('scarf', 'torso', 2, MINA_TOP, [
        rbox(n + '_scarf', (1.5, 1.2, 0.3), (0, 0, 1.0), 0.12, c, sm, parent=torso),
        slab(n + '_scarftail', (0.35, -0.55, 0.95), (0.55, -0.62, -0.1), 0.3, 0.06, c, sm, torso),
    ]))
    variants.append(('hat', 'head', 4, 6, [
        ell(n + '_beret', (0.1, 0.05, 1.42), (0.82, 0.78, 0.22), c, white, rot=(0, -0.15, 0), parent=head, seg=16, rings=8),
        ell(n + '_beretnub', (0.1, 0.05, 1.64), (0.08, 0.08, 0.08), c, ice, parent=head, seg=8, rings=5),
    ]))
    tiara = [rbox(n + '_tiaraband', (1.46, 1.46, 0.08), (0, 0, 1.18), 0.04, c, ice, parent=head, cuts=1)]
    for i, (x, h) in enumerate(((-0.4, 0.22), (0, 0.42), (0.4, 0.22))):
        tiara.append(lock(f'{n}_tiara{i}', (x, -0.72, 1.2), (0, -0.15, 1), h, 0.08, c, ice, head, seg=4))
    variants.append(('hat', 'head', 7, 7, tiara))
    variants, fx = only_level(variants, fx, level)

    arms['R'].rotation_euler = (-MINA_REST, 0, 0)
    arms['L'].rotation_euler = (-0.1, -0.12, 0)
    return b, variants, fx
