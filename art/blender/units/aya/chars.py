# Aya, the Shrine Archer: her look on the shared R6 body (../r6.py), built with ../hero.py. Run by ../run.py.
#
# A shrine maiden: a white kimono top with wide sleeves, red hakama, long dark hair tied low with a white paper
# ribbon, a quiver on her back. She holds her bow in her left hand. What changes with her level:
#   bow      a plain wooden bow (0-2), a lacquered red one with gold tips (3-5), a great bow with a glowing string
#            (6), and the white and gold Sacred Volley bow, fletched with feathers, when awakened (7)
#   ribbon   a red ribbon from level 2; gold hairpins from level 4
#   cape     a feathered capelet when awakened
# Her shot (fx) is a streak of light leaving the bow.

AYA_TOP = 7
AYA_SKIN = (0.97, 0.84, 0.74)
AYA_RED = (0.78, 0.2, 0.24)
AYA_WHITE = (0.95, 0.94, 0.92)
AYA_HAIR = (0.17, 0.1, 0.08)
AYA_GRIP = Vector((0, 0.0, -1.3))
# (from, to, wood, tips, string, glow, length)
AYA_BOWS = (
    (0, 2, (0.55, 0.36, 0.2), (0.4, 0.26, 0.14), (0.92, 0.9, 0.85), 0.0, 3.0),
    (3, 5, (0.7, 0.12, 0.14), (0.9, 0.72, 0.25), (0.92, 0.9, 0.85), 0.0, 3.3),
    (6, 6, (0.18, 0.15, 0.16), (0.9, 0.72, 0.25), (1.0, 0.92, 0.6), 1.6, 3.6),
    (7, 7, (0.96, 0.95, 0.92), (0.95, 0.78, 0.3), (1.0, 0.95, 0.75), 2.0, 3.8),
)


def _bow(n, c, arm, a, z, wood, tips, string, glow, length):
    tag = f'{a}{z}'
    wm = mat(f'aya_bow{tag}', wood, rough=0.4, var=0.1, scale=14)
    tm = mat(f'aya_bowtip{tag}', tips, rough=0.35, metal=0.4, var=0.05)
    sm = mat(f'aya_string{tag}', string, var=0, emit=glow)
    grip = mat('aya_grip', (0.85, 0.82, 0.78), var=0.1, scale=30)
    # the stave runs along the arm's Y (upright when she aims), its tips bending back toward her (+Z)
    objs, (t0, t1) = bent(f'{n}_bow{tag}_', AYA_GRIP, (0, 1, 0), (0, 0, 1), length, 0.45, 0.085, c, wm, arm)
    objs.append(stick(f'{n}_bowgrip{tag}', AYA_GRIP + Vector((0, -0.22, 0)), AYA_GRIP + Vector((0, 0.22, 0)), 0.11, 0.11, c, grip, arm))
    for i, t in enumerate((t0, t1)):
        objs.append(ell(f'{n}_bowtip{tag}_{i}', tuple(t), (0.1, 0.1, 0.1), c, tm, parent=arm, seg=8, rings=5))
    objs.append(stick(f'{n}_string{tag}', t0, t1, 0.025, 0.025, c, sm, arm, seg=6))
    if a == 7:   # feathers at each tip
        fm = mat('aya_feather', (1.0, 0.98, 0.94), var=0.05, emit=0.3)
        for i, t in enumerate((t0, t1)):
            for j, s in enumerate((-1, 1)):
                objs.append(slab(f'{n}_bowfeather{i}{j}', t, t + Vector((0.35 * s, 0.25 * (1 if i else -1), 0.2)), 0.22, 0.03, c, fm, arm, r=0.01))
    return objs


