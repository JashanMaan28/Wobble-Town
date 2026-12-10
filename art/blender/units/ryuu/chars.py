# Ryuu, the Dragon Lancer: his look on the shared R6 body (../r6.py), built with ../hero.py. Run by ../run.py.
#
# A dragon knight in crimson lacquered armour trimmed with gold: breastplate, shoulder plates, armoured skirt and
# greaves, dark hair under his helm, and a long lance levelled before him. What changes with his level:
#   lance    a steel lance (0-2), a gold lance with a dragon-head socket and a red tassel (3-5), a dragon-fang lance
#            with a glowing blade (6)
#   helm     a horned dragon helm from level 2; its horns grow and its crest glows from level 5
#   cape     a crimson cape from level 4
# Each thrust (fx) flashes at the lance's tip.

RYUU_TOP = 6
RYUU_SKIN = (0.93, 0.76, 0.62)
RYUU_RED = (0.54, 0.12, 0.16)
RYUU_GOLD = (0.85, 0.69, 0.29)
RYUU_GRIP = Vector((0, 0.0, -1.3))
RYUU_LEVEL = Vector((0, -1, -0.32)).normalized()   # arm space: the lance out of his fist, levelled at the target
RYUU_REST = 0.45


def _lance(n, c, arm, a, z):
    tag = f'{a}{z}'
    d, g = RYUU_LEVEL, RYUU_GRIP
    shaft = mat(f'ryuu_shaft{tag}', (0.3, 0.2, 0.14) if a < 3 else RYUU_GOLD, rough=0.4, metal=0.4 if a >= 3 else 0, var=0.08)
    blade = mat(f'ryuu_blade{tag}', (0.82, 0.84, 0.88) if a < 6 else (1.0, 0.55, 0.3), rough=0.3, metal=0.25, var=0.03, emit=1.4 if a >= 6 else 0)
    gold = mat('ryuu_gold', RYUU_GOLD, rough=0.3, metal=0.5, var=0.03)
    length = 3.6 + 0.3 * (a // 3)
    tip = g + d * length
    objs = [stick(f'{n}_shaft{tag}', g - d * 1.0, tip, 0.09, 0.08, c, shaft, arm),
            lock(f'{n}_blade{tag}', tip, d, 0.9 + 0.2 * (a // 3), 0.2, c, blade, arm, tip=0.01, seg=4),
            stick(f'{n}_butt{tag}', g - d * 1.15, g - d * 0.95, 0.12, 0.12, c, gold, arm)]
    if a >= 3:   # a dragon-head socket and a tassel
        objs.append(ell(f'{n}_socket{tag}', tuple(tip - d * 0.15), (0.2, 0.2, 0.3), c, gold, rot=tuple(d.to_track_quat('Z', 'Y').to_euler('XYZ')), parent=arm, seg=10, rings=6))
        for s in (-1, 1):
            objs.append(lock(f'{n}_fang{tag}{s}', tip - d * 0.1, d + Vector((0.6 * s, 0, 0.3)), 0.45, 0.07, c, blade, arm, seg=4))
        objs.append(lock(f'{n}_tassel{tag}', tip - d * 0.3, (0, 0.2, -1), 0.6, 0.12, c, mat('ryuu_tassel', (0.85, 0.15, 0.15), var=0), arm, seg=6))
    return objs, tip + d * 0.9


def ryuu(c, loc, yaw, level=None):
    skin = mat('ryuu_skin', RYUU_SKIN, var=0.05, scale=3)
    red = mat('ryuu_armour', RYUU_RED, rough=0.35, var=0.06, scale=10)
    gold = mat('ryuu_gold', RYUU_GOLD, rough=0.3, metal=0.5, var=0.03)
    under = mat('ryuu_under', (0.15, 0.13, 0.14), var=0.06)
    P = {'skin': skin, 'top': under, 'sleeve': under, 'cuff': gold, 'pants': under,
         'shoe': mat('ryuu_greave', RYUU_RED, rough=0.35, var=0.06), 'sole': mat('ryuu_sole', (0.1, 0.08, 0.08), var=0.03)}
    b = hero_body('Ryuu', c, P, loc, yaw, scale=(0.84, 0.82, 0.84), head_scale=1.1)
    head, torso, arms, legs, n = b['head'], b['torso'], b['arms'], b['legs'], 'Ryuu'
    hair = mat('ryuu_hair', (0.16, 0.16, 0.17), rough=0.5, var=0.12, scale=16)

    # ---- armour: breastplate with gold trim and a dragon crest, plated skirt, shoulder plates, greaves
    rbox(n + '_breast', (2.16, 1.2, 1.4), (0, 0, 0.3), 0.16, c, red, parent=torso)
    rbox(n + '_breasttrim', (2.2, 1.24, 0.1), (0, 0, -0.38), 0.04, c, gold, parent=torso, cuts=1)
    ell(n + '_crest', (0, -0.63, 0.45), (0.28, 0.06, 0.3), c, gold, parent=torso, seg=12, rings=7)
    for k in range(2):
        rbox(f'{n}_tasset{k}', (2.3 - 0.05 * k, 1.3 - 0.05 * k, 0.4), (0, 0, -0.78 - 0.34 * k), 0.08, c, red, parent=torso)
        rbox(f'{n}_tassettrim{k}', (2.34 - 0.05 * k, 1.34 - 0.05 * k, 0.06), (0, 0, -0.96 - 0.34 * k), 0.03, c, gold, parent=torso, cuts=1)
    for side, arm in arms.items():
        sx = 1 if side == 'L' else -1
        for k in range(3):
            rbox(f'{n}_sode{side}{k}', (1.25, 1.25, 0.3), (0.1 * sx, 0, 0.5 - 0.27 * k), 0.08, c, red, rot=(0, 0.2 * sx, 0), parent=arm)
        rbox(f'{n}_vambrace{side}', (1.04, 1.04, 0.6), (0, 0, -0.75), 0.1, c, red, parent=arm)
    for side, leg in legs.items():
        rbox(f'{n}_greave{side}', (1.06, 1.06, 0.85), (0, -0.02, -1.3), 0.1, c, red, parent=leg)

    # ---- face: a determined look; short dark hair
    face(n, c, head, mat('ryuu_iris', (0.75, 0.55, 0.2), var=0, emit=0.2), mouth='flat', brow_tilt=0.2, lid_tilt=-0.12)
    hair_cap(n, c, head, hair, back=0.9, sides=0.7, fringe=[(-0.4, 0.45, -0.2), (-0.12, 0.5, 0.0), (0.18, 0.48, 0.15), (0.45, 0.4, 0.3)])

    variants, fx = [], []
    for a, z in ((0, 2), (3, 5), (6, 6)):
        objs, tip = _lance(n, c, arms['R'], a, z)
        variants.append(('lance', 'armR', a, z, objs))
        flash = mat(f'ryuu_flash{a}', (1.0, 0.85, 0.5), var=0, emit=2.0 + 0.3 * a)
        fx.append(('tip', 'armR', a, z, burst(f'{n}_Tip{a}', c, arms['R'], tip, flash, size=0.32 + 0.04 * a, n=6, spread=0.4, seed=a)))
    for a, z, horn, glow in ((2, 4, 0.6, 0.0), (5, 6, 0.95, 1.2)):
        hm = mat(f'ryuu_helm{a}', RYUU_RED, rough=0.35, var=0.06)
        cm = mat(f'ryuu_helmcrest{a}', RYUU_GOLD, rough=0.3, metal=0.5, var=0.03, emit=glow)
        helm = [rbox(f'{n}_helm{a}', (1.52, 1.52, 0.6), (0, 0.04, 1.25), 0.26, c, hm, parent=head),
                rbox(f'{n}_helmbrim{a}', (1.6, 0.4, 0.1), (0, -0.72, 1.0), 0.04, c, cm, parent=head, cuts=1),
                lock(f'{n}_helmcrest{a}', (0, -0.6, 1.4), (0, -0.4, 1), 0.5, 0.16, c, cm, head, seg=5)]
        for s in (-1, 1):
            helm.append(lock(f'{n}_horn{a}{s}', (0.55 * s, 0.1, 1.4), (0.5 * s, 0.6, 0.9), horn, 0.14, c, cm, head, seg=6))
            helm.append(rbox(f'{n}_neckguard{a}{s}', (0.15, 0.8, 0.6), (0.72 * s, 0.25, 0.85), 0.05, c, hm, parent=head))
        helm.append(rbox(f'{n}_helmback{a}', (1.5, 0.2, 0.6), (0, 0.75, 0.85), 0.05, c, hm, parent=head))
        variants.append(('helm', 'head', a, z, helm))
    cape = mat('ryuu_cape', (0.62, 0.08, 0.1), var=0.08, scale=10)
    variants.append(('cape', 'torso', 4, RYUU_TOP, [rbox(n + '_cape', (2.2, 0.14, 3.0), (0, 0.7, -0.6), 0.08, c, cape, rot=(0.12, 0, 0), parent=torso),
                                                    rbox(n + '_capeclasp', (2.3, 0.3, 0.2), (0, 0.58, 0.92), 0.06, c, gold, parent=torso)]))
    variants, fx = only_level(variants, fx, level)

    arms['R'].rotation_euler = (-RYUU_REST, 0.05, 0)
    arms['L'].rotation_euler = (-0.2, -0.12, 0)
    return b, variants, fx
