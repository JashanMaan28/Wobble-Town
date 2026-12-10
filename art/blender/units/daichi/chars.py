# Daichi, the Mountain King: his look on the shared R6 body (../r6.py), built with ../hero.py. Run by ../run.py.
#
# An old giant of a king: a long white beard and brows, a brown tunic under a leather breastplate with a stone boss,
# heavy boots, and a great stone maul hanging from his right fist, its head near the ground. What changes with his level:
#   maul     a stone maul (0-2), bigger and banded with iron (3-5), carved with glowing runes (6)
#   crown    a crown of stone points from level 2
#   mantle   a bear-fur mantle from level 4
# Each slam (fx) sends a ring of dust across the ground in front of him.

DAICHI_TOP = 6
DAICHI_SKIN = (0.88, 0.68, 0.52)
DAICHI_BROWN = (0.35, 0.29, 0.2)
DAICHI_STONE = (0.72, 0.69, 0.63)
DAICHI_GRIP = Vector((0, 0.0, -1.3))
DAICHI_HANG = Vector((0, -0.12, -1)).normalized()   # arm space: the haft runs on down out of his fist


def _maul(n, c, arm, a, z):
    tag = f'{a}{z}'
    big = 1.0 + 0.18 * (a // 3)
    wood = mat('daichi_haft', (0.42, 0.28, 0.16), var=0.12, scale=14)
    stone = mat(f'daichi_maulstone{tag}', DAICHI_STONE if a < 6 else (0.6, 0.58, 0.55), rough=0.85, var=0.2, scale=6)
    iron = mat('daichi_iron', (0.35, 0.35, 0.38), rough=0.4, metal=0.5, var=0.05)
    rune = mat('daichi_rune', (1.0, 0.82, 0.5), var=0, emit=1.6)
    d, g = DAICHI_HANG, DAICHI_GRIP
    head = g + d * (1.6 * big)
    q = tuple(d.to_track_quat('Z', 'Y').to_euler('XYZ'))
    objs = [stick(f'{n}_haft{tag}', g - d * 0.35, head, 0.11, 0.12, c, wood, arm),
            rbox(f'{n}_maulhead{tag}', (1.5 * big, 0.95 * big, 0.95 * big), tuple(head + d * 0.3 * big), 0.18, c, stone, rot=q, parent=arm)]
    if a >= 3:
        for s in (-1, 1):
            objs.append(rbox(f'{n}_band{tag}{s}', (0.14, 1.02 * big, 1.02 * big), tuple(head + d * 0.3 * big + Vector((0.45 * big * s, 0, 0))), 0.04, c, iron, rot=q, parent=arm, cuts=1))
    if a >= 6:
        for k, (x, zz) in enumerate(((-0.25, 0.15), (0.0, -0.15), (0.25, 0.15))):
            objs.append(rbox(f'{n}_rune{tag}{k}', (0.12, 0.06, 0.35), tuple(head + d * 0.3 * big + Vector((x * big, -0.5 * big, zz))), 0.02, c, rune, rot=q, parent=arm, cuts=1))
    return objs


def daichi(c, loc, yaw, level=None):
    skin = mat('daichi_skin', DAICHI_SKIN, var=0.05, scale=3)
    tunic = mat('daichi_tunic', DAICHI_BROWN, var=0.1, scale=10)
    leather = mat('daichi_leather', (0.5, 0.33, 0.18), rough=0.55, var=0.1)
    stone = mat('daichi_stone', DAICHI_STONE, rough=0.85, var=0.2, scale=6)
    P = {'skin': skin, 'top': tunic, 'sleeve': tunic, 'cuff': leather, 'pants': mat('daichi_trousers', (0.28, 0.24, 0.2), var=0.08),
         'shoe': mat('daichi_boot', (0.3, 0.2, 0.12), rough=0.5, var=0.08), 'sole': mat('daichi_sole', (0.15, 0.1, 0.06), var=0.04)}
    b = hero_body('Daichi', c, P, loc, yaw, scale=(1.0, 0.95, 0.88), head_scale=1.08)
    head, torso, arms, legs, n = b['head'], b['torso'], b['arms'], b['legs'], 'Daichi'
    white = mat('daichi_white', (0.9, 0.9, 0.88), rough=0.7, var=0.1, scale=16)

    # ---- breastplate with a stone boss, a broad belt; bracers; boots
    rbox(n + '_plate', (2.1, 1.14, 1.3), (0, 0, 0.2), 0.14, c, leather, parent=torso)
    ell(n + '_boss', (0, -0.6, 0.35), (0.35, 0.12, 0.35), c, stone, parent=torso, seg=12, rings=8)
    rbox(n + '_belt', (2.16, 1.16, 0.32), (0, 0, -0.72), 0.08, c, mat('daichi_belt', (0.22, 0.15, 0.1), var=0.06), parent=torso)
    rbox(n + '_buckle', (0.4, 0.08, 0.36), (0, -0.6, -0.72), 0.05, c, stone, parent=torso, cuts=1)
    for side, arm in arms.items():
        rbox(f'{n}_bracer{side}', (1.06, 1.06, 0.5), (0, 0, -0.8), 0.1, c, leather, parent=arm)
    for side, leg in legs.items():
        rbox(f'{n}_bootshaft{side}', (1.08, 1.08, 0.7), (0, 0, -1.4), 0.1, c, P['shoe'], parent=leg)

    # ---- face: deep-set eyes under heavy white brows, a big nose, a long white beard and moustache; white hair
    face(n, c, head, mat('daichi_iris', (0.35, 0.5, 0.4), var=0), mouth='flat', h=0.2, w=0.18, brow_tilt=0.15, lid_tilt=-0.2)
    for s in (-1, 1):
        rbox(f'{n}_bigbrow{s}', (0.36, 0.1, 0.14), (0.25 * s, -0.68, 0.86), 0.05, c, white, rot=(0, -0.2 * s, 0), parent=head)
        ell(f'{n}_moustache{s}', (0.17 * s, -0.72, 0.42), (0.24, 0.08, 0.08), c, white, rot=(0, 0.35 * s, 0), parent=head, seg=10, rings=6)
    ell(n + '_nose', (0, -0.72, 0.56), (0.13, 0.12, 0.14), c, skin, parent=head, seg=10, rings=6)
    rbox(n + '_beard', (1.25, 0.5, 1.1), (0, -0.55, -0.05), 0.25, c, white, parent=head)
    lock(n + '_beardtip', (0, -0.62, -0.5), (0, -0.2, -1), 0.6, 0.35, c, white, head)
    hair_cap(n, c, head, white, back=1.1, sides=0.9, top=0.4)

    variants, fx = [], []
    for a, z in ((0, 2), (3, 5), (6, 6)):
        variants.append(('maul', 'armR', a, z, _maul(n, c, arms['R'], a, z)))
        dust = mat(f'daichi_dust{a}', (0.9, 0.8, 0.6) if a < 6 else (1.0, 0.85, 0.5), var=0, emit=0.6 + 0.3 * a)
        fx.append(('quake', 'root', a, z, ring_fx(f'{n}_Quake{a}', c, b['root'], (0, -3.2, 0.12), dust, radius=1.6 + 0.15 * a, width=0.45, height=0.3)))
    crown = [rbox(n + '_crownband', (1.5, 1.5, 0.25), (0, 0, 1.38), 0.06, c, stone, parent=head)]
    for i in range(7):
        ang = i * TAU / 7 + math.pi / 2
        crown.append(lock(f'{n}_crownpt{i}', (math.cos(ang) * 0.68, math.sin(ang) * 0.68, 1.45), (0, 0, 1), 0.45 if i % 2 else 0.3, 0.14, c, stone, head, seg=5))
    variants.append(('crown', 'head', 2, DAICHI_TOP, crown))
    fur = mat('daichi_fur', (0.38, 0.26, 0.16), rough=0.95, var=0.25, scale=20)
    mantle = [rbox(n + '_mantle', (2.6, 1.5, 0.7), (0, 0.05, 0.85), 0.3, c, fur, parent=torso),
              rbox(n + '_mantleback', (2.4, 0.3, 2.2), (0, 0.65, -0.2), 0.15, c, fur, parent=torso)]
    for s in (-1, 1):   # the bear's paws over his chest
        mantle.append(ell(f'{n}_paw{s}', (0.55 * s, -0.68, 0.65), (0.25, 0.14, 0.22), c, fur, parent=torso, seg=10, rings=6))
    variants.append(('mantle', 'torso', 4, DAICHI_TOP, mantle))
    variants, fx = only_level(variants, fx, level)

    arms['R'].rotation_euler = (-0.12, 0.1, 0)
    arms['L'].rotation_euler = (-0.1, -0.12, 0)
    return b, variants, fx