def aya(c, loc, yaw, level=None):
    skin = mat('aya_skin', AYA_SKIN, var=0.05, scale=3)
    white = mat('aya_white', AYA_WHITE, var=0.05, scale=10)
    red = mat('aya_hakama', AYA_RED, var=0.08, scale=10)
    P = {'skin': skin, 'top': white, 'sleeve': white, 'cuff': red, 'pants': red,
         'shoe': mat('aya_tabi', (0.97, 0.97, 0.96), var=0.02), 'sole': mat('aya_zori', (0.6, 0.15, 0.17), var=0.05)}
    b = hero_body('Aya', c, P, loc, yaw, scale=(0.76, 0.76, 0.8))
    head, torso, arms, legs, n = b['head'], b['torso'], b['arms'], b['legs'], 'Aya'
    hair = mat('aya_hair', AYA_HAIR, rough=0.5, var=0.15, scale=16)
    wood = mat('aya_quiver', (0.45, 0.28, 0.16), var=0.12, scale=14)
    fletch = mat('aya_fletch', (0.97, 0.96, 0.94), var=0.03)

    # ---- kimono: crossed collar (red under white), the hakama tied high, wide sleeves; a quiver on her back
    for s in (-1, 1):
        slab(f'{n}_collar{s}', (0.4 * s, -0.42, 1.0), (-0.15 * s, -0.55, -0.35), 0.22, 0.06, c, red, torso)
    rbox(n + '_himo', (2.12, 1.12, 0.6), (0, 0, -0.72), 0.08, c, red, parent=torso)
    rbox(n + '_bow_knot', (0.5, 0.12, 0.25), (0, -0.6, -0.5), 0.06, c, red, parent=torso)
    for side, arm in arms.items():
        rbox(f'{n}_furisode{side}', (1.12, 1.3, 1.5), (0, 0.12, -0.55), 0.14, c, white, parent=arm)
    for side, leg in legs.items():
        rbox(f'{n}_hakama{side}', (1.2, 1.2, 1.3), (0.06 * (1 if side == 'L' else -1), 0, -0.95), 0.1, c, red, parent=leg)
    q0, q1 = Vector((0.55, 0.62, -0.8)), Vector((-0.35, 0.72, 1.15))
    stick(n + '_quiver', q0, q1, 0.28, 0.32, c, wood, torso)
    for i in range(4):
        tip = q1 + Vector((-0.12 + 0.08 * i, 0.06 * (i % 2), 0.35 + 0.05 * i))
        stick(f'{n}_shaft{i}', q1, tip, 0.035, 0.035, c, wood, torso, seg=6)
        slab(f'{n}_fletch{i}', tip - Vector((0, 0, 0.25)), tip, 0.14, 0.03, c, fletch, torso, r=0.01)
    slab(n + '_strap', (-0.8, -0.56, 0.95), (0.65, -0.56, -0.8), 0.12, 0.04, c, wood, torso)

    # ---- face and hair: long and straight, a blunt fringe, tied low at her back
    face(n, c, head, mat('aya_iris', (0.42, 0.22, 0.16), var=0), mouth='smile', blush=mat('aya_blush', (0.97, 0.66, 0.66), var=0))
    hair_cap(n, c, head, hair, back=1.2, sides=1.05, fringe=[(-0.45, 0.4, 0), (-0.22, 0.42, 0), (0.0, 0.42, 0), (0.22, 0.42, 0), (0.45, 0.4, 0)])
    rbox(n + '_hairlong', (1.3, 0.4, 2.2), (0, 0.55, 0.0), 0.18, c, hair, parent=head)
    for s in (-1, 1):
        rbox(f'{n}_sidelock{s}', (0.16, 0.3, 1.1), (0.7 * s, -0.3, 0.6), 0.07, c, hair, parent=head)
    rbox(n + '_tie', (0.7, 0.12, 0.3), (0, 0.78, 0.2), 0.05, c, white, parent=head)

    variants, fx = [], []
    for a, z, wood_col, tips, string, glow, length in AYA_BOWS:
        variants.append(('bow', 'armL', a, z, _bow(n, c, arms['L'], a, z, wood_col, tips, string, glow, length)))
        streak = mat(f'aya_streak{a}', (1.0, 0.97, 0.85) if a < 6 else string, var=0, emit=1.6 + glow)
        e = empty(f'{n}_Shot{a}', c, (0.7, -2.6, 3.7), parent=b['root'])
        stick(f'{n}_ShotArrow{a}', (0, 0.9, 0), (0, -1.1, 0), 0.06, 0.03, c, streak, e, seg=6)
        burst(f'{n}_ShotFlash{a}', c, e, (0, 0.9, 0), streak, size=0.22, n=5, spread=0.2, seed=a)
        fx.append(('shot', 'root', a, z, e))
    rm = mat('aya_ribbon', AYA_RED, var=0.05)
    variants.append(('ribbon', 'head', 2, AYA_TOP, [
        rbox(n + '_ribbon', (0.9, 0.16, 0.36), (0, 0.82, 0.2), 0.08, c, rm, parent=head),
        slab(n + '_ribbontail0', (-0.15, 0.86, 0.1), (-0.3, 0.95, -0.6), 0.2, 0.04, c, rm, head),
        slab(n + '_ribbontail1', (0.15, 0.86, 0.1), (0.3, 0.95, -0.6), 0.2, 0.04, c, rm, head),
    ]))
    gold = mat('aya_gold', (0.95, 0.76, 0.28), rough=0.3, metal=0.5, var=0.03)
    pins = []
    for s in (-1, 1):
        pins.append(stick(f'{n}_pin{s}', (0.55 * s, 0.2, 1.2), (0.85 * s, 0.55, 1.4), 0.04, 0.03, c, gold, head, seg=6))
        pins.append(ell(f'{n}_pinflower{s}', (0.6 * s, 0.1, 1.22), (0.13, 0.13, 0.13), c, gold, parent=head, seg=10, rings=6))
    variants.append(('pins', 'head', 4, AYA_TOP, pins))
    fm = mat('aya_capelet', (0.99, 0.98, 0.95), var=0.04)
    cape = [rbox(n + '_capelet', (2.3, 1.3, 0.6), (0, 0, 0.82), 0.25, c, fm, parent=torso)]
    for i in range(7):
        x = -1.0 + i / 3
        cape.append(lock(f'{n}_capefeather{i}', (x, 0.1 + 0.4 * (abs(x) < 0.6), 0.6), (x * 0.3, 0.4, -1), 0.7, 0.18, c, fm, torso))
    variants.append(('cape', 'torso', 7, 7, cape))
    variants, fx = only_level(variants, fx, level)

    arms['L'].rotation_euler = (-0.95, 0.15, 0)   # her bow up before her, ready ('draw' expects about 1 rad)
    arms['R'].rotation_euler = (-0.1, -0.1, 0)
    return b, variants, fx
